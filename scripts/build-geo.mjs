import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { speciesFor } from './planting.mjs';
import { createCorridor } from './corridor.mjs';
import {
  densify, H, insidePolygon, joinLines, longest, METERS_PER_PX, midline, orientedBox, pxToWorld, round, segmentDistance, simplify, toWorld, W, worldToPx,
} from './geometry.mjs';
import { flyoverHeight } from '../src/elevation.js';
import { insidePolygon as isInside, offsetLine } from '../src/polyline.js';
import { SPECIES, tileCentre, TILE, tileKey, tileNeighbours } from '../src/tiles.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const at = (p) => path.join(ROOT, p);

const readPixels = (args, format) =>
  execFileSync('magick', [...args, '-depth', '8', `${format}:-`], { maxBuffer: 1e8 });
const rgb = readPixels([at('references/map.png'), '-resize', `${W}x${H}!`, '-alpha', 'off'], 'rgb');
const roadAlpha = readPixels([at('references/road-mask.png'), '-alpha', 'extract', '-threshold', '50%'], 'gray');
const readJson = (file) => JSON.parse(fs.readFileSync(at(file), 'utf8'));
const osm = [...new Map([...readJson('references/osm.json'), ...readJson('references/osm-corridor.json')].map((e) => [`${e.type}${e.id}`, e])).values()];

const ways = osm.filter((e) => e.type === 'way').map((e) => ({ ...e, pts: e.geometry.map(toWorld) }));
const byId = (id) => ways.find((w) => w.id === id).pts;

const random = (() => {
  let s = 20260;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
})();

const HALF_W = (W * METERS_PER_PX) / 2;
const HALF_D = (H * METERS_PER_PX) / 2;
const inWorld = ([x, z], pad = 0) => Math.abs(x) < HALF_W + pad && Math.abs(z) < HALF_D + pad;

function clipLine(pts, keep) {
  const runs = [];
  let run = [];
  densify(pts, 12).forEach((p) => {
    if (keep(p)) run.push(p);
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  });
  if (run.length) runs.push(run);
  return runs.filter((r) => r.length > 1).map((r) => simplify(r, 0.25));
}

const inThroughRoute = ([x, z]) => x < HALF_W + 200 && z > -HALF_D - 200 && z < 3480;
const backwards = (id) => [...byId(id)].reverse();
const throughRoute = (...lines) => longest(clipLine(joinLines(...lines), inThroughRoute));

const highwayEast = throughRoute(
  backwards(1004873964), backwards(860968191), ...[1009907064, 235999995, 925831371, 925831370].map(byId),
  ...[255177402, 191523678, 1043646471, 1295681260, 1295681261, 400399818, 400399814, 1127501312].map(backwards),
);
const highwayWest = throughRoute(...[
  255038896, 1374168824, 1010454288, 255040651, 1010454287, 180905086, 1043646474, 1207255331, 1013660056, 180899759,
  1041471976, 1043646470, 1295681259, 1295681258, 180899764, 1295681009, 1295681008, 400399813,
].map(byId));
const metroMain = throughRoute(midline(
  joinLines(...[548696486, 548696487, 548696488, 548696489].map(backwards)),
  joinLines(byId(686311430), byId(686311429), ...[686311424, 686311425, 686311426].map(backwards)),
));
const metroBranch = midline(
  joinLines(byId(499054965), byId(1486466843)),
  joinLines(byId(640271307), byId(1486466844))
);
const railTracks = [
  throughRoute(byId(1486463076), byId(1486463077), byId(49134453)),
  throughRoute(...[1486463078, 1486463079, 381188571].map(backwards)),
];

const LAST_ROW_CENTRE = 3000;
const CORRIDOR_REACH = 470;
function corridorTiles() {
  const keys = new Set();
  for (let x = -HALF_W; x < HALF_W + TILE; x += TILE) for (let z = -HALF_D; z < HALF_D + TILE; z += TILE) keys.add(tileKey(Math.min(x, HALF_W), Math.min(z, HALF_D)));
  densify(highwayWest, 40).forEach(([x, z]) => {
    [-2, -1, 0, 1, 2].forEach((dx) => [-2, -1, 0, 1, 2].forEach((dz) => {
      const key = tileKey(x + dx * TILE, z + dz * TILE);
      const [cx, cz] = tileCentre(key);
      if (z > 0 && cz < LAST_ROW_CENTRE && Math.hypot(cx - x, cz - z) < CORRIDOR_REACH) keys.add(key);
    }));
  });
  return keys;
}
const playable = corridorTiles();
const tiles = new Set([...playable, ...[...playable].flatMap(tileNeighbours)]);
const inTiles = ([x, z]) => tiles.has(tileKey(x, z));
const railSidings = ways
  .filter((w) => w.tags.railway === 'rail' && w.tags.service)
  .flatMap((w) => clipLine(w.pts, inTiles));

const yardTracks = ways
  .filter((w) => w.tags.railway === 'subway' && !w.tags.bridge && w.pts.every((p) => inWorld(p)))
  .map((w) => simplify(w.pts, 0.2));

const ROAD_WIDTHS = {
  trunk: 8, primary: 7.5, secondary: 5.6, tertiary: 5.6, unclassified: 5.2, residential: 3.8, living_street: 3.4, service: 4.4,
  trunk_link: 6, primary_link: 6, secondary_link: 5.6,
};
const PAVER_ROADS = /SPW/;
const RING_ROAD = 'HMT Ring Road';
const highwaySegments = [highwayEast, highwayWest].flatMap((line) => line.slice(1).map((b, i) => [line[i], b]));
const highwayDistance = (p) => highwaySegments.reduce((least, [a, b]) => Math.min(least, segmentDistance(p, a, b).d), Infinity);
const followsHighway = (w) => /^trunk/.test(w.tags.highway) && w.tags.name !== RING_ROAD;
const osmRoads = ways
  .filter((w) => ROAD_WIDTHS[w.tags.highway])
  .flatMap((w) => clipLine(w.pts, followsHighway(w) ? (p) => inTiles(p) && highwayDistance(p) > 7 : inTiles).map((p) => ({
    name: w.tags.name || '',
    width: ROAD_WIDTHS[w.tags.highway],
    pavers: PAVER_ROADS.test(w.tags.name || ''),
    points: p,
  })));

function crossingPoints(line) {
  const rail = densify(railTracks[0], 4);
  const near = densify(line, 4).map((p) => ({ p, d: Math.min(...rail.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))) }));
  const best = near.reduce((a, b) => (b.d < a.d ? b : a));
  return best.d < 4 ? [best.p] : [];
}
const crossings = [highwayWest, joinLines(...ways.filter((w) => w.tags.name === RING_ROAD && w.tags.bridge).map((w) => w.pts))].flatMap(crossingPoints);

function raiseRoads(roads) {
  const trunkLines = [highwayWest, highwayEast, ...roads.filter((r) => r.name === RING_ROAD).map((r) => r.points)];
  const trunkPoints = trunkLines.flatMap((line) => densify(line, 4)).filter(([x, z]) => flyoverHeight(x, z, crossings) > 0);
  const nearestTrunk = ([x, z]) => trunkPoints.reduce((best, q) => {
    const d = Math.hypot(q[0] - x, q[1] - z);
    return d < best.d ? { q, d } : best;
  }, { d: Infinity });
  return roads.map((road) => {
    const raisedBy = (p) => {
      if (road.name === RING_ROAD) return flyoverHeight(...p, crossings);
      return [road.points[0], road.points.at(-1)].reduce((top, end) => {
        const { q, d } = nearestTrunk(end);
        if (d > 2.5) return top;
        const fall = Math.max(0, 1 - Math.hypot(p[0] - end[0], p[1] - end[1]) / 90);
        return Math.max(top, flyoverHeight(...q, crossings) * fall * fall * (3 - 2 * fall));
      }, 0);
    };
    const fine = densify(road.points, 8).map((p) => [...p, raisedBy(p)]);
    return fine.some(([, , y]) => y > 0.05) ? { ...road, points: fine } : road;
  });
}

const roadPx = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) roadPx[i] = roadAlpha[i] > 128 ? 1 : 0;

function stampLines(mask, lines, radiusPx) {
  lines.forEach((line) => densify(line, 1.5).forEach((p) => {
    const [cx, cy] = worldToPx(p).map(Math.round);
    for (let y = cy - radiusPx; y <= cy + radiusPx; y++) {
      for (let x = cx - radiusPx; x <= cx + radiusPx; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        if ((x - cx) ** 2 + (y - cy) ** 2 <= radiusPx * radiusPx) mask[y * W + x] = 1;
      }
    }
  }));
}

function stampPolygon(mask, poly) {
  const px = poly.map(worldToPx);
  const ys = px.map((p) => p[1]);
  const xs = px.map((p) => p[0]);
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(H, Math.max(...ys)); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(W, Math.max(...xs)); x++) {
      if (insidePolygon([x, y], px)) mask[y * W + x] = 1;
    }
  }
}

function thin(mask) {
  let changed = true;
  while (changed) {
    changed = false;
    for (const pass of [0, 1]) {
      const remove = [];
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i = y * W + x;
          if (!mask[i]) continue;
          const n = [mask[i - W], mask[i - W + 1], mask[i + 1], mask[i + W + 1], mask[i + W], mask[i + W - 1], mask[i - 1], mask[i - W - 1]];
          const count = n.reduce((a, b) => a + b, 0);
          if (count < 2 || count > 6) continue;
          let turns = 0;
          for (let k = 0; k < 8; k++) if (!n[k] && n[(k + 1) % 8]) turns++;
          if (turns !== 1) continue;
          const [north, , east, , south, , west] = n;
          const blocked = pass === 0 ? north * east * south || east * south * west : north * east * west || north * south * west;
          if (!blocked) remove.push(i);
        }
      }
      remove.forEach((i) => { mask[i] = 0; });
      changed ||= remove.length > 0;
    }
  }
}

function traceSkeleton(mask) {
  const around = (i) => [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1].map((o) => i + o).filter((j) => mask[j]);
  const lines = [];
  const starts = [];
  for (let i = W; i < W * H - W; i++) if (mask[i] && around(i).length === 1) starts.push(i);
  for (let i = W; i < W * H - W; i++) if (mask[i]) starts.push(i);
  starts.forEach((start) => {
    if (!mask[start]) return;
    const line = [];
    let current = start;
    while (current !== undefined) {
      line.push(pxToWorld([current % W, Math.floor(current / W)]));
      mask[current] = 0;
      current = around(current)[0];
    }
    if (line.length > 18) lines.push(simplify(line, 1.4));
  });
  return lines;
}

function unmappedLanes() {
  const covered = new Uint8Array(W * H);
  stampLines(covered, [...osmRoads.map((r) => r.points), highwayEast, highwayWest], 11);
  const rest = roadPx.map((v, i) => (v && !covered[i] ? 1 : 0));
  for (let x = 0; x < W; x++) rest[x] = rest[(H - 1) * W + x] = 0;
  for (let y = 0; y < H; y++) rest[y * W] = rest[y * W + W - 1] = 0;
  thin(rest);
  return traceSkeleton(rest);
}

function snapToNetwork(line) {
  const network = osmRoads.flatMap((r) => densify(r.points, 3));
  const nearest = (p) => network.reduce((best, q) => {
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return d < best.d ? { q, d } : best;
  }, { d: 16 }).q;
  const head = nearest(line[0]);
  const tail = nearest(line[line.length - 1]);
  return [...(head ? [head] : []), ...line, ...(tail ? [tail] : [])];
}

const lanes = unmappedLanes()
  .map((line) => ({ line, points: snapToNetwork(line) }))
  .filter(({ line, points }) => points.length > line.length)
  .map(({ points }) => ({ name: '', width: 3.4, pavers: false, points }));
const roads = [...osmRoads, ...lanes];
const pocket = readJson('references/ambattukavu-pocket.json');
const passes = (line, p, reach) => line.slice(1).some((b, i) => segmentDistance(p, line[i], b).d < reach);
const pocketLanes = pocket.lanes.map((points) => ({ name: '', width: 3.4, pavers: false, points }));
const correctedRoads = [...roads.filter((road) => !pocket.wrongLanes.some((p) => passes(road.points, p, 3))), ...pocketLanes]
  .map((road) => (pocket.unmarkedRoads.includes(road.name) ? { ...road, unmarked: true } : road));
const homeRoads = roads.filter((r) => r.points.some((p) => inWorld(p, 160)));

const quadPx = (...corners) => corners.map(pxToWorld);
const SHEDS = [
  { id: 'stabling', height: 9.5, quad: quadPx([1112, 678], [1234, 552], [1270, 597], [1144, 708]) },
  { id: 'workshop', height: 12, quad: quadPx([1085, 645], [1147, 580], [1175, 606], [1112, 678]) },
  { id: 'store', height: 6, quad: quadPx([1032, 680], [1052, 655], [1063, 663], [1043, 689]) },
  { id: 'canopy', height: 7, open: true, quad: quadPx([977, 757], [990, 746], [1010, 770], [999, 780]) },
  { id: 'inspection', height: 10.5, quad: quadPx([590, 1147], [692, 1050], [717, 1077], [610, 1169]) },
  { id: 'washing', height: 7.5, open: true, quad: quadPx([697, 1038], [772, 975], [797, 995], [722, 1062]) },
  { id: 'plant', height: 6.5, quad: quadPx([812, 975], [862, 927], [872, 937], [822, 990]) },
];
const SOLAR_FARMS = [
  quadPx([747, 688], [820, 698], [920, 689], [985, 674], [985, 705], [910, 785], [860, 827], [830, 847], [820, 862], [790, 862], [755, 830], [725, 795], [735, 745]),
  quadPx([662, 868], [682, 868], [732, 922], [733, 933], [667, 980], [622, 997]),
];

const yard = byId(400400209);
const YARD_WALL_OFFSET = -5;
function yardBehindWall() {
  const wall = offsetLine(pocket.serviceRoad, YARD_WALL_OFFSET);
  const isReplaced = ([x, z]) => x > pocket.serviceRoad.at(-1)[0] && passes(pocket.serviceRoad, [x, z], 40);
  const start = yard.findIndex(isReplaced);
  return { wall, outline: [...yard.slice(0, start), ...wall, ...yard.slice(start).filter((p) => !isReplaced(p))] };
}
const walledYard = yardBehindWall();
const water = ways
  .filter((w) => w.tags.natural === 'water' && w.pts.length > 3 && w.pts.some(inTiles))
  .map((w) => simplify(w.pts, 0.5));
const paddies = ways.filter((w) => w.tags.landuse === 'farmland' && w.pts.some(inTiles)).map((w) => w.pts);
const streams = ways
  .filter((w) => /stream|drain|canal/.test(w.tags.waterway))
  .flatMap((w) => clipLine(w.pts, inTiles));

const LABELS = [
  [478, 112, 850, 176], [343, 509, 656, 644], [434, 640, 661, 711], [353, 835, 664, 902], [573, 928, 813, 995],
  [201, 1204, 547, 1277], [1128, 1142, 1380, 1223], [677, 447, 726, 548], [437, 991, 489, 1033], [139, 1254, 181, 1296],
  [1547, 273, 1620, 315], [904, 397, 966, 458], [353, 180, 408, 290], [376, 318, 454, 416], [1196, 172, 1286, 292],
  [1299, 371, 1620, 453], [1442, 835, 1533, 979], [1221, 1274, 1306, 1406], [651, 1212, 778, 1386],
];
const underLabel = ([px, py]) => LABELS.some(([a, b, c, d]) => px >= a && px <= c && py >= b && py <= d);

const blocked = new Uint8Array(W * H);
roadPx.forEach((v, i) => { if (v) blocked[i] = 1; });
stampLines(blocked, homeRoads.map((r) => r.points), 4);
stampLines(blocked, [highwayEast, highwayWest, metroMain], 9);
stampLines(blocked, railTracks, 7);
stampLines(blocked, [metroBranch], 5);
[yard, ...water, ...SOLAR_FARMS].forEach((poly) => stampPolygon(blocked, poly));

const colorAt = (i) => [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];
const luminance = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b;

function isRoofPixel([r, g, b]) {
  const lum = luminance([r, g, b]);
  const terracotta = r > g + 10 && r > b + 8 && r > 78;
  const blueSheet = b > r + 14 && b > g + 6 && b > 88;
  const plaster = lum > 85 && g < r + 9;
  return terracotta || blueSheet || plaster;
}

const roofPx = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) {
  if (!blocked[i] && !underLabel([i % W, Math.floor(i / W)]) && isRoofPixel(colorAt(i))) roofPx[i] = 1;
}

const OPEN_LOTS = [
  quadPx([575, 60], [640, 60], [640, 160], [575, 160]),
  quadPx([300, 1295], [440, 1295], [470, 1406], [280, 1406]),
  quadPx([1240, 470], [1290, 470], [1290, 560], [1240, 560]),
  quadPx([935, 55], [1010, 55], [1010, 130], [935, 130]),
  quadPx([700, 40], [830, 40], [830, 105], [700, 105]),
  quadPx([310, 5], [385, 5], [385, 70], [310, 70]),
  quadPx([1300, 75], [1365, 75], [1365, 120], [1300, 120]),
  quadPx([170, 490], [250, 490], [250, 590], [170, 590]),
  quadPx([50, 490], [105, 490], [105, 580], [50, 580]),
  quadPx([760, 1085], [900, 955], [925, 985], [790, 1110]),
];
const openLotPx = new Uint8Array(W * H);
OPEN_LOTS.forEach((lot) => stampPolygon(openLotPx, lot));
openLotPx.forEach((v, i) => { if (v) roofPx[i] = 0; });

const segmentsOf = ({ points, half }) => points.slice(1).map((b, i) => ({ a: points[i], b, half }));
const roadSegments = [...homeRoads.map((r) => ({ points: r.points, half: r.width / 2 })),
  { points: highwayEast, half: 7 }, { points: highwayWest, half: 7 }].flatMap(segmentsOf);

function nearestRoad(p) {
  let best = { gap: Infinity, angle: 0 };
  roadSegments.forEach(({ a, b, half }) => {
    if (Math.min(Math.abs(a[0] - p[0]), Math.abs(b[0] - p[0])) > 150 || Math.min(Math.abs(a[1] - p[1]), Math.abs(b[1] - p[1])) > 150) return;
    const { d, angle } = segmentDistance(p, a, b);
    if (d - half < best.gap) best = { gap: d - half, angle, a, b };
  });
  return best;
}

function facingRoad(x, z) {
  const { a, b } = nearestRoad([x, z]);
  if (!a) return 0;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.atan2(a[0] + t * dx - x, a[1] + t * dz - z);
}

const takenPx = new Uint8Array(W * H);

function eachBoxPixel({ x, z, w, d, r }, grow, visit) {
  const [cx, cy] = worldToPx([x, z]);
  const hw = w / 2 / METERS_PER_PX + grow;
  const hd = d / 2 / METERS_PER_PX + grow;
  const c = Math.cos(r);
  const s = Math.sin(r);
  for (let a = -hw; a <= hw; a += 1) {
    for (let b = -hd; b <= hd; b += 1) {
      const px = Math.round(cx + a * c + b * s);
      const py = Math.round(cy - a * s + b * c);
      if (px >= 0 && py >= 0 && px < W && py < H) visit(py * W + px);
    }
  }
}

const HOUSE_SIZES = [[20, 14], [16, 13], [14, 11], [12, 10], [10, 9], [8.5, 7.5], [7, 6]];

function scoreBox(box) {
  let hit = 0;
  let total = 0;
  let clash = false;
  eachBoxPixel(box, 0, (i) => {
    total++;
    hit += roofPx[i];
    clash ||= takenPx[i] === 1 || blocked[i] === 1;
  });
  return clash ? 0 : hit / total;
}

function averageColor(box) {
  const sum = [0, 0, 0];
  let n = 0;
  eachBoxPixel(box, -1, (i) => {
    if (!roofPx[i]) return;
    colorAt(i).forEach((v, k) => { sum[k] += v; });
    n++;
  });
  return n ? sum.map((v) => Math.round(v / n)) : [170, 168, 160];
}

function roofKind([r, g, b]) {
  if (r > g + 14 && r > b + 14) return 'tile';
  if (b > r + 12) return 'sheet';
  return 'flat';
}

const claim = (box) => eachBoxPixel(box, 1.5, (i) => { takenPx[i] = 1; });
const toHex = (c) => c.reduce((n, v) => n * 256 + v, 0);

function describe(box, extra = {}) {
  const color = averageColor(box);
  return {
    x: round(box.x), z: round(box.z), w: round(box.w), d: round(box.d), r: round(box.r, 3),
    roof: roofKind(color), color: toHex(color), ...extra,
  };
}

const BLOCK_KINDS = /school|college|university|hospital|hotel|office|dormitory|stadium/;
const PRIVATE_HOME = /house$|residential/;

function buildingUse(tags, area) {
  if (tags.amenity === 'place_of_worship' || /church|temple|mosque/.test(tags.building)) return tags.religion === 'christian' || tags.building === 'church' ? 'church' : 'worship';
  if (tags.shop || /commercial|retail|restaurant/.test(tags.building)) return 'shop';
  if (/industrial|warehouse/.test(tags.building)) return 'industrial';
  if (tags.building === 'apartments') return 'apartments';
  if (BLOCK_KINDS.test(tags.building) || tags.office || /hostel|hotel/.test(tags.tourism) || area > 420) return 'block';
  return tags.building;
}

function describeUse(tags, area = 0) {
  const isHome = PRIVATE_HOME.test(tags.building) || / (House|Bhavan)$/.test(tags.name);
  return {
    name: (!isHome && tags.name) || '',
    use: buildingUse(tags, area),
    ...(Number(tags['building:levels']) > 0 && { levels: Number(tags['building:levels']) }),
  };
}

const landmarkBuildings = ways
  .filter((w) => w.tags.building && w.pts.every((p) => inWorld(p)) && w.pts.length > 3)
  .map((w) => ({ box: orientedBox(w.pts), tags: w.tags }))
  .filter(({ box }) => Math.min(box.w, box.d) > 4)
  .map(({ box, tags }) => {
    claim(box);
    return describe(box, describeUse(tags));
  });
SHEDS.forEach((s) => claim(orientedBox([...s.quad, s.quad[0]])));

const houses = [];
HOUSE_SIZES.forEach(([w, d], pass) => {
  const candidates = [];
  for (let py = 3; py < H - 3; py += 2) {
    for (let px = 3; px < W - 3; px += 2) {
      const i = py * W + px;
      if (!roofPx[i] || takenPx[i]) continue;
      const [x, z] = pxToWorld([px, py]);
      const { angle, gap } = nearestRoad([x, z]);
      if (gap < d * 0.4) continue;
      [[w, d], [d, w]].forEach(([bw, bd]) => {
        const box = { x, z, w: bw, d: bd, r: angle };
        const score = scoreBox(box);
        if (score > 0.84 - pass * 0.03) candidates.push({ box, score });
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  candidates.forEach(({ box }) => {
    if (scoreBox(box) === 0) return;
    houses.push(describe(box));
    claim(box);
  });
});

function fillHiddenHouses() {
  LABELS.forEach(([x0, y0, x1, y1]) => {
    for (let py = y0; py < y1; py += 7) {
      for (let px = x0; px < x1; px += 7) {
        const [x, z] = pxToWorld([px + random() * 5, py + random() * 5]);
        const { gap, angle } = nearestRoad([x, z]);
        const [w, d] = HOUSE_SIZES[3 + Math.floor(random() * 3)];
        if (gap < d / 2 + 2 || gap > 32) continue;
        const nearby = houses.filter((h) => !h.hidden && Math.hypot(h.x - x, h.z - z) < 70).length;
        if (nearby < 8) continue;
        const box = { x, z, w, d, r: angle };
        let free = true;
        eachBoxPixel(box, 3, (i) => { free &&= !takenPx[i] && !blocked[i] && !openLotPx[i]; });
        if (!free) continue;
        houses.push({ ...describe(box), color: 0xb9b5ac, roof: random() < 0.2 ? 'tile' : 'flat', hidden: true });
        claim(box);
      }
    }
  });
}
fillHiddenHouses();

const PINS = [
  [822, 163, 'Onroad Bodyshop'], [645, 566, 'Cutting Edge'], [383, 895, 'Hotel Hanata'], [605, 985, 'Cocoamellow'],
  [232, 1262, 'AR Hardware'], [1349, 1210, 'Alikunjikkante Thattukada'],
].map(([px, py, name]) => ({ name, p: pxToWorld([px, py]) }));
const BUSINESSES = osm
  .filter((e) => e.type === 'node' && e.tags.name && (e.tags.shop || /restaurant|cafe|fast_food|clinic/.test(e.tags.amenity || '')))
  .map((e) => ({ name: e.tags.name, p: toWorld(e.geometry[0]) }));

function nameNearestBuildings(list) {
  [...PINS, ...BUSINESSES].filter(({ p }) => inWorld(p, -15)).forEach(({ name, p }) => {
    const free = list.filter((b) => !b.name && Math.min(b.w, b.d) >= 6);
    const distance = (b) => Math.hypot(b.x - p[0], b.z - p[1]);
    const target = free.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    if (distance(target) < 45) Object.assign(target, { name, use: 'shop' });
  });
}

const finishBuilding = ({ hidden, ...b }) => ({ ...b, f: round(facingRoad(b.x, b.z), 3) });
nameNearestBuildings([...landmarkBuildings, ...houses]);
const buildings = [...landmarkBuildings, ...houses].map(finishBuilding);

function textureAt(px, py) {
  let sum = 0;
  let squares = 0;
  for (let y = -3; y <= 3; y++) {
    for (let x = -3; x <= 3; x++) {
      const v = luminance(colorAt((py + y) * W + px + x));
      sum += v;
      squares += v * v;
    }
  }
  const mean = sum / 49;
  return { mean, spread: Math.sqrt(Math.max(0, squares / 49 - mean * mean)) };
}

const LAND = {
  water: [52, 74, 66], paddy: [104, 142, 56], scrub: [74, 98, 42], shade: [62, 74, 40],
  earth: [150, 118, 86], paved: [140, 135, 124],
};

function smoothShare([x0, y0, x1, y1]) {
  const rim = [];
  for (let x = x0; x <= x1; x += 4) rim.push([x, y0 - 6], [x, y1 + 6]);
  for (let y = y0; y <= y1; y += 4) rim.push([x0 - 6, y], [x1 + 6, y]);
  const usable = rim.filter(([x, y]) => x > 4 && y > 4 && x < W - 5 && y < H - 5 && !roadPx[y * W + x]);
  return usable.filter(([x, y]) => textureAt(x, y).spread < 4.2).length / usable.length;
}
const labelLand = LABELS.map((box) => (smoothShare(box) > 0.5 ? LAND.paddy : LAND.scrub));

const smoothLabel = ([px, py]) => {
  const i = LABELS.findIndex(([a, b, c, d]) => px >= a && px <= c && py >= b && py <= d);
  return labelLand[i] === LAND.paddy;
};
const isGreen = ([r, g, b]) => g >= r && g > b - 14;
const inPaddy = (p) => paddies.some((poly) => insidePolygon(p, poly));
const TREE_SPACING_PX = 6;
const trees = [];
for (let py = 6; py < H - 6; py += TREE_SPACING_PX) {
  for (let px = 6; px < W - 6; px += TREE_SPACING_PX) {
    const x = Math.min(W - 5, Math.max(4, Math.round(px + (random() - 0.5) * 5)));
    const y = Math.min(H - 5, Math.max(4, Math.round(py + (random() - 0.5) * 5)));
    const i = y * W + x;
    if (blocked[i] || takenPx[i] || roofPx[i]) continue;
    const p = pxToWorld([x, y]);
    if (inPaddy(p) || insidePolygon(p, yard)) continue;
    const { spread, mean } = textureAt(x, y);
    const hidden = underLabel([x, y]);
    if (hidden && smoothLabel([x, y])) continue;
    if (hidden ? random() > 0.45 : !(isGreen(colorAt(i)) && spread > 5.2 && mean < 92)) continue;
    const roll = random();
    trees.push([round(p[0]), round(p[1]), round(0.65 + random() * 0.75, 2), roll]);
  }
}

function landClass(i, waterPx) {
  if (waterPx[i]) return LAND.water;
  if (openLotPx[i]) return isGreen(colorAt(i)) ? LAND.scrub : LAND.earth;
  if (roadPx[i] || takenPx[i] || roofPx[i]) return LAND.paved;
  const x = i % W;
  const y = Math.floor(i / W);
  const label = LABELS.findIndex(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d);
  if (label >= 0) return labelLand[label];
  if (x < 4 || y < 4 || x > W - 5 || y > H - 5) return LAND.scrub;
  const c = colorAt(i);
  const { spread } = textureAt(x, y);
  if (x < 260 && spread < 4 && c[2] >= c[1] && luminance(c) < 62) return LAND.water;
  if (!isGreen(c)) return LAND.earth;
  return spread < 4.2 ? LAND.paddy : LAND.shade;
}

function homeLand() {
  const waterPx = new Uint8Array(W * H);
  water.forEach((poly) => stampPolygon(waterPx, poly));
  const lanePx = new Uint8Array(W * H);
  correctedRoads.filter((road) => road.points.some((p) => inWorld(p, 160))).forEach((road) => stampLines(lanePx, [road.points], Math.round((road.width / 2 + 1.3) / METERS_PER_PX)));
  stampPolygon(lanePx, walledYard.outline);
  stampLines(lanePx, [highwayEast, highwayWest], 12);
  const fieldPx = new Uint8Array(W * H);
  stampPolygon(fieldPx, pocket.field);
  const fieldRoadPx = new Uint8Array(W * H);
  correctedRoads.filter((road) => road.points.some((p) => insidePolygon(p, pocket.field))).forEach((road) => stampLines(fieldRoadPx, [road.points], Math.round(road.width / 2 / METERS_PER_PX)));
  [pocket.junction.apron, pocket.junction.pavers].forEach((polygon) => stampPolygon(fieldRoadPx, polygon));
  return (i) => {
    if (fieldPx[i]) return fieldRoadPx[i] ? LAND.paved : LAND.paddy;
    return lanePx[i] ? LAND.paved : landClass(i, waterPx);
  };
}
const homeLandAt = homeLand();

const corridor = createCorridor({
  tiles, ways, osm, roads, highway: [highwayEast, highwayWest], metroMain, railTracks, railSidings, water, streams, yard, random, LAND,
  inHome: (p) => inWorld(p),
  homeBuildings: buildings,
  homeLandAt: (p) => {
    const [px, py] = worldToPx(p).map(Math.floor);
    return homeLandAt(Math.min(H - 1, py) * W + Math.min(W - 1, px));
  },
  describeUse,
});

function addPocketBuildings() {
  roadSegments.push(...pocketLanes.flatMap(({ points, width }) => segmentsOf({ points, half: width / 2 })));
  const place = ([x, z, w, d], extra) => {
    const box = { x, z, w, d, r: nearestRoad([x, z]).angle };
    claim(box);
    return finishBuilding({ ...describe(box), ...extra });
  };
  const nearest = ([x, z]) => buildings.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
  const landmarks = pocket.landmarks.flatMap(({ near, at: spot, ...look }) => {
    if (spot) return [place(spot, look)];
    Object.assign(nearest(near), look);
    return [];
  });
  const added = [...pocket.houses.map(([x, z, w, d, roof]) => place([x, z, w, d], { roof })), ...landmarks];
  buildings.push(...added);
  return added;
}
const pocketBuildings = addPocketBuildings();
corridor.writeImages(execFileSync, at, correctedRoads);

const roundLine = (line) => line.map((p) => p.map((v) => round(v)));
const platforms = ways
  .filter((w) => w.tags.railway === 'platform' && w.pts.every(inTiles))
  .map((w) => orientedBox(w.pts))
  .map(({ x, z, w, d, r }) => ({ x: round(x), z: round(z), w: round(w), d: round(d), r: round(r, 3) }));
const powerLine = ways.find((w) => w.tags.power === 'line').pts.filter(inTiles);
const LANE_BLOCKING_AREA = 180;
const geo = {
  width: round(W * METERS_PER_PX), depth: round(H * METERS_PER_PX), bounds: corridor.bounds,
  playable: [...playable], tiles: [...tiles], crossings: crossings.map((p) => p.map((v) => round(v))),
  highwayEast: roundLine(highwayEast), highwayWest: roundLine(highwayWest),
  metroMain: roundLine(simplify(metroMain, 0.3)), metroBranch: roundLine(simplify(metroBranch, 0.2)),
  railTracks: railTracks.map(roundLine), railSidings: railSidings.map(roundLine), platforms,
  yardTracks: yardTracks.map(roundLine), yard: roundLine(walledYard.outline), yardWall: roundLine(walledYard.wall), pocket: pocket.outline, junction: pocket.junction, field: pocket.field, roadPoles: pocket.roadPoles, roadside: pocket.roadside,
  pylons: roundLine(powerLine),
  roads: raiseRoads(correctedRoads).map((r) => ({ ...r, points: roundLine(r.points) })),
  water: water.map(roundLine), streams: streams.map(roundLine),
  sheds: SHEDS.map(({ quad, ...s }) => {
    const { x, z, w, d, r } = orientedBox([...quad, quad[0]]);
    return { ...s, x: round(x), z: round(z), w: round(w), d: round(d), r: round(r, 3) };
  }),
  solarFarms: SOLAR_FARMS.map(roundLine),
  largeFootprints: buildings.filter((b) => b.w * b.d > LANE_BLOCKING_AREA).map(({ x, z, w, d, r }) => ({ x, z, w, d, r })),
};
fs.writeFileSync(at('src/geo.json'), JSON.stringify(geo));

const contents = new Map([...tiles].map((key) => [key, { buildings: [], trees: [] }]));
const PYLON_ROOM = 9;
const clearOfPylons = (b) => !powerLine.some(([x, z]) => Math.hypot(b.x - x, b.z - z) < PYLON_ROOM);
[...buildings, ...corridor.buildings].filter(clearOfPylons).forEach((b) => contents.get(tileKey(b.x, b.z))?.buildings.push(b));
const homeTrees = trees.map(([x, z, size, roll]) => [x, z, size, speciesFor(corridor.placeAt([x, z]), roll)]);
const inPocketBuilding = ([x, z]) => pocketBuildings.some((b) => Math.hypot(b.x - x, b.z - z) < Math.max(b.w, b.d) / 2 + 1);
function roadsideTrees() {
  const planted = [];
  const [xs, zs] = [0, 1].map((axis) => yard.map((p) => p[axis]));
  for (let x = Math.min(...xs); x < Math.max(...xs); x += 5) {
    for (let z = Math.min(...zs); z < Math.max(...zs); z += 5) {
      const p = [x + random() * 4, z + random() * 4];
      const leftOutside = isInside(...p, yard) && !isInside(...p, walledYard.outline) && !passes(walledYard.wall, p, 1.2);
      if (leftOutside) planted.push([round(p[0]), round(p[1]), round(0.6 + random() * 0.5, 2), speciesFor('homes', random())]);
    }
  }
  return planted;
}
const pocketTrees = pocket.trees.map(([x, z, size, name]) => [x, z, size, SPECIES.indexOf(name)]);
[...homeTrees.filter((tree) => !inPocketBuilding(tree) && !insidePolygon(tree, pocket.field)), ...pocketTrees, ...roadsideTrees(), ...corridor.trees].forEach((tree) => contents.get(tileKey(tree[0], tree[1]))?.trees.push(tree));
fs.rmSync(at('public/tiles'), { recursive: true, force: true });
fs.mkdirSync(at('public/tiles'), { recursive: true });
contents.forEach((content, key) => fs.writeFileSync(at(`public/tiles/${key}.json`), JSON.stringify(content)));

console.log({
  tiles: tiles.size, playable: playable.size, crossings, roads: correctedRoads.length, extraLanes: lanes.length, homeBuildings: buildings.length,
  mapped: corridor.mapped, infill: corridor.buildings.length - corridor.mapped, trees: trees.length + corridor.trees.length,
  coreKb: Math.round(fs.statSync(at('src/geo.json')).size / 1024),
});

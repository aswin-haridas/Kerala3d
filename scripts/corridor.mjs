import { densify, insidePolygon, orientedBox, round, segmentDistance, toWorld } from './geometry.mjs';
import { TILE, tileCentre, tileKey } from '../src/world/tiles.js';
import { PLANTING, speciesFor } from './planting.mjs';

const CELL = 1.3;
const WALKWAY = 2.4;
const OPEN_LAND = {
  farmland: 'paddy', grassland: 'meadow', wetland: 'marsh', wood: 'forest', forest: 'forest', scrub: 'scrub', industrial: 'works', railway: 'works',
  commercial: 'works', construction: 'works', recreation_ground: 'pitch', pitch: 'pitch', playground: 'pitch', park: 'garden', grass: 'meadow',
};
const HOUSE_ROADS = [3.4, 3.8, 5.2, 5.6];
const HOUSE_PLOTS = [[14, 11], [12, 10], [10, 9], [11, 8], [8.5, 7.5]];
const SHOP_PLOTS = [[16, 11], [12, 10], [9, 9], [22, 12]];
const MAPPED_NEIGHBOURS = 5;

const polygonArea = (pts) => Math.abs(pts.reduce((sum, [x, z], i) => {
  const [nx, nz] = pts[(i + 1) % pts.length];
  return sum + x * nz - nx * z;
}, 0)) / 2;

const hash = (x, z) => {
  const value = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

function smoothNoise(x, z) {
  const [ix, iz] = [Math.floor(x), Math.floor(z)];
  const [fx, fz] = [x - ix, z - iz].map((t) => t * t * (3 - 2 * t));
  const top = hash(ix, iz) * (1 - fx) + hash(ix + 1, iz) * fx;
  const bottom = hash(ix, iz + 1) * (1 - fx) + hash(ix + 1, iz + 1) * fx;
  return top * (1 - fz) + bottom * fz;
}

const boxCorner = ({ x, z, r }, across, along) => [
  x + across * Math.cos(r) + along * Math.sin(r),
  z - across * Math.sin(r) + along * Math.cos(r),
];

function boxSamples(box, grow = 0, step = 1.2) {
  const [hw, hd] = [box.w / 2 + grow, box.d / 2 + grow];
  const samples = [];
  for (let a = -hw; a <= hw + 0.01; a += Math.min(step, hw)) for (let b = -hd; b <= hd + 0.01; b += Math.min(step, hd)) samples.push(boxCorner(box, a, b));
  return samples;
}

function fitBoxes(polygon, box = orientedBox(polygon), depth = 0) {
  const samples = boxSamples(box);
  const filled = samples.filter((p) => insidePolygon(p, polygon)).length / samples.length;
  if (filled > 0.8 || depth === 4 || Math.max(box.w, box.d) < 9) return filled > 0.5 ? [box] : [];
  const alongDepth = box.d >= box.w;
  return [-0.25, 0.25].flatMap((side) => {
    const [x, z] = boxCorner(box, alongDepth ? 0 : side * box.w, alongDepth ? side * box.d : 0);
    return fitBoxes(polygon, { ...box, x, z, ...(alongDepth ? { d: box.d / 2 } : { w: box.w / 2 }) }, depth + 1);
  });
}

const rowCrossings = (polygon, z) => polygon.flatMap(([bx, bz], i) => {
  const [ax, az] = polygon.at(i - 1);
  return (bz > z) === (az > z) ? [] : [((ax - bx) * (z - bz)) / (az - bz) + bx];
}).sort((a, b) => a - b);

function createRaster(bounds) {
  const width = Math.ceil((bounds.x1 - bounds.x0) / CELL);
  const height = Math.ceil((bounds.z1 - bounds.z0) / CELL);
  const cell = ([x, z]) => {
    const [cx, cz] = [Math.floor((x - bounds.x0) / CELL), Math.floor((z - bounds.z0) / CELL)];
    return cx < 0 || cz < 0 || cx >= width || cz >= height ? -1 : cz * width + cx;
  };
  const centre = (i) => [bounds.x0 + ((i % width) + 0.5) * CELL, bounds.z0 + (Math.floor(i / width) + 0.5) * CELL];
  const layer = () => new Uint8Array(width * height);
  const brush = (mask, line, radius, value = 1) => densify(line, CELL).forEach(([x, z]) => {
    for (let dx = -radius; dx <= radius; dx += CELL) {
      for (let dz = -radius; dz <= radius; dz += CELL) {
        const i = dx * dx + dz * dz <= radius * radius ? cell([x + dx, z + dz]) : -1;
        if (i >= 0) mask[i] = value;
      }
    }
  });
  const fill = (mask, polygon, value = 1) => {
    const [xs, zs] = [polygon.map((p) => p[0]), polygon.map((p) => p[1])];
    const clampX = (x) => Math.max(bounds.x0, Math.min(bounds.x1, x));
    const clampZ = (z) => Math.max(bounds.z0, Math.min(bounds.z1, z));
    const left = clampX(Math.min(...xs)) + CELL / 2;
    const right = clampX(Math.max(...xs));
    for (let z = clampZ(Math.min(...zs)) + CELL / 2; z < clampZ(Math.max(...zs)); z += CELL) {
      const edges = rowCrossings(polygon, z);
      let passed = 0;
      for (let x = left; x < right; x += CELL) {
        while (edges[passed] <= x) passed += 1;
        if ((edges.length - passed) % 2) mask[cell([x, z])] = value;
      }
    }
  };
  return { width, height, cell, centre, layer, brush, fill };
}

function boundsOf(tiles) {
  const centres = [...tiles].map(tileCentre);
  const [xs, zs] = [0, 1].map((axis) => centres.map((c) => c[axis]));
  return { x0: Math.min(...xs) - TILE / 2, x1: Math.max(...xs) + TILE / 2, z0: Math.min(...zs) - TILE / 2, z1: Math.max(...zs) + TILE / 2 };
}

function nearestRoadFinder(lines) {
  const cells = new Map();
  const REACH = 60;
  lines.flatMap(({ points, half }) => points.slice(1).map((b, i) => ({ a: points[i], b, half }))).forEach((segment) => {
    const seen = new Set(densify([segment.a, segment.b], 20).flatMap(([x, z]) => (
      [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => `${Math.floor(x / REACH) + dx},${Math.floor(z / REACH) + dz}`))
    )));
    seen.forEach((key) => cells.set(key, [...(cells.get(key) ?? []), segment]));
  });
  return ([x, z]) => (cells.get(`${Math.floor(x / REACH)},${Math.floor(z / REACH)}`) ?? []).reduce((best, { a, b, half }) => {
    const { d } = segmentDistance([x, z], a, b);
    if (d - half >= best.gap) return best;
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    return { gap: d - half, facing: Math.atan2(a[0] + t * dx - x, a[1] + t * dz - z) };
  }, { gap: Infinity, facing: 0 });
}

export function createCorridor(source) {
  const { tiles, ways, osm, roads, highway, metroMain, railTracks, railSidings, water, streams, yard, random, LAND, inHome, homeBuildings, homeLandAt, describeUse } = source;
  const bounds = boundsOf(tiles);
  const raster = createRaster(bounds);
  const { cell, layer, brush, fill } = raster;
  const covered = (p) => tiles.has(tileKey(...p)) && !inHome(p);
  const nearestRoad = nearestRoadFinder([
    ...roads.map((r) => ({ points: r.points, half: r.width / 2 })),
    ...highway.map((points) => ({ points, half: 5 })),
  ]);

  const landKinds = [...new Set(Object.values(OPEN_LAND))];
  const land = layer();
  ways.map((w) => ({ kind: OPEN_LAND[w.tags.landuse ?? w.tags.natural ?? w.tags.leisure], pts: w.pts, area: polygonArea(w.pts) }))
    .filter(({ kind, pts }) => kind && pts.length > 3)
    .sort((a, b) => b.area - a.area)
    .forEach(({ kind, pts }) => fill(land, pts, landKinds.indexOf(kind) + 1));
  const landAt = (p) => landKinds[land[cell(p)] - 1];

  const wet = layer();
  water.forEach((polygon) => fill(wet, polygon));
  streams.forEach((line) => brush(wet, line, 3));
  const paved = layer();
  roads.forEach((road) => brush(paved, road.points, road.width / 2 + 1.3));
  highway.forEach((line) => brush(paved, line, 8));
  [...railTracks, ...railSidings].forEach((line) => brush(paved, line, 4));
  fill(paved, yard);

  const blocked = layer();
  roads.forEach((road) => brush(blocked, road.points, road.width / 2 + WALKWAY));
  highway.forEach((line) => brush(blocked, line, 10));
  brush(blocked, metroMain, 7);
  railTracks.forEach((line) => brush(blocked, line, 9));
  railSidings.forEach((line) => brush(blocked, line, 6));
  wet.forEach((value, i) => { if (value) blocked[i] = 1; });

  const taken = layer();
  const claim = (box, grow) => boxSamples(box, grow, CELL * 0.7).forEach((p) => { const i = cell(p); if (i >= 0) taken[i] = 1; });
  const share = (mask, box, grow = 0) => {
    const samples = boxSamples(box, grow);
    return samples.filter((p) => mask[cell(p)]).length / samples.length;
  };
  homeBuildings.forEach((box) => claim(box, 1.5));

  const PLAIN_ROOFS = [0xb9b5ac, 0xa8a49a, 0xc4bfb4, 0x9d9a92];
  const roofFor = (box, use) => {
    const roll = hash(box.x, box.z);
    if (use === 'industrial') return 'sheet';
    if (box.w * box.d > 220) return 'flat';
    return roll < 0.28 ? 'tile' : roll < 0.36 ? 'sheet' : 'flat';
  };
  const finish = (box, extra) => ({
    x: round(box.x), z: round(box.z), w: round(box.w), d: round(box.d), r: round(box.r, 3), roof: roofFor(box, extra.use),
    color: PLAIN_ROOFS[Math.floor(hash(box.z, box.x) * PLAIN_ROOFS.length)], ...extra, f: round(nearestRoad([box.x, box.z]).facing, 3),
  });

  const mapped = ways
    .filter((w) => w.tags.building && w.tags.building !== 'roof' && w.pts.length > 3 && covered(w.pts[0]))
    .flatMap((w) => {
      const area = polygonArea(w.pts);
      const boxes = fitBoxes(w.pts).filter((box) => Math.min(box.w, box.d) > 3 && share(paved, box) < 0.12).sort((a, b) => b.w * b.d - a.w * a.d);
      return boxes.map((box, i) => {
        claim(box, 1.5);
        const described = describeUse(w.tags, area);
        return finish(box, i === 0 ? described : { ...described, name: '' });
      });
    })
    .filter((b) => covered([b.x, b.z]));

  const neighbours = new Map();
  mapped.forEach((b) => {
    const key = `${Math.floor(b.x / 60)},${Math.floor(b.z / 60)}`;
    neighbours.set(key, (neighbours.get(key) ?? 0) + 1);
  });
  const mappedNearby = ([x, z]) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => (
    neighbours.get(`${Math.floor(x / 60) + dx},${Math.floor(z / 60) + dz}`) ?? 0))).reduce((a, b) => a + b, 0);

  function plotsAlong(points, half, plots, setback, chance, use) {
    const placed = [];
    [-1, 1].forEach((side) => {
      let until = random() * 10;
      let along = 0;
      points.slice(1).forEach((b, i) => {
        const a = points[i];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const [dx, dz] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
        for (; until < along + length; until += 3) {
          const [w, d] = plots[Math.floor(random() * plots.length)];
          const reach = side * (half + setback + random() * 3 + d / 2);
          const spot = [a[0] + dx * (until - along) - dz * reach, a[1] + dz * (until - along) + dx * reach];
          const box = { x: spot[0], z: spot[1], w, d, r: Math.atan2(dx, dz) + Math.PI / 2 };
          const open = landAt(spot);
          if (!covered(spot) || (open && open !== 'scrub') || mappedNearby(spot) >= MAPPED_NEIGHBOURS) continue;
          if (share(blocked, box) > 0 || share(taken, box, 1.5) > 0) continue;
          until += w + 2;
          if (random() > chance) continue;
          claim(box, 1.5);
          placed.push(finish(box, { use }));
        }
        along += length;
      });
    });
    return placed;
  }
  const infill = [
    ...highway.flatMap((line) => plotsAlong(line, 10, SHOP_PLOTS, 9, 0.72, 'shop')),
    ...roads.filter((r) => HOUSE_ROADS.includes(r.width)).flatMap((r) => plotsAlong(r.points, r.width / 2, HOUSE_PLOTS, 4, 0.74, 'house')),
  ];
  const buildings = [...mapped, ...infill];

  osm.filter((e) => e.type === 'node' && e.tags.name && (e.tags.shop || /restaurant|cafe|fast_food|clinic|bank|pharmacy|fuel/.test(e.tags.amenity || '')))
    .map((e) => ({ name: e.tags.name, p: toWorld(e.geometry[0]) }))
    .filter(({ p }) => covered(p))
    .forEach(({ name, p }) => {
      const distance = (b) => Math.hypot(b.x - p[0], b.z - p[1]);
      const free = buildings.filter((b) => !b.name && !/worship|church|industrial/.test(b.use) && distance(b) < 40);
      if (free.length) Object.assign(free.reduce((a, b) => (distance(b) < distance(a) ? b : a)), { name, use: 'shop' });
    });

  const shore = layer();
  water.forEach((polygon) => brush(shore, [...polygon, polygon[0]], 9));
  const settled = layer();
  [...homeBuildings, ...buildings].forEach((b) => brush(settled, [[b.x, b.z], [b.x + 0.1, b.z]], 22));

  const bund = layer();
  ways.filter((w) => OPEN_LAND[w.tags.landuse] === 'paddy').forEach((w) => brush(bund, [...w.pts, w.pts[0]], 4));
  const town = layer();
  [...homeBuildings, ...buildings].filter((b) => b.use !== 'house').forEach((b) => brush(town, [[b.x, b.z], [b.x + 0.1, b.z]], Math.max(b.w, b.d) / 2 + 9));

  function placeAt(p) {
    const i = cell(p);
    if (shore[i]) return 'shore';
    if (bund[i]) return 'bund';
    if (town[i]) return 'town';
    if (settled[i]) return landAt(p) ?? 'homes';
    return landAt(p) ?? (smoothNoise(p[0] / 55, p[1] / 55) > 0.45 ? 'grove' : 'bare');
  }

  function treeAt(p) {
    const i = cell(p);
    const place = placeAt(p);
    if (blocked[i] || taken[i] || random() > PLANTING[place].chance) return null;
    return [round(p[0]), round(p[1]), round(0.65 + random() * 0.75, 2), speciesFor(place, random())];
  }
  const trees = [];
  for (let z = bounds.z0; z < bounds.z1; z += 6) {
    for (let x = bounds.x0; x < bounds.x1; x += 6) {
      const p = [x + random() * 5, z + random() * 5];
      const tree = covered(p) && treeAt(p);
      if (tree) trees.push(tree);
    }
  }

  const COVER = { paddy: LAND.paddy, meadow: [92, 116, 52], marsh: [70, 98, 50], forest: LAND.shade, scrub: LAND.scrub, works: LAND.earth, pitch: [126, 122, 74], garden: LAND.scrub };
  function drawnGroundAt(i) {
    const p = raster.centre(i);
    if (paved[i] || taken[i]) return LAND.paved;
    if (wet[i]) return LAND.water;
    const open = landAt(p);
    if (open) return COVER[open];
    const patch = smoothNoise(p[0] / 55, p[1] / 55);
    if (settled[i] && smoothNoise(p[0] / 13, p[1] / 13) > 0.56) return LAND.earth;
    const shade = Math.max(0, Math.min(1, (patch - 0.25) * 2));
    return LAND.scrub.map((v, k) => v + (LAND.shade[k] - v) * shade);
  }

  function photographedGroundAt(i) {
    const p = raster.centre(i);
    return inHome(p) ? homeLandAt(p) : drawnGroundAt(i);
  }

  function groundPixels(groundAt) {
    const pixels = Buffer.alloc(raster.width * raster.height * 3);
    for (let i = 0; i < raster.width * raster.height; i++) groundAt(i).forEach((v, k) => { pixels[i * 3 + k] = v; });
    return pixels;
  }

  function writeImages(run, at, drawnRoads, existingMapAt) {
    const size = ['-size', `${raster.width}x${raster.height}`, '-depth', '8', 'rgb:-'];
    run('magick', [...size, '-blur', '0x0.9', '-quality', '88', at('public/textures/landcover.webp')], { input: groundPixels(photographedGroundAt) });

    const pixels = groundPixels((i) => existingMapAt?.(raster.centre(i)) ?? drawnGroundAt(i));
    const paint = (mask, color) => mask.forEach((v, i) => { if (v) color.forEach((c, k) => { pixels[i * 3 + k] = c; }); });
    const roofs = layer();
    [...homeBuildings, ...buildings].forEach((b) => boxSamples(b, 0, CELL * 0.7).forEach((p) => { roofs[cell(p)] = 1; }));
    const tarmac = layer();
    drawnRoads.forEach((road) => brush(tarmac, road.points, road.width / 2 + 0.4));
    const trunk = layer();
    highway.forEach((line) => brush(trunk, line, 5));
    const rails = layer();
    railTracks.forEach((line) => brush(rails, line, 1.4));
    const metro = layer();
    brush(metro, metroMain, 2);
    [[roofs, [196, 178, 158]], [tarmac, [176, 178, 180]], [trunk, [226, 196, 120]], [rails, [52, 52, 56]], [metro, [36, 158, 152]]].forEach(([mask, color]) => paint(mask, color));
    run('magick', [...size, '-quality', '86', at('public/textures/minimap.webp')], { input: pixels });
  }

  return { bounds, buildings, trees, placeAt, mapped: mapped.length, writeImages };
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

export function describeUse(tags, area = 0) {
  const isHome = PRIVATE_HOME.test(tags.building) || / (House|Bhavan)$/.test(tags.name);
  return {
    name: (!isHome && tags.name) || '',
    use: buildingUse(tags, area),
    ...(Number(tags['building:levels']) > 0 && { levels: Number(tags['building:levels']) }),
  };
}

export const LAND = {
  water: [52, 74, 66], paddy: [104, 142, 56], scrub: [74, 98, 42], shade: [62, 74, 40],
  earth: [150, 118, 86], paved: [140, 135, 124],
};

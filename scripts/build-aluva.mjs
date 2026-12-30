import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { densify, insidePolygon, orientedBox, round, segmentDistance, simplify, toWorld } from './geometry.mjs';
import { PLANTING, speciesFor } from './planting.mjs';
import { TILE, tileCentre, tileKey, tileNeighbours } from '../src/world/tiles.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const at = (p) => path.join(ROOT, p);

const gitJson = (repoPath) => JSON.parse(execFileSync('git', ['show', `HEAD:${repoPath}`], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8'));
const gitBytes = (repoPath) => execFileSync('git', ['show', `HEAD:${repoPath}`], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });

const geoPath = 'src/world/geo.json';
const committedGeo = execFileSync('git', ['ls-tree', '--name-only', 'HEAD', geoPath], { cwd: ROOT }).length > 0;
const oldGeo = gitJson(committedGeo ? geoPath : 'src/geo.json');
const osm = JSON.parse(fs.readFileSync(at('references/osm-aluva.json'), 'utf8'));
const ways = osm.filter((e) => e.type === 'way').map((e) => ({ ...e, pts: e.geometry.map(toWorld) }));
const wayById = new Map(ways.map((w) => [w.id, w]));
const ptsOf = (id, rev = false) => {
  const w = wayById.get(id);
  if (!w) throw new Error(`Missing OSM way ${id}`);
  return rev ? [...w.pts].reverse() : [...w.pts];
};

const random = (() => {
  let s = 202604;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
})();

const hash = (x, z) => {
  const v = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

function smoothNoise(x, z) {
  const [ix, iz] = [Math.floor(x), Math.floor(z)];
  const [fx, fz] = [x - ix, z - iz].map((t) => t * t * (3 - 2 * t));
  const top = hash(ix, iz) * (1 - fx) + hash(ix + 1, iz) * fx;
  const bottom = hash(ix, iz + 1) * (1 - fx) + hash(ix + 1, iz + 1) * fx;
  return top * (1 - fz) + bottom * fz;
}

const polygonArea = (pts) => pts.reduce((sum, [x, z], i) => {
  const [nx, nz] = pts[(i + 1) % pts.length];
  return sum + x * nz - nx * z;
}, 0) / 2;

const absArea = (pts) => Math.abs(polygonArea(pts));

function removeDuplicateConsecutive(pts, eps = 0.05) {
  const out = [];
  for (const p of pts) {
    if (!out.length || Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) > eps) out.push(p);
  }
  return out;
}

function stitchChain(existing, segments) {
  const out = existing.map((p) => [p[0], p[1]]);
  for (const seg of segments) {
    if (!seg.length) continue;
    if (!out.length) {
      for (const p of seg) out.push([p[0], p[1]]);
      continue;
    }
    const end = out.at(-1);
    const d0 = Math.hypot(seg[0][0] - end[0], seg[0][1] - end[1]);
    const d1 = Math.hypot(seg.at(-1)[0] - end[0], seg.at(-1)[1] - end[1]);
    const ordered = d0 <= d1 ? seg : [...seg].reverse();
    const skip = Math.hypot(ordered[0][0] - end[0], ordered[0][1] - end[1]) < 3 ? 1 : 0;
    for (let i = skip; i < ordered.length; i++) out.push(ordered[i]);
  }
  return removeDuplicateConsecutive(out, 0.2);
}

// Sutherland-Hodgman polygon clip against axis-aligned rect {x0,x1,z0,z1}
function clipEdge(poly, inside, intersect) {
  if (!poly.length) return [];
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ina = inside(a);
    const inb = inside(b);
    if (inb) {
      if (!ina) out.push(intersect(a, b));
      out.push(b);
    } else if (ina) {
      out.push(intersect(a, b));
    }
  }
  return out;
}

function clipPolygonToRect(raw, rect) {
  let poly = raw.map((p) => [p[0], p[1]]);
  if (poly.length > 2 && Math.hypot(poly[0][0] - poly.at(-1)[0], poly[0][1] - poly.at(-1)[1]) < 0.1) poly = poly.slice(0, -1);
  poly = clipEdge(poly, (p) => p[0] >= rect.x0, (a, b) => [rect.x0, a[1] + ((b[1] - a[1]) * (rect.x0 - a[0])) / ((b[0] - a[0]) || 1e-9)]);
  poly = clipEdge(poly, (p) => p[0] <= rect.x1, (a, b) => [rect.x1, a[1] + ((b[1] - a[1]) * (rect.x1 - a[0])) / ((b[0] - a[0]) || 1e-9)]);
  poly = clipEdge(poly, (p) => p[1] >= rect.z0, (a, b) => [a[0] + ((b[0] - a[0]) * (rect.z0 - a[1])) / ((b[1] - a[1]) || 1e-9), rect.z0]);
  poly = clipEdge(poly, (p) => p[1] <= rect.z1, (a, b) => [a[0] + ((b[0] - a[0]) * (rect.z1 - a[1])) / ((b[1] - a[1]) || 1e-9), rect.z1]);
  return removeDuplicateConsecutive(poly, 0.25);
}

// Clip polyline to rect (returns array of runs)
function clipLineToRect(pts, rect, step = 15) {
  const inside = ([x, z]) => x >= rect.x0 && x <= rect.x1 && z >= rect.z0 && z <= rect.z1;
  const runs = [];
  let run = [];
  for (const p of densify(pts, step)) {
    if (inside(p)) run.push(p);
    else if (run.length) { runs.push(run); run = []; }
  }
  if (run.length) runs.push(run);
  return runs.filter((r) => r.length > 1);
}

// Bridge holes strictly inside an outer ring using classic rightmost-vertex +X ray slit
// with tiny vertical offset so polygon stays strictly simple for ShapeGeometry & insidePolygon.
function ensureOrientation(ring, wantPositive) {
  const clean = ring.length > 2 && Math.hypot(ring[0][0] - ring.at(-1)[0], ring[0][1] - ring.at(-1)[1]) < 0.1
    ? ring.slice(0, -1)
    : [...ring];
  const a = polygonArea(clean);
  if ((wantPositive && a < 0) || (!wantPositive && a > 0)) clean.reverse();
  return clean;
}

function bridgeHoles(rawOuter, rawInners) {
  let outer = ensureOrientation(rawOuter, true);
  const holes = rawInners
    .map((h) => ensureOrientation(h, false))
    .filter((h) => h.length >= 3 && absArea(h) > 500)
    .map((h) => {
      let maxIdx = 0;
      for (let i = 1; i < h.length; i++) if (h[i][0] > h[maxIdx][0]) maxIdx = i;
      return { ring: h, maxIdx, maxX: h[maxIdx][0] };
    })
    .sort((a, b) => b.maxX - a.maxX);

  for (const { ring, maxIdx } of holes) {
    const m = ring[maxIdx];
    // Cast +X ray from m to find nearest intersection on outer
    let best = null;
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i];
      const b = outer[(i + 1) % outer.length];
      if ((a[1] > m[1]) === (b[1] > m[1])) continue;
      const t = (m[1] - a[1]) / (b[1] - a[1]);
      const ix = a[0] + t * (b[0] - a[0]);
      if (ix > m[0] && (!best || ix < best.x)) {
        best = { x: ix, y: m[1], edgeIdx: i };
      }
    }
    if (!best) continue;
    const rotated = [...ring.slice(maxIdx), ...ring.slice(0, maxIdx)];
    const EPS = 0.08;
    const cutOuter = [best.x, best.y + EPS];
    const cutOuter2 = [best.x, best.y - EPS];
    const cutHole = [m[0], m[1] + EPS];
    const cutHole2 = [m[0], m[1] - EPS];
    const spliced = [
      ...outer.slice(0, best.edgeIdx + 1),
      cutOuter,
      cutHole,
      ...rotated.slice(1),
      cutHole2,
      cutOuter2,
      ...outer.slice(best.edgeIdx + 1),
    ];
    outer = spliced;
  }
  return outer;
}

// ---------- 1. BOUNDS & TILES ----------
const TEMPLE_LL = [10.116722, 76.354639];
const [TEMPLE_X, TEMPLE_Z] = toWorld(TEMPLE_LL);

const oldPlayable = new Set(oldGeo.playable);
const oldTiles = new Set(oldGeo.tiles);
const oldBounds = oldGeo.bounds;

const playable = new Set(oldPlayable);
const RADIUS = 3000 + TILE * 0.72;
for (let x = Math.floor((TEMPLE_X - RADIUS) / TILE) * TILE; x <= TEMPLE_X + RADIUS; x += TILE) {
  for (let z = Math.floor((TEMPLE_Z - RADIUS) / TILE) * TILE; z <= TEMPLE_Z + RADIUS; z += TILE) {
    const key = tileKey(x + TILE / 2, z + TILE / 2);
    const [cx, cz] = tileCentre(key);
    if (Math.hypot(cx - TEMPLE_X, cz - TEMPLE_Z) <= RADIUS) playable.add(key);
  }
}
// Connecting corridor bridging Ambattukavu/Kunnathery (z ≈ -800) to Aluva circle (z ≈ -1166)
for (let z = -1560; z <= -520; z += TILE) {
  for (let x = -520; x <= 2340; x += TILE) {
    if (x >= -260 && x <= 1300) playable.add(tileKey(x + TILE / 2, z + TILE / 2));
    if (x >= 1040 && x <= 2080 && z >= -1560 && z <= -780) playable.add(tileKey(x + TILE / 2, z + TILE / 2));
  }
}
const tiles = new Set([...playable, ...[...playable].flatMap(tileNeighbours)]);
const tileCentres = [...tiles].map(tileCentre);
const bounds = {
  x0: Math.min(...tileCentres.map((c) => c[0])) - TILE / 2,
  x1: Math.max(...tileCentres.map((c) => c[0])) + TILE / 2,
  z0: Math.min(...tileCentres.map((c) => c[1])) - TILE / 2,
  z1: Math.max(...tileCentres.map((c) => c[1])) + TILE / 2,
};
const worldClipRect = { x0: bounds.x0 - 80, x1: bounds.x1 + 80, z0: bounds.z0 - 80, z1: bounds.z1 + 80 };
const inOldBounds = ([x, z], pad = 0) => x >= oldBounds.x0 + pad && x <= oldBounds.x1 - pad && z >= oldBounds.z0 + pad && z <= oldBounds.z1 - pad;
const inTiles = ([x, z]) => tiles.has(tileKey(x, z));

console.log('Expanded bounds:', bounds, 'playable:', playable.size, 'tiles:', tiles.size);

// ---------- 2. CORRIDORS: NH 544, METRO, RAIL ----------
const highwayWestRaw = stitchChain(oldGeo.highwayWest, [
  ptsOf(1127501311), ptsOf(1014994366), ptsOf(1136764521), ptsOf(585756179),
  ptsOf(1011198754), ptsOf(1010024781), ptsOf(255394016), ptsOf(1015079039),
  ptsOf(255398264), ptsOf(1013072869), ptsOf(575378198), ptsOf(495106960),
  ptsOf(186888147), ptsOf(240180784), ptsOf(1013708812), ptsOf(825710919),
  ptsOf(1028314648), ptsOf(1021387215), ptsOf(1021387213), ptsOf(825710918),
]);
const highwayEastRaw = stitchChain(oldGeo.highwayEast, [
  ptsOf(1127501310, true), ptsOf(191523684, true), ptsOf(585756180, true), ptsOf(1218449501, true),
  ptsOf(585756181, true), ptsOf(1136764520, true), ptsOf(1089787101, true), ptsOf(255394020, true),
  ptsOf(1010024778, true), ptsOf(255394017, true), ptsOf(914378939, true), ptsOf(495106961, true),
  ptsOf(1038662804, true), ptsOf(255398269, true), ptsOf(1284831860, true), ptsOf(240180823, true),
  ptsOf(825710920, true), ptsOf(1013708811, true), ptsOf(825710921, true), ptsOf(1028314647, true),
  ptsOf(1021387212, true), ptsOf(585847790, true),
]);

const trimNorth = (line, zMin) => {
  const out = [];
  for (const p of line) {
    out.push(p);
    if (p[1] < zMin) break;
  }
  return out;
};
const highwayWest = simplify(trimNorth(highwayWestRaw, bounds.z0 - 120), 0.35);
const highwayEast = simplify(trimNorth(highwayEastRaw, bounds.z0 - 120), 0.35);

// Kochi Metro main line: stitch northbound extension cleanly from old endpoint [236.1, -870.6]
const metroExtW = stitchChain([], [ptsOf(548696489, true), ptsOf(548696490, true), ptsOf(548696491, true), ptsOf(686311423, true)]);
const metroExtE = stitchChain([], [ptsOf(686311426, true), ptsOf(686311427, true), ptsOf(640271301, true), ptsOf(686311428, true)]);
const metroMidExt = densify(metroExtW, 12)
  .filter(([, z]) => z < -870)
  .map((p) => {
    const q = densify(metroExtE, 4).reduce((best, c) => (Math.hypot(c[0] - p[0], c[1] - p[1]) < Math.hypot(best[0] - p[0], best[1] - p[1]) ? c : best));
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  });
const metroMain = simplify(removeDuplicateConsecutive([...oldGeo.metroMain, ...metroMidExt], 0.5), 0.4);

// Indian Railways double track north past Aluva Railway Bridge to z0 - 120
const railTrack0Raw = stitchChain(oldGeo.railTracks[0], [
  ptsOf(49134453), ptsOf(381188572), ptsOf(616754181), ptsOf(616754177),
  ptsOf(616754173), ptsOf(616754175), ptsOf(616754165), ptsOf(616754163),
  ptsOf(616754159), ptsOf(616754158), ptsOf(616754154), ptsOf(616754151),
  ptsOf(616754141), ptsOf(616754132),
]);
const railTrack1Raw = stitchChain(oldGeo.railTracks[1], [
  ptsOf(381188571, true), ptsOf(381188570, true), ptsOf(616754183, true), ptsOf(616754179, true),
  ptsOf(616754169, true), ptsOf(616754171, true), ptsOf(616754168, true), ptsOf(616754161, true),
  ptsOf(616754160, true), ptsOf(616754156, true), ptsOf(616754149, true), ptsOf(616754145, true),
  ptsOf(616754139, true), ptsOf(616754136, true),
]);
// Trim duplicate overlap where oldGeo ended near [429, -867]
function mergeMonotonicNorth(oldTrack, newWayChain) {
  const northEnd = oldTrack.at(-1)[1];
  const ext = newWayChain.filter(([, z]) => z < northEnd - 8);
  return simplify(trimNorth([...oldTrack, ...ext], bounds.z0 - 100), 0.35);
}
const railTracks = [
  mergeMonotonicNorth(oldGeo.railTracks[0], railTrack0Raw),
  mergeMonotonicNorth(oldGeo.railTracks[1], railTrack1Raw),
];

const railSidings = [
  ...oldGeo.railSidings,
  ...ways
    .filter((w) => w.tags.railway === 'rail' && w.tags.service && w.pts.some((p) => p[1] < oldBounds.z0 && inTiles(p)))
    .flatMap((w) => clipLineToRect(w.pts, worldClipRect, 20).map((r) => simplify(r, 0.3))),
];

// Platforms (preserve old + add Aluva station platforms)
const newPlatforms = ways
  .filter((w) => w.tags.railway === 'platform' && w.pts.length >= 4 && w.pts.some((p) => p[1] < oldBounds.z0 && inTiles(p)))
  .map((w) => orientedBox(w.pts))
  .filter((b) => b && b.w > 1 && b.d > 1)
  .map(({ x, z, w, d, r }) => ({ x: round(x), z: round(z), w: round(w), d: round(d), r: round(r, 3) }));
const platforms = [...oldGeo.platforms, ...newPlatforms];

// ---------- 3. WATER, ISLANDS & MANAPPURAM SANDBANK ----------
const periyarRel = osm.find((e) => e.type === 'relation' && e.id === 11064088);
const periyarOuterRaw = periyarRel.members.find((m) => m.role === 'outer').geometry.map(toWorld);
const periyarInnersRaw = periyarRel.members.filter((m) => m.role === 'inner').map((m) => m.geometry.map(toWorld));

const periyarOuterClipped = simplify(clipPolygonToRect(periyarOuterRaw, worldClipRect), 1.8);
const periyarInnersClipped = periyarInnersRaw
  .map((ring) => simplify(clipPolygonToRect(ring, worldClipRect), 1.5))
  .filter((ring) => ring.length >= 4 && absArea(ring) > 1000 && ring.some((p) => insidePolygon(p, periyarOuterClipped)));

// Accurate point-in-periyar oracle (used for blocking buildings/trees, textures & verification!)
const inRawPeriyar = (p) => insidePolygon(p, periyarOuterRaw) && !periyarInnersRaw.some((r) => insidePolygon(p, r));
const periyarPolyBridged = bridgeHoles(periyarOuterClipped, periyarInnersClipped);

// Verify bridged polygon accuracy vs raw multipolygon inside bounds
let agree = 0;
let tested = 0;
for (let i = 0; i < 4000; i++) {
  const px = bounds.x0 + random() * (bounds.x1 - bounds.x0);
  const pz = bounds.z0 + random() * (bounds.z1 - bounds.z0);
  if (inRawPeriyar([px, pz]) === insidePolygon([px, pz], periyarPolyBridged)) agree++;
  tested++;
}
console.log(`Periyar bridged polygon accuracy vs OSM multipolygon: ${((agree / tested) * 100).toFixed(2)}% (${periyarPolyBridged.length} pts, ${periyarInnersClipped.length} islands cut out)`);

// Keep old water polygons (clipped to worldClipRect so water[0] doesn't stretch to -6841),
// plus Periyar bridged polygon, plus new OSM water polygons inside Aluva bounds.
const seenWaterCentroids = [];
const sameWater = (poly) => {
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cz = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  return seenWaterCentroids.some(([ox, oz]) => Math.hypot(cx - ox, cz - oz) < 35);
};
const recordWater = (poly) => {
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cz = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  seenWaterCentroids.push([cx, cz]);
};

const water = [];
// Clip existing water[0] (Periyar downstream) and keep others
for (const oldPoly of oldGeo.water) {
  const clipped = simplify(clipPolygonToRect(oldPoly, worldClipRect), 1.5);
  if (clipped.length >= 4 && absArea(clipped) > 150) {
    water.push(clipped);
    recordWater(clipped);
  }
}
// Add Periyar + Mangalapuzha River multipolygon (with dry islands!)
water.push(periyarPolyBridged);
recordWater(periyarPolyBridged);

// Add other OSM water polygons in Aluva (skipping outer Periyar member duplicate)
const periyarMemberRefs = new Set(periyarRel.members.map((m) => m.ref));
for (const w of ways) {
  if (periyarMemberRefs.has(w.id) || w.id === 50014720) continue;
  if (!(w.tags.natural === 'water' || w.tags.waterway === 'riverbank' || w.tags.water === 'river')) continue;
  if (w.pts.length < 4 || Math.hypot(w.pts[0][0] - w.pts.at(-1)[0], w.pts[0][1] - w.pts.at(-1)[1]) > 35) continue;
  if (!w.pts.some((p) => p[1] < oldBounds.z0 + 150 && inTiles(p))) continue;
  const clipped = simplify(clipPolygonToRect(w.pts, worldClipRect), 1.5);
  if (clipped.length < 4 || absArea(clipped) < 250 || sameWater(clipped)) continue;
  water.push(clipped);
  recordWater(clipped);
}

// Streams
const streams = [...oldGeo.streams];
for (const w of ways) {
  if (!/^(stream|canal|drain)$/.test(w.tags.waterway || '')) continue;
  if (!w.pts.some((p) => p[1] < oldBounds.z0 && inTiles(p))) continue;
  for (const run of clipLineToRect(w.pts, worldClipRect, 20)) {
    const s = simplify(run, 1.2);
    if (s.length >= 2) streams.push(s);
  }
}

// Aluva Manappuram golden sandbank polygon (between south Periyar channel and Mangalapuzha channel)
const manappuramSand = [
  [1408, -4120], [1425, -4190], [1458, -4270], [1500, -4335], [1555, -4370],
  [1625, -4372], [1695, -4348], [1748, -4302], [1778, -4240], [1786, -4175],
  [1770, -4120], [1725, -4092], [1655, -4086], [1575, -4088], [1495, -4092], [1435, -4102],
];
const sandbanks = [manappuramSand];

// ---------- 4. BRIDGES ----------
const roundLine = (line) => line.map((p) => p.map((v) => round(v)));
const bridges = [
  { id: 'marthanda-varma-old', name: 'Marthanda Varma Bridge (1940)', kind: 'road', width: 6.5, pts: roundLine(ptsOf(255394017)) },
  { id: 'marthanda-varma-new', name: 'Marthanda Varma Bridge (2002)', kind: 'road', width: 9.0, pts: roundLine(ptsOf(255394016)) },
  { id: 'mangalapuzha-old', name: 'Mangalapuzha Bridge (1960)', kind: 'road', width: 7.5, pts: roundLine(ptsOf(240180823)) },
  { id: 'mangalapuzha-new', name: 'Mangalapuzha Bridge (2002)', kind: 'road', width: 9.0, pts: roundLine(ptsOf(186888147)) },
  { id: 'manappuram-footbridge', name: 'Aluva Manappuram Bridge', kind: 'pedestrian', width: 6.5, pts: roundLine(simplify([...ptsOf(417765696), ...ptsOf(849109120).slice(1)], 0.5)) },
  { id: 'aluva-rail-south', name: 'Aluva Railway Bridge (South)', kind: 'rail', width: 14, pts: roundLine(ptsOf(381188572)) },
  { id: 'aluva-rail-north', name: 'Aluva Railway Bridge (North)', kind: 'rail', width: 14, pts: roundLine(ptsOf(616754177)) },
  ...ways
    .filter((w) => w.tags.bridge && w.tags.highway && !/^(trunk|subway)$/.test(w.tags.highway) && !w.tags.railway && !/^[0-9]+$/.test('') && ![417765696, 849109120].includes(w.id))
    .filter((w) => w.pts.some(inTiles))
    .map((w) => {
      const len = w.pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - w.pts[i][0], p[1] - w.pts[i][1]), 0);
      return { w, len };
    })
    .filter(({ len }) => len >= 35 && len <= 600)
    .map(({ w }) => ({
      id: `osm-bridge-${w.id}`,
      name: w.tags.name || 'Bridge',
      kind: /^(footway|pedestrian|path|cycleway)$/.test(w.tags.highway) ? 'pedestrian' : 'road',
      width: /^(footway|pedestrian|path|cycleway)$/.test(w.tags.highway) ? 3.5 : w.tags.highway === 'primary' ? 8 : 6,
      pts: roundLine(simplify(w.pts, 0.5)),
    })),
];

// ---------- 5. ROADS ----------
const ROAD_WIDTHS = {
  trunk: 8, primary: 7.5, secondary: 5.6, tertiary: 5.6, unclassified: 5.2,
  residential: 3.8, living_street: 3.4, service: 4.4,
  trunk_link: 6, primary_link: 6, secondary_link: 5.6, tertiary_link: 5.2,
};
const highwaySegs = [highwayEast, highwayWest].flatMap((l) => l.slice(1).map((b, i) => [l[i], b]));
const distToHighway = (p) => highwaySegs.reduce((m, [a, b]) => Math.min(m, segmentDistance(p, a, b).d), Infinity);

const roads = [...oldGeo.roads];
const addedRoadCountStart = roads.length;

for (const w of ways) {
  const width = ROAD_WIDTHS[w.tags.highway];
  if (!width) continue;
  if (w.tags.highway === 'trunk') continue; // Covered by highwayEast/highwayWest
  // Skip tiny service driveways inside oldBounds (already handled)
  const isTrunkLink = w.tags.highway === 'trunk_link';
  const runs = clipLineToRect(w.pts, { x0: bounds.x0, x1: bounds.x1, z0: bounds.z0, z1: bounds.z1 }, 20);
  for (const rawRun of runs) {
    // Keep only segments outside oldBounds (avoid duplicating Ambattukavu/Muttom/Kalamassery roads)
    const outsideRuns = [];
    let cur = [];
    for (const p of rawRun) {
      const keep = inTiles(p) && !inOldBounds(p, 20) && (!isTrunkLink || distToHighway(p) > 6);
      if (keep) cur.push(p);
      else if (cur.length) { outsideRuns.push(cur); cur = []; }
    }
    if (cur.length) outsideRuns.push(cur);
    for (const run of outsideRuns) {
      const s = simplify(run, 0.55);
      if (s.length < 2) continue;
      const len = s.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - s[i][0], p[1] - s[i][1]), 0);
      if (len < 6) continue;
      roads.push({
        name: w.tags.name || '',
        width,
        pavers: false,
        points: roundLine(s),
      });
    }
  }
}

// ---------- 6. ALUVA LANDMARKS ----------
const llOf = (x, z, lat, lon) => ({ lat: round(lat, 6), lon: round(lon, 6), x: round(x), z: round(z) });
const fromLatLon = (id, name, ml, lat, lon, extra = {}) => {
  const [x, z] = toWorld([lat, lon]);
  return [id, { id, name, ml, ...llOf(x, z, lat, lon), ...extra }];
};
const aluvaLandmarks = Object.fromEntries([
  fromLatLon('aluva-mahadeva-temple', 'Aluva Mahadeva Temple', 'ആലുവ മഹാദേവ ക്ഷേത്രം', 10.116680, 76.354575),
  fromLatLon('aluva-manappuram', 'Aluva Manappuram', 'ആലുവ മണപ്പുറം', 10.116850, 76.354575),
  fromLatLon('manappuram-stage', 'Aluva Manappuram Stage', 'മണപ്പുറം വേദി', 10.117214, 76.354560),
  fromLatLon('manappuram-footbridge', 'Aluva Manappuram Bridge', 'മണപ്പുറം പാലം', 10.115146, 76.354964, { length: 185 }),
  fromLatLon('marthanda-varma-bridge', 'Marthanda Varma Bridge', 'മാർത്താണ്ഡവർമപ്പാലം', 10.112265, 76.347692, { length: 170 }),
  fromLatLon('mangalapuzha-bridge', 'Mangalapuzha Bridge', 'മംഗലപ്പുഴ പാലം', 10.126256, 76.341122, { length: 218 }),
  fromLatLon('aluva-railway-bridge', 'Aluva Railway Bridge', 'ആലുവ റെയിൽവേ പാലം', 10.113987, 76.360349, { length: 250 }),
  fromLatLon('aluva-palace', 'Aluva Palace', 'ആലുവ കൊട്ടാരം', 10.114009, 76.355569),
  fromLatLon('advaita-ashram', 'Advaita Ashram', 'ആലുവ അദ്വൈതാശ്രമം', 10.113709, 76.357636),
  fromLatLon('aluva-metro', 'Aluva Metro Station', 'ആലുവ', 10.110095, 76.349516),
  fromLatLon('pulinchodu-metro', 'Pulinchodu Metro Station', 'പുളിഞ്ചോട്', 10.095048, 76.346784),
  fromLatLon('companypadi-metro', 'Companypadi Metro Station', 'കമ്പനിപ്പടി', 10.087304, 76.342568),
  fromLatLon('aluva-railway', 'Aluva Railway Station', 'ആലുവ റെയിൽവേ സ്റ്റേഷൻ', 10.108253, 76.356699, { code: 'AWY' }),
  fromLatLon('aluva-ksrtc', 'Aluva KSRTC Bus Stand', 'ആലുവ കെ.എസ്.ആർ.ടി.സി', 10.106252, 76.356200),
  fromLatLon('aluva-private-bus', 'Aluva Private Bus Stand', 'ആലുവ പ്രൈവറ്റ് ബസ് സ്റ്റാൻഡ്', 10.108366, 76.350920),
  fromLatLon('st-joseph-seminary', 'St. Joseph Pontifical Seminary', 'സെന്റ് ജോസഫ് സെമിനാരി', 10.125848, 76.338856),
  fromLatLon('st-joseph-church', 'St. Joseph Seminary Church', 'മംഗലപ്പുഴ സെമിനാരി പള്ളി', 10.130960, 76.336441),
  fromLatLon('thrikkunnathu-seminary', 'Thrikkunnathu Seminary', 'തൃക്കുന്നത്തു സെമിനാരി', 10.103086, 76.357748),
  fromLatLon('aluva-sreekrishna-temple', 'Sree Krishna Swami Temple', 'ആലുവ ശ്രീകൃഷ്ണസ്വാമി ക്ഷേത്രം', 10.114025, 76.352556),
  fromLatLon('subash-maidan', 'Aluva Municipal Park (Subash Maidan)', 'ആലുവ മുനിസിപ്പൽ പാർക്ക്', 10.113698, 76.353218),
  fromLatLon('aluva-town-hall', 'Aluva Municipal Town Hall', 'ആലുവ ടൗൺ ഹാൾ', 10.111502, 76.359539),
  fromLatLon('bank-junction', 'Bank Junction', 'ബാങ്ക് ജംഗ്ഷൻ', 10.112831, 76.353296),
  fromLatLon('federal-bank-hq', 'Federal Bank Aluva', 'ഫെഡറൽ ബാങ്ക് ആലുവ', 10.111813, 76.352621),
  fromLatLon('aluva-juma-masjid', "Aluva Town Juma' Masjid", 'ആലുവ ടൗൺ ജുമാ മസ്ജിദ്', 10.105374, 76.352857),
]);

// ---------- 7. RASTER FOR BUILDING INFILL, TREES & TEXTURES ----------
const CELL = 2.5;
const RW = Math.ceil((bounds.x1 - bounds.x0) / CELL);
const RH = Math.ceil((bounds.z1 - bounds.z0) / CELL);
const cellIdx = ([x, z]) => {
  const cx = Math.floor((x - bounds.x0) / CELL);
  const cz = Math.floor((z - bounds.z0) / CELL);
  return cx < 0 || cz < 0 || cx >= RW || cz >= RH ? -1 : cz * RW + cx;
};
const layer = () => new Uint8Array(RW * RH);

const rowCrossings = (polygon, z) => {
  const edges = [];
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [bx, bz] = polygon[i];
    const [ax, az] = polygon[j];
    if ((bz > z) !== (az > z)) edges.push(((ax - bx) * (z - bz)) / (az - bz) + bx);
  }
  return edges.sort((a, b) => a - b);
};

function fillPoly(mask, polygon, value = 1) {
  if (polygon.length < 3) return;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of polygon) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const zStart = Math.max(bounds.z0, minZ);
  const zEnd = Math.min(bounds.z1 - CELL * 0.5, maxZ);
  const r0 = Math.max(0, Math.floor((zStart - bounds.z0) / CELL));
  const r1 = Math.min(RH - 1, Math.floor((zEnd - bounds.z0) / CELL));
  for (let r = r0; r <= r1; r++) {
    const z = bounds.z0 + (r + 0.5) * CELL;
    const xs = rowCrossings(polygon, z);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - bounds.x0) / CELL - 0.5));
      const c1 = Math.min(RW - 1, Math.floor((xs[k + 1] - bounds.x0) / CELL - 0.5));
      const rowOff = r * RW;
      for (let c = c0; c <= c1; c++) mask[rowOff + c] = value;
    }
  }
}

function brushLine(mask, line, radius, value = 1) {
  const radCells = Math.ceil(radius / CELL);
  const r2 = radius * radius;
  const pts = densify(line, CELL);
  for (const [x, z] of pts) {
    const cx = Math.floor((x - bounds.x0) / CELL);
    const cz = Math.floor((z - bounds.z0) / CELL);
    for (let dz = -radCells; dz <= radCells; dz++) {
      const rr = cz + dz;
      if (rr < 0 || rr >= RH) continue;
      for (let dx = -radCells; dx <= radCells; dx++) {
        const cc = cx + dx;
        if (cc < 0 || cc >= RW) continue;
        if ((dx * CELL) ** 2 + (dz * CELL) ** 2 <= r2) mask[rr * RW + cc] = value;
      }
    }
  }
}

console.log(`Rasterizing ${RW}x${RH} landcover/mask grid (${CELL}m/cell)...`);
const OPEN_LAND = {
  farmland: 'paddy', grassland: 'meadow', wetland: 'marsh', wood: 'forest', forest: 'forest', scrub: 'scrub',
  industrial: 'works', railway: 'works', commercial: 'works', construction: 'works',
  recreation_ground: 'pitch', pitch: 'pitch', playground: 'pitch', park: 'garden', grass: 'meadow', garden: 'garden',
};
const landKinds = [...new Set(Object.values(OPEN_LAND))];
const landMask = layer();
ways
  .map((w) => ({ kind: OPEN_LAND[w.tags.landuse ?? w.tags.natural ?? w.tags.leisure], pts: w.pts, area: absArea(w.pts) }))
  .filter(({ kind, pts, area }) => kind && pts.length > 3 && area > 60)
  .sort((a, b) => b.area - a.area)
  .forEach(({ kind, pts }) => fillPoly(landMask, pts, landKinds.indexOf(kind) + 1));
const landAt = (p) => landKinds[landMask[cellIdx(p)] - 1];

// Exact wet mask (Periyar outer minus dry islands + all other water + streams)
const wet = layer();
for (const poly of oldGeo.water) fillPoly(wet, poly, 1);
fillPoly(wet, periyarOuterClipped, 1);
for (const isl of periyarInnersClipped) fillPoly(wet, isl, 0);
for (const poly of water) {
  if (poly === periyarPolyBridged) continue;
  fillPoly(wet, poly, 1);
}
for (const st of streams) brushLine(wet, st, 3, 1);

const sandMask = layer();
for (const sb of sandbanks) fillPoly(sandMask, sb, 1);
// Never put sand over water
for (let i = 0; i < wet.length; i++) if (wet[i]) sandMask[i] = 0;

const paved = layer();
for (const r of roads) brushLine(paved, r.points, r.width / 2 + 1.2, 1);
for (const line of [highwayEast, highwayWest]) brushLine(paved, line, 8, 1);
for (const line of [...railTracks, ...railSidings]) brushLine(paved, line, 4, 1);
fillPoly(paved, oldGeo.yard, 1);

const blocked = layer();
for (const r of roads) brushLine(blocked, r.points, r.width / 2 + 2.4, 1);
for (const line of [highwayEast, highwayWest]) brushLine(blocked, line, 10.5, 1);
brushLine(blocked, metroMain, 7, 1);
for (const line of railTracks) brushLine(blocked, line, 9, 1);
for (const line of railSidings) brushLine(blocked, line, 6, 1);
for (let i = 0; i < wet.length; i++) if (wet[i] || sandMask[i]) blocked[i] = 1;
// Keep Manappuram temple compound free of random infill houses/trees
brushLine(blocked, [[TEMPLE_X - 25, TEMPLE_Z], [TEMPLE_X + 25, TEMPLE_Z]], 38, 1);
// Keep Aluva Palace grounds & Advaita Ashram lawn clear of random infill
const palacePos = aluvaLandmarks['aluva-palace'];
const ashramPos = aluvaLandmarks['advaita-ashram'];
brushLine(blocked, [[palacePos.x, palacePos.z], [palacePos.x + 1, palacePos.z]], 42, 1);
brushLine(blocked, [[ashramPos.x, ashramPos.z], [ashramPos.x + 1, ashramPos.z]], 28, 1);

// ---------- 8. BUILDINGS (preserve old + OSM footprints + infill) ----------
const taken = layer();
const boxCorner = ({ x, z, r }, across, along) => [
  x + across * Math.cos(r) + along * Math.sin(r),
  z - across * Math.sin(r) + along * Math.cos(r),
];
function boxSamples(box, grow = 0, step = 1.6) {
  const [hw, hd] = [box.w / 2 + grow, box.d / 2 + grow];
  const samples = [];
  for (let a = -hw; a <= hw + 0.01; a += Math.min(step, Math.max(0.8, hw))) {
    for (let b = -hd; b <= hd + 0.01; b += Math.min(step, Math.max(0.8, hd))) samples.push(boxCorner(box, a, b));
  }
  return samples;
}
const claim = (box, grow = 1.5) => {
  for (const p of boxSamples(box, grow, CELL * 0.7)) {
    const i = cellIdx(p);
    if (i >= 0) taken[i] = 1;
  }
};
const maskShare = (mask, box, grow = 0) => {
  const s = boxSamples(box, grow);
  let hit = 0;
  for (const p of s) { const i = cellIdx(p); if (i >= 0 && mask[i]) hit++; }
  return hit / (s.length || 1);
};

// Load ALL existing buildings & trees from HEAD public/tiles/*
const oldTileContents = new Map();
const preservedBuildings = [];
const preservedTrees = [];
for (const key of oldTiles) {
  const content = gitJson(`public/tiles/${key}.json`);
  oldTileContents.set(key, content);
  for (const b of content.buildings || []) {
    preservedBuildings.push(b);
    claim(b, 1.5);
  }
  for (const t of content.trees || []) preservedTrees.push(t);
}

// Fast nearest-road finder for building facing angles
const roadCells = new Map();
const REACH = 60;
const roadList = [
  ...roads.map((r) => ({ points: r.points, half: r.width / 2 })),
  ...[highwayEast, highwayWest].map((points) => ({ points, half: 5 })),
];
for (const { points, half } of roadList) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const seg = { a, b, half };
    const seen = new Set();
    for (const [x, z] of densify([a, b], 25)) {
      const gx = Math.floor(x / REACH);
      const gz = Math.floor(z / REACH);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const k = `${gx + dx},${gz + dz}`;
          if (seen.has(k)) continue;
          seen.add(k);
          let arr = roadCells.get(k);
          if (!arr) { arr = []; roadCells.set(k, arr); }
          arr.push(seg);
        }
      }
    }
  }
}
function nearestRoad([x, z]) {
  const list = roadCells.get(`${Math.floor(x / REACH)},${Math.floor(z / REACH)}`) || [];
  let best = { gap: Infinity, facing: 0 };
  for (const { a, b, half } of list) {
    const { d } = segmentDistance([x, z], a, b);
    if (d - half >= best.gap) continue;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    best = { gap: d - half, facing: Math.atan2(a[0] + t * dx - x, a[1] + t * dz - z) };
  }
  return best;
}

const BLOCK_KINDS = /school|college|university|hospital|hotel|office|dormitory|stadium|train_station|public|civic|townhall/;
const PRIVATE_HOME = /house$|residential/;
function describeUse(tags, area = 0) {
  let use = tags.building;
  if (tags.amenity === 'place_of_worship' || /church|temple|mosque/.test(tags.building || '')) {
    use = tags.religion === 'christian' || tags.building === 'church' ? 'church' : 'worship';
  } else if (tags.shop || /commercial|retail|restaurant/.test(tags.building || '')) use = 'shop';
  else if (/industrial|warehouse/.test(tags.building || '')) use = 'industrial';
  else if (tags.building === 'apartments') use = 'apartments';
  else if (BLOCK_KINDS.test(tags.building || '') || tags.office || /hostel|hotel/.test(tags.tourism || '') || area > 420) use = 'block';
  const isHome = PRIVATE_HOME.test(tags.building || '') || / (House|Bhavan|Villa|Residency)$/i.test(tags.name || '');
  return {
    name: (!isHome && tags.name) || '',
    use,
    ...(Number(tags['building:levels']) > 0 && { levels: Number(tags['building:levels']) }),
  };
}

function fitBoxes(polygon, box = orientedBox(polygon), depth = 0) {
  if (!box || box.w < 1 || box.d < 1) return [];
  const samples = boxSamples(box, 0, Math.max(1.5, Math.min(box.w, box.d) / 3));
  let filled = 0;
  for (const p of samples) if (insidePolygon(p, polygon)) filled++;
  const ratio = filled / (samples.length || 1);
  if (ratio > 0.8 || depth === 3 || Math.max(box.w, box.d) < 9) return ratio > 0.5 ? [box] : [];
  const alongDepth = box.d >= box.w;
  return [-0.25, 0.25].flatMap((side) => {
    const [x, z] = boxCorner(box, alongDepth ? 0 : side * box.w, alongDepth ? side * box.d : 0);
    return fitBoxes(polygon, { ...box, x, z, ...(alongDepth ? { d: box.d / 2 } : { w: box.w / 2 }) }, depth + 1);
  });
}

const PLAIN_ROOFS = [0xb9b5ac, 0xa8a49a, 0xc4bfb4, 0x9d9a92];
const TILE_ROOFS = [0xb55d42, 0xa95439, 0xbe6849, 0x9e4e35];
const roofFor = (box, use) => {
  const roll = hash(box.x, box.z);
  if (use === 'industrial') return 'sheet';
  if (box.w * box.d > 220) return 'flat';
  return roll < 0.28 ? 'tile' : roll < 0.36 ? 'sheet' : 'flat';
};
const finishBuilding = (box, extra) => {
  const roof = roofFor(box, extra.use);
  const color = roof === 'tile'
    ? TILE_ROOFS[Math.floor(hash(box.z, box.x) * TILE_ROOFS.length)]
    : PLAIN_ROOFS[Math.floor(hash(box.z, box.x) * PLAIN_ROOFS.length)];
  return {
    x: round(box.x), z: round(box.z), w: round(box.w), d: round(box.d), r: round(box.r, 3),
    roof, color, ...extra, f: round(nearestRoad([box.x, box.z]).facing, 3),
  };
};

// Skip hand-crafted landmark footprints from building.js overlap? Keep mapped footprints except Manappuram stage/temple/palace/AWY?
// Actually, keep mapped OSM buildings (buildings.js skips none automatically, let's skip only exact hero duplicates in aluvaLandmarks handled by aluva.js? No, @aluva-landmarks may want exact clearance — skip the 5 exact hero building footprints so custom 3D models never z-fight!).
const HERO_SKIP_IDS = new Set([
  713846164, // Manapuram Mahadeva Temple (custom buildAluva)
  798736029, // Aluva Manappuram Program Stage
  727429628, // Aluva Palace
  474152340, // Aluva Railway Station building (custom AWY)
  467595496, // St. Joseph Pontifical Seminary Church
]);

const coveredNew = (p) => tiles.has(tileKey(p[0], p[1])) && !inOldBounds(p, 0);
const mappedBuildings = [];
for (const w of ways) {
  if (!w.tags.building || w.tags.building === 'roof' || w.pts.length < 4 || HERO_SKIP_IDS.has(w.id)) continue;
  if (!coveredNew(w.pts[0])) continue;
  const area = absArea(w.pts);
  if (area < 14 || area > 50000) continue;
  const boxes = fitBoxes(w.pts)
    .filter((box) => Math.min(box.w, box.d) > 3 && maskShare(paved, box) < 0.15 && maskShare(wet, box) < 0.2)
    .sort((a, b) => b.w * b.d - a.w * a.d);
  boxes.forEach((box, i) => {
    if (!coveredNew([box.x, box.z])) return;
    claim(box, 1.5);
    const desc = describeUse(w.tags, area);
    mappedBuildings.push(finishBuilding(box, i === 0 ? desc : { ...desc, name: '' }));
  });
}

// Neighbour density map to only infill sparse areas
const mappedNeighbours = new Map();
for (const b of [...preservedBuildings, ...mappedBuildings]) {
  const k = `${Math.floor(b.x / 60)},${Math.floor(b.z / 60)}`;
  mappedNeighbours.set(k, (mappedNeighbours.get(k) || 0) + 1);
}
const nearbyCount = ([x, z]) => {
  const gx = Math.floor(x / 60);
  const gz = Math.floor(z / 60);
  let sum = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) sum += mappedNeighbours.get(`${gx + dx},${gz + dz}`) || 0;
  return sum;
};

const HOUSE_ROADS = new Set([3.4, 3.8, 5.2, 5.6]);
const HOUSE_PLOTS = [[14, 11], [12, 10], [10, 9], [11, 8], [8.5, 7.5]];
const SHOP_PLOTS = [[16, 11], [12, 10], [9, 9], [20, 12]];
const infillBuildings = [];

function plotsAlong(points, half, plots, setback, chance, use) {
  for (const side of [-1, 1]) {
    let until = random() * 10;
    let along = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [dx, dz] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      for (; until < along + length; until += 3.5) {
        const [w, d] = plots[Math.floor(random() * plots.length)];
        const reach = side * (half + setback + random() * 3 + d / 2);
        const spot = [a[0] + dx * (until - along) - dz * reach, a[1] + dz * (until - along) + dx * reach];
        if (!coveredNew(spot)) continue;
        const open = landAt(spot);
        if ((open && open !== 'scrub') || nearbyCount(spot) >= 5) continue;
        const box = { x: spot[0], z: spot[1], w, d, r: Math.atan2(dx, dz) + Math.PI / 2 };
        if (maskShare(blocked, box) > 0 || maskShare(taken, box, 1.5) > 0) continue;
        until += w + 2.5;
        if (random() > chance) continue;
        claim(box, 1.5);
        infillBuildings.push(finishBuilding(box, { use }));
      }
      along += length;
    }
  }
}

for (const line of [highwayEast, highwayWest]) plotsAlong(line, 10, SHOP_PLOTS, 9, 0.72, 'shop');
for (const r of roads.slice(addedRoadCountStart)) {
  if (HOUSE_ROADS.has(r.width)) plotsAlong(r.points, r.width / 2, HOUSE_PLOTS, 4, 0.72, 'house');
}

const newBuildings = [...mappedBuildings, ...infillBuildings];
// Attach OSM POI names to nearest unnamed building
const poiGrid = new Map();
for (const b of newBuildings) {
  const k = `${Math.floor(b.x / 50)},${Math.floor(b.z / 50)}`;
  let arr = poiGrid.get(k);
  if (!arr) { arr = []; poiGrid.set(k, arr); }
  arr.push(b);
}
for (const e of osm) {
  if (e.type !== 'node' || !e.tags?.name) continue;
  if (!(e.tags.shop || /restaurant|cafe|fast_food|clinic|bank|pharmacy|fuel|hospital/.test(e.tags.amenity || ''))) continue;
  const p = toWorld(e.geometry[0]);
  if (!coveredNew(p)) continue;
  const gx = Math.floor(p[0] / 50);
  const gz = Math.floor(p[1] / 50);
  let best = null;
  let bestD = 45;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (const b of poiGrid.get(`${gx + dx},${gz + dz}`) || []) {
        if (b.name || /worship|church|industrial/.test(b.use)) continue;
        const d = Math.hypot(b.x - p[0], b.z - p[1]);
        if (d < bestD) { bestD = d; best = b; }
      }
    }
  }
  if (best) { best.name = e.tags.name; best.use = 'shop'; }
}

// ---------- 9. TREES ----------
const shore = layer();
for (const poly of water) {
  if (poly === periyarPolyBridged) continue;
  brushLine(shore, [...poly, poly[0]], 10, 1);
}
brushLine(shore, periyarOuterClipped, 10, 1);
for (const isl of periyarInnersClipped) brushLine(shore, [...isl, isl[0]], 10, 1);

const settled = layer();
for (const b of [...preservedBuildings, ...newBuildings]) {
  const cx = Math.floor((b.x - bounds.x0) / CELL);
  const cz = Math.floor((b.z - bounds.z0) / CELL);
  const rad = 8; // ~20m
  for (let dz = -rad; dz <= rad; dz++) {
    const rr = cz + dz;
    if (rr < 0 || rr >= RH) continue;
    for (let dx = -rad; dx <= rad; dx++) {
      const cc = cx + dx;
      if (cc < 0 || cc >= RW) continue;
      if (dx * dx + dz * dz <= rad * rad) settled[rr * RW + cc] = 1;
    }
  }
}

function placeAt(p) {
  const i = cellIdx(p);
  if (i < 0) return 'bare';
  if (shore[i]) return 'shore';
  const open = landAt(p);
  if (settled[i]) return open || 'homes';
  return open || (smoothNoise(p[0] / 55, p[1] / 55) > 0.45 ? 'grove' : 'bare');
}

const newTrees = [];
// Slightly sparser grid (8m) for 28+ km² so tiles stay compact and rendering stays buttery!
for (let z = bounds.z0; z < bounds.z1; z += 8) {
  for (let x = bounds.x0; x < bounds.x1; x += 8) {
    const p = [x + random() * 6, z + random() * 6];
    if (!coveredNew(p)) continue;
    const i = cellIdx(p);
    if (i < 0 || blocked[i] || taken[i]) continue;
    const place = placeAt(p);
    if (random() > PLANTING[place].chance) continue;
    newTrees.push([round(p[0]), round(p[1]), round(0.65 + random() * 0.75, 2), speciesFor(place, random())]);
  }
}

// ---------- 10. WRITE src/world/geo.json & public/tiles/*.json ----------
const LANE_BLOCKING_AREA = 180;
const largeFootprints = [
  ...oldGeo.largeFootprints,
  ...newBuildings.filter((b) => b.w * b.d > LANE_BLOCKING_AREA).map(({ x, z, w, d, r }) => ({ x, z, w, d, r })),
];

const geo = {
  ...oldGeo,
  bounds,
  playable: [...playable],
  tiles: [...tiles],
  highwayEast: roundLine(highwayEast),
  highwayWest: roundLine(highwayWest),
  metroMain: roundLine(metroMain),
  railTracks: railTracks.map(roundLine),
  railSidings: railSidings.map(roundLine),
  platforms,
  roads,
  water: water.map(roundLine),
  streams: streams.map(roundLine),
  sandbanks: sandbanks.map(roundLine),
  bridges,
  aluvaLandmarks,
  largeFootprints,
};
fs.writeFileSync(at(geoPath), JSON.stringify(geo));

const tileContents = new Map([...tiles].map((key) => {
  const prev = oldTileContents.get(key);
  return [key, {
    buildings: prev ? [...prev.buildings] : [],
    trees: prev ? [...prev.trees] : [],
  }];
}));
for (const b of newBuildings) {
  const bucket = tileContents.get(tileKey(b.x, b.z));
  if (bucket) bucket.buildings.push(b);
}
for (const t of newTrees) {
  const bucket = tileContents.get(tileKey(t[0], t[1]));
  if (bucket) bucket.trees.push(t);
}
fs.rmSync(at('public/tiles'), { recursive: true, force: true });
fs.mkdirSync(at('public/tiles'), { recursive: true });
let maxTileBytes = 0;
for (const [key, content] of tileContents) {
  const data = JSON.stringify(content);
  if (data.length > maxTileBytes) maxTileBytes = data.length;
  fs.writeFileSync(at(`public/tiles/${key}.json`), data);
}

// ---------- 11. GENERATE WEBP TEXTURES VIA PYTHON PILLOW ----------
console.log('Generating landcover.webp, minimap.webp, and minimap-small.webp via Python Pillow...');
const TW = 2120;
const TH = 2872;
const LAND = {
  water: [52, 74, 66],
  mapWater: [58, 112, 134],
  sand: [204, 178, 124],
  paddy: [104, 142, 56],
  meadow: [92, 116, 52],
  marsh: [70, 98, 50],
  forest: [62, 74, 40],
  scrub: [74, 98, 42],
  works: [150, 118, 86],
  pitch: [126, 122, 74],
  garden: [80, 110, 48],
  earth: [150, 118, 86],
  paved: [140, 135, 124],
};
const COVER_RGB = {
  paddy: LAND.paddy, meadow: LAND.meadow, marsh: LAND.marsh, forest: LAND.forest,
  scrub: LAND.scrub, works: LAND.works, pitch: LAND.pitch, garden: LAND.garden,
};

// Extra minimap masks (rendered at full raster res, downsampled cleanly in Pillow)
const roofs = layer();
for (const b of [...preservedBuildings, ...newBuildings]) {
  for (const p of boxSamples(b, 0, CELL * 0.8)) {
    const i = cellIdx(p);
    if (i >= 0) roofs[i] = 1;
  }
}
const tarmac = layer();
for (const r of roads) brushLine(tarmac, r.points, r.width / 2 + 0.6, 1);
const trunk = layer();
for (const line of [highwayEast, highwayWest]) brushLine(trunk, line, 6, 1);
const rails = layer();
for (const line of railTracks) brushLine(rails, line, 2.5, 1);
const metroLineMask = layer();
brushLine(metroLineMask, metroMain, 3.2, 1);

const lcBuf = Buffer.allocUnsafe(TW * TH * 3);
const mmBuf = Buffer.allocUnsafe(TW * TH * 3);

for (let py = 0; py < TH; py++) {
  const z = bounds.z0 + ((py + 0.5) / TH) * (bounds.z1 - bounds.z0);
  const rz = Math.min(RH - 1, Math.floor((z - bounds.z0) / CELL));
  for (let px = 0; px < TW; px++) {
    const x = bounds.x0 + ((px + 0.5) / TW) * (bounds.x1 - bounds.x0);
    const rx = Math.min(RW - 1, Math.floor((x - bounds.x0) / CELL));
    const i = rz * RW + rx;
    const o = (py * TW + px) * 3;

    let lc;
    if (wet[i]) lc = LAND.water;
    else if (sandMask[i]) lc = LAND.sand;
    else if (paved[i] || taken[i]) lc = LAND.paved;
    else {
      const k = landKinds[landMask[i] - 1];
      if (k) lc = COVER_RGB[k];
      else {
        const patch = smoothNoise(x / 55, z / 55);
        if (settled[i] && smoothNoise(x / 13, z / 13) > 0.56) lc = LAND.earth;
        else {
          const sh = Math.max(0, Math.min(1, (patch - 0.25) * 2));
          lc = [
            LAND.scrub[0] + (LAND.forest[0] - LAND.scrub[0]) * sh,
            LAND.scrub[1] + (LAND.forest[1] - LAND.scrub[1]) * sh,
            LAND.scrub[2] + (LAND.forest[2] - LAND.scrub[2]) * sh,
          ];
        }
      }
    }
    lcBuf[o] = lc[0];
    lcBuf[o + 1] = lc[1];
    lcBuf[o + 2] = lc[2];

    let mm = lc;
    if (wet[i]) mm = LAND.mapWater;
    else if (sandMask[i]) mm = LAND.sand;
    if (roofs[i]) mm = [196, 178, 158];
    if (tarmac[i]) mm = [176, 178, 180];
    if (trunk[i]) mm = [226, 196, 120];
    if (rails[i]) mm = [52, 52, 56];
    if (metroLineMask[i]) mm = [36, 158, 152];
    mmBuf[o] = mm[0];
    mmBuf[o + 1] = mm[1];
    mmBuf[o + 2] = mm[2];
  }
}

const tmpDir = '/tmp/kerala3d-tex';
fs.mkdirSync(tmpDir, { recursive: true });
fs.writeFileSync(`${tmpDir}/lc.rgb`, lcBuf);
fs.writeFileSync(`${tmpDir}/mm.rgb`, mmBuf);
fs.writeFileSync(`${tmpDir}/old-lc.webp`, gitBytes('public/textures/landcover.webp'));

const pyScript = `
from PIL import Image, ImageFilter
TW, TH = ${TW}, ${TH}
x0, x1, z0, z1 = ${bounds.x0}, ${bounds.x1}, ${bounds.z0}, ${bounds.z1}
ox0, ox1, oz0, oz1 = ${oldBounds.x0}, ${oldBounds.x1}, ${oldBounds.z0}, ${oldBounds.z1}

lc = Image.frombytes('RGB', (TW, TH), open('${tmpDir}/lc.rgb', 'rb').read())
lc = lc.filter(ImageFilter.GaussianBlur(radius=0.7))

# Composite original satellite-derived landcover cleanly over the old home box
old_lc = Image.open('${tmpDir}/old-lc.webp').convert('RGB')
px0 = int(round((ox0 - x0) / (x1 - x0) * TW))
px1 = int(round((ox1 - x0) / (x1 - x0) * TW))
pz0 = int(round((oz0 - z0) / (z1 - z0) * TH))
pz1 = int(round((oz1 - z0) / (z1 - z0) * TH))
old_resized = old_lc.resize((px1 - px0, pz1 - pz0), Image.Resampling.LANCZOS)
# Soft feathered paste at north/east edges only where new map joins
lc.paste(old_resized, (px0, pz0))
lc.save('${at('public/textures/landcover.webp')}', 'WEBP', quality=84, method=4)

mm = Image.frombytes('RGB', (TW, TH), open('${tmpDir}/mm.rgb', 'rb').read())
mm.save('${at('public/textures/minimap.webp')}', 'WEBP', quality=84, method=4)
mm_small = mm.resize((TW // 4, TH // 4), Image.Resampling.LANCZOS)
mm_small.save('${at('public/textures/minimap-small.webp')}', 'WEBP', quality=80, method=4)
`;
execFileSync('python3', ['-c', pyScript], { stdio: 'inherit' });
fs.rmSync(tmpDir, { recursive: true, force: true });

console.log({
  bounds,
  playable: playable.size,
  tiles: tiles.size,
  roadsTotal: roads.length,
  roadsAdded: roads.length - addedRoadCountStart,
  waterPolys: water.length,
  bridges: bridges.length,
  preservedBuildings: preservedBuildings.length,
  mappedBuildings: mappedBuildings.length,
  infillBuildings: infillBuildings.length,
  treesPreserved: preservedTrees.length,
  treesAdded: newTrees.length,
  geoKb: Math.round(fs.statSync(at(geoPath)).size / 1024),
  maxTileKb: Math.round(maxTileBytes / 1024),
  landcoverKb: Math.round(fs.statSync(at('public/textures/landcover.webp')).size / 1024),
  minimapKb: Math.round(fs.statSync(at('public/textures/minimap.webp')).size / 1024),
  minimapSmallKb: Math.round(fs.statSync(at('public/textures/minimap-small.webp')).size / 1024),
});

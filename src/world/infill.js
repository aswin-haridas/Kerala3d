import { createGrid } from '../geometry/grid.js';
import { insidePolygon } from '../geometry/polyline.js';
import { createRandom } from '../geometry/shapes.js';
import { inHighRanges } from '../offroad/region.js';

// All lengths are decimetres, as in the packs. An offline audit names buildings by their place in the
// list, so every browser must agree on it: only exact arithmetic and Math.sqrt here, no Math.sin, Math.hypot or powers.
const CELL = 10400;
const CELL_EDGE = 120;
// ponytail: the packs have no water, bridge or rail tags, so narrow width stands in for "ordinary street";
// a lane bridge or a lane along a canal can still get a house. Pack those tags to do better.
// Link roads are packed 5 m wide and are mostly ramps, so 5 m itself is left out.
const NARROWEST = 36;
const WIDEST = 49;
const PLOT = 150;
const ROAD_GAP = 12;
const WALL_GAP = 20;
const LONGEST_REACH = 160;
const JUNCTION_REACH = 600;
const NEIGHBOURHOOD = 1000;
const MOST_ADDED = 240;
const FULL_CELL = 600;

/** A repeatable seed for createRandom from any text. */
export function seedFrom(text) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  value = Math.imul(value ^ (value >>> 15), 2246822507);
  return ((value ^ (value >>> 13)) >>> 0) % 2147483646 + 1;
}

const squared = (x, z) => x * x + z * z;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const isLocal = (width) => width >= NARROWEST && width <= WIDEST;

function eachSegment(road, visit) {
  for (let i = 1; i + 3 < road.length; i += 2) visit(road[i], road[i + 1], road[i + 2], road[i + 3]);
}

function findJunctions(roads) {
  const arms = new Map();
  for (const road of roads) {
    for (let i = 1; i < road.length; i += 2) {
      const key = road[i] * 4194304 + road[i + 1];
      const node = arms.get(key) ?? { x: road[i], z: road[i + 1], count: 0 };
      node.count += i === 1 || i === road.length - 2 ? 1 : 2;
      arms.set(key, node);
    }
  }
  return [...arms.values()].filter(({ count }) => count > 2);
}

function createObstacles(roads, buildings) {
  const grid = createGrid(400);
  const addRing = (ring) => {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]);
      x1 = Math.max(x1, ring[i]);
      z0 = Math.min(z0, ring[i + 1]);
      z1 = Math.max(z1, ring[i + 1]);
    }
    grid.add({ ring }, (x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2 + LONGEST_REACH);
  };
  for (const road of roads) {
    eachSegment(road, (x, z, u, v) => {
      const reach = Math.max(Math.abs(u - x), Math.abs(v - z)) / 2 + road[0] / 2 + LONGEST_REACH;
      grid.add({ line: [x, z, u, v], gap: road[0] / 2 + ROAD_GAP }, (x + u) / 2, (z + v) / 2, reach);
    });
  }
  for (const [, ring] of buildings) addRing(ring);
  return { near: grid.near, addRing };
}

/** Whether a segment comes within `gap` of a box, given as centre, half sizes and the unit vector along its width. */
function reachesBox({ x, z, dx, dz, halfWidth, halfDepth }, ax, az, bx, bz, gap) {
  const px = (ax - x) * dx + (az - z) * dz;
  const pz = (az - z) * dx - (ax - x) * dz;
  const qx = (bx - x) * dx + (bz - z) * dz;
  const qz = (bz - z) * dx - (bx - x) * dz;
  // A square-cornered margin: a little stricter than the true distance, never looser.
  let [from, to] = [0, 1];
  for (const [start, end, half] of [[px, qx, halfWidth + gap], [pz, qz, halfDepth + gap]]) {
    const change = end - start;
    if (change === 0) {
      if (Math.abs(start) > half) return false;
      continue;
    }
    const [one, two] = [(-half - start) / change, (half - start) / change];
    from = Math.max(from, Math.min(one, two));
    to = Math.min(to, Math.max(one, two));
  }
  return from <= to;
}

function hitsRing(box, ring) {
  const corners = [];
  for (let i = 0; i < ring.length; i += 2) {
    const next = (i + 2) % ring.length;
    if (reachesBox(box, ring[i], ring[i + 1], ring[next], ring[next + 1], WALL_GAP)) return true;
    corners.push([ring[i], ring[i + 1]]);
  }
  return insidePolygon(box.x, box.z, corners);
}

const isBlocked = (box, obstacles) => obstacles.near(box.x, box.z).some(({ line, ring, gap }) => (
  line ? reachesBox(box, ...line, gap) : hitsRing(box, ring)
));

/** Every place beside a local road where a plot could front it, thinned out away from other people. */
function findPlots(roads, buildings, random) {
  const homes = createGrid(NEIGHBOURHOOD);
  for (const [, ring] of buildings) homes.add(ring, ring[0], ring[1], NEIGHBOURHOOD);
  const corners = createGrid(NEIGHBOURHOOD);
  for (const node of findJunctions(roads)) corners.add(node, node.x, node.z, NEIGHBOURHOOD);
  const plots = [];
  for (const road of roads) {
    if (!isLocal(road[0])) continue;
    let ahead = PLOT * random();
    eachSegment(road, (x, z, u, v) => {
      const length = Math.sqrt(squared(u - x, v - z));
      if (length === 0) return;
      const [dx, dz] = [(u - x) / length, (v - z) / length];
      for (; ahead < length; ahead += PLOT) {
        const [px, pz] = [x + dx * ahead, z + dz * ahead];
        const junctions = corners.near(px, pz);
        const atJunction = junctions.some((node) => squared(node.x - px, node.z - pz) < JUNCTION_REACH * JUNCTION_REACH);
        const chance = 0.05 + Math.min(0.35, homes.near(px, pz).length * 0.03) + Math.min(0.2, junctions.length * 0.02) + (atJunction ? 0.2 : 0);
        for (const side of [-1, 1]) {
          if (random() < chance) plots.push({ x: px, z: pz, dx: dx * side, dz: dz * side, edge: road[0] / 2, atJunction });
        }
      }
      ahead -= length;
    });
  }
  return plots;
}

function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const other = Math.floor(random() * (i + 1));
    [list[i], list[other]] = [list[other], list[i]];
  }
  return list;
}

/** Outlines are [across, back] from the middle of the front, where the front faces the road. */
function design(atJunction, random) {
  const between = (low, high) => low + (high - low) * random();
  const isShop = random() < (atJunction ? 0.45 : 0.08);
  const width = isShop ? between(45, 150) : between(75, 130);
  const depth = isShop ? between(50, 80) : between(75, 125);
  const pick = random();
  const storeys = pick < 0.56 ? 1 : pick < (isShop ? 0.97 : 0.93) ? 2 : 3;
  const setback = isShop ? between(15, 25) : between(25, 70);
  const half = width / 2;
  let outline = [[-half, 0], [-half, depth], [half, depth], [half, 0]];
  if (!isShop && random() < 0.55) {
    const porch = between(15, 28);
    const post = -half + width * between(0.35, 0.6);
    outline = [[-half, 0], [-half, depth], [half, depth], [half, porch], [post, porch], [post, 0]];
    if (random() < 0.5) outline = outline.map(([across, back]) => [-across, back]).reverse();
  }
  return { width, depth, setback, storeys, outline };
}

function placeOn({ x, z, dx, dz, edge, atJunction }, random) {
  const { width, depth, setback, storeys, outline } = design(atJunction, random);
  const at = (across, back) => [x + dx * across - dz * (edge + setback + back), z + dz * across + dx * (edge + setback + back)];
  const [boxX, boxZ] = at(0, depth / 2);
  return {
    box: { x: boxX, z: boxZ, dx, dz, halfWidth: width / 2, halfDepth: depth / 2 },
    record: [-(storeys * 32 + 6), outline.flatMap(([across, back]) => at(across, back).map(Math.round))],
  };
}

/**
 * Houses and small shops for the plots beside local roads that the map leaves empty.
 * Takes the records of one 1040 m cell and returns more building records in the same format.
 */
export function infillBuildings(records, cellKey) {
  const roads = records.filter(([value]) => value > 0);
  const buildings = records.filter(([value]) => value < 0);
  const limit = clamp(FULL_CELL - buildings.length, 0, MOST_ADDED);
  if (!limit || !roads.some(([width]) => isLocal(width))) return [];
  const [x0, z0] = cellKey.split('_').map((n) => n * CELL);
  const isInside = (x, z) => x > x0 + CELL_EDGE && x < x0 + CELL - CELL_EDGE && z > z0 + CELL_EDGE && z < z0 + CELL - CELL_EDGE;
  const random = createRandom(seedFrom(cellKey));
  const obstacles = createObstacles(roads, buildings);
  const added = [];
  for (const plot of shuffle(findPlots(roads, buildings, random), random)) {
    if (added.length === limit) break;
    const { box, record } = placeOn(plot, random);
    const ring = record[1];
    if (inHighRanges(box.x / 10, box.z / 10) || !ring.every((_, i) => i % 2 || isInside(ring[i], ring[i + 1]))) continue;
    if (isBlocked(box, obstacles)) continue;
    obstacles.addRing(ring);
    added.push(record);
  }
  return added;
}

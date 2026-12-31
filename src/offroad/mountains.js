import { MathUtils } from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { crestAt, lakeAt } from '../dams/dams.js';
import { hasHeights, inMountains, onHills, onTracks, SQUARE } from './region.js';

export const SURFACES = {
  // grip: peak friction coefficient; rolling: resistance / load; sink: metres under a resting wheel
  asphalt: { grip: 1.0, rolling: 0.015, sink: 0 },
  dirt: { grip: 0.7, rolling: 0.05, sink: 0.03 },
  mud: { grip: 0.42, rolling: 0.16, sink: 0.26 },
};

const RUT_OFFSET = 0.78;
const BANK = 8; // metres over which a road's level bed eases into the hillside
const PIECE = 12;
const ROAD_CELL = 16;
const NARROWEST_PAVED = 5;
const FOOTPATH_WIDTH = 3.2;

const fade = (from, to, value) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

MathUtils.seededRandom(7);
const simplex = new SimplexNoise({ random: () => MathUtils.seededRandom() });
export const noise = (x, z) => simplex.noise(x, z);

const HEIGHT_STEP = 50;
const ROW = SQUARE / HEIGHT_STEP + 3; // each square also holds one height before it and two after
const GRAINS = 15;
const RETRY_MS = 5000;
const squares = new Map();
const nameOf = (column, row) => `${column}_${row}`;

/** Unpacks one square: heights in decimetres, stored as steps along each row, then how sandy each point is. */
export function setHeights(name, bytes) {
  const count = ROW * ROW;
  const heights = new Int16Array(count);
  for (let i = 0; i < count; i++) heights[i] = (i % ROW ? heights[i - 1] : 0) + (bytes[i] | (bytes[count + i] << 8));
  const [column, row] = name.split('_').map(Number);
  squares.set(name, { x0: column * SQUARE, z0: row * SQUARE, heights, sand: bytes.subarray(count * 2) });
}

async function load(name) {
  squares.set(name, {});
  try {
    const response = await fetch(`heights/${name}.bin`);
    if (!response.ok) throw new Error(`Heights ${name}: HTTP ${response.status}`);
    const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    if (squares.has(name)) setHeights(name, new Uint8Array(bytes));
  } catch (error) {
    console.error(error);
    squares.set(name, { retryAt: performance.now() + RETRY_MS });
  }
}

function* squaresAround(x, z, reach) {
  for (let column = Math.floor((x - reach) / SQUARE); column <= Math.floor((x + reach) / SQUARE); column++) {
    for (let row = Math.floor((z - reach) / SQUARE); row <= Math.floor((z + reach) / SQUARE); row++) {
      const name = nameOf(column, row);
      if (hasHeights(name)) yield name;
    }
  }
}

/** Fetches the heights within reach and lets go of those far behind. */
export function loadHeights(x, z, reach) {
  for (const name of squaresAround(x, z, reach)) {
    const square = squares.get(name);
    if (!square || square.retryAt < performance.now()) load(name);
  }
  for (const [name, { x0, z0 }] of squares) {
    if (Math.max(x0 - x, x - x0 - SQUARE, z0 - z, z - z0 - SQUARE) > reach + SQUARE / 2) squares.delete(name);
  }
}

export function heightsReady(x, z, reach = 0) {
  for (const name of squaresAround(x, z, reach)) if (!squares.get(name)?.heights) return false;
  return true;
}

const weights = [new Float64Array(4), new Float64Array(4)];
const slopes = [new Float64Array(4), new Float64Array(4)];
function curve(t, axis) {
  const [w, s] = [weights[axis], slopes[axis]];
  const u = 1 - t;
  w[0] = (u * u * u) / 6;
  w[1] = (3 * t * t * t - 6 * t * t + 4) / 6;
  w[2] = (3 * u * u * u - 6 * u * u + 4) / 6;
  w[3] = (t * t * t) / 6;
  s[0] = (-u * u) / 2;
  s[1] = (3 * t * t - 4 * t) / 2;
  s[2] = (4 * u - 3 * u * u) / 2;
  s[3] = (t * t) / 2;
}

const land = { height: 0, slope: 0, sand: 0 };
let last = null;
/** Fills in the land at a point. Smooth between survey points, with no roads or bumps. */
function survey(x, z) {
  land.height = land.slope = land.sand = 0;
  if (!last || x < last.x0 || z < last.z0 || x >= last.x0 + SQUARE || z >= last.z0 + SQUARE || !squares.has(last.name)) {
    const name = nameOf(Math.floor(x / SQUARE), Math.floor(z / SQUARE));
    const square = squares.get(name);
    if (!square?.heights) return land;
    last = Object.assign(square, { name });
  }
  const across = (x - last.x0) / HEIGHT_STEP;
  const down = (z - last.z0) / HEIGHT_STEP;
  const [column, row] = [Math.floor(across), Math.floor(down)];
  curve(across - column, 0);
  curve(down - row, 1);
  let [height, east, south, sand] = [0, 0, 0, 0];
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const at = (row + j) * ROW + column + i;
      const here = last.heights[at];
      height += here * weights[0][i] * weights[1][j];
      east += here * slopes[0][i] * weights[1][j];
      south += here * weights[0][i] * slopes[1][j];
      sand += last.sand[at] * weights[0][i] * weights[1][j];
    }
  }
  land.height = height / 10;
  land.slope = Math.hypot(east, south) / (10 * HEIGHT_STEP);
  land.sand = sand / GRAINS;
  return land;
}

/** The bare hillside, with no roads or bumps. */
export const landHeight = (x, z) => survey(x, z).height;
export const sandAt = (x, z) => survey(x, z).sand;

export const SEA_LEVEL = -0.22;
const WADING = 0.9; // metres of sea a car can stand in
export const inSea = (x, z) => onHills(x, z) && landHeight(x, z) < SEA_LEVEL - WADING;
/** Deep water a car sinks in: the sea, or a lake behind a dam. */
export function inDeepWater(x, z) {
  const lake = lakeAt(x, z);
  return lake ? crestAt(x, z) === null && landHeight(x, z) < lake.level - WADING : inSea(x, z);
}

/** The height of the lake or sea over a spot, or null on dry land. */
export function waterOver(x, z) {
  const lake = lakeAt(x, z);
  if (lake) return landHeight(x, z) < lake.level ? lake.level : null;
  return onHills(x, z) && landHeight(x, z) < SEA_LEVEL ? SEA_LEVEL : null;
}

const ABOVE_LAKE = 1.4; // metres a road keeps above a lake it crosses
/** The height of a road: on the land, along the top of a dam, or on a bank across a lake. */
function roadbed(x, z) {
  const crest = crestAt(x, z);
  if (crest !== null) return crest;
  const [land, lake] = [landHeight(x, z), lakeAt(x, z)];
  return lake ? Math.max(land, lake.level + ABOVE_LAKE) : land;
}

const roadGrid = new Map();
const gridKey = (column, row) => column * 65536 + row;

const isUnpaved = (x, z, width) => (onTracks(x, z) ? width < NARROWEST_PAVED : width <= FOOTPATH_WIDTH && inMountains(x, z));

let roadsVersion = 0;
export const roadsChanged = () => roadsVersion;
const owners = new Map();
/** Every mountain road that is loaded, for drawing roads on far hillsides. */
export const loadedRoads = () => [...owners.values()].flatMap(({ roads }) => roads);

/** Splits a road into short, evenly sloped pieces that follow the land. */
export function cutRoad([x, z, u, v, width]) {
  const length = Math.hypot(u - x, v - z);
  const count = Math.ceil(length / PIECE);
  const unpaved = isUnpaved((x + u) / 2, (z + v) / 2, width);
  const pieces = [];
  let from = roadbed(x, z);
  for (let i = 0; i < count; i++) {
    const [ax, az] = [x + ((u - x) * i) / count, z + ((v - z) * i) / count];
    const [dx, dz] = [(u - x) / count, (v - z) / count];
    const to = roadbed(ax + dx, az + dz);
    pieces.push({ unpaved, onDam: crestAt(ax + dx / 2, az + dz / 2) !== null, ax, az, dx, dz, half: width / 2, from, to, grade: (Math.abs(to - from) * count) / length });
    from = to;
  }
  return pieces;
}

/** Cuts roads, each a list of pieces, into the ground. */
export function addRoads(owner, roads) {
  if (!roads.length) return;
  const keys = new Set();
  for (const piece of roads.flat()) {
    const { ax, az, dx, dz, half } = piece;
    const reach = half + BANK;
    for (let c = Math.floor((ax + Math.min(0, dx) - reach) / ROAD_CELL); c <= (ax + Math.max(0, dx) + reach) / ROAD_CELL; c++) {
      for (let r = Math.floor((az + Math.min(0, dz) - reach) / ROAD_CELL); r <= (az + Math.max(0, dz) + reach) / ROAD_CELL; r++) {
        const key = gridKey(c, r);
        if (!roadGrid.has(key)) roadGrid.set(key, []);
        roadGrid.get(key).push(piece);
        keys.add(key);
      }
    }
  }
  owners.set(owner, { roads, keys, pieces: new Set(roads.flat()) });
  roadsVersion++;
}

export function removeRoads(owner) {
  if (!owners.has(owner)) return;
  const { keys, pieces } = owners.get(owner);
  for (const key of keys) {
    const left = roadGrid.get(key).filter((piece) => !pieces.has(piece));
    if (left.length) roadGrid.set(key, left);
    else roadGrid.delete(key);
  }
  owners.delete(owner);
}

/** Whether an unpaved track, whose ruts need fine ground, comes within a square of ground. */
export function hasTrack(x, z, span) {
  for (let c = Math.floor(x / ROAD_CELL); c * ROAD_CELL < x + span; c++) {
    for (let r = Math.floor(z / ROAD_CELL); r * ROAD_CELL < z + span; r++) {
      if (roadGrid.get(gridKey(c, r))?.some(({ unpaved }) => unpaved)) return true;
    }
  }
  return false;
}

/** Ground at a point: height, how much of each surface zone, and how much is worn track. */
export function sample(x, z, out = {}) {
  let bench = 0;
  let level = 0;
  let total = 0;
  let asphalt = 0;
  let trail = 0;
  let trailSide = Infinity;
  let trailEdge = Infinity;
  let grade = 0;
  for (const piece of roadGrid.get(gridKey(Math.floor(x / ROAD_CELL), Math.floor(z / ROAD_CELL))) ?? []) {
    if (piece.onDam) continue; // the dam itself carries it
    const { ax, az, dx, dz, half, from, to } = piece;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const distance = Math.hypot(x - ax - dx * t, z - az - dz * t);
    const edge = distance - half;
    if (edge >= BANK) continue;
    const share = 1 - fade(0.4, BANK, edge);
    const pull = share ** 6 * half ** 4; // where roads meet the wider one stays level, and there is no step
    level += pull * (from + (to - from) * t);
    total += pull;
    bench = Math.max(bench, share);
    if (!piece.unpaved) asphalt = Math.max(asphalt, 1 - fade(-0.3, 0.1, edge));
    else if (edge < trailEdge) {
      trailEdge = edge;
      trailSide = distance;
      trail = 1 - fade(-0.4, 0.7, edge);
      grade = piece.grade;
    }
  }

  // Water drains off steep track, so mud only gathers where a track is nearly level.
  const mud = trailEdge > 3 ? 0 : (1 - asphalt) * (1 - fade(0.5, 3, trailEdge)) * (1 - fade(0.05, 0.1, grade)) * fade(0.25, 0.5, noise(x / 22, z / 22 + 100));

  const { height: bare, slope, sand } = survey(x, z);
  const loose = (1 - asphalt) * (1 - 0.7 * sand);
  let height = bare;
  if (bench < 1) height += (0.1 + 1.1 * fade(0.06, 0.3, slope)) * noise(x / 18, z / 18 + 80) * (1 - bench) * (1 - sand);
  if (total > 1e-9) height += (level / total - height) * bench;
  if (loose > 0) height += loose * (0.1 * noise(x / 3.5, z / 3.5) + 0.04 * noise(x / 1.1, z / 1.1 + 20));
  height -= 0.2 * mud;
  if (trailSide < 1.8) {
    const groove = Math.exp(-(((trailSide - RUT_OFFSET) / 0.2) ** 2));
    height -= (1 - asphalt) * groove * (0.1 + 0.05 * noise(x / 6, z / 6 + 50) + 0.08 * mud);
  }

  out.height = height;
  out.bench = bench;
  out.asphalt = asphalt;
  out.mud = mud;
  out.dirt = 1 - asphalt - mud;
  out.trail = trail * (1 - asphalt);
  out.sand = sand * (1 - asphalt) * (1 - trail);
  return out;
}

const scratch = {};
export const height = (x, z) => sample(x, z, scratch).height;

export const ROAD_SURFACE = 0.045; // how far the tarmac is drawn above the ground
/** The ground as tyres meet it, on top of the tarmac. */
export const tyreGround = {
  sample(x, z, out) {
    sample(x, z, out);
    const crest = crestAt(x, z);
    if (crest !== null) return Object.assign(out, { height: crest + ROAD_SURFACE, asphalt: 1, dirt: 0, mud: 0, trail: 0, sand: 0 });
    out.height += ROAD_SURFACE * out.asphalt;
    return out;
  },
  height: (x, z) => tyreGround.sample(x, z, scratch).height,
};

/** Blend a surface property by how much of each zone is under the wheel. */
export function blend(ground, property) {
  return ground.asphalt * SURFACES.asphalt[property] + ground.dirt * SURFACES.dirt[property] + ground.mud * SURFACES.mud[property];
}

export const surfaceName = (ground) => Object.keys(SURFACES).reduce((a, b) => (ground[a] >= ground[b] ? a : b));

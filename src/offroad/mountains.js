import { MathUtils } from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { inMountains, REGION, TRACKS } from './region.js';

export const SURFACES = {
  // grip: peak friction coefficient; rolling: resistance / load; sink: metres under a resting wheel
  asphalt: { grip: 1.0, rolling: 0.015, sink: 0 },
  dirt: { grip: 0.7, rolling: 0.05, sink: 0.03 },
  mud: { grip: 0.42, rolling: 0.16, sink: 0.26 },
};

const RUT_OFFSET = 0.7; // half the jeep's track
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

let heights = null;
let loading = null;

export const setHeights = (decimetres) => { heights = decimetres; };
export const heightsReady = () => heights !== null;
export function loadHeights() {
  loading ??= fetch('mountains.bin')
    .then((response) => {
      if (!response.ok) throw new Error(`Mountain heights: HTTP ${response.status}`);
      return response.arrayBuffer();
    })
    .then((buffer) => setHeights(new Int16Array(buffer)))
    .catch((error) => {
      console.error(error);
      setTimeout(() => { loading = null; }, 5000);
    });
}

const curve = (t) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];

/** The bare hillside, smooth between survey points, with no roads or bumps. */
export function landHeight(x, z) {
  if (!heights || !inMountains(x, z)) return 0;
  const { x0, z0, step, columns, rows } = REGION;
  const across = (x - x0) / step;
  const down = (z - z0) / step;
  const [column, row] = [Math.floor(across), Math.floor(down)];
  const [u, v] = [curve(across - column), curve(down - row)];
  let height = 0;
  for (let j = 0; j < 4; j++) {
    const r = Math.min(rows - 1, Math.max(0, row + j - 1)) * columns;
    for (let i = 0; i < 4; i++) height += heights[r + Math.min(columns - 1, Math.max(0, column + i - 1))] * u[i] * v[j];
  }
  return height / 10;
}

const roadGrid = new Map();
const gridKey = (column, row) => column * 65536 + row;

const isUnpaved = (x, z, width) => width <= FOOTPATH_WIDTH
  || (width < NARROWEST_PAVED && Math.hypot(x - TRACKS.x, z - TRACKS.z) < TRACKS.radius);

let roadsVersion = 0;
export const roadsChanged = () => roadsVersion;
/** Every stretch of mountain road that is loaded, for drawing roads on far hillsides. */
export const roadPieces = () => new Set([...roadGrid.values()].flat());

export function addRoads(owner, roads) {
  for (const [x, z, u, v, width] of roads) {
    const length = Math.hypot(u - x, v - z);
    const middle = [(x + u) / 2, (z + v) / 2];
    if (!inMountains(...middle)) continue;
    roadsVersion++;
    const unpaved = isUnpaved(...middle, width);
    const count = Math.ceil(length / PIECE);
    for (let i = 0; i < count; i++) {
      const at = (t) => [x + ((u - x) * t) / count, z + ((v - z) * t) / count];
      const [a, b] = [at(i), at(i + 1)];
      const piece = {
        owner, unpaved, ax: a[0], az: a[1], dx: b[0] - a[0], dz: b[1] - a[1], half: width / 2, from: landHeight(...a), to: landHeight(...b),
      };
      piece.grade = Math.abs(piece.to - piece.from) / (length / count);
      const reach = piece.half + BANK;
      for (let c = Math.floor((Math.min(a[0], b[0]) - reach) / ROAD_CELL); c <= (Math.max(a[0], b[0]) + reach) / ROAD_CELL; c++) {
        for (let r = Math.floor((Math.min(a[1], b[1]) - reach) / ROAD_CELL); r <= (Math.max(a[1], b[1]) + reach) / ROAD_CELL; r++) {
          const key = gridKey(c, r);
          if (!roadGrid.has(key)) roadGrid.set(key, []);
          roadGrid.get(key).push(piece);
        }
      }
    }
  }
}

export function removeRoads(owner) {
  for (const [key, pieces] of roadGrid) {
    const left = pieces.filter((piece) => piece.owner !== owner);
    if (left.length === pieces.length) continue;
    if (left.length) roadGrid.set(key, left);
    else roadGrid.delete(key);
  }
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
    const { ax, az, dx, dz, half, from, to } = piece;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const distance = Math.hypot(x - ax - dx * t, z - az - dz * t);
    const edge = distance - half;
    if (edge >= BANK) continue;
    const share = 1 - fade(0.4, BANK, edge);
    const pull = share ** 6; // where roads meet, the one you are on wins without a step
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
  const mud = (1 - asphalt) * (1 - fade(0.5, 3, trailEdge)) * (1 - fade(0.05, 0.1, grade)) * fade(0.25, 0.5, noise(x / 22, z / 22 + 100));

  let height = landHeight(x, z) + 1.2 * noise(x / 18, z / 18 + 80) * (1 - bench);
  if (total > 1e-9) height += (level / total - height) * bench;
  height += (1 - asphalt) * (0.1 * noise(x / 3.5, z / 3.5) + 0.04 * noise(x / 1.1, z / 1.1 + 20)) - 0.2 * mud;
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
  return out;
}

const scratch = {};
export const height = (x, z) => sample(x, z, scratch).height;

/** Blend a surface property by how much of each zone is under the wheel. */
export function blend(ground, property) {
  return ground.asphalt * SURFACES.asphalt[property] + ground.dirt * SURFACES.dirt[property] + ground.mud * SURFACES.mud[property];
}

export const surfaceName = (ground) => Object.keys(SURFACES).reduce((a, b) => (ground[a] >= ground[b] ? a : b));

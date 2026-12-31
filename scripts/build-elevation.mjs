import fs from 'node:fs';
import zlib from 'node:zlib';
import { densify, M_PER_LAT, M_PER_LON, ORIGIN, round, toWorld } from './geometry.mjs';

const SOURCE = 'https://s3.amazonaws.com/elevation-tiles-prod/skadi/N10/N10E076.hgt.gz';
const CORNER = { north: 11, west: 76 };
const SAMPLES_PER_DEGREE = 3600;
const STEP = 40;
const CANOPY_REACH = 90;
const GROUND_SHARE = 0.28;
const SOFTNESS = 80;

const at = (path) => new URL(`../${path}`, import.meta.url);
const geo = JSON.parse(fs.readFileSync(at('src/world/geo.json')));
const { bounds } = geo;

const response = await fetch(SOURCE);
if (!response.ok) throw new Error(`Elevation download failed: ${response.status}`);
const survey = zlib.gunzipSync(Buffer.from(await response.arrayBuffer()));

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const sample = (row, column) => survey.readInt16BE((clamp(row, 0, SAMPLES_PER_DEGREE) * (SAMPLES_PER_DEGREE + 1) + clamp(column, 0, SAMPLES_PER_DEGREE)) * 2);
const [originX, originZ] = toWorld([ORIGIN.lat, ORIGIN.lon]);

function surveyedHeight(x, z) {
  const lat = ORIGIN.lat - (z - originZ) / M_PER_LAT;
  const lon = ORIGIN.lon + (x - originX) / M_PER_LON;
  const down = (CORNER.north - lat) * SAMPLES_PER_DEGREE;
  const across = (lon - CORNER.west) * SAMPLES_PER_DEGREE;
  const [row, column] = [Math.floor(down), Math.floor(across)];
  const [v, u] = [down - row, across - column];
  const edge = (r) => sample(r, column) * (1 - u) + sample(r, column + 1) * u;
  return edge(row) * (1 - v) + edge(row + 1) * v;
}

const offsets = (reach) => {
  const cells = Math.ceil(reach / STEP);
  const range = Array.from({ length: cells * 2 + 1 }, (_, i) => (i - cells) * STEP);
  return range.flatMap((dx) => range.map((dz) => [dx, dz])).filter(([dx, dz]) => Math.hypot(dx, dz) <= reach);
};
const canopyWindow = offsets(CANOPY_REACH);
const softWindow = offsets(SOFTNESS * 2.5).map(([dx, dz]) => [dx, dz, Math.exp(-(dx * dx + dz * dz) / (2 * SOFTNESS * SOFTNESS))]);
const totalWeight = softWindow.reduce((sum, [, , weight]) => sum + weight, 0);

const remembered = new Map();
function bareGround(x, z) {
  const key = `${x},${z}`;
  if (!remembered.has(key)) {
    const nearby = canopyWindow.map(([dx, dz]) => surveyedHeight(x + dx, z + dz)).sort((a, b) => a - b);
    remembered.set(key, nearby[Math.floor(nearby.length * GROUND_SHARE)]);
  }
  return remembered.get(key);
}
const softened = (x, z) => softWindow.reduce((sum, [dx, dz, weight]) => sum + bareGround(x + dx, z + dz) * weight, 0) / totalWeight;

const columns = Math.ceil((bounds.x1 - bounds.x0) / STEP) + 1;
const rows = Math.ceil((bounds.z1 - bounds.z0) / STEP) + 1;
const rawHeights = Float64Array.from({ length: rows * columns }, (_, i) => (
  softened(bounds.x0 + (i % columns) * STEP, bounds.z0 + Math.floor(i / columns) * STEP)
));

// Gentle Periyar floodplain grading so bridge/rail approaches stay smoothly drivable
// and SRTM riverbank bluff spikes don't exceed road/rail grade limits.
const bigWater = (geo.water || []).filter((p) => p.length > 60);
const bankPoints = bigWater.flatMap((poly) => densify([...poly, poly[0]], 35));
const RIVER_LEVEL = 4.5;
const FLOODPLAIN_INNER = 60;
const FLOODPLAIN_OUTER = 460;
const GRID_CELL = 120;
const bankGrid = new Map();
for (const pt of bankPoints) {
  const k = `${Math.floor(pt[0] / GRID_CELL)},${Math.floor(pt[1] / GRID_CELL)}`;
  let arr = bankGrid.get(k);
  if (!arr) { arr = []; bankGrid.set(k, arr); }
  arr.push(pt);
}
function distToRiver(x, z) {
  const gx = Math.floor(x / GRID_CELL);
  const gz = Math.floor(z / GRID_CELL);
  let best = FLOODPLAIN_OUTER;
  for (let dz = -4; dz <= 4; dz++) {
    for (let dx = -4; dx <= 4; dx++) {
      const list = bankGrid.get(`${gx + dx},${gz + dz}`);
      if (!list) continue;
      for (const [px, pz] of list) {
        const d = Math.hypot(x - px, z - pz);
        if (d < best) best = d;
      }
    }
  }
  return best;
}

const ease = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Also ensure Aluva Mahadeva Temple / Manappuram sits dry (~1.2m above RIVER_LEVEL)
const temple = geo.aluvaLandmarks?.['aluva-mahadeva-temple'];
for (let i = 0; i < rawHeights.length; i++) {
  const x = bounds.x0 + (i % columns) * STEP;
  const z = bounds.z0 + Math.floor(i / columns) * STEP;
  const d = distToRiver(x, z);
  if (d < FLOODPLAIN_OUTER && rawHeights[i] > RIVER_LEVEL) {
    const keep = ease(FLOODPLAIN_INNER, FLOODPLAIN_OUTER, d);
    rawHeights[i] = RIVER_LEVEL + (rawHeights[i] - RIVER_LEVEL) * keep;
  }
  if (temple) {
    const td = Math.hypot(x - temple.x, z - temple.z);
    if (td < 220) {
      const dryTarget = RIVER_LEVEL + 1.4;
      if (rawHeights[i] < dryTarget) {
        rawHeights[i] += (dryTarget - rawHeights[i]) * (1 - ease(90, 220, td));
      }
    }
  }
}

// Smooth slightly once more after floodplain grading
const heights = Array.from({ length: rows * columns }, (_, i) => {
  const c = i % columns;
  const r = Math.floor(i / columns);
  let sum = 0;
  let w = 0;
  for (let dr = -1; dr <= 1; dr++) {
    const rr = clamp(r + dr, 0, rows - 1);
    for (let dc = -1; dc <= 1; dc++) {
      const cc = clamp(c + dc, 0, columns - 1);
      const wt = dr === 0 && dc === 0 ? 4 : Math.abs(dr) + Math.abs(dc) === 1 ? 2 : 1;
      sum += rawHeights[rr * columns + cc] * wt;
      w += wt;
    }
  }
  return round(sum / w);
});

fs.writeFileSync(at('src/world/elevation.json'), JSON.stringify({ step: STEP, columns, rows, heights }));
console.log({ columns, rows, lowest: Math.min(...heights), highest: Math.max(...heights) });

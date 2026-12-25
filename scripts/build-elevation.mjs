import fs from 'node:fs';
import zlib from 'node:zlib';
import { M_PER_LAT, M_PER_LON, ORIGIN, round, toWorld } from './geometry.mjs';

const SOURCE = 'https://s3.amazonaws.com/elevation-tiles-prod/skadi/N10/N10E076.hgt.gz';
const CORNER = { north: 11, west: 76 };
const SAMPLES_PER_DEGREE = 3600;
const STEP = 30;
const CANOPY_REACH = 75;
const GROUND_SHARE = 0.35;
const SOFTNESS = 40;

const at = (path) => new URL(`../${path}`, import.meta.url);
const { bounds } = JSON.parse(fs.readFileSync(at('src/geo.json')));

const response = await fetch(SOURCE);
if (!response.ok) throw new Error(`Elevation download failed: ${response.status}`);
const survey = zlib.gunzipSync(Buffer.from(await response.arrayBuffer()));

const sample = (row, column) => survey.readInt16BE((row * (SAMPLES_PER_DEGREE + 1) + column) * 2);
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
const heights = Array.from({ length: rows * columns }, (_, i) => (
  round(softened(bounds.x0 + (i % columns) * STEP, bounds.z0 + Math.floor(i / columns) * STEP))
));
fs.writeFileSync(at('src/elevation.json'), JSON.stringify({ step: STEP, columns, rows, heights }));
console.log({ columns, rows, lowest: Math.min(...heights), highest: Math.max(...heights) });

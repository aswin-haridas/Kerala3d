// Heights for the Munnar mountains. Usage: node scripts/build-mountains.mjs [already-downloaded.hgt.gz]
import fs from 'node:fs';
import zlib from 'node:zlib';
import { REGION } from '../src/offroad/region.js';
import { M_PER_LAT, M_PER_LON, ORIGIN, toWorld } from './geometry.mjs';

const SOURCE = 'https://s3.amazonaws.com/elevation-tiles-prod/skadi/N10/N10E077.hgt.gz';
const CORNER = { north: 11, west: 77 };
const PER_DEGREE = 3600;
const SOFTNESS = 35;

async function download() {
  const response = await fetch(SOURCE);
  if (!response.ok) throw new Error(`Elevation download failed: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}
const survey = zlib.gunzipSync(process.argv[2] ? fs.readFileSync(process.argv[2]) : await download());
const [originX, originZ] = toWorld([ORIGIN.lat, ORIGIN.lon]);

function surveyed(x, z) {
  const down = (CORNER.north - (ORIGIN.lat - (z - originZ) / M_PER_LAT)) * PER_DEGREE;
  const across = (ORIGIN.lon + (x - originX) / M_PER_LON - CORNER.west) * PER_DEGREE;
  const [row, column] = [Math.floor(down), Math.floor(across)];
  if (row < 0 || column < 0 || row >= PER_DEGREE || column >= PER_DEGREE) throw new Error(`${x}, ${z} is outside the survey`);
  const at = (r, c) => survey.readInt16BE((r * (PER_DEGREE + 1) + c) * 2);
  const [v, u] = [down - row, across - column];
  return (at(row, column) * (1 - u) + at(row, column + 1) * u) * (1 - v) + (at(row + 1, column) * (1 - u) + at(row + 1, column + 1) * u) * v;
}

const reach = [-50, -25, 0, 25, 50];
const window = reach.flatMap((dx) => reach.map((dz) => [dx, dz, Math.exp(-(dx * dx + dz * dz) / (2 * SOFTNESS ** 2))]));
const weight = window.reduce((sum, [, , w]) => sum + w, 0);
const inside = (value, low, high) => Math.max(low, Math.min(high, value));
const [x1, z1] = [REGION.x0 + (REGION.columns - 1) * REGION.step, REGION.z0 + (REGION.rows - 1) * REGION.step];

const heights = new Int16Array(REGION.columns * REGION.rows); // decimetres
for (let row = 0, i = 0; row < REGION.rows; row++) {
  for (let column = 0; column < REGION.columns; column++, i++) {
    const [x, z] = [REGION.x0 + column * REGION.step, REGION.z0 + row * REGION.step];
    const height = window.reduce((sum, [dx, dz, w]) => sum + w * surveyed(inside(x + dx, REGION.x0, x1), inside(z + dz, REGION.z0, z1)), 0) / weight;
    // The rest of the state is flat at zero, so the mountains ease down to it at the border.
    const t = Math.min(1, Math.min(x - REGION.x0, x1 - x, z - REGION.z0, z1 - z) / REGION.edge);
    heights[i] = Math.round(height * 10 * t * t * (3 - 2 * t));
  }
}
fs.writeFileSync(new URL('../public/mountains.bin', import.meta.url), heights);
console.log({ highest: heights.reduce((a, b) => Math.max(a, b)) / 10, bytes: heights.byteLength });

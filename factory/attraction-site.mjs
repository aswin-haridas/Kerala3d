import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { existsSync } from 'node:fs';
import { toWorld } from './map/scripts/geometry.mjs';
import { inOriginal, packKey } from './map/src/world/kerala.js';
import { inMountains } from './map/src/offroad/region.js';

const CELL = 1040;
const REACH = 900;
const CAR_ROAD = 3.5;
const [latitude, longitude, radius] = process.argv.slice(2).map(Number);
const [x, z] = toWorld([latitude, longitude]).map((value) => Math.round(value * 10) / 10);
if (inOriginal(x, z)) throw new Error('Inside the detailed Kochi area');
if (inMountains(x, z)) throw new Error('Inside the mountain area');

const packs = new Set([-REACH, 0, REACH].flatMap((dx) => [-REACH, 0, REACH]
  .map((dz) => packKey(Math.floor((x + dx) / CELL), Math.floor((z + dz) / CELL)))));
const segments = [];
for (const name of packs) {
  const path = `public/kerala/${name}.bin`;
  if (!existsSync(path)) continue;
  for (const record of Object.values(JSON.parse(gunzipSync(await readFile(path)))).flat()) {
    if (record[0] / 10 < CAR_ROAD) continue;
    for (let i = 1; i + 3 < record.length; i += 2) {
      const [ax, az, bx, bz] = record.slice(i, i + 4).map((value, n) => value / 10 - (n % 2 ? z : x));
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 10));
      for (let n = 0; n < steps; n++) {
        const at = (share) => [ax + (bx - ax) * share, az + (bz - az) * share];
        segments.push([...at(n / steps), ...at((n + 1) / steps), record[0] / 10]);
      }
    }
  }
}
const middle = ([ax, az, bx, bz]) => [(ax + bx) / 2, (az + bz) / 2];
const outside = segments.filter((segment) => Math.hypot(...middle(segment)) > radius + 12);
if (!outside.length) throw new Error('No road nearby');
const nearest = outside.reduce((best, next) => (Math.hypot(...middle(next)) < Math.hypot(...middle(best)) ? next : best));
const [sx, sz] = middle(nearest);
const [dx, dz] = [nearest[2] - nearest[0], nearest[3] - nearest[1]];
const facing = dx * -sx + dz * -sz >= 0 ? 1 : -1;
const round = (value) => Math.round(value * 10) / 10;
const roads = segments.filter((segment) => Math.hypot(...middle(segment)) < radius * 1.35 + 20).map((segment) => segment.map(round));
console.log(JSON.stringify({ x, z, start: [round(x + sx), round(z + sz), Math.round(Math.atan2(dx * facing, dz * facing) * 1e4) / 1e4], roads }));

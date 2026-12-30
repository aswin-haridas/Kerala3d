import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const FOLDER = new URL('../../public/kerala/', import.meta.url);
const INDEX = new URL('../../src/world/kerala.json', import.meta.url);
const AUDIT_VERSION = 1;
const BUCKET = 200;
const TIGHT = 12;
const PACKS_KEPT = 500;

const side = (ax, az, bx, bz, x, z) => Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax));

const crosses = ([ax, az, bx, bz], [cx, cz, dx, dz]) => (
  side(ax, az, bx, bz, cx, cz) !== side(ax, az, bx, bz, dx, dz)
  && side(cx, cz, dx, dz, ax, az) !== side(cx, cz, dx, dz, bx, bz)
);

function distance(x, z, [ax, az, bx, bz]) {
  const dx = bx - ax;
  const dz = bz - az;
  const share = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - share * dx, z - az - share * dz);
}

const isTight = (wall, road) => Math.min(
  distance(wall[0], wall[1], road), distance(wall[2], wall[3], road),
  distance(road[0], road[1], wall), distance(road[2], road[3], wall),
) < TIGHT;

function* bucketsOf([ax, az, bx, bz], margin) {
  const bucket = (value) => Math.floor(value / BUCKET);
  for (let i = bucket(Math.min(ax, bx) - margin); i <= bucket(Math.max(ax, bx) + margin); i++) {
    for (let j = bucket(Math.min(az, bz) - margin); j <= bucket(Math.max(az, bz) + margin); j++) yield `${i}_${j}`;
  }
}

export function roadGrid(cellLists) {
  const grid = new Map();
  for (const records of cellLists) {
    for (const record of records) {
      if (record[0] < 0) continue;
      for (let i = 1; i + 3 < record.length; i += 2) {
        const road = record.slice(i, i + 4);
        for (const key of bucketsOf(road, TIGHT)) {
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(road);
        }
      }
    }
  }
  return grid;
}

export function auditCell(records, grid, seen = new Set()) {
  const remove = [];
  const open = [];
  records.forEach((record, place) => {
    if (record[0] > 0) return;
    const ring = record[1];
    const outline = ring.join();
    if (seen.has(outline)) {
      remove.push(place);
      return;
    }
    seen.add(outline);
    let tight = false;
    for (let i = 0; i < ring.length; i += 2) {
      const next = (i + 2) % ring.length;
      const wall = [ring[i], ring[i + 1], ring[next], ring[next + 1]];
      for (const key of bucketsOf(wall, 0)) {
        for (const road of grid.get(key) ?? []) {
          if (crosses(wall, road)) {
            remove.push(place);
            return;
          }
          tight ||= isTight(wall, road);
        }
      }
    }
    if (tight) open.push(place);
  });
  return { remove, open };
}

function createPackReader() {
  const packs = new Map();
  return (name) => {
    if (!packs.has(name)) packs.set(name, JSON.parse(gunzipSync(readFileSync(new URL(`${name}.bin`, FOLDER)))));
    if (packs.size > PACKS_KEPT) packs.delete(packs.keys().next().value);
    return packs.get(name);
  };
}

const neighbours = (key) => {
  const [i, j] = key.split('_').map(Number);
  return [-1, 0, 1].flatMap((di) => [-1, 0, 1].map((dj) => [i + di, j + dj]));
};

function auditAll(index) {
  const known = new Set(index.groups);
  const read = createPackReader();
  const fixes = { source: index.sourceSHA256, version: AUDIT_VERSION, remove: {}, open: {} };
  const recordsAt = ([i, j]) => {
    const pack = `${Math.floor(i / 4)}_${Math.floor(j / 4)}`;
    return known.has(pack) ? read(pack)[`${i}_${j}`] ?? [] : [];
  };
  for (const name of index.groups) {
    const seen = new Set();
    for (const [key, records] of Object.entries(read(name))) {
      if (!records.some(([value]) => value < 0)) continue;
      const { remove, open } = auditCell(records, roadGrid(neighbours(key).map(recordsAt)), seen);
      if (remove.length) fixes.remove[key] = remove;
      if (open.length) fixes.open[key] = open;
    }
  }
  return fixes;
}

function main() {
  const index = JSON.parse(readFileSync(INDEX));
  const file = new URL('fixes.json', FOLDER);
  const previous = JSON.parse(readFileSync(file));
  if (previous.source === index.sourceSHA256 && previous.version === AUDIT_VERSION) {
    console.log('Audit is up to date');
    return;
  }
  const fixes = auditAll(index);
  writeFileSync(file, `${JSON.stringify(fixes)}\n`);
  const count = (cells) => Object.values(cells).flat().length;
  console.log(`Removed ${count(fixes.remove)} buildings that block roads or repeat, opened ${count(fixes.open)} walls beside narrow roads`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();

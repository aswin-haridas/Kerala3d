import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { cellRecords, cellRoads } from '../../src/world/kerala.js';
import { clearOutline, footprintArea, isOnRoad, ringsOf, roadsAround, roadsNear } from '../../src/world/keralaDetail.js';

const FOLDER = new URL('../../public/kerala/', import.meta.url);
const INDEX = new URL('../../src/world/kerala.json', import.meta.url);
const AUDIT_VERSION = 3;
const WORTH_KEEPING = 0.4;
const PACKS_KEPT = 500;

export const roadGrid = (cellLists) => roadsNear(cellLists.flatMap((records) => cellRoads(records)));

/** Finds the buildings that the game, which only knows the cell's own roads, cannot cut clear of every road. */
export function auditCell(records, grid, seen = new Set()) {
  const remove = [];
  const near = roadGrid([records]);
  records.forEach((record, place) => {
    if (record[0] > 0) return;
    const mapped = ringsOf(record);
    const outline = clearOutline(mapped, near);
    const repeated = seen.has(record[1].join());
    seen.add(record[1].join());
    const roads = roadsAround(mapped, grid);
    if (repeated || footprintArea(outline) < WORTH_KEEPING * footprintArea(mapped) || roads.some((road) => isOnRoad(outline, road))) remove.push(place);
  });
  return remove;
}

function createPackReader() {
  const packs = new Map();
  return (name) => {
    if (!packs.has(name)) {
      const cells = Object.entries(JSON.parse(gunzipSync(readFileSync(new URL(`${name}.bin`, FOLDER)))));
      packs.set(name, Object.fromEntries(cells.map(([key, mapped]) => [key, cellRecords(mapped, key)])));
    }
    if (packs.size > PACKS_KEPT) packs.delete(packs.keys().next().value);
    return packs.get(name);
  };
}

const cellAt = (key) => key.split('_').map(Number);
const neighbours = (key) => {
  const [i, j] = cellAt(key);
  return [-1, 0, 1].flatMap((di) => [-1, 0, 1].map((dj) => [i + di, j + dj]));
};

function auditAll(index) {
  const known = new Set(index.groups);
  const read = createPackReader();
  const fixes = { source: index.sourceSHA256, version: AUDIT_VERSION, remove: {} };
  const recordsAt = ([i, j]) => {
    const pack = `${Math.floor(i / 4)}_${Math.floor(j / 4)}`;
    return known.has(pack) ? read(pack)[`${i}_${j}`] ?? [] : [];
  };
  for (const name of index.groups) {
    const seen = new Set();
    for (const key of Object.keys(read(name))) {
      const records = recordsAt(cellAt(key));
      if (!records.some(([value]) => value < 0)) continue;
      const remove = auditCell(records, roadGrid(neighbours(key).map(recordsAt)), seen);
      if (remove.length) fixes.remove[key] = remove;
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
  console.log(`Removed ${Object.values(fixes.remove).flat().length} buildings that block roads or repeat`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();

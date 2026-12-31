import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { inOriginal, locationLabel } from './map/src/world/kerala.js';

const index = JSON.parse(fs.readFileSync('src/world/kerala.json'));
const span = index.cellSize * 4;
const areas = [];
for (const key of index.groups) {
  const [i, j] = key.split('_').map(Number);
  const cells = Object.entries(JSON.parse(gunzipSync(fs.readFileSync(`public/kerala/${key}.bin`)))).map(([cell, records]) => {
    const footprints = records.filter(([value]) => value < 0);
    const buildings = footprints.filter(([, [x, z]]) => !inOriginal(x / 10, z / 10)).length;
    return { cell, buildings, inside: footprints.length - buildings, roads: records.length - footprints.length };
  });
  const total = (field) => cells.reduce((sum, cell) => sum + cell[field], 0);
  if (!total('roads') || (total('inside') && !total('buildings'))) continue;
  const busiest = cells.reduce((best, cell) => (cell.buildings + cell.roads / 1000 > best.buildings + best.roads / 1000 ? cell : best));
  areas.push({ key, near: locationLabel((i + 0.5) * span, (j + 0.5) * span), buildings: total('buildings'), roads: total('roads'), cell: busiest.cell });
}
areas.sort((a, b) => b.buildings - a.buildings || b.roads - a.roads);
fs.writeFileSync('../areas.json', JSON.stringify(areas));
console.log(areas.length, areas.slice(0, 2));

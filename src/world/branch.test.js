import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { branchPath, DECK_DEPTH } from './branch.js';
import { closestOnLine, resample } from '../geometry/polyline.js';

const geo = JSON.parse(readFileSync(new URL('./geo.json', import.meta.url)));
const path = resample(branchPath(geo.metroBranch, geo.highwayEast), 1);

const headroomOver = (line, reach) => path
  .filter(([x, z]) => closestOnLine(x, z, line).distance < reach)
  .reduce((least, [, , y]) => Math.min(least, y - DECK_DEPTH), Infinity);

test('every lane under the yard branch has room for a lorry', () => {
  const tight = geo.roads.map(({ points, width }) => headroomOver(points, width / 2)).filter((room) => room < 4.5);
  assert.deepEqual(tight, []);
});

test('the branch clears the overhead wires of the main railway', () => {
  geo.railTracks.forEach((track) => assert.ok(headroomOver(track, 2) > 7.5, `${headroomOver(track, 2)}`));
});

test('the branch reaches the ground at the yard without a steep drop', () => {
  assert.ok(path.at(-1)[2] < 0.5);
  path.slice(1).forEach(([, , y], i) => assert.ok(path[i][2] - y < 0.035 * 1.1, `${i}`));
});

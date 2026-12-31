import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoadPaths, follow, joinRoads } from './roadPaths.js';

const pieces = [[0, 0, 10, 0, 4], [10, 0, 20, 0, 4], [20, 0, 20, 30, 6]];

test('road pieces join into lines, split where the width changes', () => {
  const paths = joinRoads(pieces);
  assert.deepEqual(paths.map(({ points, half }) => [points.length, half]), [[3, 2], [2, 3]]);
});

test('a traveller turns onto the joining road, then back at the dead end', () => {
  const paths = createRoadPaths([], () => 0);
  paths.setRoads([pieces]);
  const { path, i } = paths.pick(0, 0, 12);
  const walker = { path, i, dir: 1, along: 0 };
  assert.deepEqual(follow(walker, 15, paths), { x: 15, z: 0, dx: 1, dz: 0 });
  assert.deepEqual(follow(walker, 10, paths), { x: 20, z: 5, dx: 0, dz: 1 });
  assert.deepEqual(follow(walker, 30, paths), { x: 20, z: 25, dx: 0, dz: -1 });
  assert.equal(paths.pick(500, 500, 50), null);
});

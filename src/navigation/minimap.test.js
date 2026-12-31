import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPAWN } from '../world/mapData.js';
import { keepInRing, shapesNear } from './minimap.js';

test('the minimap finds roads at home and nothing far outside the detailed map', () => {
  assert.ok(shapesNear(SPAWN.x, SPAWN.z, 95).length > 0);
  assert.equal(shapesNear(100000, 100000, 95).length, 0);
});

test('far-off places are pulled to the edge of the round map, near ones stay put', () => {
  assert.deepEqual(keepInRing(210, 190, 400), [210, 190]);
  assert.deepEqual(keepInRing(200, 200, 400), [200, 200]);
  const [x, y] = keepInRing(1200, 1200, 400);
  assert.ok(Math.abs(Math.hypot(x - 200, y - 200) - 174) < 1e-9);
  assert.equal(x, y);
});

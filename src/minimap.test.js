import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPAWN } from './mapData.js';
import { shapesNear } from './minimap.js';

test('the minimap finds roads at home and nothing far outside the detailed map', () => {
  assert.ok(shapesNear(SPAWN.x, SPAWN.z, 95).length > 0);
  assert.equal(shapesNear(100000, 100000, 95).length, 0);
});

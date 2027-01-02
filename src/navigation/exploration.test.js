import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoadExploration } from './exploration.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test('counts a road segment after driving within reach and saves explored progress', () => {
  const storage = memoryStorage();
  const exploration = createRoadExploration([[60, 0, 0, 5, 0, 5, 0]], storage);
  assert.equal(exploration.totalMetres, 40);
  assert.equal(exploration.percent(), 0);

  assert.equal(exploration.update(0, 0, 1000), true);
  assert.equal(exploration.percent(), 50);
  exploration.update(0, 0, 7000);

  const restored = createRoadExploration([[60, 0, 0, 5, 0, 5, 0]], storage);
  assert.equal(restored.percent(), 50);
  assert.equal(restored.update(0, 0), false);
});

test('does not mark roads when the player is beyond the road reach', () => {
  const exploration = createRoadExploration([[60, 0, 0, 5, 0]], memoryStorage());
  assert.equal(exploration.update(0, 20), false);
  assert.equal(exploration.percent(), 0);
});

test('includes detailed local streets that are absent from the statewide overview', () => {
  const exploration = createRoadExploration([], memoryStorage(), [[[0, 0], [100, 0]]]);
  assert.equal(exploration.totalMetres, 100);
  assert.equal(exploration.update(40, 0), true);
  assert.ok(exploration.percent() > 0);
});

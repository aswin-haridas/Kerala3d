import assert from 'node:assert/strict';
import { test } from 'node:test';
import { starts } from './kerala.js';
import { tileAt, tileBounds, zoomFor } from './satellite.js';

test('every district start lies inside its own satellite tile', () => {
  for (const [name, [x, z]] of Object.entries(starts)) {
    const { x0, x1, z0, z1 } = tileBounds(...tileAt(x, z, 14), 14);
    assert.ok(x0 <= x && x < x1 && z0 <= z && z < z1, name);
  }
});

test('a known place maps to its published tile', () => {
  assert.deepEqual(tileAt(176.77, -49.49, 14), [11666, 7730]);
});

test('zoom follows the view and stays within the imagery', () => {
  assert.equal(zoomFor(0.5), 14);
  assert.equal(zoomFor(9.4), 14);
  assert.equal(zoomFor(600), 8);
  assert.equal(zoomFor(1e6), 5);
});

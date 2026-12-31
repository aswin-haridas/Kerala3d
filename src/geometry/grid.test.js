import assert from 'node:assert/strict';
import test from 'node:test';
import { clearView, cutClear } from './grid.js';

const road = (x, reach) => Array.from({ length: 21 }, (_, i) => ({ x, z: i * 3 - 30, reach }));

test('a footprint across a road keeps only its larger side', () => {
  assert.deepEqual(cutClear(40, 20, road(-10, 3)), { x0: -7, x1: 20, z0: -10, z1: 10 });
});

test('a footprint beside a road stays whole', () => {
  assert.deepEqual(cutClear(10, 20, road(-9, 3)), { x0: -5, x1: 5, z0: -10, z1: 10 });
});

test('a footprint the road leaves no room for is dropped', () => {
  assert.equal(cutClear(8, 8, road(0, 3)), null);
});

test('the camera stops short of a building but looks over a garden wall', () => {
  const see = (box) => clearView(() => [box], 0, 0, 0, -1, 7);
  assert.ok(Math.abs(see({ x: 0, z: -5, hw: 4, hd: 0.1, tall: true }) - 4.55) < 1e-9);
  assert.equal(see({ x: 0, z: -5, hw: 4, hd: 0.1 }), 7);
  assert.equal(see({ x: 9, z: -5, hw: 4, hd: 4 }), 7);
});

test('the clear view changes smoothly while passing a turned building', () => {
  const box = { x: 2, z: -5, hw: 4, hd: 3, r: 0.3, tall: true };
  const reaches = Array.from({ length: 50 }, (_, i) => clearView(() => [box], 0, i * 0.02, 0, -1, 7));
  reaches.slice(1).forEach((reach, i) => assert.ok(Math.abs(reach - reaches[i]) < 0.03));
});

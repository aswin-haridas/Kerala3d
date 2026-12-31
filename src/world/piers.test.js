import test from 'node:test';
import assert from 'node:assert/strict';
import { pierFeet } from './piers.js';

const pierAt = (x, y = 10) => ({ x, z: 0, y, rx: 1, rz: 0 });
const offRoad = (x) => x < -5 || x > 5;

test('a pier on open ground stays where it is', () => {
  assert.deepEqual(pierFeet(pierAt(9), offRoad).map(({ x }) => x), [9]);
});

test('a pier just inside the kerb steps off the road', () => {
  assert.deepEqual(pierFeet(pierAt(4.5), offRoad).map(({ x }) => x), [5.25]);
});

test('a high pier in a lane becomes a portal with a foot on each side', () => {
  assert.deepEqual(pierFeet(pierAt(1), offRoad).map(({ x }) => x), [5.25, -5.25]);
});

test('a low pier in a lane is left out', () => {
  assert.deepEqual(pierFeet(pierAt(1, 3), offRoad), []);
});

test('a pier with no free ground in reach is left out', () => {
  assert.deepEqual(pierFeet(pierAt(0), () => false), []);
});

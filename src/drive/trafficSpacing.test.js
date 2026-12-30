import assert from 'node:assert/strict';
import test from 'node:test';
import { nextTrafficPosition } from './trafficSpacing.js';

const curve = {};
const vehicle = (meters, options = {}) => ({
  t: meters / 100,
  curve,
  curveLen: 100,
  laneOffset: 2,
  dir: 1,
  placed: true,
  box: { hd: 2 },
  ...options,
});

test('traffic queues behind stopped vehicles in either direction', () => {
  for (const dir of [1, -1]) {
    const follower = vehicle(50, { dir });
    const bus = vehicle(50 + dir * 10, { dir, box: { hd: 5 } });
    const adjacent = vehicle(50 + dir, { dir, laneOffset: 6 });
    const next = nextTrafficPosition(follower, [follower, bus, adjacent], 3, 0.5, 850);
    assert.ok(Math.abs(next.travel - 1) < 1e-9);
    follower.t = next.t;
    assert.ok(nextTrafficPosition(follower, [bus], 3, 0.5, 850).travel < 1e-9);
  }
});

test('recycling waits for a clear space at the other end of the highway window', () => {
  const follower = vehicle(79, { roams: true });
  const occupied = vehicle(22);
  assert.deepEqual(nextTrafficPosition(follower, [occupied], 2, 0.5, 30), {
    t: follower.t, travel: 0, canPlace: true,
  });
  occupied.t = 0.35;
  const next = nextTrafficPosition(follower, [occupied], 2, 0.5, 30);
  assert.ok(Math.abs(next.t - 0.21) < 1e-9);
  assert.equal(next.travel, 2);
});

test('initial placement waits when the starting space is occupied', () => {
  const follower = vehicle(49, { placed: false });
  assert.equal(nextTrafficPosition(follower, [vehicle(50)], 0.2, 0.5, 850).canPlace, false);
});

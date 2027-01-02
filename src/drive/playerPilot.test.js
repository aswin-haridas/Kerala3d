import test from 'node:test';
import assert from 'node:assert/strict';
import { playerGuidance, playerPedal } from './playerPilot.js';

test('steers toward the left lane and brakes for a stopped car', () => {
  const guide = playerGuidance({ x: 0, z: 0, heading: 0, speed: 5 },
    [{ a: [0, 0], b: [0, 20], halfWidth: 3 }],
    [{ x: 0, z: 6, hw: 1, hd: 2 }]);
  assert.ok(guide.steer > 0);
  assert.equal(playerPedal(5, guide, 'accelerate'), -1);
  assert.equal(playerPedal(0, null, 'accelerate'), 0);
});

test('coasts on stale decisions and never reverses to brake', () => {
  const guide = { gap: Infinity, cruise: 8 };
  assert.equal(playerPedal(0, guide, 'brake'), 0);
  assert.equal(playerPedal(4, guide, undefined), 0);
  assert.equal(playerPedal(0, guide, 'accelerate'), 1);
});

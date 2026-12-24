import assert from 'node:assert/strict';
import test from 'node:test';
import { flashStrength } from './backfire.js';

test('a pop flashes at full strength, fades and goes out', () => {
  assert.equal(flashStrength(0.8, 0), 0.8);
  assert.ok(flashStrength(0.8, 0.06) < 0.8);
  assert.ok(flashStrength(0.8, 0.06) > 0);
  assert.equal(flashStrength(0.8, 0.2), 0);
  assert.equal(flashStrength(0, Infinity), 0);
});

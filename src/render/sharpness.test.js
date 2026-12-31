import assert from 'node:assert/strict';
import test from 'node:test';
import { createSharpness } from './sharpness.js';

function play(frameMsAt, highest = 1.5) {
  const sharpness = createSharpness(highest);
  let ratio = highest;
  for (let i = 0; i < 1200; i++) ratio = sharpness.sample(frameMsAt(ratio)) ?? ratio;
  return ratio;
}

test('a fast computer keeps full sharpness', () => {
  assert.equal(play(() => 16.7), 1.5);
});

test('a slow graphics chip gets a lower resolution until frames are quick enough', () => {
  assert.equal(play((ratio) => 18 * ratio * ratio), 1);
});

test('full sharpness returns when a lower resolution does not help', () => {
  assert.equal(play(() => 33.3), 1.5);
});

test('resolution never drops below the lowest step', () => {
  assert.equal(play((ratio) => 200 * ratio * ratio), 0.75);
});

test('a very slow computer goes straight to the lowest step', () => {
  const sharpness = createSharpness(1.5);
  const changes = Array.from({ length: 60 }, () => sharpness.sample(120)).filter(Boolean);
  assert.deepEqual(changes, [0.75]);
});

test('a busy street that hides the gain does not stop later tries', () => {
  const sharpness = createSharpness(1.5);
  let ratio = 1.5;
  for (let i = 0; i < 2000; i++) ratio = sharpness.sample(i < 60 ? 30 : i < 120 ? 60 : 30 * ratio) ?? ratio;
  assert.equal(ratio, 0.75);
});

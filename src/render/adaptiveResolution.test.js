import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdaptiveResolution } from './adaptiveResolution.js';

const sampleWindow = (controller, interval, frames = 60) => {
  for (let i = 0; i < frames; i++) controller.sample(interval);
};

test('drops render scale after repeated missed 60 Hz deadlines', () => {
  const changes = [];
  const controller = createAdaptiveResolution(1, (scale) => changes.push(scale));
  sampleWindow(controller, 21);
  assert.equal(controller.scale, 0.9);
  assert.deepEqual(changes, [0.9]);
});

test('does not lower resolution for small 60 Hz timestamp jitter', () => {
  const controller = createAdaptiveResolution(1);
  sampleWindow(controller, 17.6);
  assert.equal(controller.scale, 1);
});

test('restores resolution slowly after a stable run and never crosses its limits', () => {
  const changes = [];
  const controller = createAdaptiveResolution(0.9, (scale) => changes.push(scale));
  for (let i = 0; i < 5; i++) sampleWindow(controller, 16.67);
  assert.equal(controller.scale, 0.9);
  sampleWindow(controller, 16.67);
  assert.equal(controller.scale, 0.95);

  for (let i = 0; i < 20; i++) sampleWindow(controller, 21);
  assert.equal(controller.scale, 0.35);
  sampleWindow(controller, 21);
  assert.equal(controller.scale, 0.35);
});

test('reaches the emergency render scale only while 60 Hz deadlines stay missed', () => {
  const controller = createAdaptiveResolution(1);
  for (let i = 0; i < 8; i++) sampleWindow(controller, 21);
  assert.equal(controller.scale, 0.35);
  for (let i = 0; i < 6; i++) sampleWindow(controller, 16.67);
  assert.equal(controller.scale, 0.4);
});

test('signals sustained overload once after reaching the render scale floor', () => {
  let saturated = 0;
  const controller = createAdaptiveResolution(0.35, () => {}, () => saturated++);
  sampleWindow(controller, 21);
  assert.equal(saturated, 0);
  sampleWindow(controller, 21);
  assert.equal(saturated, 1);
  sampleWindow(controller, 21);
  assert.equal(saturated, 1);
});

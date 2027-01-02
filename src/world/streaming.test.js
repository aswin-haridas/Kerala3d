import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, PerspectiveCamera } from 'three';
import { createTileStream, detailRangesFor } from './streaming.js';
import { setViewDistance } from '../render/viewDistance.js';

setViewDistance('low');

test('Low builds close detail in a smaller radius and keeps the detail exit hysteresis', () => {
  assert.deepEqual(detailRangesFor('low'), { enter: 240, leave: 320 });
  assert.deepEqual(detailRangesFor('medium'), { enter: 400, leave: 500 });
  assert.deepEqual(detailRangesFor('high'), { enter: 400, leave: 500 });
});

test('preload follows driving direction, cancels distant downloads and follows the map camera', async (t) => {
  const requested = new Map();
  t.mock.method(globalThis, 'fetch', (url, { signal }) => {
    requested.set(url, signal);
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  });
  const stream = createTileStream(new Scene(), {}, ['0_0', '6_0', '-6_0', '18_0']);
  stream.update(130, 130, false, 0, null, 40, 0);
  assert.deepEqual([...requested.keys()], ['tiles/0_0.json', 'tiles/6_0.json']);
  stream.update(130, 130, false, 0, null, -40, 0);
  assert.ok(requested.has('tiles/-6_0.json'));
  assert.ok(!requested.has('tiles/18_0.json'));
  const camera = new PerspectiveCamera(60, 1, 20, 2600);
  camera.position.set(4810, 500, 130);
  camera.up.set(0, 0, -1);
  camera.lookAt(4810, 0, 130);
  stream.update(130, 130, true, 0, camera);
  assert.ok(requested.has('tiles/18_0.json'));
  stream.update(130, 130, false, 0, camera);
  assert.ok(requested.get('tiles/18_0.json').aborted);
  await Promise.resolve();
  assert.equal(stream.summary().unloaded, 1);
});

test('scenery is reported missing from a failed download until one succeeds', async (t) => {
  t.mock.method(console, 'error', () => {});
  let online = false;
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async () => {
    if (!online) throw new TypeError('Failed to fetch');
    return { ok: true, json: async () => ({ buildings: [], trees: [] }) };
  });
  const stream = createTileStream(new Scene(), {}, ['0_0']);
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  stream.update(130, 130, false, 0);
  assert.equal(stream.isMissing(320), false);
  await settle();
  assert.equal(stream.isMissing(320), true);
  assert.equal(stream.isMissing(0), false);
  online = true;
  now = 6000;
  stream.update(130, 130, false, 0);
  assert.equal(stream.isMissing(320), true);
  await settle();
  assert.equal(stream.isMissing(320), false);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, PerspectiveCamera } from 'three';
import { createTileStream } from './streaming.js';
import { setViewDistance } from '../render/viewDistance.js';

setViewDistance('low');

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

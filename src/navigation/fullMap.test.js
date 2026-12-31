import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { bestPicture } from '../world/satellite.js';
import { createTileStore, tileUrl } from '../world/tileStore.js';
import { placeNames } from './names.js';
import { readOverview, strokeWidth } from './roadPainter.js';

const names = JSON.parse(readFileSync(new URL('../../public/kerala/names.json', import.meta.url)));
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test('satellite pictures out of view give way to those in view', async () => {
  const asked = [];
  const store = createTileStore((url, signal) => new Promise((resolve, reject) => {
    const entry = { url, resolve, aborted: false };
    signal.addEventListener('abort', () => { entry.aborted = true; reject(new Error('aborted')); });
    asked.push(entry);
  }));
  const seen = () => {};
  const row = (start) => Array.from({ length: 40 }, (_, i) => [start + i, 5, 12]);
  store.want(seen, row(0));
  assert.equal(asked.length, 20);
  store.want(seen, row(100));
  assert.ok(asked.slice(0, 20).every(({ aborted }) => aborted));
  assert.equal(asked[20].url, tileUrl(100, 5, 12));
  asked[20].resolve({ id: 'picture' });
  await settle();
  assert.deepEqual(store.get(100, 5, 12), { id: 'picture' });
  assert.equal(asked.length, 41);
  assert.ok(new Set(asked.map(({ url }) => new URL(url).host)).size === 4);
});

test('a wide picture stands in for a sharp one until it comes', () => {
  const held = { '3,2,8': 'wide' };
  const get = (...tile) => held[tile] ?? null;
  assert.deepEqual(bestPicture(get, 13, 10, 10), { picture: 'wide', share: 0.25, left: 0.25, top: 0.5 });
  assert.equal(bestPicture(get, 90, 90, 10), null);
});

test('all 14 districts are named and names never overlap', () => {
  assert.equal(names.districts.length, 14);
  for (const metresPerPixel of [600, 150, 40, 8]) {
    const [width, height] = [1500, 900];
    const [, x, z] = names.places.find(([name]) => name === 'Thrissur');
    const placed = placeNames(names, { x0: x - (width / 2) * metresPerPixel, z0: z - (height / 2) * metresPerPixel, metresPerPixel, width, height }, (text) => text.length * 7);
    assert.ok(placed.some(({ text }) => text === 'Thrissur'), `at ${metresPerPixel}`);
    placed.forEach((a, i) => placed.slice(i + 1).forEach((b) => {
      const apart = Math.abs(a.y - b.y) >= 16 || a.x + a.text.length * 7 <= b.x || b.x + b.text.length * 7 <= a.x;
      assert.ok(apart, `${a.text} and ${b.text}`);
    }));
  }
});

test('main roads cover the whole state and show at every zoom', () => {
  const roads = readOverview(JSON.parse(gunzipSync(readFileSync(new URL('../../public/kerala/roads.bin', import.meta.url)))));
  const zs = roads.flatMap(({ points }) => points.filter((_, i) => i % 2));
  assert.ok(zs.reduce((a, b) => Math.max(a, b)) - zs.reduce((a, b) => Math.min(a, b)) > 450000);
  assert.ok([1, 10, 100, 600].every((metres) => strokeWidth('highway', metres) > 0));
  assert.ok(strokeWidth('lane', 3) > 0 && strokeWidth('lane', 50) === 0);
});

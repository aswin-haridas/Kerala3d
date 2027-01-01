import assert from 'node:assert/strict';
import test from 'node:test';
import { softenEdges } from './banks.js';
import { bakeWaves } from './water.js';

test('the wave picture is level on average, and its blue is the slope squared', () => {
  const data = bakeWaves(64);
  const mean = [0, 1].map((part) => data.reduce((sum, value, i) => sum + (i % 4 === part ? value : 0), 0) / (64 * 64));
  for (const value of mean) assert.ok(Math.abs(value - 127.5) < 2, `${value}`);
  for (let i = 0; i < data.length; i += 404) {
    const [x, z] = [data[i] / 127.5 - 1, data[i + 1] / 127.5 - 1];
    assert.ok(Math.abs(data[i + 2] / 255 - (x * x + z * z) / 2) < 0.02);
  }
});

test('banks are half way at the edge and full in the middle', () => {
  const [width, height] = [40, 30];
  const filled = Uint8ClampedArray.from({ length: width * height }, (_, i) => (i % width >= 20 ? 255 : 0));
  const row = softenEdges(filled, width, height).slice(width * 15, width * 16);
  assert.ok(Math.abs((row[19] + row[20]) / 2 - 127.5) < 3);
  assert.deepEqual([row[10], row[30]], [0, 255]);
});

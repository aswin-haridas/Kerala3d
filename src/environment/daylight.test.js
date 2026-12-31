import assert from 'node:assert/strict';
import test from 'node:test';
import { daylight, blendPresets } from './daylight.js';

test('daylight stays normalized and wraps smoothly through midnight during storms', () => {
  const storm = { cloud: 1, rain: 1, mist: 0.75 };
  for (let minute = 0; minute < 1440; minute++) {
    const light = daylight({ ...storm, hour: minute / 60 });
    assert.ok(light.weights.every(w => w >= 0 && w <= 1));
    assert.ok(Math.abs(light.weights.reduce((a, b) => a + b) - 1) < 1e-9);
  }
  const a = daylight({ ...storm, hour: 23.999999 });
  const b = daylight({ ...storm, hour: 0 });
  assert.deepEqual(a.weights, b.weights);
  assert.ok(b.weights[2] > 0.8);
  assert.ok(Math.abs(b.azimuth - a.azimuth - 360) < 0.001);
});

test('preset blending handles linear light colors, scalars and white balance', () => {
  const mix = blendPresets([
    { fog: 0, exposure: 1, balance: [1, 2, 3] },
    { fog: 0xffffff, exposure: 2, balance: [3, 2, 1] },
  ], [0.5, 0.5], ['fog']);
  assert.deepEqual(mix, { fog: 0xbcbcbc, exposure: 1.5, balance: [2, 2, 2] });
});

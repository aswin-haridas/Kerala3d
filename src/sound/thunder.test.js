import assert from 'node:assert/strict';
import test from 'node:test';
import { createThunder } from './nature.js';

test('thunder follows lightning with one delayed roll per strike', () => {
  const starts = [];
  const stops = [];
  const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
  const connect = (node) => node;
  const ctx = {
    currentTime: 0,
    createBufferSource: () => ({
      connect, playbackRate: {}, start: (t) => starts.push(t), stop: (t) => stops.push(t),
    }),
    createBiquadFilter: () => ({ connect, frequency: param, Q: {}, gain: {} }),
    createGain: () => ({ connect, gain: param }),
  };
  const thunder = createThunder(ctx, {}, {});
  thunder();
  thunder({ storm: 1 });
  assert.equal(starts.length, 0);
  const flash = { flash: 1, storm: 1 };
  thunder(flash);
  thunder(flash);
  ctx.currentTime = 0.25;
  thunder();
  thunder(flash);
  assert.equal(starts.length, 1);
  assert.ok(starts[0] >= 0.8 && starts[0] <= 3.2);
  assert.equal(stops[0], starts[0] + 4);
  ctx.currentTime = 10;
  thunder();
  thunder(flash);
  assert.equal(starts.length, 2);
});

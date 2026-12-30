import assert from 'node:assert/strict';
import test from 'node:test';
import { smoothSoundscape } from './soundscape.js';

const FRAME = 1 / 60;
const OUTSIDE = { level: 1, cutoff: 18000 };
const CABIN = { level: 0.6, cutoff: 2600 };

test('switching into the cabin eases level and cutoff instead of snapping', () => {
  const next = smoothSoundscape(OUTSIDE, true, true, FRAME);
  assert.ok(next.level < 1 && next.level > 0.6, `${next.level}`);
  assert.ok(next.cutoff < 18000 && next.cutoff > 2600, `${next.cutoff}`);
});

test('repeated cabin frames settle on cabin values without overshooting', () => {
  let mix = OUTSIDE;
  for (let i = 0; i < 600; i++) {
    mix = smoothSoundscape(mix, true, true, FRAME);
    assert.ok(mix.level >= 0.6 && mix.cutoff >= 2600, `${JSON.stringify(mix)}`);
  }
  assert.ok(Math.abs(mix.level - 0.6) < 0.001, `${mix.level}`);
  assert.ok(Math.abs(mix.cutoff - 2600) < 1, `${mix.cutoff}`);
});

test('rapid camera switches never jump by more than one frame step', () => {
  let mix = OUTSIDE;
  let previous = mix;
  for (let i = 0; i < 240; i++) {
    mix = smoothSoundscape(mix, i % 2 === 0, true, FRAME);
    assert.ok(Math.abs(mix.level - previous.level) < 0.1, `${previous.level} -> ${mix.level}`);
    assert.ok(Math.abs(mix.cutoff - previous.cutoff) < 2000, `${previous.cutoff} -> ${mix.cutoff}`);
    previous = mix;
  }
});

test('switching out of the cabin eases back toward open air', () => {
  const next = smoothSoundscape(CABIN, false, true, FRAME);
  assert.ok(next.level > 0.6 && next.level < 1, `${next.level}`);
  assert.ok(next.cutoff > 2600 && next.cutoff < 18000, `${next.cutoff}`);
});

test('muting fades the level to silence without moving the filter target', () => {
  let mix = OUTSIDE;
  for (let i = 0; i < 600; i++) mix = smoothSoundscape(mix, false, false, FRAME);
  assert.ok(mix.level < 0.001, `${mix.level}`);
  assert.ok(Math.abs(mix.cutoff - 18000) < 1, `${mix.cutoff}`);
});

test('a zero-length frame leaves the mix unchanged', () => {
  assert.deepEqual(smoothSoundscape(OUTSIDE, true, true, 0), OUTSIDE);
});

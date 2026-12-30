import assert from 'node:assert/strict';
import test from 'node:test';
import { callActivity, carryAt, gapBefore, greennessAt, gustAt, isHeard, phraseOf, renderNature } from './nature.js';

const lane = { highwayDistance: 400, waterDistance: 500 };
const fakeContext = {
  sampleRate: 24000,
  createBuffer: (_, length) => {
    const samples = new Float32Array(length);
    return { getChannelData: () => samples };
  },
};

test('a koel series climbs in pitch and swells', () => {
  for (let i = 0; i < 50; i++) {
    const phrase = phraseOf('koel');
    assert.ok(phrase.length >= 5 && phrase.length <= 9);
    assert.ok(phrase.at(-1).rate > phrase[0].rate * 1.3);
    assert.ok(phrase.at(-1).level > phrase[0].level);
  }
});

test('crows caw in ones to threes', () => {
  const counts = new Set(Array.from({ length: 200 }, () => phraseOf('crow').length));
  assert.deepEqual([...counts].sort(), [1, 2, 3]);
});

test('each time of day has its own singers', () => {
  assert.ok(isHeard('koel', 'Morning') && !isHeard('koel', 'Evening'));
  assert.ok(isHeard('owlet', 'Evening') && !isHeard('owlet', 'Morning'));
  assert.ok(isHeard('treeFrog', 'Monsoon') && !isHeard('koel', 'Monsoon'));
  for (let i = 0; i < 50; i++) assert.ok(gapBefore('crow', 'Sunset') < gapBefore('crow', 'Morning'));
});

test('birds need trees and quiet, frogs need water', () => {
  assert.equal(greennessAt({ x: 0, z: 0 }, []), 0);
  assert.equal(callActivity('crow', 0, lane), 0);
  assert.ok(callActivity('crow', 1, { ...lane, highwayDistance: 10 }) < callActivity('crow', 1, lane));
  assert.equal(callActivity('treeFrog', 1, lane), 0);
  assert.ok(callActivity('treeFrog', 0, { ...lane, waterDistance: 15 }) > 0.9);
});

test('gusts and distance fades stay in range', () => {
  for (let seconds = 0; seconds < 600; seconds += 0.5) assert.ok(gustAt(seconds) >= 0 && gustAt(seconds) <= 1);
  assert.equal(carryAt(20), 1);
  assert.equal(carryAt(140), 0);
});

test('rendered calls neither clip nor vanish', () => {
  const { insects, calls } = renderNature(fakeContext);
  [insects, ...Object.values(calls).flat()].forEach((buffer) => {
    const peak = buffer.getChannelData().reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
    assert.ok(peak > 0.4 && peak <= 1.2, `${peak}`);
  });
});

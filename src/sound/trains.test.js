import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clackTimes, createMetroMotion, createTrack, dopplerRate, followTrain, hornDue, loudnessAt, updateMetroMotion, whinePitch,
} from './trains.js';

const DT = 1 / 60;
const listener = { x: 0, y: 0, z: 0 };
const trainAt = (front) => Array.from({ length: 6 }, (_, i) => ({ x: 10, y: 0, z: front - i * 24 }));

test('loudness falls with distance and reaches silence at the far edge', () => {
  const range = { near: 10, far: 400 };
  const levels = [5, 50, 200, 390, 400, Infinity].map((distance) => loudnessAt(distance, range));
  assert.equal(levels[0], 1);
  levels.slice(1).forEach((level, i) => assert.ok(level <= levels[i]));
  assert.equal(levels[4], 0);
  assert.equal(levels[5], 0);
});

test('a passing train sounds sharp, then level alongside, then flat', () => {
  const track = createTrack();
  const pitches = [];
  for (let front = -200; front < 340; front += 24 * DT) {
    followTrain(track, trainAt(front), 6, listener, DT);
    pitches.push(dopplerRate(track.closing));
  }
  assert.ok(pitches[300] > 1.06, `${pitches[300]}`);
  assert.ok(Math.abs(pitches[650] - 1) < 0.005, `${pitches[650]}`);
  assert.ok(pitches.at(-1) < 0.95, `${pitches.at(-1)}`);
});

test('hidden or teleporting trains never bend the pitch', () => {
  const track = createTrack();
  [trainAt(0), trainAt(900), [], trainAt(0)].forEach((cars) => {
    followTrain(track, cars, 6, listener, DT);
    assert.equal(track.closing, 0);
  });
});

test('a metro stop hisses once, chimes once before leaving, then climbs back to speed', () => {
  const motion = createMetroMotion();
  const heard = [];
  const run = (train, seconds) => {
    for (let t = 0; t < seconds; t += DT) {
      updateMetroMotion(motion, train, DT);
      if (motion.hiss) heard.push('hiss');
      if (motion.chime) heard.push('chime');
    }
  };
  run({ speed: 0, waiting: true }, 2);
  assert.deepEqual(heard, ['hiss', 'chime']);
  run({ speed: 0, waiting: true }, 1.2);
  run({ speed: 18, waiting: false }, 2);
  assert.ok(motion.speed > 5 && motion.speed < 15);
  run({ speed: 18, waiting: false }, 3);
  assert.equal(motion.speed, 18);
  assert.equal(heard.length, 2);
});

test('the traction whine rises in steps', () => {
  const pitches = Array.from({ length: 181 }, (_, i) => whinePitch(i / 10));
  const rises = pitches.slice(1).map((pitch, i) => pitch - pitches[i]);
  assert.ok(rises.every((rise) => rise > 0));
  assert.equal(rises.filter((rise) => rise > 50).length, 6);
});

test('the horn rests between calls and ignores trains out of earshot', () => {
  const horn = { rest: 0 };
  const always = () => 0;
  assert.equal(hornDue(horn, { distance: 1200, closing: 20 }, DT, always), false);
  assert.equal(hornDue(horn, { distance: 700, closing: 20 }, DT, always), true);
  assert.ok(horn.rest >= 45);
  assert.equal(hornDue(horn, { distance: 700, closing: 20 }, DT, always), false);
});

test('wheels clack in close pairs, once a second per coach', () => {
  const times = clackTimes().filter(({ level }) => level === 1).map(({ at }) => at).sort((a, b) => a - b);
  assert.equal(times.length, 20);
  assert.ok(Math.abs(times[1] - times[0] - 0.108) < 0.01);
  assert.ok(times[2] - times[1] > 0.25);
  assert.ok(Math.abs(times[4] - times[0] - 1) < 0.02);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveRuntime } from './driveRuntime.js';

function simulate() {
  const log = { paused: false, steps: [], frames: [], garage: [] };
  const runtime = createDriveRuntime({
    paused: () => log.paused,
    drive: dt => log.steps.push(['drive', dt]),
    traffic: dt => log.steps.push(['traffic', dt]),
    present: (dt, time) => log.frames.push([dt, time]),
    garage: (time, dt) => log.garage.push([time, dt]),
  });
  return { ...runtime, log };
}

test('driving and traffic stay in lockstep across display refresh rates', () => {
  for (const hz of [30, 60, 90, 120, 144]) {
    const { frame, log } = simulate();
    for (let i = 0; i <= hz; i++) frame(i * 1000 / hz);
    assert.deepEqual(log.steps, Array(60).fill([['drive', 1 / 60], ['traffic', 1 / 60]]).flat());
    assert.equal(log.frames.length, Math.min(hz, 60) + 1);
  }
});

test('garage time, stalls and hidden tabs cannot fast-forward driving', () => {
  const { frame, resetClock, log } = simulate();
  frame(0);
  log.paused = true;
  frame(34);
  assert.deepEqual(log.garage, [[0.034, 0.034]]);
  log.paused = false;
  frame(1034);
  assert.deepEqual(log.frames.at(-1), [0.05, 0.05]);
  resetClock();
  frame(60000);
  assert.deepEqual(log.frames.at(-1), [0, 0.05]);
  assert.equal(log.steps.length, 6);
});

test('the paused camera gets every display frame without advancing physics', () => {
  const { frame, log } = simulate();
  log.paused = true;
  for (let i = 0; i <= 144; i++) frame(i * 1000 / 144);
  assert.equal(log.garage.length, 145);
  assert.ok(Math.abs(log.garage.at(-1)[0] - 1) < 1e-9);
  assert.equal(log.steps.length, 0);
});

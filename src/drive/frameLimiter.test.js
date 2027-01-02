import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveRuntime } from './driveRuntime.js';
import { createFrameLimiter } from './frameLimiter.js';

function play(limiter, hz, { seconds = 10, jitter = 0 } = {}) {
  const stepsPerFrame = [];
  let steps = 0;
  const runtime = createDriveRuntime({
    paused: () => false,
    drive: () => { steps++; },
    traffic: () => {},
    present: () => { stepsPerFrame.push(steps); steps = 0; },
    garage: () => {},
  });
  for (let i = 0; i <= hz * seconds; i++) {
    const time = limiter.next(1000 + (i * 1000) / hz + (i % 2 ? jitter : 0));
    if (time !== null) runtime.frame(time);
  }
  return stepsPerFrame;
}

const total = (values) => values.reduce((sum, value) => sum + value, 0);

test('the limit draws 60 evenly stepped frames a second on fast screens', () => {
  for (const hz of [75, 90, 100, 120, 144, 165, 240]) {
    const [, ...frames] = play(createFrameLimiter(true), hz);
    assert.ok(Math.abs(frames.length - 600) <= 1, `${hz} Hz drew ${frames.length}`);
    assert.ok(frames.every((steps) => steps === 1), `${hz} Hz stepped unevenly`);
  }
});

test('the limit keeps every frame on a 60 Hz screen and real time on slow ones', () => {
  assert.equal(play(createFrameLimiter(true), 60, { jitter: 1 }).length, 601);
  for (const hz of [30, 45, 59.94]) {
    const frames = play(createFrameLimiter(true), hz);
    assert.equal(frames.length, Math.floor(hz * 10) + 1);
    assert.ok(Math.abs(total(frames) - 600) <= 2, `${hz} Hz ran ${total(frames)} steps`);
  }
});

test('the limit can be switched on and off while playing', () => {
  const limiter = createFrameLimiter();
  assert.equal(play(limiter, 144, { seconds: 1 }).length, 145);
  limiter.setLimited(true);
  assert.ok(play(limiter, 144, { seconds: 1 }).length <= 62);
  limiter.setLimited(false);
  assert.equal(play(limiter, 144, { seconds: 1 }).length, 145);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { driveTrain } from './trains.js';

test('a train slows into every station, waits, and goes round again', () => {
  const line = { stops: [0.2, 0.6], length: 5000, cruise: 18, wait: 3.2 };
  const train = { t: 0.05, wait: 0 };
  const visits = [];
  for (let i = 0; i < 60 * 900; i++) {
    const [waited, speed] = [train.wait, train.speed];
    driveTrain(train, line, 1 / 60);
    if (train.wait > 0 && waited <= 0) {
      visits.push(train.t);
      assert.ok(speed < 3, `arrives at ${speed} m/s`);
    }
  }
  assert.deepEqual(visits.slice(0, 3), [0.2, 0.6, 0.2]);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { gearName, nextSway, revShare } from './drivingHud.js';

test('the speedometer shows neutral and no revs with the engine off, and reverse when rolling back', () => {
  const profile = { redline: 7000 };
  const engine = { gear: 2, rpm: 3500, profile };
  assert.equal(gearName({ engineOn: false, speed: 9 }, engine), 'N');
  assert.equal(gearName({ engineOn: true, speed: -2 }, engine), 'R');
  assert.equal(gearName({ engineOn: true, speed: 9 }, engine), '3');
  assert.equal(gearName({ engineOn: true, speed: 9 }, engine, true), 'P');
  assert.equal(revShare({ engineOn: false }, engine, false), 0);
  assert.equal(revShare({ engineOn: true }, engine, false), 0.5);
  assert.equal(revShare({ engineOn: true }, { rpm: 9000, profile }, false), 1);
});

test('the HUD leans with the car, stays within reach and settles when the car is still', () => {
  const settle = (car, gained) => {
    let sway = { x: 0, y: 0 };
    for (let i = 0; i < 200; i++) sway = nextSway(sway, car, gained);
    return sway;
  };
  const cornering = settle({ yawRate: 3, speed: 40, impact: 0 }, 5);
  assert.ok(Math.abs(cornering.x + 4) < 0.01 && Math.abs(cornering.y - 5) < 0.01);
  assert.deepEqual(settle({ yawRate: 0, speed: 0 }, 0), { x: 0, y: 0 });
});

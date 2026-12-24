import assert from 'node:assert/strict';
import test from 'node:test';
import { createCar, updateCar } from './car.js';
import { createEngine, updateEngine } from './engine.js';

const DT = 1 / 60;

function drive(car, engine, throttle, seconds, seen = []) {
  for (let i = 0; i < seconds / DT; i++) {
    updateCar(car, { throttle, steer: 0, handbrake: false }, [], DT);
    const pop = updateEngine(engine, { speed: car.speed, throttle }, DT);
    seen.push({ ...engine, pop });
  }
  return seen;
}

test('a full run climbs through the gears without hunting or over-revving', () => {
  const seen = drive(createCar(), createEngine(), 1, 25);
  const shifts = seen.slice(1).map((now, i) => now.gear - seen[i].gear).filter(Boolean);
  assert.deepEqual(shifts, [1, 1, 1]);
  assert.ok(Math.max(...seen.map(({ rpm }) => rpm)) <= 7000);
});

test('stopping returns to idle in first gear', () => {
  const car = createCar();
  const engine = createEngine();
  drive(car, engine, 1, 8);
  drive(car, engine, 0, 25);
  assert.equal(engine.gear, 0);
  assert.ok(Math.abs(engine.rpm - 950) < 5, `${engine.rpm}`);
  assert.ok(engine.load < 0.01);
});

const popsIn = (seen) => seen.filter(({ pop }) => pop > 0).length;

test('exhaust bangs once per upshift, crackles on lift-off, then goes quiet', () => {
  const car = createCar();
  const engine = createEngine();
  assert.equal(popsIn(drive(car, engine, 1, 20)), 3);
  assert.ok(popsIn(drive(car, engine, 0, 1)) >= 1);
  assert.equal(popsIn(drive(car, engine, 0, 5)), 0);
});

test('lifting off at low revs stays quiet', () => {
  const car = createCar();
  const engine = createEngine();
  drive(car, engine, 1, 0.3);
  assert.equal(popsIn(drive(car, engine, 0, 2)), 0);
});

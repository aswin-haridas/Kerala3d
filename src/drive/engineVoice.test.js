import assert from 'node:assert/strict';
import test from 'node:test';
import { createCar, updateCar } from './car.js';
import { createEngine, updateEngine } from './engine.js';
import { createEngineCore } from './engineProcessor.js';
import { ENGINES } from './engineProfiles.js';

const SAMPLE_RATE = 24000;
const DT = 1 / 60;

function seeded(seed) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

function run(profile, rpm, load, seconds = 2) {
  const render = createEngineCore(profile, SAMPLE_RATE, seeded(7));
  const block = new Float32Array(120);
  const samples = new Float32Array(SAMPLE_RATE * seconds);
  for (let settle = 0; settle < SAMPLE_RATE; settle += block.length) render(block, rpm, load);
  for (let at = 0; at < samples.length; at += block.length) {
    render(block, rpm, load);
    samples.set(block, at);
  }
  return samples;
}

function strength(samples, frequency) {
  let real = 0;
  let imaginary = 0;
  samples.forEach((value, i) => {
    const angle = (2 * Math.PI * frequency * i) / SAMPLE_RATE;
    real += value * Math.cos(angle);
    imaginary += value * Math.sin(angle);
  });
  return Math.hypot(real, imaginary);
}

function strengthNear(samples, frequency) {
  return Math.max(...[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((step) => strength(samples, frequency * (1 + step * 0.003))));
}

for (const [id, profile] of Object.entries(ENGINES)) {
  test(`${id} fires at the rate of its cylinders and never repeats a cycle`, () => {
    const rpm = 3000;
    const samples = run(profile, rpm, 1);
    const cycleRate = rpm / 120;
    const { length } = profile.firing;
    assert.ok(strengthNear(samples, cycleRate * length) > strength(samples, cycleRate * (length + 0.5)) * 3);
    const cycle = SAMPLE_RATE / cycleRate;
    let difference = 0;
    let energy = 0;
    for (let i = cycle; i < samples.length; i++) {
      difference += (samples[i] - samples[i - cycle]) ** 2;
      energy += samples[i] ** 2;
    }
    assert.ok(difference > energy * 0.02);
  });

  test(`${id} stays in range from a stall to the redline`, () => {
    for (const [rpm, load] of [[0, 0], [profile.idle, 0], [profile.redline, 0], [profile.redline, 1]]) {
      assert.ok(run(profile, rpm, load, 1).every((value) => Math.abs(value) < 12));
    }
  });

  test(`${id} climbs through every gear once and stays below its redline`, () => {
    const car = createCar();
    const engine = createEngine(profile);
    const shifts = [];
    for (let i = 0; i < 40 / DT; i++) {
      const before = engine.gear;
      updateCar(car, { throttle: 1, steer: 0, handbrake: false }, [], DT);
      updateEngine(engine, { speed: car.speed, throttle: 1 }, DT);
      if (engine.gear !== before) shifts.push(engine.gear - before);
      assert.ok(engine.rpm <= profile.redline);
    }
    assert.deepEqual(shifts, profile.gearTops.slice(1).map(() => 1));
  });
}

test('the Mercedes V8 fires its banks unevenly and the McLaren V8 alternates them', () => {
  const unevenness = (id) => {
    const samples = run(ENGINES[id], 1800, 0.5);
    const around = (order) => [-2, -1, 0, 1, 2].reduce((sum, step) => sum + strength(samples, 15 * order + step) ** 2, 0);
    return Math.sqrt(around(5) / around(4));
  };
  assert.ok(unevenness('mercedes-560sel') > 2);
  assert.ok(unevenness('mclaren-p1') < 1);
});

test('the diesel Thar knocks at idle without hissing', () => {
  const energy = (samples) => samples.reduce((sum, value) => sum + value ** 2, 0);
  const treble = (samples) => energy(samples.slice(1).map((value, i) => value - samples[i])) / energy(samples);
  const { thar } = ENGINES;
  const idling = run(thar, thar.idle, 0);
  assert.ok(energy(idling) > energy(run({ ...thar, knock: 0 }, thar.idle, 0)) * 1.2);
  assert.ok(treble(idling) < 0.06, `${treble(idling)}`);
  assert.ok(energy(run(thar, 2500, 0)) < energy(run(thar, 2500, 1)));
});

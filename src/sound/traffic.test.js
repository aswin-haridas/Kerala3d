import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseOwners, createMood, dopplerRate, nextHonk, washLevel } from './traffic.js';

const HERE = { x: 0, y: 0, z: 0 };
const vehicle = (x, extra = {}) => ({ kind: 'car', x, y: 0, z: 0, vx: 0, vz: 0, topSpeed: 16, blocked: false, ...extra });

function honksDuring(seconds, traffic, mood = createMood(), time = 'Morning') {
  const honks = [];
  for (let at = 0; at < seconds; at += 1 / 60) {
    const honk = nextHonk(mood, { traffic, listener: HERE, time }, 1 / 60);
    if (honk) honks.push({ ...honk, at });
  }
  return honks;
}

test('voices go to the nearest vehicles and stay put on near ties', () => {
  const traffic = [vehicle(20), vehicle(22), vehicle(5), vehicle(400)];
  assert.deepEqual(chooseOwners([-1, -1], traffic, HERE), [2, 0]);
  assert.deepEqual(chooseOwners([1, 2], traffic, HERE), [1, 2]);
  assert.deepEqual(chooseOwners([3, -1, -1, -1], traffic, HERE), [2, 0, 1, -1]);
});

test('approaching vehicles sound higher and leaving ones lower', () => {
  const still = { x: 0, z: 0 };
  assert.ok(dopplerRate(HERE, still, vehicle(50, { vx: -16 })) > 1.04);
  assert.ok(dopplerRate(HERE, still, vehicle(50, { vx: 16 })) < 0.96);
  assert.ok(Math.abs(dopplerRate(HERE, { x: 16, z: 0 }, vehicle(50, { vx: 16 })) - 1) < 1e-9);
});

test('a blocked driver waits, grows insistent, then mostly gives up', () => {
  const honks = honksDuring(120, [vehicle(6, { kind: 'bus', blocked: true })]);
  assert.ok(honks[0].at > 1.5 && honks[0].at < 3.6);
  assert.deepEqual(honks.slice(0, 3).map(({ urgency }) => urgency), [0, 1, 2]);
  assert.ok(honks.length >= 6 && honks.length <= 11, `${honks.length}`);
});

test('a brief gap does not calm a driver but a clear road does', () => {
  const mood = createMood();
  const stuck = [vehicle(6, { blocked: true })];
  honksDuring(4, stuck, mood);
  const empty = [vehicle(6)];
  honksDuring(0.5, empty, mood);
  assert.ok(mood.drivers[0].honks > 0);
  honksDuring(3, empty, mood);
  assert.equal(mood.drivers[0].honks, 0);
});

test('a queue never honks all at once', () => {
  const honks = honksDuring(60, Array.from({ length: 5 }, () => vehicle(6, { blocked: true })));
  honks.slice(1).forEach(({ at }, i) => assert.ok(at - honks[i].at > 2.4));
});

test('passing traffic honks now and then, less in the evening, never from out of earshot', () => {
  const near = [vehicle(40), vehicle(60, { kind: 'auto' })];
  const day = honksDuring(1200, near).length;
  assert.ok(day > 80 && day < 170, `${day}`);
  assert.ok(honksDuring(1200, near, createMood(), 'Evening').length < day * 0.7);
  assert.equal(honksDuring(120, [vehicle(500)]).length, 0);
});

test('the highway fades with distance and at night', () => {
  assert.ok(washLevel(300, 'Morning') < washLevel(20, 'Morning') * 0.4);
  assert.ok(washLevel(300, 'Morning') > 0.1);
  assert.ok(washLevel(20, 'Evening') < washLevel(20, 'Morning'));
  assert.equal(washLevel(2000, 'Morning'), 0);
});

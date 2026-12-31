import assert from 'node:assert/strict';
import test from 'node:test';
import { createLanes, followSpeed, lookAhead, turnAtEnd } from './trafficFlow.js';

const curve = { uuid: 'road' };
const vehicle = (t, speed, more = {}) => ({ curve, curveLen: 1000, t, speed, dir: 1, laneOffset: 2, box: { hd: 2 }, ...more });

test('vehicles in one lane never drive through each other, even when the leader stops', () => {
  const vehicles = [vehicle(0.1, 16), vehicle(0.13, 9), vehicle(0.2, 11, { stops: true })];
  const lanes = createLanes(vehicles);
  for (let step = 0; step < 60 * 60; step++) {
    lookAhead(lanes, () => 1);
    vehicles.forEach((v) => { v.rolling = v.stops ? 0 : followSpeed(v.rolling, v.speed, v.gap, v.leaderSpeed, 1 / 60); });
    vehicles.forEach((v) => { v.t += v.rolling / 60 / v.curveLen; });
    const [a, b, c] = vehicles.map(({ t }) => t * 1000);
    assert.ok(b - a > 4 && c - b > 4, `overlap at step ${step}`);
  }
  assert.ok(vehicles[2].t - vehicles[1].t < 0.008, 'the queue closes up behind the stopped vehicle');
});

test('a driver brakes over a distance and pulls away gradually', () => {
  assert.ok(followSpeed(16, 16, 20, 0, 1 / 60) > 15.8);
  assert.ok(followSpeed(0, 16, 100, 16, 1 / 60) < 0.1);
  assert.equal(followSpeed(10, 16, 0.1, 5, 1 / 60), 0);
});

test('opposite directions and lanes are followed separately', () => {
  assert.equal(createLanes([vehicle(0.1, 9), vehicle(0.2, 9, { dir: -1 }), vehicle(0.3, 9, { laneOffset: 5 })]).length, 3);
});

test('a vehicle at the end of its road comes back on the other side', () => {
  const v = { t: 1.01, dir: 1, laneOffset: -1.5 };
  assert.ok(turnAtEnd(v));
  assert.deepEqual(v, { t: 1, dir: -1, laneOffset: 1.5 });
  assert.ok(!turnAtEnd(v));
});

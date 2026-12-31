import assert from 'node:assert/strict';
import test from 'node:test';
import { createCar } from './car.js';
import { createRoadPaths } from '../world/roadPaths.js';
import { createStreetTraffic, rollWheels, standOn } from './streetTraffic.js';

const seeded = (seed = 1) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const vehicle = () => ({
  kind: 'car', speed: 10, box: { x: 0, z: 0, hw: 0.85, hd: 2.1, vx: 0, vz: 0 }, wheels: [],
  mesh: { visible: false, position: { x: 9999, z: 9999, set(x, y, z) { Object.assign(this, { x, y, z }); } }, rotation: { set() {} } },
});

test('borrowed vehicles keep left on the street, apart from each other, and go home when the player leaves', () => {
  const random = seeded();
  const paths = createRoadPaths([{ points: [[0, -400], [0, 400]], half: 3 }], random);
  const vehicles = Array.from({ length: 20 }, vehicle);
  const streets = createStreetTraffic(vehicles, paths, () => 0, random);
  const player = { ...createCar(), x: 40 };
  for (let i = 0; i < 1800; i++) {
    streets.update(player, true, 1 / 60);
    vehicles.filter(({ street }) => !street).forEach(({ mesh }) => mesh.position.set(9999, 0, 9999)); // back on its own route
    const out = [...streets.driving];
    for (const a of out) {
      if (Math.abs(Math.sin(a.box.r)) > 0.05) continue; // turning round at the end of the road
      assert.ok(Math.abs(a.box.x - Math.cos(a.box.r) * 1.5) < 0.3, `keeps left: ${a.box.x}`);
      for (const b of out) assert.ok(a === b || Math.abs(a.box.x - b.box.x) > 1.7 || Math.abs(a.box.z - b.box.z) > 4.1, 'no overlap');
    }
  }
  assert.ok(streets.driving.size > 5, `${streets.driving.size} driving`);
  assert.ok([...streets.driving].filter(({ blocked }) => blocked).length < 3, 'nobody is stuck');
  streets.update({ ...player, x: 5000 }, false, 1 / 60);
  assert.equal(streets.driving.size, 0);
  assert.ok(vehicles.every(({ street }) => !street));
});

test('drivers held up by a parked car turn round instead of queueing for ever', () => {
  const random = seeded();
  const paths = createRoadPaths([{ points: [[0, -400], [0, 400]], half: 3 }], random);
  const vehicles = Array.from({ length: 14 }, vehicle);
  const streets = createStreetTraffic(vehicles, paths, () => 0, random);
  const stopped = new Map();
  for (let i = 0; i < 7200; i++) {
    streets.update(createCar(), true, 1 / 60);
    vehicles.filter(({ street }) => !street).forEach(({ mesh }) => mesh.position.set(9999, 0, 9999));
    for (const v of vehicles) {
      stopped.set(v, v.street && v.blocked ? (stopped.get(v) ?? 0) + 1 / 60 : 0);
      assert.ok(stopped.get(v) < 25, 'waits too long');
    }
  }
});

test('wheels of different sizes turn by the distance their vehicle moves', () => {
  const wheels = [{ position: { y: 0.3 }, userData: {} }, { position: { y: 0.36 }, userData: { r: 0.25 } }].map((wheel) => ({ ...wheel, rotation: { x: 0 } }));
  rollWheels({ mesh: { position: { x: 1, z: 1 } }, wheels }, 4, 5);
  assert.deepEqual(wheels.map(({ rotation }) => rotation.x), [5 / 0.3, 5 / 0.25]);
});

test('vehicles lean with the hill they are driving on', () => {
  const random = seeded();
  const paths = createRoadPaths([{ points: [[0, -400], [0, 400]], half: 3 }], random);
  const tilts = [];
  const vehicles = Array.from({ length: 20 }, () => {
    const v = vehicle();
    v.mesh.rotation.set = (x, yaw) => tilts.push([x, yaw]);
    return v;
  });
  createStreetTraffic(vehicles, paths, (x, z) => z * 0.1, random).update({ ...createCar(), x: 40 }, true, 1 / 60);
  assert.ok(tilts.length);
  for (const [x, yaw] of tilts) assert.ok(Math.abs(Math.tan(x) + Math.cos(yaw) * 0.1) < 0.001);
});

test('a long truck keeps both ends on a bumpy road', () => {
  const ground = (x, z) => Math.sin(z / 3) + 0.1 * z;
  const { y, pitch } = standOn(ground, 5, 2, 0, [2.7, -2.2]);
  for (const along of [2.7, -2.2]) assert.ok(Math.abs(y - Math.tan(pitch) * along - ground(5, 2 + along)) < 1e-9);
});

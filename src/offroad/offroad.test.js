import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { createCar } from '../drive/car.js';
import { createMountainDrive } from './drive.js';
import * as mountains from './mountains.js';
import { plantPatch } from './plants.js';
import { MOUNTAIN_STARTS, REGION } from './region.js';
import { createVehicle, STEP } from './vehicle.js';

const file = readFileSync(new URL('../../public/mountains.bin', import.meta.url));
mountains.setHeights(new Int16Array(file.buffer, file.byteOffset, file.length / 2));

const CELL = 1040;
const [startX, startZ, startHeading] = MOUNTAIN_STARTS.Kolukkumalai;
for (let i = Math.floor(startX / CELL) - 1; i <= Math.floor(startX / CELL) + 1; i++) {
  for (let j = Math.floor(startZ / CELL) - 1; j <= Math.floor(startZ / CELL) + 1; j++) {
    const pack = JSON.parse(gunzipSync(readFileSync(new URL(`../../public/kerala/${Math.floor(i / 4)}_${Math.floor(j / 4)}.bin`, import.meta.url))));
    const roads = (pack[`${i}_${j}`] ?? []).filter(([width]) => width > 0).flatMap(([width, ...at]) => {
      const pieces = [];
      for (let k = 0; k + 3 < at.length; k += 2) {
        const [x, z, u, v] = at.slice(k, k + 4).map((n) => n / 10);
        if (x !== u || z !== v) pieces.push([x, z, u, v, width / 10]);
      }
      return pieces;
    });
    mountains.addRoads(`${i}_${j}`, roads);
  }
}

const flat = (surface, bump = () => 0) => ({
  height: (x, z) => bump(x, z),
  sample: (x, z, out = {}) => Object.assign(out, { height: bump(x, z), asphalt: 0, dirt: 0, mud: 0, [surface]: 1 }),
});

function drive(terrain, input, seconds, car, each) {
  if (!car) {
    car = createVehicle(terrain);
    car.place(0, 0);
  }
  for (let i = 0; i < seconds / STEP; i++) {
    car.step(typeof input === 'function' ? input(car) : input);
    each?.(car);
  }
  return car;
}

test('the mountains match the survey and meet the flat land at their border', () => {
  assert.ok(Math.abs(mountains.landHeight(96473, 481) - 2087) < 40, `${mountains.landHeight(96473, 481)}`);
  assert.ok(Math.abs(mountains.landHeight(78816, -1089) - 1454) < 40, `${mountains.landHeight(78816, -1089)}`);
  assert.ok(mountains.landHeight(REGION.x0 + 1, 0) < 2);
  assert.equal(mountains.landHeight(0, 0), 0);
});

test('zones always add up to one, and the estate has track and mud', () => {
  const seen = { trail: 0, mud: 0 };
  for (let x = startX - 700; x < startX + 700; x += 7) {
    for (let z = startZ - 700; z < startZ + 700; z += 7) {
      const here = mountains.sample(x, z);
      assert.ok(Math.abs(here.asphalt + here.dirt + here.mud - 1) < 1e-9 && here.dirt > -1e-9);
      seen.trail += here.trail > 0.9;
      seen.mud += here.mud > 0.9;
    }
  }
  assert.ok(seen.trail > 300 && seen.mud > 20, JSON.stringify(seen));
});

test('the start is on the track', () => {
  assert.ok(mountains.sample(startX, startZ).trail > 0.9);
});

test('a parked car settles with its weight shared by four wheels', () => {
  for (const surface of Object.keys(mountains.SURFACES)) {
    const car = drive(flat(surface), {}, 4);
    assert.ok(car.velocity.length() < 0.01, surface);
    for (const wheel of car.wheels) assert.ok(Math.abs(wheel.load - (1500 * 9.81) / 4) < 50, `${surface} ${wheel.id} ${wheel.load}`);
  }
});

test('softer ground is slower, stops shorter off the throttle and swallows the wheels', () => {
  const [asphalt, dirt, mud] = ['asphalt', 'dirt', 'mud'].map((surface) => {
    const car = drive(flat(surface), { throttle: 1 }, 5);
    const { speed } = car;
    drive(null, {}, 1, car);
    return { speed, lost: (speed - car.speed) / speed, sink: car.wheels[0].sink };
  });
  assert.ok(asphalt.speed > dirt.speed && dirt.speed > mud.speed * 1.5, JSON.stringify({ asphalt, dirt, mud }));
  assert.ok(mud.lost > dirt.lost && dirt.lost > asphalt.lost);
  assert.ok(asphalt.sink === 0 && mud.sink > 0.1 && mud.sink > dirt.sink * 4);
});

test('a bump under one wheel compresses that wheel most', () => {
  const [fl, fr, rl] = drive(flat('asphalt', (x, z) => (x > 0.4 && z > 0.4 ? 0.12 : 0)), {}, 3).wheels.map((wheel) => wheel.length);
  assert.ok(fr - fl > 0.03 && rl - fl > 0.03, `${fl} ${fr} ${rl}`);
});

test('steering left turns left', () => {
  const car = drive(flat('dirt'), { throttle: 0.5, steer: 1 }, 3);
  assert.ok(car.spin.y > 0.2 && car.position.x > 1, `${car.spin.y} ${car.position.x}`);
});

test('wheels spinning in mud do not shake the car', () => {
  const car = drive(flat('mud'), { throttle: 1 }, 2);
  let previous = car.wheels[0].load;
  let jump = 0;
  drive(null, { throttle: 1 }, 1, car, () => {
    jump = Math.max(jump, Math.abs(car.wheels[0].load - previous));
    previous = car.wheels[0].load;
  });
  assert.ok(jump < 200, `load jumped ${jump.toFixed(0)} N in one step`);
});

test('running flat out into the hillside never breaks the simulation', () => {
  const car = createVehicle(mountains);
  car.place(startX, startZ, startHeading);
  drive(null, { throttle: 1 }, 30, car, () => {
    assert.ok(car.velocity.length() < 70 && car.position.y > mountains.height(car.position.x, car.position.z) - 0.6);
  });
});

test('a building stops the car in the mountains too', () => {
  const drive = createMountainDrive(flat('asphalt'));
  const car = createCar();
  const wall = [{ x: 0, z: 30, hw: 10, hd: 0.15 }];
  for (let i = 0; i < 600; i++) drive.step(car, { throttle: 1, steer: 0, handbrake: false }, wall, 1 / 60);
  assert.ok(car.z > 20 && car.z < 29, `${car.z}`);
});

test('mountain plants stand on the ground, clear of roads, the same every time', () => {
  const [cx, cz] = [Math.floor(MOUNTAIN_STARTS.Kolukkumalai[0] / 200), Math.floor(MOUNTAIN_STARTS.Kolukkumalai[1] / 200)];
  const plants = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dz) => plantPatch(cx + dx, cz + dz)));
  assert.ok(new Set(plants.map(({ kind }) => kind)).size >= 3);
  for (const { x, y, z } of plants) {
    const ground = mountains.sample(x, z);
    assert.equal(y, ground.height);
    assert.equal(ground.asphalt + ground.trail, 0);
  }
  assert.deepEqual(plantPatch(cx, cz), plantPatch(cx, cz));
  assert.equal(plantPatch(cx, cz, () => true).length, 0);
});

test('a car on its roof counts as tipped and flips back onto its wheels', () => {
  const mountainDrive = createMountainDrive(flat('dirt'));
  const car = Object.assign(createCar(), { heading: 1 });
  const input = { throttle: 0, steer: 0, handbrake: false };
  mountainDrive.step(car, input, [], 0.1);
  assert.equal(mountainDrive.tipped(), false);
  const { quaternion } = mountainDrive.vehicle;
  quaternion.multiply(quaternion.clone().set(0, 0, 1, 0));
  assert.equal(mountainDrive.tipped(), true);
  mountainDrive.flip(car);
  for (let i = 0; i < 60; i++) mountainDrive.step(car, input, [], 1 / 60);
  assert.equal(mountainDrive.tipped(), false);
  assert.ok(Math.abs(car.heading - 1) < 0.05);
});

test('a car left on a slope without the pedals stays put', () => {
  const mountainDrive = createMountainDrive(flat('dirt', (x, z) => z * 0.2));
  const car = createCar();
  for (let i = 0; i < 300; i++) mountainDrive.step(car, { throttle: 0, steer: 0, handbrake: false }, [], 1 / 60);
  assert.ok(Math.hypot(car.x, car.z) < 0.4, `${car.x} ${car.z}`);
});

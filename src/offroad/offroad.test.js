import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { createCar } from '../drive/car.js';
import { createMountainDrive } from './drive.js';
import * as mountains from './mountains.js';
import { plantPatch } from './plants.js';
import { AIRPORT_BOUNDS } from '../airport/layout.js';
import { FORTKOCHI_BOUNDS } from '../fortkochi/layout.js';
import { STADIUM_BOUNDS } from '../stadium/layout.js';
import { BOUNDS } from '../world/mapData.js';
import { FLATS, hasHeights, inFlats, inMountains, MOUNTAIN_STARTS, onHills, squareAt } from './region.js';
import { seaRuns } from './sea.js';
import { starts } from '../world/kerala.js';
import { createVehicle, STEP } from './vehicle.js';

const survey = (name) => mountains.setHeights(name, gunzipSync(readFileSync(new URL(`../../public/heights/${name}.bin`, import.meta.url))));
const at = (x, z) => {
  survey(squareAt(x, z));
  return mountains.landHeight(x, z);
};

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
    survey(squareAt(i * CELL, j * CELL));
    survey(squareAt((i + 1) * CELL, (j + 1) * CELL));
    mountains.addRoads(`${i}_${j}`, roads.map(mountains.cutRoad));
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

test('hills, plains and coast match the survey across Kerala', () => {
  const places = [[96473, 481, 2087], [78816, -1089, 1454], [...starts.Kalpetta, 760], [...starts.Painavu, 830], [...starts.Alappuzha, 2], [...starts.Kozhikode, 5], [...starts.Palakkad, 85]];
  for (const place of places) {
    const [[x, z], height] = [place, place.at(-1)];
    assert.ok(Math.abs(at(x, z) - height) < Math.max(5, height * 0.08), `${x} ${z}: ${at(x, z)}, not ${height}`);
  }
  assert.ok(inMountains(96473, 481) && inMountains(...starts.Painavu) && !inMountains(...starts.Alappuzha));
});

test('every start outside the hand-built places has heights, and those places have none', () => {
  for (const [name, [x, z]] of Object.entries(starts)) assert.ok(inFlats(x, z) || hasHeights(squareAt(x, z)), name);
  assert.ok(!onHills(0, 0) && onHills(...starts.Alappuzha));
  assert.ok(Math.abs(at(4950, 0)) < 0.2, 'the hills meet Kochi level');
});

test('going west from Alappuzha the land becomes sand, then sea', () => {
  const [startX, z] = starts.Alappuzha;
  const seen = [];
  for (let x = startX; x > startX - 9000; x -= 10) {
    at(x, z);
    const here = mountains.inSea(x, z) ? 'sea' : mountains.sandAt(x, z) > 0.8 ? 'sand' : 'land';
    if (seen.at(-1) !== here) seen.push(here);
  }
  assert.deepEqual(seen, ['land', 'sand', 'sea']);
});

test('the level places cover the hand-built ones', () => {
  [BOUNDS, AIRPORT_BOUNDS, STADIUM_BOUNDS, FORTKOCHI_BOUNDS].forEach((place, i) => {
    for (const edge of ['x0', 'x1', 'z0', 'z1']) assert.ok(Math.abs(FLATS[i][edge] - place[edge]) <= 1, `${i} ${edge}`);
  });
});

test('squares of height join without a step', () => {
  for (const [x, z] of [[96000, 481], [70000, -25600]]) {
    const edge = [Math.round(x / 12800) * 12800, Math.round(z / 12800) * 12800];
    for (const [dx, dz, px, pz] of [[0.01, 0, edge[0], z], [0, 0.01, x, edge[1]]]) {
      assert.ok(Math.abs(at(px - dx, pz - dz) - at(px + dx, pz + dz)) < 0.15, `${px} ${pz}`);
    }
  }
});

test('sea is drawn in fine cells by the shore and one long run beyond', () => {
  const runs = seaRuns((column) => [12, 12, 12, 6, 1, -1][column], () => true, 5);
  assert.deepEqual(runs.slice(0, 4).map(({ row, from, to }) => [row, from, to]), [[0, 0, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5]]);
});

test('taking a road away leaves the ground as it was', () => {
  const [x, z] = [startX + 60, startZ + 60];
  const before = mountains.height(x, z);
  mountains.addRoads('extra', [mountains.cutRoad([x - 20, z - 20, x + 20, z + 20, 6])]);
  assert.equal(mountains.sample(x, z).asphalt, 1);
  mountains.removeRoads('extra');
  assert.equal(mountains.height(x, z), before);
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
  for (const [grade, seconds] of [[0.2, 1 / 60], [0.3, 1 / 10]]) {
    const mountainDrive = createMountainDrive(flat('dirt', (x, z) => z * grade));
    const car = createCar();
    for (let t = 0; t < 5; t += seconds) mountainDrive.step(car, { throttle: 0, steer: 0, handbrake: false }, [], seconds);
    assert.ok(Math.hypot(car.x, car.z) < 0.4, `${grade}: ${car.x} ${car.z}`);
  }
});

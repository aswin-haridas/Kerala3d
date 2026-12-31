import assert from 'node:assert/strict';
import test from 'node:test';
import { createColliders } from '../geometry/grid.js';
import { createCar, placeCar, rideOver, updateCar } from './car.js';
import { roadHeight } from '../geometry/polyline.js';

const idle = { throttle: 0, steer: 0, handbrake: false };

function run(car, input, seconds, colliders = [], fps = 60) {
  for (let i = 0; i < Math.round(seconds * fps); i++) updateCar(car, { ...idle, ...input }, colliders, 1 / fps);
  return car;
}

test('a parked car does not rotate when steered', () => {
  assert.equal(run(createCar(), { steer: 1 }, 1).heading, 0);
});

test('steering left turns left going forward and swings the other way in reverse', () => {
  assert.ok(run(createCar(), { throttle: 1, steer: 1 }, 1).heading > 0.2);
  assert.ok(run(createCar(), { throttle: -1, steer: 1 }, 1).heading < -0.2);
});

test('the car levels out at 120 km/h and crawls in reverse', () => {
  const forward = run(createCar(), { throttle: 1 }, 60).speed * 3.6;
  const reverse = run(createCar(), { throttle: -1 }, 30).speed;
  assert.ok(Math.abs(forward - 120) < 0.5, `${forward}`);
  assert.ok(reverse < -5 && reverse > -8, `${reverse}`);
});

test('grass and dirt slow the car without stopping it', () => {
  const speed = run(createCar(), { throttle: 1, offRoad: true }, 30).speed * 3.6;
  assert.ok(speed > 45 && speed < 65, `${speed}`);
});

test('a thin wall still stops the car at top speed', () => {
  const wall = [{ x: 0, z: 1200, hw: 10, hd: 0.15 }];
  const car = run(createCar(), { throttle: 1 }, 60, wall);
  assert.ok(car.z + 2.17 <= 1199.9 && car.z > 1190, `${car.z}`);
});

test('braking stops much sooner than coasting, and coasting settles at zero', () => {
  const braked = run(run(createCar(), { throttle: 1 }, 3), { throttle: -1 }, 0.8);
  const coasted = run(run(createCar(), { throttle: 1 }, 3), {}, 0.8);
  assert.ok(braked.speed < coasted.speed / 2);
  assert.equal(run(coasted, {}, 20).speed, 0);
});

test('only the handbrake makes the car slide', () => {
  const peakSlip = (handbrake) => {
    const car = run(createCar(), { throttle: 1 }, 2.5);
    let peak = 0;
    for (let i = 0; i < 40; i++) {
      run(car, { steer: 1, handbrake }, 1 / 60);
      peak = Math.max(peak, Math.abs(car.slip));
    }
    return peak;
  };
  assert.ok(peakSlip(false) < 0.5, `${peakSlip(false)}`);
  assert.ok(peakSlip(true) > 3, `${peakSlip(true)}`);
});

test('a head-on hit stops the nose at the wall and reversing gets free', () => {
  const wall = [{ x: 0, z: 20, hw: 10, hd: 0.2 }];
  const car = run(createCar(), { throttle: 1 }, 6, wall);
  assert.ok(car.z + 2.17 <= 19.81 && car.z > 16, `${car.z}`);
  assert.ok(Math.abs(car.heading) < 0.01);
  car.engineOn = true;
  assert.ok(run(car, { throttle: -1 }, 2, wall).z < 14);
});

test('a crash never bounces the car back and stalls the engine until restarted', () => {
  const wall = [{ x: 0, z: 20, hw: 10, hd: 0.2 }];
  const car = createCar();
  let slowest = 0;
  for (let i = 0; i < 360; i++) {
    run(car, { throttle: 1 }, 1 / 60, wall);
    slowest = Math.min(slowest, car.speed);
  }
  assert.ok(slowest > -0.01, `${slowest}`);
  assert.equal(car.engineOn, false);
  const stuckAt = car.z;
  assert.equal(run(car, { throttle: -1 }, 1, wall).z, stuckAt);
  car.engineOn = true;
  assert.ok(run(car, { throttle: -1 }, 1, wall).z < stuckAt - 1);
});

test('a slow bump keeps the engine running and a hard hit stalls it', () => {
  const runsAfterHitAt = (kmh, moving) => {
    const car = createCar();
    car.vz = kmh / 3.6;
    run(car, { throttle: 0 }, 1, [{ x: 0, z: 2.6, hw: 10, hd: 0.2, ...moving }]);
    return car.engineOn;
  };
  assert.equal(runsAfterHitAt(15), true);
  assert.equal(runsAfterHitAt(25), true);
  assert.equal(runsAfterHitAt(45), false);
  assert.equal(runsAfterHitAt(45, { vx: 0, vz: 0 }), true, 'traffic never stalls it');
});

test('impact is reported once per hit and grows with speed', () => {
  const hitsFrom = (distance) => {
    const wall = [{ x: 0, z: distance, hw: 10, hd: 0.2 }];
    const car = createCar();
    const hits = [];
    for (let i = 0; i < 300; i++) {
      run(car, { throttle: 1 }, 1 / 60, wall);
      if (car.impact > 1.5) hits.push(car.impact);
    }
    return hits;
  };
  const [slow, fast] = [hitsFrom(4), hitsFrom(25)];
  assert.equal(slow.length, 1);
  assert.equal(fast.length, 1);
  assert.ok(fast[0] > slow[0] * 2, `${slow} ${fast}`);
});

test('a parking nudge stops the car but keeps the engine running', () => {
  const wall = [{ x: 0, z: 3, hw: 10, hd: 0.2 }];
  const car = run(createCar(), { throttle: 1 }, 1, wall);
  assert.equal(car.engineOn, true);
  assert.ok(Math.abs(car.speed) < 0.2, `${car.speed}`);
});

test('a glancing hit deflects the car along the wall', () => {
  const wall = [{ x: 4, z: 50, hw: 0.2, hd: 100 }];
  const car = createCar();
  placeCar(car, 0, 0, 0.3);
  run(car, { throttle: 1 }, 3, wall);
  assert.ok(car.heading < 0.15, `${car.heading}`);
  assert.ok(car.speed > 8 && car.x < 3.2, `${car.speed} ${car.x}`);
});

test('handling is the same at different frame rates', () => {
  const slow = run(createCar(), { throttle: 1, steer: 1 }, 2, [], 30);
  const fast = run(createCar(), { throttle: 1, steer: 1 }, 2, [], 120);
  assert.ok(Math.hypot(slow.x - fast.x, slow.z - fast.z) < 0.1);
});

test('a wall turned 45 degrees blocks on its real face, not its bounding box', () => {
  const wall = [{ x: 0, z: 20, hw: 10, hd: 0.2, r: Math.PI / 4 }];
  const passing = createCar();
  placeCar(passing, -10, 0, 0);
  assert.ok(run(passing, { throttle: 1 }, 1.8, wall).z > 8);
  assert.equal(passing.x, -10);
  const hitting = run(createCar(), { throttle: 1 }, 6, wall);
  assert.ok(hitting.x + hitting.z < 20, `${hitting.x} ${hitting.z}`);
});

test('nearby colliders are found and block a walker', () => {
  const colliders = createColliders();
  colliders.add({ x: 30, z: 30, hw: 5, hd: 0.2, r: Math.PI / 4 });
  assert.ok(colliders.blocks(33, 27, 0.4));
  assert.ok(!colliders.blocks(33, 33, 0.4));
  assert.equal(colliders.near(90, 90).length, 0);
});

test('climbing a wide sloping road is smooth, not a staircase', () => {
  const slope = Array.from({ length: 40 }, (_, i) => [0, i * 5, i * 0.4]);
  const segments = slope.slice(1).map((b, i) => ({ a: slope[i], b, halfWidth: 12, owner: slope }));
  for (let z = 20; z < 170; z += 0.3) {
    assert.ok(Math.abs(roadHeight(6, z, segments) - z * 0.08) < 0.001);
  }
});

test('a step between two road decks is eased over several frames', () => {
  const car = Object.assign(createCar(), { speed: 15, y: 0, ground: 0, stepLeft: 0 });
  const heights = Array.from({ length: 60 }, () => {
    rideOver(car, 0.5, 1 / 60);
    return car.y;
  });
  heights.reduce((before, height) => {
    assert.ok(height >= before && height - before < 0.08);
    return height;
  }, 0);
  assert.ok(heights.at(-1) > 0.49);
});

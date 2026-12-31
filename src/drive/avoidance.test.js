import assert from 'node:assert/strict';
import test from 'node:test';
import {
  candidateOffsets,
  createAvoidance,
  findBlocker,
  isPathClear,
  isRearClear,
  playerObstacle,
  projectObstacle,
  stepAvoidance,
} from './avoidance.js';

const FWD = [0, 1];
const wideBounds = { minOffset: -6, maxOffset: 6 };
const baseEgo = (over = {}) => ({ x: 0, z: 0, hw: 0.85, hd: 2.1, speed: 6, cruise: 10, ...over });
const box = (x, z, over = {}) => ({ x, z, hw: 0.85, hd: 2.1, r: 0, vx: 0, vz: 0, isStatic: false, ...over });

test('projectObstacle maps forward (+Z) and left-positive (+X) consistently', () => {
  const ego = baseEgo();
  const p = projectObstacle(ego, box(2, 10), ...FWD);
  assert.equal(p.ahead, 10);
  assert.equal(p.aside, 2);
  assert.ok(Math.abs(p.gap - (10 - 2.1 - 2.1)) < 1e-9);
});

test('passes around a blocker on the left when the right side is blocked', () => {
  const state = createAvoidance();
  const ego = baseEgo();
  const obstacles = [
    box(0, 15, { isStatic: true }),
    box(-3.2, 16, { isStatic: true }), // blocks right (negative offset)
  ];
  const res = stepAvoidance(state, ego, obstacles, ...FWD, wideBounds, 0.05);
  assert.ok(res.target > 1.5, `expected left bypass target > 1.5, got ${res.target}`);
  assert.equal(res.phase, 'bypass');
  assert.equal(res.signal, 1);
  assert.equal(res.yielding, false);
});

test('passes around a blocker on the right when the left side is blocked', () => {
  const state = createAvoidance();
  const ego = baseEgo();
  const obstacles = [
    box(0, 15, { isStatic: true }),
    box(3.2, 16, { isStatic: true }), // blocks left (positive offset)
  ];
  const res = stepAvoidance(state, ego, obstacles, ...FWD, wideBounds, 0.05);
  assert.ok(res.target < -1.5, `expected right bypass target < -1.5, got ${res.target}`);
  assert.equal(res.phase, 'bypass');
  assert.equal(res.signal, -1);
  assert.equal(res.yielding, false);
});

test('yields cleanly when both sides are blocked, then bypasses once a side opens', () => {
  const state = createAvoidance();
  const ego = baseEgo({ speed: 0 });
  const blocker = box(0, 12, { isStatic: true });
  const leftWall = box(3.0, 12, { isStatic: true });
  const rightWall = box(-3.0, 12, { isStatic: true });

  const blocked = stepAvoidance(state, ego, [blocker, leftWall, rightWall], ...FWD, wideBounds, 0.1);
  assert.equal(blocked.yielding, true);
  assert.equal(blocked.phase, 'yield');
  assert.equal(blocked.target, 0);

  // Right side clears: should now choose right bypass
  const cleared = stepAvoidance(state, ego, [blocker, leftWall], ...FWD, wideBounds, 0.1);
  assert.equal(cleared.yielding, false);
  assert.equal(cleared.phase, 'bypass');
  assert.ok(cleared.target < -1.5, `expected right bypass after clearing, got ${cleared.target}`);
});

test('waits for oncoming traffic occupying the bypass path, then bypasses once clear', () => {
  const state = createAvoidance();
  const ego = baseEgo({ speed: 4, cruise: 10 });
  const blocker = box(0, 14, { isStatic: true });
  const leftWall = box(3.2, 14, { isStatic: true });
  const oncoming = box(-2.5, 28, { vz: -10 }); // oncoming right in the bypass lane

  assert.equal(isPathClear(ego, -2.5, 22, [blocker, leftWall, oncoming], ...FWD), false);
  const res1 = stepAvoidance(state, ego, [blocker, leftWall, oncoming], ...FWD, wideBounds, 0.1);
  assert.equal(res1.yielding, true);
  assert.equal(res1.phase, 'yield');

  // Once oncoming passes behind ego
  const oncomingPassed = box(-2.5, -10, { vz: -10 });
  const res2 = stepAvoidance(state, ego, [blocker, leftWall, oncomingPassed], ...FWD, wideBounds, 0.1);
  assert.equal(res2.yielding, false);
  assert.ok(res2.target < -1.5);
});

test('steers smoothly without teleporting and returns to home lane after passing blocker', () => {
  const state = createAvoidance();
  let ego = baseEgo({ x: 0, z: 0, speed: 6, cruise: 10 });
  const blocker = box(0, 12, { isStatic: true });
  const dt = 1 / 60;

  let prevOffset = 0;
  let maxOffset = 0;
  for (let i = 0; i < 420; i++) {
    const res = stepAvoidance(state, ego, [blocker], ...FWD, wideBounds, dt);
    const step = Math.abs(res.offset - prevOffset);
    assert.ok(step <= 2.8 * dt + 1e-6, `lateral step too large: ${step}`);
    prevOffset = res.offset;
    maxOffset = Math.max(maxOffset, Math.abs(res.offset));
    ego = { ...ego, x: res.offset, z: ego.z + 6 * dt };
    // Reset ego.x to lane origin when passing home-lane-relative obstacles:
    // stepAvoidance expects ego at home lane center (0, z)
    ego.x = 0;
  }

  assert.ok(maxOffset > 1.8, `expected meaningful bypass offset, got ${maxOffset}`);
  assert.equal(state.offset, 0, 'should return smoothly to home lane once past blocker');
  assert.equal(state.active, false);
  assert.equal(state.phase, 'cruise');
});

test('commits to chosen side without oscillating when both sides are equally clear', () => {
  const state = createAvoidance();
  const ego = baseEgo({ speed: 6 });
  const blocker = box(0, 16, { isStatic: true });

  const first = stepAvoidance(state, ego, [blocker], ...FWD, wideBounds, 0.1);
  const sign = Math.sign(first.target);
  assert.notEqual(sign, 0);

  for (let i = 0; i < 20; i++) {
    const res = stepAvoidance(state, ego, [blocker], ...FWD, wideBounds, 0.1);
    assert.equal(Math.sign(res.target), sign, 'must stay committed to initial bypass side');
  }
});

test('respects road width and static collider bounds', () => {
  const ego = baseEgo();
  const blocker = box(0, 12, { isStatic: true });
  const narrowBounds = { minOffset: -1.5, maxOffset: 1.5 };
  assert.deepEqual(candidateOffsets(projectObstacle(ego, blocker, ...FWD), ego, narrowBounds), []);

  const state = createAvoidance();
  const res = stepAvoidance(state, ego, [blocker], ...FWD, narrowBounds, 0.1);
  assert.ok(res.offset >= narrowBounds.minOffset && res.offset <= narrowBounds.maxOffset);
  assert.equal(res.yielding, true);

  // Static collider wall on the left forces bypass on the right
  const wallLeft = box(2.5, 14, { hw: 1.0, hd: 4.0, isStatic: true });
  const res2 = stepAvoidance(createAvoidance(), ego, [blocker, wallLeft], ...FWD, wideBounds, 0.1);
  assert.ok(res2.target < 0, `expected right bypass around static left wall, got ${res2.target}`);
});

test('handles player car parked sideways blocking the lane', () => {
  const car = {
    x: 0,
    z: 14,
    heading: Math.PI / 2, // sideways across the lane
    vx: 0,
    vz: 0,
    handling: { halfWidth: 0.84, halfLength: 2.17 },
  };
  const obs = playerObstacle(car);
  const ego = baseEgo();
  const p = projectObstacle(ego, obs, ...FWD);
  assert.ok(p.across > 2.0, `sideways car should expose length laterally, got ${p.across}`);
  assert.ok(findBlocker(ego, [obs], ...FWD), 'sideways player car must be detected as blocker');

  const res = stepAvoidance(createAvoidance(), ego, [obs], ...FWD, wideBounds, 0.1);
  assert.equal(res.phase, 'bypass');
  assert.ok(Math.abs(res.target) > 0.85 + p.across + 0.4, 'bypass offset must clear sideways car length');
});

test('overtakes slow moving same-direction vehicles when clear, and yields if oncoming blocks merge', () => {
  const ego = baseEgo({ cruise: 12, speed: 10 });
  const slowCar = box(0, 14, { vz: 7 }); // moving at 7, between 12*0.45=5.4 and 12*0.75=9

  const stateClear = createAvoidance();
  const resClear = stepAvoidance(stateClear, ego, [slowCar], ...FWD, wideBounds, 0.1);
  assert.equal(resClear.phase, 'overtake');
  assert.ok(Math.abs(resClear.target) > 1.5);

  // Block both sides with oncoming traffic in the passing lanes
  const oncomingRight = box(-2.5, 30, { vz: -12 });
  const oncomingLeft = box(2.5, 30, { vz: -12 });
  const stateBlocked = createAvoidance();
  const resBlocked = stepAvoidance(stateBlocked, ego, [slowCar, oncomingRight, oncomingLeft], ...FWD, wideBounds, 0.1);
  assert.equal(resBlocked.yielding, true);
  assert.equal(resBlocked.phase, 'yield');
});

test('honks when stuck behind a live blocker and reverses when pinned with clear rear', () => {
  const state = createAvoidance();
  const ego = baseEgo({ speed: 0 });
  const pinnedCar = box(0, 5.2, { isStatic: false }); // gap = 5.2 - 2.1 - 2.1 = 1.0 < 1.8
  const tightBounds = { minOffset: -1.8, maxOffset: 1.8 };

  let sawHonk = false;
  let sawReverse = false;
  for (let i = 0; i < 35; i++) {
    const res = stepAvoidance(state, ego, [pinnedCar], ...FWD, tightBounds, 0.1);
    if (res.honk) sawHonk = true;
    if (res.phase === 'reverse') {
      sawReverse = true;
      assert.ok(res.reverseSpeed < 0);
      break;
    }
  }
  assert.equal(sawHonk, true, 'should honk after waiting behind live blocker');
  assert.equal(sawReverse, true, 'should enter reverse recovery when pinned and rear is clear');

  // When rear is blocked, must NOT reverse
  const stateRearBlocked = createAvoidance();
  const rearCar = box(0, -5.5, { isStatic: false });
  assert.equal(isRearClear(ego, 0, 3.0, [rearCar], ...FWD), false);
  for (let i = 0; i < 35; i++) {
    const res = stepAvoidance(stateRearBlocked, ego, [pinnedCar, rearCar], ...FWD, tightBounds, 0.1);
    assert.notEqual(res.phase, 'reverse', 'must not reverse into obstacle behind ego');
  }
});

test('defensively yields toward road edge and slows for encroaching oncoming vehicle', () => {
  const state = createAvoidance();
  const ego = baseEgo({ speed: 10, cruise: 10 });
  const encroaching = box(0.2, 20, { vz: -10 }); // oncoming encroaching in our lane

  const res = stepAvoidance(state, ego, [encroaching], ...FWD, wideBounds, 0.1);
  assert.equal(res.phase, 'yield');
  assert.ok(res.target > 0, 'should nudge toward left edge/shoulder (+offset in LHD)');
  assert.ok(res.maxSpeed < ego.cruise, 'should slow smoothly for oncoming vehicle');
});

test('oncoming yield does not steer into a blocker ahead', () => {
  const state = createAvoidance();
  const ego = baseEgo({ speed: 6, cruise: 10 });
  const blocker = box(0, 14, { isStatic: true });
  const encroaching = box(0.2, 30, { vz: -8 });

  const res = stepAvoidance(state, ego, [blocker, encroaching], ...FWD, wideBounds, 0.1);
  assert.ok(Math.abs(res.target) < 0.01 || Math.abs(res.target) > 1.7, `target must not steer into blocker: ${res.target}`);
  assert.ok(res.maxSpeed < ego.cruise, 'should still slow down for oncoming traffic');
});

test('slows down for tight passing clearance and dense obstacle clusters', () => {
  const ego = baseEgo({ speed: 10, cruise: 12 });
  const sideCar = box(2.1, 1, { isStatic: true }); // lat clearance = 2.1 - 1.7 = 0.4 < 0.7
  const resTight = stepAvoidance(createAvoidance(), ego, [sideCar], ...FWD, wideBounds, 0.1);
  assert.ok(resTight.maxSpeed < ego.cruise, `expected caution speed < ${ego.cruise}, got ${resTight.maxSpeed}`);

  const cluster = [box(3.0, 6), box(-3.0, 10), box(3.2, 14)];
  const resDense = stepAvoidance(createAvoidance(), ego, cluster, ...FWD, wideBounds, 0.1);
  assert.ok(resDense.maxSpeed <= Math.max(4, ego.cruise * 0.65) + 1e-6);
});

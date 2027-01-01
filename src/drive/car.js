const WHEELBASE = 2.56;
const HALF_WIDTH = 0.84;
const HALF_LENGTH = 2.17;
const CAR_HANDLING = {
  wheelbase: WHEELBASE, halfWidth: HALF_WIDTH, halfLength: HALF_LENGTH,
};
export const BIKE_HANDLING = { wheelbase: 1.37, halfWidth: 0.4, halfLength: 1.03 };

export const handlingFor = (car) => car.handling ?? CAR_HANDLING;

const TOP_SPEED = 120 / 3.6;
const ENGINE_ACCEL = 9;
const REVERSE_ACCEL = 5;
const REVERSE_FADE_SPEED = 9;
const BRAKE_DECEL = 14;
const HANDBRAKE_DECEL = 6;
const ROLLING_DECEL = 0.8;
const DRAG_PER_SPEED = 0.12;
const ROUGH_DRAG_PER_SPEED = 0.25; // on grass and dirt, which holds the car to about 55 km/h
const ENGINE_FADE_SPEED = TOP_SPEED / (1 - (ROLLING_DECEL + DRAG_PER_SPEED * TOP_SPEED) / ENGINE_ACCEL);

const MAX_STEER = 0.6;
const STEER_SPEED_FALLOFF = 0.07;
const STEER_RATE = 2.4;
const STEER_RETURN_RATE = 4;
const YAW_RESPONSE = 9;

const TIRE_GRIP = 11;
const HANDBRAKE_GRIP = 4;
const HANDBRAKE_YAW_BOOST = 2.2;

const SCRAPE_FRICTION = 0.3;
const STALL_IMPACT = 30 / 3.6;
const ENGINE_OFF_DECEL = 3;
const GRAVITY = 9.8;
const CONTACT_TOLERANCE = 0.05;
const MAX_STEP = 1 / 120;

const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
const approach = (value, target, step) => value + clamp(target - value, step);

export function createCar() {
  return {
    x: 0, z: 0, heading: 0, slope: 0,
    vx: 0, vz: 0, yawRate: 0,
    steer: 0, speed: 0, slip: 0, accel: 0,
    braking: false, engineOn: true, impact: 0,
  };
}

const STEEPEST_ROAD = 0.25;
const STEP_SETTLING = 9;

export function rideOver(car, ground, dt) {
  const climb = ground - car.ground;
  const isStep = Math.abs(climb) > Math.abs(car.speed) * dt * STEEPEST_ROAD + 0.005;
  car.stepLeft = (car.stepLeft - (isStep ? climb : 0)) * Math.exp(-STEP_SETTLING * dt);
  car.ground = ground;
  car.y = ground + car.stepLeft;
}

export function placeCar(car, x, z, heading) {
  Object.assign(car, createCar(), { x, z, heading });
}

export function updateCar(car, input, colliders, dt) {
  if (dt <= 0) return;
  const speedBefore = car.speed;
  car.impact = 0;
  const steps = Math.ceil(dt / MAX_STEP);
  for (let i = 0; i < steps; i++) stepCar(car, input, colliders, dt / steps);
  car.accel = (car.speed - speedBefore) / dt;
}

export function carReach(car, yaw) {
  const { halfWidth, halfLength } = handlingFor(car);
  const cos = Math.abs(Math.cos(car.heading - yaw));
  const sin = Math.abs(Math.sin(car.heading - yaw));
  return { across: cos * halfWidth + sin * halfLength, along: sin * halfWidth + cos * halfLength };
}

const _contact = { depth: 0, nx: 0, nz: 0 };
const _arm = { x: 0, z: 0 };
const _cornerX = new Float64Array(4);
const _cornerZ = new Float64Array(4);
const _cornerAlong = new Float64Array(4);

function stepCar(car, input, colliders, dt) {
  measureVelocity(car);
  steerWheels(car, input.steer, dt);

  const speed = drive(car, input, dt);
  const slip = approach(car.slip, 0, (input.handbrake ? HANDBRAKE_GRIP : TIRE_GRIP) * dt);
  setVelocity(car, speed, slip);
  turn(car, input.handbrake, dt);

  car.x += car.vx * dt;
  car.z += car.vz * dt;
  for (let i = 0; i < colliders.length; i++) collide(car, colliders[i]);
  measureVelocity(car);
}

function measureVelocity(car) {
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  car.speed = car.vx * sin + car.vz * cos;
  car.slip = car.vx * cos - car.vz * sin;
}

function setVelocity(car, speed, slip) {
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  car.speed = speed;
  car.slip = slip;
  car.vx = speed * sin + slip * cos;
  car.vz = speed * cos - slip * sin;
}

function steerWheels(car, steerInput, dt) {
  const target = (steerInput * MAX_STEER) / (1 + Math.abs(car.speed) * STEER_SPEED_FALLOFF);
  const returning = steerInput === 0 || steerInput * car.steer < 0;
  car.steer = approach(car.steer, target, (returning ? STEER_RETURN_RATE : STEER_RATE) * dt);
}

function drive(car, { throttle, handbrake, offRoad }, dt) {
  const { speed } = car;
  const pedalBraking = throttle * speed < 0;
  car.braking = pedalBraking || handbrake;

  let decel = ROLLING_DECEL + (DRAG_PER_SPEED + (offRoad ? ROUGH_DRAG_PER_SPEED : 0)) * Math.abs(speed);
  if (pedalBraking) decel += BRAKE_DECEL;
  if (handbrake) decel += HANDBRAKE_DECEL;
  if (!car.engineOn) decel += ENGINE_OFF_DECEL;

  let push = -GRAVITY * Math.sin(car.slope);
  const powered = car.engineOn && !car.braking;
  if (powered && throttle > 0) push += ENGINE_ACCEL * Math.max(0, 1 - speed / ENGINE_FADE_SPEED);
  if (powered && throttle < 0) push -= REVERSE_ACCEL * Math.max(0, 1 + speed / REVERSE_FADE_SPEED);

  return approach(speed + push * dt, 0, decel * dt);
}

function turn(car, handbrake, dt) {
  const gripLimit = (TIRE_GRIP * (handbrake ? HANDBRAKE_YAW_BOOST : 1)) / Math.max(Math.abs(car.speed), 1);
  const wantedYawRate = clamp((car.speed * Math.tan(car.steer)) / handlingFor(car).wheelbase, gripLimit);
  car.yawRate += (wantedYawRate - car.yawRate) * Math.min(1, YAW_RESPONSE * dt);
  car.heading += car.yawRate * dt;
}

function testAxis(ax, az, dx, dz, sin, cos, halfWidth, halfLength, boxSin, boxCos, boxHw, boxHd, bestDepth) {
  const cReach = halfLength * Math.abs(sin * ax + cos * az) + halfWidth * Math.abs(cos * ax - sin * az);
  const bReach = boxHw * Math.abs(boxCos * ax - boxSin * az) + boxHd * Math.abs(boxSin * ax + boxCos * az);
  const distance = dx * ax + dz * az;
  const depth = cReach + bReach - Math.abs(distance);
  if (depth <= 0) return -1;
  if (depth < bestDepth) {
    const side = distance < 0 ? -1 : 1;
    _contact.depth = depth;
    _contact.nx = ax * side;
    _contact.nz = az * side;
    return depth;
  }
  return bestDepth;
}

function findContact(car, box, sin, cos, halfWidth, halfLength) {
  const dx = car.x - box.x;
  const dz = car.z - box.z;
  const boxR = box.r ?? 0;
  const boxSin = boxR === 0 ? 0 : Math.sin(boxR);
  const boxCos = boxR === 0 ? 1 : Math.cos(boxR);

  let best = Infinity;
  best = testAxis(boxCos, -boxSin, dx, dz, sin, cos, halfWidth, halfLength, boxSin, boxCos, box.hw, box.hd, best);
  if (best < 0) return null;
  best = testAxis(boxSin, boxCos, dx, dz, sin, cos, halfWidth, halfLength, boxSin, boxCos, box.hw, box.hd, best);
  if (best < 0) return null;
  best = testAxis(sin, cos, dx, dz, sin, cos, halfWidth, halfLength, boxSin, boxCos, box.hw, box.hd, best);
  if (best < 0) return null;
  best = testAxis(cos, -sin, dx, dz, sin, cos, halfWidth, halfLength, boxSin, boxCos, box.hw, box.hd, best);
  if (best < 0) return null;
  return _contact;
}

function contactArm(nx, nz, sin, cos, halfWidth, halfLength) {
  const sx = sin * halfLength;
  const sz = cos * halfLength;
  const lx = cos * halfWidth;
  const lz = -sin * halfWidth;

  _cornerX[0] = sx + lx; _cornerZ[0] = sz + lz;
  _cornerX[1] = sx - lx; _cornerZ[1] = sz - lz;
  _cornerX[2] = -sx + lx; _cornerZ[2] = -sz + lz;
  _cornerX[3] = -sx - lx; _cornerZ[3] = -sz - lz;

  let deepest = Infinity;
  for (let i = 0; i < 4; i++) {
    const along = _cornerX[i] * nx + _cornerZ[i] * nz;
    _cornerAlong[i] = along;
    if (along < deepest) deepest = along;
  }

  const limit = deepest + CONTACT_TOLERANCE;
  let sumX = 0;
  let sumZ = 0;
  let count = 0;
  for (let i = 0; i < 4; i++) {
    if (_cornerAlong[i] < limit) {
      sumX += _cornerX[i];
      sumZ += _cornerZ[i];
      count++;
    }
  }
  _arm.x = sumX / count;
  _arm.z = sumZ / count;
  return _arm;
}

export function collide(car, box) {
  const { halfWidth, halfLength } = handlingFor(car);
  const dx = car.x - box.x;
  const dz = car.z - box.z;
  const maxReach = box.hw + box.hd + halfWidth + halfLength;
  if (dx > maxReach || dx < -maxReach || dz > maxReach || dz < -maxReach) return;
  const reach = Math.hypot(box.hw, box.hd) + Math.hypot(halfWidth, halfLength);
  if (Math.abs(dx) > reach || Math.abs(dz) > reach) return;
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const contact = findContact(car, box, sin, cos, halfWidth, halfLength);
  if (!contact) return;
  const { nx, nz, depth } = contact;
  car.x += nx * depth;
  car.z += nz * depth;

  const arm = contactArm(nx, nz, sin, cos, halfWidth, halfLength);
  const lever = arm.z * nx - arm.x * nz;
  const boxVx = box.vx ?? 0;
  const boxVz = box.vz ?? 0;
  const closing = (car.vx - boxVx) * nx + (car.vz - boxVz) * nz + car.yawRate * lever;
  if (closing >= 0) return;

  car.impact = Math.max(car.impact, -closing);
  const isTraffic = box.vx !== undefined;
  if (!isTraffic && -closing > STALL_IMPACT) car.engineOn = false;

  const spinPerImpulse = 3 / (halfWidth ** 2 + halfLength ** 2);
  const impulse = -closing / (1 + lever * lever * spinPerImpulse);
  const tangentSpeed = car.vx * -nz + car.vz * nx;
  const scrape = clamp(-tangentSpeed, impulse * SCRAPE_FRICTION);
  car.vx += nx * impulse - nz * scrape;
  car.vz += nz * impulse + nx * scrape;
  car.yawRate += lever * impulse * spinPerImpulse;
}

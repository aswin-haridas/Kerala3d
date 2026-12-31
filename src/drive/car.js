const WHEELBASE = 2.56;
const HALF_WIDTH = 0.84;
const HALF_LENGTH = 2.17;
const CAR_HANDLING = {
  wheelbase: WHEELBASE, halfWidth: HALF_WIDTH, halfLength: HALF_LENGTH,
};
export const BIKE_HANDLING = { wheelbase: 1.37, halfWidth: 0.4, halfLength: 1.03 };

const handlingFor = (car) => car.handling ?? CAR_HANDLING;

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

function stepCar(car, input, colliders, dt) {
  measureVelocity(car);
  steerWheels(car, input.steer, dt);

  const speed = drive(car, input, dt);
  const slip = approach(car.slip, 0, (input.handbrake ? HANDBRAKE_GRIP : TIRE_GRIP) * dt);
  setVelocity(car, speed, slip);
  turn(car, input.handbrake, dt);

  car.x += car.vx * dt;
  car.z += car.vz * dt;
  colliders.forEach((collider) => collide(car, collider));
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

function findContact(car, box) {
  const { halfWidth, halfLength } = handlingFor(car);
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const dx = car.x - box.x;
  const dz = car.z - box.z;
  let contact = null;

  const boxSin = Math.sin(box.r ?? 0);
  const boxCos = Math.cos(box.r ?? 0);

  for (const [ax, az] of [[boxCos, -boxSin], [boxSin, boxCos], [sin, cos], [cos, -sin]]) {
    const carReach = halfLength * Math.abs(sin * ax + cos * az) + halfWidth * Math.abs(cos * ax - sin * az);
    const boxReach = box.hw * Math.abs(boxCos * ax - boxSin * az) + box.hd * Math.abs(boxSin * ax + boxCos * az);
    const distance = dx * ax + dz * az;
    const depth = carReach + boxReach - Math.abs(distance);
    if (depth <= 0) return null;
    if (!contact || depth < contact.depth) {
      const side = distance < 0 ? -1 : 1;
      contact = { depth, nx: ax * side, nz: az * side };
    }
  }
  return contact;
}

function contactArm(car, nx, nz) {
  const { halfWidth, halfLength } = handlingFor(car);
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([front, left]) => {
    const x = sin * halfLength * front + cos * halfWidth * left;
    const z = cos * halfLength * front - sin * halfWidth * left;
    return { x, z, along: x * nx + z * nz };
  });
  const deepest = Math.min(...corners.map((corner) => corner.along));
  const touching = corners.filter((corner) => corner.along < deepest + CONTACT_TOLERANCE);
  return {
    x: touching.reduce((sum, corner) => sum + corner.x, 0) / touching.length,
    z: touching.reduce((sum, corner) => sum + corner.z, 0) / touching.length,
  };
}

export function collide(car, box) {
  const { halfWidth, halfLength } = handlingFor(car);
  const reach = Math.hypot(box.hw, box.hd) + Math.hypot(halfWidth, halfLength);
  if (Math.abs(car.x - box.x) > reach || Math.abs(car.z - box.z) > reach) return;
  const contact = findContact(car, box);
  if (!contact) return;
  const { nx, nz, depth } = contact;
  car.x += nx * depth;
  car.z += nz * depth;

  const arm = contactArm(car, nx, nz);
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

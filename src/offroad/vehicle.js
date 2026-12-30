import { MathUtils, Quaternion, Vector3 } from 'three';
import { blend } from './mountains.js';

export const STEP = 1 / 240;
// Sizes match the 4x4 model as the game scales it.
const WHEEL_RADIUS = 0.34;
/** Centre of mass above the point where the jeep model meets the ground. */
export const MASS_CENTRE = new Vector3(0, 0.65, 0.06);

const GRAVITY = 9.81;
const MASS = 1500;
const INERTIA = new Vector3(2300, 2600, 750); // pitch, yaw, roll
const REST_LENGTH = 0.45;
const STATIC_TRAVEL = 0.17;
/** Suspension length when parked. */
export const STATIC_LENGTH = REST_LENGTH - STATIC_TRAVEL;
const STATIC_LOAD = (MASS * GRAVITY) / 4;
const SPRING = STATIC_LOAD / STATIC_TRAVEL;
const DAMPER = 2 * 0.5 * Math.sqrt((SPRING * MASS) / 4);
const BUMP_STOP = { length: 0.08, spring: 150000 };
const ROLL_CENTRE = 0.25; // tyre side forces act this far above the contact

const WHEEL_INERTIA = 1.8;
const DRIVE_TORQUE = 900;
const DRIVE_POWER = 50000;
const BRAKE_TORQUE = 1500;
const HANDBRAKE_TORQUE = 2500;
const ENGINE_DRAG = 6;
const AIR_DRAG = 0.9;
const MAX_TYRE_STIFFNESS = 30000; // N per m/s of slip; keeps the tyre model stable at STEP
const SINK_DRAG = 0.5; // extra rolling resistance per metre sunk
const SINK_RATE = 4;

const MOUNT_HEIGHT = WHEEL_RADIUS + STATIC_LENGTH - MASS_CENTRE.y;
const MOUNTS = [
  { id: 'fl', at: new Vector3(0.695, MOUNT_HEIGHT, 1.125), front: true },
  { id: 'fr', at: new Vector3(-0.695, MOUNT_HEIGHT, 1.125), front: true },
  { id: 'rl', at: new Vector3(0.695, MOUNT_HEIGHT, -1.125), front: false },
  { id: 'rr', at: new Vector3(-0.695, MOUNT_HEIGHT, -1.125), front: false },
];
const HULL = [
  ...[-0.8, 0.8].flatMap((x) => [-1.8, 0, 1.9].map((z) => new Vector3(x, -0.2, z))),
  ...[-0.65, 0.65].flatMap((x) => [-1.5, 0.2].map((z) => new Vector3(x, 1.1, z))),
];

const up = new Vector3();
const down = new Vector3();
const origin = new Vector3();
const forward = new Vector3();
const side = new Vector3();
const push = new Vector3();
const arm = new Vector3();
const pointVelocity = new Vector3();
const force = new Vector3();
const torque = new Vector3();
const inverse = new Quaternion();
const turn = new Quaternion();

export function createVehicle(terrain) {
  const position = new Vector3();
  const quaternion = new Quaternion();
  const velocity = new Vector3();
  const spin = new Vector3();
  const wheels = MOUNTS.map((mount) => ({
    ...mount, ground: {}, normal: new Vector3(0, 1, 0), hit: new Vector3(),
    length: REST_LENGTH, omega: 0, angle: 0, sink: 0, load: 0, slip: 0, grip: 0, rolling: 0, contact: false,
  }));
  const vehicle = { position, quaternion, velocity, spin, wheels, wheelRadius: WHEEL_RADIUS, steer: 0, speed: 0, place, step };

  function place(x, z, heading = 0) {
    quaternion.setFromAxisAngle(up.set(0, 1, 0), heading);
    // Clear the highest ground under the wheels, not just under the middle.
    const ground = MOUNTS.map(({ at }) => {
      origin.copy(at).applyQuaternion(quaternion);
      return terrain.height(x + origin.x, z + origin.z);
    });
    position.set(x, Math.max(...ground) + MASS_CENTRE.y + 0.1, z);
    velocity.set(0, 0, 0);
    spin.set(0, 0, 0);
    vehicle.steer = 0;
    vehicle.speed = 0;
    wheels.forEach((wheel) => Object.assign(wheel, { length: REST_LENGTH, omega: 0, sink: 0, load: 0, slip: 0, contact: false }));
  }

  const velocityAt = (point) => pointVelocity.copy(spin).cross(arm.copy(point).sub(position)).add(velocity);

  function applyForce(vector, point) {
    force.add(vector);
    torque.add(arm.copy(point).sub(position).cross(vector));
  }

  /** Distance down the suspension ray to the ground, or null if it is out of reach. */
  function castRay(from, direction, reach) {
    const gap = (t) => from.y + direction.y * t - terrain.height(from.x + direction.x * t, from.z + direction.z * t);
    let near = 0;
    let nearGap = gap(0);
    if (nearGap <= 0) return 0;
    let far = reach;
    let farGap = gap(reach);
    if (farGap > 0) return null;
    for (let i = 0; i < 4; i++) {
      const t = near + ((far - near) * nearGap) / (nearGap - farGap);
      const here = gap(t);
      if (Math.abs(here) < 0.001) return t;
      if (here > 0) { near = t; nearGap = here; } else { far = t; farGap = here; }
    }
    return near + ((far - near) * nearGap) / (nearGap - farGap);
  }

  function stepWheel(wheel, drive, brake, dt) {
    origin.copy(wheel.at).applyQuaternion(quaternion).add(position);
    const distance = castRay(origin, down, REST_LENGTH + WHEEL_RADIUS);
    wheel.contact = distance !== null;
    if (!wheel.contact) {
      Object.assign(wheel, { length: Math.min(REST_LENGTH, wheel.length + 3 * dt), load: 0, slip: 0, sink: Math.max(0, wheel.sink - dt) });
      wheel.omega = brakeWheel(wheel.omega + (drive / WHEEL_INERTIA) * dt, brake, dt);
      return;
    }

    const { hit, ground, normal } = wheel;
    hit.copy(origin).addScaledVector(down, distance);
    terrain.sample(hit.x, hit.z, ground);
    const reach = 0.12;
    normal.set(
      terrain.height(hit.x - reach, hit.z) - terrain.height(hit.x + reach, hit.z),
      2 * reach,
      terrain.height(hit.x, hit.z - reach) - terrain.height(hit.x, hit.z + reach),
    ).normalize();

    // Suspension: soft ground lets the wheel drop below the surface the ray found.
    const length = MathUtils.clamp(distance - WHEEL_RADIUS + wheel.sink, 0, REST_LENGTH);
    const closing = MathUtils.clamp((wheel.length - length) / dt, -4, 4);
    wheel.length = length;
    const weight = SPRING * (REST_LENGTH - length);
    wheel.load = Math.max(0, weight + DAMPER * closing
      + BUMP_STOP.spring * Math.max(0, BUMP_STOP.length - length));
    applyForce(push.copy(normal).multiplyScalar(wheel.load), hit);

    // Tyre: one friction circle shared by driving, braking and cornering.
    const steer = wheel.front ? vehicle.steer : 0;
    forward.set(Math.sin(steer), 0, Math.cos(steer)).applyQuaternion(quaternion).projectOnPlane(normal).normalize();
    side.crossVectors(normal, forward);
    velocityAt(hit);
    const rollSpeed = pointVelocity.dot(forward);
    const sideSpeed = pointVelocity.dot(side);
    const slipSpeed = rollSpeed - wheel.omega * WHEEL_RADIUS;
    wheel.slip = Math.hypot(slipSpeed, sideSpeed);
    wheel.grip = blend(ground, 'grip');
    wheel.rolling = blend(ground, 'rolling') + SINK_DRAG * wheel.sink;

    const peakSlip = 0.08 + 0.08 * Math.abs(rollSpeed);
    const limit = wheel.grip * wheel.load;
    const stiffness = Math.min(MAX_TYRE_STIFFNESS, wheel.slip > 1e-4 ? (limit * Math.tanh(wheel.slip / peakSlip)) / wheel.slip : limit / peakSlip);
    // The wheel is far lighter than the car, so its speed is solved implicitly to stay stable.
    const rate = dt / WHEEL_INERTIA;
    const omega = (wheel.omega + rate * (drive + stiffness * WHEEL_RADIUS * rollSpeed)) / (1 + rate * stiffness * WHEEL_RADIUS ** 2);
    wheel.omega = brakeWheel(omega, brake, dt);

    const traction = MathUtils.clamp(-stiffness * (rollSpeed - wheel.omega * WHEEL_RADIUS), -limit, limit);
    const drag = wheel.rolling * wheel.load * Math.tanh(rollSpeed / 0.3);
    push.copy(forward).multiplyScalar(traction - drag).addScaledVector(side, -stiffness * sideSpeed);
    applyForce(push, origin.copy(hit).addScaledVector(up, ROLL_CENTRE));

    // Heavier loads and spinning wheels dig in; momentum carries the car over the top.
    // Uses the spring force only: the damper reacts to sinking, so including it makes the car shake.
    const target = (blend(ground, 'sink') * Math.min(1.5, weight / STATIC_LOAD) * (1 + 0.5 * Math.min(1, Math.abs(slipSpeed) / 5)))
      / (1 + Math.abs(rollSpeed) / 12);
    wheel.sink += (target - wheel.sink) * Math.min(1, SINK_RATE * dt);
  }

  function step({ throttle = 0, steer = 0, handbrake = false } = {}, dt = STEP) {
    up.set(0, 1, 0).applyQuaternion(quaternion);
    down.copy(up).negate();
    force.set(0, -MASS * GRAVITY, 0).addScaledVector(velocity, -AIR_DRAG * velocity.length());
    torque.set(0, 0, 0);

    vehicle.speed = velocity.dot(forward.set(0, 0, 1).applyQuaternion(quaternion));
    const steerLimit = 0.6 / (1 + Math.abs(vehicle.speed) / 14);
    vehicle.steer += (steer * steerLimit - vehicle.steer) * Math.min(1, 7 * dt);

    const braking = throttle * vehicle.speed < 0 && Math.abs(vehicle.speed) > 1;
    for (const wheel of wheels) {
      const power = Math.min(DRIVE_TORQUE, DRIVE_POWER / 4 / Math.max(1, Math.abs(wheel.omega)));
      const drive = (braking ? 0 : throttle * power * (throttle < 0 ? 0.6 : 1)) - ENGINE_DRAG * wheel.omega;
      const brake = (braking ? BRAKE_TORQUE : 0) + (handbrake && !wheel.front ? HANDBRAKE_TORQUE : 0);
      stepWheel(wheel, drive, brake, dt);
      wheel.angle = (wheel.angle + wheel.omega * dt) % (Math.PI * 2);
    }

    for (const corner of HULL) {
      origin.copy(corner).applyQuaternion(quaternion).add(position);
      const depth = terrain.height(origin.x, origin.z) - origin.y;
      if (depth <= 0) continue;
      velocityAt(origin);
      const support = Math.max(0, 60000 * depth - 4000 * pointVelocity.y);
      const scrape = Math.min(1500, (0.5 * support) / Math.max(0.1, Math.hypot(pointVelocity.x, pointVelocity.z)));
      applyForce(push.set(-scrape * pointVelocity.x, support, -scrape * pointVelocity.z), origin);
    }

    velocity.addScaledVector(force, dt / MASS);
    position.addScaledVector(velocity, dt);
    // shortcut: gyroscopic torque is ignored, add it if the car needs to tumble accurately in the air
    inverse.copy(quaternion).invert();
    spin.add(torque.applyQuaternion(inverse).divide(INERTIA).applyQuaternion(quaternion).multiplyScalar(dt));
    const rate = spin.length();
    if (rate > 1e-6) quaternion.premultiply(turn.setFromAxisAngle(arm.copy(spin).divideScalar(rate), rate * dt)).normalize();
  }

  return vehicle;
}

function brakeWheel(omega, brake, dt) {
  return Math.sign(omega) * Math.max(0, Math.abs(omega) - (brake / WHEEL_INERTIA) * dt);
}

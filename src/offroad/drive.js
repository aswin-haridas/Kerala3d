import { Vector3 } from 'three';
import { collide } from '../drive/car.js';
import { surfaceName } from './mountains.js';
import { createVehicle, MASS_CENTRE, STATIC_LENGTH, STEP } from './vehicle.js';

export const wheelCorner = (name = '') => /(?:^|_)wheel_(fl|fr|rl|rr)/.exec(name)?.[1];
const PARKED_SPEED = 0.6; // below this, with no pedal pressed, the car holds itself on a slope
const TIPPED = 0.4; // how upright the roof still points when the car counts as turned over

/** Lets the raycast vehicle stand in for the arcade car while it is in the mountains. */
export function createMountainDrive(terrain) {
  const vehicle = createVehicle(terrain);
  const nose = new Vector3();
  const side = new Vector3();
  const origin = new Vector3();
  const roof = new Vector3();
  const posed = new Set();
  let active = false;
  let owed = 0;

  function enter(car) {
    vehicle.place(car.x, car.z, car.heading);
    vehicle.velocity.set(car.vx, 0, car.vz);
    vehicle.wheels.forEach((wheel) => { wheel.omega = car.speed / vehicle.wheelRadius; });
    owed = 0;
    active = true;
  }

  function step(car, input, colliders, dt) {
    if (!active) enter(car);
    const speedBefore = car.speed;
    const throttle = car.engineOn ? input.throttle : 0;
    const parked = !throttle && Math.abs(vehicle.speed) < PARKED_SPEED;
    const controls = { ...input, throttle, handbrake: input.handbrake || parked };
    for (owed += dt; owed >= STEP; owed -= STEP) vehicle.step(controls);

    const { position, velocity, spin, quaternion } = vehicle;
    if (parked && vehicle.wheels.every(({ contact }) => contact)) velocity.set(0, velocity.y, 0); // locked tyres alone still creep
    nose.set(0, 0, 1).applyQuaternion(quaternion);
    side.set(1, 0, 0).applyQuaternion(quaternion);
    const heading = Math.atan2(nose.x, nose.z);
    Object.assign(car, { x: position.x, z: position.z, vx: velocity.x, vz: velocity.z, yawRate: spin.y, heading, impact: 0 });
    colliders.forEach((box) => collide(car, box));
    if (car.impact > 0) {
      position.x = car.x;
      position.z = car.z;
      velocity.x = car.vx;
      velocity.z = car.vz;
      spin.y = car.yawRate;
    }

    origin.copy(MASS_CENTRE).negate().applyQuaternion(quaternion).add(position);
    Object.assign(car, {
      speed: velocity.dot(nose),
      slip: velocity.dot(side),
      steer: vehicle.steer,
      braking: input.handbrake || input.throttle * vehicle.speed < 0,
      slope: Math.asin(Math.max(-1, Math.min(1, nose.y))),
      bank: 0,
      y: origin.y,
      ground: origin.y,
      surface: 0,
    });
    car.accel = dt > 0 ? (car.speed - speedBefore) / dt : 0;
  }

  /** Place the car's body, and each wheel that says which corner it belongs to. */
  function pose(body, wheels) {
    body.quaternion.copy(vehicle.quaternion);
    body.position.copy(origin);
    for (const pivot of wheels) {
      const wheel = wheelFor(pivot);
      if (!wheel) continue;
      pivot.userData.restY ??= pivot.position.y;
      posed.add(pivot);
      pivot.position.y = pivot.userData.restY + STATIC_LENGTH - wheel.length;
      pivot.rotation.set(wheel.angle, wheel.front ? vehicle.steer : 0, 0, 'YXZ');
    }
  }

  const wheelFor = (pivot) => {
    const corner = wheelCorner(pivot.children[0]?.name);
    return vehicle.wheels.find(({ id }) => id === corner);
  };

  function leave() {
    active = false;
    for (const pivot of posed) {
      pivot.position.y = pivot.userData.restY;
      pivot.rotation.y = 0;
    }
    posed.clear();
  }

  const surface = () => {
    const touching = vehicle.wheels.filter((wheel) => wheel.contact);
    if (!touching.length) return 'airborne';
    return touching.some(({ ground }) => ground.mud > 0.5) ? 'mud' : surfaceName(touching[0].ground);
  };

  /** Put a car that has turned over back on its wheels where it lies. */
  function flip(car) {
    if (active) vehicle.place(car.x, car.z, car.heading);
  }
  const tipped = () => active && roof.set(0, 1, 0).applyQuaternion(vehicle.quaternion).y < TIPPED;

  return { step, pose, leave, surface, flip, tipped, vehicle, isActive: () => active };
}

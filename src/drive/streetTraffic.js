import { createAvoidance, playerObstacle, stepAvoidance } from './avoidance.js';
import { follow } from '../world/roadPaths.js';
import { calmOf, followSpeed } from './trafficFlow.js';

const MOST = 14;
const REACH = 240;
const LEAVE = 300;
const UNSEEN = 600; // only vehicles at least this far from the player may be borrowed
const NARROWEST = 2.2; // half the width of a road two vehicles can pass on
const WIDE = 3; // half the width a bus or truck needs
const SPACING = 14;
const SIDE_ROOM = 0.3;
const PATIENCE = 6; // seconds a driver waits before turning round
const IN_SIGHT = 120;
const AXLES = [1.3, -1.3];
const TURNING = 5; // how quickly a vehicle swings onto the next stretch

const isLarge = ({ kind }) => kind === 'bus' || kind === 'truck';
const suitsNarrow = ({ half }) => half >= NARROWEST;
const suitsWide = ({ half }) => half >= WIDE;
const suitsOf = (v) => (isLarge(v) ? suitsWide : suitsNarrow);

/** Turns a vehicle's wheels by the distance it is about to be moved. */
export function rollWheels({ mesh, wheels }, x, z) {
  const metres = Math.hypot(x - mesh.position.x, z - mesh.position.z);
  for (let i = 0; i < wheels.length; i++) {
    const wheel = wheels[i];
    wheel.rotation.x += metres / (wheel.userData.r ?? wheel.position.y);
  }
}

/** Height and pitch that put a vehicle's front and rear axles, given as distances along its body, on the ground. */
export function standOn(groundAt, x, z, yaw, [front, rear] = AXLES) {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const [ahead, behind] = [front, rear].map((along) => groundAt(x + sin * along, z + cos * along));
  const grade = (ahead - behind) / (front - rear);
  return { y: behind - rear * grade, pitch: -Math.atan(grade) };
}

/** Lends the town and highway vehicles to whichever streets the player is on, far from their own routes. */
export function createStreetTraffic(vehicles, paths, groundAt, random = Math.random) {
  const driving = new Set();
  const order = [];

  function pose(v, { x, z, dx, dz }, share) {
    const { street, box } = v;
    const left = street.path.half / 2 + (v.avoid?.offset ?? 0);
    street.x += (x + dz * left - street.x) * share;
    street.z += (z - dx * left - street.z) * share;
    const turn = Math.atan2(dx, dz) - street.yaw;
    street.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * share;
    const sinYaw = Math.sin(street.yaw);
    const cosYaw = Math.cos(street.yaw);
    box.x = street.x;
    box.z = street.z;
    box.r = street.yaw;
    box.vx = sinYaw * street.speed;
    box.vz = cosYaw * street.speed;
    rollWheels(v, street.x, street.z);
    const { y, pitch } = standOn(groundAt, street.x, street.z, street.yaw, v.axles);
    v.mesh.position.set(street.x, y, street.z);
    v.mesh.rotation.set(pitch, street.yaw, 0, 'YXZ');
    v.mesh.visible = true;
  }

  function send(player, arriving) {
    const count = vehicles.length;
    if (!count) return;
    const from = Math.floor(random() * count);
    let v = null;
    for (let k = 0; k < count; k++) {
      const candidate = vehicles[(from + k) % count];
      if (!candidate.street && Math.hypot(candidate.mesh.position.x - player.x, candidate.mesh.position.z - player.z) > UNSEEN) {
        v = candidate;
        break;
      }
    }
    const suits = v ? suitsOf(v) : null;
    const found = v && paths.pick(player.x, player.z, REACH, suits);
    if (!found) return;
    const street = { ...found, dir: random() < 0.5 ? 1 : -1, x: 0, z: 0, yaw: 0, waited: 0, cruise: Math.min(v.speed, isLarge(v) ? 8 : 10) };
    street.speed = street.cruise;
    const at = follow(street, 0, paths, suits);
    if (!at) return;
    const distance = Math.hypot(at.x - player.x, at.z - player.z);
    if (distance > REACH || distance < (arriving ? SPACING * 2 : REACH * 0.6)) return; // nobody pops up close by
    for (const other of driving) {
      if (Math.hypot(other.box.x - at.x, other.box.z - at.z) < SPACING) return;
    }
    v.street = street;
    driving.add(v);
    pose(v, at, 1);
  }

  function turnBack(v) {
    const { street } = v;
    const a = street.path.points[street.i];
    const b = street.path.points[street.i + 1];
    street.along = Math.max(0, Math.hypot(b[0] - a[0], b[1] - a[1]) - street.along);
    street.dir = -street.dir;
    street.waited = 0;
    v.avoid = createAvoidance();
  }

  const obstacles = [];
  const bounds = { minOffset: 0, maxOffset: 0 };
  const ego = { x: 0, z: 0, hw: 0, hd: 0, speed: 0, cruise: 0 };
  const avoidOpts = { sideRoom: SIDE_ROOM };

  function update(player, isOpen, dt) {
    for (const v of driving) {
      const distance = Math.hypot(v.box.x - player.x, v.box.z - player.z);
      const givesUp = v.street.waited > PATIENCE;
      if (givesUp && distance < IN_SIGHT) turnBack(v);
      if (distance < (givesUp ? IN_SIGHT : LEAVE)) continue;
      driving.delete(v);
      v.street = null;
      v.avoid = null;
      v.placed = false;
    }
    order.length = 0;
    for (const v of driving) order.push(v);
    const playerObs = playerObstacle(player);
    for (let idx = 0; idx < order.length; idx++) {
      const v = order[idx];
      const { street } = v;
      if (!v.avoid) v.avoid = createAvoidance();
      const fwdX = Math.sin(v.box.r);
      const fwdZ = Math.cos(v.box.r);
      obstacles.length = 0;
      obstacles.push(playerObs);
      for (let i = 0; i < order.length; i++) {
        if (i === idx) continue;
        const other = order[i];
        if (Math.cos(other.box.r - v.box.r) < 0.7 && i > idx) continue; // at crossings the one sent out first goes first
        other.box.isStatic = false;
        obstacles.push(other.box);
      }
      const left = street.path.half / 2;
      bounds.minOffset = -street.path.half - left + v.box.hw + 0.2;
      bounds.maxOffset = street.path.half - left - v.box.hw - 0.2;
      const cruise = v.hornYield > 0 ? street.cruise * 0.35 : street.cruise;
      const avoidOff = v.avoid.offset;
      ego.x = v.box.x - fwdZ * avoidOff;
      ego.z = v.box.z + fwdX * avoidOff;
      ego.hw = v.box.hw;
      ego.hd = v.box.hd;
      ego.speed = street.speed;
      ego.cruise = cruise;
      const avoid = stepAvoidance(v.avoid, ego, obstacles, fwdX, fwdZ, bounds, dt, avoidOpts);
      let stepDist;
      if (avoid.reverseSpeed < 0) {
        street.speed = 0;
        stepDist = Math.max(-street.along, avoid.reverseSpeed * dt);
      } else {
        street.speed = followSpeed(street.speed, Math.min(cruise, avoid.maxSpeed), avoid.gap, avoid.leaderSpeed, dt, calmOf(v));
        stepDist = street.speed * dt;
      }
      v.blocked = street.speed < 0.5 && avoid.reverseSpeed === 0;
      street.waited = v.blocked ? street.waited + dt : 0;
      const at = follow(street, stepDist, paths, suitsOf(v));
      if (at) pose(v, at, Math.min(1, dt * TURNING * Math.min(1, 0.3 + street.speed)));
    }
    if (isOpen && driving.size < MOST) send(player, driving.size < MOST / 3);
  }

  return { driving, update };
}

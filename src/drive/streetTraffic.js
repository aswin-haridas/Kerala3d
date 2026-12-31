import { carReach } from './car.js';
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
const AXLE_REACH = 1.3;
const TURNING = 5; // how quickly a vehicle swings onto the next stretch

const isLarge = ({ kind }) => kind === 'bus' || kind === 'truck';
const suitsOf = (v) => ({ half }) => half >= (isLarge(v) ? WIDE : NARROWEST);

/** Turns a vehicle's wheels by the distance it is about to be moved. */
export function rollWheels({ mesh, wheels }, x, z) {
  const metres = Math.hypot(x - mesh.position.x, z - mesh.position.z);
  for (const wheel of wheels) wheel.rotation.x += metres / (wheel.userData.r ?? wheel.position.y);
}

/** Lends the town and highway vehicles to whichever streets the player is on, far from their own routes. */
export function createStreetTraffic(vehicles, paths, groundAt, random = Math.random) {
  const driving = new Set();

  function pose(v, { x, z, dx, dz }, share) {
    const { street, box } = v;
    const left = street.path.half / 2;
    street.x += (x + dz * left - street.x) * share;
    street.z += (z - dx * left - street.z) * share;
    const turn = Math.atan2(dx, dz) - street.yaw;
    street.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * share;
    Object.assign(box, { x: street.x, z: street.z, r: street.yaw, vx: Math.sin(street.yaw) * street.speed, vz: Math.cos(street.yaw) * street.speed });
    rollWheels(v, street.x, street.z);
    v.mesh.position.set(street.x, groundAt(street.x, street.z), street.z);
    const [reachX, reachZ] = [Math.sin(street.yaw) * AXLE_REACH, Math.cos(street.yaw) * AXLE_REACH];
    const rise = groundAt(street.x + reachX, street.z + reachZ) - groundAt(street.x - reachX, street.z - reachZ);
    v.mesh.rotation.set(-Math.atan2(rise, AXLE_REACH * 2), street.yaw, 0, 'YXZ');
    v.mesh.visible = true;
  }

  function send(player, arriving) {
    const from = Math.floor(random() * vehicles.length);
    const v = [...vehicles.slice(from), ...vehicles.slice(0, from)].find(({ street, mesh }) => (
      !street && Math.hypot(mesh.position.x - player.x, mesh.position.z - player.z) > UNSEEN
    ));
    const found = v && paths.pick(player.x, player.z, REACH, suitsOf(v));
    if (!found) return;
    const street = { ...found, dir: random() < 0.5 ? 1 : -1, x: 0, z: 0, yaw: 0, waited: 0, cruise: Math.min(v.speed, isLarge(v) ? 8 : 10) };
    street.speed = street.cruise;
    const at = follow(street, 0, paths, suitsOf(v));
    if (!at) return;
    const distance = Math.hypot(at.x - player.x, at.z - player.z);
    if (distance > REACH || distance < (arriving ? SPACING * 2 : REACH * 0.6)) return; // nobody pops up close by
    if ([...driving].some((other) => Math.hypot(other.box.x - at.x, other.box.z - at.z) < SPACING)) return;
    v.street = street;
    driving.add(v);
    pose(v, at, 1);
  }

  /** The gap to whatever is in front, and how fast it is moving away. */
  function lookOut(v, order, player) {
    const [sin, cos] = [Math.sin(v.box.r), Math.cos(v.box.r)];
    let [gap, leaderSpeed] = [Infinity, 0];
    const consider = (x, z, across, along, speed) => {
      const [dx, dz] = [x - v.box.x, z - v.box.z];
      const ahead = dx * sin + dz * cos;
      if (ahead <= 0 || Math.abs(dx * cos - dz * sin) > v.box.hw + across + SIDE_ROOM) return;
      const room = ahead - v.box.hd - along;
      if (room < gap) [gap, leaderSpeed] = [room, speed];
    };
    const { across, along } = carReach(player, v.box.r);
    consider(player.x, player.z, across, along, player.vx * sin + player.vz * cos);
    order.forEach((other, i) => {
      if (other === v) return;
      const [turnSin, turnCos] = [Math.sin(other.box.r - v.box.r), Math.cos(other.box.r - v.box.r)];
      if (turnCos < 0.7 && i > order.indexOf(v)) return; // at crossings the one sent out first goes first
      const { hw, hd, vx, vz } = other.box;
      consider(other.box.x, other.box.z, Math.abs(turnCos) * hw + Math.abs(turnSin) * hd, Math.abs(turnSin) * hw + Math.abs(turnCos) * hd, vx * sin + vz * cos);
    });
    return [gap, leaderSpeed];
  }

  function turnBack({ street }) {
    const [a, b] = [street.path.points[street.i], street.path.points[street.i + 1]];
    street.along = Math.max(0, Math.hypot(b[0] - a[0], b[1] - a[1]) - street.along);
    street.dir = -street.dir;
    street.waited = 0;
  }

  function update(player, isOpen, dt) {
    for (const v of driving) {
      const distance = Math.hypot(v.box.x - player.x, v.box.z - player.z);
      const givesUp = v.street.waited > PATIENCE;
      if (givesUp && distance < IN_SIGHT) turnBack(v);
      if (distance < (givesUp ? IN_SIGHT : LEAVE)) continue;
      driving.delete(v);
      v.street = null;
      v.placed = false;
    }
    const order = [...driving];
    for (const v of order) {
      const { street } = v;
      const [gap, leaderSpeed] = lookOut(v, order, player);
      street.speed = followSpeed(street.speed, v.hornYield > 0 ? street.cruise * 0.35 : street.cruise, gap, leaderSpeed, dt, calmOf(v));
      v.blocked = street.speed < 0.5;
      street.waited = v.blocked ? street.waited + dt : 0;
      const at = follow(street, street.speed * dt, paths, suitsOf(v));
      if (at) pose(v, at, Math.min(1, dt * TURNING * Math.min(1, 0.3 + street.speed)));
    }
    if (isOpen && driving.size < MOST) send(player, driving.size < MOST / 3);
  }

  return { driving, update };
}

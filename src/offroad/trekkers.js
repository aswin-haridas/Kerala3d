import * as THREE from 'three';
import { createAvoidance, playerObstacle, stepAvoidance } from '../drive/avoidance.js';
import { followSpeed } from '../drive/trafficFlow.js';
import { follow } from '../world/roadPaths.js';
import { vehicleCopy } from '../zones/trafficModels.js';
import { height, heightsReady } from './mountains.js';
import { inCamp, onTracks } from './region.js';

const COLOURS = [0x7d1416, 0x23577a, 0x33373b];
const NEAREST = 70;
const REACH = 260;
const LEAVE = 380;
const AXLE = 1.15;
const TRACK = 0.78;
const AWAY = 1e7;
const PACE = 5;
const SIDE_ROOM = 0.3;
const isTrack = ({ half }) => half < 2.5;

/** Jeeps out driving the jeep tracks around the player. */
export function createTrekkers(scene, paths) {
  const jeeps = COLOURS.map((color) => {
    const mesh = new THREE.Group();
    mesh.visible = false;
    scene.add(mesh);
    return { color, mesh, wheels: [], route: null, speed: 0, aside: 0, yaw: 0, avoid: createAvoidance(), box: { x: AWAY, z: AWAY, hw: 0.95, hd: 1.95, r: 0, vx: 0, vz: 0 } };
  });
  let asked = false;

  function loadJeeps() {
    asked = true;
    jeeps.forEach((jeep) => vehicleCopy('thar', jeep.color).then((copy) => {
      jeep.mesh.add(copy);
      jeep.wheels = copy.children.filter(({ name }) => name.startsWith('wheel_'));
    }).catch(console.error));
  }

  function park(jeep) {
    jeep.route = null;
    jeep.avoid = createAvoidance();
    jeep.mesh.visible = false;
    Object.assign(jeep.box, { x: AWAY, z: AWAY, vx: 0, vz: 0 });
  }

  function drive(jeep, car, dt) {
    const obstacles = [playerObstacle(car)];
    for (const other of jeeps) {
      if (other !== jeep && other.route) obstacles.push({ ...other.box, isStatic: false });
    }
    const [fwdX, fwdZ] = [Math.sin(jeep.yaw), Math.cos(jeep.yaw)];
    const trackHalf = 2.6;
    const bounds = { minOffset: -trackHalf + jeep.box.hw + 0.1, maxOffset: trackHalf - jeep.box.hw - 0.1 };
    const avoidOff = jeep.avoid.offset;
    const ego = { x: jeep.box.x - fwdZ * avoidOff, z: jeep.box.z + fwdX * avoidOff, hw: jeep.box.hw, hd: jeep.box.hd, speed: jeep.speed, cruise: PACE };
    const avoid = stepAvoidance(jeep.avoid, ego, obstacles, fwdX, fwdZ, bounds, dt, { sight: 28, passSpeed: 4, sideRoom: SIDE_ROOM });
    const stepDist = avoid.reverseSpeed < 0
      ? Math.max(-jeep.route.along, avoid.reverseSpeed * dt)
      : (jeep.speed = followSpeed(jeep.speed, Math.min(PACE, avoid.maxSpeed), avoid.gap, avoid.leaderSpeed, dt)) * dt;
    if (avoid.reverseSpeed < 0) jeep.speed = 0;
    jeep.aside = avoid.offset;
    const at = follow(jeep.route, stepDist, paths, isTrack);
    if (!at) return park(jeep);
    const heading = Math.atan2(at.dx, at.dz);
    const turn = Math.atan2(Math.sin(heading - jeep.yaw), Math.cos(heading - jeep.yaw));
    jeep.yaw += jeep.placed ? turn * Math.min(1, dt * 2.5) : turn;
    const [x, z] = [at.x + at.dz * jeep.aside, at.z - at.dx * jeep.aside];
    const share = jeep.placed ? Math.min(1, dt * 4) : 1;
    const { box, mesh } = jeep;
    box.x = jeep.placed ? box.x + (x - box.x) * share : x;
    box.z = jeep.placed ? box.z + (z - box.z) * share : z;
    jeep.placed = true;
    const [sin, cos] = [Math.sin(jeep.yaw), Math.cos(jeep.yaw)];
    const at4 = (along, across) => height(box.x + sin * along + cos * across, box.z + cos * along - sin * across);
    const [front, back] = [(at4(AXLE, TRACK) + at4(AXLE, -TRACK)) / 2, (at4(-AXLE, TRACK) + at4(-AXLE, -TRACK)) / 2];
    const [left, right] = [(at4(AXLE, TRACK) + at4(-AXLE, TRACK)) / 2, (at4(AXLE, -TRACK) + at4(-AXLE, -TRACK)) / 2];
    mesh.position.set(box.x, (front + back) / 2, box.z);
    mesh.rotation.set(-Math.atan2(front - back, AXLE * 2), jeep.yaw, Math.atan2(left - right, TRACK * 2), 'YXZ');
    mesh.visible = true;
    for (const wheel of jeep.wheels) wheel.rotation.x += (jeep.speed * dt) / wheel.position.y;
    box.r = jeep.yaw;
    box.vx = sin * jeep.speed;
    box.vz = cos * jeep.speed;
  }

  return {
    boxes: jeeps.map(({ box }) => box),
    update(car, dt) {
      const here = onTracks(car.x, car.z) && heightsReady(car.x, car.z, LEAVE);
      if (here && !asked) loadJeeps();
      for (const jeep of jeeps) {
        if (jeep.route && (!here || Math.hypot(jeep.box.x - car.x, jeep.box.z - car.z) > LEAVE)) park(jeep);
        if (!here) continue;
        if (!jeep.route) {
          const found = paths.pick(car.x, car.z, REACH, isTrack);
          if (!found) continue;
          const [x, z] = found.path.points[found.i];
          if (Math.hypot(x - car.x, z - car.z) < NEAREST || inCamp(x, z)) continue;
          Object.assign(jeep, { route: { ...found, dir: Math.random() < 0.5 ? 1 : -1 }, placed: false, speed: PACE, aside: 0, avoid: createAvoidance() });
        }
        drive(jeep, car, dt);
      }
    },
  };
}

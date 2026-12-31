import { follow } from './roadPaths.js';

const TOWN = { most: 44, reach: 110, looks: ['man-shirt', 'woman-shawl', 'man-denim', 'woman-purple', 'man-shirt', 'woman-shawl'] };
const HILLS = { most: 10, reach: 160, looks: ['trekker', 'man-denim', 'trekker', 'woman-purple', 'man-shirt'] };
const LEAVE = 1.25; // gone once this much further than `reach`
const TRIES = 6; // new places looked at each frame
const HOUSE = 2.2; // half a wall length that makes a place built up
const YARD = 11; // how far back from the road a house may stand
const DODGE = 6;
const ELBOW_ROOM = 5; // metres kept clear around a newcomer, or short lanes fill up with crowds

const ease = (value, target, share) => value + (target - value) * share;
const turnTowards = (yaw, target, share) => yaw + Math.atan2(Math.sin(target - yaw), Math.cos(target - yaw)) * share;

/** People on the roadsides near the player: townsfolk among houses, trekkers on the mountain tracks. */
export function createWalkers(paths, { colliders, groundAt, isTrekking, random = Math.random }) {
  const people = [];
  let made = 0;

  const houseAt = (x, z) => colliders.near(x, z).some(({ hw, hd }) => Math.max(hw, hd) > HOUSE);
  const builtUp = ({ x, z, side }, { dx, dz }) => houseAt(x, z) || houseAt(x - dz * side * YARD, z + dx * side * YARD);

  function invite(x, z, crowd, trekking, arriving) {
    const found = paths.pick(x, z, crowd.reach, trekking ? ({ half }) => half < 2.5 : undefined);
    if (!found) return;
    const walker = {
      ...found,
      dir: random() < 0.5 ? 1 : -1,
      side: random() < 0.5 ? 1 : -1,
      gap: trekking ? 0.2 : 0.6 + random() * 0.7,
      speed: 1.1 + random() * 0.4,
      look: crowd.looks[made % crowd.looks.length],
      size: 0.94 + random() * 0.1,
      walked: random() * 10,
      moving: true,
      swerve: 0,
      check: 0,
      yaw: 0,
      trekking,
    };
    if (trekking) walker.pack = made;
    const at = follow(walker, 0, paths);
    if (!at) return;
    placeAt(walker, at, 1);
    const distance = Math.hypot(walker.x - x, walker.z - z);
    if (distance > crowd.reach || (!arriving && distance < crowd.reach * 0.6)) return; // nobody pops up close by
    if (people.some((other) => Math.hypot(other.x - walker.x, other.z - walker.z) < ELBOW_ROOM)) return;
    if (colliders.blocks(walker.x, walker.z, 0.3) || (!trekking && !builtUp(walker, at))) return;
    made++;
    people.push(walker);
  }

  function placeAt(walker, { x, z, dx, dz }, share) {
    const out = walker.side * (walker.path.half + walker.gap + walker.swerve);
    walker.x = share === 1 ? x - dz * out : ease(walker.x, x - dz * out, share);
    walker.z = share === 1 ? z + dx * out : ease(walker.z, z + dx * out, share);
    walker.yaw = turnTowards(walker.yaw, Math.atan2(dx, dz), share);
    walker.y = groundAt(walker.x, walker.z);
  }

  function turnBack(walker) {
    const { points } = walker.path;
    const [a, b] = [points[walker.i], points[walker.i + 1]];
    walker.along = Math.max(0, Math.hypot(b[0] - a[0], b[1] - a[1]) - walker.along);
    walker.dir = -walker.dir;
    walker.side = -walker.side; // same side of the road, other way
  }

  function update(car, dt) {
    const trekking = isTrekking(car.x, car.z);
    const crowd = trekking ? HILLS : TOWN;
    for (let i = people.length - 1; i >= 0; i--) {
      const walker = people[i];
      const [dx, dz] = [car.x - walker.x, car.z - walker.z];
      if (walker.trekking !== trekking || Math.hypot(dx, dz) > crowd.reach * LEAVE) {
        people.splice(i, 1);
        continue;
      }
      const inTheWay = Math.hypot(dx, dz) < DODGE && Math.hypot(car.vx, car.vz) > 1.5;
      walker.swerve = ease(walker.swerve, inTheWay ? 1.6 : 0, Math.min(1, dt * 5));
      const metres = walker.speed * dt;
      const at = follow(walker, metres, paths, walker.trekking ? ({ half }) => half < 2.5 : undefined);
      if (!at) continue;
      placeAt(walker, at, Math.min(1, dt * 5));
      walker.walked += metres;
      walker.check -= dt;
      if (walker.check < 0) {
        walker.check = 0.5;
        if (colliders.blocks(walker.x + at.dx * 0.8, walker.z + at.dz * 0.8, 0.25)) {
          if (walker.blocked) people.splice(i, 1);
          else turnBack(walker);
          walker.blocked = true;
        } else walker.blocked = false;
      }
    }
    const arriving = people.length < crowd.most / 3;
    for (let n = 0; n < TRIES && people.length < crowd.most; n++) invite(car.x, car.z, crowd, trekking, arriving);
  }

  return { people, update };
}

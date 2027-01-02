import { ACCELERATION, HARDEST_BRAKING, chooseAcceleration } from './driverModel.js';
import trained from './driverWeights.js';

const SURE_BRAKING = 6;
const STANDING_GAP = 2.5;
const TOUCHING = 0.2;
const CALM = { bike: 0, auto: 0.25, car: 0.5, truck: 0.9, bus: 1 };

export const calmOf = ({ kind }) => CALM[kind] ?? 0.5;

/** The fastest anyone may go and still stop behind the leader, whatever the model says. */
export function safeSpeed(gap, leaderSpeed) {
  const leader = Math.max(0, leaderSpeed);
  if (gap < TOUCHING) return 0;
  return gap < STANDING_GAP
    ? leader * (gap / STANDING_GAP)
    : Math.sqrt(leader * leader + 2 * SURE_BRAKING * (gap - STANDING_GAP));
}

/** The speed after `dt` for a driver who sees `gap` metres to something moving at `leaderSpeed`. */
export function followSpeed(speed, cruise, gap, leaderSpeed, dt, calm = 0.5, weights = trained) {
  if (gap < TOUCHING) return 0;
  return applyAcceleration(speed, cruise, gap, leaderSpeed, dt, chooseAcceleration(weights, speed, cruise, gap, Math.max(0, leaderSpeed), calm));
}

export function applyAcceleration(speed, cruise, gap, leaderSpeed, dt, acceleration) {
  if (gap < TOUCHING) return 0;
  const wanted = speed + acceleration * dt;
  const target = Math.min(wanted, Math.max(speed, cruise), safeSpeed(gap, leaderSpeed));
  return Math.max(0, target, speed - HARDEST_BRAKING * dt);
}

const wrap = (value, period) => ((value % period) + period) % period;

/** Sorts vehicles into lanes. Everyone in a lane shares a cruising speed, so nobody piles up behind the slowest. */
export function createLanes(vehicles) {
  const lanes = new Map();
  for (const v of vehicles) {
    if (!v.curve) continue;
    const key = `${v.curve.uuid} ${v.dir} ${v.laneOffset}`;
    if (!lanes.has(key)) lanes.set(key, []);
    lanes.get(key).push(v);
  }
  for (const lane of lanes.values()) {
    const cruise = lane.reduce((sum, v) => sum + v.speed, 0) / lane.length;
    lane.forEach((v) => Object.assign(v, { speed: cruise, rolling: v.rolling ?? cruise, gap: Infinity, leaderSpeed: 0 }));
  }
  return [...lanes.values()];
}

/** Sends a vehicle that ran off the end of its road back along the other side. Returns whether it turned. */
export function turnAtEnd(v) {
  if (v.t >= 0 && v.t <= 1) return false;
  v.t = Math.min(1, Math.max(0, v.t));
  v.dir = -v.dir;
  v.laneOffset = -v.laneOffset;
  return true;
}

/** Notes how far ahead the next vehicle in the lane is. `periodOf` is the share of the curve after which the lane repeats. */
export function lookAhead(lanes, periodOf) {
  for (let l = 0; l < lanes.length; l++) {
    const lane = lanes[l];
    const len = lane.length;
    for (let i = 1; i < len; i++) {
      const cur = lane[i];
      const key = cur.t * cur.dir;
      let j = i - 1;
      while (j >= 0 && lane[j].t * lane[j].dir > key) {
        lane[j + 1] = lane[j];
        j--;
      }
      lane[j + 1] = cur;
    }
    for (let i = 0; i < len; i++) {
      const v = lane[i];
      const leader = lane[(i + 1) % len];
      v.gap = leader === v ? Infinity : wrap((leader.t - v.t) * v.dir, periodOf(v)) * v.curveLen - v.box.hd - leader.box.hd;
      v.leaderSpeed = leader.rolling;
    }
  }
}

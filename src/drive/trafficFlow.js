const ACCELERATION = 2.2;
const COMFORTABLE_BRAKING = 3;
const HARDEST_BRAKING = 8;
const STANDING_GAP = 2.5;
const TOUCHING = 0.2;

/** The speed after `dt` for a driver who sees `gap` metres to something moving at `leaderSpeed`. */
export function followSpeed(speed, cruise, gap, leaderSpeed, dt) {
  const leader = Math.max(0, leaderSpeed);
  if (gap < TOUCHING) return 0;
  const safe = gap < STANDING_GAP
    ? leader * (gap / STANDING_GAP)
    : Math.sqrt(leader * leader + 2 * COMFORTABLE_BRAKING * (gap - STANDING_GAP));
  const target = Math.min(cruise, safe);
  return target > speed ? Math.min(target, speed + ACCELERATION * dt) : Math.max(target, speed - HARDEST_BRAKING * dt);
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
  Object.assign(v, { t: Math.min(1, Math.max(0, v.t)), dir: -v.dir, laneOffset: -v.laneOffset });
  return true;
}

/** Notes how far ahead the next vehicle in the lane is. `periodOf` is the share of the curve after which the lane repeats. */
export function lookAhead(lanes, periodOf) {
  for (const lane of lanes) {
    lane.sort((a, b) => (a.t - b.t) * a.dir);
    for (let i = 0; i < lane.length; i++) {
      const v = lane[i];
      const leader = lane[(i + 1) % lane.length];
      v.gap = leader === v ? Infinity : wrap((leader.t - v.t) * v.dir, periodOf(v)) * v.curveLen - v.box.hd - leader.box.hd;
      v.leaderSpeed = leader.rolling;
    }
  }
}

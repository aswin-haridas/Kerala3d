const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const DEFAULT_CAR_HANDLING = { halfWidth: 0.84, halfLength: 2.17 };

/** Initial per-vehicle avoidance state. */
export function createAvoidance() {
  return {
    offset: 0,
    target: 0,
    active: false,
    holdTimer: 0,
    blockerX: 0,
    blockerZ: 0,
    phase: 'cruise',
    signal: 0,
    honk: false,
    stuckTimer: 0,
    reverseTimer: 0,
  };
}

/** Converts the player car into an obstacle box for avoidance checks. */
export function playerObstacle(car) {
  const handling = car.handling ?? DEFAULT_CAR_HANDLING;
  return {
    x: car.x,
    z: car.z,
    hw: handling.halfWidth,
    hd: handling.halfLength,
    r: car.heading ?? 0,
    vx: car.vx ?? 0,
    vz: car.vz ?? 0,
    isStatic: false,
  };
}

/**
 * Projects an obstacle into ego's road-aligned frame.
 * Forward: (fwdX, fwdZ). Left-positive lateral: (fwdZ, -fwdX).
 */
export function projectObstacle(ego, obs, fwdX, fwdZ) {
  const dx = obs.x - ego.x;
  const dz = obs.z - ego.z;
  const ahead = dx * fwdX + dz * fwdZ;
  const aside = dx * fwdZ - dz * fwdX;
  const yaw = Math.atan2(fwdX, fwdZ);
  const delta = (obs.r ?? 0) - yaw;
  const c = Math.abs(Math.cos(delta));
  const s = Math.abs(Math.sin(delta));
  const across = c * obs.hw + s * obs.hd;
  const along = s * obs.hw + c * obs.hd;
  const vAhead = (obs.vx ?? 0) * fwdX + (obs.vz ?? 0) * fwdZ;
  const gap = ahead - ego.hd - along;
  return { obs, ahead, aside, along, across, vAhead, gap };
}

/** Finds the nearest static, stopped, or slow same-direction obstacle overlapping ego's home lane. */
export function findBlocker(ego, obstacles, fwdX, fwdZ, opts = {}) {
  const sight = opts.sight ?? 40;
  const sideRoom = opts.sideRoom ?? 0.4;
  const slowRatio = opts.slowRatio ?? 0.75;
  const slowLimit = Math.max(2, ego.cruise * slowRatio);
  let best = null;

  for (const obs of obstacles) {
    const p = projectObstacle(ego, obs, fwdX, fwdZ);
    if (p.ahead + p.along <= -ego.hd || p.gap < -2 || p.gap >= sight) continue;
    if (Math.abs(p.aside) > ego.hw + p.across + sideRoom) continue;
    const isBlocking = Boolean(obs.isStatic) || (p.vAhead >= -0.5 && p.vAhead < slowLimit);
    if (!isBlocking) continue;
    if (!best || p.gap < best.gap) best = p;
  }

  return best;
}

/** Generates valid lateral bypass offsets within bounds, preferring the previous side. */
export function candidateOffsets(blocker, ego, bounds, opts = {}) {
  const margin = opts.margin ?? 0.5;
  const extraShift = opts.extraShift ?? 0.8;
  const preferSign = opts.preferSign ?? 0;
  const baseLeft = blocker.aside + blocker.across + ego.hw + margin;
  const baseRight = blocker.aside - blocker.across - ego.hw - margin;
  const raw = [baseLeft, baseRight, baseLeft + extraShift, baseRight - extraShift];
  const valid = [];

  for (const off of raw) {
    if (off < bounds.minOffset - 1e-6 || off > bounds.maxOffset + 1e-6) continue;
    const clamped = clamp(off, bounds.minOffset, bounds.maxOffset);
    if (!valid.some((v) => Math.abs(v - clamped) < 0.05)) valid.push(clamped);
  }

  valid.sort((a, b) => {
    if (preferSign !== 0) {
      const aPref = Math.sign(a) === Math.sign(preferSign) ? 0 : 1;
      const bPref = Math.sign(b) === Math.sign(preferSign) ? 0 : 1;
      if (aPref !== bPref) return aPref - bPref;
    }
    const diff = Math.abs(a) - Math.abs(b);
    if (Math.abs(diff) > 1e-6) return diff;
    return a - b; // tie-break toward negative (right / passing side in LHD)
  });

  return valid;
}

/** Checks whether driving along `offset` up to `passEnd` is clear of obstacles and oncoming traffic. */
export function isPathClear(ego, offset, passEnd, obstacles, fwdX, fwdZ, opts = {}) {
  const sideRoom = opts.sideRoom ?? 0.4;
  const oncomingMargin = opts.oncomingMargin ?? 0.6;
  const passSpeed = opts.passSpeed ?? 6.5;
  const timeBuffer = opts.timeBuffer ?? 1.0;

  for (const obs of obstacles) {
    const p = projectObstacle(ego, obs, fwdX, fwdZ);
    if (p.ahead + p.along < -ego.hd) continue;
    if (p.vAhead >= -0.5) {
      if (Math.abs(p.aside - offset) < ego.hw + p.across + sideRoom && p.gap < passEnd) return false;
    } else {
      const tPass = (passEnd + ego.hd) / Math.max(3, Math.min(passSpeed, ego.cruise)) + timeBuffer;
      if (Math.abs(p.aside - offset) < ego.hw + p.across + oncomingMargin) {
        const minFront = p.ahead + p.vAhead * tPass - p.along;
        const maxBack = p.ahead + p.along;
        if (maxBack >= -ego.hd && minFront <= passEnd) return false;
      }
    }
  }

  return true;
}

/** Returns true iff the rear corridor behind ego at `offset` is clear for `distance` metres. */
export function isRearClear(ego, offset, distance, obstacles, fwdX, fwdZ, opts = {}) {
  const sideRoom = opts.sideRoom ?? 0.4;
  for (const obs of obstacles) {
    const p = projectObstacle(ego, obs, fwdX, fwdZ);
    if (Math.abs(p.aside - offset) >= ego.hw + p.across + sideRoom) continue;
    if (p.ahead + p.along >= -ego.hd - distance && p.ahead - p.along <= -ego.hd) return false;
  }
  return true;
}

function corridorAhead(ego, offset, obstacles, fwdX, fwdZ, sideRoom) {
  let gap = Infinity;
  let leaderSpeed = 0;
  for (const obs of obstacles) {
    const p = projectObstacle(ego, obs, fwdX, fwdZ);
    if (p.ahead + p.along <= -ego.hd || p.gap < -2) continue;
    if (Math.abs(p.aside - offset) > ego.hw + p.across + sideRoom) continue;
    if (p.gap < gap) {
      gap = p.gap;
      leaderSpeed = p.vAhead;
    }
  }
  return { gap, leaderSpeed };
}

/**
 * Steps intelligent obstacle avoidance / overtaking / oncoming yield / reverse recovery.
 * `ego.{x,z}` must be the home-lane centreline position (without `state.offset` applied).
 * Returns { offset, target, bypassing, yielding, gap, leaderSpeed, maxSpeed, phase, signal, honk, reverseSpeed }.
 */
export function stepAvoidance(state, ego, obstacles, fwdX, fwdZ, bounds, dt, opts = {}) {
  const sight = opts.sight ?? 40;
  const sideRoom = opts.sideRoom ?? 0.4;
  const holdTime = opts.holdTime ?? 1.2;
  const passBuffer = opts.passBuffer ?? ego.hd * 2 + 2;
  const passSpeed = opts.passSpeed ?? 7;
  const stuckThreshold = opts.stuckThreshold ?? 2.5;
  const reverseGap = opts.reverseGap ?? 1.8;
  const reverseDuration = opts.reverseDuration ?? 1.2;

  state.holdTimer = Math.max(0, state.holdTimer - dt);
  const blocker = findBlocker(ego, obstacles, fwdX, fwdZ, { sight, sideRoom, slowRatio: opts.slowRatio });

  // Active reverse recovery
  if (state.reverseTimer > 0) {
    state.reverseTimer = Math.max(0, state.reverseTimer - dt);
    if (!isRearClear(ego, state.offset, 1.0, obstacles, fwdX, fwdZ, { sideRoom })) {
      state.reverseTimer = 0;
      state.stuckTimer = 0;
    } else {
      state.phase = 'reverse';
      state.honk = false;
      if (state.reverseTimer === 0) state.stuckTimer = 0;
      return {
        offset: state.offset,
        target: state.target,
        bypassing: false,
        yielding: true,
        gap: 0,
        leaderSpeed: 0,
        maxSpeed: 0,
        phase: 'reverse',
        signal: state.signal,
        honk: false,
        reverseSpeed: -1.8,
      };
    }
  }

  // Update stuck timer
  if (ego.speed < 0.3 && blocker && blocker.gap < 6) {
    state.stuckTimer += dt;
  } else if (!blocker || ego.speed > 0.8) {
    state.stuckTimer = 0;
  }

  const isBypassBlocker = blocker && (blocker.obs.isStatic || blocker.vAhead < Math.max(2, ego.cruise * 0.45));
  const isOvertakeCandidate = blocker && !isBypassBlocker && ego.cruise - blocker.vAhead >= 1.5;

  let yielding = false;
  let phase = 'cruise';
  let maxSpeed = ego.cruise;
  let reverseSpeed = 0;

  if (blocker && (isBypassBlocker || isOvertakeCandidate)) {
    state.blockerX = blocker.obs.x;
    state.blockerZ = blocker.obs.z;
    const relSpeed = Math.max(1.5, Math.min(passSpeed, ego.cruise) - Math.max(0, blocker.vAhead));
    const tClear = Math.max(0, (blocker.gap + ego.hd * 2 + blocker.along * 2) / relSpeed);
    const closingExtra = isOvertakeCandidate ? Math.max(0, blocker.vAhead) * tClear : 0;
    const passEnd = Math.min(sight + 15, blocker.ahead + blocker.along + closingExtra + passBuffer);
    const maneuverPhase = isOvertakeCandidate ? 'overtake' : 'bypass';

    const clearsBlocker = (off, room) => Math.abs(blocker.aside - off) >= ego.hw + blocker.across + room;
    const keepCurrent =
      Math.abs(state.target) > 0.25 &&
      state.target >= bounds.minOffset - 1e-6 &&
      state.target <= bounds.maxOffset + 1e-6 &&
      clearsBlocker(state.target, sideRoom) &&
      isPathClear(ego, state.target, passEnd, obstacles, fwdX, fwdZ, { sideRoom, passSpeed });

    if (keepCurrent) {
      state.active = true;
      phase = maneuverPhase;
    } else if (state.holdTimer <= 0) {
      const tryPick = (margin, room) => {
        const candidates = candidateOffsets(blocker, ego, bounds, {
          margin,
          preferSign: Math.sign(state.target),
        });
        return candidates.find((off) =>
          clearsBlocker(off, room) &&
          isPathClear(ego, off, passEnd, obstacles, fwdX, fwdZ, { sideRoom: room, passSpeed })
        );
      };

      let chosen = tryPick(0.5, sideRoom);
      if (chosen == null && state.stuckTimer > stuckThreshold) {
        chosen = tryPick(0.25, 0.2);
      }

      if (chosen != null) {
        state.target = chosen;
        state.active = true;
        state.holdTimer = holdTime;
        phase = maneuverPhase;
      } else if (blocker.ahead - blocker.along > -ego.hd) {
        // No clear corridor yet and not alongside the blocker: yield cleanly
        yielding = true;
        phase = 'yield';
        state.target = 0;
        if (
          state.stuckTimer > stuckThreshold &&
          blocker.gap < reverseGap &&
          isRearClear(ego, state.offset, 3.0, obstacles, fwdX, fwdZ, { sideRoom })
        ) {
          state.reverseTimer = reverseDuration;
          state.phase = 'reverse';
          state.honk = false;
          return {
            offset: state.offset,
            target: state.target,
            bypassing: false,
            yielding: true,
            gap: 0,
            leaderSpeed: 0,
            maxSpeed: 0,
            phase: 'reverse',
            signal: state.signal,
            honk: false,
            reverseSpeed: -1.8,
          };
        }
      } else {
        phase = maneuverPhase;
      }
    } else if (state.active && Math.abs(state.target) > 0.25) {
      phase = maneuverPhase;
    } else {
      yielding = true;
      phase = 'yield';
    }
  } else {
    state.target = 0;
    if (Math.abs(state.offset) < 0.05) {
      state.offset = 0;
      state.active = false;
    }
    phase = state.active ? 'bypass' : 'cruise';
  }

  // Defensive oncoming yield (narrow-road courtesy)
  for (const obs of obstacles) {
    const p = projectObstacle(ego, obs, fwdX, fwdZ);
    if (p.vAhead >= -0.5 || p.ahead <= -ego.hd || p.ahead >= sight) continue;
    if (Math.abs(p.aside - state.offset) >= ego.hw + p.across + 0.7) continue;

    const midPass = Boolean(blocker) && blocker.ahead - blocker.along <= ego.hd && blocker.ahead + blocker.along >= -ego.hd;
    const edgeTarget = clamp(Math.max(state.offset, 0.6), bounds.minOffset, bounds.maxOffset);
    const edgeClearsBlocker = !blocker || Math.abs(blocker.aside - edgeTarget) >= ego.hw + blocker.across + 0.2;
    maxSpeed = Math.min(maxSpeed, Math.max(3, ego.cruise * 0.55));
    if (!midPass && !blocker) {
      state.target = edgeTarget;
      state.active = Math.abs(edgeTarget) > 0.05;
      phase = 'yield';
    } else if (edgeClearsBlocker && Math.abs(state.target) <= 0.25) {
      state.target = edgeTarget;
      state.active = Math.abs(edgeTarget) > 0.05;
      if (!midPass) phase = 'yield';
    }
  }

  // Smooth frame-rate-independent lateral steering
  const latRate = Math.min(2.8, Math.max(1.2, ego.speed * 0.5));
  state.offset = clamp(state.offset + clamp(state.target - state.offset, -latRate * dt, latRate * dt), bounds.minOffset, bounds.maxOffset);
  if (!blocker && Math.abs(state.target) < 0.01 && Math.abs(state.offset) < 1e-6) {
    state.offset = 0;
    state.active = false;
    phase = 'cruise';
  }

  // Passing-side caution & dense-cluster slowing
  let minLatClearance = Infinity;
  let denseCount = 0;
  for (const obs of obstacles) {
    const p = projectObstacle(ego, obs, fwdX, fwdZ);
    if (p.ahead >= 0 && p.ahead <= 18 && Math.abs(p.aside) < 4.5) denseCount++;
    if (p.ahead > -ego.hd - p.along && p.ahead < ego.hd + p.along + 6) {
      const latClear = Math.abs(p.aside - state.offset) - (ego.hw + p.across);
      if (latClear >= 0 && latClear < minLatClearance) minLatClearance = latClear;
    }
  }
  if (minLatClearance < 0.7) {
    maxSpeed = Math.min(maxSpeed, 4.5 + 3.5 * Math.max(0, minLatClearance / 0.7));
  }
  if (denseCount >= 3) {
    maxSpeed = Math.min(maxSpeed, Math.max(4, ego.cruise * 0.65));
  }

  // Longitudinal gap along current lateral corridor
  const alongNow = corridorAhead(ego, state.offset, obstacles, fwdX, fwdZ, sideRoom);
  let gap = alongNow.gap;
  let leaderSpeed = alongNow.leaderSpeed;

  const pullingOut =
    state.active &&
    !yielding &&
    blocker &&
    Math.abs(state.target) > 0.2 &&
    Math.abs(state.offset - state.target) > 0.25 &&
    blocker.gap > 1.2;

  if (pullingOut) {
    // Relax only the blocker being bypassed during diagonal pull-out; never ignore any other obstacle
    const others = obstacles.filter((o) => o !== blocker.obs);
    const otherAhead = corridorAhead(ego, state.offset, others, fwdX, fwdZ, sideRoom);
    gap = otherAhead.gap;
    leaderSpeed = otherAhead.leaderSpeed;
    const clearFrac = clamp((state.offset * Math.sign(state.target)) / Math.max(0.25, Math.abs(state.target)), 0, 1);
    maxSpeed = Math.min(maxSpeed, ego.cruise, 3.5 + 3.5 * clearFrac);
  } else if (state.active) {
    maxSpeed = Math.min(maxSpeed, Math.min(ego.cruise, passSpeed));
  }

  const diff = state.target - state.offset;
  const signal = Math.abs(diff) > 0.15 ? Math.sign(diff) : 0;
  const honk = Boolean(state.stuckTimer > 1.8 && blocker && !blocker.obs.isStatic);

  state.phase = phase;
  state.signal = signal;
  state.honk = honk;

  return {
    offset: state.offset,
    target: state.target,
    bypassing: phase === 'bypass' || phase === 'overtake',
    yielding,
    gap,
    leaderSpeed,
    maxSpeed,
    phase,
    signal,
    honk,
    reverseSpeed,
  };
}

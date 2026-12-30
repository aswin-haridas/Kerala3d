import { MathUtils } from 'three';

const BUMPER_GAP = 2;

export function nextTrafficPosition(vehicle, traffic, distance, playerAlong, reach) {
  const { t, curveLen, dir } = vehicle;
  let travel = distance;

  for (const other of traffic) {
    if (other === vehicle || !other.placed || other.curve !== vehicle.curve ||
        other.laneOffset !== vehicle.laneOffset || other.dir !== dir) continue;
    const gap = (other.t - t) * dir * curveLen;
    if (gap < 0) continue;
    const clearance = vehicle.box.hd + other.box.hd + BUMPER_GAP;
    travel = Math.min(travel, Math.max(0, gap - clearance));
  }

  const next = t + dir * travel / curveLen;
  const halfWindow = Math.min(reach / curveLen, 0.5);
  const middle = MathUtils.clamp(playerAlong, halfWindow, 1 - halfWindow);
  const start = vehicle.roams ? middle - halfWindow : 0;
  const span = vehicle.roams ? halfWindow * 2 : 1;
  const wraps = next < start || next >= start + span;
  const destination = wraps ? start + MathUtils.euclideanModulo(next - start, span) : next;

  if (wraps || !vehicle.placed) {
    for (const other of traffic) {
      if (other === vehicle || !other.placed || other.curve !== vehicle.curve ||
          other.laneOffset !== vehicle.laneOffset || other.dir !== dir) continue;
      const gap = Math.abs(other.t - destination) * curveLen;
      if (gap < vehicle.box.hd + other.box.hd + BUMPER_GAP) return { t, travel: 0, canPlace: vehicle.placed };
    }
  }

  return { t: destination, travel, canPlace: true };
}

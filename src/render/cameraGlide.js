const TAU = Math.PI * 2;

export const orbitAround = (centre, { x, y, z }) => ({
  turn: Math.atan2(x - centre.x, z - centre.z) - centre.heading,
  distance: Math.hypot(x - centre.x, z - centre.z),
  height: y - centre.y,
});

export const easeInOut = (share) => share * share * (3 - 2 * share);

export function blendOrbits(from, to, share) {
  const gap = to.turn - from.turn;
  const shortestGap = gap - TAU * Math.round(gap / TAU);
  return {
    turn: from.turn + shortestGap * share,
    distance: from.distance + (to.distance - from.distance) * share,
    height: from.height + (to.height - from.height) * share,
  };
}

const PULL_IN = 12;
const EASE_OUT = 2.5;
const HOLD_SECONDS = 0.35;
/** Eases a chase camera in when something blocks it, and waits for a lasting gap before easing it out again. */
export function createBoom() {
  let room = Infinity;
  let target = Infinity;
  let hold = 0;
  return (wanted, clear, dt) => {
    hold -= dt;
    if (clear < wanted) {
      target = clear;
      hold = HOLD_SECONDS;
      room = Math.min(room, wanted);
    } else if (hold <= 0) {
      target = wanted;
      if (room > wanted - 0.02) room = Infinity;
    }
    if (room < Infinity) room += (target - room) * (1 - Math.exp(-(target < room ? PULL_IN : EASE_OUT) * dt));
    return Math.min(wanted, room);
  };
}

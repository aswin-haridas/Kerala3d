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

const CLEARANCE = 7.4;
const LEVEL_REACH = 48;
const RAMP = 135;

export function flyoverHeight(x, z, crossings) {
  return crossings.reduce((highest, [cx, cz]) => {
    const climb = Math.max(0, Math.min(1, (LEVEL_REACH + RAMP - Math.hypot(x - cx, z - cz)) / RAMP));
    return Math.max(highest, CLEARANCE * climb * climb * (3 - 2 * climb));
  }, 0);
}

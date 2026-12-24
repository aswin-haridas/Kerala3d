const SEARCH_STEP = 0.25;
const SEARCH_REACH = 16;
const SHIFT_LIMIT = 1.5;
const PORTAL_HEIGHT = 6;

function nearestFoot({ x, z, rx, rz }, side, isFree) {
  for (let reach = 0; reach <= SEARCH_REACH; reach += SEARCH_STEP) {
    const foot = { x: x + rx * side * reach, z: z + rz * side * reach, reach };
    if (isFree(foot.x, foot.z)) return foot;
  }
  return null;
}

export function pierFeet(frame, isFree) {
  const feet = [-1, 1].map((side) => nearestFoot(frame, side, isFree)).filter(Boolean).sort((a, b) => a.reach - b.reach);
  if (feet.length > 0 && feet[0].reach <= SHIFT_LIMIT) return feet.slice(0, 1);
  return feet.length === 2 && frame.y >= PORTAL_HEIGHT ? feet : [];
}

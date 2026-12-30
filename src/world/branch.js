import { closestOnLine, resample, smooth } from '../geometry/polyline.js';

const BRANCH_STEP = 10;
const MERGE_POINTS = 12;
const ROUNDING = 6;
export const DECK_DEPTH = 1.9;
const PROFILE = [[0, 11.95], [0.39, 10.5], [0.67, 7], [1, 0.35]];

function railHeight(along) {
  const next = Math.max(1, PROFILE.findIndex(([at]) => along <= at));
  const [[from, high], [to, low]] = PROFILE.slice(next - 1, next + 1);
  return high + ((low - high) * (along - from)) / (to - from);
}

export function branchPath(branchLine, highwayCentre) {
  const raw = smooth(resample(branchLine, BRANCH_STEP), 2);
  const start = closestOnLine(...raw[0], highwayCentre);
  return smooth(raw.map(([x, z], i) => {
    const pull = Math.max(0, 1 - i / MERGE_POINTS);
    return [x + (start.x - raw[0][0]) * pull, z + (start.z - raw[0][1]) * pull, railHeight(i / (raw.length - 1))];
  }), ROUNDING);
}

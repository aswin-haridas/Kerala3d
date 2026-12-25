const SAMPLE_FRAMES = 60;
const SLOW_FRAME_MS = 20;
const LONGEST_FRAME_MS = 1000;
const WORTHWHILE = 0.93;
const STEP = 0.25;
const LOWEST = 0.75;

export function createSharpness(highest) {
  let ratio = highest;
  let frames = [];
  let before = null;
  let settled = false;

  const change = (next, comparedWith) => {
    ratio = next;
    before = comparedWith;
    return ratio;
  };

  return {
    sample(frameMs) {
      if (settled || frameMs > LONGEST_FRAME_MS) return null;
      frames.push(frameMs);
      if (frames.length < SAMPLE_FRAMES) return null;
      const typical = frames.sort((a, b) => a - b)[SAMPLE_FRAMES / 2];
      frames = [];
      if (before && typical > before.typical * WORTHWHILE) {
        settled = true;
        return change(before.ratio, null);
      }
      if (typical <= SLOW_FRAME_MS || ratio <= LOWEST) {
        before = null;
        return null;
      }
      return change(Math.max(LOWEST, ratio - STEP), { typical, ratio });
    },
  };
}

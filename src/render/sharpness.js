const SAMPLE_FRAMES = 60;
const SLOW_FRAME_MS = 20;
const VERY_SLOW_FRAME_MS = 45;
const FRAMES_BEFORE_RETRY = 1200;
const LONGEST_FRAME_MS = 1000;
const WORTHWHILE = 0.93;
const STEP = 0.25;
const LOWEST = 0.75;

export function createSharpness(highest) {
  let ratio = highest;
  let frames = [];
  let before = null;
  let resting = 0;
  let rest = FRAMES_BEFORE_RETRY;

  const change = (next, comparedWith) => {
    ratio = next;
    before = comparedWith;
    return ratio;
  };

  return {
    sample(frameMs) {
      if (frameMs > LONGEST_FRAME_MS) return null;
      if (resting > 0) {
        resting--;
        return null;
      }
      frames.push(frameMs);
      if (frames.length < SAMPLE_FRAMES) return null;
      const typical = frames.sort((a, b) => a - b)[SAMPLE_FRAMES / 2];
      frames = [];
      if (before && typical > before.typical * WORTHWHILE) {
        // a busier street can hide the gain, so try again later, but less and less often
        resting = rest;
        rest *= 2;
        return change(before.ratio, null);
      }
      if (typical <= SLOW_FRAME_MS || ratio <= LOWEST) {
        before = null;
        return null;
      }
      const next = typical > VERY_SLOW_FRAME_MS ? LOWEST : Math.max(LOWEST, ratio - STEP);
      return change(next, { typical, ratio });
    },
  };
}

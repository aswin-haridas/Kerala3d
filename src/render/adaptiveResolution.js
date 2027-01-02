const TARGET_FRAME_MS = 1000 / 60;
const WINDOW_MS = 1000;
const MISSED_FRAME_MS = TARGET_FRAME_MS + 3.5;
const MISSES_TO_SCALE_DOWN = 3;
const STABLE_WINDOWS_TO_SCALE_UP = 6;
const MIN_SCALE = 0.35;
const MAX_SCALE = 1;
const SCALE_DOWN = 0.1;
const SCALE_UP = 0.05;
const MISSED_WINDOWS_AT_FLOOR = 2;

/** Respond to missed 60 Hz deadlines with resolution changes, not frame skipping. */
export function createAdaptiveResolution(initialScale = 1, onChange = () => {}, onSaturated = () => {}) {
  let scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, initialScale));
  let elapsed = 0;
  let missed = 0;
  let stableWindows = 0;
  let missedWindowsAtFloor = 0;
  let saturated = false;

  return {
    sample(interval) {
      if (!Number.isFinite(interval) || interval <= 0) return scale;
      elapsed += Math.min(interval, 100);
      if (interval > MISSED_FRAME_MS) missed++;
      if (elapsed < WINDOW_MS) return scale;

      const previous = scale;
      if (missed >= MISSES_TO_SCALE_DOWN) {
        if (scale > MIN_SCALE) {
          scale = Math.max(MIN_SCALE, Math.round((scale - SCALE_DOWN) * 100) / 100);
          missedWindowsAtFloor = 0;
          saturated = false;
        } else if (++missedWindowsAtFloor >= MISSED_WINDOWS_AT_FLOOR && !saturated) {
          saturated = true;
          onSaturated();
        }
        stableWindows = 0;
      } else {
        missedWindowsAtFloor = 0;
        saturated = false;
        if (++stableWindows >= STABLE_WINDOWS_TO_SCALE_UP) {
          scale = Math.min(MAX_SCALE, Math.round((scale + SCALE_UP) * 100) / 100);
          stableWindows = 0;
        }
      }

      elapsed = 0;
      missed = 0;
      if (scale !== previous) onChange(scale);
      return scale;
    },
    get scale() {
      return scale;
    },
  };
}

// Keep the player and moving colliders on the same timeline. Limit catch-up
// after a slow frame so streaming stalls cannot trigger a spiral of work.
const STEP = 1 / 60;
const MAX_STEPS = 3;

export function createDriveRuntime({ paused, drive, traffic, present, garage }) {
  let previous;
  let remainder = 0;
  let worldTime = 0;
  let displayTime = 0;

  function resetClock() {
    previous = undefined;
    remainder = 0;
  }

  function frame(now) {
    const first = previous === undefined;
    const elapsed = first ? 0 : Math.max(0, now - previous) / 1000;
    previous = now;
    const displayStep = Math.min(elapsed, MAX_STEPS * STEP);
    displayTime += displayStep;
    if (paused()) {
      remainder = 0;
      garage(displayTime, displayStep);
      return;
    }
    remainder += displayStep;
    const steps = Math.floor((remainder + 1e-9) / STEP);
    if (steps > 0) {
      remainder = Math.max(0, remainder - steps * STEP);
      for (let i = 0; i < steps; i++) {
        drive(STEP);
        traffic(STEP);
      }
    }
    worldTime += displayStep;
    present(displayStep, worldTime);
  }

  return { frame, resetClock };
}

export function startDriveRuntime(systems, { frameLimiter, wrapFrame, onFrameInterval }) {
  const runtime = createDriveRuntime(systems);
  const frame = wrapFrame?.(runtime.frame) ?? runtime.frame;
  let previousRaf;
  document.addEventListener('visibilitychange', () => {
    previousRaf = undefined;
    runtime.resetClock();
  });
  function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden) {
      previousRaf = undefined;
      return;
    }
    if (previousRaf !== undefined) onFrameInterval?.(now - previousRaf);
    previousRaf = now;
    const time = frameLimiter.next(now);
    if (time !== null) frame(time);
  }
  requestAnimationFrame(tick);
}

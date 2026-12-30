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
    remainder += Math.min(elapsed, MAX_STEPS * STEP);
    const steps = Math.floor((remainder + 1e-9) / STEP);
    if (!first && !steps) return;
    const dt = steps * STEP;
    remainder = Math.max(0, remainder - dt);
    displayTime += dt;
    if (paused()) {
      garage(displayTime);
      return;
    }
    for (let i = 0; i < steps; i++) {
      drive(STEP);
      traffic(STEP);
    }
    worldTime += dt;
    present(dt, worldTime);
  }

  return { frame, resetClock };
}

export function startDriveRuntime(systems) {
  const runtime = createDriveRuntime(systems);
  document.addEventListener('visibilitychange', runtime.resetClock);
  function tick(now) {
    requestAnimationFrame(tick);
    if (!document.hidden) runtime.frame(now);
  }
  requestAnimationFrame(tick);
}

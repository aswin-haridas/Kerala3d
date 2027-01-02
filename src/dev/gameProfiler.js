const FRAME_BUDGET_MS = 1000 / 60;
const REFRESH_MS = 500;
const PHASES = ['Drive', 'Traffic', 'Scene / UI'];

function newSample() {
  return { intervals: [], elapsed: 0, late: 0, cpu: 0, render: 0, renders: 0, calls: 0, triangles: 0 };
}

export function createGameProfiler(info, pipeline, pauseMenu, getResolutionScale = () => 1) {
  const panel = document.createElement('pre');
  panel.id = 'game-profiler';
  panel.setAttribute('popover', 'manual');
  panel.style.cssText = `
    position: fixed; inset: 76px auto auto 12px; margin: 0; padding: 10px 12px;
    max-width: calc(100vw - 24px); box-sizing: border-box;
    color: #f1f5f9; background: #101820ed; border: 1px solid #64748b;
    border-radius: 6px; font: 12px/1.5 ui-monospace, monospace;
    pointer-events: none; white-space: pre-wrap;`;

  let visible = false;
  let measuring = false;
  let previous;
  let sample = newSample();
  const phaseTime = Object.fromEntries(PHASES.map((phase) => [phase, 0]));

  function resetSample() {
    sample = newSample();
    for (const phase of PHASES) phaseTime[phase] = 0;
  }

  function resetClock() {
    previous = undefined;
    resetSample();
    panel.textContent = 'Game profiler · Shift+O\nCollecting frames…';
  }

  function showPanel() {
    const parent = pauseMenu.open ? pauseMenu : document.body;
    if (panel.parentElement !== parent) parent.append(panel);
    if (!panel.matches(':popover-open')) panel.showPopover();
  }

  function toggle() {
    visible = !visible;
    resetClock();
    if (visible) showPanel();
    else panel.remove();
  }

  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyO' || !event.shiftKey || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches('input, textarea, select'))) return;
    event.preventDefault();
    toggle();
  });
  document.addEventListener('visibilitychange', resetClock);
  if (new URLSearchParams(location.search).has('profiler')) toggle();

  function publish() {
    showPanel();
    const { intervals, elapsed, late, cpu, render, renders, calls, triangles } = sample;
    const frames = intervals.length;
    intervals.sort((a, b) => a - b);
    const p95 = intervals[Math.ceil(frames * 0.95) - 1];
    const ms = (value) => `${value.toFixed(1)} ms`;
    const rate = (count) => (count * 1000 / elapsed).toFixed(0);
    panel.textContent = [
      'Game profiler · Shift+O',
      `${rate(frames)} ticks/s · ${rate(renders)} 3D renders/s`,
      `Frame interval p95 ${ms(p95)} · max ${ms(intervals.at(-1))}`,
      `60 Hz budget ${ms(FRAME_BUDGET_MS)} · ${late}/${frames} over`,
      `Render scale ${Math.round(getResolutionScale() * 100)}%`,
      `CPU per tick ${ms(cpu / frames)}`,
      ...PHASES.map((phase) => `  ${phase.padEnd(10)} ${ms(phaseTime[phase] / frames)}`),
      renders ? `3D render CPU ${ms(render / renders)} / render` : 'No 3D renders in this sample',
      ...(renders ? [`${Math.round(calls / renders)} draws · ${Math.round(triangles / renders).toLocaleString()} triangles / render`] : []),
      `${info.memory.geometries} geometries · ${info.memory.textures} textures`,
    ].join('\n');
    resetSample();
  }

  const render = pipeline.render;
  pipeline.render = () => {
    if (!measuring) return render();
    const started = performance.now();
    const { autoReset } = info;
    // Count the scene and post-processing passes together.
    info.autoReset = false;
    info.reset();
    try {
      return render();
    } finally {
      info.autoReset = autoReset;
      sample.render += performance.now() - started;
      sample.renders++;
      sample.calls += info.render.calls;
      sample.triangles += info.render.triangles;
    }
  };

  return {
    wrapPhase: (phase, run) => (...args) => {
      if (!measuring) return run(...args);
      const started = performance.now();
      const renderBefore = sample.render;
      run(...args);
      phaseTime[phase] += performance.now() - started - (sample.render - renderBefore);
    },
    wrapFrame: (frame) => (now) => {
      if (!visible) return frame(now);
      const interval = previous === undefined ? 0 : now - previous;
      previous = now;
      if (interval <= 0) return frame(now);
      const started = performance.now();
      measuring = true;
      try {
        frame(now);
      } finally {
        measuring = false;
      }
      sample.cpu += performance.now() - started;
      sample.intervals.push(interval);
      sample.elapsed += interval;
      // Ignore sub-millisecond timestamp jitter around a 60 Hz refresh.
      if (interval > FRAME_BUDGET_MS + 0.5) sample.late++;
      if (sample.elapsed >= REFRESH_MS) publish();
    },
  };
}

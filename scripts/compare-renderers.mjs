import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: options } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:5173/' },
    out: { type: 'string', default: 'renderer-comparison' },
    browser: { type: 'string', default: process.env.BROWSER_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
    renderers: { type: 'string', default: 'webgl,webgpu' },
    places: { type: 'string', default: 'ambattukavu,flyover,college' },
    skies: { type: 'string', default: 'day,night,rain' },
    frames: { type: 'string', default: '300' },
    rounds: { type: 'string', default: '1' },
    port: { type: 'string', default: '9333' },
  },
});

const SIZE = { width: 1920, height: 1080 };
const SETTLE_FRAMES = 60;
const STEADY_ROUNDS = 4;
const MOST_ROUNDS = 40;
const LOAD_LIMIT_MS = 180000;
const PLACES = {
  kottayam: { x: 19668.5, z: 54081.6, heading: -1.5458 },
  ambattukavu: { x: -193.7, z: 36.6, heading: 2.799 },
  flyover: { x: -2179.6, z: 2751.8, heading: 2.836 },
  college: { x: -483.7, z: 5480.2, heading: -2.826 },
  river: { x: 811.3, z: -3644, heading: -2.434 },
};
const SKIES = {
  day: { day: 0, minute: 600, region: 'Lowlands', wetness: 0, values: [0, 0.12, 0, 0, 0, 0] },
  night: { day: 0, minute: 1260, region: 'Lowlands', wetness: 0, values: [0, 0.12, 0, 0, 0, 0] },
  fog: { day: 0, minute: 420, region: 'Lowlands', wetness: 0, values: [0, 0.05, 0, 0.43, 1, 0.2] },
  rain: { day: 5, minute: 600, region: 'Lowlands', wetness: 0.8, values: [0.8, 0.72, 0, 0.9, 0.6, 0] },
};
const SEARCHES = { webgl: '', webgpu: '?renderer=webgpu', fallback: '?renderer=webgpu&backend=webgl' };

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const list = (text) => text.split(',');

function prepareGame(pose) {
  localStorage.setItem('kerala3d_car_pose_true_scale', JSON.stringify(pose));
  localStorage.setItem('kerala3d_view_distance_choice', 'medium');
  let seed = 1;
  Math.random = () => {
    seed = (Math.imul(seed, 48271) >>> 0) % 2147483647;
    return seed / 2147483647;
  };
  const probe = { drawCalls: 0, lastCalls: 0, pending: 0, frame: 0, queued: [], times: [], cpu: [], calls: [], errors: [], finish: null };
  window.probe = probe;
  const wrap = (prototype, name, after) => {
    const original = prototype?.[name];
    if (original) prototype[name] = function (...args) { return after(original.apply(this, args), this, args); };
  };
  const count = (result) => { probe.drawCalls++; return result; };
  ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'].forEach((name) => wrap(window.WebGL2RenderingContext?.prototype, name, count));
  ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect'].forEach((name) => wrap(window.GPURenderPassEncoder?.prototype, name, count));
  const pixel = new Uint8Array(4);
  wrap(HTMLCanvasElement.prototype, 'getContext', (context, canvas, [type]) => {
    if (canvas.id === 'scene' && type === 'webgl2') probe.finish = () => context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
    return context;
  });
  wrap(window.GPUAdapter?.prototype, 'requestDevice', (promise) => promise.then((device) => {
    probe.finish ??= () => device.queue.onSubmittedWorkDone();
    device.addEventListener('uncapturederror', ({ error }) => probe.errors.push(error.message.slice(0, 4000)));
    return device;
  }));
  window.addEventListener('error', ({ message }) => probe.errors.push(message));
  const { error } = console;
  console.error = (...args) => { probe.errors.push(args.map(String).join(' ').slice(0, 4000)); error(...args); };
  const nextFrame = window.requestAnimationFrame.bind(window);
  let manual = false;
  const step = () => {
    const callbacks = probe.queued.splice(0);
    probe.frame++;
    callbacks.forEach((callback) => callback((probe.frame * 1000) / 60));
  };
  window.requestAnimationFrame = (callback) => {
    probe.queued.push(callback);
    if (!manual && probe.queued.length === 1) nextFrame(() => { if (!manual) step(); });
    return 0;
  };
  const { fetch } = window;
  window.fetch = (...args) => {
    probe.pending++;
    return fetch(...args).finally(() => { probe.pending--; });
  };
  probe.hold = () => { manual = true; };
  probe.show = async (frames) => {
    for (let i = 0; i < frames; i++) await new Promise((done) => { nextFrame(() => { probe.drawCalls = 0; step(); probe.lastCalls = probe.drawCalls; done(); }); });
  };
  probe.race = async (frames) => {
    Object.assign(probe, { times: [], cpu: [], calls: [] });
    for (let i = 0; i < frames; i++) {
      probe.drawCalls = 0;
      const started = performance.now();
      step();
      probe.cpu.push(performance.now() - started);
      await probe.finish();
      probe.times.push(performance.now() - started);
      probe.calls.push(probe.drawCalls);
      await new Promise((done) => { setTimeout(done); });
    }
  };
}

async function connect(port) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const pages = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => []);
    const page = pages.find(({ type }) => type === 'page');
    if (page) return openSession(page.webSocketDebuggerUrl);
    await wait(100);
  }
  throw new Error('The browser did not start');
}

async function openSession(address) {
  const socket = new WebSocket(address);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  const pending = new Map();
  let last = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    if (!pending.has(id)) return;
    const { done, fail } = pending.get(id);
    pending.delete(id);
    if (error) fail(new Error(error.message));
    else done(result);
  };
  const send = (method, params = {}) => new Promise((done, fail) => {
    pending.set(++last, { done, fail });
    socket.send(JSON.stringify({ id: last, method, params }));
  });
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return { send, evaluate, close: () => socket.close() };
}

async function until(evaluate, expression, limit = LOAD_LIMIT_MS) {
  const end = performance.now() + limit;
  while (performance.now() < end) {
    if (await evaluate(expression)) return;
    await wait(100);
  }
  throw new Error(`Timed out waiting for ${expression}: ${await evaluate('JSON.stringify(probe.errors.slice(0, 5))')}`);
}

async function settle(evaluate) {
  let steady = 0;
  let before = 0;
  for (let i = 0; i < MOST_ROUNDS && steady < STEADY_ROUNDS; i++) {
    const [pending, calls] = await evaluate(`(async () => { await probe.show(${SETTLE_FRAMES}); return [probe.pending, probe.lastCalls]; })()`);
    steady = !pending && Math.abs(calls - before) <= before * 0.02 ? steady + 1 : 0;
    before = calls;
    await wait(250);
  }
}

const percentile = (values, share) => values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) * share)];

async function measure(renderer, place, sky, round) {
  const profile = await mkdtemp(path.join(tmpdir(), 'renderer-comparison-'));
  const browser = spawn(options.browser, [
    '--headless=new', `--remote-debugging-port=${options.port}`, `--user-data-dir=${profile}`, '--no-first-run', '--use-angle=metal',
    '--enable-unsafe-webgpu', '--hide-scrollbars', '--mute-audio', 'about:blank',
  ], { stdio: 'ignore' });
  try {
    const { send, evaluate, close } = await connect(options.port);
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { ...SIZE, deviceScaleFactor: 1, mobile: false });
    const pose = { ...PLACES[place], weather: SKIES[sky] };
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${prepareGame})(${JSON.stringify(pose)})` });
    const started = performance.now();
    await send('Page.navigate', { url: options.url + SEARCHES[renderer] });
    await until(evaluate, 'Boolean(window.probe) && document.readyState === "complete" && !document.getElementById("loading-screen")');
    const startup = performance.now() - started;
    await evaluate('document.getElementById("btn-resume").click(); probe.hold()');
    await until(evaluate, 'probe.queued.length > 0');
    await settle(evaluate);
    if (!round) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(path.join(options.out, `${place}-${sky}-${renderer}.png`), Buffer.from(data, 'base64'));
    }
    if (Number(options.frames)) await evaluate(`probe.race(${options.frames})`);
    const { times, cpu, calls, errors } = await evaluate('({ times: probe.times, cpu: probe.cpu, calls: probe.calls, errors: probe.errors })');
    const label = await evaluate('document.documentElement.dataset.renderer ?? "WebGLRenderer"');
    close();
    return {
      renderer, place, sky, round, label, startup: Math.round(startup),
      median: percentile(times, 0.5), p95: percentile(times, 0.95), cpu: percentile(cpu, 0.5), drawCalls: percentile(calls, 0.5), errors: [...new Set(errors)],
    };
  } finally {
    const closed = new Promise((done) => { browser.once('exit', done); });
    browser.kill();
    await closed;
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

await mkdir(options.out, { recursive: true });
const results = [];
for (let round = 0; round < Number(options.rounds); round++) {
  for (const place of list(options.places)) {
    for (const sky of list(options.skies)) {
      for (const renderer of list(options.renderers)) {
        const result = await measure(renderer, place, sky, round).catch((error) => ({ renderer, place, sky, round, failed: error.message }));
        results.push(result);
        console.log(JSON.stringify(result));
      }
    }
  }
}
await writeFile(path.join(options.out, 'results.json'), JSON.stringify(results, null, 2));

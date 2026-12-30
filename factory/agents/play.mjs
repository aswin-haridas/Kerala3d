import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const [out, ...places] = process.argv.slice(2);
const PORT = 5197;
const URL = `http://127.0.0.1:${PORT}/`;
const LOAD_LIMIT = 60000;
const DRIVE_MS = 12000;
mkdirSync(out, { recursive: true });

const executablePath = readdirSync('/opt/browsers')
  .map((name) => `/opt/browsers/${name}/chrome-headless-shell-linux-arm64/chrome-headless-shell`)
  .find(existsSync);
const server = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });

function countDraws() {
  const totals = { frames: 0, draws: 0, triangles: 0, busyMs: 0 };
  window.playTotals = totals;
  const gl = WebGL2RenderingContext.prototype;
  const wrap = (name, countOf, copiesOf) => {
    const original = gl[name];
    gl[name] = function draw(...args) {
      totals.draws += 1;
      totals.triangles += (countOf(args) / 3) * copiesOf(args);
      return original.apply(this, args);
    };
  };
  wrap('drawArrays', (a) => a[2], () => 1);
  wrap('drawElements', (a) => a[1], () => 1);
  wrap('drawArraysInstanced', (a) => a[2], (a) => a[3]);
  wrap('drawElementsInstanced', (a) => a[1], (a) => a[4]);
  const request = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => request((time) => {
    const start = performance.now();
    callback(time);
    totals.frames += 1;
    totals.busyMs += performance.now() - start;
  });
}

const pose = (page) => page.evaluate(() => {
  window.dispatchEvent(new Event('beforeunload'));
  return JSON.parse(localStorage.getItem(Object.keys(localStorage).find((key) => {
    try { return Number.isFinite(JSON.parse(localStorage.getItem(key)).heading); } catch { return false; }
  })) ?? 'null');
});

async function visit(page, place, errors) {
  const seen = errors.length;
  if (place !== 'Home') {
    await page.evaluate((name) => {
      const list = [...document.querySelectorAll('select')].find((item) => [...item.options].some((option) => option.value === name));
      list.value = name;
      list.dispatchEvent(new Event('change', { bubbles: true }));
    }, place);
  }
  await sleep(8000);
  const before = await pose(page);
  await page.keyboard.down('KeyW');
  await page.evaluate(() => Object.assign(window.playTotals, { frames: 0, draws: 0, triangles: 0, busyMs: 0 }));
  await sleep(DRIVE_MS);
  const totals = await page.evaluate(() => ({ ...window.playTotals }));
  await page.keyboard.up('KeyW');
  const after = await pose(page);
  await page.screenshot({ path: `${out}/${place}.png` });
  const frames = Math.max(1, totals.frames);
  return {
    place,
    moved: before && after ? Math.round(Math.hypot(after.x - before.x, after.z - before.z) * 10) / 10 : null,
    fps: Math.round(totals.frames / (DRIVE_MS / 1000)),
    draws: Math.round(totals.draws / frames),
    triangles: Math.round(totals.triangles / frames),
    scriptMs: Math.round((totals.busyMs / frames) * 10) / 10,
    errors: [...new Set(errors.slice(seen))].slice(0, 5),
  };
}

let browser;
const errors = [];
const report = { places: [] };
try {
  await sleep(1500);
  browser = await chromium.launch({
    executablePath,
    args: ['--no-sandbox', '--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl-egl'],
  });
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  const isOffline = (text) => /ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK|Failed to fetch|Failed to load resource/.test(text);
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => { if (message.type() === 'error' && !isOffline(message.text())) errors.push(message.text().slice(0, 300)); });
  await page.addInitScript(countDraws);
  await page.goto(URL, { timeout: LOAD_LIMIT });
  const started = Date.now();
  await page.getByText('Start Drive').first().click({ timeout: LOAD_LIMIT });
  report.loadMs = Date.now() - started;
  report.gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  });
  await sleep(2000);
  await page.keyboard.press('KeyE');
  for (const place of places) report.places.push(await visit(page, place, errors));
} catch (error) {
  report.failed = String(error).slice(0, 500);
} finally {
  report.errors = [...new Set(errors)].slice(0, 10);
  writeFileSync(`${out}/report.json`, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report));
  await browser?.close();
  server.kill();
}

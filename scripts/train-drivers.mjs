// Teaches the traffic to drive, by evolution strategies in a small simulator, and writes src/drive/driverWeights.js.
import { writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { WEIGHTS, chooseAcceleration } from '../src/drive/driverModel.js';
import { followSpeed, safeSpeed } from '../src/drive/trafficFlow.js';

const GENERATIONS = Number(process.argv[2] ?? 300);
const THREADS = 8;
const PAIRS = 32;
const ROADS = 24;
const FOLLOWERS = 4;
const STEP = 0.1;
const STEPS = 200;
const NOISE = 0.08;
const RATE = 0.04;

const seeded = (seed) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const normal = (random) => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());

/** The hand-written rule the model replaces, kept to compare against. */
function rule(speed, cruise, gap, leaderSpeed, dt) {
  if (gap < 0.2) return 0;
  const safe = gap < 2.5 ? leaderSpeed * (gap / 2.5) : Math.sqrt(leaderSpeed ** 2 + 6 * (gap - 2.5));
  const target = Math.min(cruise, safe);
  return target > speed ? Math.min(target, speed + 2.2 * dt) : Math.max(target, speed - 8 * dt);
}

function makeRoad(random) {
  const cruise = 5 + random() * 20;
  const drivers = Array.from({ length: FOLLOWERS }, () => ({ calm: random(), gap: 0, speed: random() * cruise }));
  for (const driver of drivers) driver.gap = 3 + driver.speed * 0.5 + random() ** 2 * 100;
  const leader = [];
  let [speed, target, pace] = [random() * cruise, cruise, 2];
  for (let i = 0; i < STEPS; i++) {
    if (random() < 0.015) [target, pace] = [random() < 0.4 ? 0 : random() * cruise * 1.2, 1 + random() * 5];
    speed += Math.max(-pace * STEP, Math.min(2 * STEP, target - speed));
    leader.push(Math.max(0, speed));
  }
  let ahead = leader[0];
  for (const driver of drivers) { // nobody starts in a crash that no braking could avoid
    driver.speed = Math.min(driver.speed, safeSpeed(driver.gap, ahead));
    ahead = driver.speed;
  }
  const horn = random() < 0.3 ? Math.floor(random() * STEPS) : STEPS;
  return { cruise, drivers, leader, horn, clear: random() < 0.5 };
}

/** Drives every road once. Lower cost is better. */
function drive(roads, next, weights) {
  const total = { cost: 0, steps: 0, crashes: 0, harsh: 0, jerk: 0, pace: 0, overruled: 0 };
  for (const road of roads) {
    const speeds = road.drivers.map(({ speed }) => speed);
    const gaps = road.drivers.map(({ gap }, d) => (road.clear && d === 0 ? Infinity : gap));
    const last = speeds.map(() => 0);
    for (let i = 0; i < STEPS; i++) {
      const cruise = i >= road.horn && i < road.horn + 16 ? road.cruise * 0.35 : road.cruise;
      let ahead = road.leader[i];
      for (let d = 0; d < FOLLOWERS; d++) {
        const { calm } = road.drivers[d];
        const gap = gaps[d];
        const before = speeds[d];
        const now = next(before, cruise, gap, ahead, STEP, calm);
        const push = (now - before) / STEP;
        const jerk = (push - last[d]) / STEP;
        const fitting = 2.5 + (0.7 + calm * 0.9) * now;
        const short = Math.max(0, fitting - gap) / (3 + now);
        const loose = Math.min(1, Math.max(0, gap - fitting) / 4);
        total.cost += (2 * Math.abs(cruise - now)) / cruise + short * short * 6 + loose * 0.4 + push * push * (0.01 + calm * 0.03) + Math.min(400, jerk * jerk) * (0.002 + calm * 0.004);
        if (weights) {
          const wish = before + chooseAcceleration(weights, before, cruise, gap, ahead, calm) * STEP;
          const excess = Math.max(0, wish - safeSpeed(gap, ahead));
          total.cost += Math.min(4, excess * 4);
          if (excess > 0.05) total.overruled++;
        }
        gaps[d] += (ahead - now) * STEP;
        if (gaps[d] < 0) { total.cost += 20; if (gaps[d] + (now - ahead) * STEP >= 0) total.crashes++; }
        if (push < -4) total.harsh++;
        total.jerk += Math.abs(jerk);
        total.pace += now / road.cruise;
        total.steps++;
        speeds[d] = now;
        last[d] = push;
        ahead = now;
      }
    }
  }
  return total;
}

const byModel = (weights) => (speed, cruise, gap, ahead, dt, calm) => followSpeed(speed, cruise, gap, ahead, dt, calm, weights);
const costOf = (weights, roads) => { const { cost, steps } = drive(roads, byModel(weights), weights); return cost / steps; };

const roadsFrom = (seed) => { const random = seeded(seed); return Array.from({ length: ROADS }, () => makeRoad(random)); };

async function train() {
  const threads = Array.from({ length: THREADS }, () => new Worker(new URL(import.meta.url)));
  const ask = (thread, message) => new Promise((resolve, reject) => {
    thread.once('message', resolve).once('error', reject);
    thread.postMessage(message);
  });
  const random = seeded(7);
  const weights = Float64Array.from({ length: WEIGHTS }, () => normal(random) * 0.3);
  const [mean, spread] = [new Float64Array(WEIGHTS), new Float64Array(WEIGHTS)];
  const heldBack = Array.from({ length: 200 }, () => makeRoad(random));
  let best = { cost: Infinity, weights };
  for (let g = 1; g <= GENERATIONS; g++) {
    const seed = 1000 + g;
    const tries = [];
    for (let p = 0; p < PAIRS; p++) {
      const nudge = Float64Array.from({ length: WEIGHTS }, () => normal(random));
      for (const sign of [1, -1]) tries.push({ nudge, sign, cost: 0 });
    }
    await Promise.all(threads.map(async (thread, t) => {
      const mine = tries.filter((_, i) => i % THREADS === t);
      const costs = await ask(thread, { seed, batch: mine.map(({ nudge, sign }) => weights.map((w, i) => w + sign * NOISE * nudge[i])) });
      thread.removeAllListeners('error');
      mine.forEach((attempt, i) => { attempt.cost = costs[i]; });
    }));
    tries.sort((a, b) => a.cost - b.cost);
    const slope = new Float64Array(WEIGHTS);
    tries.forEach(({ nudge, sign }, rank) => {
      const share = (rank / (tries.length - 1) - 0.5) * sign;
      for (let i = 0; i < WEIGHTS; i++) slope[i] += (share * nudge[i]) / (PAIRS * NOISE);
    });
    const rate = RATE * (1 - 0.9 * (g / GENERATIONS));
    for (let i = 0; i < WEIGHTS; i++) {
      mean[i] = 0.9 * mean[i] + 0.1 * slope[i];
      spread[i] = 0.999 * spread[i] + 0.001 * slope[i] ** 2;
      weights[i] -= (rate * (mean[i] / (1 - 0.9 ** g))) / (Math.sqrt(spread[i] / (1 - 0.999 ** g)) + 1e-8);
    }
    if (g % 20 === 0 || g === GENERATIONS) {
      const cost = costOf(weights, heldBack);
      if (cost < best.cost) best = { cost, weights: weights.slice() };
      console.log(`generation ${g}: cost ${cost.toFixed(4)}`);
    }
  }
  await Promise.all(threads.map((thread) => thread.terminate()));
  return Array.from(best.weights, (w) => Number(w.toFixed(4)));
}

if (isMainThread) {
  const weights = await train();
  const fresh = seeded(99);
  const exam = Array.from({ length: 1000 }, () => makeRoad(fresh)); // neither trained on nor used to choose the weights
  for (const [name, next, own] of [['rule', rule], ['model', byModel(weights), weights]]) {
    const { cost, steps, crashes, harsh, jerk, pace, overruled } = drive(exam, next, own);
    console.log(name, { cost: cost / steps, crashes, harshPercent: (100 * harsh) / steps, jerk: jerk / steps, pace: pace / steps, overruledPercent: (100 * overruled) / steps });
  }
  writeFileSync(new URL('../src/drive/driverWeights.js', import.meta.url), `// Written by scripts/train-drivers.mjs\nexport default [${weights.join(', ')}];\n`);
} else {
  parentPort.on('message', ({ seed, batch }) => {
    const roads = roadsFrom(seed);
    parentPort.postMessage(batch.map((weights) => costOf(weights, roads)));
  });
}

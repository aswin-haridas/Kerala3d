import assert from 'node:assert/strict';
import test from 'node:test';
import worker from './worker.js';
import { followSpeed } from './drive/trafficFlow.js';

const post = (body) => worker.fetch(new Request('https://game.test/api/decide', { method: 'POST', body, headers: { 'content-length': String(body.length) } }));
const vehicle = { speed: 10, cruise: 16, gap: null, leaderSpeed: 0, calm: 1 };

test('the worker decides for every vehicle exactly as the game does', async () => {
  const reply = await post(JSON.stringify({ dt: 0.1, vehicles: [vehicle, { ...vehicle, gap: 12 }] }));
  assert.deepEqual(await reply.json(), { speeds: [followSpeed(10, 16, Infinity, 0, 0.1, 1), followSpeed(10, 16, 12, 0, 0.1, 1)] });
});

test('the worker refuses malformed or oversized requests', async () => {
  for (const body of ['nonsense', 'null', '{}', JSON.stringify({ dt: 0.1, vehicles: [null] }), JSON.stringify({ dt: 0.1, vehicles: [{ ...vehicle, speed: 'fast' }] }), JSON.stringify({ dt: 0.1, vehicles: Array(257).fill(vehicle) })]) {
    assert.equal((await post(body)).status, 400, body.slice(0, 60));
  }
  assert.equal((await post(' '.repeat(40000))).status, 413);
  assert.equal((await worker.fetch(new Request('https://game.test/api/decide'))).status, 405);
  assert.equal((await worker.fetch(new Request('https://game.test/nowhere'))).status, 404);
});

import { createClefPilot } from './drive/clefPilot.js';

test('Clef test is opt-in and expires while local braking remains active', async () => {
  let time = 0;
  const env = { AI: { async run(model, input) {
    assert.equal(model, '@cf/cloudflare/clef-2');
    assert.equal(input.state.gap, null);
    return { answers: { motion: { choice: 'accelerate' } } };
  } } };
  const request = (path, init) => worker.fetch(new Request('https://game.test' + path, {
    ...init, headers: { 'content-length': String(init.body.length) },
  }), env);
  assert.equal((await request('/api/clef', { method: 'POST', body: JSON.stringify(vehicle) })).status, 404);
  env.CLEF_TEST = '1';
  const pilot = createClefPilot(request, () => time);
  const car = { rolling: 10, kind: 'car' };
  const step = (gap = Infinity) => pilot.step(car, 16, gap, 0, 0.1);
  assert.equal(step(), undefined);
  await new Promise(setImmediate);
  assert.equal(pilot.samples.length, 1);
  assert.ok(step() > 10);
  assert.equal(step(0), 0);
  time = 500;
  step();
  time = 1000;
  step();
  time = 1500;
  assert.equal(step(), undefined);
});

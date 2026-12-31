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

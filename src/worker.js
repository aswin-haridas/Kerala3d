import { followSpeed } from './drive/trafficFlow.js';

const MOST_VEHICLES = 256;
const LONGEST_BODY = 32768;
const FASTEST = 100;

const between = (value, low, high) => typeof value === 'number' && value >= low && value <= high;
const isVehicle = (v) => v !== null && typeof v === 'object'
  && between(v.speed, 0, FASTEST) && between(v.cruise, 0.1, FASTEST) && (v.gap === null || between(v.gap, -1e6, 1e6))
  && between(v.leaderSpeed, -FASTEST, FASTEST) && between(v.calm ?? 0.5, 0, 1);

/** POST /api/decide with { dt, vehicles: [{ speed, cruise, gap, leaderSpeed, calm }] }. A null gap is an open road. */
export default {
  async fetch(request) {
    if (new URL(request.url).pathname !== '/api/decide') return new Response('Not found', { status: 404 });
    if (request.method !== 'POST') return new Response('Use POST', { status: 405, headers: { allow: 'POST' } });
    if (!(Number(request.headers.get('content-length') ?? NaN) <= LONGEST_BODY)) return new Response('Too large', { status: 413 });
    const body = await request.json().catch(() => null);
    const { dt, vehicles } = body ?? {};
    if (!between(dt, 0.001, 1) || !Array.isArray(vehicles) || vehicles.length > MOST_VEHICLES || !vehicles.every(isVehicle)) {
      return new Response('Bad request', { status: 400 });
    }
    return Response.json({ speeds: vehicles.map((v) => followSpeed(v.speed, v.cruise, v.gap ?? Infinity, v.leaderSpeed, dt, v.calm)) });
  },
};

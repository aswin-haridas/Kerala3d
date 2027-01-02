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
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const pilot = path === '/api/clef' && env?.CLEF_TEST === '1';
    if (!pilot && path !== '/api/decide') return new Response('Not found', { status: 404 });
    if (request.method !== 'POST') return new Response('Use POST', { status: 405, headers: { allow: 'POST' } });
    if (!(Number(request.headers.get('content-length') ?? NaN) <= LONGEST_BODY)) return new Response('Too large', { status: 413 });
    const body = await request.json().catch(() => null);
    if (pilot) {
      if (!isVehicle(body)) return new Response('Bad request', { status: 400 });
      const { speed, cruise, leaderSpeed, gap, calm = 0.5 } = body;
      try {
        const result = await env.AI.run('@cf/cloudflare/clef-2', {
          model: 'clef-2',
          state: { speed, cruise, leaderSpeed, gap, calm },
          questions: {
            motion: {
              type: 'choice',
              instructions: 'Choose the next speed action for a simulated vehicle. Speeds are m/s. Aim for cruise while keeping 1 to 3 seconds of headway (calm 0 to 1). Gap is metres to the leader. Null means clear road, ignore leaderSpeed.',
              criteria: {
                brake: 'Above cruise or closing on a leader without enough room',
                hold: 'At target speed or following steadily',
                accelerate: 'Below cruise with enough space ahead',
              },
            },
          },
        });
        const answer = result?.answers?.motion;
        const action = answer?.choice ?? answer?.value ?? answer;
        if (['brake', 'hold', 'accelerate'].includes(action)) return Response.json({ action, answer });
      } catch {
        // The game continues with its local driver.
      }
      return new Response('Clef unavailable or invalid answer', { status: 502 });
    }
    const { dt, vehicles } = body ?? {};
    if (!between(dt, 0.001, 1) || !Array.isArray(vehicles) || vehicles.length > MOST_VEHICLES || !vehicles.every(isVehicle)) {
      return new Response('Bad request', { status: 400 });
    }
    return Response.json({ speeds: vehicles.map((v) => followSpeed(v.speed, v.cruise, v.gap ?? Infinity, v.leaderSpeed, dt, v.calm)) });
  },
};

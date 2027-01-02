import { ACCELERATION } from './driverModel.js';
import { applyAcceleration, calmOf } from './trafficFlow.js';

const acceleration = new Map([['accelerate', ACCELERATION], ['hold', 0], ['brake', -4]]);

export function createClefPilot(request = fetch, now = () => performance.now()) {
  const samples = [];
  let generation = 0, vehicle, lastSeen = -Infinity, next = 0, pending = false, decision;

  async function decide(target, state, started) {
    const session = generation;
    pending = true;
    next = started + 1000;
    try {
      const response = await request('/api/clef', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state), signal: AbortSignal.timeout(1500),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const { action, answer } = await response.json();
      if (!acceleration.has(action)) throw new Error('Invalid motion');
      if (session !== generation || vehicle !== target || now() - started >= 1500) return;
      decision = { action, started };
      samples.push({ state, action, answer, latencyMs: now() - started });
      if (samples.length > 1000) samples.shift();
    } catch (error) {
      console.warn('Clef test using local driver', error);
      next = now() + 10000;
    } finally {
      pending = false;
    }
  }

  return {
    samples,
    reset() {
      generation++;
      vehicle = decision = undefined;
      lastSeen = -Infinity;
    },
    action(v, cruise, gap, leaderSpeed) {
      const time = now();
      if (cruise < 0.1) return;
      if (time - lastSeen > 500) {
        vehicle = v;
        decision = undefined;
      }
      if (vehicle !== v) return;
      lastSeen = time;
      if (!pending && time >= next) {
        decide(v, { speed: v.rolling, cruise, gap: gap === Infinity ? null : gap, leaderSpeed, calm: calmOf(v) }, time);
      }
      if (!decision || time - decision.started >= 1500) return;
      return decision.action;
    },
    step(v, cruise, gap, leaderSpeed, dt) {
      const action = this.action(v, cruise, gap, leaderSpeed);
      if (action) return applyAcceleration(v.rolling, cruise, gap, leaderSpeed, dt, acceleration.get(action));
    },
  };
}

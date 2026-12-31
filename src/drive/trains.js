import { followSpeed } from './trafficFlow.js';

const CREEP = 0.6;
const STOPPING_ROOM = 6; // where the calmest driver comes to rest behind something
const CALMEST = 1;

/** Moves a train towards the next of `stops` (shares of the line), slowing for it and waiting there. */
export function driveTrain(train, { stops, length, cruise, wait }, dt) {
  train.wait = (train.wait ?? 0) - dt;
  if (train.wait > 0) return;
  let next;
  for (let i = 0; i < stops.length; i++) {
    if (stops[i] > train.t) {
      next = stops[i];
      break;
    }
  }
  const room = next === undefined ? Infinity : (next - train.t) * length + STOPPING_ROOM;
  train.speed = Math.max(CREEP, followSpeed(train.speed ?? cruise, cruise, room, 0, dt, CALMEST));
  train.t += (train.speed * dt) / length;
  if (next !== undefined && train.t >= next) {
    train.t = next;
    train.wait = wait;
    train.speed = 0;
  }
  if (train.t > 1) train.t -= 1;
}

export const ACCELERATION = 2.2;
export const HARDEST_BRAKING = 8;
export const INPUTS = 7;
export const HIDDEN = 12;
export const WEIGHTS = HIDDEN * (INPUTS + 2) + INPUTS + 1;

const TOP_SPEED = 25;
const seen = new Float64Array(INPUTS);

/** The acceleration a driver chooses. `calm` runs from 0 (a hurried motorbike) to 1 (a full bus). */
export function chooseAcceleration(weights, speed, cruise, gap, leaderSpeed, calm) {
  const room = Math.max(0.5, gap);
  seen[0] = speed / TOP_SPEED;
  seen[1] = Math.max(-2, Math.min(2, (cruise - speed) / 4));
  seen[2] = ((speed - leaderSpeed) / 5) * Math.exp(-room / 40);
  seen[3] = Math.exp(-room / 6);
  seen[4] = Math.exp(-room / 30);
  seen[5] = Math.min(2, Math.max(0, speed * speed - leaderSpeed * leaderSpeed) / (2 * room * 3));
  seen[6] = calm;
  let at = 0;
  let sum = weights[WEIGHTS - 1];
  for (let h = 0; h < HIDDEN; h++) {
    let level = weights[at++];
    for (let i = 0; i < INPUTS; i++) level += weights[at++] * seen[i];
    sum += weights[at++] * Math.tanh(level);
  }
  for (let i = 0; i < INPUTS; i++) sum += weights[at++] * seen[i];
  const choice = Math.tanh(sum);
  return choice * (choice > 0 ? ACCELERATION : HARDEST_BRAKING);
}

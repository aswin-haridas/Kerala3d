const simulations = new Set();

export const everyFrame = (advance) => simulations.add(advance);

export const simulate = (renderer) => simulations.forEach((advance) => advance(renderer));

export function createClock(longest = 0.1) {
  let last = null;
  return (now) => {
    const passed = last === null ? 0 : Math.min(Math.max(now - last, 0), longest);
    last = now;
    return passed;
  };
}

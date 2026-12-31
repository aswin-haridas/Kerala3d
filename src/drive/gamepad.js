const DEAD_ZONE = 0.15;
const REST = { steer: 0, throttle: 0 };
// Button numbers follow the "standard" gamepad layout; names in comments are for an Xbox pad.
const BUTTON_KEYS = {
  0: 'Space', // A
  1: 'KeyH', // B
  2: 'KeyT', // X
  3: 'KeyC', // Y
  4: 'KeyR', // LB
  5: 'KeyF', // RB
  8: 'KeyM', // View
  9: 'KeyP', // Menu
  12: 'ArrowUp',
  13: 'ArrowDown',
  14: 'ArrowLeft',
  15: 'ArrowRight',
};

export const withoutDrift = (value) => (
  Math.abs(value) < DEAD_ZONE ? 0 : Math.sign(value) * Math.min(1, (Math.abs(value) - DEAD_ZONE) / (1 - DEAD_ZONE))
);

/** Buttons act as the matching keyboard keys, so the menu and the game treat both the same. */
export function createGamepad({ pads, press, release, click, menuOpen }) {
  let held = new Set();
  return () => {
    const pad = [...pads()].find((candidate) => candidate?.connected && candidate.mapping === 'standard');
    const now = new Set(Object.keys(BUTTON_KEYS).filter((button) => pad?.buttons[button]?.pressed));
    held.forEach((button) => { if (!now.has(button)) release(BUTTON_KEYS[button]); });
    const before = held;
    held = now;
    now.forEach((button) => {
      if (before.has(button)) return;
      if (button === '0' && menuOpen()) click();
      else press(BUTTON_KEYS[button]);
    });
    if (!pad) return REST;
    return {
      steer: -withoutDrift(pad.axes[0]) || 0,
      throttle: withoutDrift(pad.buttons[7].value - pad.buttons[6].value) || 0,
    };
  };
}

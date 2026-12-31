const DEAD_ZONE = 0.15;
const REST = { steer: 0, throttle: 0 };
// Button numbers follow the "standard" gamepad layout; names in comments are for an Xbox pad.
const BUTTON_KEYS = {
  0: 'Space', // A
  1: 'KeyH', // B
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

const BUTTON_CODES = Object.keys(BUTTON_KEYS);

/** Buttons act as the matching keyboard keys, so the menu and the game treat both the same. */
export function createGamepad({ pads, press, release, click, menuOpen }) {
  let held = new Set();
  let next = new Set();
  const stick = { steer: 0, throttle: 0 };
  return () => {
    const list = pads();
    let pad = null;
    for (let i = 0; i < list.length; i++) {
      const candidate = list[i];
      if (candidate?.connected && candidate.mapping === 'standard') {
        pad = candidate;
        break;
      }
    }
    if (!pad && held.size === 0) return REST;
    next.clear();
    if (pad) {
      const buttons = pad.buttons;
      for (let i = 0; i < BUTTON_CODES.length; i++) {
        const button = BUTTON_CODES[i];
        if (buttons[button]?.pressed) next.add(button);
      }
    }
    if (held.size > 0) {
      for (const button of held) {
        if (!next.has(button)) release(BUTTON_KEYS[button]);
      }
    }
    if (next.size > 0) {
      for (const button of next) {
        if (held.has(button)) continue;
        if (button === '0' && menuOpen()) click();
        else press(BUTTON_KEYS[button]);
      }
    }
    const prev = held;
    held = next;
    next = prev;
    if (!pad) return REST;
    stick.steer = -withoutDrift(pad.axes[0]) || 0;
    stick.throttle = withoutDrift(pad.buttons[7].value - pad.buttons[6].value) || 0;
    return stick;
  };
}

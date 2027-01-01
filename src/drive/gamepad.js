const DEAD_ZONE = 0.15;
const TILTED = 0.5;
const REPEAT_AFTER = 400;
const REPEAT_EVERY = 130;
const AXES = { steer: 0, throttle: 0, moveX: 0, moveY: 0, lookX: 0, lookY: 0 };
const ARROWS = { 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' };
const ALWAYS = { 8: 'KeyM', 9: 'KeyP', ...ARROWS }; // View, Menu, D-pad
// Button numbers follow the "standard" gamepad layout: 0 to 3 are A, B, X and Y on an Xbox pad, 4 and 5 are LB and RB.
const BUTTONS = {
  drive: { ...ALWAYS, 0: 'Space', 1: 'KeyH', 2: 'KeyE', 3: 'KeyC', 4: 'KeyR', 5: 'KeyF' },
  map: { ...ALWAYS, 0: 'setWaypoint', 1: 'Escape', 2: 'fastTravel', 3: 'clearWaypoint' },
  menu: { ...ARROWS, 0: 'choose', 1: 'KeyP', 9: 'KeyP' },
};
const BUTTON_NUMBERS = Object.keys(BUTTONS.drive);

export const withoutDrift = (value = 0) => (
  Math.abs(value) < DEAD_ZONE ? 0 : Math.sign(value) * Math.min(1, (Math.abs(value) - DEAD_ZONE) / (1 - DEAD_ZONE))
);

const isStandard = (pad) => Boolean(pad?.connected && pad.mapping === 'standard');

function tiltOf([x, y]) {
  if (Math.max(Math.abs(x), Math.abs(y)) < TILTED) return null;
  if (Math.abs(x) > Math.abs(y)) return x < 0 ? 'ArrowLeft' : 'ArrowRight';
  return y < 0 ? 'ArrowUp' : 'ArrowDown';
}

/**
 * Buttons act as the matching keyboard keys, or as one of the named `actions`.
 * `mode` says whether the player is in the 'drive', 'map' or 'menu'.
 */
export function createGamepad({ pads, press, release, actions, mode, onUse = () => {}, now = () => performance.now() }) {
  const held = new Map();
  const axes = { ...AXES };
  let pad = null;
  let direction = null;
  let repeatAt = 0;

  function findPad() {
    const list = pads();
    for (let i = 0; i < list.length; i++) if (isStandard(list[i])) return list[i];
    return null;
  }

  function readButtons(where) {
    for (let i = 0; i < BUTTON_NUMBERS.length; i++) {
      const button = BUTTON_NUMBERS[i];
      const isDown = Boolean(pad?.buttons[button]?.pressed);
      if (isDown === held.has(button)) continue;
      if (!isDown) {
        const key = held.get(button);
        held.delete(button);
        if (key && !actions[key]) release(key);
        continue;
      }
      onUse();
      const key = BUTTONS[where][button];
      held.set(button, key);
      if (actions[key]) actions[key]();
      else if (key) press(key);
    }
  }

  function moveThroughMenu(where) {
    const pressed = Object.keys(ARROWS).find((button) => pad?.buttons[button]?.pressed);
    const tilt = pad && where === 'menu' ? tiltOf(pad.axes) : null;
    const wanted = where === 'menu' ? ARROWS[pressed] ?? tilt : null;
    if (wanted !== direction) {
      direction = wanted;
      repeatAt = now() + REPEAT_AFTER;
      if (wanted && !pressed) press(wanted);
    } else if (wanted && now() >= repeatAt) {
      repeatAt = now() + REPEAT_EVERY;
      press(wanted);
    }
  }

  function readAxes() {
    axes.moveX = withoutDrift(pad.axes[0]);
    axes.moveY = withoutDrift(pad.axes[1]);
    axes.lookX = withoutDrift(pad.axes[2]);
    axes.lookY = withoutDrift(pad.axes[3]);
    axes.steer = -axes.moveX || 0;
    axes.throttle = withoutDrift(pad.buttons[7].value - pad.buttons[6].value) || 0;
    if (axes.moveX || axes.moveY || axes.lookX || axes.lookY || axes.throttle) onUse();
    return axes;
  }

  return {
    read() {
      pad = findPad();
      if (!pad && held.size === 0 && !direction) return AXES;
      const where = mode();
      readButtons(where);
      moveThroughMenu(where);
      return pad ? readAxes() : AXES;
    },
    rumble(strength) {
      pad?.vibrationActuator?.playEffect?.('dual-rumble', {
        duration: 120 + 200 * strength, strongMagnitude: strength, weakMagnitude: strength * 0.6,
      })?.catch(() => {});
    },
  };
}

/** Tells the player when a pad comes or goes, and switches the on-screen hints between pad and keyboard. */
export function createPadHints(root, notify) {
  let isShown = false;
  const show = (shown) => {
    if (shown === isShown) return;
    isShown = shown;
    root.classList.toggle('using-pad', shown);
  };
  window.addEventListener('gamepadconnected', ({ gamepad }) => {
    notify(isStandard(gamepad) ? 'Controller connected' : 'This browser does not know this controller, so it will not work');
  });
  window.addEventListener('gamepaddisconnected', () => {
    show(false);
    notify('Controller disconnected');
  });
  for (const type of ['keydown', 'pointermove', 'pointerdown']) {
    window.addEventListener(type, ({ isTrusted }) => { if (isTrusted) show(false); }, true);
  }
  return { use: () => show(true), isShown: () => isShown };
}

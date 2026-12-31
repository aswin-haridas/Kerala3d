import assert from 'node:assert/strict';
import test from 'node:test';
import { createGamepad, withoutDrift } from './gamepad.js';

const padWith = (pressed = [], axis = 0, triggers = [0, 0]) => ({
  connected: true,
  mapping: 'standard',
  axes: [axis, 0],
  buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i), value: i === 6 ? triggers[0] : i === 7 ? triggers[1] : 0 })),
});

function connect(menuOpen = false) {
  let pads = [null];
  const log = [];
  const read = createGamepad({
    pads: () => pads,
    press: (key) => log.push(`+${key}`),
    release: (key) => log.push(`-${key}`),
    click: () => log.push('click'),
    menuOpen: () => menuOpen,
  });
  return { log, read: (pad) => { pads = [pad]; return read(); } };
}

test('a held button presses its key once and lets go once, even when unplugged', () => {
  const { log, read } = connect();
  read(padWith([0]));
  read(padWith([0]));
  read(null);
  assert.deepEqual(log, ['+Space', '-Space']);
});

test('the A button chooses in the menu instead of braking', () => {
  const { log, read } = connect(true);
  read(padWith([0]));
  assert.deepEqual(log, ['click']);
});

test('a resting stick does not steer, and left on the stick steers left', () => {
  assert.equal(withoutDrift(0.1), 0);
  const { read } = connect();
  assert.deepEqual(read(padWith([], -1, [0, 1])), { steer: 1, throttle: 1 });
  assert.deepEqual(read(null), { steer: 0, throttle: 0 });
});

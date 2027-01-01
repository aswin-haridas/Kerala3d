import assert from 'node:assert/strict';
import test from 'node:test';
import { createGamepad, withoutDrift } from './gamepad.js';

const padWith = (pressed = [], axes = [], triggers = [0, 0]) => ({
  connected: true,
  mapping: 'standard',
  axes: [0, 1, 2, 3].map((i) => axes[i] ?? 0),
  buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i), value: i === 6 ? triggers[0] : i === 7 ? triggers[1] : 0 })),
});

function connect(where = 'drive') {
  const log = [];
  const at = { where, time: 0, pad: null };
  const act = (name) => [name, () => log.push(name)];
  const gamepad = createGamepad({
    pads: () => [null, at.pad],
    press: (key) => log.push(`+${key}`),
    release: (key) => log.push(`-${key}`),
    actions: Object.fromEntries(['choose', 'setWaypoint', 'fastTravel', 'clearWaypoint'].map(act)),
    mode: () => at.where,
    now: () => at.time,
  });
  return { log, at, rumble: gamepad.rumble, read: (pad) => { at.pad = pad; return gamepad.read(); } };
}

test('a held button presses its key once and lets go once, even when unplugged', () => {
  const { log, read } = connect();
  read(padWith([0]));
  read(padWith([0]));
  read(null);
  assert.deepEqual(log, ['+Space', '-Space']);
});

test('A chooses and B goes back in the menu', () => {
  const { log, read } = connect('menu');
  read(padWith([0]));
  read(padWith());
  read(padWith([1]));
  assert.deepEqual(log, ['choose', '+KeyP']);
});

test('the face buttons work the map while it is open', () => {
  const { log, read } = connect('map');
  for (const button of [0, 2, 3, 1]) {
    read(padWith([button]));
    read(padWith());
  }
  assert.deepEqual(log, ['setWaypoint', 'fastTravel', 'clearWaypoint', '+Escape', '-Escape']);
});

test('a button held while the menu closes does not act again, and lets go of the key it pressed', () => {
  const { log, at, read } = connect('menu');
  read(padWith([0, 1]));
  at.where = 'drive';
  read(padWith([0, 1]));
  read(padWith());
  assert.deepEqual(log, ['choose', '+KeyP', '-KeyP']);
});

test('the left stick and D-pad move through the menu, and repeat while held', () => {
  for (const pad of [padWith([], [0, 1]), padWith([13])]) {
    const { log, at, read } = connect('menu');
    read(pad);
    at.time = 300;
    read(pad);
    assert.deepEqual(log, ['+ArrowDown']);
    at.time = 400;
    read(pad);
    assert.deepEqual(log, ['+ArrowDown', '+ArrowDown']);
  }
});

test('the left stick presses no keys while driving', () => {
  const { log, read } = connect();
  read(padWith([], [1, 1]));
  assert.deepEqual(log, []);
});

test('a resting stick does nothing, and left on the stick steers left', () => {
  assert.equal(withoutDrift(0.1), 0);
  const { read } = connect();
  const { steer, throttle, lookX, lookY } = read(padWith([], [-1, 0, 1, 0.1], [0, 1]));
  assert.deepEqual([steer, throttle, lookX, lookY], [1, 1, 1, 0]);
  assert.ok(Object.values(read(null)).every((value) => value === 0));
});

test('rumble is skipped without a pad that can do it', () => {
  const { read, rumble } = connect();
  rumble(1);
  read(padWith());
  rumble(1);
  const effects = [];
  read({ ...padWith(), vibrationActuator: { playEffect: (kind, { strongMagnitude }) => { effects.push([kind, strongMagnitude]); return Promise.resolve(); } } });
  rumble(0.5);
  assert.deepEqual(effects, [['dual-rumble', 0.5]]);
});

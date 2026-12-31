import { float, floor, Fn, fract, instancedArray, instanceIndex, int, mix, mod, sin, uniform, vec2 } from 'three/tsl';
import { createClock, everyFrame } from './simulate.js';

const CELLS = 32;
const CELL_METRES = 8;
const STIFFNESS = 5;
const DAMPING = 2.2;
const WAVE = (Math.PI * 2) / CELLS;

const gusts = instancedArray(new Float32Array(CELLS * CELLS * 2), 'vec2').setPBO(true);
const now = uniform(0);
const passed = uniform(0);
const strength = uniform(1);

const gustiness = (cell) => {
  const broad = sin(cell.x.mul(2 * WAVE).add(cell.y.mul(WAVE)).sub(now.mul(0.8)));
  const crossing = sin(cell.x.mul(3 * WAVE).sub(cell.y.mul(4 * WAVE)).sub(now.mul(1.7)));
  const small = sin(cell.x.mul(7 * WAVE).add(cell.y.mul(5 * WAVE)).sub(now.mul(2.9)));
  return broad.mul(0.3).add(crossing.mul(0.22)).add(small.mul(0.14)).add(1);
};

const blow = Fn(() => {
  const gust = gusts.element(instanceIndex);
  const index = float(instanceIndex);
  const cell = vec2(mod(index, CELLS), floor(index.div(CELLS)));
  const [bend, speed] = [gust.x.toVar(), gust.y.toVar()];
  speed.addAssign(gustiness(cell).mul(strength).sub(bend).mul(STIFFNESS).sub(speed.mul(DAMPING)).mul(passed));
  gust.assign(vec2(bend.add(speed.mul(passed)), speed));
})().compute(CELLS * CELLS);

const bendOf = (cell) => {
  const wrapped = mod(cell, CELLS);
  return gusts.element(int(wrapped.y).mul(CELLS).add(int(wrapped.x))).x;
};

export function windAt(spot) {
  const at = spot.div(CELL_METRES).toVar();
  const cell = floor(at).toVar();
  const part = fract(at).toVar();
  return mix(
    mix(bendOf(cell), bendOf(cell.add(vec2(1, 0))), part.x),
    mix(bendOf(cell.add(vec2(0, 1))), bendOf(cell.add(vec2(1, 1))), part.x),
    part.y,
  );
}

let isBlowing = false;
export function blowFrom({ time, wind }) {
  if (isBlowing) return;
  isBlowing = true;
  const clock = createClock(0.05);
  everyFrame((renderer) => {
    now.value = time.value;
    passed.value = clock(time.value);
    strength.value = wind.value;
    renderer.compute(blow);
  });
}

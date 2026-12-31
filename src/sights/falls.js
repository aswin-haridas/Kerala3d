import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from '../geometry/shapes.js';

const PAST = 62; // metres the cliff runs on past the water, matching scripts/build-heights.py
const BACK = 105; // metres the rock runs back under the river above
const BURIED = 9;
const POOL = 30;
const POOL_RISE = 1.5; // over the uneven ground of the valley floor

const wave = (a, b) => Math.sin(a * 0.21 + b * 0.13) * 0.5 + Math.sin(a * 0.47 - b * 0.29 + 2) * 0.3 + Math.sin(a * 1.13 + b * 0.83 + 5) * 0.2;

/** How far out the rock stands at a share of the way down: straight for one leap, ledges for many. */
export function ledge({ height, steps }, share) {
  if (steps === 1) return share * share * 3;
  const step = Math.min(steps - 1, Math.floor(share * steps));
  const within = share * steps - step;
  const run = Math.min(14, (height / steps) * 0.55);
  return (step + THREE.MathUtils.smoothstep(within, 0.72, 1)) * run;
}

/** Cliff, river, falling water and pool, along x with the water falling towards +z, from the lip at height 0. */
export function buildFall(fall) {
  const { width, height } = fall;
  const half = width / 2;
  const random = createRandom(Math.round(fall.x));
  const foot = -height * 0.93;
  const [rock, moss, wet] = ['#77706a', '#5d6b3c', '#3c3a38'].map((color) => new THREE.Color(color));
  const shade = new THREE.Color();
  const position = [];
  const colors = [];

  // The cliff bends forward at its ends, as the river has cut back into it, and is notched where the water runs.
  const bend = (x) => Math.max(0, Math.abs(x) - half) ** 1.5 * 0.055;
  const brim = (x) => (Math.abs(x) < half ? 0 : Math.min(5, (Math.abs(x) - half) * 0.35)) + wave(x, 3) * 0.7;
  const front = (x, share) => {
    const y = brim(x) + (foot - BURIED - brim(x)) * share;
    const depth = Math.min(1, Math.max(0, y / foot));
    return [x, y, ledge(fall, depth) + bend(x) + wave(x, y) * 2.2 * Math.min(1, share * 6)];
  };
  const back = (x, share) => [x, brim(x) * (1 - share) + share * 0.4 + wave(x, share * 80) * 0.5 - (Math.abs(x) < half ? 0.3 : 0), -share * BACK + bend(x) * (1 - share)];
  const paint = ([x, y, z], isTop) => {
    const damp = THREE.MathUtils.clamp(1 - (Math.abs(x) - half) / 9, 0, 1);
    shade.copy(rock).lerp(moss, isTop ? 0.75 - damp * 0.6 : THREE.MathUtils.clamp(0.35 + wave(x * 2, y * 3) * 0.6, 0, 0.7)).lerp(wet, damp * 0.75);
    const grain = 0.86 + 0.22 * (wave(x * 5, y * 7 + z) + 0.5);
    colors.push(shade.r * grain, shade.g * grain, shade.b * grain);
  };
  const columns = Math.ceil((width + PAST * 2) / 3.2);
  const at = (i) => -half - PAST + ((width + PAST * 2) * i) / columns;
  const sheet = (surface, rows, isTop) => {
    for (let i = 0; i < columns; i++) for (let j = 0; j < rows; j++) {
      const [a, b, c, d] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([m, n]) => surface(at(m), n / rows));
      for (const corner of isTop ? [a, b, c, a, c, d] : [a, d, c, a, c, b]) {
        position.push(...corner);
        paint(corner, isTop);
      }
    }
  };
  sheet(front, Math.ceil(Math.max(8, height / 2.4)), false);
  sheet(back, 14, true);
  for (let i = 0; i < 46; i++) { // boulders below and along the brink
    const isBelow = i < 34;
    const x = (random() - 0.5) * (isBelow ? width + 46 : width);
    const size = 0.8 + random() ** 2 * (isBelow ? 4.6 : 1.5);
    const stone = new THREE.IcosahedronGeometry(size, 1).toNonIndexed();
    const out = isBelow ? ledge(fall, 1) + 5 + random() * POOL + bend(x) : -2 - random() * 24;
    const { array } = stone.attributes.position;
    for (let k = 0; k < array.length; k += 3) {
      const rough = 1 + wave(array[k] * 9 + i, array[k + 1] * 9 + array[k + 2] * 5) * 0.25;
      const corner = [x + array[k] * rough, (isBelow ? foot + 1 : -0.2) + array[k + 1] * rough * 0.7, out + array[k + 2] * rough];
      position.push(...corner);
      paint(corner, false);
    }
  }
  const cliff = new THREE.BufferGeometry();
  cliff.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  cliff.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  cliff.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: position.length / 3 }, (_, i) => [(position[i * 3] + position[i * 3 + 2] * 0.6) / 14, (position[i * 3 + 1] + position[i * 3 + 2] * 0.5) / 14]).flat(), 2));

  // The water comes down in broken curtains, some thick and some thin.
  const curtains = [];
  const strands = Math.max(2, Math.round(width / 7));
  for (let layer = 0; layer < 2; layer++) {
    const spots = [];
    const uv = [];
    const faces = [];
    for (let n = 0; n < strands; n++) {
      const slot = width / strands;
      const middle = -half + (n + 0.5) * slot + (random() - 0.5) * slot * 0.4;
      // Rock shows between a few heavy streams and many thin ones.
      const wide = slot * (random() < 0.4 ? 0.85 + random() * 0.55 : 0.16 + random() * 0.4);
      const rows = Math.max(10, Math.ceil(height / 2));
      const start = random();
      for (let row = 0; row <= rows; row++) {
        const share = row / rows;
        const spread = 1 + share * 0.35;
        const leap = fall.steps === 1 ? Math.sqrt(share) * Math.min(5, height * 0.12) : 0;
        for (const side of [0, 0.5, 1]) {
          const x = middle + (side - 0.5) * wide * spread;
          const swell = side === 0.5 ? 0.7 : 0;
          spots.push(x, 0.35 + (foot - 0.35) * share, ledge(fall, share) + leap + 1.9 + swell + layer * 0.5);
          uv.push(start + side * (wide / 11), -share * (height / 22) + start);
        }
        if (row) {
          const base = spots.length / 3 - 6;
          for (const k of [0, 1]) faces.push(base + k, base + k + 3, base + k + 4, base + k, base + k + 4, base + k + 1);
        }
      }
    }
    const curtain = new THREE.BufferGeometry();
    curtain.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
    curtain.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    curtain.setIndex(faces);
    curtain.computeVertexNormals();
    curtains.push(curtain);
  }

  const river = new THREE.PlaneGeometry(width * 0.92, BACK - 4, 4, 12).rotateX(-Math.PI / 2).translate(0, 0.3, -(BACK - 4) / 2 + 2);
  const pool = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2).scale(half + 20, 1, POOL * 1.15).translate(0, foot + POOL_RISE, ledge(fall, 1) + POOL * 0.95);
  const mist = Array.from({ length: Math.min(20, 6 + Math.round(width / 7)) }, () => ({
    x: (random() - 0.5) * width, y: foot + 2 + random() * height * 0.16, z: ledge(fall, 1) + 4 + random() * 7, size: 9 + random() * 10 + height * 0.14, phase: random() * 6,
  }));
  return { cliff: toCreasedNormals(cliff, 0.7), curtains, river, pool, mist };
}

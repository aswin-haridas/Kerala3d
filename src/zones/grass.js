import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from '../geometry/shapes.js';

export const GRASS_TILE = 72; // the field repeats every 72 m and always surrounds the camera
export const REACH = GRASS_TILE * 0.49;
const CELLS = 12;
const CELL = GRASS_TILE / CELLS;
const CELL_RADIUS = CELL * Math.SQRT1_2;
export const NEAR = 14; // beyond this, tufts change one by one to the light version
export const NEAR_BLEND = 4;
export const THIN_FROM = NEAR + NEAR_BLEND; // from here to REACH the field thins out
const SEED_HEAD = 2; // a `tip` of 2 marks the seeds on old grass

function createBlades() {
  const positions = [];
  const tips = [];
  const feet = [];
  const triangle = (foot, corners) => corners.forEach(([x, y, z, tip]) => {
    positions.push(x, y, z);
    tips.push(tip);
    feet.push(...foot);
  });
  const sides = (foot, angle, along, height, halfWidth, tip) => [-1, 1].map((side) => [
    foot[0] + Math.cos(angle) * along - Math.sin(angle) * halfWidth * side, height, foot[1] + Math.sin(angle) * along + Math.cos(angle) * halfWidth * side, tip,
  ]);
  return {
    straight(foot, angle, height, halfWidth, lean) {
      const top = [foot[0] + Math.cos(angle) * lean, height, foot[1] + Math.sin(angle) * lean, 1];
      triangle(foot, [...sides(foot, angle, 0, 0, halfWidth, 0), top]);
      return top;
    },
    arched(foot, angle, height, halfWidth, lean) {
      const [a, b] = sides(foot, angle, 0, 0, halfWidth, 0);
      const [c, d] = sides(foot, angle, lean * 0.36, height * 0.56, halfWidth * 0.62, 0.55);
      triangle(foot, [a, b, c]);
      triangle(foot, [b, d, c]);
      triangle(foot, [c, d, [foot[0] + Math.cos(angle) * lean, height, foot[1] + Math.sin(angle) * lean, 1]]);
    },
    seeds(foot, [x, y, z]) {
      for (const [dx, dz] of [[0.011, 0], [0, 0.011]]) {
        triangle(foot, [[x - dx, y - 0.12, z - dz, SEED_HEAD], [x + dx, y - 0.12, z + dz, SEED_HEAD], [x, y + 0.06, z, SEED_HEAD]]);
      }
    },
    geometry() {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      geometry.setAttribute('tip', new THREE.Float32BufferAttribute(tips, 1));
      geometry.setAttribute('foot', new THREE.Float32BufferAttribute(feet, 2));
      return mergeVertices(geometry);
    },
  };
}

function tuft(seed, { arched, straight = 0, stalks = 0, tall, wide }) {
  const blades = createBlades();
  const random = createRandom(seed);
  const around = (i, count) => {
    const turn = (i / count) * Math.PI * 2 + (random() - 0.5) * 0.7;
    const out = 0.06 + random() * 0.22;
    return { foot: [Math.cos(turn) * out, Math.sin(turn) * out], angle: turn + (random() - 0.5) * 0.55 };
  };
  for (let i = 0; i < arched; i++) {
    const { foot, angle } = around(i, arched);
    blades.arched(foot, angle, (0.52 + random() * 0.48) * tall, (0.042 + random() * 0.018) * wide, 0.18 + random() * 0.22);
  }
  for (let i = 0; i < straight; i++) {
    const { foot, angle } = around(i, straight);
    blades.straight(foot, angle, (0.78 + random() * 0.44) * tall, (0.026 + random() * 0.01) * wide, 0.14 + random() * 0.16);
  }
  for (let i = 0; i < stalks; i++) {
    const { foot, angle } = around(i, stalks);
    blades.seeds(foot, blades.straight(foot, angle, 1.0 + random() * 0.25, 0.012, 0.12 + random() * 0.12));
  }
  return blades.geometry();
}

/** How each age of grass looks close up, and how common it is. */
export const AGES = [
  { name: 'young', share: 0.3, shape: () => tuft(127, { arched: 2, straight: 5, tall: 0.66, wide: 1.15 }) },
  { name: 'healthy', share: 0.5, shape: () => tuft(313, { arched: 5, straight: 2, tall: 1, wide: 1 }) },
  { name: 'old', share: 0.2, shape: () => tuft(541, { arched: 4, straight: 1, stalks: 2, tall: 1.05, wide: 0.9 }) },
];
/** Every age far away: one triangle a blade, a little wider so that the field stays as full. */
export const farTuft = () => tuft(313, { arched: 0, straight: 5, tall: 0.86, wide: 2.1 });

/** Scatters plants over the tile, sorted into squares so that whole squares can be skipped. */
export function scatter(count, seed, shares = [1]) {
  const random = createRandom(seed);
  const cells = Array.from({ length: CELLS * CELLS }, (_, i) => ({
    x: ((i % CELLS) + 0.5) * CELL, z: (Math.floor(i / CELLS) + 0.5) * CELL, ages: shares.map(() => []),
  }));
  for (let i = 0; i < count; i++) {
    const [x, z, turn] = [random() * GRASS_TILE, random() * GRASS_TILE, random() * Math.PI * 2];
    let pick = random();
    const age = Math.max(0, shares.findIndex((share) => (pick -= share) < 0));
    cells[Math.floor(z / CELL) * CELLS + Math.floor(x / CELL)].ages[age].push(x, z, turn, age);
  }
  return cells;
}

const wrap = (value) => THREE.MathUtils.euclideanModulo(value, GRASS_TILE) - GRASS_TILE / 2;

/** Is any of this square in view of a camera at x, z that looks along facing (null when it looks straight down)? */
export function seesCell(cell, x, z, facing) {
  const dx = wrap(cell.x - x);
  const dz = wrap(cell.z - z);
  const distance = Math.hypot(dx, dz);
  if (distance - CELL_RADIUS > REACH) return null;
  const onSeam = Math.max(Math.abs(dx), Math.abs(dz)) > GRASS_TILE / 2 - CELL / 2; // partly on the far side of the tile
  const ahead = !facing || onSeam || dx * facing.x + dz * facing.z > (distance - CELL_RADIUS) * 0.45 - 4 - CELL_RADIUS;
  return ahead ? { near: distance - CELL_RADIUS < NEAR + NEAR_BLEND, far: onSeam || distance + CELL_RADIUS > NEAR } : null;
}

function createPatch(shape, material, most) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = shape.index;
  Object.assign(geometry.attributes, shape.attributes);
  const spots = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('spot', spots);
  geometry.instanceCount = 0;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return {
    mesh,
    fill(lists) {
      let at = 0;
      for (const list of lists) {
        spots.array.set(list, at);
        at += list.length;
      }
      geometry.instanceCount = at / 4;
      mesh.visible = at > 0;
      spots.clearUpdateRanges();
      spots.addUpdateRange(0, at);
      spots.needsUpdate = true;
    },
  };
}

/** A field of plants that only sends the graphics card the squares in view. Each age has its own shape nearby. */
export function createField({ count, seed, ages, nearMaterial, farShape, farMaterial }) {
  const cells = scatter(count, seed, ages.map(({ share }) => share));
  for (const cell of cells) cell.ages = cell.ages.map((list) => new Float32Array(list));
  const totals = ages.map((_, age) => cells.reduce((sum, cell) => sum + cell.ages[age].length / 4, 0));
  const near = ages.map(({ shape }, age) => createPatch(shape(), nearMaterial, totals[age]));
  const far = farShape && createPatch(farShape, farMaterial, count);
  let shown = '';
  return {
    meshes: [...near, far].filter(Boolean).map(({ mesh }) => mesh),
    update(x, z, facing) {
      const close = [];
      const distant = [];
      let key = '';
      for (const cell of cells) {
        const seen = seesCell(cell, x, z, facing);
        const isClose = seen && (seen.near || !far);
        const isDistant = seen && far && seen.far;
        key += (isClose ? 1 : 0) + (isDistant ? 2 : 0);
        if (isClose) close.push(cell);
        if (isDistant) distant.push(cell);
      }
      if (key === shown) return;
      shown = key;
      near.forEach((patch, age) => patch.fill(close.map((cell) => cell.ages[age])));
      far?.fill(distant.flatMap((cell) => cell.ages));
    },
  };
}

const TRACK_PIXELS = 360;
const TRACK_SCALE = TRACK_PIXELS / GRASS_TILE;
const TYRE = 0.3;
const LONGEST_STEP = 6; // a bigger jump than this is a teleport, not driving

/** Tells apart two places that share a spot in the repeating tile. */
export const tileName = (x, z) => THREE.MathUtils.euclideanModulo(Math.floor(x / GRASS_TILE), 64) * 64 + THREE.MathUtils.euclideanModulo(Math.floor(z / GRASS_TILE), 64);

/** Remembers when and which way the wheels last rolled over each bit of ground. */
export function createTracks() {
  const data = new Float32Array(TRACK_PIXELS * TRACK_PIXELS * 4).fill(-1e5);
  const texture = new THREE.DataTexture(data, TRACK_PIXELS, TRACK_PIXELS, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  const rows = new Set(); // changed since the last upload
  let uploaded = false; // the first upload has to be the whole picture
  texture.onUpdate = () => {
    uploaded = true;
    rows.clear();
  };
  let last = null;

  function press(x, z, time, dx, dz) {
    const reach = Math.ceil(TYRE * TRACK_SCALE);
    const [column, row] = [Math.floor(x * TRACK_SCALE), Math.floor(z * TRACK_SCALE)];
    for (let j = row - reach; j <= row + reach; j++) {
      for (let i = column - reach; i <= column + reach; i++) {
        const [px, pz] = [(i + 0.5) / TRACK_SCALE, (j + 0.5) / TRACK_SCALE];
        if (Math.hypot(px - x, pz - z) > TYRE) continue;
        const line = THREE.MathUtils.euclideanModulo(j, TRACK_PIXELS);
        const slot = (line * TRACK_PIXELS + THREE.MathUtils.euclideanModulo(i, TRACK_PIXELS)) * 4;
        data.set([time, tileName(px, pz), dx, dz], slot);
        rows.add(line);
      }
    }
  }

  return {
    texture,
    /** wheels are [across, along] in metres from the middle of the vehicle. */
    roll({ x, z, heading }, wheels, time) {
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      const from = last;
      const moved = from ? Math.hypot(x - from.x, z - from.z) : Infinity;
      if (moved < 0.05) return;
      last = { x, z };
      if (moved > LONGEST_STEP) return;
      const steps = Math.ceil(moved / TYRE);
      const [dx, dz] = [(x - from.x) / moved, (z - from.z) / moved];
      for (const [across, along] of wheels) {
        const [wx, wz] = [cos * across + sin * along, cos * along - sin * across];
        for (let i = 1; i <= steps; i++) press(from.x + (x - from.x) * (i / steps) + wx, from.z + (z - from.z) * (i / steps) + wz, time, dx, dz);
      }
      texture.clearUpdateRanges();
      if (uploaded) for (const line of rows) texture.addUpdateRange(line * TRACK_PIXELS * 4, TRACK_PIXELS * 4);
      texture.needsUpdate = true;
    },
  };
}

/** Thins the field blade by blade. Each blade goes in a pattern of dots, so that none of them blinks out. */
export const DISSOLVE = `
  varying float vKeep;
  float dissolve(float away, float blade) {
    return (1.0 - away - blade * 0.75) * 4.0;
  }
  float dots(vec2 pixel) {
    return fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
  }
`;

export const FOLD = `
  uniform sampler2D uTracks;
  uniform vec4 uCar; // x, z, and which way it points
  uniform vec2 uCarSize;
  float underBody(vec2 spot) {
    vec2 away = spot - uCar.xy;
    vec2 beside = abs(vec2(away.x * uCar.w - away.y * uCar.z, dot(away, uCar.zw))) - uCarSize;
    return 1.0 - smoothstep(-0.05, 0.3, max(beside.x, beside.y));
  }
  vec4 foldHere(vec2 spot) { // which way, how far down, and whether the vehicle is on top
    vec4 track = texelFetch(uTracks, ivec2(mod(floor(spot * ${TRACK_SCALE.toFixed(1)}), ${TRACK_PIXELS.toFixed(1)})), 0);
    vec2 tile = mod(floor(spot / ${GRASS_TILE.toFixed(1)}), 64.0);
    float pressed = abs(track.g - tile.x * 64.0 - tile.y) < 0.5 ? 1.0 - smoothstep(8.0, 40.0, uTime - track.r) : 0.0;
    float under = underBody(spot);
    return vec4(under > pressed ? uCar.zw : track.ba, max(under, pressed), under);
  }
`;

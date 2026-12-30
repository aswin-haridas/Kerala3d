import * as THREE from 'three';

const FLOOR = 3.2;
const WINDOW_BOTTOM = 1.1;
const WINDOW_TOP = 2.3;
const WINDOW_MARGIN = 0.8;
const WALL_GAP = 0.04;
const TRIM_HEIGHT = 0.35;
const TREES_PER_CELL = 500;
const ROADSIDE_SPACING = 28;
const HEX = /^#[0-9a-f]{6}$/i;

export const DEFAULT_STYLE = {
  walls: ['#f1e8d2', '#e7cfae', '#c9d8ce', '#e2dbd4'],
  roofs: ['#b07759', '#998b79'],
  trim: '#f3f0e8',
  trees: 2,
};

const isPalette = (colors, count) => Array.isArray(colors) && colors.length === count && colors.every((color) => HEX.test(color));

export const isAreaStyle = (style) => isPalette(style?.walls, 4)
  && isPalette(style.roofs, 2)
  && HEX.test(style.trim)
  && Number.isInteger(style.trees) && style.trees >= 0 && style.trees <= 3
  && Object.keys(style).length === 4;

const toColors = (list) => list.map((color) => new THREE.Color(color));
const WINDOW_COLOR = new THREE.Color(0x34434c);

export function createPalette(style = DEFAULT_STYLE) {
  return { walls: toColors(style.walls), roofs: toColors(style.roofs), trim: new THREE.Color(style.trim), window: WINDOW_COLOR };
}

const signedArea = (ring) => ring.reduce((sum, { x, y }, i) => {
  const next = ring[(i + 1) % ring.length];
  return sum + x * next.y - next.x * y;
}, 0);

export function addFacade(ring, base, height, palette, triangle) {
  const outward = Math.sign(signedArea(ring)) || 1;
  const floors = Math.max(1, Math.floor(height / FLOOR));
  ring.forEach(({ x, y: z }, i) => {
    const { x: u, y: v } = ring[(i + 1) % ring.length];
    const length = Math.hypot(u - x, v - z);
    if (length < 0.5) return;
    const alongX = (u - x) / length;
    const alongZ = (v - z) / length;
    const offX = alongZ * outward * WALL_GAP;
    const offZ = -alongX * outward * WALL_GAP;
    const band = (from, to, low, high, color) => {
      const a = [x + alongX * from + offX, low, z + alongZ * from + offZ];
      const b = [x + alongX * to + offX, low, z + alongZ * to + offZ];
      const c = [b[0], high, b[2]];
      const d = [a[0], high, a[2]];
      triangle(a, b, c, color);
      triangle(a, c, d, color);
    };
    band(0, length, base + height - TRIM_HEIGHT, base + height, palette.trim);
    if (length < WINDOW_MARGIN * 3) return;
    for (let floor = 0; floor < floors; floor++) {
      const level = base + floor * FLOOR;
      if (level + WINDOW_TOP > base + height - TRIM_HEIGHT) break;
      band(WINDOW_MARGIN, length - WINDOW_MARGIN, level + WINDOW_BOTTOM, level + WINDOW_TOP, palette.window);
    }
  });
}

const chance = (x, z) => {
  const value = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

function distanceToRoad(x, z, [ax, az, bx, bz, width]) {
  const dx = bx - ax;
  const dz = bz - az;
  const share = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - share * dx, z - az - share * dz) - width / 2;
}

function treeSpots(roads, corners) {
  const spots = corners.map(([x, z]) => [x + 3, z + 3]);
  for (const [x, z, u, v, width] of roads) {
    const length = Math.hypot(u - x, v - z);
    for (let along = ROADSIDE_SPACING * chance(x, z); along < length; along += ROADSIDE_SPACING) {
      const side = chance(x + along, z) < 0.5 ? -1 : 1;
      const away = (width / 2 + 3 + 6 * chance(z, x + along)) * side;
      spots.push([x + ((u - x) * along - (v - z) * away) / length, z + ((v - z) * along + (u - x) * away) / length]);
    }
  }
  return spots;
}

export function placeTrees(roads, corners, colliders, density) {
  if (!density) return [];
  const grid = new Map();
  const cell = (value) => Math.floor(value / 40);
  for (const road of roads) {
    const [x, z, u, v] = road;
    for (let i = cell(Math.min(x, u) - 12); i <= cell(Math.max(x, u) + 12); i++) {
      for (let j = cell(Math.min(z, v) - 12); j <= cell(Math.max(z, v) + 12); j++) {
        const key = `${i}_${j}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(road);
      }
    }
  }
  const trees = [];
  for (const [x, z] of treeSpots(roads, corners)) {
    if (trees.length === TREES_PER_CELL) break;
    if (chance(x, z) > density / 3) continue;
    if ((grid.get(`${cell(x)}_${cell(z)}`) ?? []).some((road) => distanceToRoad(x, z, road) < 2)) continue;
    if (colliders.blocks(x, z, 1.5)) continue;
    trees.push([x, z, 0.75 + chance(z, x) * 0.6]);
  }
  return trees;
}

function palmGeometry() {
  const positions = [];
  const colors = [];
  const bark = new THREE.Color(0x7d6a55);
  const leaf = new THREE.Color(0x4f7a35);
  const add = (points, color) => points.forEach((point) => {
    positions.push(...point);
    colors.push(color.r, color.g, color.b);
  });
  const top = 7;
  for (let i = 0; i < 4; i++) {
    const [a, b] = [i, i + 1].map((step) => (step * Math.PI) / 2);
    const at = (angle, radius, y) => [Math.cos(angle) * radius, y, Math.sin(angle) * radius];
    add([at(a, 0.2, 0), at(b, 0.13, top), at(b, 0.2, 0), at(a, 0.2, 0), at(a, 0.13, top), at(b, 0.13, top)], bark);
  }
  for (let i = 0; i < 9; i++) {
    const angle = (i * Math.PI * 2) / 9;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const at = (out, across, y) => [cos * out - sin * across, y, sin * out + cos * across];
    const middle = [at(1.6, -0.45, top + 0.7), at(1.6, 0.45, top + 0.7)];
    add([[0, top, 0], middle[1], middle[0]], leaf);
    add([middle[0], middle[1], at(3.4, 0, top - 0.9)], leaf);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const palm = palmGeometry();

export function palmMaterial(uTime) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float sway = pow(max(position.y, 0.0) / 7.0, 2.0);
        float phase = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.19;
        float frond = length(position.xz) * 0.09 * sin(uTime * 2.6 + phase + position.x * 1.3 + position.z);
        transformed.x += sway * 0.22 * sin(uTime * 1.1 + phase);
        transformed.y += frond * step(6.0, position.y);`);
  };
  return material;
}

export function buildTrees(trees, material, groundAt, originX, originZ) {
  if (!trees.length) return null;
  const mesh = new THREE.InstancedMesh(palm, material, trees.length);
  const pose = new THREE.Object3D();
  trees.forEach(([x, z, scale], i) => {
    pose.position.set(x - originX, groundAt(x, z), z - originZ);
    pose.rotation.y = chance(x, z) * Math.PI * 2;
    pose.scale.setScalar(scale);
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
  });
  mesh.computeBoundingSphere();
  return mesh;
}

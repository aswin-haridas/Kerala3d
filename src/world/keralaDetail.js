import * as THREE from 'three';
import { heightAt } from './mapData.js';
import { closestOnSegment, insidePolygon } from '../geometry/polyline.js';
import { nodes } from '../render/nodes.js';
import { drawAsLeaves } from '../render/leaves.js';
import { view } from '../render/viewDistance.js';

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
  const near = roadsNear(roads);
  const trees = [];
  for (const [x, z] of treeSpots(roads, corners)) {
    if (trees.length === TREES_PER_CELL) break;
    if (chance(x, z) > density / 3) continue;
    if (near(x, z).some((road) => distanceToRoad(x, z, road) < 2)) continue;
    if (colliders.blocks(x, z, 1.5)) continue;
    trees.push([x, z, 0.75 + chance(z, x) * 0.6]);
  }
  return trees;
}

const ROAD_BUCKET = 40;
/** Looks up the roads that pass within about 12 m of a point. */
export function roadsNear(roads) {
  const grid = new Map();
  const cell = (value) => Math.floor(value / ROAD_BUCKET);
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
  return (x, z) => grid.get(`${cell(x)}_${cell(z)}`) ?? [];
}

const PAVEMENT = 0.5;
const wallsOf = (rings) => rings.flatMap((ring) => ring.map((corner, i) => [corner, ring[(i + 1) % ring.length]]));

const turn = ([ax, az], [bx, bz], [x, z]) => (bx - ax) * (z - az) - (bz - az) * (x - ax);
const crosses = (a, b, c, d) => turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;

function wallToRoad([a, b], [x, z, u, v]) {
  const [start, end] = [[x, z], [u, v]];
  if (crosses(a, b, start, end)) return 0;
  return Math.min(
    closestOnSegment(...a, start, end).distance, closestOnSegment(...b, start, end).distance,
    closestOnSegment(...start, a, b).distance, closestOnSegment(...end, a, b).distance,
  );
}

/** Every road that could touch a building, given the lookup from roadsNear. */
export function roadsAround([ring], near) {
  const [[x0, x1], [z0, z1]] = [0, 1].map((axis) => ring.map((corner) => corner[axis])).map((values) => [Math.min(...values), Math.max(...values)]);
  const found = new Set();
  for (let x = x0; x < x1 + ROAD_BUCKET; x += ROAD_BUCKET) {
    for (let z = z0; z < z1 + ROAD_BUCKET; z += ROAD_BUCKET) near(Math.min(x, x1), Math.min(z, z1)).forEach((road) => found.add(road));
  }
  return [...found].filter(([x, z, u, v, width]) => {
    const reach = width / 2 + PAVEMENT;
    return Math.max(x, u) + reach > x0 && Math.min(x, u) - reach < x1 && Math.max(z, v) + reach > z0 && Math.min(z, v) - reach < z1;
  });
}

const TOUCHING = 1e-6;
/** Whether a building reaches within `pavement` of a road's tarmac. A road through a courtyard is fine. */
export const isOnRoad = (rings, road, pavement = 0) => (
  rings.filter((ring) => insidePolygon(road[0], road[1], ring)).length % 2 === 1
  || wallsOf(rings).some((wall) => wallToRoad(wall, road) < road[4] / 2 + pavement - TOUCHING)
);

const ringArea = (ring) => Math.abs(ring.reduce((sum, [x, z], i) => {
  const [u, v] = ring[(i + 1) % ring.length];
  return sum + (x - ring[0][0]) * (v - ring[0][1]) - (u - ring[0][0]) * (z - ring[0][1]);
}, 0)) / 2;
export const footprintArea = (rings) => rings.reduce((sum, ring, i) => sum + (i ? -1 : 1) * ringArea(ring), 0);

/** The part of a ring that lies at least `edge` along the direction (nx, nz). */
function cutRing(ring, nx, nz, edge) {
  const past = ([x, z]) => x * nx + z * nz - edge;
  return ring.flatMap((corner, i) => {
    const next = ring[(i + 1) % ring.length];
    const [here, there] = [past(corner), past(next)];
    const kept = here >= 0 ? [corner] : [];
    if (here * there < 0) kept.push(corner.map((value, axis) => value + ((next[axis] - value) * here) / (here - there)));
    return kept;
  });
}

function cutBack(rings, [x, z, u, v, width]) {
  const length = Math.hypot(u - x, v - z);
  const [dx, dz] = [(u - x) / length, (v - z) / length];
  return [[dz, -dx], [-dz, dx], [dx, dz], [-dx, -dz]].map(([nx, nz]) => {
    const edge = Math.max(x * nx + z * nz, u * nx + v * nz) + width / 2 + PAVEMENT;
    const [outer, ...holes] = rings.map((ring) => cutRing(ring, nx, nz, edge));
    return outer.length < 3 ? [] : [outer, ...holes.filter((ring) => ring.length > 2)];
  }).reduce((best, cut) => (footprintArea(cut) > footprintArea(best) ? cut : best));
}

/** A building's rings in metres: the outer wall, then any courtyards. */
export const ringsOf = (record) => record.slice(1)
  .map((flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2] / 10, flat[i * 2 + 1] / 10]));

/** Cuts a building back to the roadside wherever a road runs into it. Leaves nothing when the road covers it all. */
export const clearOutline = (outline, near) => roadsAround(outline, near)
  .reduce((rings, road) => (rings.length && isOnRoad(rings, road, PAVEMENT) ? cutBack(rings, road) : rings), outline);

const MARK_STEP = 1.5;
/** Splits a painted line into the runs that no other road crosses, as [from, to] in metres along it. */
export function clearRuns([x, z], [dx, dz], length, owner, near) {
  const crossed = (along) => {
    const [px, pz] = [x + dx * along, z + dz * along];
    return near(px, pz).some(([ax, az, bx, bz, width, other]) => {
      if (other === owner) return false;
      const size = Math.hypot(bx - ax, bz - az);
      const [ux, uz] = [(bx - ax) / size, (bz - az) / size];
      const ahead = (px - ax) * ux + (pz - az) * uz;
      return ahead > 0.3 && ahead < size - 0.3 && Math.abs((px - ax) * uz - (pz - az) * ux) < width / 2 + 0.1;
    });
  };
  const runs = [];
  const steps = Math.max(1, Math.ceil(length / MARK_STEP));
  for (let i = 0; i < steps; i++) {
    const [from, to] = [(length * i) / steps, (length * (i + 1)) / steps];
    if (crossed((from + to) / 2)) continue;
    if (runs.at(-1)?.[1] === from) runs.at(-1)[1] = to;
    else runs.push([from, to]);
  }
  return runs;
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

// Simple trees shrink to nothing inside this circle, where the leafy ones stand.
const LEAFY_RANGE = 150;
const leafyArea = { value: new THREE.Vector3(0, 0, 0) };
const LEAFY_MOST = 260;
const MOVE_BEFORE_REFRESH = 25;

function simpleMaterial(uTime, sway) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (nodes) return nodes.simpleTreeMaterial(material, { swaying: Boolean(sway), time: uTime, leafyArea });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uLeafyArea = leafyArea;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec3 uLeafyArea;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${sway}
        transformed *= step(uLeafyArea.z, distance((modelMatrix * instanceMatrix[3]).xz, uLeafyArea.xy));`);
  };
  material.customProgramCacheKey = () => `kerala-tree:${sway.length}`;
  return material;
}

const PALM_SWAY = `
        float sway = pow(max(position.y, 0.0) / 7.0, 2.0);
        float phase = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.19;
        float frond = length(position.xz) * 0.09 * sin(uTime * 2.6 + phase + position.x * 1.3 + position.z);
        transformed.x += sway * 0.22 * sin(uTime * 1.1 + phase);
        transformed.y += frond * step(6.0, position.y);`;

const kindOf = (x, z) => {
  const pick = chance(x + 5, z - 3);
  if (pick < 0.62) return 'palm';
  return pick < 0.8 ? 'mango' : 'jackfruit';
};

function plant(mesh, trees, groundAt, originX, originZ, tints) {
  const pose = new THREE.Object3D();
  const colour = new THREE.Color();
  const scales = mesh.userData.instanceScales ??= new Float32Array(mesh.instanceMatrix.count);
  trees.forEach(([x, z, scale], i) => {
    pose.position.set(x - originX, groundAt(x, z), z - originZ);
    pose.rotation.y = chance(x, z) * Math.PI * 2;
    pose.scale.setScalar(scale);
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
    scales[i] = scale;
    if (tints) mesh.setColorAt(i, colour.set(tints[Math.floor(chance(z, x + 7) * tints.length)]));
  });
}

export function buildTrees(trees, { palm: palmLook, broad = [] }, groundAt, originX, originZ) {
  const palms = trees.filter(([x, z]) => kindOf(x, z) === 'palm');
  const others = trees.filter(([x, z]) => kindOf(x, z) !== 'palm');
  return [[palm, palmLook, palms], ...broad.map(([geometry, look, tints]) => [geometry, look, others, tints])]
    .filter(([, , group]) => group.length)
    .map(([geometry, look, group, tints]) => {
      const mesh = new THREE.InstancedMesh(geometry, look, group.length);
      plant(mesh, group, groundAt, originX, originZ, tints);
      mesh.computeBoundingSphere();
      return mesh;
    });
}

export function createKeralaTrees(scene, species, uTime) {
  const broadLook = simpleMaterial(uTime, '');
  const looks = {
    palm: simpleMaterial(uTime, PALM_SWAY),
    broad: species.tree.far.map(([geometry, , tinted]) => [geometry, broadLook, tinted ? species.mango.tints : null]),
  };
  const pools = ['palm', 'mango', 'jackfruit'].map((kind) => ({
    kind,
    meshes: species[kind].near.map(([geometry, material, tinted]) => {
      const mesh = new THREE.InstancedMesh(geometry, material, LEAFY_MOST);
      mesh.castShadow = true;
      mesh.receiveShadow = !tinted;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.userData.tints = tinted ? species[kind].tints : null;
      scene.add(mesh);
      return drawAsLeaves(mesh);
    }),
  }));
  let hasLast = false;
  let lastX = 0;
  let lastZ = 0;
  let lastFx = 0;
  let lastFz = 0;
  const close = [];
  const entryPool = [];
  const byKind = { palm: [], mango: [], jackfruit: [] };

  function update(x, z, cells, changed, camera = null) {
    let cullBehind = false;
    let camX = x;
    let camZ = z;
    let fx = 0;
    let fz = 0;
    if (camera && !view.behind) {
      const e = camera.matrixWorld.elements;
      const rx = -e[8];
      const rz = -e[10];
      const len = Math.sqrt(rx * rx + rz * rz);
      if (len >= 0.25) {
        cullBehind = true;
        camX = camera.position.x;
        camZ = camera.position.z;
        fx = rx / len;
        fz = rz / len;
      }
    }
    if (hasLast && !changed) {
      const dx = x - lastX;
      const dz = z - lastZ;
      const moved = dx * dx + dz * dz >= MOVE_BEFORE_REFRESH * MOVE_BEFORE_REFRESH;
      const turned = cullBehind ? lastFx * fx + lastFz * fz < 0.85 : Math.abs(lastFx) + Math.abs(lastFz) > 0;
      if (!moved && !turned) return;
    }
    hasLast = true;
    lastX = x;
    lastZ = z;
    lastFx = cullBehind ? fx : 0;
    lastFz = cullBehind ? fz : 0;
    close.length = 0;
    let used = 0;
    const maxDistSq = LEAFY_RANGE * LEAFY_RANGE;
    for (const { spots } of cells.values()) {
      for (let i = 0; i < spots.length; i++) {
        const spot = spots[i];
        const sx = spot[0];
        const sz = spot[1];
        if (cullBehind && (sx - camX) * fx + (sz - camZ) * fz < -55) continue;
        const dx = sx - x;
        const dz = sz - z;
        const dSq = dx * dx + dz * dz;
        if (dSq < maxDistSq) {
          let entry = entryPool[used];
          if (!entry) {
            entry = { spot, distance: 0 };
            entryPool[used] = entry;
          } else {
            entry.spot = spot;
          }
          entry.distance = Math.sqrt(dSq);
          close.push(entry);
          used++;
        }
      }
    }
    close.sort((a, b) => a.distance - b.distance);
    leafyArea.value.set(x, z, close[LEAFY_MOST]?.distance ?? LEAFY_RANGE);
    const count = Math.min(close.length, LEAFY_MOST);
    byKind.palm.length = 0;
    byKind.mango.length = 0;
    byKind.jackfruit.length = 0;
    for (let i = 0; i < count; i++) {
      const spot = close[i].spot;
      byKind[kindOf(spot[0], spot[1])].push(spot);
    }
    for (let p = 0; p < pools.length; p++) {
      const { kind, meshes } = pools[p];
      const group = byKind[kind];
      for (let m = 0; m < meshes.length; m++) {
        const mesh = meshes[m];
        mesh.position.set(x, 0, z);
        mesh.count = group.length;
        mesh.visible = group.length > 0;
        plant(mesh, group, heightAt, x, z, mesh.userData.tints);
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }
  return { looks, update };
}

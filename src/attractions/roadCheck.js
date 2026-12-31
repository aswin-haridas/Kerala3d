// Used by the tests of the hand-built places: finds what stands on the roads that are really drawn.
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { localFrame } from '../render/batch.js';
import { buildCell, packKey } from '../world/kerala.js';
import { isOnRoad, roadsAround, roadsNear } from '../world/keralaDetail.js';

const CELL = 1040;
const [KERB, HEADROOM] = [0.6, 4.5];
const OVERLAP = 0.15;

/** The statewide roads drawn in a box of the world, as [x, z, u, v, width]. */
export function drawnRoads({ x0, x1, z0, z1 }) {
  const roads = [];
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
    for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const pack = new URL(`../../public/kerala/${packKey(i, j)}.bin`, import.meta.url);
      const records = existsSync(pack) && JSON.parse(gunzipSync(readFileSync(pack)))[`${i}_${j}`]?.filter(([width]) => width > 0);
      if (records?.length) roads.push(...buildCell(records).roads);
    }
  }
  return roads;
}

function* triangles(mesh) {
  const { index, attributes: { position } } = mesh.geometry;
  const [placed, instance] = [new THREE.Matrix4(), new THREE.Matrix4()];
  for (let copy = 0; copy < (mesh.isInstancedMesh ? mesh.count : 1); copy++) {
    placed.copy(mesh.matrixWorld);
    if (mesh.isInstancedMesh) placed.multiply(mesh.getMatrixAt(copy, instance) ?? instance);
    const corner = (i) => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(placed);
    for (let i = 0; i < (index ?? position).count; i += 3) yield [corner(i), corner(i + 1), corner(i + 2)];
  }
}

/** Where walls or colliders reach onto a road, below the height of a bus. */
export function standingOnRoads(root, colliders, roads) {
  const near = roadsNear(roads.map(([x, z, u, v, width]) => [x, z, u, v, width - OVERLAP * 2]));
  const onRoad = (ring) => roadsAround([ring], near).some((road) => isOnRoad([ring], road));
  const found = [];
  root.updateMatrixWorld(true);
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    for (const corners of triangles(mesh)) {
      const heights = corners.map(({ y }) => y);
      if (Math.max(...heights) < KERB || Math.min(...heights) > HEADROOM) continue;
      if (onRoad(corners.map(({ x, z }) => [x, z]))) found.push(`mesh at ${corners[0].toArray().map(Math.round)}`);
    }
  });
  for (const { x, z, hw, hd, r = 0 } of colliders) {
    const at = localFrame(x, z, r);
    if (onRoad([at(-hw, -hd), at(hw, -hd), at(hw, hd), at(-hw, hd)])) found.push(`collider at ${Math.round(x)},${Math.round(z)}`);
  }
  return found;
}

/** Every collider near the roads, from a place's own lookup. */
export function collidersAlong(roads, near) {
  const boxes = new Set();
  for (const [x, z, u, v] of roads) {
    const steps = Math.ceil(Math.hypot(u - x, v - z) / 3);
    for (let i = 0; i <= steps; i++) near(x + ((u - x) * i) / steps, z + ((v - z) * i) / steps).forEach((box) => boxes.add(box));
  }
  return boxes;
}

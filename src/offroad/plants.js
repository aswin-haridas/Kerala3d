import * as THREE from 'three';
import { createColliders } from '../geometry/grid.js';
import { hash } from '../geometry/shapes.js';
import { drawAsLeaves } from '../render/leaves.js';
import { view } from '../render/viewDistance.js';
import { boulderMaterial } from '../zones/wildGround.js';
import { landHeight, noise, sample } from './mountains.js';
import { inMountains } from './region.js';

const PATCH = 200;
const SPACING = 13;
const NEAR = 190; // leafy trees inside, simple shapes beyond
const BOULDER_VIEW = 700;
const GRASSLAND = 2000; // above this height the hills are mostly open grass
const BUILD_MS = 2;
const KINDS = ['tree', 'tree', 'jackfruit', 'mango'];

function boulderGeometry() {
  const geometry = new THREE.IcosahedronGeometry(1, 3);
  const { position } = geometry.attributes;
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    const bulge = 0.82 + 0.3 * noise(point.x * 1.1 + 5, point.y * 1.1 + point.z * 1.3) + 0.1 * noise(point.x * 3, point.z * 3 + point.y * 2);
    point.multiplyScalar(bulge);
    position.setXYZ(i, point.x, point.y * 0.72, point.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Where trees, bushes and boulders stand in one patch. Same answer every time, clear of roads and buildings. */
export function plantPatch(cx, cz, isBlocked = () => false) {
  const plants = [];
  const here = {};
  const steps = Math.floor(PATCH / SPACING);
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const [gx, gz] = [cx * PATCH + i * SPACING, cz * PATCH + j * SPACING];
      const x = gx + hash(gx, gz) * SPACING;
      const z = gz + hash(gz, gx + 3) * SPACING;
      if (!inMountains(x, z)) continue;
      const pick = hash(gx + 11, gz + 5);
      const slope = Math.hypot(landHeight(x + 6, z) - landHeight(x - 6, z), landHeight(x, z + 6) - landHeight(x, z - 6)) / 12;
      const wooded = noise(x / 260, z / 260 + 40) * 0.65 + noise(x / 70, z / 70 + 9) * 0.35;
      const open = Math.min(1, Math.max(0, (landHeight(x, z) - GRASSLAND) / 250)) * 0.35;
      let kind = null;
      if (slope < 0.75 && wooded > 0.05 + open && pick < 0.75) kind = KINDS[Math.floor(hash(gz + 7, gx) * KINDS.length)];
      else if (pick > 0.97 - Math.min(0.12, slope * 0.13)) kind = 'boulder';
      else if (pick < 0.13 && slope < 0.8) kind = 'shrub';
      if (!kind) continue;
      sample(x, z, here);
      if (here.bench > (kind === 'shrub' ? 0.45 : 0.2) || isBlocked(x, z)) continue;
      const size = hash(x, z + 1);
      plants.push({ x, y: here.height, z, kind, turn: hash(z, x) * Math.PI * 2, size: kind === 'boulder' ? 0.35 + size ** 3 * 2.4 : kind === 'shrub' ? 0.5 + size * 0.7 : 0.6 + size * 0.65 });
    }
  }
  return plants;
}

export function createMountainPlants(group, species, { isReady, isBlocked }) {
  const boulders = [[boulderGeometry(), boulderMaterial(), false]];
  const patches = new Map();
  const dummy = new THREE.Object3D();
  const colour = new THREE.Color();

  function instance(patch, forms, plants, { tint = 1, shadow = false, spread = [1, 1] } = {}) {
    if (!plants.length) return [];
    return forms.map(([geometry, material, tinted]) => {
      const mesh = new THREE.InstancedMesh(geometry, material, plants.length);
      plants.forEach((plant, i) => {
        dummy.position.set(plant.x - patch.x, plant.y - 0.12 * plant.size, plant.z - patch.z);
        dummy.rotation.y = plant.turn;
        dummy.scale.set(plant.size * spread[0], plant.size * spread[1], plant.size * spread[0]);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        const tints = species[plant.kind]?.tints;
        if (tinted) mesh.setColorAt(i, colour.set(tints[Math.floor(plant.turn * 10) % tints.length]).multiplyScalar(tint));
      });
      mesh.position.set(patch.x, 0, patch.z);
      mesh.castShadow = shadow;
      mesh.receiveShadow = !tinted;
      mesh.computeBoundingSphere();
      group.add(mesh);
      return drawAsLeaves(mesh);
    });
  }

  function build(cx, cz) {
    const patch = { x: cx * PATCH, z: cz * PATCH, near: null, colliders: createColliders() };
    patch.plants = plantPatch(cx, cz, isBlocked);
    const trees = patch.plants.filter(({ kind }) => KINDS.includes(kind));
    patch.boulderPlants = patch.plants.filter(({ kind }) => kind === 'boulder');
    patch.far = instance(patch, species.tree.far, trees, { tint: species.tree.farTint });
    patch.boulders = instance(patch, boulders, patch.boulderPlants, { shadow: true });
    for (const { x, z } of trees) patch.colliders.add({ x, z, hw: 0.22, hd: 0.22 });
    for (const { x, z, size, turn } of patch.boulderPlants) if (size > 0.5) patch.colliders.add({ x, z, hw: size * 0.7, hd: size * 0.7, r: turn });
    return patch;
  }

  const showNear = (patch) => [...KINDS.slice(1), 'shrub'].flatMap((kind) => (
    instance(patch, species[kind].near, patch.plants.filter((plant) => plant.kind === kind), { shadow: kind !== 'shrub' })
  ));

  function drop(meshes) {
    for (const mesh of meshes) {
      group.remove(mesh);
      mesh.dispose(); // geometry and materials are shared
    }
  }

  function clear() {
    for (const patch of patches.values()) {
      drop(patch.far);
      if (patch.near) drop(patch.near);
      drop(patch.boulders);
    }
    patches.clear();
  }

  const PATCH_BEHIND_MARGIN = 190;
  const missing = [];
  function update(x, z, camera = null) {
    const reach = Math.ceil(view.trees / PATCH);
    const px = Math.floor(x / PATCH);
    const pz = Math.floor(z / PATCH);
    const maxDist = view.trees;
    missing.length = 0;
    for (let cx = px - reach; cx <= px + reach; cx++) {
      for (let cz = pz - reach; cz <= pz + reach; cz++) {
        const dx = (cx + 0.5) * PATCH - x;
        const dz = (cz + 0.5) * PATCH - z;
        const distance = Math.sqrt(dx * dx + dz * dz);
        if (distance < maxDist && !patches.has(`${cx},${cz}`)) missing.push({ cx, cz, distance });
      }
    }
    if (missing.length > 1) missing.sort((a, b) => a.distance - b.distance);
    const deadline = performance.now() + BUILD_MS;
    for (let i = 0; i < missing.length; i++) {
      if (performance.now() > deadline) break;
      const { cx, cz } = missing[i];
      if (isReady(cx * PATCH, cz * PATCH, PATCH)) patches.set(`${cx},${cz}`, build(cx, cz));
    }
    let cullBehind = false;
    let camX = 0;
    let camZ = 0;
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
    const dropDist = view.trees + PATCH;
    for (const [key, patch] of patches) {
      const midX = patch.x + PATCH / 2;
      const midZ = patch.z + PATCH / 2;
      const dx = midX - x;
      const dz = midZ - z;
      const distance = Math.sqrt(dx * dx + dz * dz);
      if (distance > dropDist) {
        drop(patch.far);
        if (patch.near) drop(patch.near);
        drop(patch.boulders);
        patches.delete(key);
        continue;
      }
      const close = distance < NEAR + (patch.near ? 30 : 0);
      if (close && !patch.near) patch.near = showNear(patch);
      else if (!close && patch.near) {
        drop(patch.near);
        patch.near = null;
      }
      const inView = !cullBehind || (midX - camX) * fx + (midZ - camZ) * fz > -PATCH_BEHIND_MARGIN;
      const showFar = inView && !close;
      for (let i = 0; i < patch.far.length; i++) patch.far[i].visible = showFar;
      if (patch.near) {
        for (let i = 0; i < patch.near.length; i++) patch.near[i].visible = inView;
      }
      const showBoulders = inView && distance < BOULDER_VIEW;
      for (let i = 0; i < patch.boulders.length; i++) patch.boulders[i].visible = showBoulders;
    }
  }

  const near = (x, z) => patches.get(`${Math.floor(x / PATCH)},${Math.floor(z / PATCH)}`)?.colliders.near(x, z) ?? [];
  return { update, clear, near };
}

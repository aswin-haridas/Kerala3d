import * as THREE from 'three';
import { createColliders } from '../geometry/grid.js';
import { hash } from '../geometry/shapes.js';
import { view } from '../render/viewDistance.js';
import { boulderMaterial } from '../zones/wildGround.js';
import { landHeight, noise, sample } from './mountains.js';
import { inMountains } from './region.js';

const PATCH = 200;
const SPACING = 13;
const NEAR = 190; // leafy trees inside, simple shapes beyond
const BOULDER_VIEW = 700;
const GRASSLAND = 2000; // above this height the hills are mostly open grass
const BUILD_MS = 3;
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
      return mesh;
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
    for (const { far, near, boulders: stones } of patches.values()) drop([...far, ...(near ?? []), ...stones]);
    patches.clear();
  }

  function update(x, z) {
    const reach = Math.ceil(view.trees / PATCH);
    const [px, pz] = [Math.floor(x / PATCH), Math.floor(z / PATCH)];
    const missing = [];
    for (let cx = px - reach; cx <= px + reach; cx++) {
      for (let cz = pz - reach; cz <= pz + reach; cz++) {
        const distance = Math.hypot((cx + 0.5) * PATCH - x, (cz + 0.5) * PATCH - z);
        if (distance < view.trees && !patches.has(`${cx},${cz}`)) missing.push({ cx, cz, distance });
      }
    }
    missing.sort((a, b) => a.distance - b.distance);
    const deadline = performance.now() + BUILD_MS;
    for (const { cx, cz } of missing) {
      if (performance.now() > deadline) break;
      if (isReady(cx * PATCH, cz * PATCH, PATCH)) patches.set(`${cx},${cz}`, build(cx, cz));
    }
    for (const [key, patch] of patches) {
      const distance = Math.hypot(patch.x + PATCH / 2 - x, patch.z + PATCH / 2 - z);
      if (distance > view.trees + PATCH) {
        drop([...patch.far, ...(patch.near ?? []), ...patch.boulders]);
        patches.delete(key);
        continue;
      }
      const close = distance < NEAR + (patch.near ? 30 : 0);
      if (close && !patch.near) patch.near = showNear(patch);
      else if (!close && patch.near) {
        drop(patch.near);
        patch.near = null;
      }
      for (const mesh of patch.far) mesh.visible = !close;
      for (const mesh of patch.boulders) mesh.visible = distance < BOULDER_VIEW;
    }
  }

  const near = (x, z) => patches.get(`${Math.floor(x / PATCH)},${Math.floor(z / PATCH)}`)?.colliders.near(x, z) ?? [];
  return { update, clear, near };
}

import * as THREE from 'three';
import sites from './sites.json' with { type: 'json' };
import { createColliders } from '../geometry/grid.js';
import { heightsReady } from '../offroad/mountains.js';
import { view } from '../render/viewDistance.js';
import { heightAt } from '../world/mapData.js';
import { createKit } from './kit.js';

const LOAD_DISTANCE = 2500;
const DROP_DISTANCE = 3500;
const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.88, metalness: 0 });

export const ATTRACTION_STARTS = Object.fromEntries(sites.map(({ name, start }) => [name, start]));

export const isCleared = (x, z) => sites.some((site) => Math.hypot(x - site.x, z - site.z) < site.radius);

export async function loadPlace(id) {
  const { build } = await import(`./places/${id}.js`);
  const kit = createKit(sites.find((site) => site.id === id)?.roads);
  build(kit);
  return kit.finish();
}

export function createAttractions(scene) {
  const active = new Map();

  const nearResults = [];

  async function show(site) {
    const entry = {};
    active.set(site.id, entry);
    try {
      const { geometry, colliders } = await loadPlace(site.id);
      if (active.get(site.id) !== entry) return geometry.dispose();
      entry.mesh = new THREE.Mesh(geometry, material);
      entry.mesh.position.set(site.x, heightAt(site.x, site.z), site.z);
      entry.mesh.matrixAutoUpdate = false;
      entry.mesh.updateMatrix();
      entry.mesh.castShadow = entry.mesh.receiveShadow = true;
      entry.colliders = createColliders();
      colliders.forEach((box) => entry.colliders.add({ ...box, x: box.x + site.x, z: box.z + site.z }));
      scene.add(entry.mesh);
    } catch (error) {
      console.error(error);
    }
  }

  function hide(id) {
    const { mesh } = active.get(id);
    active.delete(id);
    if (!mesh) return;
    scene.remove(mesh);
    mesh.geometry.dispose();
  }

  return {
    update(x, z, camera = null) {
      let cullBehind = false;
      let camX = 0;
      let camZ = 0;
      let fx = 0;
      let fz = 0;
      if (camera && !view.behind && active.size > 0) {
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
      for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        const dx = x - site.x;
        const dz = z - site.z;
        const distance = Math.sqrt(dx * dx + dz * dz);
        const entry = active.get(site.id);
        if (distance < LOAD_DISTANCE && !entry && heightsReady(site.x, site.z)) show(site);
        else if (distance > DROP_DISTANCE && entry) hide(site.id);
        else if (entry?.mesh) {
          entry.mesh.visible = !cullBehind || (site.x - camX) * fx + (site.z - camZ) * fz > -(site.radius + 80);
        }
      }
    },
    near(x, z) {
      nearResults.length = 0;
      if (active.size === 0) return nearResults;
      for (const entry of active.values()) {
        if (!entry.colliders) continue;
        const found = entry.colliders.near(x, z);
        for (let i = 0; i < found.length; i++) nearResults.push(found[i]);
      }
      return nearResults;
    },
  };
}

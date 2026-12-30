import * as THREE from 'three';
import sites from './sites.json' with { type: 'json' };
import { createColliders } from '../geometry/grid.js';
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

  async function show(site) {
    const entry = {};
    active.set(site.id, entry);
    try {
      const { geometry, colliders } = await loadPlace(site.id);
      if (active.get(site.id) !== entry) return geometry.dispose();
      entry.mesh = new THREE.Mesh(geometry, material);
      entry.mesh.position.set(site.x, heightAt(site.x, site.z), site.z);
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
    update(x, z) {
      for (const site of sites) {
        const distance = Math.hypot(x - site.x, z - site.z);
        if (distance < LOAD_DISTANCE && !active.has(site.id)) show(site);
        if (distance > DROP_DISTANCE && active.has(site.id)) hide(site.id);
      }
    },
    near: (x, z) => [...active.values()].flatMap(({ colliders }) => colliders?.near(x, z) ?? []),
  };
}

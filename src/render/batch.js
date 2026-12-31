import * as THREE from 'three';
import { heightAt } from '../world/mapData.js';
import { view } from './viewDistance.js';

export const UNREFLECTED_LAYER = 1;
const UNREFLECTED_BELOW = 500;
const CHUNK = 130;
const THIN_OUT = 500;
const dummy = new THREE.Object3D();
const tint = new THREE.Color();

// Scenery never moves, so work out its place once instead of every frame.
export function holdStill(object) {
  object.updateMatrixWorld(true);
  object.updateMatrixWorld = () => {};
}

const SMALL_REACH = 15;
const SMALL_VISIBLE = 900;
/** Freezes finished scenery and hides the small pieces nobody could make out from far away. */
export function settle(objects, culler) {
  const sphere = new THREE.Sphere();
  const box = new THREE.Box3();
  for (const object of objects) {
    holdStill(object);
    if (object.userData.culled || object.isLight || object.isInstancedMesh) continue;
    box.setFromObject(object).getBoundingSphere(sphere);
    if (!box.isEmpty() && sphere.radius < SMALL_REACH) culler.add(object, sphere.center.x, sphere.center.z, 0, SMALL_VISIBLE);
  }
}

export function createDistanceCuller() {
  const items = [];
  let lastX = Infinity;
  let lastZ = Infinity;
  let lastShowAll = null;
  let lastReach = null;
  return {
    add(mesh, x, z, near, far) {
      mesh.userData.culled = true;
      items.push({ mesh, x, z, near, far });
      lastX = Infinity;
    },
    withoutDetails(draw) {
      const hidden = items.filter(({ mesh, far }) => mesh.visible && far < 900);
      hidden.forEach(({ mesh }) => { mesh.visible = false; });
      draw();
      hidden.forEach(({ mesh }) => { mesh.visible = true; });
    },
    update(x, z, showAll) {
      if (showAll === lastShowAll && view.reach === lastReach) {
        const dx = x - lastX;
        const dz = z - lastZ;
        if (dx * dx + dz * dz < 1) return;
      }
      lastX = x;
      lastZ = z;
      lastShowAll = showAll;
      lastReach = view.reach;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const distance = Math.hypot(item.x - x, item.z - z);
        item.mesh.visible = showAll ? item.far > 500 : distance >= item.near && distance < item.far * (item.far > 1000 ? view.reach : 1);
        const { all } = item.mesh.userData;
        if (all) item.mesh.count = distance > THIN_OUT ? Math.ceil(all * 0.5) : all;
      }
    },
  };
}

export function createBatch(geometry, material, { castShadow = false, far = 1200, chunk = CHUNK } = {}) {
  const chunks = new Map();
  return {
    add(x, aboveGround, z, ...rest) {
      this.place(x, heightAt(x, z) + aboveGround, z, ...rest);
    },
    place(x, y, z, w, h, d, yaw = 0, color = 0xffffff, tilt = 0) {
      const cx = Math.floor(x / chunk);
      const cz = Math.floor(z / chunk);
      const key = `${cx},${cz}`;
      if (!chunks.has(key)) chunks.set(key, { x: (cx + 0.5) * chunk, z: (cz + 0.5) * chunk, items: [] });
      dummy.position.set(x, y, z);
      dummy.rotation.set(tilt, yaw, 0, 'YXZ');
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      chunks.get(key).items.push({ matrix: dummy.matrix.clone(), color });
    },
    build(scene, culler) {
      [...this.steps(scene, culler)];
    },
    * steps(scene, culler) {
      for (const { x, z, items } of chunks.values()) {
        const mesh = new THREE.InstancedMesh(geometry, material, items.length);
        items.forEach(({ matrix, color }, i) => {
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, tint.set(color));
        });
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
        if (far < UNREFLECTED_BELOW) mesh.layers.set(UNREFLECTED_LAYER);
        scene.add(mesh);
        mesh.computeBoundingSphere();
        holdStill(mesh);
        culler.add(mesh, x, z, 0, far);
        yield;
      }
    },
  };
}

export function localFrame(x, z, yaw) {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return (across, along) => [x + across * cos + along * sin, z - across * sin + along * cos];
}

function disposeSignMaterial(material, signMats) {
  if (!material || !signMats.has(material) || material.userData.shared) return;
  signMats.delete(material);
  material.map?.dispose();
  material.dispose();
}

export function release(group, signMats) {
  group.traverse((child) => {
    if (child.isInstancedMesh) child.dispose();
    else if (child.geometry && !child.geometry.userData?.shared) child.geometry.dispose();
    if (Array.isArray(child.material)) {
      for (let i = 0; i < child.material.length; i++) disposeSignMaterial(child.material[i], signMats);
    } else {
      disposeSignMaterial(child.material, signMats);
    }
  });
}

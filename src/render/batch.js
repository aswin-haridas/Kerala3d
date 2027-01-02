import * as THREE from 'three';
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

const refreshPlaces = THREE.Object3D.prototype.updateMatrixWorld;
export function restWhileHidden(object) {
  object.updateMatrixWorld = function updateMatrixWorld(force) {
    if (this.visible) refreshPlaces.call(this, force);
  };
  return object;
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
    if (!box.isEmpty() && sphere.radius < SMALL_REACH) culler.add(object, sphere.center.x, sphere.center.z, 0, SMALL_VISIBLE, sphere.radius);
  }
}

const BEHIND_MARGIN = 16;

export function createDistanceCuller() {
  const items = [];
  const hidden = [];
  const swappedIn = [];
  let lastX = Infinity;
  let lastZ = Infinity;
  let lastFx = Infinity;
  let lastFz = Infinity;
  let lastShowAll = null;
  let lastReach = null;
  return {
    add(mesh, x, z, near, far, radius) {
      mesh.userData.culled = true;
      const boundRadius = radius ?? mesh.boundingSphere?.radius ?? (!mesh.isInstancedMesh ? mesh.geometry?.boundingSphere?.radius : 0) ?? 0;
      items.push({
        mesh, x, z, near, nearSq: near * near, far, farSq: far * far, scalesWithReach: far > 1000, radius: boundRadius,
      });
      lastX = Infinity;
    },
    /** Leaves out small things, and shows nearby trees in the simple shape they have from far away. */
    beginReflection() {
      for (const { mesh, x, z, near, nearSq, far } of items) {
        if (mesh.visible && far < 900) {
          mesh.visible = false;
          hidden.push(mesh);
        } else if (!mesh.visible && near > 0 && (x - lastX) ** 2 + (z - lastZ) ** 2 < nearSq) {
          mesh.visible = true;
          swappedIn.push(mesh);
        }
      }
    },
    endReflection() {
      for (const mesh of hidden) mesh.visible = true;
      for (const mesh of swappedIn) mesh.visible = false;
      hidden.length = 0;
      swappedIn.length = 0;
    },
    update(x, z, showAll, fx, fz) {
      const reach = view.reach;
      const hasForward = fx !== undefined && fz !== undefined;
      if (showAll === lastShowAll && reach === lastReach) {
        const dx = x - lastX;
        const dz = z - lastZ;
        const moved = dx * dx + dz * dz >= 1;
        let turned = hasForward !== Number.isFinite(lastFx);
        if (hasForward) {
          const dfx = fx - lastFx;
          const dfz = fz - lastFz;
          turned ||= dfx * dfx + dfz * dfz >= 0.0025;
        }
        if (!moved && !turned) return;
      }
      lastX = x;
      lastZ = z;
      lastFx = hasForward ? fx : Infinity;
      lastFz = hasForward ? fz : Infinity;
      lastShowAll = showAll;
      lastReach = reach;
      const reachSq = reach * reach;
      const thinOutSq = THIN_OUT * THIN_OUT;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const { all } = item.mesh.userData;
        if (showAll && !all) {
          item.mesh.visible = item.far > 500;
          continue;
        }
        const dx = item.x - x;
        const dz = item.z - z;
        const distSq = dx * dx + dz * dz;
        let visible = showAll
          ? item.far > 500
          : distSq >= item.nearSq && distSq < (item.scalesWithReach ? item.farSq * reachSq : item.farSq);
        if (visible && hasForward && !showAll && !item.mesh.castShadow && item.radius > 0) {
          if (dx * fx + dz * fz < -(item.radius + BEHIND_MARGIN)) visible = false;
        }
        item.mesh.visible = visible;
        if (all && visible) item.mesh.count = distSq > thinOutSq ? Math.ceil(all * 0.5) : all;
      }
    },
  };
}

export function createBatch(geometry, material, { castShadow = false, far = 1200, chunk = CHUNK, heightAt } = {}) {
  const chunks = new Map();
  return {
    add(x, aboveGround, z, ...rest) {
      this.place(x, heightAt(x, z) + aboveGround, z, ...rest);
    },
    place(x, y, z, w, h, d, yaw = 0, color = 0xffffff, tilt = 0) {
      const cx = Number.isFinite(chunk) ? Math.floor(x / chunk) : 0;
      const cz = Number.isFinite(chunk) ? Math.floor(z / chunk) : 0;
      const key = (cx + 32768) * 65536 + (cz + 32768);
      let bucket = chunks.get(key);
      if (!bucket) {
        bucket = { x: (cx + 0.5) * chunk, z: (cz + 0.5) * chunk, items: [] };
        chunks.set(key, bucket);
      }
      dummy.position.set(x, y, z);
      dummy.rotation.set(tilt, yaw, 0, 'YXZ');
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      bucket.items.push({ matrix: dummy.matrix.clone(), color });
    },
    build(scene, culler) {
      [...this.steps(scene, culler)];
    },
    * steps(scene, culler) {
      for (const bucket of chunks.values()) {
        const { items } = bucket;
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
        const { x, z } = Number.isFinite(chunk) ? bucket : mesh.boundingSphere.center;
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

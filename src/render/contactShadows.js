import * as THREE from 'three';
import { UNREFLECTED_LAYER } from './batch.js';
import { createCarShadowTexture } from './textures.js';

const LIFT = 0.04;
let look;

function shadowLook() {
  look ??= new THREE.MeshBasicMaterial({
    map: createCarShadowTexture(), transparent: true, opacity: 0.75, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -32,
  });
  return look;
}

/** Soft dark patches under things that touch the ground, all in one draw. */
export function createContactShadows(scene, most) {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, LIFT, 0), shadowLook(), most);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.count = 0;
  scene.add(mesh);
  const patch = new THREE.Matrix4();
  const size = new THREE.Vector3();
  return {
    clear() { mesh.count = 0; },
    add(matrix, width, length) {
      if (mesh.count === most) return;
      mesh.setMatrixAt(mesh.count++, patch.copy(matrix).scale(size.set(width, 1, length)));
    },
    finish() { mesh.instanceMatrix.needsUpdate = true; },
  };
}

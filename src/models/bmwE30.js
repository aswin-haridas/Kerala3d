import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The file stores compact whole numbers; the car's code measures and moves its parts in the model's own units.
function plainGeometry({ geometry, matrixWorld }) {
  const plain = new THREE.BufferGeometry().setIndex(geometry.index);
  Object.entries(geometry.attributes).forEach(([name, source]) => {
    const values = new Float32Array(source.count * source.itemSize);
    for (let i = 0; i < values.length; i++) values[i] = source.getComponent(Math.floor(i / source.itemSize), i % source.itemSize);
    plain.setAttribute(name, new THREE.BufferAttribute(values, source.itemSize));
  });
  return plain.applyMatrix4(matrixWorld);
}

/** Every part of the car as one mesh with a list of materials. Wheels get separate triangles, so their tyres can be wrapped. */
export function assembleBmw(scene) {
  scene.updateMatrixWorld(true);
  const car = new THREE.Group();
  scene.children.forEach((part) => {
    const pieces = [];
    part.traverse((child) => { if (child.isMesh) pieces.push(child); });
    const merged = mergeGeometries(pieces.map(plainGeometry), true);
    const geometry = /wheel/.test(part.name) ? merged.toNonIndexed() : merged;
    const mesh = new THREE.Mesh(geometry, pieces.map(({ material }) => material));
    mesh.name = part.name;
    car.add(mesh);
  });
  return car;
}

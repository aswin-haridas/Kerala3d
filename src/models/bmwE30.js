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

const sliceOf = (geometry, { start, count }) => {
  const order = geometry.index?.array ?? Uint32Array.from({ length: geometry.attributes.position.count }, (_, i) => i);
  const corners = order.subarray(start, start + count);
  const used = Uint32Array.from(new Set(corners));
  const places = new Map(Array.from(used, (corner, place) => [corner, place]));
  const slice = new THREE.BufferGeometry().setIndex(new THREE.BufferAttribute(Uint32Array.from(corners, (corner) => places.get(corner)), 1));
  ['position', 'normal', 'uv'].forEach((name) => {
    const array = geometry.attributes[name]?.array;
    const itemSize = name === 'uv' ? 2 : 3;
    const values = Float32Array.from({ length: used.length * itemSize }, (_, i) => array?.[used[Math.floor(i / itemSize)] * itemSize + (i % itemSize)] ?? 0);
    slice.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  });
  return slice;
};

export function joinByMaterial(meshes) {
  const byMaterial = new Map();
  meshes.forEach(({ geometry, material }) => {
    const groups = Array.isArray(material) ? geometry.groups : [{ start: 0, count: Infinity }];
    groups.forEach((group) => {
      const look = Array.isArray(material) ? material[group.materialIndex] : material;
      byMaterial.set(look, [...(byMaterial.get(look) ?? []), sliceOf(geometry, group)]);
    });
  });
  const joined = new THREE.Group();
  byMaterial.forEach((slices, material) => {
    const mesh = new THREE.Mesh(mergeGeometries(slices), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    joined.add(mesh);
  });
  return joined;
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

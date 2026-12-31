import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBatch, createDistanceCuller, release } from './batch.js';

const signMaterial = (shared) => {
  const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  material.userData.shared = shared;
  return material;
};

test('unloading a square copes with groups and multi-material meshes, and keeps shared signs', () => {
  const [own, stock] = [signMaterial(false), signMaterial(true)];
  const signMats = new Set([own, stock]);
  const group = new THREE.Group();
  const box = new THREE.BoxGeometry();
  group.add(new THREE.Group(), new THREE.Mesh(box, [own, stock]), new THREE.Mesh(box, own), new THREE.Mesh(box, own), new THREE.Mesh(box, stock));
  release(group, signMats);
  assert.deepEqual([...signMats], [stock]);
});

test('a square shows either its whole-square mesh or its pieces, never both', () => {
  const culler = createDistanceCuller();
  const [whole, piece] = [new THREE.Object3D(), new THREE.Object3D()];
  culler.add(whole, 0, 0, 270, 1000);
  culler.add(piece, 40, 0, 150, 1000, { x: 0, z: 0, reach: 270 });
  const seen = (x, wholeMap = false) => {
    culler.update(x, 0, wholeMap);
    return [whole.visible, piece.visible];
  };
  assert.deepEqual(seen(100), [false, false]);
  assert.deepEqual(seen(-200), [false, true]);
  assert.deepEqual(seen(270), [true, false]);
  assert.deepEqual(seen(600), [true, false]);
  assert.deepEqual(seen(-200, true), [true, false]);
});

test('a batch can be one mesh for a whole square', () => {
  const scene = new THREE.Group();
  const batch = createBatch(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), { chunk: 260 });
  [[5, 5], [200, 250]].forEach(([x, z]) => batch.place(x, 0, z, 1, 1, 1));
  batch.build(scene, createDistanceCuller());
  assert.deepEqual(scene.children.map(({ count }) => count), [2]);
});

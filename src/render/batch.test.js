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

test('a batch can be one mesh for a whole square', () => {
  const scene = new THREE.Group();
  const batch = createBatch(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), { chunk: 260 });
  [[5, 5], [200, 250]].forEach(([x, z]) => batch.place(x, 0, z, 1, 1, 1));
  batch.build(scene, createDistanceCuller());
  assert.deepEqual(scene.children.map(({ count }) => count), [2]);
});

test('a batch stands its pieces on the ground it is given', () => {
  const scene = new THREE.Group();
  const batch = createBatch(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), { heightAt: (x, z) => x + z });
  batch.add(3, 0.5, 4, 1, 1, 1);
  batch.build(scene, createDistanceCuller());
  const placed = new THREE.Matrix4();
  scene.children[0].getMatrixAt(0, placed);
  assert.equal(new THREE.Vector3().setFromMatrixPosition(placed).y, 7.5);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { release } from './batch.js';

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

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBatch, createDistanceCuller, release, restWhileHidden } from './batch.js';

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

test('a reflection leaves out details and shows near trees in their simple shape', () => {
  const culler = createDistanceCuller();
  const [detailed, simple, house] = [{ userData: {} }, { userData: {} }, { userData: {} }];
  culler.add(detailed, 0, 0, 0, 200);
  culler.add(simple, 0, 0, 200, 1500);
  culler.add(house, 0, 0, 0, 1300);
  culler.update(10, 0, false);
  const shown = () => [detailed.visible, simple.visible, house.visible];
  assert.deepEqual(shown(), [true, false, true]);
  culler.beginReflection();
  assert.deepEqual(shown(), [false, true, true]);
  culler.endReflection();
  assert.deepEqual(shown(), [true, false, true]);
});

test('a hidden part keeps its old place until it is shown again', () => {
  const part = restWhileHidden(new THREE.Group());
  part.position.x = 3;
  part.visible = false;
  part.updateMatrixWorld(true);
  assert.equal(part.matrixWorld.elements[12], 0);
  part.visible = true;
  part.updateMatrixWorld();
  assert.equal(part.matrixWorld.elements[12], 3);
});

test('an undivided batch draws once, and is hidden by distance from its own middle', () => {
  const scene = new THREE.Group();
  const culler = createDistanceCuller();
  const batch = createBatch(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), { chunk: Infinity, far: 400 });
  [-900, -700].forEach((x) => batch.place(x, 0, 50, 1, 1, 1));
  batch.build(scene, culler);
  const [mesh] = scene.children;
  assert.equal(scene.children.length, 1);
  assert.equal(mesh.count, 2);
  culler.update(-800, 50, false);
  assert.equal(mesh.visible, true);
  culler.update(0, 50, false);
  assert.equal(mesh.visible, false);
});

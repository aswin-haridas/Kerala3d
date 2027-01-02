import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Color, Frustum, InstancedMesh, Matrix4, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { INSTANCE_SIZE, packVisible } from './leaves.js';

test('only trees in view are packed, nearest first, each with its own colour', () => {
  const at = [[0, 0, -50], [0, 0, 20], [0, 0, -10], [200, 0, -10]];
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), at.length);
  at.forEach((spot, i) => {
    mesh.setMatrixAt(i, new Matrix4().makeTranslation(...spot));
    mesh.setColorAt(i, new Color(i, 0, 0));
  });
  mesh.geometry.computeBoundingSphere();
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  const view = new Matrix4();
  const { planes } = new Frustum().setFromProjectionMatrix(camera.projectionMatrix);
  const out = new Float32Array(5 * INSTANCE_SIZE);
  assert.equal(packVisible(mesh, view, planes, out, 1), 2);
  const [nearest, next] = [1, 2].map((i) => out.subarray(i * INSTANCE_SIZE, (i + 1) * INSTANCE_SIZE));
  assert.deepEqual([nearest[14], nearest[16]], [-10, 2]);
  assert.deepEqual([next[14], next[16]], [-50, 0]);
});

test('Low can pack visible foliage without allocating depth-sort records', () => {
  const at = [[0, 0, -50], [0, 0, -10]];
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), at.length);
  at.forEach((spot, i) => {
    mesh.setMatrixAt(i, new Matrix4().makeTranslation(...spot));
    mesh.setColorAt(i, new Color(i + 1, 0.5, 0.25));
  });
  mesh.geometry.computeBoundingSphere();
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  const { planes } = new Frustum().setFromProjectionMatrix(camera.projectionMatrix);
  const out = new Float32Array(3 * INSTANCE_SIZE).fill(-1);
  assert.equal(packVisible(mesh, new Matrix4(), planes, out, 1, false), 2);
  assert.equal(out[0], -1);
  assert.deepEqual([out[INSTANCE_SIZE + 14], out[INSTANCE_SIZE + 16]], [-50, 1]);
  assert.deepEqual([out[2 * INSTANCE_SIZE + 14], out[2 * INSTANCE_SIZE + 16]], [-10, 2]);
});

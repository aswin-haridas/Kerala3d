import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { joinByMaterial } from './bmwE30.js';

test('panels that share a material become one mesh without losing a triangle', () => {
  const [paint, chrome] = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
  const door = new THREE.BoxGeometry().translate(5, 0, 0);
  const mixed = new THREE.BoxGeometry();
  const bare = new THREE.BoxGeometry().toNonIndexed().deleteAttribute('uv');
  const joined = joinByMaterial([
    new THREE.Mesh(door, paint),
    new THREE.Mesh(mixed, [paint, chrome, paint, chrome, paint, paint]),
    new THREE.Mesh(bare, paint),
  ]);
  assert.deepEqual(joined.children.map(({ material }) => material), [paint, chrome]);
  assert.deepEqual(joined.children.map(({ geometry }) => geometry.index.count / 3), [32, 4]);
  assert.equal(new THREE.Box3().setFromObject(joined).max.x, 5.5);
});

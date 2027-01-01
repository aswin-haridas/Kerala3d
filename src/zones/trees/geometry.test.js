import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { leafCard } from './geometry.js';

test('a leaf card covers the leaf texture with less area than a square', () => {
  const size = 3;
  const { attributes: { position, uv }, index } = leafCard(size);
  for (let i = 0; i < position.count; i++) {
    assert.ok(Math.abs(position.getX(i) / size + 0.5 - uv.getX(i)) < 1e-6);
    assert.ok(Math.abs(position.getY(i) / size + 0.5 - uv.getY(i)) < 1e-6);
  }
  const corner = (i) => new THREE.Vector3().fromBufferAttribute(position, index.getX(i));
  let area = 0;
  for (let i = 0; i < index.count; i += 3) {
    const triangle = new THREE.Triangle(corner(i), corner(i + 1), corner(i + 2));
    assert.ok(triangle.getNormal(new THREE.Vector3()).z > 0.999);
    area += triangle.getArea();
  }
  assert.ok(area < size * size * 0.84);
  for (let i = 0; i < position.count; i++) {
    const [a, b] = [i, (i + 1) % position.count].map((v) => new THREE.Vector2(position.getX(v), position.getY(v)));
    assert.ok(Math.abs(a.cross(b)) / a.distanceTo(b) > size * 0.495, 'every edge stays outside the disc of leaves');
  }
});

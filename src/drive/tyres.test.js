import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { wrapSidewalls } from './tyres.js';

// Two tyres in one vertex buffer, as separateCarWheels leaves them: this one is only the first half of the vertices.
function tyreSharingVertices() {
  const profile = [[0.5, -0.4], [0.75, -0.5], [1, -0.3], [1, 0.3], [0.75, 0.5], [0.5, 0.4]];
  const tyre = new THREE.LatheGeometry(profile.map(([out, along]) => new THREE.Vector2(out, along)), 24).rotateZ(Math.PI / 2).deleteAttribute('uv');
  const own = tyre.attributes.position.array;
  tyre.computeBoundingBox();
  tyre.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...own, ...own.map((v, i) => (i % 3 ? 0 : v + 9))]), 3));
  tyre.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(own.length * 2), 3));
  return tyre;
}

test('sidewall lettering goes round both sides unmirrored and keeps off the tread', () => {
  const tyre = tyreSharingVertices();
  const triangles = tyre.index.count;
  const corners = tyre.toNonIndexed().attributes.position.array;
  wrapSidewalls(tyre);
  const { index, attributes: { position, uv } } = tyre;
  assert.equal(index.count, triangles);
  assert.deepEqual(tyre.toNonIndexed().attributes.position.array, corners);

  let lettered = 0;
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index.getX(i + k));
    const us = [a, b, c].map((v) => uv.getX(v));
    const vs = [a, b, c].map((v) => uv.getY(v));
    const xs = [a, b, c].map((v) => position.getX(v));
    const radii = [a, b, c].map((v) => Math.hypot(position.getY(v), position.getZ(v)));
    if (Math.min(...radii) > 0.99) {
      vs.forEach((v) => assert.ok(Math.abs(v - 0.7625) < 1e-6));
      continue;
    }
    assert.ok(Math.max(...us) - Math.min(...us) < 0.2, 'a triangle on the seam stretches the whole texture');
    if (Math.max(...vs) - Math.min(...vs) < 0.01) continue;
    const winding = (p, q) => (p[1] - p[0]) * (q[2] - q[0]) - (p[2] - p[0]) * (q[1] - q[0]);
    const zs = [a, b, c].map((v) => position.getZ(v) * Math.sign(xs[0]));
    const ys = [a, b, c].map((v) => position.getY(v));
    if (Math.abs(winding(zs, ys)) < 1e-6) continue;
    // The upper half of the tyre texture is drawn flipped, so readable lettering keeps this sign on both sides.
    assert.ok(winding(us, vs) * winding(zs, ys) > 0, 'lettering is mirrored');
    lettered++;
  }
  assert.ok(lettered >= 48);
});

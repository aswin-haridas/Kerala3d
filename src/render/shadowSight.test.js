import assert from 'node:assert/strict';
import test from 'node:test';
import { DirectionalLight, PerspectiveCamera, Sphere, Vector3 } from 'three';
import { castOnlySeenShadows } from './shadowSight.js';

/** Looks north (-Z) from the origin with the sun shining from `sunFrom`. */
function lookNorth(sunFrom) {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  camera.position.set(0, 2, 0);
  camera.updateMatrixWorld();
  const light = new DirectionalLight();
  light.position.copy(sunFrom).normalize().multiplyScalar(220);
  Object.assign(light.shadow.camera, { left: -105, right: 105, top: 105, bottom: -105, near: 10, far: 480 });
  light.shadow.camera.updateProjectionMatrix();
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
  castOnlySeenShadows(light, camera);
  light.shadow.updateMatrices(light);
  const frustum = light.shadow.getFrustum();
  return (x, y, z, radius = 3) => frustum.intersectsSphere(new Sphere(new Vector3(x, y, z), radius));
}

test('things in view cast shadows, and things far behind under a high sun do not', () => {
  const casts = lookNorth(new Vector3(0, 1, 0.01));
  assert.ok(casts(0, 3, -40));
  assert.ok(!casts(0, 3, 60));
});

test('a tree behind the camera still casts when a low sun throws its shadow into view', () => {
  assert.ok(lookNorth(new Vector3(0, 0.3, 1))(0, 6, 30));
  assert.ok(!lookNorth(new Vector3(0, 0.3, -1))(0, 6, 30));
});

test('things outside the lit area still cast nothing', () => {
  assert.ok(!lookNorth(new Vector3(0, 1, 0.01))(0, 3, -300));
});

test('no caster is dropped if any point of its shadow lands in view', () => {
  for (const sun of [[0.2, 1, 0.4], [1, 0.3, 0.6], [-0.7, 0.2, 0.5]]) {
    const from = new Vector3(...sun).normalize();
    const casts = lookNorth(from);
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    camera.position.set(0, 2, 0);
    camera.updateMatrixWorld();
    for (let x = -60; x <= 60; x += 6) for (let z = -60; z <= 60; z += 6) {
      const spot = new Vector3(x, 8, z).addScaledVector(from, -8 / from.y); // where the middle of the shadow meets the ground
      const onScreen = spot.clone().project(camera);
      const isSeen = Math.abs(onScreen.x) < 1 && Math.abs(onScreen.y) < 1 && Math.abs(onScreen.z) < 1;
      if (isSeen) assert.ok(casts(x, 8, z), `${sun}: ${x}, ${z}`);
    }
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { restWhileHidden } from '../render/batch.js';
import { VehicleBody } from './vehicles.js';

test('a vehicle that changes shape draws the new one where the vehicle is now', () => {
  const [near, far] = [new THREE.Group(), new THREE.Group()].map(restWhileHidden);
  const vehicle = new VehicleBody().addLevel(near, 0).addLevel(far, 60);
  const camera = new THREE.PerspectiveCamera();
  vehicle.updateMatrixWorld();
  vehicle.update(camera);
  vehicle.position.x = 100;
  vehicle.updateMatrixWorld();
  assert.equal(far.matrixWorld.elements[12], 0);
  vehicle.update(camera);
  assert.equal(far.visible, true);
  assert.equal(far.matrixWorld.elements[12], 100);
});

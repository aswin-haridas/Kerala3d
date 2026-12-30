import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { pivotWheels } from './wheels.js';

const centre = (object) => new THREE.Box3().setFromObject(object, true).getCenter(new THREE.Vector3());

test('wheels spin in place even when off-centre, nested and turned', () => {
  const car = new THREE.Group();
  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;
  car.add(root);
  const mesh = (name) => Object.assign(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)), { name });
  const rear = mesh('ALLOY_TYRE');
  rear.geometry.translate(0, 3, 0.5);
  const front = mesh('FL_ALLOY_TYRE');
  front.position.set(1, 0.3, 0.5);
  rear.add(front);
  root.add(rear, mesh('STEERING_WHEEL'), mesh('TIRE_DECAL'));
  car.updateMatrixWorld(true);
  const before = [centre(front), new THREE.Vector3(0, 0.5, -3)];

  const pivots = pivotWheels(car);
  assert.equal(pivots.length, 2);
  pivots.forEach((pivot) => { pivot.rotation.x = 1; });
  car.updateMatrixWorld(true);
  assert.ok(centre(front).distanceTo(before[0]) < 1e-6);
  assert.ok(centre(rear).distanceTo(before[1]) < 1e-6);
});

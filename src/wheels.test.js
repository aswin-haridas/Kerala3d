import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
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

for (const id of ['thar', 'evo3']) {
  test(`${id} has four wheels that spin at the corners of the car`, async () => {
    const file = readFileSync(new URL(`../public/models/${id}/${id}.glb`, import.meta.url));
    const jsonLength = file.readUInt32LE(12);
    const model = JSON.parse(file.subarray(20, 20 + jsonLength));
    model.materials = model.materials.map(({ name }) => ({ name }));
    delete model.textures;
    delete model.images;
    file.write(JSON.stringify(model).padEnd(jsonLength), 20);
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '');
    const car = new THREE.Group().add(scene);
    const corners = pivotWheels(car).map(({ position }) => `${Math.sign(position.x)} ${Math.sign(position.z)}`);
    assert.deepEqual(corners.sort(), ['-1 -1', '-1 1', '1 -1', '1 1']);
  });
}

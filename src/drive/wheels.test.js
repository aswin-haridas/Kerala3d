import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { pivotWheels } from './wheels.js';
import { wheelCorner } from '../offroad/drive.js';
import { createVehicle, MASS_CENTRE } from '../offroad/vehicle.js';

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

async function loadShape(id) {
  const file = readFileSync(new URL(`../../public/models/${id}/${id}.glb`, import.meta.url));
  const jsonLength = file.readUInt32LE(12);
  const model = JSON.parse(file.subarray(20, 20 + jsonLength));
  model.materials = model.materials.map(({ name }) => ({ name }));
  delete model.textures;
  delete model.images;
  file.write(JSON.stringify(model).padEnd(jsonLength), 20);
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '');
  return scene;
}

for (const id of ['thar', 'evo3']) {
  test(`${id} has four wheels that spin at the corners of the car`, async () => {
    const car = new THREE.Group().add(await loadShape(id));
    const corners = pivotWheels(car).map(({ position }) => `${Math.sign(position.x)} ${Math.sign(position.z)}`);
    assert.deepEqual(corners.sort(), ['-1 -1', '-1 1', '1 -1', '1 1']);
  });
}

test('the mountain physics has the size of the Thar it drives', async () => {
  const car = new THREE.Group().add(await loadShape('thar'));
  const size = new THREE.Box3().setFromObject(car, true).getSize(new THREE.Vector3());
  car.children[0].scale.multiplyScalar(3.99 / Math.max(size.x, size.z));
  const box = new THREE.Box3().setFromObject(car, true);
  const middle = box.getCenter(new THREE.Vector3()).setY(box.min.y);
  car.children[0].position.sub(middle);
  const { wheels, wheelRadius } = createVehicle({});
  for (const pivot of pivotWheels(car)) {
    const wheel = wheels.find(({ id }) => id === wheelCorner(pivot.children[0].name));
    assert.ok(Math.abs(wheel.at.x + MASS_CENTRE.x - pivot.position.x) < 0.02);
    assert.ok(Math.abs(wheel.at.z + MASS_CENTRE.z - pivot.position.z) < 0.02);
    assert.ok(Math.abs(wheelRadius - pivot.position.y) < 0.02);
  }
});

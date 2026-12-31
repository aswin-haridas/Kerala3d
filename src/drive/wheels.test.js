import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mountSteering, pivotWheels, poseRoadWheel, separateCarWheels } from './wheels.js';
import { assembleBmw } from '../models/bmwE30.js';
import { groupHunterWheels, mountHunterSteering, turnHunterSteering } from '../models/hunter350.js';
import { mountHunterRider } from '../models/hunterRider.js';
import { createMountainDrive } from '../offroad/drive.js';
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
  const base = new URL(`../../public/models/${id}/`, import.meta.url);
  const file = id === 'hunter-350'
    ? gunzipSync(Buffer.concat(['aa', 'ab', 'ac', 'ad'].map((part) =>
      readFileSync(new URL(`hunter350.glb.gz.part-${part}`, base)))))
    : readFileSync(new URL(id === 'bmw-e30' ? 'm3-e30.glb' : `${id}.glb`, base));
  const jsonLength = file.readUInt32LE(12);
  const model = JSON.parse(file.subarray(20, 20 + jsonLength));
  model.materials = model.materials.map(({ name }) => ({ name }));
  delete model.textures;
  delete model.images;
  file.write(JSON.stringify(model).padEnd(jsonLength), 20);
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(file).buffer, '');
  return scene;
}

for (const id of ['thar', 'evo3', 'zen', 'eeco', 'mercedes-560sel', 'mclaren-p1', 'volkswagen-kombi']) {
  test(`${id} has four wheels that spin at the corners of the car`, async () => {
    const car = new THREE.Group().add(await loadShape(id));
    if (id === 'zen' || id === 'eeco') separateCarWheels(car);
    const corners = pivotWheels(car).map(({ position }) => `${Math.sign(position.x)} ${Math.sign(position.z)}`);
    assert.deepEqual(corners.sort(), ['-1 -1', '-1 1', '1 -1', '1 1']);
  });
}

for (const [id, radius] of [['mercedes-560sel', 0.326], ['mclaren-p1', 0.321], ['volkswagen-kombi', 0.337]]) {
  test(`${id} wheels roll on the road and steer without wobbling`, async () => {
    const car = new THREE.Group().add(await loadShape(id));
    const wheels = pivotWheels(car);
    for (const wheel of wheels) {
      const before = centre(wheel);
      assert.ok(Math.abs(before.y - radius) < 0.005);
      for (let turn = 0; turn < 8; turn++) {
        poseRoadWheel(wheel, 0.25, 0.4, radius);
        car.updateMatrixWorld(true);
        assert.ok(centre(wheel).distanceTo(before) < 0.01);
        assert.ok(Math.abs(new THREE.Box3().setFromObject(wheel, true).min.y) < 0.012);
      }
      assert.ok(Math.abs(wheel.rotation.x - 2 / radius) < 1e-6);
      assert.equal(wheel.rotation.y, wheel.position.z > 0 ? 0.4 : 0);
    }
  });
}

const lowestCorner = (wheel) => {
  wheel.updateWorldMatrix(true, true);
  const heights = [];
  wheel.traverse(({ isMesh, geometry, matrixWorld }) => {
    if (!isMesh) return;
    const { position } = geometry.toNonIndexed().attributes;
    for (let i = 0; i < position.count; i++) heights.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrixWorld).y);
  });
  return heights.reduce((a, b) => Math.min(a, b));
};

for (const id of ['thar', 'evo3', 'zen', 'eeco', 'mercedes-560sel', 'mclaren-p1', 'volkswagen-kombi', 'hunter-350']) {
  test(`${id} rolls each wheel at the radius of its own tyre`, async () => {
    const car = new THREE.Group().add(await loadShape(id));
    if (id === 'zen' || id === 'eeco') separateCarWheels(car);
    if (id === 'hunter-350') groupHunterWheels(car);
    for (const wheel of pivotWheels(car)) {
      const { radius } = wheel.userData;
      for (let turn = 0; turn < 4; turn++) {
        assert.ok(Math.abs(wheel.position.y - lowestCorner(wheel) - radius) < radius * 0.005);
        poseRoadWheel(wheel, radius * 0.4, 0.4, radius);
      }
      assert.ok(Math.abs(wheel.rotation.x - 1.6) < 1e-6);
    }
  });
}

test('a brake beside the wheel steers with it but does not roll', () => {
  const corner = new THREE.Group();
  const [wheel, brake] = [new THREE.Object3D(), new THREE.Object3D()];
  corner.add(wheel, brake);
  corner.position.z = 1;
  corner.userData.spinning = wheel;
  poseRoadWheel(corner, 0.6, 0.4, 0.3);
  assert.deepEqual([wheel.rotation.x, corner.rotation.x, corner.rotation.y, brake.rotation.x], [2, 0, 0.4, 0]);
});

test('in the mountains a small wheel turns faster than the big one it stands in for', () => {
  const drive = createMountainDrive({ height: () => 0 });
  const [small, big] = [0.2, 0.393].map((radius) => Object.assign(new THREE.Group(), { userData: { radius } }));
  small.position.set(0.7, 0.2, 1.1);
  big.position.set(-0.7, 0.393, 1.1);
  drive.vehicle.wheels.forEach((wheel) => { wheel.angle = 10; });
  drive.pose(new THREE.Group(), [small, big]);
  assert.ok(Math.abs(small.rotation.x * 0.2 - big.rotation.x * 0.393) < 1e-9);
  assert.ok(small.rotation.x > 19);
});

for (const [id, at, tilt] of [['mercedes-560sel', [0.364, 0.87, 0.476], 0.243], ['mclaren-p1', [0.34, 0.655, 0.44], 0.384], ['volkswagen-kombi', [0.36, 1.13, 1.48], 0.951]]) {
  test(`${id} steering wheel turns around its column`, async () => {
    const car = new THREE.Group().add(await loadShape(id));
    const steering = mountSteering(car, { at, tilt });
    const wheel = steering.children[0];
    const before = centre(wheel);
    steering.rotation.z = Math.PI;
    car.updateMatrixWorld(true);
    assert.ok(centre(wheel).distanceTo(before) < 0.06);
  });
}

test('the BMW is assembled at its real size, with a wheel and brake at each corner', async () => {
  const car = assembleBmw(await loadShape('bmw-e30'));
  const box = new THREE.Box3().setFromObject(car);
  const middle = box.getCenter(new THREE.Vector3());
  assert.ok(Math.abs(box.max.z - box.min.z - 6.863) < 0.001);
  for (const [corner, x, z] of [['FL', 1, 1], ['FR', -1, 1], ['RL', 1, -1], ['RR', -1, -1]]) {
    for (const part of ['wheel', 'brake']) {
      const mesh = car.children.find(({ name }) => name.startsWith(corner + part));
      const at = centre(mesh).sub(middle);
      assert.deepEqual([Math.sign(at.x), Math.sign(at.z)], [x, z], corner + part);
      assert.equal(mesh.geometry.groups.length, mesh.material.length);
    }
    const { geometry, material } = car.children.find(({ name }) => name.startsWith(`${corner}wheel`));
    assert.equal(geometry.index, null);
    assert.ok(material.some(({ name }) => name.startsWith('rubber')));
  }
});

test('the mountain physics has the size of the Thar it drives', async () => {
  const car = new THREE.Group().add(await loadShape('thar'));
  const size = new THREE.Box3().setFromObject(car, true).getSize(new THREE.Vector3());
  car.children[0].scale.multiplyScalar(3.99 / Math.max(size.x, size.z));
  const box = new THREE.Box3().setFromObject(car, true);
  const middle = box.getCenter(new THREE.Vector3()).setY(box.min.y);
  car.children[0].position.sub(middle);
  const { wheels, wheelRadius } = createVehicle({});
  for (const pivot of pivotWheels(car)) {
    const wheel = wheels.find(({ id }) => pivot.children[0].name.startsWith(`wheel_${id}`));
    assert.ok(Math.abs(wheel.at.x + MASS_CENTRE.x - pivot.position.x) < 0.02);
    assert.ok(Math.abs(wheel.at.z + MASS_CENTRE.z - pivot.position.z) < 0.02);
    assert.ok(Math.abs(wheelRadius - pivot.userData.radius) < 0.005);
  }
});

test('the Hunter has two wheel pivots with independent tyre and rim geometry', async () => {
  const bike = await loadShape('hunter-350');
  groupHunterWheels(bike);
  const [front, rear] = pivotWheels(new THREE.Group().add(bike));
  assert.equal(front.children[0].name, 'wheel_front');
  assert.equal(rear.children[0].name, 'wheel_rear');
  assert.ok(front.position.z > 0.6 && rear.position.z < -0.5);
  for (const [pivot, name] of [[front, 'std_C01_Parts_13_127Shape-0'], [rear, 'std_C01_Parts_13_137Shape-0']]) {
    const rim = pivot.getObjectByName(name);
    assert.ok(rim);
    const before = rim.getWorldQuaternion(new THREE.Quaternion());
    pivot.rotateX(0.7);
    assert.ok(Math.abs(rim.getWorldQuaternion(new THREE.Quaternion()).angleTo(before) - 0.7) < 1e-6);
    assert.ok(pivot.getObjectByName('polySurface94Shape-0').geometry.index.count > 0);
  }
});

test('the Hunter bars, fork and hands steer together while the front wheel rolls', async () => {
  const bike = await loadShape('hunter-350');
  groupHunterWheels(bike);
  const [front, rear] = pivotWheels(new THREE.Group().add(bike));
  const steering = mountHunterSteering(bike, front);
  const rider = mountHunterRider(bike, steering, new THREE.Texture());
  const bars = steering.getObjectByName('Handal_Default');
  const fork = steering.getObjectByName('common2_Side39Shape-0');
  const [glove] = steering.children.filter(({ name }) => name === 'Glove');
  const sleeve = bike.getObjectByName('Forearm');
  const before = [bars, fork, front, rear].map(centre);
  const axle = (wheel) => new THREE.Vector3(1, 0, 0).applyQuaternion(wheel.getWorldQuaternion(new THREE.Quaternion()));
  turnHunterSteering(steering, 0.5);
  rider.pose();
  bike.updateWorldMatrix(true, true);
  [bars, fork, front].forEach((part, i) => assert.ok(centre(part).distanceTo(before[i]) > 0.02));
  assert.ok(centre(rear).distanceTo(before[3]) < 1e-8);
  const cuff = sleeve.localToWorld(new THREE.Vector3(0, 1, 0));
  assert.ok(cuff.distanceTo(glove.getWorldPosition(new THREE.Vector3())) < 1e-8);
  const steered = axle(front);
  assert.ok(steered.y < -0.1 && steered.z < -0.3);
  assert.deepEqual(axle(rear).toArray(), [1, 0, 0]);
  front.rotation.x += Math.PI;
  assert.ok(axle(front).distanceTo(steered) < 1e-8);
  turnHunterSteering(steering, -0.5);
  assert.ok(axle(front).y > 0.1 && axle(front).z > 0.3);
  turnHunterSteering(steering, 0);
  assert.ok(axle(front).distanceTo(new THREE.Vector3(1, 0, 0)) < 1e-8);
});

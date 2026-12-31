import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { greyTyres, standOnWheels, steelRims } from './trafficModels.js';

function wheelAt(y, z, r) {
  const wheel = new THREE.Object3D();
  wheel.position.set(0, y, z);
  wheel.userData.r = r;
  return wheel;
}

function nodesOf(name) {
  const file = readFileSync(new URL(`../../public/models/traffic/${name}.glb`, import.meta.url));
  return JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)));
}

test('a model with one wheel in the air is tipped until both tyres touch the road', () => {
  const body = new THREE.Group().add(wheelAt(0.304, 0.696, 0.304), wheelAt(0.364, -0.636, 0.304));
  standOnWheels([body], body.children);
  body.updateMatrixWorld(true);
  for (const wheel of body.children) assert.ok(Math.abs(wheel.getWorldPosition(new THREE.Vector3()).y - wheel.userData.r) < 0.001);
});

test('black tyres become dark grey and rims keep their colour', () => {
  const colors = new THREE.BufferAttribute(new Uint16Array([0, 0, 0, 30000, 30000, 30000]), 3, true);
  greyTyres(colors);
  assert.ok(Math.abs(colors.getX(0) - 0.02) < 0.001);
  assert.equal(colors.array[3], 30000);
});

test('a wheel that is black all over gets a steel rim and keeps its black tyre', () => {
  const wheel = (shade) => new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 0.5, 0, 0, 1, 0, 0, 0, 1], 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(new Array(18).fill(shade), 3));
  const black = steelRims(wheel(0.02), 1).attributes.color;
  assert.ok(black.getX(0) > 0.15 && black.getX(1) > 0.15 && black.getX(4) < 0.03);
  assert.ok(Math.abs(steelRims(wheel(0.5), 1).attributes.color.getX(0) - 0.5) < 1e-6);
});

test('every turning part of a traffic model is round about its axle', () => {
  for (const name of ['auto', 'bus', 'truck', 'pulsar', 'vespa', 'eeco', 'zen', 'thar']) {
    const { nodes, meshes, accessors } = nodesOf(name);
    const wheels = nodes.filter((node) => node.name?.startsWith('wheel_'));
    assert.ok(wheels.length >= 2, name);
    for (const { name: part, extras, children } of wheels) {
      const { min, max } = accessors[meshes[nodes[children[0]].mesh].primitives[0].attributes.POSITION];
      for (const reach of [-min[1], max[1], -min[2], max[2]]) assert.ok(Math.abs(reach - extras.r) < 0.02, `${name} ${part} reaches ${reach}, not ${extras.r}`);
    }
  }
});

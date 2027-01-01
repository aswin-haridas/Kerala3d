import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { createRearMirror, mirrorPlace } from './rearMirror.js';

function setUp() {
  const drawn = [];
  const grass = { visible: true };
  const scene = new Scene();
  const seat = new Group();
  scene.add(seat);
  const renderer = {
    shadowMap: { autoUpdate: true }, getRenderTarget: () => null, setRenderTarget() {},
    render: (_, camera) => drawn.push({ camera, grass: grass.visible, shadows: renderer.shadowMap.autoUpdate }),
  };
  const mirror = createRearMirror({ renderer, scene, camera: new PerspectiveCamera(), seat, hidden: () => [grass] });
  return { drawn, grass, mirror, renderer, scene, seat };
}

test('the mirror draws every second frame while on, and puts everything back', () => {
  const { drawn, grass, mirror, renderer } = setUp();
  mirror.fit([0.34, 1.13, -0.22], 4.35);
  for (let i = 0; i < 4; i++) mirror.update(true);
  mirror.update(false);
  assert.equal(drawn.length, 2);
  assert.deepEqual([drawn[0].grass, drawn[0].shadows], [false, false]);
  assert.deepEqual([grass.visible, renderer.shadowMap.autoUpdate], [true, true]);
});

test('its camera looks back from behind the car, and the glass turns towards the driver', () => {
  const { drawn, mirror, scene, seat } = setUp();
  const eye = [0.34, 1.13, -0.22];
  mirror.fit(eye, 4.35);
  mirror.update(true);
  scene.updateMatrixWorld();
  const { camera } = drawn[0];
  assert.ok(camera.position.z < -4.35 / 2);
  assert.ok(camera.getWorldDirection(new Vector3()).z < -0.99);
  const facing = new Vector3(0, 0, 1).applyQuaternion(seat.children[0].quaternion);
  const [x, , z] = mirrorPlace(eye);
  const toDriver = new Vector3(eye[0] - x, 0, eye[2] - z).normalize();
  assert.ok(facing.dot(toDriver) > 0.94);
  assert.ok(facing.dot(toDriver) < facing.dot(new Vector3(0, 0, -1)) + 0.01);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createTyreMarks, markStrength } from './tyreMarks.js';

const mockScene = () => ({ added: [], add(obj) { this.added.push(obj); } });

test('markStrength stays quiet when parked or cruising straight on tarmac', () => {
  assert.equal(markStrength({ speed: 0, handbrake: true, rear: true }), 0);
  assert.equal(markStrength({ speed: 12, slip: 0.2, accel: 1, braking: false, handbrake: false, rear: true }), 0);
});

test('markStrength responds to handbrake, lateral slip, hard braking and dirt', () => {
  assert.ok(markStrength({ speed: 10, handbrake: true, rear: true }) > 0.5);
  assert.equal(markStrength({ speed: 10, handbrake: true, rear: false }), 0);
  assert.ok(markStrength({ speed: 10, slip: 4, rear: true }) > markStrength({ speed: 10, slip: 4, rear: false }));
  assert.ok(markStrength({ speed: 12, braking: true, accel: -12, rear: false }) > 0.3);
  assert.ok(markStrength({ speed: 10, offRoad: true, rear: false }) > 0.2);
});

test('markStrength follows mountain wheel contact, slip, mud and sink', () => {
  assert.equal(markStrength({ wheel: { contact: false, slip: 5, ground: { mud: 1 }, sink: 0.05 } }), 0);
  assert.equal(markStrength({ wheel: { contact: true, slip: 0.2, ground: { mud: 0 }, sink: 0 } }), 0);
  assert.ok(markStrength({ wheel: { contact: true, slip: 3, ground: { mud: 0 }, sink: 0 } }) > 0.3);
  assert.ok(markStrength({ wheel: { contact: true, slip: 0, ground: { mud: 0.8 }, sink: 0 } }) > 0.5);
  assert.ok(markStrength({ wheel: { contact: true, slip: 0, ground: { mud: 0 }, sink: 0.04 } }) > 0.3);
});

test('createTyreMarks emits upward-facing quads, feathers ends, breaks on teleport and wraps cleanly', () => {
  const scene = mockScene();
  const marks = createTyreMarks(scene, 4);
  assert.equal(scene.added.length, 1);

  marks.step([{ id: 0, x: 0, y: 0, z: 0, width: 0.22, strength: 0.6, dirt: false }]);
  assert.equal(marks.count(), 0);

  // Move forward +Z by 1 m — first quad feathers in from alpha 0 to 0.6.
  marks.step([{ id: 0, x: 0, y: 0, z: 1, width: 0.22, strength: 0.6, dirt: false }]);
  assert.equal(marks.count(), 1);
  const { position, color, index } = marks.mesh.geometry.attributes.position
    ? { position: marks.mesh.geometry.attributes.position, color: marks.mesh.geometry.attributes.color, index: marks.mesh.geometry.index }
    : {};
  const a = new THREE.Vector3().fromBufferAttribute(position, index.getX(0));
  const b = new THREE.Vector3().fromBufferAttribute(position, index.getX(1));
  const c = new THREE.Vector3().fromBufferAttribute(position, index.getX(2));
  const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
  assert.ok(normal.y > 0, `expected upward normal, got ${normal.y}`);
  assert.equal(color.getW(0), 0);
  assert.ok(Math.abs(color.getW(2) - 0.6) < 1e-5);

  // Release skid — emits fade-out quad ending at alpha 0.
  marks.step([{ id: 0, x: 0, y: 0, z: 2, width: 0.22, strength: 0, dirt: false }]);
  assert.equal(marks.count(), 2);
  assert.equal(color.getW(4 + 2), 0);

  // Stationary noise doesn't add quads.
  marks.step([{ id: 0, x: 0, y: 0, z: 2, width: 0.22, strength: 0.5, dirt: false }]);
  marks.step([{ id: 0, x: 0, y: 0, z: 2.05, width: 0.22, strength: 0.5, dirt: false }]);
  assert.equal(marks.count(), 2);

  // Teleport (> MAX_GAP) breaks the trail without adding a quad across the map.
  marks.step([{ id: 0, x: 50, y: 0, z: 50, width: 0.22, strength: 0.5, dirt: false }]);
  assert.equal(marks.count(), 2);

  // Ring buffer wraps cleanly at maxSegments = 4.
  for (let i = 1; i <= 5; i++) {
    marks.step([{ id: 0, x: 50, y: 0, z: 50 + i, width: 0.22, strength: 0.5, dirt: false }]);
  }
  assert.equal(marks.count(), 4);
  assert.equal(marks.mesh.geometry.drawRange.count, 4 * 6);
});

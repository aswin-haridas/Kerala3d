import assert from 'node:assert/strict';
import test from 'node:test';
import { blendOrbits, createBoom, easeInOut, orbitAround } from './cameraGlide.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
const front = { turn: 0.7, distance: 5, height: 1.3 };
const behind = { turn: -Math.PI, distance: 7, height: 4 };

test('a glide starts at the menu view and ends behind the car', () => {
  assert.deepEqual(blendOrbits(front, behind, 0), front);
  const end = blendOrbits(front, behind, 1);
  near(Math.sin(end.turn), Math.sin(behind.turn));
  near(Math.cos(end.turn), Math.cos(behind.turn));
  near(end.distance, 7);
});

test('a glide swings the short way round without cutting through the car', () => {
  for (let share = 0; share <= 1; share += 0.05) {
    const { turn, distance } = blendOrbits(front, behind, easeInOut(share));
    assert.ok(turn >= 0.7 - 1e-9 && turn <= Math.PI + 1e-9);
    assert.ok(distance >= 5 - 1e-9);
  }
});

test('an orbit is measured from the way the car faces', () => {
  const orbit = orbitAround({ x: 10, y: 2, z: 20, heading: Math.PI / 2 }, { x: 15, y: 3, z: 20 });
  near(orbit.turn, 0);
  near(orbit.distance, 5);
  near(orbit.height, 1);
});

test('the camera does not shake when buildings flicker in and out of its way', () => {
  const boom = createBoom();
  const reaches = Array.from({ length: 120 }, (_, i) => boom(7, i % 2 ? 7 : 3, 1 / 60));
  reaches.slice(1).forEach((reach, i) => assert.ok(reach <= reaches[i] + 1e-9));
  assert.ok(Math.abs(reaches.at(-1) - 3) < 0.01);
  for (let i = 0; i < 180; i++) boom(7, 7, 1 / 60);
  assert.equal(boom(7, 7, 1 / 60), 7);
});

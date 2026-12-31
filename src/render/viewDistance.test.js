import assert from 'node:assert/strict';
import test from 'node:test';
import { matchViewDistance, setViewDistance, view, viewDistanceFor } from './viewDistance.js';

const COMPUTERS = [
  ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x2503) Direct3D11)', 12, 8, 'high'],
  ['ANGLE (AMD, AMD Radeon RX 6600 (0x73FF) Direct3D11)', 12, 8, 'high'],
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)', 14, 8, 'high'],
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)', 10, 8, 'medium'],
  ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x2503) Direct3D11)', 4, 8, 'medium'],
  ['ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x9A49) Direct3D11)', 8, 8, 'medium'],
  ['Apple GPU', 8, undefined, 'medium'],
  ['ANGLE (Intel, Intel(R) UHD Graphics 620 (0x5917) Direct3D11)', 8, 8, 'low'],
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)', 8, 4, 'low'],
  ['Google SwiftShader', 16, 8, 'low'],
];

test('view distance suits the computer', () => {
  COMPUTERS.forEach(([gpu, cores, memory, expected]) => assert.equal(viewDistanceFor({ gpu, cores, memory }), expected, gpu));
});

test('a chosen view distance is kept until Auto is chosen again', () => {
  setViewDistance('low');
  matchViewDistance({ gpu: 'NVIDIA GeForce RTX 4070', cores: 16, memory: 8 });
  assert.equal(view.name, 'low');
  setViewDistance('auto');
  assert.equal(view.name, 'high');
  assert.equal(view.far, 15000);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { SPECIES } from '../src/world/tiles.js';
import { PLANTING, speciesFor } from './planting.mjs';

test('every mix adds up and only names known species', () => {
  Object.values(PLANTING).forEach(({ mix }) => {
    assert.ok(Math.abs(Object.values(mix).reduce((a, b) => a + b) - 1) < 1e-9);
    Object.keys(mix).forEach((name) => assert.ok(SPECIES.includes(name)));
  });
});

test('species follow the place, and paddies and pitches stay bare', () => {
  assert.equal(SPECIES[speciesFor('shore', 0.5)], 'palm');
  assert.equal(SPECIES[speciesFor('homes', 0.5)], 'jackfruit');
  assert.equal(SPECIES[speciesFor('homes', 0.7)], 'mango');
  assert.equal(SPECIES[speciesFor('forest', 0.99999)], 'palm');
  assert.equal(PLANTING.paddy.chance + PLANTING.pitch.chance, 0);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { Color, ShaderChunk } from 'three';
import { createSurroundings, groundRadiance, treelineHeight } from './surroundings.js';

test('reflected ground is brightest under a high sun and still lit by the sky at night', () => {
  const white = new Color(1, 1, 1);
  const [noon] = groundRadiance(white, 14, 0.95, 0.3);
  const [dusk] = groundRadiance(white, 14, 0.1, 0.3);
  const [night] = groundRadiance(white, 1, -0.02, 0.3);
  assert.ok(noon > dusk && dusk > night && night > 0);
});

test('the reflected treeline joins up and always rises above the ground', () => {
  assert.ok(Math.abs(treelineHeight(0) - treelineHeight(1)) < 1e-9);
  for (let i = 0; i < 200; i++) assert.ok(treelineHeight(i / 200) > -0.1);
  assert.equal(createSurroundings().group.children.length, 2);
});

test('shiny reflections are brightened once, without touching the light on matt surfaces', () => {
  assert.equal(ShaderChunk.envmap_physical_pars_fragment.split('envMapIntensity * 3.2').length, 2);
});

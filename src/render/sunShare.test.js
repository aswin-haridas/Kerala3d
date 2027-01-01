import assert from 'node:assert/strict';
import test from 'node:test';
import { ShaderLib } from 'three';
import { keepSunShare } from './sunShare.js';

test('every lit shader keeps its share of direct light, once', () => {
  keepSunShare();
  keepSunShare();
  for (const name of ['standard', 'physical', 'lambert', 'phong', 'toon']) {
    const { fragmentShader } = ShaderLib[name];
    assert.equal(fragmentShader.split('gl_FragColor.a = 1.0 + clamp(').length, 2, name);
    for (const light of ['reflectedLight', 'totalEmissiveRadiance']) assert.ok(fragmentShader.includes(`vec3 ${light}`) || fragmentShader.includes(`ReflectedLight ${light}`), name);
  }
  assert.ok(!ShaderLib.basic.fragmentShader.includes('1.0 + clamp('));
});

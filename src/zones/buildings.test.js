import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { HOME } from '../world/mapData.js';
import { tileKey } from '../world/tiles.js';
import { buildBuildings } from './buildings.js';
import { roadClearance } from './roads.js';

const context2d = new Proxy({}, { get: () => () => {}, set: () => true });
globalThis.document = { createElement: () => ({ getContext: () => context2d }) };

const TILES = new URL('../../public/tiles/', import.meta.url);
const EVERY = 25;
const CROWDED = ['-4_13', '-4_27', '5_-10', '5_-15', '5_-20', '6_19', '7_-8', '9_-5'];
const keys = [...new Set([
  ...CROWDED,
  ...readdirSync(TILES).map((file) => file.replace('.json', '')).sort().filter((_, i) => i % EVERY === 0),
])].filter((key) => key !== tileKey(HOME.x, HOME.z)); // the home needs a real browser canvas

const material = new THREE.MeshStandardMaterial();
const materials = new Proxy({ roofs: { tile: material, sheet: material } }, { get: (known, name) => known[name] ?? material });

function buildTile(key) {
  const scene = new THREE.Group();
  const { buildings } = JSON.parse(readFileSync(new URL(`${key}.json`, TILES)));
  const context = { materials, culler: { add() {} }, colliders: { add() {}, blocks: () => false }, animatables: { signGlow: 0.25, signMats: new Set() } };
  [...buildBuildings(scene, context, key, buildings)];
  return scene;
}

/** Outlines of every box, roof face and sign in the scene, as loops of points. */
function* outlines(scene) {
  const matrix = new THREE.Matrix4();
  for (const mesh of scene.children) {
    if (mesh.isInstancedMesh) {
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        yield [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, z]) => new THREE.Vector3(x, 0, z).applyMatrix4(matrix));
      }
      continue;
    }
    mesh.updateMatrix();
    const { index, attributes: { position } } = mesh.geometry;
    const corner = (i) => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrix);
    for (let i = 0; i < (index ?? position).count; i += 3) yield [corner(i), corner(i + 1), corner(i + 2)];
  }
}

const TOUCHING = 0.02;
function standsOnRoad(outline) {
  const [first] = outline;
  const size = Math.max(...outline.map((p) => Math.hypot(p.x - first.x, p.z - first.z)));
  if (roadClearance(first.x, first.z) > size) return false;
  return outline.some((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)) || 1;
    return Array.from({ length: steps }, (_, step) => step / steps)
      .some((t) => roadClearance(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) < -TOUCHING);
  });
}

test('no part of a building stands on or hangs over a road', () => {
  let parts = 0;
  const overlaps = keys.flatMap((key) => [...outlines(buildTile(key))].filter((outline) => {
    parts++;
    return standsOnRoad(outline);
  }).map(([p]) => `${key} at ${p.toArray().map((value) => value.toFixed(1))}`));
  assert.ok(parts > 100000);
  assert.deepEqual(overlaps, []);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import sites from './sites.json' with { type: 'json' };
import { overlapsBox } from '../geometry/grid.js';
import { createKit } from './kit.js';
import { loadPlace } from './attractions.js';
import { drawnRoads, standingOnRoads } from './roadCheck.js';
import * as THREE from 'three';

test('kit merges parts and only blocks the way at ground level', () => {
  const kit = createKit();
  kit.box({ width: 4, height: 3, depth: 2, x: 10 });
  kit.gableRoof({ width: 5, height: 2, depth: 3, x: 10, y: 3 });
  kit.box({ width: 1, height: 1, depth: 1, y: 6 });
  kit.hipRoof({ width: 6, height: 2, depth: 4, y: 3 });
  kit.wall({ points: [[0, 0], [0, 10], [10, 10]], height: 2, thickness: 1 });
  const { geometry, colliders } = kit.finish();
  assert.equal(colliders.length, 3);
  assert.ok(overlapsBox(0, 5, 0.1, colliders[1]) && !overlapsBox(5, 5, 0.1, colliders[1]));
  const { min, max } = geometry.boundingBox;
  assert.equal(max.y, 7);
  assert.ok(min.y >= 0);
});

test('walls open where a road passes through', () => {
  const kit = createKit([[0, -10, 0, 10, 5]]);
  kit.wall({ points: [[-30, 0], [30, 0]], height: 6, thickness: 2 });
  const { colliders } = kit.finish();
  assert.equal(colliders.length, 2);
  assert.ok(!colliders.some((box) => overlapsBox(0, 0, 3, box)));
  assert.ok(colliders.some((box) => overlapsBox(-20, 0, 0.5, box)));
});

for (const site of sites) {
  test(`${site.name} is a valid attraction`, async () => {
    const { geometry, colliders } = await loadPlace(site.id);
    const { min, max } = geometry.boundingBox;
    assert.ok([...min, ...max].every(Number.isFinite), 'every part needs finite numbers');
    assert.ok(geometry.attributes.position.count / 3 <= 60000, 'keep it under 60,000 triangles');
    assert.ok(Math.max(-min.x, max.x, -min.z, max.z) <= site.radius * 1.35, `stay within ${site.radius} m of the centre`);
    assert.ok(max.x - min.x > 10 && max.z - min.z > 10 && max.y > 3, 'use real sizes in metres');
    assert.ok(min.y >= -1, 'keep parts above the ground');
    const [x, z] = site.start;
    assert.ok(!colliders.some((box) => overlapsBox(x, z, 3, { ...box, x: box.x + site.x, z: box.z + site.z })), 'the arrival point must stay clear');
    const blocked = site.roads.find(([ax, az, bx, bz]) => [0, 0.25, 0.5, 0.75].some((share) => (
      colliders.some((box) => overlapsBox(ax + (bx - ax) * share, az + (bz - az) * share, 1.5, box)))));
    assert.ok(!blocked, `a solid part blocks the car road at ${blocked}`);
    const reach = site.radius * 1.35;
    const roads = drawnRoads({ x0: site.x - reach, x1: site.x + reach, z0: site.z - reach, z1: site.z + reach })
      .map(([ax, az, bx, bz, width]) => [ax - site.x, az - site.z, bx - site.x, bz - site.z, width]);
    assert.deepEqual(standingOnRoads(new THREE.Mesh(geometry), colliders, roads), []);
  });
}

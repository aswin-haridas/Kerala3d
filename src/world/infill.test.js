import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { closestOnSegment, insidePolygon } from '../geometry/polyline.js';
import { infillBuildings } from './infill.js';

const readCell = (key) => {
  const pack = key.split('_').map((n) => Math.floor(n / 4)).join('_');
  return JSON.parse(gunzipSync(readFileSync(new URL(`../../public/kerala/${pack}.bin`, import.meta.url))))[key];
};
const bend = [45, 500, 5000, 3000, 5000, 3400, 5300, 3500, 9000];
const CELLS = {
  'synthetic bend and crossroads': ['0_0', [bend, [65, 500, 7000, 9500, 7200], [48, 6000, 500, 6000, 9500], [-38, [5800, 3000, 5800, 3100, 5900, 3100, 5900, 3000]]]],
  ...Object.fromEntries(['21_80', '-116_-206', '-44_-101', '-48_-98'].map((key) => [key, [key, readCell(key)]])),
};

const pointsOf = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]);
const edgesOf = (ring) => ring.map((point, i) => [point, ring[(i + 1) % ring.length]]);
const turn = ([ax, az], [bx, bz], [x, z]) => Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax));
const crosses = ([a, b], [c, d]) => turn(a, b, c) !== turn(a, b, d) && turn(c, d, a) !== turn(c, d, b);
const apart = (one, two) => (crosses(one, two) ? 0 : Math.min(
  ...one.map(([x, z]) => closestOnSegment(x, z, ...two).distance),
  ...two.map(([x, z]) => closestOnSegment(x, z, ...one).distance),
));
const mayTouch = (ring, others) => {
  const [x, z] = ring[0];
  return others.filter(([a, b]) => closestOnSegment(x, z, a, b).distance < 400);
};
const overlap = (one, two) => insidePolygon(...one[0], two) || insidePolygon(...two[0], one)
  || edgesOf(one).some((edge) => edgesOf(two).some((other) => crosses(edge, other)));

for (const [name, [key, records]] of Object.entries(CELLS)) {
  test(`infill keeps clear of roads and buildings: ${name}`, () => {
    const before = JSON.stringify(records);
    const added = infillBuildings(records, key);
    assert.deepEqual(infillBuildings(records, key), added);
    assert.equal(JSON.stringify(records), before);
    assert.ok(added.length > 5 && added.length <= 240, `${added.length} added`);

    const segments = records.filter(([value]) => value > 0).flatMap(([width, ...flat]) => (
      pointsOf(flat).slice(1).map((end, i) => [pointsOf(flat.slice(i * 2, i * 2 + 2))[0], end, width])
    ));
    const rings = records.filter(([value]) => value < 0).map(([, ring]) => pointsOf(ring));
    for (const [height, flat] of added) {
      assert.ok([-38, -70, -102].includes(height) && flat.every(Number.isInteger));
      const ring = pointsOf(flat);
      for (const [x, z] of ring) assert.equal(`${Math.floor(x / 10400)}_${Math.floor(z / 10400)}`, key);
      for (const [a, b, width] of mayTouch(ring, segments)) {
        for (const edge of edgesOf(ring)) assert.ok(apart(edge, [a, b]) >= width / 2 + 10, `${flat} on road ${a} ${b}`);
      }
      for (const other of rings) assert.ok(!overlap(ring, other), `${flat} on building ${other}`);
      rings.push(ring);
    }
  });
}

test('infill leaves mountains, wide roads and empty cells alone', () => {
  assert.deepEqual(infillBuildings([], '0_0'), []);
  assert.deepEqual(infillBuildings([[65, 500, 5000, 9500, 5000]], '0_0'), []);
  assert.deepEqual(infillBuildings([[45, 832500, 5000, 841500, 5000], [45, 836000, 500, 836000, 9500]], '80_0'), []);
});

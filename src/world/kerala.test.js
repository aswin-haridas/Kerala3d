import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { createTileStream } from './streaming.js';
import sites from '../attractions/sites.json' with { type: 'json' };
import { DAM_STARTS } from '../dams/dams.js';
import { SIGHT_STARTS } from '../sights/sights.js';
import { buildCell, nearestRoad, packKey, starts, inOriginal } from './kerala.js';
import { clearRuns, roadsNear } from './keralaDetail.js';

test('negative cell coordinates use floor division', () => {
  assert.equal(packKey(-1, -5), '-1_-2');
});

test('each district, mountain, dam, sight, airport, stadium, and Fort Kochi start has drivable road geometry and finite meshes', () => {
  assert.equal(Object.keys(starts).length, 30 + sites.length + Object.keys({ ...DAM_STARTS, ...SIGHT_STARTS }).length);
  for (const [name, [x, z]] of Object.entries(starts)) {
    const i = Math.floor(x / 1040),
      j = Math.floor(z / 1040);
    const path = new URL('../../public/kerala/' + packKey(i, j) + '.bin', import.meta.url);
    const data = JSON.parse(gunzipSync(readFileSync(path)));
    const { mesh, roads } = buildCell(data[i + '_' + j]);
    assert.ok(roads.length > 0, name);
    const { array } = mesh.geometry.attributes.position;
    assert.ok(array.every((n) => Math.abs(n) < 5000), name + ' keeps vertices near the cell origin');
    mesh.geometry.dispose();
  }
});

test('fast travel lands on the nearest road, facing along it, and ignores buildings', () => {
  const road = [45, 900000, 0, 901000, 0];
  const building = [-50, [900400, 200, 900600, 200, 900600, 400]];
  const hit = nearestRoad([building, [45, 900000, 5000, 901000, 5000], road], 90050, 30);
  assert.deepEqual([hit.x, hit.z, hit.distance], [90050, 0, 30]);
  assert.ok(Math.abs(hit.yaw - Math.PI / 2) < 1e-9);
  assert.equal(nearestRoad([building], 90050, 30).distance, Infinity);
});

test('building wall colliders follow the footprint and leave courtyards open', () => {
  const { colliders } = buildCell([[-50, [90000, 90000, 90300, 90000, 90300, 90300, 90000, 90300]]]);
  assert.ok(colliders.blocks(9015, 9000, 1));
  assert.ok(!colliders.blocks(9015, 9015, 1));
  assert.ok(inOriginal(0, 0));
});

test('loading finishes when no detailed tile is nearby', () => {
  const stream = createTileStream({}, {}, ['0_0']);
  const [x, z] = starts.Thiruvananthapuram;
  stream.update(x, z, false, 0);
  assert.equal(stream.loadedShare(1000), 1);
});

test('painted lines stop where another road crosses, but run on into a continuing road', () => {
  const roads = [[0, 0, 60, 0, 7, 'main'], [30, 0, 30, 40, 5, 'side'], [60, 0, 90, 0, 7, 'next']];
  const runs = (offset) => clearRuns([0, offset], [1, 0], 60, 'main', roadsNear(roads));
  assert.deepEqual(runs(-3), [[0, 60]]);
  const [first, second, ...rest] = runs(3);
  assert.equal(rest.length, 0);
  assert.ok(first[1] <= 28.5 && second[0] >= 31.5 && second[1] === 60, `${first} ${second}`);
});

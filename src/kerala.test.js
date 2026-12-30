import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { createTileStream } from './streaming.js';
import { buildCell, packKey, starts, inOriginal } from './kerala.js';

test('negative cell coordinates use floor division', () => {
  assert.equal(packKey(-1, -5), '-1_-2');
});

test('each district and mountain start has drivable road geometry and finite meshes', () => {
  assert.equal(Object.keys(starts).length, 16);
  for (const [name, [x, z]] of Object.entries(starts)) {
    const i = Math.floor(x / 1040),
      j = Math.floor(z / 1040);
    const path = new URL('../public/kerala/' + packKey(i, j) + '.bin', import.meta.url);
    const data = JSON.parse(gunzipSync(readFileSync(path)));
    const { mesh, roads } = buildCell(data[i + '_' + j]);
    assert.ok(roads.length > 0, name);
    const { array } = mesh.geometry.attributes.position;
    assert.ok(array.every((n) => Math.abs(n) < 5000), name + ' keeps vertices near the cell origin');
    mesh.geometry.dispose();
  }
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

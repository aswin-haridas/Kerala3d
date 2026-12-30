import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import index from '../../src/world/kerala.json' with { type: 'json' };

let cells = 0,
  footprints = 0,
  segments = 0;
assert.equal(Object.keys(index.starts).length, 14);
assert.equal(index.cellSize, 1040);
assert.equal(new Set(index.groups).size, index.groups.length);
const starts = new Set(
  Object.values(index.starts).map(([x, z]) => [Math.round(x * 10), Math.round(z * 10)].join()),
);
for (const name of index.groups) {
  assert.match(name, /^-?\d+_-?\d+$/);
  const file = new URL('../../public/kerala/' + name + '.bin', import.meta.url);
  assert.ok(statSync(file).size < 24 * 1024 ** 2);
  const data = JSON.parse(gunzipSync(readFileSync(file)));
  for (const [key, features] of Object.entries(data)) {
    assert.equal(
      key
        .split('_')
        .map((n) => Math.floor(n / 4))
        .join('_'),
      name,
    );
    cells++;
    for (const rec of features) {
      assert.ok(Number.isInteger(rec[0]) && rec[0] !== 0);
      if (rec[0] > 0) {
        assert.ok(rec.length >= 5 && rec.length % 2 === 1 && rec.every(Number.isSafeInteger));
        segments += (rec.length - 3) / 2;
        for (let i = 1; i < rec.length - 2; i += 2) {
          if (starts.size)
            starts.delete(Math.floor((rec[i] + rec[i + 2]) / 2) + ',' + Math.floor((rec[i + 1] + rec[i + 3]) / 2));
        }
      } else {
        assert.ok(rec.length >= 2);
        for (let i = 1; i < rec.length; i++)
          assert.ok(rec[i].length >= 6 && !(rec[i].length % 2) && rec[i].every(Number.isSafeInteger));
        footprints++;
      }
    }
  }
}
assert.equal(starts.size, 0, 'Each district start must coincide with a road segment');
assert.deepEqual({ segments, footprints }, index.counts);
assert.equal(cells, index.cells);
assert.ok(cells > 10000 && footprints > 100000 && segments > 100000);
console.log({ cells, segments, footprints, packs: index.groups.length });

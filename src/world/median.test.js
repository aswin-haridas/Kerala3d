import assert from 'node:assert/strict';
import test from 'node:test';
import { distance, lineLength } from '../geometry/polyline.js';
import { splitMedian } from './median.js';

test('median gaps end on the same curve as the adjoining barriers', () => {
  const centre = [[0, 0, 0], [0, 17, 2], [0, 60, 5], [10, 100, 7]];
  const { solids, gaps } = splitMedian(centre, [[0, 18], [0, 27], [0, 60]]);
  assert.equal(gaps.length, 2);
  assert.equal(solids.length, 3);
  assert.ok(Math.abs(lineLength(gaps[0]) - 27) < 1e-8);
  assert.ok(Math.abs(lineLength(gaps[1]) - 18) < 1e-8);
  gaps.forEach((gap, i) => {
    assert.equal(distance(solids[i].at(-1), gap[0]), 0);
    assert.deepEqual(gap.at(-1), solids[i + 1][0]);
  });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { moulded, splitFaces } from './bodywork.js';

const body = moulded([[-1, 0, 1, 0.5], [0, 0, 1, 0.6], [1, 0, 1, 0.5]]);

test('a moulded body faces outwards all round', () => {
  const { position, normal } = body.attributes;
  for (let i = 32; i < position.count - 32; i++) {
    const outward = position.getX(i) * normal.getX(i) + (position.getY(i) - 0.5) * normal.getY(i) + position.getZ(i) * normal.getZ(i);
    assert.ok(outward > 0);
  }
});

test('splitting a body into glass and paint keeps every face once', () => {
  const [glass, paint] = splitFaces(body, (x, y) => y > 0.5);
  assert.ok(glass.index.count > 0 && paint.index.count > 0);
  assert.equal(glass.index.count + paint.index.count, body.index.count);
});

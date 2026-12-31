import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { auditCell, roadGrid } from '../../scripts/kerala/audit.mjs';
import index from './kerala.json' with { type: 'json' };
import { buildCell } from './kerala.js';
import { DEFAULT_STYLE, isAreaStyle, placeTrees } from './keralaDetail.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/kerala/${name}.json`, import.meta.url)));
const square = (x, z, size) => [-60, [x, z, x + size, z, x + size, z + size, x, z + size]];
const road = [40, 900000, 900000, 901000, 900000];

test('every published area style is valid and belongs to a real area', () => {
  assert.ok(isAreaStyle(DEFAULT_STYLE));
  const areas = new Set(index.groups);
  for (const [key, style] of Object.entries(read('styles'))) assert.ok(areas.has(key) && isAreaStyle(style), key);
});

test('the audit removes blocking and repeated buildings and opens tight walls', () => {
  const records = [road, square(900400, 899950, 100), square(900700, 900008, 80), square(900200, 900300, 80), square(900200, 900300, 80)];
  assert.deepEqual(auditCell(records, roadGrid([records])), { remove: [1, 4], open: [2] });
});

test('removed and opened buildings no longer stop the car, and those moved off the road are solid', () => {
  const records = [road, square(900400, 899950, 100), square(900700, 900008, 80), square(900200, 900300, 80)];
  const before = buildCell(records).colliders;
  const after = buildCell(records, { remove: [1], open: [2, 3] }).colliders;
  assert.ok(before.blocks(90041, 89997, 1.5) && before.blocks(90024, 90030, 1));
  assert.ok(!after.blocks(90041, 89997, 1.5) && !after.blocks(90024, 90030, 1));
  assert.ok(!after.blocks(90074, 90001, 1) && after.blocks(90074, 90002.5, 1));
});

test('trees keep clear of roads', () => {
  const { roads, colliders } = buildCell([road]);
  const trees = placeTrees(roads, [], colliders, 3);
  assert.ok(trees.length > 0);
  assert.ok(trees.every(([, z]) => Math.abs(z - 90000) >= 4));
});

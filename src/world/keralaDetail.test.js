import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { auditCell, roadGrid } from '../../scripts/kerala/audit.mjs';
import index from './kerala.json' with { type: 'json' };
import { buildCell, cellRoads } from './kerala.js';
import { clearOutline, DEFAULT_STYLE, isAreaStyle, isOnRoad, placeTrees, ringsOf, roadsNear } from './keralaDetail.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/kerala/${name}.json`, import.meta.url)));
const square = (x, z, size) => [-60, [x, z, x + size, z, x + size, z + size, x, z + size]];
const road = [40, 900000, 900000, 901000, 900000];

test('every published area style is valid and belongs to a real area', () => {
  assert.ok(isAreaStyle(DEFAULT_STYLE));
  const areas = new Set(index.groups);
  for (const [key, style] of Object.entries(read('styles'))) assert.ok(areas.has(key) && isAreaStyle(style), key);
});

test('the audit removes blocking and repeated buildings', () => {
  const records = [road, square(900400, 899950, 100), square(900700, 900008, 80), square(900200, 900300, 80), square(900200, 900300, 80)];
  assert.deepEqual(auditCell(records, roadGrid([records])), [1, 4]);
});

test('removed buildings no longer stop the car, and those moved off the road are solid', () => {
  const records = [road, square(900400, 899950, 100), square(900700, 900008, 80), square(900200, 900300, 80)];
  const before = buildCell(records).colliders;
  const after = buildCell(records, { remove: [1] }).colliders;
  assert.ok(before.blocks(90041, 89997, 1.5) && before.blocks(90024, 90030, 1));
  assert.ok(!after.blocks(90041, 89997, 1.5) && after.blocks(90024, 90030, 1));
  assert.ok(!after.blocks(90074, 90001, 1) && after.blocks(90074, 90002.5, 1));
});

test('a wall with clear corners is cut back where a road ends inside it', () => {
  const lane = [40, 900000, 900000, 900300, 900000];
  const building = [-60, [900250, 899800, 900600, 899800, 900600, 900200, 900250, 900200]];
  const [end] = cellRoads([lane]);
  const mapped = ringsOf(building);
  assert.ok(isOnRoad(mapped, end));
  const cleared = clearOutline(mapped, roadsNear([end]));
  assert.ok(!isOnRoad(cleared, end));
  assert.deepEqual(cleared, [[[90032.5, 89980], [90060, 89980], [90060, 90020], [90032.5, 90020]]]);
});

test('a road around a courtyard or inside it leaves the building whole', () => {
  const yard = ringsOf([-60, [0, 0, 600, 0, 600, 600, 0, 600], [100, 100, 500, 100, 500, 500, 100, 500]]);
  assert.equal(clearOutline(yard, roadsNear([[20, 30, 40, 30, 4], [-10, -5, 70, -5, 4]])), yard);
});

test('the audit removes a building that only a road of the next cell runs into', () => {
  const building = square(900400, 900010, 100);
  assert.deepEqual(auditCell([building], roadGrid([[building], [road]])), [0]);
  assert.deepEqual(auditCell([building], roadGrid([[building]])), []);
  assert.deepEqual(auditCell([road, building], roadGrid([[road, building]])), []);
});

test('trees keep clear of roads', () => {
  const { roads, colliders } = buildCell([road]);
  const trees = placeTrees(roads, [], colliders, 3);
  assert.ok(trees.length > 0);
  assert.ok(trees.every(([, z]) => Math.abs(z - 90000) >= 4));
});

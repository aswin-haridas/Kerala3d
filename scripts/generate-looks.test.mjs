import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isAreaStyle } from '../src/world/keralaDetail.js';
import { fillMissing, makeArea, makeShopfront, roadKmOf } from './generate-looks.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url)));
const { tiles } = read('src/world/geo.json');
const { groups } = read('src/world/kerala.json');
const shopfronts = read('src/world/shopfronts.json');
const styles = read('public/kerala/styles.json');

const light = (hex) => hex.match(/\w\w/g).map((part) => (parseInt(part, 16) / 255) ** 2.2)
  .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0.05);
const contrast = (a, b) => Math.max(light(a) / light(b), light(b) / light(a));

function checkShopfront(style) {
  assert.deepEqual(Object.keys(style).sort(), ['canopy', 'prop', 'side', 'stripes', 'trim']);
  for (const color of [style.canopy, style.trim]) assert.match(color, /^#[0-9a-f]{6}$/i);
  assert.notEqual(style.canopy.toLowerCase(), style.trim.toLowerCase());
  assert.ok(['planter', 'bench', 'barrel'].includes(style.prop));
  assert.ok(Number.isInteger(style.stripes) && style.stripes >= 1 && style.stripes <= 5);
  assert.equal(Math.abs(style.side), 1);
}

const checkArea = (style) => assert.ok(isAreaStyle(style) && new Set(style.walls.map((color) => color.toLowerCase())).size === 4);

test('every tile and area has a valid look', () => {
  for (const key of tiles) checkShopfront(shopfronts[key]);
  for (const key of groups) checkArea(styles[key]);
});

test('generated looks repeat, stand out and differ from their neighbours', () => {
  for (const key of tiles) {
    const style = makeShopfront(key);
    checkShopfront(style);
    assert.deepEqual(makeShopfront(key), style);
    assert.ok(contrast(style.canopy, style.trim) > 3, `${key} ${style.canopy} ${style.trim}`);
    const [i, j] = key.split('_').map(Number);
    for (const next of [`${i + 1}_${j}`, `${i}_${j + 1}`, `${i + 1}_${j + 1}`]) assert.notEqual(makeShopfront(next).canopy, style.canopy);
  }
  for (const key of groups) {
    checkArea(makeArea(key, 5));
    assert.deepEqual(makeArea(key, 5), makeArea(key, 5));
  }
});

test('palms thin out in towns and in the mountains', () => {
  assert.ok(makeArea('0_0', 20).trees < makeArea('0_0', 2).trees);
  assert.equal(makeArea('20_0', 2).trees, 0);
  assert.ok(roadKmOf('16_42') > roadKmOf(groups[0]));
});

test('filling keeps what is there', () => {
  const { filled, added } = fillMissing({ a: 1 }, ['a', 'b'], () => 2);
  assert.deepEqual([filled, added], [{ a: 1, b: 2 }, 1]);
  assert.equal(fillMissing(filled, ['a', 'b'], () => 3).added, 0);
});

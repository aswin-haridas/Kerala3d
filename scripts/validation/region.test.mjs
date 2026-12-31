import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import geo from '../../src/world/geo.json' with { type: 'json' };
import { tileKey } from '../../src/world/tiles.js';
import { toWorld } from '../geometry.mjs';

test('the full 3 km radius around Ombrulla has playable squares and packaged scenery', () => {
  const [x, z] = toWorld([10.0344509, 76.337296]);
  const playable = new Set(geo.playable);
  for (let dx = -3000; dx <= 3000; dx += 50) {
    for (let dz = -3000; dz <= 3000; dz += 50) {
      if (Math.hypot(dx, dz) <= 3000) assert.ok(playable.has(tileKey(x + dx, z + dz)));
    }
  }
  for (const key of geo.tiles) assert.ok(existsSync(new URL(`../../public/tiles/${key}.json`, import.meta.url)), key);
});

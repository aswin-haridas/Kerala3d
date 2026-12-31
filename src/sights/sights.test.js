import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { inDeepWater, landHeight, setHeights } from '../offroad/mountains.js';
import { squareAt } from '../offroad/region.js';
import { buildFall } from './falls.js';
import { buildLandmark } from './landmarks.js';
import { BUILT, isSight, SIGHTS } from './sights.js';

function loadAt(x, z) {
  for (const dx of [-200, 200]) {
    for (const dz of [-200, 200]) {
      const name = squareAt(x + dx, z + dz);
      const file = new URL(`../../public/heights/${name}.bin`, import.meta.url);
      if (existsSync(file)) setHeights(name, gunzipSync(readFileSync(file)));
    }
  }
}

test('visitors arrive on dry land close to every famous place', () => {
  for (const { name, x, z, start } of SIGHTS) {
    loadAt(start[0], start[1]);
    assert.ok(!inDeepWater(start[0], start[1]), name);
    assert.ok(Math.hypot(start[0] - x, start[1] - z) < 1300, name);
    assert.ok(!BUILT.some((sight) => sight.name === name) || Math.hypot(start[0] - x, start[1] - z) > 25, name);
  }
});

for (const sight of BUILT) {
  test(`${sight.name} is built at its real size`, () => {
    const isFall = sight.kind === 'waterfall';
    const geometry = isFall ? buildFall(sight).cliff : buildLandmark(sight).geometry;
    assert.ok(geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(geometry.attributes.position.count / 3 < 30000);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    if (sight.kind === 'lighthouse') assert.ok(Math.abs(max.y - sight.height) < 3, `${max.y} m tall`);
    if (!isFall) return;
    assert.ok(min.y < -sight.height * 0.9);
    const [[ax, az], [bx, bz]] = sight.lip;
    assert.ok(Math.abs(Math.hypot(bx - ax, bz - az) - sight.width) < 1);
    const [dx, dz] = [(bx - ax) / sight.width, (bz - az) / sight.width];
    const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
    loadAt(x, z);
    const below = landHeight(x - dz * 20, z + dx * 20);
    assert.ok(sight.top - below > sight.height * 0.6, `the ground is only ${Math.round(sight.top - below)} m below the lip`);
    assert.ok(isSight(x, z));
  });
}

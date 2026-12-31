import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { lineLength } from '../geometry/polyline.js';
import { cutRoad, inDeepWater, landHeight, setHeights, tyreGround } from '../offroad/mountains.js';
import { squareAt } from '../offroad/region.js';
import { buildDam, section, valley } from './build.js';
import { crestAt, DAMS, LAKES, lakeAt } from './dams.js';
import { lakeGeometry, widen } from './show.js';

function loadAround(x, z, reach = 600) {
  for (const dx of [-reach, reach]) {
    for (const dz of [-reach, reach]) {
      const name = squareAt(x + dx, z + dz);
      const file = new URL(`../../public/heights/${name}.bin`, import.meta.url);
      if (existsSync(file)) setHeights(name, gunzipSync(readFileSync(file)));
    }
  }
}

/** A point on a dam's crest and the way that leads downstream from it. */
function middleOf({ crest }) {
  let left = lineLength(crest) / 2;
  for (let i = 1; ; i++) {
    const [[ax, az], [bx, bz]] = [crest[i - 1], crest[i]];
    const length = Math.hypot(bx - ax, bz - az);
    if (left > length) {
      left -= length;
      continue;
    }
    const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
    return { x: ax + dx * left, z: az + dz * left, dx, dz, outX: -dz, outZ: dx };
  }
}

test('dams have their real sizes', () => {
  const real = { idukki: [168.9, 366], cheruthoni: [138.2, 651], kakki: [116.1, 336], neyyar: [56, 294], pazhassi: [16, 245] };
  for (const [id, [height, length]] of Object.entries(real)) {
    const dam = DAMS.find((one) => one.id === id);
    assert.equal(dam.height, height);
    assert.ok(Math.abs(lineLength(dam.crest) / length - 1) < 0.12, `${id} is ${lineLength(dam.crest)} m long`);
  }
});

for (const dam of DAMS) {
  test(`${dam.name} holds back its lake and stands over its valley`, () => {
    const { x, z, outX, outZ, dx, dz } = middleOf(dam);
    loadAround(x, z);
    const lake = LAKES[dam.lake];
    assert.ok(lake.level < dam.top && dam.top - lake.level < 5);
    assert.equal(crestAt(x, z), dam.top);
    assert.ok([25, 50, 90].some((out) => lakeAt(x - outX * out, z - outZ * out) === lake), 'water on the wet side');
    assert.ok(!lakeAt(x + outX * 12, z + outZ * 12), 'no water on the dry side');
    const below = landHeight(x + outX * dam.height, z + outZ * dam.height);
    assert.ok(dam.top - below > dam.height * 0.5, `the valley is only ${Math.round(dam.top - below)} m below`);

    const across = tyreGround.height(x, z);
    assert.ok(Math.abs(across - dam.top) < 0.1, 'a car stands on the crest');
    const [piece] = cutRoad([x - dx, z - dz, x + dx, z + dz, 5]);
    assert.ok(piece.onDam && piece.from === dam.top);

    const { geometries, colliders } = buildDam(dam);
    for (const geometry of Object.values(geometries)) {
      assert.ok(geometry.attributes.position.array.every(Number.isFinite));
      assert.ok(geometry.attributes.position.count / 3 < 12000);
    }
    assert.ok(colliders.length > 4);
    if (dam.start) assert.ok(!inDeepWater(dam.start[0], dam.start[1]), 'the viewpoint is dry');
  });
}

test('every lake has a surface that covers its real area', () => {
  LAKES.forEach((lake, i) => {
    const geometry = lakeGeometry(lake, DAMS.filter((dam) => dam.lake === i).map(({ crest }) => crest));
    const { position } = geometry.attributes;
    let drawn = 0;
    const { index } = geometry;
    for (let n = 0; n < index.count; n += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => index.getX(n + k));
      drawn += Math.abs((position.getX(b) - position.getX(a)) * (position.getZ(c) - position.getZ(a)) - (position.getX(c) - position.getX(a)) * (position.getZ(b) - position.getZ(a))) / 2;
    }
    const ringArea = (ring) => Math.abs(ring.reduce((sum, [x, z], k) => sum + x * ring[(k + 1) % ring.length][1] - ring[(k + 1) % ring.length][0] * z, 0)) / 2;
    const real = lake.shores.reduce((sum, ring) => sum + ringArea(ring), 0) - lake.islands.reduce((sum, ring) => sum + ringArea(ring), 0);
    assert.ok(drawn > real * 0.95 && drawn < real * 1.6, `lake ${i}: ${Math.round(drawn)} drawn, ${Math.round(real)} real`);
  });
});

test('a shoreline moves out everywhere but at a dam', () => {
  const square = [[0, 0], [1000, 0], [1000, 1000], [0, 1000]];
  assert.deepEqual(widen(square, 10, [[[-5, 5], [5, -5]]])[0], [0, 0]);
  for (const ring of [square, [...square].reverse()]) {
    const [x, z] = widen(ring, 10, []).find(([u, v]) => u > 900 && v > 900);
    assert.ok(x > 1000 && z > 1000);
  }
});

test('a dam is deepest in the middle and closes in on its ends', () => {
  assert.equal(valley('arch', 0), 0);
  assert.equal(valley('gravity', 0.5), 1);
  const [, , , neck, foot] = section('gravity', 100);
  assert.ok(foot[0] > neck[0] + 50 && foot[1] === -100);
});

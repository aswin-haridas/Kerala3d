import assert from 'node:assert/strict';
import test from 'node:test';
import { AGES, createTracks, farTuft, GRASS_TILE, scatter, seesCell, tileName } from './grass.js';

const REACH = GRASS_TILE * 0.49;
const offset = (value) => ((((value % GRASS_TILE) + GRASS_TILE) % GRASS_TILE) - GRASS_TILE / 2);

test('no plant the shader would show is in a skipped square', () => {
  const cells = scatter(4000, 7, [0.5, 0.5]);
  assert.equal(cells.flatMap(({ ages }) => ages.flat()).length, 4000 * 4);
  for (const [x, z, angle] of [[0, 0, 0], [35.5, -71, 1], [-1203.7, 88.2, 2.5], [11, 5, 4]]) {
    const facing = { x: Math.sin(angle), z: Math.cos(angle) };
    let skipped = 0;
    for (const cell of cells) {
      const seen = seesCell(cell, x, z, facing);
      if (!seen) skipped++;
      for (const list of cell.ages) {
        for (let i = 0; i < list.length; i += 4) {
          const [dx, dz] = [offset(list[i] - x), offset(list[i + 1] - z)];
          const distance = Math.hypot(dx, dz);
          if (distance >= REACH || dx * facing.x + dz * facing.z <= distance * 0.45 - 4) continue;
          assert.ok(seen);
          if (distance < 14) assert.ok(seen.near);
          if (distance > 18) assert.ok(seen.far);
        }
      }
    }
    assert.ok(skipped > cells.length * 0.3);
  }
});

test('far grass is much lighter than every age nearby', () => {
  const triangles = (geometry) => geometry.index.count / 3;
  for (const { shape } of AGES) assert.ok(triangles(farTuft()) < triangles(shape()) / 2);
});

test('wheels leave a track where they rolled, but not across a teleport', () => {
  const { texture, roll } = createTracks();
  const at = (x, z) => {
    const [column, row] = [x, z].map((value) => Math.floor((((value % GRASS_TILE) + GRASS_TILE) % GRASS_TILE) * 5));
    return texture.image.data.slice((row * 360 + column) * 4, (row * 360 + column) * 4 + 4);
  };
  const wheels = [[-0.7, 0], [0.7, 0]];
  roll({ x: -1, z: -2, heading: 0 }, wheels, 5);
  roll({ x: -1, z: 2, heading: 0 }, wheels, 6);
  assert.deepEqual([...at(-1.7, 0.5)], [6, tileName(-1.7, 0.5), 0, 1]);
  assert.ok(at(-1, 0.5)[0] < 0);
  roll({ x: 30, z: 30, heading: 0 }, wheels, 7);
  assert.ok(at(30.7, 30)[0] < 0);
  assert.notEqual(tileName(1, 1), tileName(1 + GRASS_TILE, 1));
});

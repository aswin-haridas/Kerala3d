import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { geo, inUTurn, landmark, U_TURNS } from './mapData.js';
import { closestOnLine } from '../geometry/polyline.js';

test('NH 544 has well-spaced flat U-turn openings clear of stations and river bridges', () => {
  assert.ok(U_TURNS.length >= 8, `expected at least 8 U-turns, got ${U_TURNS.length}`);
  const stations = ['ambattukavu-metro', 'muttom-metro', 'kalamassery-metro', 'companypadi-metro', 'pulinchodu-metro', 'aluva-metro']
    .map(landmark)
    .filter(Boolean);
  const bridges = (geo.bridges ?? []).filter((b) => /marthanda varma|mangalapuzha/i.test(b.name ?? ''));

  U_TURNS.forEach((turn, i) => {
    assert.ok(turn.y <= 0.25, `U-turn ${i} is elevated (${turn.y})`);
    assert.ok(inUTurn(turn.x, turn.z), `inUTurn failed at centre of U-turn ${i}`);
    assert.ok(!inUTurn(turn.x + 200, turn.z + 200), `inUTurn unexpectedly true far from U-turn ${i}`);
    stations.forEach((s) => assert.ok(Math.hypot(turn.x - s.x, turn.z - s.z) >= 95, `U-turn ${i} too close to ${s.id}`));
    bridges.forEach((b) => assert.ok(closestOnLine(turn.x, turn.z, b.pts).distance >= 45, `U-turn ${i} too close to ${b.name}`));
    if (i > 0) assert.ok(turn.along - U_TURNS[i - 1].along >= 600, `U-turn ${i} too close to previous`);
  });
});

test('all photo and procedural surfaces include normal and depth WebP maps', () => {
  const dir = new URL('../../public/textures/surfaces/', import.meta.url);
  for (const name of ['asphalt', 'laterite', 'plaster', 'rooftile', 'stained', 'sand', 'gravel']) {
    for (const kind of ['normal', 'depth']) {
      for (const suffix of ['', '-small']) {
        const file = new URL(`${name}-${kind}${suffix}.webp`, dir);
        assert.ok(fs.existsSync(file) && fs.statSync(file).size > 0, `missing ${name}-${kind}${suffix}.webp`);
      }
    }
  }
});

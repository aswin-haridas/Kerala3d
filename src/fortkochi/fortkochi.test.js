import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {
  FORTKOCHI_ORIGIN,
  FORTKOCHI_HEIGHT,
  WATER_LEVEL,
  FORTKOCHI_ANGLE,
  FORTKOCHI_GROUP_ROTATION_Y,
  FORTKOCHI_PRELOAD_RADIUS,
  FORTKOCHI_BOUNDS,
  FORTKOCHI_LOCAL_BOUNDS,
  FORTKOCHI_STARTS,
  LANDMARKS,
  HERO_FOOTPRINTS,
  COASTLINE_POLY,
  WATER_BOUNDS,
  toLocal,
  toWorld,
  inFortKochi,
  inWater,
  inWaterLocal,
  onFortKochiClearance,
  localBoxToCollider,
  inscribedOctagonColliders,
} from './layout.js';
import * as THREE from 'three';
import { collidersAlong, drawnRoads, standingOnRoads } from '../attractions/roadCheck.js';
import { createFortKochi } from './index.js';
import { overlapsBox } from '../geometry/grid.js';

const boxesOverlap = (a, b) => (
  a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0
);

test('toLocal/toWorld roundtrip & Three.js group alignment', () => {
  assert.equal(FORTKOCHI_ANGLE, 0);
  assert.equal(FORTKOCHI_GROUP_ROTATION_Y, 0);
  assert.equal(FORTKOCHI_PRELOAD_RADIUS, 5000);
  assert.ok(WATER_LEVEL < FORTKOCHI_HEIGHT);
  for (const [lx, lz] of [[0, 0], [-255, -145], [345, -252], [1798, 865], [145, -320]]) {
    const w = toWorld(lx, lz);
    const b = toLocal(w.x, w.z);
    assert.ok(Math.abs(b.lx - lx) < 1e-9);
    assert.ok(Math.abs(b.lz - lz) < 1e-9);
  }
});

test('all 6 FORTKOCHI_STARTS are inside bounds, on dry land, and inside/near peninsula', () => {
  const keys = [
    'Fort Kochi Beach',
    'Chinese Fishing Nets',
    'Princess Street',
    'Santa Cruz Basilica',
    'Vypeen Ferry Jetty',
    'Jew Town Mattancherry',
  ];
  for (const k of keys) {
    assert.ok(k in FORTKOCHI_STARTS, `missing start ${k}`);
    const [x, z, h] = FORTKOCHI_STARTS[k];
    assert.ok(inFortKochi(x, z), `${k} outside bounds`);
    assert.equal(inWater(x, z), false, `${k} is underwater!`);
    assert.ok(Number.isFinite(h), `${k} heading not finite`);
  }
  // Ferry route ends strictly in water
  assert.ok(inWaterLocal(...WATER_BOUNDS.ferryRoute.from));
  assert.ok(inWaterLocal(...WATER_BOUNDS.ferryRoute.to));
  // Aluva Metro is well outside Fort Kochi
  assert.equal(inFortKochi(1000.5, -3433.3), false);
  assert.equal(onFortKochiClearance(1000.5, -3433.3), false);
});

test('hero building footprints do not overlap each other or lie inside water', () => {
  for (let i = 0; i < HERO_FOOTPRINTS.length; i++) {
    const a = HERO_FOOTPRINTS[i];
    assert.ok(a.x0 >= FORTKOCHI_LOCAL_BOUNDS.x0 && a.x1 <= FORTKOCHI_LOCAL_BOUNDS.x1, `${a.id} x out of bounds`);
    assert.ok(a.z0 >= FORTKOCHI_LOCAL_BOUNDS.z0 && a.z1 <= FORTKOCHI_LOCAL_BOUNDS.z1, `${a.id} z out of bounds`);
    const cx = (a.x0 + a.x1) / 2;
    const cz = (a.z0 + a.z1) / 2;
    assert.equal(inWaterLocal(cx, cz), false, `${a.id} center is in water`);
    for (let j = i + 1; j < HERO_FOOTPRINTS.length; j++) {
      assert.equal(boxesOverlap(a, HERO_FOOTPRINTS[j]), false, `overlap ${a.id} vs ${HERO_FOOTPRINTS[j].id}`);
    }
  }
  assert.ok(LANDMARKS.chineseNets.length >= 12);
  assert.ok(COASTLINE_POLY.length >= 10);
});

test('water polygons keep real OSM peninsula roads dry', () => {
  const packs = ['public/kerala/-3_2.bin', 'public/kerala/-3_3.bin'];
  let checked = 0;
  let wetRoadPts = [];
  for (const p of packs) {
    if (!fs.existsSync(p)) continue;
    const cells = JSON.parse(zlib.gunzipSync(fs.readFileSync(p)));
    for (const recs of Object.values(cells)) {
      for (const r of recs) {
        if (r[0] <= 0) continue;
        for (let i = 1; i + 1 < r.length; i += 2) {
          const x = r[i] / 10;
          const z = r[i + 1] / 10;
          if (!inFortKochi(x, z)) continue;
          checked++;
          if (inWater(x, z)) wetRoadPts.push([x, z]);
        }
      }
    }
  }
  assert.ok(checked > 500, 'should check real OSM roads');
  assert.equal(wetRoadPts.length, 0, `water covers ${wetRoadPts.length} real OSM road vertices, first=${JSON.stringify(wetRoadPts.slice(0, 5))}`);
});

test('localBoxToCollider & inscribedOctagonColliders match overlapsBox', () => {
  const rot = Math.PI / 5;
  const rc = localBoxToCollider({ x0: -10, x1: 10, z0: -2, z1: 2 }, rot);
  const rIn = toWorld(8 * Math.cos(rot), -8 * Math.sin(rot));
  const rOut = toWorld(8, 0);
  assert.equal(overlapsBox(rIn.x, rIn.z, 0, rc), true);
  assert.equal(overlapsBox(rOut.x, rOut.z, 0, rc), false);

  const cols = inscribedOctagonColliders(0, 0, 10);
  for (let deg = 0; deg < 360; deg += 10) {
    const a = (deg * Math.PI) / 180;
    const p = toWorld(10.2 * Math.cos(a), 10.2 * Math.sin(a));
    for (const c of cols) {
      assert.equal(overlapsBox(p.x, p.z, 0, c), false, `octagon exceeded radius at ${deg}`);
    }
  }
});

test('no building or collider stands on a drawn road', () => {
  const scene = new THREE.Scene();
  const fortKochi = createFortKochi(scene);
  fortKochi.update(FORTKOCHI_ORIGIN.x, FORTKOCHI_ORIGIN.z);
  scene.getObjectByName('fortkochi-life').removeFromParent(); // people may cross the road
  const { x, z } = FORTKOCHI_ORIGIN;
  const roads = drawnRoads({ x0: x - 810, x1: x + 2290, z0: z - 810, z1: z + 1490 });
  assert.ok(roads.length > 3000);
  assert.deepEqual(standingOnRoads(scene, collidersAlong(roads, fortKochi.near), roads), []);
  for (const [name, [sx, sz]] of Object.entries(FORTKOCHI_STARTS)) assert.ok(!fortKochi.near(sx, sz).some((box) => overlapsBox(sx, sz, 2, box)), name);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STADIUM_ORIGIN,
  STADIUM_HEIGHT,
  STADIUM_ANGLE,
  STADIUM_GROUP_ROTATION_Y,
  STADIUM_HEADINGS,
  STADIUM_PRELOAD_RADIUS,
  STADIUM_BOUNDS,
  STADIUM_LOCAL_BOUNDS,
  STADIUM_STARTS,
  PITCH,
  BOWL,
  PLAZA,
  latLonToWorld,
  toLocal,
  toWorld,
  inStadium,
  onStadiumClearance,
  localBoxToCollider,
  inscribedOctagonColliders,
} from './layout.js';
import * as THREE from 'three';
import { collidersAlong, drawnRoads, standingOnRoads } from '../attractions/roadCheck.js';
import { createStadium } from './index.js';
import { overlapsBox } from '../geometry/grid.js';

const boxesOverlap = (a, b) => (
  a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0
);

test('toLocal and toWorld are exact inverses across JLN Stadium', () => {
  const samples = [
    [0, 0],
    [-34, -52.5],
    [34, 52.5],
    [0, -159],
    [-121, -138],
    [245, 95],
    [-32, -196],
  ];
  for (const [lx, lz] of samples) {
    const w = toWorld(lx, lz);
    const back = toLocal(w.x, w.z);
    assert.ok(Math.abs(back.lx - lx) < 1e-6, `lx mismatch for (${lx},${lz}): got ${back.lx}`);
    assert.ok(Math.abs(back.lz - lz) < 1e-6, `lz mismatch for (${lx},${lz}): got ${back.lz}`);
  }
  const o = toLocal(STADIUM_ORIGIN.x, STADIUM_ORIGIN.z);
  assert.ok(Math.hypot(o.lx, o.lz) < 1e-9);
});

test('Three.js group rotation sign matches toWorld exactly', () => {
  const theta = STADIUM_GROUP_ROTATION_Y;
  assert.equal(theta, -STADIUM_ANGLE);
  const lx = 112.5;
  const lz = -84.25;
  const w = toWorld(lx, lz);
  const tx = STADIUM_ORIGIN.x + lx * Math.cos(theta) + lz * Math.sin(theta);
  const tz = STADIUM_ORIGIN.z - lx * Math.sin(theta) + lz * Math.cos(theta);
  assert.ok(Math.abs(w.x - tx) < 1e-9);
  assert.ok(Math.abs(w.z - tz) < 1e-9);
});

test('latLonToWorld aligns with real JLN Kaloor coordinates', () => {
  const jln = latLonToWorld(9.99728, 76.30082);
  assert.ok(Math.hypot(jln.x - STADIUM_ORIGIN.x, jln.z - STADIUM_ORIGIN.z) < 10);
  assert.equal(STADIUM_PRELOAD_RADIUS, 3500);
  assert.ok(Number.isFinite(STADIUM_HEIGHT) && STADIUM_HEIGHT >= 0 && STADIUM_HEIGHT < 1);
  assert.ok(Math.sin(STADIUM_HEADINGS.east) > 0.85);
});

test('STADIUM_STARTS are inside STADIUM_BOUNDS and unobstructed', () => {
  for (const key of ['JLN Stadium Kochi', 'JLN Main Gate', 'JLN Pitch']) {
    assert.ok(key in STADIUM_STARTS, `missing start ${key}`);
    const [x, z, h] = STADIUM_STARTS[key];
    assert.ok(inStadium(x, z), `${key} outside STADIUM_BOUNDS`);
    assert.ok(onStadiumClearance(x, z), `${key} outside clearance`);
    assert.ok(Number.isFinite(h), `${key} heading not finite`);
  }

  // Pitch start sits on open pitch turf clear of goals & tunnel
  const pitch = toLocal(STADIUM_STARTS['JLN Pitch'][0], STADIUM_STARTS['JLN Pitch'][1]);
  assert.ok(pitch.lx > PITCH.x0 && pitch.lx < PITCH.x1);
  assert.ok(pitch.lz > PITCH.z0 + 5 && pitch.lz < PITCH.z1 - 5);

  // Ring road start sits centered in the circular ring road
  const ring = toLocal(STADIUM_STARTS['JLN Stadium Kochi'][0], STADIUM_STARTS['JLN Stadium Kochi'][1]);
  assert.ok(Math.abs(ring.lz) > PLAZA.ringRoad.innerRz && Math.abs(ring.lz) < PLAZA.ringRoad.outerRz);

  // Welcome monument never blocks Main Gate start
  const gate = toLocal(STADIUM_STARTS['JLN Main Gate'][0], STADIUM_STARTS['JLN Main Gate'][1]);
  const monColliders = inscribedOctagonColliders(
    PLAZA.welcomeMonument.lx,
    PLAZA.welcomeMonument.lz,
    PLAZA.welcomeMonument.radius,
  );
  const gw = STADIUM_STARTS['JLN Main Gate'];
  for (const c of monColliders) {
    assert.equal(overlapsBox(gw[0], gw[1], 2.5, c), false);
  }
  assert.ok(gate.lz < -PLAZA.ringRoad.outerRz);
});

test('localBoxToCollider rotation sign matches overlapsBox at off-center corners & extraRot', () => {
  const box = { x0: -60, x1: 60, z0: -20, z1: 20 };
  const c = localBoxToCollider(box);
  const inCorner = toWorld(59, -19);
  const outCorner = toWorld(59, 22);
  assert.equal(overlapsBox(inCorner.x, inCorner.z, 0, c), true);
  assert.equal(overlapsBox(outCorner.x, outCorner.z, 0, c), false);

  const rot = Math.PI / 5;
  const rc = localBoxToCollider({ x0: -12, x1: 12, z0: -2, z1: 2 }, rot);
  const rIn = toWorld(10 * Math.cos(rot), -10 * Math.sin(rot));
  const rOut = toWorld(10, 0);
  assert.equal(overlapsBox(rIn.x, rIn.z, 0, rc), true);
  assert.equal(overlapsBox(rOut.x, rOut.z, 0, rc), false);
});

test('inscribedOctagonColliders stays inside circular radius', () => {
  const R = 10;
  const cols = inscribedOctagonColliders(0, 0, R);
  assert.equal(cols.length, 2);
  for (let deg = 0; deg < 360; deg += 5) {
    const a = (deg * Math.PI) / 180;
    const p = toWorld(R * 1.02 * Math.cos(a), R * 1.02 * Math.sin(a));
    for (const c of cols) {
      assert.equal(overlapsBox(p.x, p.z, 0, c), false, `octagon exceeded circle at ${deg} deg`);
    }
  }
  // Center is blocked
  const center = toWorld(0, 0);
  assert.ok(cols.every((c) => overlapsBox(center.x, center.z, 0, c)));
});

test('Pitch, bowl, floodlights, ring road, and parking clearances do not overlap', () => {
  assert.equal(PITCH.length, 105);
  assert.equal(PITCH.width, 68);
  assert.ok(PITCH.turfX1 < BOWL.innerRx && PITCH.turfZ1 < BOWL.innerRz);
  assert.ok(BOWL.outerRx < PLAZA.ringRoad.innerRx && BOWL.outerRz < PLAZA.ringRoad.innerRz);
  assert.equal(BOWL.floodlights.length, 4);

  // Every floodlight base sits strictly outside the bowl facade and inside the ring road inner kerb
  for (const fl of BOWL.floodlights) {
    const bowlNorm = (fl.lx / BOWL.outerRx) ** 2 + (fl.lz / BOWL.outerRz) ** 2;
    const ringNorm = (fl.lx / (PLAZA.ringRoad.innerRx - fl.baseRadius)) ** 2
      + (fl.lz / (PLAZA.ringRoad.innerRz - fl.baseRadius)) ** 2;
    assert.ok(bowlNorm > 1, `${fl.id} overlaps bowl`);
    assert.ok(ringNorm < 1, `${fl.id} overlaps ring road`);
  }

  // Parking lots sit cleanly outside ring road & inside local bounds
  const lots = Object.entries(PLAZA.parkingLots);
  for (let i = 0; i < lots.length; i++) {
    const [name, lot] = lots[i];
    assert.ok(lot.x0 >= STADIUM_LOCAL_BOUNDS.x0 && lot.x1 <= STADIUM_LOCAL_BOUNDS.x1, `${name} x out of bounds`);
    assert.ok(lot.z0 >= STADIUM_LOCAL_BOUNDS.z0 && lot.z1 <= STADIUM_LOCAL_BOUNDS.z1, `${name} z out of bounds`);
    for (let j = i + 1; j < lots.length; j++) {
      assert.equal(boxesOverlap(lot, lots[j][1]), false, `parking overlap ${name} vs ${lots[j][0]}`);
    }
  }
  assert.ok(PLAZA.parkingLots.east.x0 > PLAZA.ringRoad.outerRx);
  assert.ok(PLAZA.parkingLots.west.x1 < -PLAZA.ringRoad.outerRx);
  assert.ok(PLAZA.parkingLots.south.z0 > PLAZA.ringRoad.outerRz);

  // Outside area (e.g. Aluva Metro) is outside stadium clearance
  assert.equal(inStadium(1000.5, -3433.3), false);
  assert.equal(onStadiumClearance(1000.5, -3433.3), false);
});

test('no building or collider stands on a drawn road or an approach road', () => {
  const scene = new THREE.Scene();
  const stadium = createStadium(scene);
  const { x, z } = STADIUM_ORIGIN;
  stadium.update(x, z);
  const approaches = Object.values(PLAZA.approachRoads).map(({ from, to, width }) => {
    const [a, b] = [toWorld(...from), toWorld(...to)];
    return [a.x, a.z, b.x, b.z, width];
  });
  const roads = [...drawnRoads({ x0: x - 1100, x1: x + 1100, z0: z - 1100, z1: z + 1100 }), ...approaches];
  assert.ok(roads.length > 1000);
  assert.deepEqual(standingOnRoads(scene, collidersAlong(roads, stadium.near), roads), []);
  for (const [name, [sx, sz]] of Object.entries(STADIUM_STARTS)) assert.ok(!stadium.near(sx, sz).some((box) => overlapsBox(sx, sz, 2, box)), name);
});

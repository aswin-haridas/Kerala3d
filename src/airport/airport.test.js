import { closestOnLine, insidePolygon } from '../geometry/polyline.js';
import osmData from './osmData.json' with { type: 'json' };
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AIRPORT_ORIGIN,
  AIRPORT_HEIGHT,
  AIRPORT_ANGLE,
  AIRPORT_GROUP_ROTATION_Y,
  AIRPORT_BOUNDS,
  AIRPORT_LOCAL_BOUNDS,
  AIRPORT_PRELOAD_RADIUS,
  AIRPORT_STARTS,
  AIRPORT_HEADINGS,
  RUNWAY,
  TAXIWAYS,
  APRON,
  STANDS,
  TERMINAL_3,
  TERMINAL_1,
  ATC_TOWER,
  CARGO,
  HANGAR,
  FIRE_STATION,
  SOLAR_FARM,
  FORECOURT,
  PARKING_LOT,
  APPROACH_ROAD,
  BUILDING_FOOTPRINTS,
  latLonToWorld,
  toLocal,
  toWorld,
  inAirport,
  inAirside,
  onAirportClearance,
  onAirportPavement,
  localBoxToCollider,
  buildAirportBuildingColliders,
} from './layout.js';
import * as THREE from 'three';
import { collidersAlong, drawnRoads, standingOnRoads } from '../attractions/roadCheck.js';
import { createAirport } from './index.js';
import { overlapsBox } from '../geometry/grid.js';

const boxesOverlap = (a, b, pad = 0) => (
  a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad
);

test('toLocal and toWorld are exact inverses across the airport', () => {
  const samples = [
    [0, 0],
    [-1700, 0],
    [1700, 0],
    [-460, -420],
    [510, -396],
    [880, -810],
    [-1020, -783],
    [1140, -360],
  ];
  for (const [lx, lz] of samples) {
    const w = toWorld(lx, lz);
    const back = toLocal(w.x, w.z);
    assert.ok(Math.abs(back.lx - lx) < 1e-6, `lx mismatch for (${lx},${lz}): got ${back.lx}`);
    assert.ok(Math.abs(back.lz - lz) < 1e-6, `lz mismatch for (${lx},${lz}): got ${back.lz}`);
  }
  // Check origin maps to (0,0)
  const o = toLocal(AIRPORT_ORIGIN.x, AIRPORT_ORIGIN.z);
  assert.ok(Math.hypot(o.lx, o.lz) < 1e-9);
});

test('Three.js group rotation sign matches toWorld exactly', () => {
  const theta = AIRPORT_GROUP_ROTATION_Y;
  assert.equal(theta, -AIRPORT_ANGLE);
  const lx = 735.5;
  const lz = -412.25;
  const w = toWorld(lx, lz);
  // Three.js Y-rotation formula: x' = x cos(t) + z sin(t), z' = -x sin(t) + z cos(t)
  const tx = AIRPORT_ORIGIN.x + lx * Math.cos(theta) + lz * Math.sin(theta);
  const tz = AIRPORT_ORIGIN.z - lx * Math.sin(theta) + lz * Math.cos(theta);
  assert.ok(Math.abs(w.x - tx) < 1e-9);
  assert.ok(Math.abs(w.z - tz) < 1e-9);
});

test('latLonToWorld aligns with known Aluva Metro anchor', () => {
  const aluva = latLonToWorld(10.110095, 76.349516);
  assert.ok(Math.abs(aluva.x - 1000.5) < 0.2, `aluva x=${aluva.x}`);
  assert.ok(Math.abs(aluva.z - -3433.3) < 0.2, `aluva z=${aluva.z}`);
});

test('Runway 09/27 has realistic CIAL dimensions and aligns with thresholds', () => {
  assert.equal(RUNWAY.length, 3400);
  assert.equal(RUNWAY.width, 45);
  assert.equal(RUNWAY.x1 - RUNWAY.x0, 3400);
  assert.equal(RUNWAY.z1 - RUNWAY.z0, 45);
  const dist = Math.hypot(
    RUNWAY.threshold27.x - RUNWAY.threshold09.x,
    RUNWAY.threshold27.z - RUNWAY.threshold09.z,
  );
  assert.ok(Math.abs(dist - 3400) < 1e-6);
  assert.ok(AIRPORT_PRELOAD_RADIUS >= 4000);
  assert.ok(Number.isFinite(AIRPORT_HEIGHT) && AIRPORT_HEIGHT >= 0 && AIRPORT_HEIGHT < 1);
  // Heading 09→27 should point nearly due east (within 2 degrees)
  assert.ok(Math.abs(AIRPORT_ANGLE) < (2 * Math.PI) / 180);
  // Headings match (sin h, cos h) convention
  assert.ok(Math.sin(AIRPORT_HEADINGS.east) > 0.99);
  assert.ok(Math.cos(AIRPORT_HEADINGS.south) > 0.99);
});

test('AIRPORT_STARTS lie on the mapped runway and roads, clear of the mapped buildings', () => {
  const locals = Object.fromEntries(Object.entries(AIRPORT_STARTS).map(([name, [x, z]]) => [name, toLocal(x, z)]));
  assert.deepEqual(Object.keys(locals), ['Nedumbassery Airport', 'COK Terminal 3', 'COK Terminal 1', 'COK Runway 09']);
  for (const [name, { lx, lz }] of Object.entries(locals)) {
    assert.ok(!osmData.buildings.some(({ ring }) => insidePolygon(lx, lz, ring)), `${name} is inside a building`);
    const lines = name === 'COK Runway 09' ? osmData.aeroways.runways : osmData.highways;
    assert.ok(lines.some(({ pts }) => closestOnLine(lx, lz, pts).distance < 0.2), `${name} is off its road`);
  }
  const [x, z, heading] = AIRPORT_STARTS['COK Runway 09'];
  for (const ahead of [0, 1000, 3000]) assert.ok(onAirportPavement(x + Math.sin(heading) * ahead, z + Math.cos(heading) * ahead));
});

test('the airfield and terminals are cleared, but the roads around them are not', () => {
  const at = (lx, lz) => { const { x, z } = toWorld(lx, lz); return [x, z]; };
  assert.ok(onAirportClearance(...at(1000, 92)) && inAirside(...at(1000, 92))); // runway
  assert.ok(onAirportClearance(...at(500, -600)) && !inAirside(...at(500, -600))); // Terminal 3
  for (const name of ['Nedumbassery Airport', 'COK Terminal 3', 'COK Terminal 1']) {
    const [x, z] = AIRPORT_STARTS[name];
    assert.ok(inAirport(x, z));
    assert.equal(onAirportClearance(x, z), false, name);
    assert.equal(onAirportPavement(x, z), false, name);
  }
  assert.equal(onAirportPavement(...at(1000, 0)), false); // grass beside the runway
  assert.equal(inAirport(1000.5, -3433.3), false); // Aluva Metro
  assert.equal(onAirportClearance(1000.5, -3433.3), false);
});

test('STANDS have safe wingtip, tail, and building clearance', () => {
  assert.equal(STANDS.length, 18);
  const ids = new Set();
  for (let i = 0; i < STANDS.length; i++) {
    const a = STANDS[i];
    assert.ok(!ids.has(a.id), `duplicate stand id ${a.id}`);
    ids.add(a.id);

    // Fits inside main apron and keeps tail clear of taxilane
    assert.ok(a.lx - a.maxSpan / 2 >= APRON.x0, `${a.id} west wing off apron`);
    assert.ok(a.lx + a.maxSpan / 2 <= APRON.x1, `${a.id} east wing off apron`);
    assert.ok(a.noseZ >= APRON.z0 + 10, `${a.id} nose too close to terminal wall`);
    const tailZ = a.lz + a.maxLength / 2;
    assert.ok(tailZ < TAXIWAYS.apronTaxilane.z0 - 20, `${a.id} tail too close to taxilane (${tailZ})`);

    // Pairwise wingtip clearance ≥ 10 m
    for (let j = i + 1; j < STANDS.length; j++) {
      const b = STANDS[j];
      const dx = Math.abs(a.lx - b.lx);
      const dz = Math.abs(a.lz - b.lz);
      if (dz < (a.maxLength + b.maxLength) / 2) {
        const minGap = (a.maxSpan + b.maxSpan) / 2 + 10;
        assert.ok(dx >= minGap, `wingtip gap too small between ${a.id} and ${b.id}: ${dx} < ${minGap}`);
      }
    }
  }
});

test('Major buildings, runway, taxiways, solar arrays, and parking lots do not overlap', () => {
  const zones = [
    ...BUILDING_FOOTPRINTS,
    { id: 'RUNWAY', x0: RUNWAY.x0, x1: RUNWAY.x1, z0: RUNWAY.shoulderZ0, z1: RUNWAY.shoulderZ1 },
    { id: 'TAXIWAY_A', x0: TAXIWAYS.parallel.x0, x1: TAXIWAYS.parallel.x1, z0: TAXIWAYS.parallel.z0, z1: TAXIWAYS.parallel.z1 },
    { id: 'SOLAR_NE', x0: SOLAR_FARM.northeast.x0, x1: SOLAR_FARM.northeast.x1, z0: SOLAR_FARM.northeast.z0, z1: SOLAR_FARM.northeast.z1 },
    { id: 'SOLAR_W', x0: SOLAR_FARM.west.x0, x1: SOLAR_FARM.west.x1, z0: SOLAR_FARM.west.z0, z1: SOLAR_FARM.west.z1 },
    { id: 'PARK_W', ...PARKING_LOT.west },
    { id: 'PARK_E', ...PARKING_LOT.east },
    { id: 'RB_T3', x0: FORECOURT.roundabout.lx - FORECOURT.roundabout.outerRadius, x1: FORECOURT.roundabout.lx + FORECOURT.roundabout.outerRadius, z0: FORECOURT.roundabout.lz - FORECOURT.roundabout.outerRadius, z1: FORECOURT.roundabout.lz + FORECOURT.roundabout.outerRadius },
  ];

  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    assert.ok(z.x0 >= AIRPORT_LOCAL_BOUNDS.x0 && z.x1 <= AIRPORT_LOCAL_BOUNDS.x1, `${z.id} x out of bounds`);
    assert.ok(z.z0 >= AIRPORT_LOCAL_BOUNDS.z0 && z.z1 <= AIRPORT_LOCAL_BOUNDS.z1, `${z.id} z out of bounds`);
    for (let j = i + 1; j < zones.length; j++) {
      assert.equal(boxesOverlap(z, zones[j]), false, `overlap between ${z.id} and ${zones[j].id}`);
    }
  }

  // Verify localBoxToCollider matches overlapsBox rotation sign at center AND off-center corners
  const c = localBoxToCollider(TERMINAL_3);
  const inside = toWorld(TERMINAL_3.center.lx, TERMINAL_3.center.lz);
  assert.equal(overlapsBox(inside.x, inside.z, 0, c), true);
  const outside = toWorld(TERMINAL_3.center.lx, TERMINAL_3.z1 + 10);
  assert.equal(overlapsBox(outside.x, outside.z, 1, c), false);

  const cornerInside = toWorld(TERMINAL_3.x1 - 1, TERMINAL_3.z0 + 1);
  assert.equal(overlapsBox(cornerInside.x, cornerInside.z, 0, c), true, 'off-center inside corner');
  const cornerOutside = toWorld(TERMINAL_3.x1 - 1, TERMINAL_3.z1 + 2);
  assert.equal(overlapsBox(cornerOutside.x, cornerOutside.z, 0, c), false, 'off-center outside corner');

  // Verify extraRot matches Three.js rotation.y convention for rotated local boxes
  const rot = Math.PI / 6;
  const rc = localBoxToCollider({ x0: -10, x1: 10, z0: -2, z1: 2 }, rot);
  // Point along rotated local +X (length 9, well inside hw=10)
  const rIn = toWorld(9 * Math.cos(rot), -9 * Math.sin(rot));
  assert.equal(overlapsBox(rIn.x, rIn.z, 0, rc), true, 'rotated box inside +X');
  // Point along unrotated local +X (outside rotated hd=2 by 9*sin(30°)=4.5)
  const rOut = toWorld(9, 0);
  assert.equal(overlapsBox(rOut.x, rOut.z, 0, rc), false, 'rotated box outside unrotated +X');

  // Check named exports sanity
  assert.ok(ATC_TOWER.height > TERMINAL_3.ridgeHeight);
  assert.ok(CARGO.width >= 300);
  assert.ok(HANGAR.width >= 150);
  assert.ok(FIRE_STATION.width >= 60);
});

test('no building or collider stands on a drawn road', () => {
  const scene = new THREE.Scene();
  const airport = createAirport(scene);
  const { x, z } = AIRPORT_ORIGIN;
  airport.update(x, z);
  const roads = drawnRoads({ x0: x - 2400, x1: x + 3720, z0: z - 1620, z1: z + 940 });
  assert.ok(roads.length > 3000);
  assert.deepEqual(standingOnRoads(scene, collidersAlong(roads, airport.near), roads), []);
  for (const [name, [sx, sz]] of Object.entries(AIRPORT_STARTS)) assert.ok(!airport.near(sx, sz).some((box) => overlapsBox(sx, sz, 2, box)), name);
});

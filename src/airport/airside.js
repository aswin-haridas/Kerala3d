/**
 * Airside infrastructure for Cochin International Airport (CIAL / COK), Nedumbassery.
 *
 * Includes:
 * - Runway 09/27 (asphalt, shoulders, blast pads, chevrons, piano keys, TDZ, aiming points, 09/27 numerals, rubber skids)
 * - Parallel taxiway A, apron taxilane L, rapid-exit/connector taxiways A1..A8 & B1..B5, smooth fillets, markings, CAT I/II hold bars, illuminated guidance signs
 * - Main concrete apron & hangar pad, all 18 painted stands (T3-1..6, T1-1..6, R-1..6), red GSE boxes, apron service road
 * - Full instanced aviation lighting (white/amber RWY edge, green/red threshold/end, RWY centerline, ALS with sequenced rabbit strobes, 4-light PAPI, blue TWY edge, red stop bars, high-mast apron floodlights, animated windsocks)
 * - Perimeter concrete/chain-link boundary wall & security watchtowers
 */
import * as THREE from 'three';
import {
  RUNWAY,
  TAXIWAYS,
  APRON,
  STANDS,
  AIRPORT_ANGLE,
  toWorld as layoutToWorld,
} from './layout.js';
import { makeSignTexture } from './materials.js';

const TMP_MAT = new THREE.Matrix4();
const TMP_POS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_SCALE = new THREE.Vector3();
const TMP_COLOR = new THREE.Color();

function createGroundRect(width, depth, material, tileX = 0, tileZ = 0) {
  const geo = new THREE.PlaneGeometry(width, depth);
  geo.rotateX(-Math.PI / 2);
  if (tileX > 0 && tileZ > 0) {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * (width / tileX), uv.getY(i) * (depth / tileZ));
    }
    uv.needsUpdate = true;
  }
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

function makeCanvasDecal(width, height, draw, { srgb = true, transparent = true } = {}) {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1);
    tex.needsUpdate = true;
    return new THREE.MeshBasicMaterial({ map: tex, transparent, depthWrite: false });
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  return new THREE.MeshBasicMaterial({
    map: tex,
    transparent,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -24,
  });
}

function pushInstance(list, x, y, z, sx = 1, sy = 1, sz = 1, rotY = 0, color = null, rotX = 0, rotZ = 0) {
  list.push({ x, y, z, sx, sy, sz, rotY, rotX, rotZ, color });
}

function buildInstanced(geo, mat, items, { castShadow = false, receiveShadow = false } = {}) {
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const euler = new THREE.Euler();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    TMP_POS.set(it.x, it.y, it.z);
    euler.set(it.rotX || 0, it.rotY || 0, it.rotZ || 0, 'YXZ');
    TMP_QUAT.setFromEuler(euler);
    TMP_SCALE.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
    TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
    mesh.setMatrixAt(i, TMP_MAT);
    if (it.color !== null && it.color !== undefined) {
      TMP_COLOR.set(it.color);
      mesh.setColorAt(i, TMP_COLOR);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

function addSegmentInstances(list, ax, az, bx, bz, width, y, dashLen = 0, gapLen = 0, insetStart = 0, insetEnd = 0) {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len <= insetStart + insetEnd + 0.01) return;
  const ux = dx / len;
  const uz = dz / len;
  const rotY = Math.atan2(ux, uz); // Plane/Box length along local Z
  if (dashLen <= 0) {
    const effLen = len - insetStart - insetEnd;
    const mid = insetStart + effLen / 2;
    pushInstance(list, ax + ux * mid, y, az + uz * mid, width, 1, effLen, rotY);
    return;
  }
  for (let d = insetStart; d < len - insetEnd - 0.1; d += dashLen + gapLen) {
    const segLen = Math.min(dashLen, len - insetEnd - d);
    if (segLen < 0.2) continue;
    const mid = d + segLen / 2;
    pushInstance(list, ax + ux * mid, y, az + uz * mid, width, 1, segLen, rotY);
  }
}

function makeRunwayNumeralMaterial(label) {
  return makeCanvasDecal(512, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ecebe4';
    ctx.font = '800 320px "Inter", "Helvetica Neue", "Arial Narrow", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(0.86, 1.3);
    ctx.fillText(label, 0, 12);
    ctx.restore();
  });
}

function makeStandStencilMaterial(id, sizeClass) {
  return makeCanvasDecal(512, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#14171a';
    ctx.fillRect(16, 20, w - 32, h - 40);
    ctx.strokeStyle = '#e6b422';
    ctx.lineWidth = 10;
    ctx.strokeRect(21, 25, w - 42, h - 50);
    ctx.fillStyle = '#f2c12e';
    ctx.font = '800 124px "Inter", "Helvetica Neue", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(id, w / 2, h / 2 - 8);
    ctx.fillStyle = '#d4d2c8';
    ctx.font = '700 36px "Inter", "Helvetica Neue", sans-serif';
    ctx.fillText(sizeClass === 'E' ? 'MAX CODE E' : 'MAX CODE C', w / 2, h - 52);
  });
}

function makeTireSkidMaterial() {
  return makeCanvasDecal(512, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 36; i++) {
      const y = h * 0.14 + (i / 35) * (h * 0.72);
      const grad = ctx.createLinearGradient(0, y, w, y);
      grad.addColorStop(0, 'rgba(18,18,18,0)');
      grad.addColorStop(0.18, `rgba(18,18,18,${0.14 + (i % 5) * 0.04})`);
      grad.addColorStop(0.55, `rgba(14,14,14,${0.26 + (i % 3) * 0.06})`);
      grad.addColorStop(1, 'rgba(18,18,18,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, y - 3, w, 5 + (i % 4));
    }
  });
}

function makeApronPoolMaterial() {
  if (typeof document === 'undefined') {
    return new THREE.MeshBasicMaterial({ color: 0xffe4ad, transparent: true, opacity: 0.15, depthWrite: false });
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,235,190,0.42)');
  grad.addColorStop(0.42, 'rgba(255,222,160,0.18)');
  grad.addColorStop(1, 'rgba(255,210,140,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0,
    polygonOffset: true,
    polygonOffsetFactor: -7,
    polygonOffsetUnits: -28,
  });
}

export function buildAirside({ group, addCollider, materials, lights, toWorld = layoutToWorld, localAngle = AIRPORT_ANGLE }) {
  const airside = new THREE.Group();
  airside.name = 'airside';
  group.add(airside);

  const registerBoxCollider = (x0, x1, z0, z1, extraRot = 0) => {
    if (!addCollider) return;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const w = toWorld(cx, cz);
    addCollider({
      x: w.x,
      z: w.z,
      hw: Math.abs(x1 - x0) / 2,
      hd: Math.abs(z1 - z0) / 2,
      r: -localAngle + extraRot,
    });
  };

  // Shared emissive & structural materials (registered with lights registry)
  const makeGlowMat = (color, baseIntensity = 2.0, groupName = 'runway', vertexColor = false) => {
    const mat = new THREE.MeshStandardMaterial({
      color: vertexColor ? 0xffffff : color,
      emissive: vertexColor ? 0xffffff : color,
      emissiveIntensity: 0.15,
      roughness: 0.25,
      metalness: 0.05,
    });
    if (lights) lights.add(mat, baseIntensity, groupName);
    return mat;
  };

  // Instanced light bulbs use MeshBasicMaterial tinted by instanceColor so per-instance color glows cleanly at night
  const makeInstancedGlowMat = (baseOpacity = 1.0, groupName = 'runway') => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
      transparent: baseOpacity < 1,
      opacity: baseOpacity,
    });
    if (lights) {
      lights.add((val, factor) => {
        const lift = 0.28 + factor * 1.15;
        mat.color.setScalar(lift);
      }, 1, groupName);
    }
    return mat;
  };

  const unitPlane = new THREE.PlaneGeometry(1, 1);
  unitPlane.rotateX(-Math.PI / 2);

  // =========================================================================
  // 1. AIRSIDE GRASS BASE & SAFETY STRIP
  // =========================================================================
  const grassW = 3680;
  const grassD = 505;
  const grassBase = createGroundRect(grassW, grassD, materials.grassAirside, 0, 0);
  grassBase.position.set(0, 0.015, -135);
  airside.add(grassBase);

  // Subtle mowed infield strips parallel to Runway 09/27
  const infieldMat = materials.grassAirside.clone();
  infieldMat.color = new THREE.Color(0x889977);
  const stripBand = createGroundRect(3560, 56, infieldMat, 0, 0);
  stripBand.position.set(0, 0.02, -62);
  airside.add(stripBand);
  const stripSouth = createGroundRect(3560, 44, infieldMat, 0, 0);
  stripSouth.position.set(0, 0.02, 56);
  airside.add(stripSouth);

  // =========================================================================
  // 2. RUNWAY 09/27, SHOULDERS, BLAST PADS & MARKINGS
  // =========================================================================
  const rwyLen = RUNWAY.length;
  const rwyShoulders = createGroundRect(rwyLen + RUNWAY.blastPadLength * 2, RUNWAY.totalWidth, materials.asphalt, 18, 18);
  rwyShoulders.position.set(0, 0.045, RUNWAY.z);
  airside.add(rwyShoulders);

  const rwyDeck = createGroundRect(rwyLen, RUNWAY.width, materials.runwayAsphalt, 24, 24);
  rwyDeck.position.set(0, 0.07, RUNWAY.z);
  airside.add(rwyDeck);

  // Rubber touchdown zone skid marks near both ends
  const skidMat = makeTireSkidMaterial();
  const skidGeo = new THREE.PlaneGeometry(520, 14);
  skidGeo.rotateX(-Math.PI / 2);
  for (const sx of [-1260, 1260]) {
    const skid = new THREE.Mesh(skidGeo, skidMat);
    skid.position.set(sx, 0.076, 0);
    airside.add(skid);
  }

  // Painted white runway markings (instanced!)
  const whiteMarks = [];
  // Edge stripes
  whiteMarks.push({ x: 0, y: 0.095, z: -21.55, sx: rwyLen - 4, sy: 1, sz: 0.9 });
  whiteMarks.push({ x: 0, y: 0.095, z: 21.55, sx: rwyLen - 4, sy: 1, sz: 0.9 });
  // Centerline dashes (skip ends where numerals sit)
  for (let x = -1530; x <= 1500; x += 50) {
    whiteMarks.push({ x: x + 15, y: 0.095, z: 0, sx: 30, sy: 1, sz: 0.9 });
  }
  // End threshold bars & piano keys (12 bars per end — ICAO 45m width)
  for (const dir of [-1, 1]) {
    const endX = dir * 1700;
    // End bar
    whiteMarks.push({ x: endX - dir * 1.1, y: 0.096, z: 0, sx: 2.2, sy: 1, sz: 44.2 });
    // 12 piano keys (6 each side of centerline)
    const keyX = endX - dir * 21;
    for (let i = 0; i < 6; i++) {
      const zAbs = 3.2 + i * 3.3;
      whiteMarks.push({ x: keyX, y: 0.096, z: -zAbs, sx: 30, sy: 1, sz: 1.8 });
      whiteMarks.push({ x: keyX, y: 0.096, z: zAbs, sx: 30, sy: 1, sz: 1.8 });
    }
    // Aiming point markers (300m from threshold)
    const aimX = endX - dir * 300;
    whiteMarks.push({ x: aimX, y: 0.096, z: -11.5, sx: 48, sy: 1, sz: 9.5 });
    whiteMarks.push({ x: aimX, y: 0.096, z: 11.5, sx: 48, sy: 1, sz: 9.5 });

    // Touchdown Zone (TDZ) bars: 150m (3 bars), 450m (2 bars), 600m (1 bar)
    const tdzSets = [
      { dist: 150, count: 3 },
      { dist: 450, count: 2 },
      { dist: 600, count: 1 },
    ];
    for (const set of tdzSets) {
      const tx = endX - dir * set.dist;
      for (const side of [-1, 1]) {
        for (let b = 0; b < set.count; b++) {
          const z = side * (6.2 + b * 3.1);
          whiteMarks.push({ x: tx, y: 0.096, z, sx: 22.5, sy: 1, sz: 1.8 });
        }
      }
    }
  }

  // Runway 09 / 27 numerals
  const rwyNumGeo = new THREE.PlaneGeometry(24, 30);
  rwyNumGeo.rotateX(-Math.PI / 2);
  const num09 = new THREE.Mesh(rwyNumGeo, makeRunwayNumeralMaterial('09'));
  num09.position.set(-1622, 0.098, 0);
  num09.rotation.y = -Math.PI / 2;
  airside.add(num09);

  const num27 = new THREE.Mesh(rwyNumGeo, makeRunwayNumeralMaterial('27'));
  num27.position.set(1622, 0.098, 0);
  num27.rotation.y = Math.PI / 2;
  airside.add(num27);

  // Blast pad yellow chevrons
  const yellowMarks = [];
  for (const dir of [-1, 1]) {
    const startX = dir * 1705;
    for (let c = 0; c < 3; c++) {
      const tipX = startX + dir * (12 + c * 18);
      for (const side of [-1, 1]) {
        const backX = tipX + dir * 14;
        const backZ = side * 20;
        addSegmentInstances(yellowMarks, tipX, 0, backX, backZ, 1.0, 0.098);
      }
    }
  }

  // =========================================================================
  // 3. TAXIWAYS, CONNECTORS, FILLETS, MARKINGS & HOLD BARS
  // =========================================================================
  const par = TAXIWAYS.parallel;
  const parShoulder = createGroundRect(par.x1 - par.x0 + 30, par.width + par.shoulderWidth * 2, materials.asphalt, 18, 18);
  parShoulder.position.set((par.x0 + par.x1) / 2, 0.042, par.z);
  airside.add(parShoulder);

  const parDeck = createGroundRect(par.x1 - par.x0, par.width, materials.runwayAsphalt, 18, 18);
  parDeck.position.set((par.x0 + par.x1) / 2, 0.056, par.z);
  airside.add(parDeck);

  // Apron taxilane L (sits along south edge of concrete apron)
  const laneL = TAXIWAYS.apronTaxilane;
  const laneLDeck = createGroundRect(laneL.x1 - laneL.x0, laneL.width, materials.runwayAsphalt, 18, 18);
  laneLDeck.position.set((laneL.x0 + laneL.x1) / 2, 0.058, laneL.z);
  airside.add(laneLDeck);

  // Connector asphalt slabs + fillets
  const addConnectorRoad = (conn, isRunwayConn) => {
    const [ax, az] = conn.from;
    const [bx, bz] = conn.to;
    const len = Math.hypot(bx - ax, bz - az);
    const angle = Math.atan2(bx - ax, bz - az);
    const deck = createGroundRect(conn.width, len + 20, materials.runwayAsphalt, 16, 16);
    deck.position.set((ax + bx) / 2, 0.055, (az + bz) / 2);
    deck.rotation.y = angle;
    airside.add(deck);

    // Shoulder skirt
    const skirt = createGroundRect(conn.width + 12, len + 10, materials.asphalt, 16, 16);
    skirt.position.set((ax + bx) / 2, 0.041, (az + bz) / 2);
    skirt.rotation.y = angle;
    airside.add(skirt);

    // Smooth flared asphalt fillets at both ends
    const filletGeo = new THREE.CircleGeometry(conn.width * 0.92, 10);
    filletGeo.rotateX(-Math.PI / 2);
    const fA = new THREE.Mesh(filletGeo, materials.runwayAsphalt);
    fA.position.set(ax, 0.053, az);
    fA.receiveShadow = true;
    airside.add(fA);
    const fB = new THREE.Mesh(filletGeo, materials.runwayAsphalt);
    fB.position.set(bx, 0.053, bz);
    fB.receiveShadow = true;
    airside.add(fB);

    // Yellow centerline stripe
    addSegmentInstances(yellowMarks, ax, az, bx, bz, 0.35, 0.105, 0, 0, 2, isRunwayConn ? 24 : 2);

    // Double yellow edge lines along connector
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    const nx = -uz;
    const nz = ux;
    const edgeOff = conn.width / 2 - 1.1;
    const endTrim = isRunwayConn ? 32 : 14;
    for (const side of [-1, 1]) {
      for (const sep of [-0.22, 0.22]) {
        const off = side * edgeOff + sep;
        addSegmentInstances(
          yellowMarks,
          ax + nx * off,
          az + nz * off,
          bx + nx * off,
          bz + nz * off,
          0.18,
          0.105,
          0,
          0,
          14,
          endTrim,
        );
      }
    }

    // CAT I/II Holding-Position Markings & Stop Bars on runway connectors
    if (isRunwayConn) {
      const holdZ = -84;
      const t = (holdZ - az) / (bz - az);
      const hx = ax + (bx - ax) * t;
      const halfSlice = (conn.width / 2) / Math.max(0.5, Math.abs(uz));
      const holdW = halfSlice * 2 - 1.4;
      // 2 solid yellow lines (runway side = higher Z)
      yellowMarks.push({ x: hx, y: 0.108, z: holdZ + 0.6, sx: holdW, sy: 1, sz: 0.28 });
      yellowMarks.push({ x: hx, y: 0.108, z: holdZ + 0.15, sx: holdW, sy: 1, sz: 0.28 });
      // 2 dashed yellow lines (taxiway side = lower Z)
      for (let ox = -holdW / 2 + 1; ox < holdW / 2 - 0.5; ox += 2.2) {
        yellowMarks.push({ x: hx + ox, y: 0.108, z: holdZ - 0.35, sx: 1.1, sy: 1, sz: 0.28 });
        yellowMarks.push({ x: hx + ox, y: 0.108, z: holdZ - 0.8, sx: 1.1, sy: 1, sz: 0.28 });
      }
    }
  };

  for (const conn of TAXIWAYS.runwayConnectors) addConnectorRoad(conn, true);
  for (const conn of TAXIWAYS.apronConnectors) addConnectorRoad(conn, false);

  // Taxiway A yellow centerline + segmented double edge lines (open cleanly at intersections)
  yellowMarks.push({ x: 0, y: 0.105, z: par.z, sx: par.x1 - par.x0, sy: 1, sz: 0.35 });
  const pushEdgeLineWithGaps = (zLine, gaps) => {
    const sorted = gaps.slice().sort((a, b) => a[0] - b[0]);
    let cursor = par.x0;
    for (const [g0, g1] of sorted) {
      if (g0 > cursor + 0.5) {
        const w = g0 - cursor;
        yellowMarks.push({ x: cursor + w / 2, y: 0.104, z: zLine, sx: w, sy: 1, sz: 0.16 });
      }
      cursor = Math.max(cursor, g1);
    }
    if (par.x1 > cursor + 0.5) {
      const w = par.x1 - cursor;
      yellowMarks.push({ x: cursor + w / 2, y: 0.104, z: zLine, sx: w, sy: 1, sz: 0.16 });
    }
  };
  const northGaps = TAXIWAYS.apronConnectors.map((c) => [c.from[0] - c.width * 0.68, c.from[0] + c.width * 0.68]);
  const southGaps = TAXIWAYS.runwayConnectors.map((c) => {
    const dx = c.to[0] - c.from[0];
    const dz = c.to[1] - c.from[1];
    const half = (c.width * 0.72) / Math.max(0.5, Math.abs(dz) / Math.hypot(dx, dz));
    return [c.from[0] - half, c.from[0] + half];
  });
  for (const sep of [-0.22, 0.22]) {
    pushEdgeLineWithGaps(par.z - (par.width / 2 - 1.1) + sep, northGaps);
    pushEdgeLineWithGaps(par.z + (par.width / 2 - 1.1) + sep, southGaps);
  }
  // Taxilane L yellow centerline
  yellowMarks.push({ x: (laneL.x0 + laneL.x1) / 2, y: 0.106, z: laneL.z, sx: laneL.x1 - laneL.x0, sy: 1, sz: 0.35 });

  // =========================================================================
  // 4. MAIN CONCRETE APRON, STANDS & SERVICE ROAD
  // =========================================================================
  const apronW = APRON.x1 - APRON.x0;
  const apronD = APRON.z1 - APRON.z0;
  const apronSlab = createGroundRect(apronW, apronD, materials.concreteApron, 20, 20);
  apronSlab.position.set((APRON.x0 + APRON.x1) / 2, 0.05, (APRON.z0 + APRON.z1) / 2);
  airside.add(apronSlab);

  // Hangar pad concrete extension
  const hp = APRON.hangarPad;
  const hangarPad = createGroundRect(hp.x1 - hp.x0, hp.z1 - hp.z0, materials.concreteApron, 20, 20);
  hangarPad.position.set((hp.x0 + hp.x1) / 2, 0.049, (hp.z0 + hp.z1) / 2);
  airside.add(hangarPad);

  // Drivable asphalt apron service road lane behind stands (zero colliders!)
  const svcW = APRON.x1 - APRON.x0 - 40;
  const svcDeck = createGroundRect(svcW, 8.2, materials.asphalt, 14, 14);
  svcDeck.position.set((APRON.x0 + APRON.x1) / 2, 0.068, APRON.serviceRoadZ);
  airside.add(svcDeck);

  // Service road white edge lines & dashed centerline
  whiteMarks.push({ x: (APRON.x0 + APRON.x1) / 2, y: 0.112, z: APRON.serviceRoadZ - 3.8, sx: svcW, sy: 1, sz: 0.22 });
  whiteMarks.push({ x: (APRON.x0 + APRON.x1) / 2, y: 0.112, z: APRON.serviceRoadZ + 3.8, sx: svcW, sy: 1, sz: 0.22 });
  for (let x = APRON.x0 + 25; x < APRON.x1 - 25; x += 14) {
    yellowMarks.push({ x: x + 3, y: 0.112, z: APRON.serviceRoadZ, sx: 6, sy: 1, sz: 0.18 });
  }
  // Pedestrian zebra crossings near T1 and T3 terminal doors
  for (const cx of [-520, -400, -140, -10, 120]) {
    for (let s = -3.0; s <= 3.0; s += 1.0) {
      whiteMarks.push({ x: cx, y: 0.113, z: APRON.serviceRoadZ + s, sx: 3.4, sy: 1, sz: 0.45 });
    }
  }

  // Painted parking stands (ALL 18 stands from STANDS)
  const redMarks = [];
  const stencilGeo = new THREE.PlaneGeometry(11, 5.5);
  stencilGeo.rotateX(-Math.PI / 2);

  for (const st of STANDS) {
    const isWide = st.size === 'wide';
    const boxW = st.maxSpan - 3;
    const boxL = st.maxLength;
    const leadStartZ = laneL.z;
    const leadEndZ = st.noseZ + (isWide ? 4.5 : 3.2);

    // Lead-in yellow centerline from taxilane L to nosewheel stop bar
    addSegmentInstances(yellowMarks, st.lx, leadStartZ, st.lx, leadEndZ, 0.32, 0.108);

    // Nosewheel stop bar & secondary aircraft-type tick
    yellowMarks.push({ x: st.lx, y: 0.109, z: leadEndZ, sx: isWide ? 8 : 5.5, sy: 1, sz: 0.45 });
    yellowMarks.push({ x: st.lx, y: 0.109, z: leadEndZ + (isWide ? 8 : 5), sx: isWide ? 5.5 : 3.8, sy: 1, sz: 0.28 });

    // Wingtip / equipment clearance safety box (white perimeter)
    const bx0 = st.lx - boxW / 2;
    const bx1 = st.lx + boxW / 2;
    const bz0 = st.noseZ - 1.5;
    const bz1 = st.noseZ + boxL - 1.5;
    addSegmentInstances(whiteMarks, bx0, bz0, bx1, bz0, 0.24, 0.106);
    addSegmentInstances(whiteMarks, bx0, bz1, bx1, bz1, 0.24, 0.106);
    addSegmentInstances(whiteMarks, bx0, bz0, bx0, bz1, 0.24, 0.106);
    addSegmentInstances(whiteMarks, bx1, bz0, bx1, bz1, 0.24, 0.106);

    // Red GSE equipment staging box beside nose-right of stand
    const gseX = st.lx + boxW / 2 - 4.5;
    const gseZ = st.noseZ + (isWide ? 14 : 9);
    const gw = 6.2;
    const gd = isWide ? 14 : 10;
    addSegmentInstances(redMarks, gseX - gw / 2, gseZ - gd / 2, gseX + gw / 2, gseZ - gd / 2, 0.28, 0.112);
    addSegmentInstances(redMarks, gseX - gw / 2, gseZ + gd / 2, gseX + gw / 2, gseZ + gd / 2, 0.28, 0.112);
    addSegmentInstances(redMarks, gseX - gw / 2, gseZ - gd / 2, gseX - gw / 2, gseZ + gd / 2, 0.28, 0.112);
    addSegmentInstances(redMarks, gseX + gw / 2, gseZ - gd / 2, gseX + gw / 2, gseZ + gd / 2, 0.28, 0.112);
    // Subtle diagonal red hatch inside GSE box
    for (let h = -gd / 2 + 2; h < gd / 2 - 1; h += 3.2) {
      addSegmentInstances(redMarks, gseX - gw / 2 + 0.5, gseZ + h, gseX + gw / 2 - 0.5, gseZ + h - 2.0, 0.16, 0.112);
    }

    // Crisp painted stand ID stencil near taxiway lead-in
    const stencilMat = makeStandStencilMaterial(st.id, st.class);
    const sMesh = new THREE.Mesh(stencilGeo, stencilMat);
    sMesh.position.set(st.lx - (isWide ? 9 : 7), 0.116, laneL.z - 22);
    airside.add(sMesh);
  }

  // Hangar pad yellow taxi lead-in stripe
  addSegmentInstances(yellowMarks, 960, laneL.z, 1050, laneL.z, 0.35, 0.106);
  addSegmentInstances(yellowMarks, 1050, laneL.z, 1050, -352, 0.35, 0.106);

  // Flush instanced painted markings (just 3 draw calls total!)
  const whiteInst = buildInstanced(unitPlane, materials.markingWhite, whiteMarks);
  const yellowInst = buildInstanced(unitPlane, materials.markingYellow, yellowMarks);
  const redInst = buildInstanced(unitPlane, materials.markingRed, redMarks);
  if (whiteInst) airside.add(whiteInst);
  if (yellowInst) airside.add(yellowInst);
  if (redInst) airside.add(redInst);

  // =========================================================================
  // 5. ILLUMINATED TAXIWAY GUIDANCE SIGNS
  // =========================================================================
  const signPostGeo = new THREE.BoxGeometry(0.18, 0.8, 0.18);
  const signPosts = [];
  const signBoxMat = materials.darkSteel;

  const addGuidanceSign = (lx, lz, lines, { bg = '#eab308', fg = '#111827', accent = null, border = '#111827', w = 5.4, h = 1.15, rotY = 0 } = {}) => {
    const tex = makeSignTexture({ lines, bg, fg, accent, border, width: 512, height: 128 });
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: 0.25,
      roughness: 0.38,
    });
    if (lights) lights.add(faceMat, 1.35, 'taxiway');

    const signGeo = new THREE.BoxGeometry(w, h, 0.24);
    const holder = new THREE.Group();
    holder.position.set(lx, h / 2 + 0.38, lz);
    holder.rotation.y = rotY;
    const body = new THREE.Mesh(signGeo, [signBoxMat, signBoxMat, signBoxMat, signBoxMat, faceMat, faceMat]);
    holder.add(body);
    airside.add(holder);

    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    for (const ox of [-w * 0.32, w * 0.32]) {
      signPosts.push({ x: lx + ox * cos, y: 0.4, z: lz - ox * sin, sx: 1, sy: 1, sz: 1 });
    }
  };

  // Hold-position mandatory red signs paired with yellow location signs on A1..A8
  for (const conn of TAXIWAYS.runwayConnectors) {
    const [ax, az] = conn.from;
    const [bx, bz] = conn.to;
    const len = Math.hypot(bx - ax, bz - az);
    const uz = (bz - az) / len;
    const holdZ = -84;
    const t = (holdZ - az) / (bz - az);
    const hx = ax + (bx - ax) * t;
    const halfSlice = (conn.width / 2) / Math.max(0.5, Math.abs(uz));
    addGuidanceSign(hx - halfSlice - 5.4, holdZ + 1.5, ['09-27'], {
      bg: '#b91c1c', fg: '#ffffff', border: '#ffffff', w: 5.2, h: 1.2,
    });
    addGuidanceSign(hx + halfSlice + 4.8, holdZ + 1.5, [conn.id], {
      bg: '#111827', fg: '#facc15', border: '#facc15', w: 3.4, h: 1.2,
    });
  }
  // Parallel taxiway A & apron connector signs
  for (const conn of TAXIWAYS.apronConnectors) {
    const [ax] = conn.from;
    addGuidanceSign(ax + conn.width / 2 + 5.5, par.z - 16, [`${conn.id} | ← A →`], {
      bg: '#facc15', fg: '#111827', border: '#111827', w: 6.4, h: 1.15,
    });
  }
  // Major taxiway location signs along A & L
  addGuidanceSign(-920, par.z + 18, ['A'], { bg: '#111827', fg: '#facc15', border: '#facc15', w: 2.8, h: 1.1 });
  addGuidanceSign(150, par.z + 18, ['A'], { bg: '#111827', fg: '#facc15', border: '#facc15', w: 2.8, h: 1.1 });
  addGuidanceSign(-180, laneL.z + 16, ['L'], { bg: '#111827', fg: '#facc15', border: '#facc15', w: 2.8, h: 1.1 });
  addGuidanceSign(460, laneL.z + 16, ['L'], { bg: '#111827', fg: '#facc15', border: '#facc15', w: 2.8, h: 1.1 });
  addGuidanceSign(0, -52, ['← 09 | 27 →'], { bg: '#eab308', fg: '#111827', border: '#111827', w: 6.8, h: 1.2 });

  const signPostInst = buildInstanced(signPostGeo, materials.darkSteel, signPosts);
  if (signPostInst) airside.add(signPostInst);

  // =========================================================================
  // 6. FULL INSTANCED AVIATION LIGHTING SYSTEM
  // =========================================================================
  const rwyLightStalks = [];
  const rwyLightBulbs = [];
  const clDiscs = [];
  const twyStalks = [];
  const twyBulbs = [];
  const alsPoles = [];
  const alsBulbs = [];
  const stopBarBulbs = [];

  // Runway edge lights (white, amber in final 600m caution zone)
  for (let x = -1700; x <= 1700; x += 60) {
    const isCaution = Math.abs(x) >= 1100;
    const col = isCaution ? 0xffb324 : 0xfff4d6;
    for (const side of [-1, 1]) {
      const z = side * 24.0;
      rwyLightStalks.push({ x, y: 0.24, z });
      rwyLightBulbs.push({ x, y: 0.52, z, color: col });
    }
  }
  // Threshold green & runway end red lights
  for (const dir of [-1, 1]) {
    const tx = dir * 1701.5;
    for (let z = -22; z <= 22; z += 4.4) {
      rwyLightBulbs.push({ x: tx - dir * 0.8, y: 0.32, z, color: 0x1ee66b });
      rwyLightBulbs.push({ x: tx + dir * 1.4, y: 0.32, z, color: 0xff2a2a });
    }
  }
  // Recessed runway centerline lights (ICAO: white -> alt red/white last 900m -> red last 300m)
  for (let x = -1680; x <= 1680; x += 30) {
    const distFromEnd = 1700 - Math.abs(x);
    let col = 0xfff6e0;
    if (distFromEnd <= 300) col = 0xff2828;
    else if (distFromEnd <= 900 && Math.floor(distFromEnd / 30) % 2 === 0) col = 0xff2828;
    clDiscs.push({ x, y: 0.115, z: 0, color: col });
  }

  // Approach Lighting System (ALS) extending 300m beyond BOTH thresholds
  const alsStrobePositions09 = [];
  const alsStrobePositions27 = [];
  for (const dir of [-1, 1]) {
    for (let d = 30; d <= 300; d += 30) {
      const x = dir * (1700 + d);
      const isCrossbar = d === 150 || d === 300;
      const poleH = d > 110 ? 3.4 + ((d - 110) / 190) * 1.4 : 1.2 + (d / 110) * 1.4;
      const span = isCrossbar ? (d === 300 ? 30 : 20) : 5;
      const step = isCrossbar ? 3.3 : 2.5;
      for (let z = -span; z <= span; z += step) {
        alsPoles.push({ x, y: poleH / 2, z, sx: 1, sy: poleH, sz: 1 });
        alsBulbs.push({ x, y: poleH + 0.22, z, color: isCrossbar && Math.abs(z) > 8 ? 0xff4030 : 0xfff8e6 });
      }
      if (dir === -1) alsStrobePositions09.push({ x, y: poleH + 0.55 });
      else alsStrobePositions27.push({ x, y: poleH + 0.55 });
    }
  }
  // Reverse strobe arrays so sequence runs inward toward threshold
  alsStrobePositions09.reverse();
  alsStrobePositions27.reverse();

  // Blue taxiway edge lights along parallel A, apron taxilane L, and connectors
  for (let x = par.x0; x <= par.x1; x += 48) {
    twyStalks.push({ x, y: 0.22, z: par.z + par.width / 2 + 1.1 });
    twyBulbs.push({ x, y: 0.46, z: par.z + par.width / 2 + 1.1, color: 0x2b8bff });
    // Skip north edge lights inside connector mouths
    const inMouth = TAXIWAYS.apronConnectors.some((c) => Math.abs(x - c.from[0]) < c.width * 0.75);
    if (!inMouth) {
      twyStalks.push({ x, y: 0.22, z: par.z - par.width / 2 - 1.1 });
      twyBulbs.push({ x, y: 0.46, z: par.z - par.width / 2 - 1.1, color: 0x2b8bff });
    }
  }
  for (let x = laneL.x0; x <= laneL.x1; x += 52) {
    twyStalks.push({ x, y: 0.22, z: laneL.z + laneL.width / 2 + 1.2 });
    twyBulbs.push({ x, y: 0.46, z: laneL.z + laneL.width / 2 + 1.2, color: 0x2b8bff });
  }
  for (const conn of [...TAXIWAYS.runwayConnectors, ...TAXIWAYS.apronConnectors]) {
    const [ax, az] = conn.from;
    const [bx, bz] = conn.to;
    const len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    const nx = -uz;
    const nz = ux;
    const off = conn.width / 2 + 1.1;
    for (let d = 24; d < len - 28; d += 30) {
      for (const side of [-1, 1]) {
        const px = ax + ux * d + nx * side * off;
        const pz = az + uz * d + nz * side * off;
        twyStalks.push({ x: px, y: 0.22, z: pz });
        twyBulbs.push({ x: px, y: 0.46, z: pz, color: 0x2b8bff });
      }
    }
  }
  // Red stop-bar lights at runway holding positions
  for (const conn of TAXIWAYS.runwayConnectors) {
    const [ax, az] = conn.from;
    const [bx, bz] = conn.to;
    const len = Math.hypot(bx - ax, bz - az);
    const uz = (bz - az) / len;
    const holdZ = -84;
    const t = (holdZ - az) / (bz - az);
    const hx = ax + (bx - ax) * t;
    const halfSlice = (conn.width / 2) / Math.max(0.5, Math.abs(uz));
    for (let ox = -halfSlice + 2.4; ox <= halfSlice - 2.4; ox += 3.5) {
      stopBarBulbs.push({ x: hx + ox, y: 0.14, z: holdZ + 0.9, color: 0xff2424 });
    }
  }

  // Create instanced lighting meshes
  const stalkGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.48, 6);
  const bulbGeo = new THREE.SphereGeometry(0.24, 8, 6);
  const clDiscGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.05, 8);
  const alsPoleGeo = new THREE.CylinderGeometry(0.08, 0.12, 1, 6);
  const alsBulbGeo = new THREE.SphereGeometry(0.32, 8, 6);
  const stopBulbGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.08, 8);

  const rwyGlowMat = makeInstancedGlowMat(1.0, 'runway');
  const twyGlowMat = makeInstancedGlowMat(1.0, 'taxiway');
  const alsGlowMat = makeInstancedGlowMat(1.0, 'approach');

  const meshesToAdd = [
    buildInstanced(stalkGeo, materials.darkSteel, rwyLightStalks),
    buildInstanced(bulbGeo, rwyGlowMat, rwyLightBulbs),
    buildInstanced(clDiscGeo, rwyGlowMat, clDiscs),
    buildInstanced(stalkGeo, materials.darkSteel, twyStalks),
    buildInstanced(bulbGeo, twyGlowMat, twyBulbs),
    buildInstanced(alsPoleGeo, materials.steel, alsPoles),
    buildInstanced(alsBulbGeo, alsGlowMat, alsBulbs),
    buildInstanced(stopBulbGeo, rwyGlowMat, stopBarBulbs),
  ];
  for (const m of meshesToAdd) if (m) airside.add(m);

  // Sequenced flashing ALS rabbit strobe spheres (2 animated meshes, zero per-frame allocations)
  const strobeGeo = new THREE.SphereGeometry(0.68, 10, 8);
  const strobeMat09 = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const strobeMat27 = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const strobe09 = new THREE.Mesh(strobeGeo, strobeMat09);
  const strobe27 = new THREE.Mesh(strobeGeo, strobeMat27);
  airside.add(strobe09, strobe27);

  // 4-light PAPI boxes near both touchdown zones (2 white + 2 red)
  const papiRedMat = makeGlowMat(0xff2525, 2.2, 'approach');
  const papiWhiteMat = makeGlowMat(0xfff5dc, 2.2, 'approach');
  const papiBoxGeo = new THREE.BoxGeometry(1.8, 0.65, 1.3);
  const papiLensGeo = new THREE.BoxGeometry(0.12, 0.44, 0.96);

  const buildPapi = (x, startZ, stepZ, facingSignX) => {
    for (let i = 0; i < 4; i++) {
      const z = startZ + i * stepZ;
      const box = new THREE.Mesh(papiBoxGeo, materials.darkSteel);
      box.position.set(x, 0.55, z);
      airside.add(box);
      const lens = new THREE.Mesh(papiLensGeo, i < 2 ? papiWhiteMat : papiRedMat);
      lens.position.set(x + facingSignX * 0.92, 0.55, z);
      airside.add(lens);
    }
  };
  buildPapi(-1400, 36, 6.2, -1); // RWY 09 left side (south)
  buildPapi(1400, -36, -6.2, 1); // RWY 27 left side (north)

  // =========================================================================
  // 7. HIGH-MAST APRON FLOODLIGHT TOWERS & LIGHT POOLS
  // =========================================================================
  // Placed midway between stand jet bridges so zero masts clip aircraft noses or boarding bridges
  const mastXs = [-630, -564, -460, -356, -272, -175, -95, -15, 65, 145, 238, 320, 445, 615, 715, 805, 910];
  const mastH = 26;
  const mastPoles = [];
  const mastBases = [];
  const mastHeads = [];
  const mastLenses = [];
  const mastBeacons = [];
  const poolMat = makeApronPoolMaterial();
  if (lights) {
    lights.add((val) => {
      poolMat.opacity = val;
    }, 0.78, 'apron');
  }
  const poolGeo = new THREE.PlaneGeometry(78, 66);
  poolGeo.rotateX(-Math.PI / 2);

  for (const mx of mastXs) {
    const mz = -371.5; // Safetly behind the service road (z: -368..-360), never blocks driving!
    mastBases.push({ x: mx, y: 0.7, z: mz });
    mastPoles.push({ x: mx, y: mastH / 2, z: mz });
    mastHeads.push({ x: mx, y: mastH + 0.5, z: mz + 0.8 });
    mastLenses.push({ x: mx, y: mastH + 0.1, z: mz + 1.4, rotX: 0.5 });
    mastBeacons.push({ x: mx, y: mastH + 1.5, z: mz });

    // Soft additive light pool on apron concrete
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.position.set(mx, 0.13, -326);
    airside.add(pool);

    registerBoxCollider(mx - 0.8, mx + 0.8, mz - 0.8, mz + 0.8);
  }

  const mastLensMat = makeGlowMat(0xffeec4, 2.5, 'apron');
  const beaconMat = makeGlowMat(0xff2c2c, 2.4, 'beacon');

  airside.add(buildInstanced(new THREE.CylinderGeometry(0.65, 0.85, 1.4, 8), materials.granitePlinth, mastBases, { castShadow: true }));
  airside.add(buildInstanced(new THREE.CylinderGeometry(0.28, 0.52, mastH, 8), materials.steel, mastPoles, { castShadow: true }));
  airside.add(buildInstanced(new THREE.BoxGeometry(5.6, 0.9, 1.8), materials.darkSteel, mastHeads));
  airside.add(buildInstanced(new THREE.BoxGeometry(5.0, 0.55, 1.0), mastLensMat, mastLenses));
  airside.add(buildInstanced(new THREE.SphereGeometry(0.26, 8, 6), beaconMat, mastBeacons));

  // =========================================================================
  // 8. ANIMATED WINDSOCKS (RWY 09 & RWY 27)
  // =========================================================================
  const windsockPivots = [];
  const wsOrange = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.72, side: THREE.DoubleSide });
  const wsWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.72, side: THREE.DoubleSide });

  const buildWindsock = (wx, wz) => {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.4, 8), materials.granitePlinth);
    base.position.set(wx, 0.2, wz);
    airside.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 7.6, 8), materials.markingWhite);
    pole.position.set(wx, 3.8, wz);
    pole.castShadow = true;
    airside.add(pole);

    const pivot = new THREE.Group();
    pivot.position.set(wx, 7.45, wz);
    // Segmented orange-white-orange-white-orange fabric cone pointing along +X
    const segLen = 0.78;
    for (let s = 0; s < 5; s++) {
      const r0 = 0.46 - s * 0.068;
      const r1 = r0 - 0.062;
      const cone = new THREE.Mesh(
        new THREE.CylinderGeometry(r1, r0, segLen, 10, 1, true),
        s % 2 === 0 ? wsOrange : wsWhite,
      );
      cone.rotation.z = -Math.PI / 2;
      cone.position.set(0.35 + s * segLen + segLen / 2, -s * 0.05, 0);
      pivot.add(cone);
    }
    airside.add(pivot);
    windsockPivots.push(pivot);
    registerBoxCollider(wx - 0.6, wx + 0.6, wz - 0.6, wz + 0.6);
  };
  buildWindsock(-1360, 62);
  buildWindsock(1360, -62);

  // =========================================================================
  // 9. PERIMETER BOUNDARY WALL & SECURITY WATCHTOWERS
  // =========================================================================
  const wallBaseItems = [];
  const fenceMeshItems = [];
  const fencePostItems = [];

  const addPerimeterSegment = (ax, az, bx, bz) => {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    const rotY = Math.atan2(dx, dz);
    const cx = (ax + bx) / 2;
    const cz = (az + bz) / 2;
    wallBaseItems.push({ x: cx, y: 0.75, z: cz, sx: 0.45, sy: 1.5, sz: len, rotY });
    fenceMeshItems.push({ x: cx, y: 2.3, z: cz, sx: 0.08, sy: 1.6, sz: len, rotY });
    const count = Math.floor(len / 8);
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      fencePostItems.push({ x: ax + dx * t, y: 1.9, z: az + dz * t });
    }
    // World collider aligned along segment
    const hw = Math.abs(dx) > Math.abs(dz) ? len / 2 : 0.35;
    const hd = Math.abs(dx) > Math.abs(dz) ? 0.35 : len / 2;
    registerBoxCollider(cx - hw, cx + hw, cz - hd, cz + hd);
  };

  // South, west, east perimeter walls & outer north wings (leaving terminals, apron, ARFF, hangar open!)
  addPerimeterSegment(-1810, 98, 1810, 98);
  addPerimeterSegment(-1810, -375, -1810, 98);
  addPerimeterSegment(1810, -375, 1810, 98);
  addPerimeterSegment(-1810, -375, -940, -375);
  addPerimeterSegment(1155, -375, 1810, -375);

  const chainLinkMat = new THREE.MeshStandardMaterial({
    color: 0x6b7280,
    roughness: 0.6,
    metalness: 0.5,
    transparent: true,
    opacity: 0.52,
  });

  airside.add(buildInstanced(new THREE.BoxGeometry(1, 1, 1), materials.granitePlinth, wallBaseItems));
  airside.add(buildInstanced(new THREE.BoxGeometry(1, 1, 1), chainLinkMat, fenceMeshItems));
  airside.add(buildInstanced(new THREE.BoxGeometry(0.16, 3.8, 0.16), materials.darkSteel, fencePostItems));

  // Security watchtowers around the perimeter
  const towerPositions = [
    [-1680, 104],
    [-1120, 104],
    [-560, 104],
    [0, 104],
    [560, 104],
    [1120, 104],
    [1680, 104],
    [-1816, -150],
    [1816, -150],
  ];
  const legGeo = new THREE.BoxGeometry(0.55, 8.2, 0.55);
  const cabGeo = new THREE.BoxGeometry(4.4, 2.8, 4.4);
  const cabGlassGeo = new THREE.BoxGeometry(4.52, 1.4, 4.52);
  const roofGeo = new THREE.ConeGeometry(3.8, 1.6, 4);
  const tLegs = [];
  const tCabs = [];
  const tGlass = [];
  const tRoofs = [];
  const tBeacons = [];

  for (const [tx, tz] of towerPositions) {
    for (const ox of [-1.5, 1.5]) {
      for (const oz of [-1.5, 1.5]) {
        tLegs.push({ x: tx + ox, y: 4.1, z: tz + oz });
      }
    }
    tCabs.push({ x: tx, y: 9.4, z: tz });
    tGlass.push({ x: tx, y: 9.85, z: tz });
    tRoofs.push({ x: tx, y: 11.6, z: tz, rotY: Math.PI / 4 });
    tBeacons.push({ x: tx, y: 12.55, z: tz });
    registerBoxCollider(tx - 2.3, tx + 2.3, tz - 2.3, tz + 2.3);
  }
  airside.add(buildInstanced(legGeo, materials.plasterWall, tLegs, { castShadow: true }));
  airside.add(buildInstanced(cabGeo, materials.creamFacade, tCabs, { castShadow: true }));
  airside.add(buildInstanced(cabGlassGeo, materials.darkGlass, tGlass));
  airside.add(buildInstanced(roofGeo, materials.terracottaRoof, tRoofs, { castShadow: true }));
  airside.add(buildInstanced(new THREE.SphereGeometry(0.24, 8, 6), beaconMat, tBeacons));

  // =========================================================================
  // 10. ANIMATION & LIGHTING UPDATE (zero per-frame allocations!)
  // =========================================================================
  const alsCount = alsStrobePositions09.length;

  function update(t = 0, _dt = 0, lightState = null) {
    // Determine lighting strength
    const night = typeof lightState === 'number'
      ? lightState
      : (lightState?.night ?? 0);
    const monsoon = lightState?.monsoon ?? 0;
    const vis = Math.min(1, Math.max(night, monsoon * 0.8));

    // Gentle prevailing westerly sea breeze with subtle gusts on windsocks
    for (let i = 0; i < windsockPivots.length; i++) {
      const p = windsockPivots[i];
      p.rotation.y = Math.sin(t * 0.42 + i * 1.3) * 0.22 + 0.14;
      p.rotation.z = Math.sin(t * 2.1 + i * 0.9) * 0.045 - 0.06;
    }

    // Sequenced ALS rabbit strobe traveling toward thresholds at ~2 cycles/sec
    const phase = (t * 2.0) % 1;
    const idx = Math.floor(phase * alsCount);
    const p09 = alsStrobePositions09[idx];
    const p27 = alsStrobePositions27[idx];
    strobe09.visible = vis > 0.08;
    strobe27.visible = vis > 0.08;
    if (p09 && p27) {
      strobe09.position.set(p09.x, p09.y, 0);
      strobe27.position.set(p27.x, p27.y, 0);
      const pulse = 0.75 + vis * 1.6;
      strobeMat09.color.setScalar(pulse);
      strobeMat27.color.setScalar(pulse);
    }

    // Slow aviation obstacle beacon pulse on floodlight masts & watchtowers
    const blink = Math.sin(t * 2.6) > 0.2 ? 1.0 : 0.18;
    beaconMat.emissiveIntensity = (0.4 + vis * 2.4) * blink;
  }

  return { update };
}

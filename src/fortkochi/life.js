/**
 * Living Fort Kochi Harbour & heritage street atmosphere:
 * - Animated Kochi Water Metro / Vypeen Ro-Ro Ferry shuttling across the channel
 * - Distant giant container ship cruising the North Shipping Channel
 * - 8 bobbing wooden Kerala fishing boats / vallams with evening hull lanterns
 * - 8 pulsing red/green harbour channel buoys
 * - 22 flocking flapping seagulls circling the Chinese fishing nets & beach
 * - 3 colorful flying kites over Fort Kochi Beach
 * - 56 strolling walkers on beach promenade, Vasco Square & Princess Street curbs
 *
 * Zero per-frame allocations inside update(), zero road colliders.
 */
import * as THREE from 'three';
import { LANDMARKS, WATER_BOUNDS, WATER_LEVEL, inWaterLocal } from './layout.js';

function makeCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeFerrySignTex() {
  const c = makeCanvas(512, 64);
  if (!c) {
    const t = new THREE.DataTexture(new Uint8Array([14, 116, 144, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0e7490';
  ctx.fillRect(0, 0, 512, 64);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 26px "Inter", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('KOCHI WATER METRO · ജല മെട്രോ', 256, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Main builder
// ---------------------------------------------------------------------------
export function buildFortKochiLife({ group, lights }) {
  const lifeGroup = new THREE.Group();
  lifeGroup.name = 'fortkochi-life';
  group.add(lifeGroup);

  const rand = makeRng(17240901);
  let nightLevel = 0.25;
  if (lights?.add) {
    lights.add((val) => {
      nightLevel = val;
    }, 1, 'harbour');
  }

  // -------------------------------------------------------------------------
  // 1. Animated Kochi Water Metro / Vypeen Ferry (catamaran hull + wake)
  // -------------------------------------------------------------------------
  const ferryGroup = new THREE.Group();
  const ferryHullMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.36, metalness: 0.18 });
  const ferryTealMat = new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.32, metalness: 0.24 });
  const ferryDeckMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.78 });
  const ferryGlassMat = new THREE.MeshStandardMaterial({
    color: 0x164e63,
    emissive: 0xffd082,
    emissiveIntensity: 0.45,
    roughness: 0.12,
    metalness: 0.5,
  });
  const ferrySignMat = new THREE.MeshStandardMaterial({ map: makeFerrySignTex(), roughness: 0.35 });
  const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 });

  // Twin catamaran pontoons
  for (const sx of [-3.3, 3.3]) {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.5, 25.0), ferryHullMat);
    hull.position.set(sx, 0.25, 0);
    hull.castShadow = true;
    const bow = new THREE.Mesh(new THREE.ConeGeometry(1.4, 3.8, 4), ferryTealMat);
    bow.rotation.x = -Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.scale.set(1.2, 0.75, 1.0);
    bow.position.set(sx, 0.35, -14.2);
    const stern = bow.clone();
    stern.rotation.x = Math.PI / 2;
    stern.position.z = 14.2;
    ferryGroup.add(hull, bow, stern);
  }
  // Main car/passenger deck & cabin
  const fDeck = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.65, 24.5), ferryDeckMat);
  fDeck.position.set(0, 1.15, 0);
  const fStripe = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.55, 23.0), ferryTealMat);
  fStripe.position.set(0, 1.65, 0);
  const fCabin = new THREE.Mesh(new THREE.BoxGeometry(7.8, 2.75, 17.5), ferryHullMat);
  fCabin.position.set(0, 2.95, 0);
  fCabin.castShadow = true;
  const fWin = new THREE.Mesh(new THREE.BoxGeometry(8.0, 1.25, 15.6), ferryGlassMat);
  fWin.position.set(0, 3.05, 0);
  const fRoof = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.32, 18.8), ferryTealMat);
  fRoof.position.set(0, 4.45, 0);
  // Side fascia signage boards
  const signGeo = new THREE.PlaneGeometry(11.0, 1.05);
  const signL = new THREE.Mesh(signGeo, ferrySignMat);
  signL.position.set(-4.02, 2.02, 0);
  signL.rotation.y = -Math.PI / 2;
  const signR = new THREE.Mesh(signGeo, ferrySignMat);
  signR.position.set(4.02, 2.02, 0);
  signR.rotation.y = Math.PI / 2;
  // Wheelhouse + radar mast
  const wheelhouse = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.65, 4.0), ferryHullMat);
  wheelhouse.position.set(0, 5.4, -3.5);
  const whGlass = new THREE.Mesh(new THREE.BoxGeometry(4.32, 0.8, 3.2), ferryGlassMat);
  whGlass.position.set(0, 5.55, -3.65);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 4.2, 6), darkTrimMat);
  mast.position.set(0, 7.6, -3.5);
  const ferryBeaconMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const ferryBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), ferryBeaconMat);
  ferryBeacon.position.set(0, 9.75, -3.5);
  const navRed = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff2222 }));
  navRed.position.set(-4.3, 4.65, -7.8);
  const navGreen = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), new THREE.MeshBasicMaterial({ color: 0x22ee55 }));
  navGreen.position.set(4.3, 4.65, -7.8);

  // Trailing foam wake ribbon
  const wakeMat = new THREE.MeshBasicMaterial({
    color: 0xe6f6fb,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const wakeGeo = new THREE.PlaneGeometry(8.5, 28);
  wakeGeo.rotateX(-Math.PI / 2);
  const wake = new THREE.Mesh(wakeGeo, wakeMat);
  wake.position.set(0, 0.08, 25);

  ferryGroup.add(fDeck, fStripe, fCabin, fWin, fRoof, signL, signR, wheelhouse, whGlass, mast, ferryBeacon, navRed, navGreen, wake);
  const [fx0, fz0] = WATER_BOUNDS.ferryRoute.from; // [145, -425]
  const [, fz1] = WATER_BOUNDS.ferryRoute.to;       // [145, -675]
  ferryGroup.position.set(fx0, WATER_LEVEL, fz0);
  lifeGroup.add(ferryGroup);

  // -------------------------------------------------------------------------
  // 2. Distant Container Ship in North Shipping Channel (choreographed safe!)
  // -------------------------------------------------------------------------
  const shipGroup = new THREE.Group();
  const shipHullMat = new THREE.MeshStandardMaterial({ color: 0x16263b, roughness: 0.58, metalness: 0.25 });
  const shipRedMat = new THREE.MeshStandardMaterial({ color: 0x8c2420, roughness: 0.62 });
  const shipWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.42 });
  const shipWinMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a5f,
    emissive: 0xffe099,
    emissiveIntensity: 0.45,
    roughness: 0.18,
  });

  const sHull = new THREE.Mesh(new THREE.BoxGeometry(165, 11.0, 26), shipHullMat);
  sHull.position.set(0, 5.2, 0);
  const sBoot = new THREE.Mesh(new THREE.BoxGeometry(168, 2.2, 26.4), shipRedMat);
  sBoot.position.set(0, 0.8, 0);
  const sBow = new THREE.Mesh(new THREE.ConeGeometry(16, 26, 4), shipHullMat);
  sBow.rotation.z = -Math.PI / 2;
  sBow.rotation.x = Math.PI / 4;
  sBow.scale.set(0.65, 1.0, 1.05);
  sBow.position.set(93, 5.6, 0);
  const sBridge = new THREE.Mesh(new THREE.BoxGeometry(20, 22, 24), shipWhiteMat);
  sBridge.position.set(-60, 18.5, 0);
  const sBridgeWin = new THREE.Mesh(new THREE.BoxGeometry(20.6, 2.2, 21), shipWinMat);
  sBridgeWin.position.set(-60, 27.0, 0);
  const sFunnel = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.2, 8.5, 10), shipRedMat);
  sFunnel.position.set(-68, 32.0, 0);
  const sBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.6, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff2222 }));
  sBeacon.position.set(-68, 36.8, 0);
  const sMast = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 16, 6), shipWhiteMat);
  sMast.position.set(76, 17, 0);
  const sMastLight = new THREE.Mesh(new THREE.SphereGeometry(0.55, 6, 5), new THREE.MeshBasicMaterial({ color: 0xfff8dc }));
  sMastLight.position.set(76, 25.4, 0);
  shipGroup.add(sHull, sBoot, sBow, sBridge, sBridgeWin, sFunnel, sBeacon, sMast, sMastLight);

  // Stacked colorful ISO shipping containers (single InstancedMesh!)
  const boxGeo = new THREE.BoxGeometry(12.2, 2.8, 4.4);
  const boxColors = [0xdc2626, 0x0284c7, 0x15803d, 0xea580c, 0xca8a04, 0x475569, 0x0f766e];
  const containerList = [];
  for (let row = 0; row < 8; row++) {
    const cx = -38 + row * 13.4;
    for (let col = -2; col <= 2; col++) {
      const tiers = 2 + Math.floor(rand() * 3);
      for (let tier = 0; tier < tiers; tier++) {
        containerList.push({ x: cx, y: 12.1 + tier * 2.9, z: col * 4.75, c: boxColors[Math.floor(rand() * boxColors.length)] });
      }
    }
  }
  const contInst = new THREE.InstancedMesh(boxGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65 }), containerList.length);
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  for (let i = 0; i < containerList.length; i++) {
    const ct = containerList[i];
    dummy.position.set(ct.x, ct.y, ct.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    contInst.setMatrixAt(i, dummy.matrix);
    cTmp.setHex(ct.c);
    contInst.setColorAt(i, cTmp);
  }
  contInst.instanceMatrix.needsUpdate = true;
  if (contInst.instanceColor) contInst.instanceColor.needsUpdate = true;
  shipGroup.add(contInst);
  lifeGroup.add(shipGroup);

  // -------------------------------------------------------------------------
  // 3. Bobbing Wooden Kerala Fishing Boats / Vallams with Lanterns
  // -------------------------------------------------------------------------
  const boats = [];
  const boatCoords = [
    [-275, -320, 0.4, 0x1d4ed8],
    [-195, -365, -0.25, 0xb91c1c],
    [-85, -390, 0.12, 0x0f766e],
    [15, -395, 0.6, 0xd97706],
    [295, -430, -0.5, 0x1d4ed8],
    [435, -445, 0.3, 0xb91c1c],
    [-465, -185, 0.85, 0x0f766e],
    [-610, -40, 1.15, 0xd97706],
  ];
  const teakMat = new THREE.MeshStandardMaterial({ color: 0x4b2e19, roughness: 0.84 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0xc2b280, roughness: 0.88, side: THREE.DoubleSide });
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });

  for (let i = 0; i < boatCoords.length; i++) {
    const [bx, bz, yaw, trimHex] = boatCoords[i];
    if (!inWaterLocal(bx, bz)) continue;
    const b = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.85, 9.4), teakMat);
    hull.position.y = 0.25;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.26, 9.5), new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.55 }));
    trim.position.y = 0.62;
    const prow = new THREE.Mesh(new THREE.ConeGeometry(1.3, 3.2, 4), teakMat);
    prow.rotation.x = -Math.PI / 2 - 0.18;
    prow.position.set(0, 0.72, -5.8);
    const stern = new THREE.Mesh(new THREE.ConeGeometry(1.25, 2.8, 4), teakMat);
    stern.rotation.x = Math.PI / 2 + 0.14;
    stern.position.set(0, 0.62, 5.6);
    b.add(hull, trim, prow, stern);
    if (i % 2 === 0) {
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 4.2, 8, 1, true, 0, Math.PI), canopyMat);
      roof.rotation.z = Math.PI / 2;
      roof.rotation.y = Math.PI / 2;
      roof.position.set(0, 1.25, 0.4);
      b.add(roof);
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.8, 5), teakMat);
    pole.position.set(0, 1.4, -3.5);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 5), lanternMat);
    lamp.position.set(0, 2.35, -3.5);
    b.add(pole, lamp);

    b.position.set(bx, WATER_LEVEL, bz);
    b.rotation.y = yaw;
    lifeGroup.add(b);
    boats.push({ group: b, baseY: WATER_LEVEL, baseYaw: yaw, phase: i * 1.17 });
  }

  // -------------------------------------------------------------------------
  // 4. Pulsing Red & Green Harbour Channel Buoys
  // -------------------------------------------------------------------------
  const buoys = [];
  const buoySpecs = [
    [-380, -495, 0x22c55e],
    [-40, -495, 0x22c55e],
    [320, -495, 0x22c55e],
    [680, -495, 0x22c55e],
    [-380, -630, 0xef4444],
    [-40, -630, 0xef4444],
    [320, -630, 0xef4444],
    [680, -630, 0xef4444],
  ];
  const buoyBaseGeo = new THREE.CylinderGeometry(1.2, 1.5, 1.6, 8);
  const buoyTowerGeo = new THREE.ConeGeometry(0.85, 3.2, 4);
  for (let i = 0; i < buoySpecs.length; i++) {
    const [x, z, col] = buoySpecs[i];
    if (!inWaterLocal(x, z)) continue;
    const g = new THREE.Group();
    const bMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.45 });
    const base = new THREE.Mesh(buoyBaseGeo, bMat);
    base.position.y = 0.5;
    const tower = new THREE.Mesh(buoyTowerGeo, bMat);
    tower.position.y = 2.6;
    const lightMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9 });
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 5), lightMat);
    light.position.y = 4.35;
    g.add(base, tower, light);
    g.position.set(x, WATER_LEVEL, z);
    lifeGroup.add(g);
    buoys.push({ group: g, lightMat, phase: i * 0.72 });
  }

  // -------------------------------------------------------------------------
  // 5. Flocking Flapping Seagulls circling nets & beach
  // -------------------------------------------------------------------------
  const gulls = [];
  const gullBodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
  const gullTipMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 });
  const wingGeo = new THREE.BoxGeometry(0.95, 0.05, 0.34);
  wingGeo.translate(0.48, 0, 0);
  const wingGeoL = new THREE.BoxGeometry(0.95, 0.05, 0.34);
  wingGeoL.translate(-0.48, 0, 0);
  for (let i = 0; i < 22; i++) {
    const flockA = i < 13;
    const cx = flockA ? -55 : -365;
    const cz = flockA ? -320 : -95;
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.9, 5), gullBodyMat);
    body.rotation.x = Math.PI / 2;
    const wR = new THREE.Mesh(wingGeo, gullTipMat);
    const wL = new THREE.Mesh(wingGeoL, gullTipMat);
    g.add(body, wR, wL);
    lifeGroup.add(g);
    gulls.push({
      group: g,
      wR,
      wL,
      cx,
      cz,
      radius: 28 + rand() * 58,
      height: 15 + rand() * 19,
      speed: (0.28 + rand() * 0.24) * (i % 3 === 0 ? -1 : 1),
      phase: rand() * Math.PI * 2,
      flapFreq: 4.5 + rand() * 3.0,
    });
  }

  // -------------------------------------------------------------------------
  // 6. Colorful Flying Beach Kites over Fort Kochi golden sands
  // -------------------------------------------------------------------------
  const kites = [];
  const kiteSpecs = [
    [-390, -110, 0xef4444, 0xfacc15, 19],
    [-425, 15, 0x06b6d4, 0xfef08a, 24],
    [-345, -175, 0xf97316, 0xffffff, 16],
  ];
  for (let i = 0; i < kiteSpecs.length; i++) {
    const [kx, kz, c1, c2, h] = kiteSpecs[i];
    const kg = new THREE.Group();
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.3, 0),
      new THREE.MeshStandardMaterial({ color: c1, roughness: 0.5, side: THREE.DoubleSide }),
    );
    diamond.scale.set(1.0, 1.35, 0.08);
    const tail = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 3.8),
      new THREE.MeshBasicMaterial({ color: c2, side: THREE.DoubleSide }),
    );
    tail.position.set(0, -3.1, 0);
    kg.add(diamond, tail);
    lifeGroup.add(kg);

    const linePts = [new THREE.Vector3(kx, 0.5, kz), new THREE.Vector3(kx, h, kz)];
    const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
    const line = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.55 }),
    );
    lifeGroup.add(line);
    kites.push({ group: kg, linePos: lineGeo.attributes.position, baseX: kx, baseZ: kz, height: h, phase: i * 2.1 });
  }

  // -------------------------------------------------------------------------
  // 7. Instanced Strolling Walkers on Promenade, Vasco Sq & Princess St curbs
  // -------------------------------------------------------------------------
  const walkers = [];
  const SHIRTS = [0xf5c400, 0x0284c7, 0xdc2626, 0x16a34a, 0xea580c, 0xf8fafc, 0x7c3aed, 0x0d9488];
  const SKINS = [0x8d5524, 0xa86c3e, 0xc68642, 0x734222, 0xb87a4b];

  // Beach walkway segments
  const ww = LANDMARKS.beachWalkway;
  for (let s = 0; s < ww.length - 1; s++) {
    const [x0, z0] = ww[s];
    const [x1, z1] = ww[s + 1];
    for (let k = 0; k < 5; k++) {
      walkers.push({
        x0, z0, x1, z1,
        t: rand(),
        speed: (0.04 + rand() * 0.03) * (k % 2 === 0 ? 1 : -1),
        phase: rand() * 6.28,
        shirt: SHIRTS[Math.floor(rand() * SHIRTS.length)],
        skin: SKINS[Math.floor(rand() * SKINS.length)],
      });
    }
  }
  // Princess Street sidewalks (offset ±5.2 m outside the 8 m drivable street center!)
  const ps = LANDMARKS.princessStreet.points;
  for (let s = 0; s < ps.length - 1; s++) {
    const [x0, z0] = ps[s];
    const [x1, z1] = ps[s + 1];
    for (const side of [-5.2, 5.2]) {
      for (let k = 0; k < 3; k++) {
        walkers.push({
          x0, z0: z0 + side, x1, z1: z1 + side,
          t: rand(),
          speed: (0.045 + rand() * 0.03) * (k % 2 === 0 ? 1 : -1),
          phase: rand() * 6.28,
          shirt: SHIRTS[Math.floor(rand() * SHIRTS.length)],
          skin: SKINS[Math.floor(rand() * SKINS.length)],
        });
      }
    }
  }
  // Vasco Square promenade loops
  const vs = LANDMARKS.vascoSquare;
  for (let k = 0; k < 8; k++) {
    walkers.push({
      x0: vs.x - 36, z0: vs.z + (k % 2 === 0 ? -12 : 12),
      x1: vs.x + 36, z1: vs.z + (k % 2 === 0 ? -12 : 12),
      t: rand(),
      speed: (0.035 + rand() * 0.025) * (k % 2 === 0 ? 1 : -1),
      phase: rand() * 6.28,
      shirt: SHIRTS[Math.floor(rand() * SHIRTS.length)],
      skin: SKINS[Math.floor(rand() * SKINS.length)],
    });
  }

  const wBodyGeo = new THREE.CylinderGeometry(0.22, 0.25, 1.32, 6);
  wBodyGeo.translate(0, 0.66, 0);
  const wHeadGeo = new THREE.SphereGeometry(0.16, 6, 5);
  wHeadGeo.translate(0, 1.48, 0);
  const wBodies = new THREE.InstancedMesh(wBodyGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 }), walkers.length);
  const wHeads = new THREE.InstancedMesh(wHeadGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), walkers.length);
  for (let i = 0; i < walkers.length; i++) {
    cTmp.setHex(walkers[i].shirt);
    wBodies.setColorAt(i, cTmp);
    cTmp.setHex(walkers[i].skin);
    wHeads.setColorAt(i, cTmp);
  }
  if (wBodies.instanceColor) wBodies.instanceColor.needsUpdate = true;
  if (wHeads.instanceColor) wHeads.instanceColor.needsUpdate = true;
  lifeGroup.add(wBodies, wHeads);

  const wDummy = new THREE.Object3D();

  // -------------------------------------------------------------------------
  // Per-frame update (zero allocations)
  // -------------------------------------------------------------------------
  const update = (t = 0, _dt = 0.016, lightState = null) => {
    const time = Number.isFinite(t) ? t : 0;
    const night = lightState && typeof lightState === 'object'
      ? Math.max(lightState.night ?? 0, lightState.monsoon ?? 0, nightLevel)
      : nightLevel;

    // Glow boosts at dusk/night
    ferryGlassMat.emissiveIntensity = 0.25 + night * 1.15;
    shipWinMat.emissiveIntensity = 0.25 + night * 1.1;
    ferryBeaconMat.color.setHex((time % 1.1) < 0.25 ? 0xf59e0b : 0x78350f);

    // 1. Ferry shuttle: 60 s cycle (dock south 0..8, sail north 8..22, hold Vypeen 22..46, sail south 46..60)
    // Holding at Vypeen during 22..46 lets the container ship glide cleanly past the ferry lane!
    const fu = time % 60.0;
    let fz = fz0;
    let dirZ = -1;
    let speedNorm = 0;
    if (fu < 8.0) {
      fz = fz0;
      dirZ = -1;
    } else if (fu < 22.0) {
      const k = (fu - 8.0) / 14.0;
      const s = k * k * (3 - 2 * k);
      fz = fz0 + (fz1 - fz0) * s;
      dirZ = -1;
      speedNorm = Math.sin(k * Math.PI);
    } else if (fu < 46.0) {
      fz = fz1;
      dirZ = 1;
    } else {
      const k = (fu - 46.0) / 14.0;
      const s = k * k * (3 - 2 * k);
      fz = fz1 + (fz0 - fz1) * s;
      dirZ = 1;
      speedNorm = Math.sin(k * Math.PI);
    }
    ferryGroup.position.set(fx0, WATER_LEVEL + Math.sin(time * 1.2) * 0.08, fz);
    ferryGroup.rotation.set(
      Math.sin(time * 1.1) * 0.014,
      dirZ < 0 ? 0 : Math.PI,
      Math.cos(time * 0.85) * 0.018,
    );
    wakeMat.opacity = speedNorm * 0.48;
    wake.visible = speedNorm > 0.04;

    // 2. Container ship cruising east along North Shipping Channel (z=-568)
    // Crosses x=145 around t=32 s when ferry holds safely at Vypeen (z=-675, 107 m clear!)
    const su = (time + 100.0) % 240.0;
    const shipX = -1050 + (su / 240.0) * 2200;
    shipGroup.position.set(shipX, WATER_LEVEL + Math.sin(time * 0.55) * 0.09, -568);
    shipGroup.rotation.set(0, 0, Math.sin(time * 0.4) * 0.008);

    // 3. Bobbing Kerala fishing boats / vallams
    for (let i = 0; i < boats.length; i++) {
      const b = boats[i];
      b.group.position.y = b.baseY + Math.sin(time * 1.45 + b.phase) * 0.14;
      b.group.rotation.set(
        Math.sin(time * 1.2 + b.phase) * 0.045,
        b.baseYaw + Math.sin(time * 0.4 + b.phase) * 0.05,
        Math.cos(time * 1.05 + b.phase) * 0.06,
      );
    }

    // 4. Pulsing harbour channel buoys
    for (let i = 0; i < buoys.length; i++) {
      const bu = buoys[i];
      bu.group.position.y = WATER_LEVEL + Math.sin(time * 1.6 + bu.phase) * 0.12;
      bu.group.rotation.z = Math.sin(time * 1.3 + bu.phase) * 0.09;
      bu.lightMat.opacity = ((time + bu.phase) % 1.6) < 0.35 ? 1.0 : 0.2;
    }

    // 5. Flocking flapping seagulls
    for (let i = 0; i < gulls.length; i++) {
      const gl = gulls[i];
      const ang = time * gl.speed + gl.phase;
      const gx = gl.cx + Math.cos(ang) * gl.radius;
      const gz = gl.cz + Math.sin(ang) * gl.radius;
      const gy = gl.height + Math.sin(time * 0.9 + gl.phase) * 1.8;
      gl.group.position.set(gx, gy, gz);
      gl.group.rotation.y = -ang + (gl.speed > 0 ? Math.PI : 0);
      const flap = Math.sin(time * gl.flapFreq + gl.phase) * 0.52;
      gl.wR.rotation.z = flap;
      gl.wL.rotation.z = -flap;
    }

    // 6. Flying beach kites
    for (let i = 0; i < kites.length; i++) {
      const kt = kites[i];
      const kx = kt.baseX + Math.sin(time * 0.75 + kt.phase) * 5.2;
      const kz = kt.baseZ + Math.cos(time * 0.55 + kt.phase) * 2.4;
      const ky = kt.height + Math.sin(time * 1.3 + kt.phase) * 1.6;
      kt.group.position.set(kx, ky, kz);
      kt.group.rotation.set(0.28, 0.4 + Math.sin(time * 0.9 + kt.phase) * 0.22, Math.sin(time * 1.5 + kt.phase) * 0.2);
      kt.linePos.setXYZ(1, kx, ky, kz);
      kt.linePos.needsUpdate = true;
    }

    // 7. Strolling walkers
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      const uRaw = (w.t + time * w.speed) % 2;
      const uNorm = uRaw < 0 ? uRaw + 2 : uRaw;
      const p = uNorm <= 1 ? uNorm : 2 - uNorm;
      const x = w.x0 + (w.x1 - w.x0) * p;
      const z = w.z0 + (w.z1 - w.z0) * p;
      const bob = Math.abs(Math.sin(time * 5.5 + w.phase)) * 0.06;
      const dir = (uNorm <= 1 ? 1 : -1) * Math.sign(w.speed);
      wDummy.position.set(x, 0.08 + bob, z);
      wDummy.rotation.set(0, Math.atan2((w.x1 - w.x0) * dir, (w.z1 - w.z0) * dir), 0);
      wDummy.scale.set(1, 1, 1);
      wDummy.updateMatrix();
      wBodies.setMatrixAt(i, wDummy.matrix);
      wHeads.setMatrixAt(i, wDummy.matrix);
    }
    wBodies.instanceMatrix.needsUpdate = true;
    wHeads.instanceMatrix.needsUpdate = true;
  };

  // Seed initial pose
  update(0, 0.016, null);

  return { update };
}

import * as THREE from 'three';
import { localFrame } from '../render/batch.js';
import { createBatch } from '../world/onGround.js';
import { geo, heightAt } from '../world/mapData.js';
import { createSignTexture } from '../render/textures.js';
import { clearsRoads, roadClearance } from './roads.js';

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
const unitWheel = new THREE.CylinderGeometry(0.5, 0.5, 1, 12).rotateZ(Math.PI / 2);
const unitSphere = new THREE.SphereGeometry(0.5, 10, 8);

const PUMP_SIGNALS = [
  { x: 2100.5, z: -3179.0, yaw: 0.25, phase: 0, overlayOnly: true },
  { x: 2117.5, z: -3160.2, yaw: -2.4, phase: 0, overlayOnly: true },
  { x: 2098.0, z: -3166.0, yaw: 1.57, phase: 1, overlayOnly: false },
];

const PERIYAR_WAYPOINTS = [
  [1510, -4055],
  [1400, -3995],
  [1290, -3930],
  [1160, -3860],
  [1040, -3800],
  [930, -3745],
  [850, -3710],
];

const SIGNAL_COLORS = {
  red: { on: 0xff3b30, off: 0x3b1110 },
  amber: { on: 0xffc400, off: 0x3d2e08 },
  green: { on: 0x34c759, off: 0x0d3318 },
};

function addSignBoard(scene, animatables, culler, {
  title, sub, bg, fg, accent, x, y, z, yaw, width, height, twoSided = false,
}) {
  const map = createSignTexture({
    bg,
    fg,
    accent,
    title,
    sub,
    w: Math.max(512, title.length * 42),
    h: 192,
  });
  const mat = new THREE.MeshStandardMaterial({
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: animatables.signGlow ?? 0.25,
    roughness: 0.45,
  });
  animatables.signMats.add(mat);
  (twoSided ? [0, Math.PI] : [0]).forEach((turn) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw + turn;
    scene.add(mesh);
    culler.add(mesh, x, z, 0, 520);
  });
}

function buildPumpSignals(scene, { culler, materials }) {
  const poleBatch = createBatch(unitCyl, materials.metal, { castShadow: true, far: 520 });
  const housingBatch = createBatch(unitBox, materials.metal, { far: 520 });
  const signalGroups = [];

  PUMP_SIGNALS.forEach(({ x, z, yaw, phase, overlayOnly }) => {
    if (roadClearance(x, z) <= 0.7) return;
    const py = heightAt(x, z);
    const at = localFrame(x, z, yaw);

    if (!overlayOnly) {
      poleBatch.place(x, py + 2.9, z, 0.16, 5.8, 0.16, yaw, 0x3b4248);
      const [hx, hz] = at(0, 0.18);
      housingBatch.place(hx, py + 5.2, hz, 0.36, 1.08, 0.26, yaw, 0x1e2226);
    }

    const [lx, lz] = at(0, overlayOnly ? 0.37 : 0.34);
    const makeLens = (offsetY, hexOff) => {
      const mat = new THREE.MeshStandardMaterial({
        color: hexOff,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.25,
      });
      const mesh = new THREE.Mesh(unitSphere, mat);
      mesh.scale.set(0.21, 0.21, 0.08);
      mesh.position.set(lx, py + offsetY, lz);
      mesh.rotation.y = yaw;
      scene.add(mesh);
      culler.add(mesh, lx, lz, 0, 420);
      return mat;
    };

    signalGroups.push({
      phase,
      red: makeLens(5.52, SIGNAL_COLORS.red.off),
      amber: makeLens(5.2, SIGNAL_COLORS.amber.off),
      green: makeLens(4.88, SIGNAL_COLORS.green.off),
    });
  });

  poleBatch.build(scene, culler);
  housingBatch.build(scene, culler);

  const applyLens = (mat, key, active) => {
    const { on, off } = SIGNAL_COLORS[key];
    mat.color.setHex(active ? on : off);
    mat.emissive.setHex(active ? on : 0x000000);
    mat.emissiveIntensity = active ? 2.4 : 0;
  };

  return (t) => {
    const cycle = ((t % 12) + 12) % 12;
    signalGroups.forEach(({ phase, red, amber, green }) => {
      const local = phase === 0 ? cycle : (cycle + 6) % 12;
      const isGreen = local < 4.5;
      const isAmber = local >= 4.5 && local < 6.0;
      const isRed = local >= 6.0;
      applyLens(red, 'red', isRed);
      applyLens(amber, 'amber', isAmber);
      applyLens(green, 'green', isGreen);
    });
  };
}

function createVallamBoat(woodMat, darkWoodMat, clothMat, oarMat, lanternMat) {
  const boat = new THREE.Group();

  // Main wooden hull body + tapered curved ends
  const hullMid = new THREE.Mesh(unitBox, woodMat);
  hullMid.scale.set(1.55, 0.52, 4.6);
  hullMid.position.set(0, 0.22, 0);
  hullMid.castShadow = true;
  boat.add(hullMid);

  const keel = new THREE.Mesh(unitBox, darkWoodMat);
  keel.scale.set(0.9, 0.18, 5.2);
  keel.position.set(0, 0.0, 0);
  boat.add(keel);

  // Side gunwales
  [-0.72, 0.72].forEach((sx) => {
    const rail = new THREE.Mesh(unitBox, darkWoodMat);
    rail.scale.set(0.14, 0.22, 4.8);
    rail.position.set(sx, 0.48, 0);
    boat.add(rail);
  });

  // Curved upturned bow & stern prows (traditional Kerala vallam profile)
  [-1, 1].forEach((end) => {
    const prowBase = new THREE.Mesh(unitBox, woodMat);
    prowBase.scale.set(1.05, 0.42, 1.45);
    prowBase.position.set(0, 0.44, end * 2.7);
    prowBase.rotation.x = -end * 0.34;
    prowBase.castShadow = true;
    boat.add(prowBase);

    const prowTip = new THREE.Mesh(unitBox, darkWoodMat);
    prowTip.scale.set(0.46, 0.26, 1.25);
    prowTip.position.set(0, 0.92, end * 3.55);
    prowTip.rotation.x = -end * 0.62;
    boat.add(prowTip);

    const finial = new THREE.Mesh(unitSphere, darkWoodMat);
    finial.scale.set(0.24, 0.24, 0.24);
    finial.position.set(0, 1.28, end * 4.02);
    boat.add(finial);
  });

  // Interior bench ribs / thwarts
  [-1.3, 0, 1.3].forEach((bz) => {
    const bench = new THREE.Mesh(unitBox, darkWoodMat);
    bench.scale.set(1.38, 0.08, 0.34);
    bench.position.set(0, 0.42, bz);
    boat.add(bench);
  });

  // Oarsman silhouette seated near stern
  const body = new THREE.Mesh(unitBox, clothMat);
  body.scale.set(0.42, 0.62, 0.3);
  body.position.set(0, 0.78, -1.3);
  boat.add(body);

  const head = new THREE.Mesh(unitSphere, darkWoodMat);
  head.scale.set(0.28, 0.3, 0.28);
  head.position.set(0, 1.24, -1.3);
  boat.add(head);

  // Pivoting wooden oar
  const oarPivot = new THREE.Group();
  oarPivot.position.set(0.75, 0.62, -1.1);
  const shaft = new THREE.Mesh(unitCyl, oarMat);
  shaft.scale.set(0.06, 2.35, 0.06);
  shaft.rotation.z = Math.PI / 2 - 0.35;
  shaft.position.set(0.72, -0.32, 0);
  oarPivot.add(shaft);
  const blade = new THREE.Mesh(unitBox, oarMat);
  blade.scale.set(0.42, 0.05, 0.22);
  blade.position.set(1.72, -0.78, 0);
  blade.rotation.z = -0.35;
  oarPivot.add(blade);
  boat.add(oarPivot);

  // Small warm stern lantern
  const lantern = new THREE.Mesh(unitSphere, lanternMat);
  lantern.scale.set(0.18, 0.22, 0.18);
  lantern.position.set(0, 1.48, -4.02);
  boat.add(lantern);

  return { group: boat, oarPivot };
}

function buildPeriyarBoats(scene, { culler }) {
  const curvePts = PERIYAR_WAYPOINTS.map(([x, z]) => new THREE.Vector3(x, heightAt(x, z) + 0.08, z));
  const curve = new THREE.CatmullRomCurve3(curvePts);

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.78 });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x3f2612, roughness: 0.85 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0xeae2cf, roughness: 0.9 });
  const oarMat = new THREE.MeshStandardMaterial({ color: 0x8b5e34, roughness: 0.7 });
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });

  const configs = [
    { offsetU: 0.08, speed: 0.011, dir: 1, lane: -6, scale: 1.05, phase: 0.0 },
    { offsetU: 0.48, speed: 0.009, dir: -1, lane: 8, scale: 1.15, phase: 2.1 },
    { offsetU: 0.82, speed: 0.012, dir: 1, lane: -2, scale: 0.95, phase: 4.3 },
  ];

  const boats = configs.map((cfg) => {
    const { group, oarPivot } = createVallamBoat(woodMat, darkWoodMat, clothMat, oarMat, lanternMat);
    group.scale.setScalar(cfg.scale);
    group.userData.moves = true;
    scene.add(group);
    culler.add(group, 1180, -3880, 0, 1800);
    return { ...cfg, group, oarPivot };
  });

  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();

  const update = (t) => {
    for (let i = 0; i < boats.length; i++) {
      const b = boats[i];
      if (!b.group.visible) continue;
      const travel = ((b.offsetU + t * b.speed * b.dir) % 1 + 1) % 1;
      curve.getPointAt(travel, pos);
      curve.getTangentAt(travel, tan);
      const perpX = -tan.z;
      const perpZ = tan.x;
      const px = pos.x + perpX * b.lane;
      const pz = pos.z + perpZ * b.lane;
      const py = pos.y + Math.sin(t * 1.6 + b.phase) * 0.06;

      b.group.position.set(px, py, pz);
      const heading = Math.atan2(tan.x * b.dir, tan.z * b.dir);
      b.group.rotation.set(
        Math.sin(t * 1.1 + b.phase) * 0.025,
        heading,
        Math.sin(t * 1.4 + b.phase + 0.7) * 0.04,
      );
      b.oarPivot.rotation.y = Math.sin(t * 2.2 + b.phase) * 0.45;
      b.oarPivot.rotation.z = Math.cos(t * 2.2 + b.phase) * 0.16;
    }
  };
  update(0);
  return update;
}

function addKsrtcBus(scene, animatables, culler, colliders, batches, x, z, yaw, routeSub) {
  if (!clearsRoads({ x, z, yaw, width: 2.6, depth: 10 }, 0.2)) return;
  const base = heightAt(x, z);
  const at = localFrame(x, z, yaw);
  const put = (key, ax, ay, az, w, h, d, color) => {
    const [px, pz] = at(ax, az);
    batches[key].place(px, base + ay, pz, w, h, d, yaw, color);
  };

  // Chassis + KSRTC signature red lower & cream/yellow upper body
  put('metal', 0, 0.55, 0, 2.45, 0.45, 9.6, 0x262a2e);
  put('paint', 0, 1.35, 0, 2.52, 1.18, 9.8, 0xb91c1c);
  put('paint', 0, 2.38, 0, 2.5, 0.96, 9.75, 0xfef3c7);
  put('paint', 0, 2.98, 0, 2.54, 0.28, 9.85, 0xfacc15);
  put('paint', 0, 3.22, 0, 2.46, 0.24, 9.6, 0xb91c1c);

  // Dark tinted passenger windows + front windshield
  put('glass', 0, 2.34, 4.88, 2.22, 0.88, 0.08, 0x1a2e38);
  put('glass', 0, 2.34, -4.88, 2.08, 0.72, 0.08, 0x1a2e38);
  [-1.27, 1.27].forEach((sx) => {
    [-3.1, -1.5, 0.1, 1.7, 3.3].forEach((sz) => {
      put('glass', sx, 2.32, sz, 0.06, 0.78, 1.32, 0x1a2e38);
    });
  });

  // 4 wheels
  [-1.12, 1.12].forEach((wx) => [-2.85, 2.75].forEach((wz) => {
    const [px, pz] = at(wx, wz);
    batches.wheel.place(px, base + 0.5, pz, 0.34, 0.92, 0.92, yaw, 0x1c1e20);
  }));

  // Headlights
  [-0.86, 0.86].forEach((hx) => put('lamp', hx, 1.02, 4.92, 0.34, 0.2, 0.06, 0xfff3b0));

  // Front destination board
  const [sx, sz] = at(0, 4.93);
  addSignBoard(scene, animatables, culler, {
    title: 'KSRTC · ALUVA - ERNAKULAM',
    sub: routeSub,
    bg: '#b91c1c',
    fg: '#ffffff',
    accent: '#fde047',
    x: sx,
    y: base + 2.94,
    z: sz,
    yaw,
    width: 2.05,
    height: 0.44,
  });

  colliders.add({ x, z, hw: 1.3, hd: 5.0, r: yaw });
}

function addParkedAuto(batches, x, z, yaw) {
  const base = heightAt(x, z);
  const at = localFrame(x, z, yaw);
  const put = (key, ax, ay, az, w, h, d, color) => {
    const [px, pz] = at(ax, az);
    batches[key].place(px, base + ay, pz, w, h, d, yaw, color);
  };
  put('paint', 0, 0.58, 0, 1.28, 0.56, 2.38, 0x1f2933);
  put('paint', 0, 1.08, -0.1, 1.24, 0.58, 1.98, 0xfacc15);
  put('paint', 0, 1.56, -0.12, 1.26, 0.42, 1.95, 0x166534);
  put('glass', 0, 1.18, 0.92, 0.96, 0.48, 0.06, 0x264152);
  put('lamp', 0, 0.72, 1.22, 0.22, 0.22, 0.08, 0xfff3b0);
}

function addTeaStall(scene, animatables, culler, colliders, batches, x, z, yaw) {
  const base = heightAt(x, z);
  const at = localFrame(x, z, yaw);
  const put = (key, ax, ay, az, w, h, d, color) => {
    const [px, pz] = at(ax, az);
    batches[key].place(px, base + ay, pz, w, h, d, yaw, color);
  };

  put('concrete', 0, 0.08, 0, 5.2, 0.16, 3.4, 0xc7c2b6);
  put('plaster', 0, 1.35, -0.9, 4.4, 2.5, 1.3, 0xf3e8d2);
  put('paint', 0, 0.62, 0.2, 4.2, 1.05, 0.65, 0x78350f);
  // Sloped corrugated canopy sheet
  [-1.95, 1.95].forEach((px) => put('metal', px, 1.35, 1.05, 0.1, 2.7, 0.1, 0x4b5563));
  const [rx, rz] = at(0, 0.25);
  batches.sheet.place(rx, base + 2.78, rz, 5.4, 0.12, 3.9, yaw, 0x2563eb, 0.14);
  // Wooden bench + warm bulb
  put('paint', 0, 0.44, 1.15, 3.4, 0.12, 0.45, 0x92400e);
  put('lamp', 0, 2.46, 0.72, 0.24, 0.24, 0.24, 0xffe092);

  const [sx, sz] = at(0, 1.98);
  addSignBoard(scene, animatables, culler, {
    title: 'ചായക്കട · TEA STALL',
    sub: 'CHAI · SNACKS · SARBATH',
    bg: '#14532d',
    fg: '#fef9c3',
    accent: '#fde047',
    x: sx,
    y: base + 2.66,
    z: sz,
    yaw,
    width: 3.8,
    height: 0.72,
    twoSided: true,
  });

  if (roadClearance(x, z) > 1.2) {
    colliders.add({ x, z, hw: 2.3, hd: 1.5, r: yaw });
  }
}

function buildTransitForecourts(scene, { animatables, colliders, culler, materials }) {
  const batches = {
    plaster: createBatch(unitBox, materials.plaster, { castShadow: true, far: 900 }),
    concrete: createBatch(unitBox, materials.concrete, { castShadow: true, far: 900 }),
    paint: createBatch(unitBox, materials.paint, { castShadow: true, far: 900 }),
    metal: createBatch(unitBox, materials.metal, { far: 800 }),
    glass: createBatch(unitBox, materials.glass, { far: 700 }),
    sheet: createBatch(unitBox, materials.sheet, { castShadow: true, far: 850 }),
    wheel: createBatch(unitWheel, materials.metal, { far: 650 }),
    lamp: createBatch(unitSphere, materials.lampGlow, { far: 700 }),
  };

  // KSRTC Bus Stand forecourt: 3 parked KSRTC buses + tea stall
  const ksrtc = geo.aluvaLandmarks?.['aluva-ksrtc'] ?? { x: 1733.1, z: -3008.3, yaw: 0 };
  const kAt = localFrame(ksrtc.x, ksrtc.z, ksrtc.yaw ?? 0);
  const routes = [
    'FAST PASSENGER · ERNAKULAM',
    'SUPER FAST · THRISSUR',
    'ORDINARY · MUNNAR',
  ];
  [-11.5, -2.5, 6.5].forEach((across, idx) => {
    const [bx, bz] = kAt(across, 15.5);
    addKsrtcBus(scene, animatables, culler, colliders, batches, bx, bz, (ksrtc.yaw ?? 0) + Math.PI / 2, routes[idx]);
  });

  const [tx, tz] = kAt(17.5, 11.2);
  addTeaStall(scene, animatables, culler, colliders, batches, tx, tz, (ksrtc.yaw ?? 0) - 0.15);

  // Aluva Railway Station (AWY) forecourt: auto-rickshaw waiting stand bay
  const railway = geo.aluvaLandmarks?.['aluva-railway'] ?? { x: 1787.8, z: -3229.6, yaw: 0 };
  const rAt = localFrame(railway.x, railway.z, railway.yaw ?? 0);
  const [bayX, bayZ] = rAt(23.5, 0);
  const bayBase = heightAt(bayX, bayZ);
  batches.concrete.place(bayX, bayBase + 0.06, bayZ, 12.5, 0.12, 4.4, railway.yaw ?? 0, 0xcac6bc);
  [-3.8, -1.3, 1.2, 3.7].forEach((off) => {
    const [ax, az] = rAt(23.5 + off, 0.2);
    addParkedAuto(batches, ax, az, (railway.yaw ?? 0) + Math.PI / 2);
  });
  const [asx, asz] = rAt(23.5, 2.4);
  addSignBoard(scene, animatables, culler, {
    title: 'PREPAID AUTO · ഓട്ടോ സ്റ്റാൻഡ്',
    sub: 'ALUVA RAILWAY STATION (AWY)',
    bg: '#14532d',
    fg: '#ffffff',
    accent: '#fde047',
    x: asx,
    y: bayBase + 2.5,
    z: asz,
    yaw: railway.yaw ?? 0,
    width: 4.8,
    height: 0.78,
    twoSided: true,
  });

  Object.values(batches).forEach((b) => b.build(scene, culler));
}

function buildBankJunctionPlaza(scene, { animatables, colliders, culler, materials }) {
  const bj = geo.aluvaLandmarks?.['bank-junction'] ?? { x: 1414.8, z: -3735.9 };
  const cx = bj.x;
  const cz = bj.z;
  const base = heightAt(cx, cz);

  const concrete = createBatch(unitBox, materials.concrete, { castShadow: true, far: 900 });
  const greenery = createBatch(unitSphere, new THREE.MeshStandardMaterial({ color: 0x2d6a3e, roughness: 0.88 }), { castShadow: true, far: 800 });
  const poles = createBatch(unitCyl, materials.metal, { castShadow: true, far: 850 });
  const lamps = createBatch(unitSphere, materials.lampGlow, { far: 800 });

  // Central octagonal-style landscaped concrete planters
  const offsets = [
    [-4.8, -3.5], [4.8, -3.5], [-4.8, 3.5], [4.8, 3.5],
  ];
  offsets.forEach(([ox, oz]) => {
    const px = cx + ox;
    const pz = cz + oz;
    if (roadClearance(px, pz) <= 1.2) return;
    const py = heightAt(px, pz);
    concrete.place(px, py + 0.38, pz, 2.8, 0.76, 1.8, 0, 0xd4d0c7);
    greenery.place(px - 0.55, py + 1.15, pz, 1.25, 1.05, 1.2, 0, 0x2d6a3e);
    greenery.place(px + 0.55, py + 1.28, pz, 1.35, 1.25, 1.25, 0, 0x3a7d44);
    colliders.add({ x: px, z: pz, hw: 1.45, hd: 0.95 });
  });

  // Warm decorative lamp posts
  [[-6.2, 0], [6.2, 0], [0, -5.2], [0, 5.2]].forEach(([ox, oz]) => {
    const lx = cx + ox;
    const lz = cz + oz;
    if (roadClearance(lx, lz) <= 0.8) return;
    const ly = heightAt(lx, lz);
    poles.place(lx, ly + 2.4, lz, 0.14, 4.8, 0.14, 0, 0x374151);
    lamps.place(lx, ly + 4.95, lz, 0.44, 0.44, 0.44, 0, 0xffe49e);
  });

  // Bilingual welcome sign
  const signX = cx;
  const signZ = cz - 0.2;
  poles.place(signX - 1.9, base + 1.75, signZ, 0.12, 3.5, 0.12, 0, 0x4b5563);
  poles.place(signX + 1.9, base + 1.75, signZ, 0.12, 3.5, 0.12, 0, 0x4b5563);
  addSignBoard(scene, animatables, culler, {
    title: 'BANK JUNCTION · ബാങ്ക് ജംഗ്ഷൻ',
    sub: 'ALUVA TOWN · ആലുവ പട്ടണം',
    bg: '#135e3b',
    fg: '#ffffff',
    accent: '#fde047',
    x: signX,
    y: base + 3.05,
    z: signZ,
    yaw: 0,
    width: 4.8,
    height: 1.05,
    twoSided: true,
  });

  [concrete, greenery, poles, lamps].forEach((b) => b.build(scene, culler));
}

function buildFestivalLights(scene) {
  const group = new THREE.Group();
  group.visible = true;

  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd166 });
  const wireMat = new THREE.LineBasicMaterial({ color: 0x3a2d1a, transparent: true, opacity: 0.7 });
  const bulbMatrices = [];
  const dummy = new THREE.Object3D();

  const addCatenary = (a, b, sag = 1.6, bulbs = 11) => {
    const linePts = [];
    for (let i = 0; i <= bulbs; i++) {
      const f = i / bulbs;
      const x = a.x + (b.x - a.x) * f;
      const z = a.z + (b.z - a.z) * f;
      const y = a.y + (b.y - a.y) * f - Math.sin(f * Math.PI) * sag;
      linePts.push(new THREE.Vector3(x, y, z));
      if (i > 0 && i < bulbs) {
        dummy.position.set(x, y - 0.12, z);
        dummy.scale.set(0.32, 0.36, 0.32);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        bulbMatrices.push(dummy.matrix.clone());
      }
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(linePts), wireMat));
  };

  // String arcs along Aluva Manappuram sandbank perimeter
  const sandbank = geo.sandbanks?.[0];
  if (Array.isArray(sandbank) && sandbank.length >= 3) {
    const poles = sandbank.map(([x, z]) => new THREE.Vector3(x, heightAt(x, z) + 5.6, z));
    for (let i = 0; i < poles.length; i++) {
      addCatenary(poles[i], poles[(i + 1) % poles.length], 1.8, 12);
    }
  }

  // String arcs radiating across Mahadeva Temple ghats promenade
  const temple = geo.aluvaLandmarks?.['aluva-mahadeva-temple'] ?? { x: 1555, z: -4161.6 };
  const tBase = heightAt(temple.x, temple.z);
  const ghatNodes = [
    new THREE.Vector3(temple.x - 24, tBase + 5.8, temple.z - 22),
    new THREE.Vector3(temple.x, tBase + 6.4, temple.z - 26),
    new THREE.Vector3(temple.x + 24, tBase + 5.8, temple.z - 22),
    new THREE.Vector3(temple.x + 24, tBase + 5.8, temple.z + 18),
    new THREE.Vector3(temple.x - 24, tBase + 5.8, temple.z + 18),
  ];
  for (let i = 0; i < ghatNodes.length; i++) {
    addCatenary(ghatNodes[i], ghatNodes[(i + 1) % ghatNodes.length], 1.5, 10);
  }
  addCatenary(ghatNodes[0], ghatNodes[3], 2.2, 14);
  addCatenary(ghatNodes[2], ghatNodes[4], 2.2, 14);

  const bulbsMesh = new THREE.InstancedMesh(unitSphere, bulbMat, bulbMatrices.length);
  bulbMatrices.forEach((m, i) => bulbsMesh.setMatrixAt(i, m));
  bulbsMesh.instanceMatrix.needsUpdate = true;
  group.add(bulbsMesh);

  scene.add(group);
  return (enabled) => {
    group.visible = Boolean(enabled);
  };
}

export function buildAluvaDetails(scene, context) {
  const updateSignals = buildPumpSignals(scene, context);
  const updateBoats = buildPeriyarBoats(scene, context);
  buildTransitForecourts(scene, context);
  buildBankJunctionPlaza(scene, context);
  const setFestival = buildFestivalLights(scene);

  return { updateSignals, updateBoats, setFestival };
}

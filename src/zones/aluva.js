import * as THREE from 'three';
import { geo, heightAt } from '../world/mapData.js';
import { localFrame } from '../render/batch.js';
import { createBatch } from '../world/onGround.js';
import { closestOnLine } from '../geometry/polyline.js';
import { addMerged } from '../geometry/shapes.js';
import { createSignTexture } from '../render/textures.js';
import { buildAdvaitaAshram, buildMahadevaTemple, buildManappuramFootbridge, buildManappuramProps } from './aluvaTemple.js';
import { buildAluvaRailwayBridge, buildMangalapuzhaBridge, buildMarthandaVarmaTwinBridges, buildRiverJetty } from './aluvaBridges.js';
import { buildPumpJunction } from './pumpJunction.js';
import { roadClearance } from './roads.js';

const FALLBACKS = {
  'aluva-mahadeva-temple': { x: 1555.0, z: -4161.6, yaw: 0 },
  'marthanda-varma-bridge-old': { pts: [[754, -3745], [863, -3616]], width: 6.2 },
  'marthanda-varma-bridge-new': { pts: [[849, -3601], [737, -3732]], width: 8.8 },
  'mangalapuzha-bridge-old': { pts: [[157, -5297], [10, -5137]], width: 7.8 },
  'mangalapuzha-bridge-new': { pts: [[2, -5144], [150, -5306]], width: 8.8 },
  'aluva-railway-bridge-south': { pts: [[2139, -3749], [2238, -3979]] },
  'aluva-railway-bridge-north': { pts: [[2379, -4288], [2413, -4363]] },
  'aluva-palace': { x: 1663.9, z: -3866.2, yaw: -0.05 },
  'advaita-ashram': { x: 1890.5, z: -3833.0, yaw: Math.PI - 0.1 },
  'st-joseph-seminary': { x: -167.8, z: -5175.6, yaw: 0.18 },
  'aluva-railway': { x: 1787.8, z: -3229.6, yaw: 0 },
  'aluva-ksrtc': { x: 1733.1, z: -3008.3, yaw: 0 },
  'federal-bank-hq': { x: 1340.9, z: -3623.3, yaw: 0.08 },
  'aluva-town-hall': { x: 2099.1, z: -3588.9, yaw: -0.1 },
  'thrikkunnathu-seminary': { x: 1902.8, z: -2658.1, yaw: 0.05 },
  'aluva-sreekrishna-temple': { x: 1333.8, z: -3868.0, yaw: 0 },
  'aluva-juma-masjid': { x: 1366.7, z: -2911.2, yaw: 0 },
  'subash-maidan': { x: 1406.3, z: -3831.8, yaw: 0 },
  'manappuram-footbridge-start': { x: 1599, z: -3900 },
  'manappuram-footbridge-end': { x: 1597, z: -4084 },
};

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
const unitSphere = new THREE.SphereGeometry(0.5, 14, 10);

function findLandmark(ids, fallbackKey) {
  const list = geo.aluvaLandmarks;
  const aliases = Array.isArray(ids) ? ids : [ids];
  if (Array.isArray(list)) {
    for (const id of aliases) {
      const hit = list.find((item) => item.id === id || (item.name && item.name.toLowerCase().includes(id.replace(/-/g, ' '))));
      if (hit && Number.isFinite(hit.x) && Number.isFinite(hit.z)) return hit;
    }
  } else if (list && typeof list === 'object') {
    for (const id of aliases) {
      const hit = list[id];
      if (hit && Number.isFinite(hit.x) && Number.isFinite(hit.z)) return hit;
    }
  }
  return FALLBACKS[fallbackKey] ?? null;
}

function findBridges(pattern) {
  if (!Array.isArray(geo.bridges)) return [];
  return geo.bridges.filter((b) => pattern.test(`${b.id ?? ''} ${b.name ?? ''} ${b.kind ?? ''}`));
}

function hipRoof(cx, baseY, cz, width, depth, rise, yaw, color) {
  const w = width / 2;
  const d = depth / 2;
  const alongWidth = width >= depth;
  const inset = Math.min(w, d) * 0.9;
  const ridge = alongWidth ? [[-w + inset, 0], [w - inset, 0]] : [[0, -d + inset], [0, d - inset]];
  const c = { a: [-w, 0, -d], b: [w, 0, -d], c: [w, 0, d], e: [-w, 0, d] };
  const [p, q] = ridge.map(([rx, rz]) => [rx, rise, rz]);
  const faces = alongWidth
    ? [[c.e, c.c, q, p], [c.b, c.a, p, q], [c.a, c.e, p], [c.c, c.b, q]]
    : [[c.a, c.e, q, p], [c.c, c.b, p, q], [c.b, c.a, p], [c.e, c.c, q]];
  const pos = [];
  const uvs = [];
  const scale = 2.8;
  faces.forEach((face) => {
    const [o, e] = face;
    const len = Math.hypot(e[0] - o[0], e[2] - o[2]) || 1;
    const ux = (e[0] - o[0]) / len;
    const uz = (e[2] - o[2]) / len;
    (face.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]).forEach((i) => {
      const [px, py, pz] = face[i];
      const run = (px - o[0]) * ux + (pz - o[2]) * uz;
      const out = Math.hypot(px - o[0] - ux * run, pz - o[2] - uz * run);
      pos.push(px, py, pz);
      uvs.push(run / scale, Math.hypot(out, py) / scale);
    });
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const tint = new THREE.Color(color).toArray();
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(pos.map((_, i) => tint[i % 3]), 3));
  geometry.rotateY(yaw).translate(cx, baseY, cz);
  geometry.computeVertexNormals();
  return geometry;
}

function addSign(scene, animatables, culler, { title, sub, bg, fg, accent, x, y, z, yaw, width, height, twoSided = false }) {
  const map = createSignTexture({ bg, fg, accent, title, sub, w: 1024, h: 256 });
  const mat = new THREE.MeshStandardMaterial({
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: animatables.signGlow ?? 0.25,
    roughness: 0.46,
  });
  animatables.signMats.add(mat);
  (twoSided ? [0, Math.PI] : [0]).forEach((turn) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw + turn;
    scene.add(mesh);
    culler.add(mesh, x, z, 0, 560);
  });
}

function makePlacer(batches, cx, base, cz, yaw) {
  const at = localFrame(cx, cz, yaw);
  return (key, across, y, along, w, h, d, color = 0xffffff, extraYaw = 0, tilt = 0) => {
    const [px, pz] = at(across, along);
    batches[key].place(px, base + y, pz, w, h, d, yaw + extraYaw, color, tilt);
    return [px, pz];
  };
}

function buildAluvaPalace(scene, context, spot, warmLamp) {
  const { animatables, colliders, culler, materials } = context;
  const { x: cx, z: cz, yaw = -0.25 } = spot;
  const base = heightAt(cx, cz);
  const at = localFrame(cx, cz, yaw);

  const batches = {
    plaster: createBatch(unitBox, materials.plaster, { castShadow: true, far: 1600 }),
    paint: createBatch(unitBox, materials.paint, { castShadow: true, far: 1400 }),
    teak: createBatch(unitBox, materials.oldWall, { castShadow: true, far: 1100 }),
    glass: createBatch(unitBox, materials.glass, { far: 1000 }),
    col: createBatch(unitCyl, materials.plaster, { castShadow: true, far: 1300 }),
    lamp: createBatch(unitSphere, warmLamp, { far: 950 }),
    lawn: createBatch(unitBox, materials.paint, { far: 1200 }),
  };
  const put = makePlacer(batches, cx, base, cz, yaw);
  const roofs = [];

  // Manicured riverfront garden lawn apron
  put('lawn', 0, 0.03, 2, 42, 0.06, 30, 0x4b7438);
  // Whitewashed moulded plinth
  put('paint', 0, 0.4, 0, 29, 0.8, 17, 0xd8d1c2);
  // 2-storey English-Travancore colonial main block
  put('plaster', 0, 4.4, 0, 26, 7.2, 13.4, 0xf9f6ef);
  // Stringcourse cornice between storeys & parapet moulding
  put('paint', 0, 4.35, 0, 27.6, 0.34, 15.6, 0xebe5d7);
  put('paint', 0, 8.05, 0, 28.0, 0.36, 16.0, 0xf2ece0);

  // Arched colonnade verandahs on both storeys (front & river side)
  [-1, 1].forEach((face) => {
    const zFace = face * 7.4;
    for (let i = -3; i <= 3; i++) {
      const xCol = i * 3.8;
      put('col', xCol, 2.55, zFace, 0.48, 3.55, 0.48, 0xfaf7f0);
      put('col', xCol, 6.2, zFace, 0.44, 3.45, 0.44, 0xfaf7f0);
      // Decorative teak louvered shutters / windows
      if (i !== 0 && Math.abs(i) <= 3) {
        put('teak', xCol, 2.5, face * 6.72, 1.35, 2.15, 0.14, 0x4f301b);
        put('teak', xCol, 6.1, face * 6.72, 1.35, 2.0, 0.14, 0x4f301b);
        put('glass', xCol, 6.1, face * 6.78, 0.9, 1.3, 0.08, 0x263844);
      }
      // Subtle arch spandrel lintels
      if (i < 3) {
        put('plaster', xCol + 1.9, 3.95, zFace, 3.5, 0.52, 0.42, 0xf5f1e8);
        put('plaster', xCol + 1.9, 7.6, zFace, 3.5, 0.5, 0.4, 0xf5f1e8);
      }
    }
    // Upper verandah balustrade
    put('paint', 0, 4.9, zFace, 24.4, 0.85, 0.22, 0xf4f0e7);
  });

  // Signature semi-circular river-facing balconies on Periyar facade (-Z local)
  [-8.6, 8.6].forEach((bx) => {
    put('col', bx, 4.42, -8.4, 4.4, 0.3, 4.4, 0xede8dc);
    put('col', bx, 4.95, -8.4, 4.2, 0.78, 4.2, 0xf8f5ee);
    put('col', bx, 6.2, -8.4, 0.36, 3.5, 0.36, 0xfaf7f0);
  });

  // Projecting front portico (+Z local) with grand entrance steps
  put('plaster', 0, 4.35, 9.6, 8.4, 0.42, 5.2, 0xf8f5ee);
  [-3.6, 3.6].forEach((px) => {
    put('col', px, 2.2, 11.4, 0.58, 4.2, 0.58, 0xfaf7f0);
    put('paint', px, 0.45, 11.4, 0.78, 0.9, 0.78, 0xd8d1c2);
  });
  for (let s = 0; s < 4; s++) {
    put('paint', 0, 0.14 + s * 0.18, 12.6 - s * 0.55, 6.8, 0.22, 0.75, 0xcac2b4);
  }
  put('teak', 0, 2.15, 6.75, 2.5, 2.9, 0.16, 0x452815);
  const [pxPort, pzPort] = at(0, 9.6);
  roofs.push(hipRoof(pxPort, base + 4.6, pzPort, 9.4, 6.2, 1.8, yaw, 0xa8482f));

  // Main deep-eaved terracotta Mangalore-tile hipped roof
  roofs.push(hipRoof(cx, base + 8.2, cz, 30.2, 18.0, 4.2, yaw, 0xa1442c));

  // Low heritage compound wall framing the lawn with front entrance pillars
  [-12.5, 12.5].forEach((wx) => {
    put('plaster', wx, 0.9, 14.8, 15.0, 1.8, 0.36, 0xf0ebe0);
    put('paint', wx, 1.85, 14.8, 15.2, 0.16, 0.48, 0xcac2b4);
  });
  [-4.8, 4.8].forEach((gx) => {
    put('plaster', gx, 1.35, 14.8, 0.95, 2.7, 0.95, 0xf7f3ea);
    put('lamp', gx, 2.92, 14.8, 0.38, 0.38, 0.38, 0xffe4a0);
  });

  const [sx, sz] = at(0, 11.75);
  addSign(scene, animatables, culler, {
    title: 'ALUVA PALACE',
    sub: 'ആലുവ കൊട്ടാരം · EST. 1790',
    bg: '#f8f4e8',
    fg: '#3e2723',
    accent: '#9a3412',
    x: sx,
    y: base + 4.35,
    z: sz,
    yaw,
    width: 5.4,
    height: 1.15,
  });

  colliders.add({ x: cx, z: cz, hw: 14.5, hd: 9.0, r: yaw });
  Object.values(batches).forEach((b) => b.build(scene, culler));
  const roofMesh = addMerged(scene, roofs, materials.roofs.tile, { castShadow: true });
  if (roofMesh) culler.add(roofMesh, cx, cz, 0, 1600);
}

function buildStJosephSeminary(scene, context, spot, warmLamp) {
  const { animatables, colliders, culler, materials } = context;
  const { x: cx, z: cz, yaw = 0.18 } = spot;
  const base = heightAt(cx, cz);
  const at = localFrame(cx, cz, yaw);

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x807e79, roughness: 0.92, metalness: 0.04 });
  const stainedMat = new THREE.MeshStandardMaterial({ color: 0x3b6ca8, emissive: 0x2c4f82, emissiveIntensity: 0.25, roughness: 0.25 });
  animatables.signMats.add(stainedMat);
  const slateMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, side: THREE.DoubleSide, vertexColors: true });

  const batches = {
    stone: createBatch(unitBox, stoneMat, { castShadow: true, far: 1700 }),
    stained: createBatch(unitBox, stainedMat, { far: 1100 }),
    plaster: createBatch(unitBox, materials.plaster, { castShadow: true, far: 1600 }),
    paint: createBatch(unitBox, materials.paint, { castShadow: true, far: 1300 }),
    lamp: createBatch(unitSphere, warmLamp, { far: 900 }),
  };
  const put = makePlacer(batches, cx, base, cz, yaw);
  const slateRoofs = [];
  const tileRoofs = [];

  // 1954 Gothic Chapel in exposed grey granite masonry
  put('stone', 0, 6.2, 0, 15.0, 12.4, 28.0, 0x8c8a84);
  put('stone', 0, 0.55, 0, 16.4, 1.1, 29.4, 0x6e6c67);
  // Stepped Gothic buttresses + tall stained-glass lancet windows along nave
  for (let i = -2; i <= 2; i++) {
    const lz = i * 5.2;
    [-7.9, 7.9].forEach((side) => {
      put('stone', side, 4.2, lz, 1.4, 8.4, 0.9, 0x76746f);
      put('stone', side * 1.04, 1.8, lz, 0.9, 3.6, 0.95, 0x6b6964);
      if (i < 2) {
        put('stained', side - Math.sign(side) * 0.32, 6.8, lz + 2.6, 0.2, 6.2, 1.65, 0x4b7cb8);
      }
    });
  }
  // Steep Gothic pitched nave roof
  slateRoofs.push(hipRoof(cx, base + 12.3, cz, 16.4, 29.4, 6.2, yaw, 0x5d6470));

  // Front Gothic bell tower, spire & cross (+Z local)
  put('stone', 0, 10.5, 14.8, 6.2, 21.0, 6.2, 0x888680);
  put('stone', 0, 21.2, 14.8, 6.8, 0.8, 6.8, 0x706e69);
  put('stone', 0, 24.4, 14.8, 4.2, 5.8, 4.2, 0x908e88);
  put('stained', 0, 16.5, 17.95, 1.8, 4.0, 0.16, 0x5a8ad0);
  put('stained', 0, 9.8, 17.95, 2.2, 3.8, 0.16, 0x5a8ad0);
  const [tx, tz] = at(0, 14.8);
  slateRoofs.push(hipRoof(tx, base + 27.2, tz, 4.8, 4.8, 7.6, yaw, 0x4a5058));
  // Cross atop spire
  put('paint', 0, 36.2, 14.8, 0.32, 3.6, 0.32, 0xf6f3e8);
  put('paint', 0, 36.9, 14.8, 2.0, 0.3, 0.3, 0xf6f3e8);

  // Flanking 2-storey cream-whitewashed neo-classical Seminary academic wings
  [-24, 24].forEach((wx) => {
    put('plaster', wx, 4.2, -3, 28, 8.4, 10.8, 0xf5f1e7);
    put('paint', wx, 4.2, -3, 28.4, 0.28, 11.2, 0xded7c8);
    const [rx, rz] = at(wx, -3);
    tileRoofs.push(hipRoof(rx, base + 8.4, rz, 29.4, 12.2, 2.7, yaw, 0x9e4830));
    colliders.add({ x: rx, z: rz, hw: 14, hd: 5.5, r: yaw });
    for (let b = -3; b <= 3; b++) {
      put('stained', wx + b * 3.5, 2.4, 2.45, 1.35, 2.0, 0.14, 0x2f4354);
      put('stained', wx + b * 3.5, 6.2, 2.45, 1.35, 1.9, 0.14, 0x2f4354);
    }
  });

  const [sx, sz] = at(0, 18.08);
  addSign(scene, animatables, culler, {
    title: "ST. JOSEPH'S SEMINARY",
    sub: 'മംഗലപ്പുഴ സെമിനാരി · ALUVA',
    bg: '#3f3d39',
    fg: '#f8f5ec',
    accent: '#fbbf24',
    x: sx,
    y: base + 5.0,
    z: sz,
    yaw,
    width: 6.4,
    height: 1.2,
  });

  colliders.add({ x: cx, z: cz, hw: 8.2, hd: 17.5, r: yaw });
  Object.values(batches).forEach((b) => b.build(scene, culler));
  const sMesh = addMerged(scene, slateRoofs, slateMat, { castShadow: true });
  if (sMesh) culler.add(sMesh, cx, cz, 0, 1800);
  const tMesh = addMerged(scene, tileRoofs, materials.roofs.tile, { castShadow: true });
  if (tMesh) culler.add(tMesh, cx, cz, 0, 1700);
}

function buildAluvaRailwayStation(scene, context, spot, warmLamp) {
  const { animatables, colliders, culler, materials } = context;
  let { x: cx, z: cz, yaw = 0 } = spot;
  let trackGap = 18.2;
  let stationSide = 1;
  if (Array.isArray(geo.railTracks) && geo.railTracks.length >= 2) {
    const hits = geo.railTracks.map((track) => closestOnLine(spot.x, spot.z, track));
    const [t0, t1] = hits.sort((a, b) => a.distance - b.distance);
    if (t0.distance < 120 && t1.distance < 160) {
      cx = (t0.x + t1.x) / 2;
      cz = (t0.z + t1.z) / 2;
      yaw = t0.yaw;
      trackGap = Math.max(14, Math.hypot(t1.x - t0.x, t1.z - t0.z));
      const dot = (spot.x - cx) * Math.cos(yaw) - (spot.z - cz) * Math.sin(yaw);
      stationSide = dot >= 0 ? 1 : -1;
    }
  } else if (Array.isArray(geo.railTracks) && geo.railTracks.length === 1) {
    const hit = closestOnLine(cx, cz, geo.railTracks[0]);
    if (hit.distance < 120) {
      cx = hit.x;
      cz = hit.z;
      yaw = hit.yaw;
    }
  }
  const base = heightAt(cx, cz);
  const at = localFrame(cx, cz, yaw);

  const batches = {
    concrete: createBatch(unitBox, materials.concrete, { castShadow: true, far: 1600 }),
    plaster: createBatch(unitBox, materials.plaster, { castShadow: true, far: 1600 }),
    paint: createBatch(unitBox, materials.paint, { castShadow: true, far: 1400 }),
    metal: createBatch(unitBox, materials.metal, { castShadow: true, far: 1200 }),
    sheet: createBatch(unitBox, materials.sheet, { castShadow: true, far: 1500 }),
    lamp: createBatch(unitSphere, warmLamp, { far: 900 }),
  };
  const put = makePlacer(batches, cx, base, cz, yaw);
  const tileRoofs = [];

  const platLen = 220;
  const halfGap = trackGap / 2;
  const outerOffset = halfGap + 6.4;
  const islandWidth = Math.max(5.6, Math.min(8.4, trackGap - 8.6));
  const platforms = [
    { across: -outerOffset, w: 6.2 },
    { across: 0, w: islandWidth },
    { across: outerOffset, w: 6.2 },
  ];

  // 3 passenger platforms cleanly clear of both active tracks (±2.5m envelope)
  platforms.forEach(({ across, w }) => {
    const [px, pz] = put('concrete', across, 0.58, 0, w, 1.16, platLen, 0xcac5b8);
    put('paint', across - w / 2 + 0.25, 1.2, 0, 0.28, 0.08, platLen, 0xe8be2b);
    put('paint', across + w / 2 - 0.25, 1.2, 0, 0.28, 0.08, platLen, 0xe8be2b);
    colliders.add({ x: px, z: pz, hw: w / 2, hd: platLen / 2, r: yaw });

    // Corrugated steel platform canopies
    for (let along = -68; along <= 68; along += 16) {
      put('metal', across, 3.3, along, 0.26, 4.3, 0.26, 0x3b5f80);
      put('sheet', across, 5.5, along, w + 0.4, 0.16, 15.8, 0xaec0cc);
      put('lamp', across, 5.2, along, 0.24, 0.14, 0.8, 0xfff0c2);
    }

    // Iconic bright yellow-and-black Indian Railways nameboards (ALUVA / ആലുവ / अलुवा)
    [-82, 82].forEach((endAlong) => {
      const [bx, bz] = at(across, endAlong);
      addSign(scene, animatables, culler, {
        title: 'ALUVA · AWY',
        sub: 'ആലുവ · अलुवा',
        bg: '#f6c915',
        fg: '#141618',
        accent: '#141618',
        x: bx,
        y: base + 3.45,
        z: bz,
        yaw,
        width: 5.4,
        height: 1.8,
        twoSided: true,
      });
      [-2.3, 2.3].forEach((dx) => put('metal', across + dx, 2.1, endAlong, 0.14, 2.6, 0.14, 0x26292c));
    });
  });

  // Steel Foot Overbridge (FOB) connecting all platforms high above active tracks
  const fobSpan = outerOffset * 2 + 8;
  put('metal', 0, 7.2, 10, fobSpan, 0.35, 3.6, 0x455a6e);
  put('metal', 0, 8.2, 11.75, fobSpan, 1.8, 0.14, 0x546e84);
  put('metal', 0, 8.2, 8.25, fobSpan, 1.8, 0.14, 0x546e84);
  put('sheet', 0, 9.25, 10, fobSpan + 0.8, 0.16, 4.2, 0xb6c4ce);
  platforms.forEach(({ across }) => {
    put('metal', across, 4.2, 10, 0.4, 6.2, 0.4, 0x3a4c5c);
    put('concrete', across, 4.1, 16.5, 2.2, 0.35, 12.0, 0xc2beb6, 0, -0.45);
  });

  // Cream/pale-ochre main station entrance building on the true OSM station building side
  const bldgAcross = stationSide * (outerOffset + 10.2);
  const porticoAcross = stationSide * (outerOffset + 16.0);
  const colAcross = stationSide * (outerOffset + 18.2);
  const signAcross = stationSide * (outerOffset + 18.6);
  const [bx, bz] = put('plaster', bldgAcross, 4.1, 0, 11.0, 8.2, 48.0, 0xf2e4c6);
  put('paint', bldgAcross, 7.9, 0, 11.4, 0.9, 48.4, 0xa8482e);
  put('paint', porticoAcross, 3.8, 0, 5.4, 0.3, 18.0, 0xa8482e);
  [-7.5, 7.5].forEach((pz) => put('concrete', colAcross, 1.9, pz, 0.55, 3.8, 0.55, 0xebe4d6));
  tileRoofs.push(hipRoof(bx, base + 8.3, bz, 12.6, 50.0, 2.4, yaw, 0x9f452d));
  const [sx, sz] = at(signAcross, 0);
  addSign(scene, animatables, culler, {
    title: 'ALUVA RAILWAY STATION',
    sub: 'ആലുവ റെയിൽവേ സ്റ്റേഷൻ · AWY',
    bg: '#b91c1c',
    fg: '#fef3c7',
    accent: '#fde047',
    x: sx,
    y: base + 5.2,
    z: sz,
    yaw: yaw + stationSide * (Math.PI / 2),
    width: 11.5,
    height: 1.9,
  });
  colliders.add({ x: bx, z: bz, hw: 6.0, hd: 24.5, r: yaw });

  Object.values(batches).forEach((b) => b.build(scene, culler));
  const roofMesh = addMerged(scene, tileRoofs, materials.roofs.tile, { castShadow: true });
  if (roofMesh) culler.add(roofMesh, bx, bz, 0, 1500);
}

function buildCivicBuilding(scene, context, spot, { title, sub, bg, fg, accent, w, d, floors, floorH, paint, trim, glass = true, bays = 3 }) {
  const { animatables, colliders, culler, materials } = context;
  const { x: cx, z: cz, yaw = 0 } = spot;
  const base = heightAt(cx, cz);
  const h = floors * floorH;
  const at = localFrame(cx, cz, yaw);

  const wallBatch = createBatch(unitBox, materials.plaster, { castShadow: true, far: 1500 });
  const trimBatch = createBatch(unitBox, materials.paint, { castShadow: true, far: 1300 });
  const glassBatch = createBatch(unitBox, materials.glass, { far: 1200 });

  wallBatch.place(cx, base + h / 2, cz, w, h, d, yaw, paint);
  trimBatch.place(cx, base + h + 0.35, cz, w + 0.6, 0.7, d + 0.6, yaw, trim);
  for (let f = 0; f < floors; f++) {
    const y = base + f * floorH + floorH * 0.55;
    trimBatch.place(cx, base + f * floorH, cz, w + 0.35, 0.25, d + 0.35, yaw, trim);
    if (glass) {
      [-d / 2 - 0.08, d / 2 + 0.08].forEach((fz) => {
        for (let i = 0; i < bays; i++) {
          const ox = ((i + 0.5) / bays - 0.5) * (w - 1.6);
          const [gx, gz] = at(ox, fz);
          glassBatch.place(gx, y, gz, (w - 2.6) / bays - 0.6, floorH * 0.52, 0.14, yaw, 0x2f5370);
        }
      });
    }
  }
  const [sx, sz] = at(0, d / 2 + 0.35);
  addSign(scene, animatables, culler, {
    title, sub, bg, fg, accent, x: sx, y: base + Math.min(h - 0.8, 5.4), z: sz, yaw, width: Math.min(w - 1, 10.5), height: 1.55,
  });
  colliders.add({ x: cx, z: cz, hw: w / 2, hd: d / 2, r: yaw });
  [wallBatch, trimBatch, glassBatch].forEach((b) => b.build(scene, culler));
}

function buildKsrtcBusStand(scene, context, spot, warmLamp) {
  const { animatables, colliders, culler, materials } = context;
  const { x: cx, z: cz, yaw = 0 } = spot;
  const base = heightAt(cx, cz);
  const at = localFrame(cx, cz, yaw);

  const concrete = createBatch(unitBox, materials.concrete, { castShadow: true, far: 1400 });
  const paint = createBatch(unitBox, materials.paint, { castShadow: true, far: 1200 });
  const lamps = createBatch(unitSphere, warmLamp, { far: 800 });

  // Main terminal block + cantilevered bus shelter bays
  concrete.place(cx, base + 3.2, cz, 32, 6.4, 12, yaw, 0xe8e4da);
  paint.place(cx, base + 6.3, cz, 34.4, 0.9, 17.5, yaw, 0xb91c1c);
  paint.place(cx, base + 5.7, cz, 34.0, 0.38, 17.2, yaw, 0xf2ede0);
  for (let i = -3; i <= 3; i++) {
    const [px, pz] = at(i * 4.5, 8.2);
    concrete.place(px, base + 2.8, pz, 0.52, 5.6, 0.52, yaw, 0xd8d4ca);
    lamps.place(px, base + 5.2, pz - 1.2, 0.25, 0.2, 0.6, yaw, 0xffe8a8);
  }
  const [sx, sz] = at(0, 8.85);
  addSign(scene, animatables, culler, {
    title: 'KSRTC BUS STAND',
    sub: 'കെ.എസ്.ആർ.ടി.സി · ALUVA',
    bg: '#b91c1c',
    fg: '#ffffff',
    accent: '#fde047',
    x: sx,
    y: base + 6.35,
    z: sz,
    yaw,
    width: 11.2,
    height: 1.5,
  });
  colliders.add({ x: cx, z: cz, hw: 16.0, hd: 6.2, r: yaw });
  [concrete, paint, lamps].forEach((b) => b.build(scene, culler));
}

function buildThrikkunnathuChurch(scene, context, spot) {
  const { animatables, colliders, culler, materials } = context;
  const { x: cx, z: cz, yaw = 0.05 } = spot;
  const base = heightAt(cx, cz);
  const at = localFrame(cx, cz, yaw);

  const wall = createBatch(unitBox, materials.plaster, { castShadow: true, far: 1400 });
  const trim = createBatch(unitBox, materials.paint, { castShadow: true, far: 1200 });
  const glass = createBatch(unitBox, materials.glass, { far: 1000 });
  const roofs = [];

  // St. Mary's Orthodox Syrian Church nave + belfry + cross
  wall.place(cx, base + 4.4, cz, 12.6, 8.8, 22.0, yaw, 0xf6f2e8);
  roofs.push(hipRoof(cx, base + 8.8, cz, 13.8, 23.2, 3.6, yaw, 0xa1452d));
  const [tx, tz] = at(0, 11.6);
  wall.place(tx, base + 7.2, tz, 4.4, 14.4, 4.4, yaw, 0xf9f6ee);
  trim.place(tx, base + 14.5, tz, 5.0, 0.4, 5.0, yaw, 0xc8a35a);
  trim.place(tx, base + 16.8, tz, 0.28, 3.2, 0.28, yaw, 0xf8f6ef);
  trim.place(tx, base + 17.5, tz, 1.8, 0.28, 0.28, yaw, 0xf8f6ef);
  for (let i = -2; i <= 2; i++) {
    [-6.35, 6.35].forEach((side) => {
      const [gx, gz] = at(side, i * 4.0);
      glass.place(gx, base + 4.6, gz, 0.14, 3.2, 1.25, yaw, 0x355064);
    });
  }
  // Adjacent 2-storey Seminary wing
  const [wx, wz] = at(13.5, -2.0);
  wall.place(wx, base + 3.4, wz, 12.0, 6.8, 16.0, yaw, 0xf2ede0);
  roofs.push(hipRoof(wx, base + 6.8, wz, 13.2, 17.2, 2.5, yaw, 0x9c462e));
  colliders.add({ x: cx, z: cz, hw: 6.5, hd: 11.5, r: yaw });
  colliders.add({ x: wx, z: wz, hw: 6.0, hd: 8.0, r: yaw });
  const [sx, sz] = at(0, 13.86);
  addSign(scene, animatables, culler, {
    title: 'THRIKKUNNATHU SEMINARY',
    sub: 'തൃക്കുന്നത്തു സെമിനാരി',
    bg: '#f8f5ec',
    fg: '#1e3a5f',
    accent: '#b45309',
    x: sx,
    y: base + 5.2,
    z: sz,
    yaw,
    width: 6.0,
    height: 1.15,
  });
  [wall, trim, glass].forEach((b) => b.build(scene, culler));
  const roofMesh = addMerged(scene, roofs, materials.roofs.tile, { castShadow: true });
  if (roofMesh) culler.add(roofMesh, cx, cz, 0, 1400);
}

function buildSreekrishnaTemple(scene, context, spot, warmLamp) {
  const { animatables, colliders, culler, materials } = context;
  const { x: cx, z: cz, yaw = 0 } = spot;
  const base = heightAt(cx, cz);
  const at = localFrame(cx, cz, yaw);

  const wall = createBatch(unitBox, materials.plaster, { castShadow: true, far: 1200 });
  const trim = createBatch(unitBox, materials.paint, { castShadow: true, far: 1000 });
  const lamp = createBatch(unitSphere, warmLamp, { far: 800 });
  const roofs = [];

  // Whitewashed chuttambalam courtyard walls + Mangalore-tile shrine roof
  wall.place(cx, base + 2.4, cz, 12.0, 4.8, 12.0, yaw, 0xf5efe0);
  trim.place(cx, base + 0.5, cz, 13.0, 1.0, 13.0, yaw, 0x9b3e28);
  roofs.push(hipRoof(cx, base + 4.8, cz, 14.2, 14.2, 2.8, yaw, 0xa8482f));
  roofs.push(hipRoof(cx, base + 7.2, cz, 7.0, 7.0, 2.1, yaw, 0x983d27));
  [-4.5, 4.5].forEach((dx) => {
    const [px, pz] = at(dx, 9.0);
    wall.place(px, base + 2.4, pz, 1.0, 4.8, 1.0, yaw, 0xf3ecdc);
    lamp.place(px, base + 5.0, pz, 0.28, 0.28, 0.28, 0, 0xffe096);
    colliders.add({ x: px, z: pz, hw: 0.6, hd: 0.6, r: yaw });
  });
  const [sx, sz] = at(0, 9.0);
  wall.place(sx, base + 4.4, sz, 9.6, 1.0, 1.1, yaw, 0xf3ecdc);
  addSign(scene, animatables, culler, {
    title: 'SREEKRISHNA SWAMY TEMPLE',
    sub: 'ആലുവ ശ്രീകൃഷ്ണസ്വാമി ക്ഷേത്രം',
    bg: '#7f1d1d',
    fg: '#fef3c7',
    accent: '#fbbf24',
    x: sx,
    y: base + 4.45,
    z: sz,
    yaw,
    width: 6.4,
    height: 1.2,
    twoSided: true,
  });
  colliders.add({ x: cx, z: cz, hw: 6.4, hd: 6.4, r: yaw });
  [wall, trim, lamp].forEach((b) => b.build(scene, culler));
  const mesh = addMerged(scene, roofs, materials.roofs.tile, { castShadow: true });
  if (mesh) culler.add(mesh, cx, cz, 0, 1200);
}

function buildJumaMasjid(scene, context, spot) {
  const { animatables, colliders, culler, materials } = context;
  const { x: cx, z: cz, yaw = 0 } = spot;
  const base = heightAt(cx, cz);
  const at = localFrame(cx, cz, yaw);

  const wall = createBatch(unitBox, materials.plaster, { castShadow: true, far: 1300 });
  const trim = createBatch(unitBox, materials.paint, { castShadow: true, far: 1100 });
  const col = createBatch(unitCyl, materials.plaster, { castShadow: true, far: 1200 });
  const domeMat = new THREE.MeshStandardMaterial({ color: 0x3b8e63, roughness: 0.35, metalness: 0.1 });

  wall.place(cx, base + 4.2, cz, 18.0, 8.4, 15.0, yaw, 0xf6f6f0);
  trim.place(cx, base + 8.5, cz, 19.0, 0.55, 16.0, yaw, 0x3b8e63);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4.2, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
  dome.position.set(cx, base + 8.75, cz);
  dome.castShadow = true;
  scene.add(dome);
  culler.add(dome, cx, cz, 0, 1300);

  [-8.2, 8.2].forEach((side) => {
    const [mx, mz] = at(side, 6.8);
    col.place(mx, base + 8.5, mz, 1.5, 17.0, 1.5, yaw, 0xf6f6f0);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1.05, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
    cap.position.set(mx, base + 17.0, mz);
    scene.add(cap);
    culler.add(cap, mx, mz, 0, 1300);
  });
  const [sx, sz] = at(0, 7.65);
  addSign(scene, animatables, culler, {
    title: 'ALUVA JUMA MASJID',
    sub: 'ആലുവ ജുമാ മസ്ജിദ്',
    bg: '#14532d',
    fg: '#ffffff',
    accent: '#fde047',
    x: sx,
    y: base + 5.8,
    z: sz,
    yaw,
    width: 6.4,
    height: 1.25,
  });
  colliders.add({ x: cx, z: cz, hw: 9.2, hd: 7.6, r: yaw });
  [wall, trim, col].forEach((b) => b.build(scene, culler));
}

function buildSubashMaidan(scene, context, spot, warmLamp) {
  const { culler, materials } = context;
  const { x: cx, z: cz } = spot;
  const base = heightAt(cx, cz);
  const lawn = createBatch(unitBox, materials.paint, { far: 1200 });
  const poles = createBatch(unitCyl, materials.metal, { far: 900 });
  const glow = createBatch(unitSphere, warmLamp, { far: 900 });
  lawn.place(cx, base + 0.04, cz, 38, 0.08, 28, 0, 0x4b7d39);
  for (let i = -2; i <= 2; i++) {
    [-12, 12].forEach((dz) => {
      const px = cx + i * 8.5;
      const pz = cz + dz;
      if (roadClearance(px, pz) < 0.3) return;
      const py = heightAt(px, pz);
      poles.place(px, py + 2.4, pz, 0.14, 4.8, 0.14, 0, 0x3b4956);
      glow.place(px, py + 4.9, pz, 0.3, 0.3, 0.3, 0, 0xffe4a0);
    });
  }
  [lawn, poles, glow].forEach((b) => b.build(scene, culler));
}

function buildMooredBoats(scene, context, anchor) {
  const { culler } = context;
  const wood = new THREE.MeshStandardMaterial({ color: 0x52341c, roughness: 0.78 });
  const hullGeo = new THREE.CylinderGeometry(0.55, 0.35, 6.4, 8).rotateZ(Math.PI / 2).scale(1, 0.45, 1);
  const boats = createBatch(hullGeo, wood, { castShadow: true, far: 900 });
  const base = Math.max(heightAt(anchor.x, anchor.z), 0.1) + 0.15;
  [[0, 0, 0.15], [4.5, 9, -0.12], [-2.5, -11, 0.28]].forEach(([dx, dz, turn]) => {
    boats.place(anchor.x + dx, base, anchor.z + dz, 1.0, 1.0, 1.0, turn, 0x5a381e);
  });
  boats.build(scene, culler);
}

export function buildAluva(scene, context) {
  const { animatables } = context;
  const warmLamp = new THREE.MeshStandardMaterial({
    color: 0xffe4a0,
    emissive: 0xffba52,
    emissiveIntensity: 0.2,
    roughness: 0.3,
  });
  animatables.lamps.push({ material: warmLamp });

  // 1. Aluva Mahadeva Temple, Manappuram sandbank festival lights & Foot Overbridge
  const temple = findLandmark(['aluva-mahadeva-temple', 'mahadeva-temple', 'aluva-temple'], 'aluva-mahadeva-temple');
  if (temple) buildMahadevaTemple(scene, context, temple);
  if (Array.isArray(geo.sandbanks) && geo.sandbanks.length > 0) {
    buildManappuramProps(scene, context, geo.sandbanks);
  }
  const footBridges = findBridges(/manappuram.*foot|foot.*manappuram/i);
  if (footBridges.length > 0 && Array.isArray(footBridges[0].pts) && footBridges[0].pts.length >= 2) {
    const pts = footBridges[0].pts;
    buildManappuramFootbridge(scene, context, { x: pts[0][0], z: pts[0][1] }, { x: pts.at(-1)[0], z: pts.at(-1)[1] });
  } else {
    buildManappuramFootbridge(scene, context, FALLBACKS['manappuram-footbridge-start'], FALLBACKS['manappuram-footbridge-end']);
  }

  // 2. Marthanda Varma Twin Bridges (1940 heritage triple-arch + 2002 parallel)
  const mvList = findBridges(/marthanda/i);
  if (mvList.length >= 2) {
    const oldFirst = mvList.find((b) => /old|1940/i.test(b.name ?? '')) ?? mvList[0];
    const newSecond = mvList.find((b) => b !== oldFirst) ?? null;
    buildMarthandaVarmaTwinBridges(scene, context, oldFirst, newSecond);
  } else if (mvList.length === 1) {
    buildMarthandaVarmaTwinBridges(scene, context, mvList[0], FALLBACKS['marthanda-varma-bridge-new']);
  } else {
    buildMarthandaVarmaTwinBridges(scene, context, FALLBACKS['marthanda-varma-bridge-old'], FALLBACKS['marthanda-varma-bridge-new']);
  }

  // 3. Mangalapuzha Twin Bridges (1960 bow-string arch + 2002/2004 parallel deck)
  const mgList = findBridges(/mangalapuzha/i);
  if (mgList.length >= 2) {
    const oldMg = mgList.find((b) => /old|1960/i.test(b.name ?? '')) ?? mgList[0];
    const newMg = mgList.find((b) => b !== oldMg);
    buildMangalapuzhaBridge(scene, context, oldMg, { bowstring: true });
    buildMangalapuzhaBridge(scene, context, newMg, { bowstring: false });
  } else if (mgList.length === 1) {
    buildMangalapuzhaBridge(scene, context, mgList[0], { bowstring: true });
  } else {
    buildMangalapuzhaBridge(scene, context, FALLBACKS['mangalapuzha-bridge-old'], { bowstring: true });
    buildMangalapuzhaBridge(scene, context, FALLBACKS['mangalapuzha-bridge-new'], { bowstring: false });
  }

  // 4. Aluva Railway Bridge spans across Periyar fork
  const railBridges = findBridges(/railway.*bridge|aluva.*rail/i);
  if (railBridges.length > 0) {
    railBridges.forEach((span) => buildAluvaRailwayBridge(scene, context, span));
  } else {
    buildAluvaRailwayBridge(scene, context, FALLBACKS['aluva-railway-bridge-south']);
    buildAluvaRailwayBridge(scene, context, FALLBACKS['aluva-railway-bridge-north']);
  }

  // 5. Aluva Palace (c. 1790 Travancore Summer Palace)
  const palace = findLandmark(['aluva-palace', 'alwaye-palace'], 'aluva-palace');
  if (palace) buildAluvaPalace(scene, context, palace, warmLamp);

  // 6. Advaita Ashram (Sree Narayana Guru, 1913)
  const ashram = findLandmark(['advaita-ashram', 'advaitha-ashram'], 'advaita-ashram');
  if (ashram) buildAdvaitaAshram(scene, context, { ...ashram, yaw: ashram.yaw ?? Math.PI - 0.1 });

  // 7. St. Joseph's Pontifical Seminary & Gothic Chapel (Mangalapuzha)
  const seminary = findLandmark(['st-joseph-seminary', 'pontifical-seminary', 'mangalapuzha-seminary'], 'st-joseph-seminary');
  if (seminary) buildStJosephSeminary(scene, context, seminary, warmLamp);

  // 8. Aluva Railway Station (AWY — exact osm-pipeline key: 'aluva-railway')
  const station = findLandmark(['aluva-railway', 'aluva-railway-station'], 'aluva-railway');
  if (station) buildAluvaRailwayStation(scene, context, station, warmLamp);

  // 9. Prominent Aluva civic & heritage landmarks
  const ksrtc = findLandmark(['aluva-ksrtc', 'ksrtc-bus-stand', 'ksrtc'], 'aluva-ksrtc');
  if (ksrtc) buildKsrtcBusStand(scene, context, ksrtc, warmLamp);

  const fedBank = findLandmark(['federal-bank-hq', 'federal-bank', 'federal-towers'], 'federal-bank-hq');
  if (fedBank) {
    buildCivicBuilding(scene, context, fedBank, {
      title: 'FEDERAL BANK',
      sub: 'CORPORATE OFFICE · ALUVA',
      bg: '#004c97',
      fg: '#ffffff',
      accent: '#f5b800',
      w: 26,
      d: 14,
      floors: 7,
      floorH: 3.6,
      paint: 0xe6ecf2,
      trim: 0x004c97,
      bays: 6,
    });
  }

  const townHall = findLandmark(['aluva-town-hall', 'municipal-office', 'town-hall'], 'aluva-town-hall');
  if (townHall) {
    buildCivicBuilding(scene, context, townHall, {
      title: 'ALUVA MUNICIPALITY',
      sub: 'ആലുവ നഗരസഭ · TOWN HALL',
      bg: '#f8f5ec',
      fg: '#1e3a5f',
      accent: '#b45309',
      w: 22,
      d: 12,
      floors: 2,
      floorH: 4.0,
      paint: 0xf6f1e4,
      trim: 0x8f3a24,
      bays: 5,
    });
  }

  const thrikkunnathu = findLandmark(['thrikkunnathu-seminary', 'thrikkunnathu'], 'thrikkunnathu-seminary');
  if (thrikkunnathu) buildThrikkunnathuChurch(scene, context, thrikkunnathu);

  const sreekrishna = findLandmark(['aluva-sreekrishna-temple'], 'aluva-sreekrishna-temple');
  if (sreekrishna) buildSreekrishnaTemple(scene, context, sreekrishna, warmLamp);

  const jumaMasjid = findLandmark(['aluva-juma-masjid'], 'aluva-juma-masjid');
  if (jumaMasjid) buildJumaMasjid(scene, context, jumaMasjid);

  const subashMaidan = findLandmark(['subash-maidan'], 'subash-maidan');
  if (subashMaidan) buildSubashMaidan(scene, context, subashMaidan, warmLamp);

  // 10. Riverfront wooden jetty & moored Kerala country boats (vallam) near Temple ghats
  if (temple) {
    const jettySpot = localFrame(temple.x, temple.z, temple.yaw ?? 0)(-34, 14);
    buildRiverJetty(scene, context, { x: jettySpot[0], z: jettySpot[1], yaw: (temple.yaw ?? 0) + Math.PI / 2 });
    buildMooredBoats(scene, context, { x: jettySpot[0] - 8, z: jettySpot[1] - 6 });
  }

  // 11. Detailed Pump Junction (10.1078618, 76.3597183)
  buildPumpJunction(scene, context);
}

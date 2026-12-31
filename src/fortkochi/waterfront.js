/**
 * Arabian Sea & Kochi Harbour waterfront, Fort Kochi Beach, granite sea-wall,
 * Vasco da Gama Square, 13 animated Chinese Fishing Nets (Cheena Vala),
 * Fort Emmanuel laterite ruins, and Vypeen / Water Metro Ferry Jetty.
 */
import * as THREE from 'three';
import {
  COASTLINE_POLY,
  WATER_BOUNDS,
  WATER_LEVEL,
  LANDMARKS,
  FORTKOCHI_ANGLE,
  inscribedOctagonColliders,
  toWorld as layoutToWorld,
} from './layout.js';
import { makeSignTexture } from './materials.js';
import { roads } from './osmTwin.js';

function makeShapeFromXZ(poly) {
  const shape = new THREE.Shape();
  poly.forEach(([x, z], idx) => {
    // Rotating ShapeGeometry by -PI/2 around X maps shape (x, y) -> (x, 0, -y)
    if (idx === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  return shape;
}

function buildWaterMesh(poly, mat, tileMeters = 110) {
  const geo = new THREE.ShapeGeometry(makeShapeFromXZ(poly));
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / tileMeters, pos.getZ(i) / tileMeters);
  }
  uv.needsUpdate = true;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WATER_LEVEL;
  mesh.receiveShadow = true;
  return mesh;
}

function buildRibbonAlongPolyline(points, width, y, mat, { close = false } = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const n = points.length;
  let dist = 0;

  for (let i = 0; i < n; i++) {
    const prev = points[Math.max(0, i - 1)];
    const cur = points[i];
    const next = points[Math.min(n - 1, i + 1)];
    if (i > 0) dist += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    const tx = next[0] - prev[0];
    const tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    const hw = width / 2;
    positions.push(
      cur[0] - nx * hw, y, cur[1] - nz * hw,
      cur[0] + nx * hw, y, cur[1] + nz * hw,
    );
    uvs.push(0, dist / 8, 1, dist / 8);
  }
  const segs = close ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = ((i + 1) % n) * 2;
    indices.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function pushInst(list, x, y, z, sx = 1, sy = 1, sz = 1, rotY = 0, rotX = 0, rotZ = 0, color = null) {
  list.push({ x, y, z, sx, sy, sz, rotY, rotX, rotZ, color });
}

function makeInst(geo, mat, items, { castShadow = false, receiveShadow = false } = {}) {
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const e = new THREE.Euler();
  const c = new THREE.Color();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    p.set(it.x, it.y, it.z);
    e.set(it.rotX || 0, it.rotY || 0, it.rotZ || 0, 'YXZ');
    q.setFromEuler(e);
    s.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    if (it.color !== null && it.color !== undefined) {
      c.set(it.color);
      mesh.setColorAt(i, c);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

function createBreezePalmMaterial(baseColor) {
  const mat = new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: 0.78,
    side: THREE.DoubleSide,
  });
  const uTime = { value: 0 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float swayAmt = max(0.0, transformed.y * 0.14);
        #ifdef USE_INSTANCING
          float phase = instanceMatrix[3].x * 0.08 + instanceMatrix[3].z * 0.06;
        #else
          float phase = 0.0;
        #endif
        transformed.x += sin(uTime * 1.15 + phase) * swayAmt * 0.55;
        transformed.z += cos(uTime * 0.92 + phase * 1.3) * swayAmt * 0.4;`,
      );
  };
  mat.userData.uTime = uTime;
  return mat;
}

export function buildWaterfront({ group, addCollider, materials, lights, toWorld = layoutToWorld, localAngle = FORTKOCHI_ANGLE }) {
  const wf = new THREE.Group();
  wf.name = 'fortkochi_waterfront';
  group.add(wf);

  const registerBox = (x0, x1, z0, z1, extraRot = 0) => {
    if (!addCollider) return;
    const w = toWorld((x0 + x1) / 2, (z0 + z1) / 2);
    addCollider({
      x: w.x,
      z: w.z,
      hw: Math.abs(x1 - x0) / 2,
      hd: Math.abs(z1 - z0) / 2,
      r: -localAngle + extraRot,
    });
  };
  const registerOctagon = (lx, lz, radius) => {
    if (!addCollider) return;
    for (const c of inscribedOctagonColliders(lx, lz, radius)) addCollider(c);
  };

  // =========================================================================
  // 1. ARABIAN SEA, KOCHI HARBOUR, SHIPPING CHANNEL & ANIMATED FOAM
  // =========================================================================
  const waterMat = materials.water.clone();
  const seaMesh = buildWaterMesh(WATER_BOUNDS.arabianSea, waterMat, 120);
  const harbourMesh = buildWaterMesh(WATER_BOUNDS.harbourChannel, waterMat, 120);
  wf.add(seaMesh, harbourMesh);

  // Subtle deeper shipping channel tint band along north harbour
  const sc = WATER_BOUNDS.shippingChannel;
  const scMat = new THREE.MeshBasicMaterial({
    color: 0x0c3448,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const scMesh = new THREE.Mesh(new THREE.PlaneGeometry(sc.x1 - sc.x0, sc.width), scMat);
  scMesh.rotation.x = -Math.PI / 2;
  scMesh.position.set((sc.x0 + sc.x1) / 2, WATER_LEVEL + 0.015, sc.z);
  wf.add(scMesh);

  // Animated shoreline foam ribbon hugging COASTLINE_POLY
  const foamMat = new THREE.MeshBasicMaterial({
    color: 0xecf8fc,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const foamStrip = buildRibbonAlongPolyline(COASTLINE_POLY, 7.5, WATER_LEVEL + 0.025, foamMat);
  wf.add(foamStrip);

  // Sunset / dusk water glow reflection shimmer
  const shimmerMat = new THREE.MeshBasicMaterial({
    color: 0xffd18c,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shimmer = new THREE.Mesh(new THREE.PlaneGeometry(420, 180), shimmerMat);
  shimmer.rotation.x = -Math.PI / 2;
  shimmer.position.set(-640, WATER_LEVEL + 0.03, -80);
  wf.add(shimmer);

  // =========================================================================
  // 2. GOLDEN FORT KOCHI BEACH & BEACHFRONT PROPS
  // =========================================================================
  // Shaped beach hugging the NW-to-SW coastline without spilling into water
  const beachPoly = [
    [-465, 130],
    [-430, -35],
    [-335, -165],
    [-275, -195],
    [-275, -100],
    [-305, 50],
    [-335, 145],
  ];
  const beachGeo = new THREE.ShapeGeometry(makeShapeFromXZ(beachPoly));
  beachGeo.rotateX(-Math.PI / 2);
  const bPos = beachGeo.attributes.position;
  const bUv = beachGeo.attributes.uv;
  for (let i = 0; i < bPos.count; i++) bUv.setXY(i, bPos.getX(i) / 45, bPos.getZ(i) / 45);
  bUv.needsUpdate = true;
  const beachMesh = new THREE.Mesh(beachGeo, materials.sand);
  beachMesh.position.y = 0.02;
  beachMesh.receiveShadow = true;
  wf.add(beachMesh);

  // Additional golden sand apron behind seawall at Fort Kochi Beach west edge
  const beachWest = new THREE.Mesh(new THREE.PlaneGeometry(80, 260), materials.sand);
  beachWest.rotation.x = -Math.PI / 2;
  beachWest.position.set(-390, 0.015, 25);
  beachWest.receiveShadow = true;
  wf.add(beachWest);

  // Beached colorful Kerala fishing dinghies resting on sand
  const hullColors = [0x0e7490, 0xd97706, 0xb91c1c, 0x1d4ed8, 0x15803d];
  const boatHullGeo = new THREE.BoxGeometry(1.6, 0.65, 5.2);
  const boatSpots = [
    [-372, -30, 0.45],
    [-362, -15, 0.52],
    [-392, 18, 0.35],
    [-388, 38, 0.48],
    [-360, 75, 0.3],
  ];
  const boatItems = boatSpots.map(([x, z, r], i) => ({ x, y: 0.34, z, rotY: r, color: hullColors[i % hullColors.length] }));
  wf.add(makeInst(boatHullGeo, new THREE.MeshStandardMaterial({ roughness: 0.6 }), boatItems, { castShadow: true }));

  // Wooden lifeguard watchtower on Fort Kochi Beach
  const lgX = -355, lgZ = -48;
  const lgGroup = new THREE.Group();
  lgGroup.position.set(lgX, 0.02, lgZ);
  for (const ox of [-1.0, 1.0]) {
    for (const oz of [-1.0, 1.0]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.2, 0.18), materials.teak);
      leg.position.set(ox, 1.6, oz);
      lgGroup.add(leg);
    }
  }
  const lgDeck = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.2, 2.8), materials.churchWhitewash);
  lgDeck.position.y = 3.2;
  lgGroup.add(lgDeck);
  const lgRoof = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.1, 4), materials.terracottaRoof);
  lgRoof.position.y = 5.2;
  lgRoof.rotation.y = Math.PI / 4;
  lgGroup.add(lgRoof);
  wf.add(lgGroup);
  registerBox(lgX - 1.3, lgX + 1.3, lgZ - 1.3, lgZ + 1.3);

  // =========================================================================
  // 3. GRANITE SEA-WALL, BOULDER RIP-RAP & TILED PROMENADE
  // =========================================================================
  const promWalk = LANDMARKS.beachWalkway;
  const promDeck = buildRibbonAlongPolyline(promWalk, 5.8, 0.042, materials.cobble);
  wf.add(promDeck);

  // Seaward granite coping wall & boulder rip-rap along NW coast (skipping Ferry Jetty opening at x=122..168)
  const boulderItems = [];
  const wallPostItems = [];
  const wallRailItems = [];
  const lampPoles = [];
  const lampGlobes = [];
  const benches = [];

  for (let i = 0; i < COASTLINE_POLY.length - 1; i++) {
    const [ax, az] = COASTLINE_POLY[i];
    const [bx, bz] = COASTLINE_POLY[i + 1];
    // Focus heavy rip-rap & seawall from beach through Aspinwall / Calvathy waterfront
    if (ax > 980) continue;
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.floor(len / 5.5));
    const dx = (bx - ax) / len;
    const dz = (bz - az) / len;
    const nx = -dz; // seaward? check sign: going east (+X) -> (-dz, dx) = (0, +1) south (land); so (-nx, -nz) is seaward!
    const nz = dx;
    const rotY = Math.atan2(dx, dz);

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      // Leave Ferry Jetty ramp wide open!
      if (px > 120 && px < 170 && pz > -400 && pz < -325) continue;
      const jitter = ((i * 7 + s * 13) % 10) * 0.1 - 0.5;
      pushInst(
        boulderItems,
        px - nx * (1.2 + jitter),
        0.15 + Math.abs(jitter) * 0.35,
        pz - nz * (1.2 + jitter),
        1.8 + Math.abs(jitter) * 1.4,
        1.0 + Math.abs(jitter) * 0.6,
        1.7 + Math.abs(jitter) * 1.2,
        rotY + jitter,
      );
      if (s < steps) {
        const mx = ax + (bx - ax) * ((s + 0.5) / steps);
        const mz = az + (bz - az) * ((s + 0.5) / steps);
        if (mx > 120 && mx < 170 && mz > -400 && mz < -325) continue;
        // Low sea-wall kerb coping
        pushInst(wallRailItems, mx, 0.38, mz, 0.85, 0.72, len / steps + 0.3, rotY);
      }
      if (s % 4 === 0 && px < 280 && px > -420) {
        pushInst(wallPostItems, px, 0.88, pz, 0.42, 0.4, 0.42, rotY);
      }
    }
  }

  const boulderGeo = new THREE.DodecahedronGeometry(1.1, 0);
  wf.add(makeInst(boulderGeo, materials.graniteSeawall, boulderItems, { receiveShadow: true }));
  wf.add(makeInst(new THREE.BoxGeometry(1, 1, 1), materials.graniteSeawall, wallRailItems, { receiveShadow: true }));
  wf.add(makeInst(new THREE.BoxGeometry(1, 1, 1), materials.laterite, wallPostItems));

  // Victorian lamps & benches along LANDMARKS.beachWalkway
  for (let i = 0; i < promWalk.length - 1; i++) {
    const [ax, az] = promWalk[i];
    const [bx, bz] = promWalk[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len;
    const dz = (bz - az) / len;
    const rotY = Math.atan2(dx, dz);
    for (let d = 12; d < len - 6; d += 26) {
      const px = ax + dx * d;
      const pz = az + dz * d;
      pushInst(lampPoles, px, 2.35, pz);
      pushInst(lampGlobes, px, 4.95, pz);
    }
    for (let d = 24; d < len - 12; d += 34) {
      const px = ax + dx * d - dz * 1.9;
      const pz = az + dz * d + dx * 1.9;
      if (roads.blocked([[px - 1, pz], [px, pz - 1], [px + 1, pz], [px, pz + 1]])) continue;
      pushInst(benches, px, 0.42, pz, 2.1, 0.48, 0.65, rotY);
    }
  }

  // =========================================================================
  // 4. VASCO DA GAMA SQUARE & FISH STALLS (keep CN start -55,-268 clear!)
  // =========================================================================
  const vs = LANDMARKS.vascoSquare;
  const vsDeck = new THREE.Mesh(new THREE.PlaneGeometry(vs.w, vs.d), materials.cobble);
  vsDeck.rotation.x = -Math.PI / 2;
  vsDeck.position.set(vs.x, 0.045, vs.z);
  vsDeck.receiveShadow = true;
  wf.add(vsDeck);

  // Heritage bilingual Vasco da Gama Square plaque (safely south-east corner)
  const vsSignTex = makeSignTexture({
    lines: ['VASCO DA GAMA SQUARE', 'വാസ്കോഡ ഗാമ സ്ക്വയർ · FORT KOCHI'],
    bg: '#1c3d52',
    fg: '#fef3c7',
    accent: '#c99c3b',
    width: 768,
    height: 192,
  });
  const vsSignMat = new THREE.MeshStandardMaterial({
    map: vsSignTex,
    emissiveMap: vsSignTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.2,
    roughness: 0.45,
  });
  if (lights) lights.add(vsSignMat, 1.1, 'street');
  const vsSign = new THREE.Group();
  vsSign.position.set(-22, 0, -238);
  const vsBase = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.2, 0.8), materials.laterite);
  vsBase.position.y = 0.6;
  vsSign.add(vsBase);
  const vsBoard = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.35, 0.2), vsSignMat);
  vsBoard.position.y = 1.9;
  vsSign.add(vsBoard);
  wf.add(vsSign);
  registerBox(-25, -19, -239, -237);

  // Open timber fresh-fish stalls on west flank of Vasco Square
  const stallCanopyMats = [
    new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.7 }),
    new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.7 }),
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 }),
  ];
  const stallSpots = [[-102, -262], [-90, -264], [-78, -266]];
  stallSpots.forEach(([sx, sz], i) => {
    const sg = new THREE.Group();
    sg.position.set(sx, 0.04, sz);
    const table = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.9, 1.8), materials.teak);
    table.position.y = 0.45;
    sg.add(table);
    // White ice tray on table
    const ice = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.16, 1.3), materials.churchWhitewash);
    ice.position.y = 0.96;
    sg.add(ice);
    for (const ox of [-2.0, 2.0]) {
      for (const oz of [-0.8, 0.8]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.5, 0.1), materials.teak);
        post.position.set(ox, 1.25, oz);
        sg.add(post);
      }
    }
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.14, 2.6), stallCanopyMats[i % stallCanopyMats.length]);
    canopy.position.y = 2.55;
    canopy.rotation.x = -0.14;
    canopy.castShadow = true;
    sg.add(canopy);
    wf.add(sg);
    registerBox(sx - 2.3, sx + 2.3, sz - 1.1, sz + 1.1);
  });

  // =========================================================================
  // 5. 13 ICONIC ANIMATED CHINESE FISHING NETS (Cheena Vala)
  // =========================================================================
  const netPivots = [];
  const netStoneMat = new THREE.MeshStandardMaterial({ color: 0x3b3834, roughness: 0.95 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x6e5438, roughness: 0.92 });
  const netLanternMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d0,
    emissive: 0xffc668,
    emissiveIntensity: 0.2,
    roughness: 0.3,
  });
  if (lights) lights.add(netLanternMat, 1.9, 'warm');

  for (let idx = 0; idx < LANDMARKS.chineseNets.length; idx++) {
    const net = LANDMARKS.chineseNets[idx];
    const root = new THREE.Group();
    root.position.set(net.x, 0.04, net.z);
    root.rotation.y = net.yaw; // Local +Z extends seaward!

    // Wooden operator catwalk extending from seawall onto timber pilings over water
    const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.26, 9.5), materials.teak);
    deck.position.set(0, 1.45, 2.6);
    deck.castShadow = true;
    deck.receiveShadow = true;
    root.add(deck);
    for (const ox of [-1.4, 1.4]) {
      for (const oz of [0.2, 3.8, 6.8]) {
        const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 2.6, 6), materials.teak);
        pile.position.set(ox, 0.35, oz);
        root.add(pile);
      }
    }

    // Crossed teak A-frame pivot cradle supporting the main cantilevered fulcrum
    for (const ox of [-1.6, 1.6]) {
      const frontLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 5.2, 6), materials.teak);
      frontLeg.position.set(ox, 3.55, 3.6);
      frontLeg.rotation.x = 0.22;
      root.add(frontLeg);
      const backLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 5.2, 6), materials.teak);
      backLeg.position.set(ox, 3.55, 1.5);
      backLeg.rotation.x = -0.22;
      root.add(backLeg);
    }
    const fulcrumBar = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3.8, 6), materials.teak);
    fulcrumBar.rotation.z = Math.PI / 2;
    fulcrumBar.position.set(0, 5.85, 2.55);
    root.add(fulcrumBar);

    // Animated pivoting balance boom + bamboo spreader ribs + sagging net + counterweight stones!
    const pivot = new THREE.Group();
    pivot.position.set(0, 5.85, 2.55);

    // Main double-beam boom extending seaward (+Z) and counterweight shoreward (-Z)
    for (const ox of [-0.65, 0.65]) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 20.5, 6), materials.teak);
      beam.rotation.x = Math.PI / 2;
      beam.position.set(ox, 0.1, 2.4);
      beam.castShadow = true;
      pivot.add(beam);
    }
    // Cross tie braces along boom
    for (const bz of [-5.5, -2.0, 2.0, 6.0, 9.8]) {
      const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.8, 5), materials.teak);
      tie.rotation.z = Math.PI / 2;
      tie.position.set(0, 0.1, bz);
      pivot.add(tie);
    }

    // 5 Hanging granite counterweight stones suspended from the shoreward tail (-Z)
    for (let s = 0; s < 5; s++) {
      const ropeH = 2.6 + (s % 2) * 0.45;
      const sx = -0.9 + (s % 3) * 0.9;
      const sz = -6.8 - Math.floor(s / 3) * 0.9;
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, ropeH, 5), ropeMat);
      rope.position.set(sx, -ropeH / 2, sz);
      pivot.add(rope);
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), netStoneMat);
      stone.position.set(sx, -ropeH - 0.15, sz);
      pivot.add(stone);
    }

    // Towering seaward curved bamboo spreader frame (4 ribs forming the iconic umbrella claw)
    const hub = new THREE.Vector3(0, 0.1, 11.4);
    const spreaderCorners = [
      [-5.2, -5.0, 15.8],
      [5.2, -5.0, 15.8],
      [5.2, -5.0, 6.8],
      [-5.2, -5.0, 6.8],
    ];
    for (const [cx, cy, cz] of spreaderCorners) {
      const dx = cx - hub.x;
      const dy = cy - hub.y;
      const dz = cz - hub.z;
      const len = Math.hypot(dx, dy, dz);
      const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, len, 5), materials.teak);
      rib.position.set((hub.x + cx) / 2, (hub.y + cy) / 2, (hub.z + cz) / 2);
      const dir = new THREE.Vector3(dx, dy, dz).normalize();
      rib.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      pivot.add(rib);
    }
    // Wide sagging woven fishing net slung beneath spreader frame
    const netGeo = new THREE.PlaneGeometry(10.2, 8.8, 4, 4);
    netGeo.rotateX(-Math.PI / 2);
    const nPos = netGeo.attributes.position;
    for (let i = 0; i < nPos.count; i++) {
      const lx = nPos.getX(i) / 5.1;
      const lz = nPos.getZ(i) / 4.4;
      const sag = Math.max(0, 1 - (lx * lx + lz * lz) * 0.55) * 2.1;
      nPos.setY(i, -sag);
    }
    netGeo.computeVertexNormals();
    const netMesh = new THREE.Mesh(netGeo, materials.fishingNet);
    netMesh.position.set(0, -4.95, 11.3);
    pivot.add(netMesh);

    root.add(pivot);
    netPivots.push(pivot);

    // Warm operator lantern perched on catwalk post
    const lPost = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.9, 5), materials.iron);
    lPost.position.set(1.45, 2.4, 2.8);
    root.add(lPost);
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 5), netLanternMat);
    lantern.position.set(1.45, 3.45, 2.8);
    root.add(lantern);

    wf.add(root);
  }

  // =========================================================================
  // 6. FORT EMMANUEL LATERITE RUINS & SEA BASTIONS
  // =========================================================================
  const fe = LANDMARKS.fortEmmanuel;
  const feGroup = new THREE.Group();
  feGroup.position.set(fe.x, 0.04, fe.z);
  wf.add(feGroup);

  // Inner courtyard mossy turf
  const feFloor = new THREE.Mesh(new THREE.PlaneGeometry(fe.w - 4, fe.d - 4), materials.grass);
  feFloor.rotation.x = -Math.PI / 2;
  feFloor.position.y = 0.03;
  feFloor.receiveShadow = true;
  feGroup.add(feFloor);

  const hw = fe.w / 2;
  const hd = fe.d / 2;
  // Thick laterite rampart walls (north & west seaward ruined walls + partial east/south with wide gate)
  const addFortWall = (x0, x1, z0, z1, h) => {
    const w = x1 - x0;
    const d = z1 - z0;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), materials.laterite);
    wall.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
    wall.castShadow = true;
    wall.receiveShadow = true;
    feGroup.add(wall);
    registerBox(fe.x + x0, fe.x + x1, fe.z + z0, fe.z + z1);
  };
  // North seaward wall
  addFortWall(-hw, hw, -hd, -hd + 3.2, 5.8);
  // West seaward wall
  addFortWall(-hw, -hw + 3.2, -hd + 3.2, hd, 5.2);
  // Ruined stepped east wall (leaving southern entrance open)
  addFortWall(hw - 3.0, hw, -hd + 3.2, -4, 4.4);
  addFortWall(hw - 3.0, hw, 8, 15, 3.2);
  // Partial south wall flanking Portuguese gate
  addFortWall(-hw + 3.2, -8, hd - 3.0, hd, 3.8);
  addFortWall(8, 18, hd - 3.0, hd, 3.4); // the south-east corner is open to the road that cuts across it

  // Corner circular sea bastion drums at NW and SW
  for (const [bx, bz, r, h] of [[-hw, -hd, 7.2, 6.5], [-hw, hd, 6.4, 5.6], [hw, -hd, 5.8, 5.2]]) {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r, h, 14), materials.laterite);
    drum.position.set(bx, h / 2, bz);
    drum.castShadow = true;
    drum.receiveShadow = true;
    feGroup.add(drum);
    registerOctagon(fe.x + bx, fe.z + bz, r);
  }

  // Ruined crenellations along top of north wall
  const crens = [];
  for (let ox = -hw + 5; ox < hw - 5; ox += 5.2) {
    if (Math.abs(ox) < 6) continue;
    pushInst(crens, fe.x + ox, 6.3, fe.z - hd + 1.6, 2.8, 1.1, 2.4);
  }
  wf.add(makeInst(new THREE.BoxGeometry(1, 1, 1), materials.laterite, crens, { castShadow: true }));

  // Historic Fort Emmanuel plaque
  const feTex = makeSignTexture({
    lines: ['FORT EMMANUEL · 1503', 'ഇമ്മാനുവൽ കോട്ട · HERITAGE RUIN'],
    bg: '#4b2f21',
    fg: '#fef3c7',
    accent: '#c99c3b',
    width: 640,
    height: 160,
  });
  const feSign = new THREE.Mesh(
    new THREE.BoxGeometry(4.2, 1.1, 0.2),
    new THREE.MeshStandardMaterial({ map: feTex, roughness: 0.55 }),
  );
  feSign.position.set(fe.x + 12, 1.8, fe.z + hd + 0.6);
  wf.add(feSign);

  // =========================================================================
  // 7. VYPEEN / RO-RO / WATER METRO FERRY JETTY
  // =========================================================================
  const fj = LANDMARKS.ferryJetty;
  const pierLen = fj.landZ - fj.pierEndZ; // 102m
  const pierZ = (fj.landZ + fj.pierEndZ) / 2;

  // Heavy concrete drive-on pier deck (completely unobstructed along center!)
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(fj.w, 1.1, pierLen), materials.graniteSeawall);
  pierDeck.position.set(fj.x, -0.35, pierZ); // top surface at y = +0.20 (smooth flush ramp!)
  pierDeck.receiveShadow = true;
  wf.add(pierDeck);

  // Smooth concrete approach ramp transitioning road level (0.05) -> pier deck (0.20)
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(fj.w - 4, 0.2, 12), materials.graniteSeawall);
  ramp.position.set(fj.x, 0.04, fj.landZ + 4);
  ramp.rotation.x = 0.015;
  ramp.receiveShadow = true;
  wf.add(ramp);

  // Marine concrete pilings under pier
  const pilings = [];
  for (const ox of [-fj.w / 2 + 2.5, -fj.w / 6, fj.w / 6, fj.w / 2 - 2.5]) {
    for (let pz = fj.pierEndZ + 5; pz < fj.landZ - 4; pz += 14) {
      pushInst(pilings, fj.x + ox, -1.6, pz);
    }
  }
  wf.add(makeInst(new THREE.CylinderGeometry(0.48, 0.54, 3.0, 8), materials.graniteSeawall, pilings));

  // Blue-teal Water Metro / Ro-Ro terminal pavilion perched on EAST flank (keeps x=132..154 open!)
  const pavX = fj.x + 15.5;
  const pavZ = pierZ + 8;
  const pavW = 9.0;
  const pavD = 38;
  const pavBase = new THREE.Mesh(new THREE.BoxGeometry(pavW, 4.2, pavD), materials.ferryTeal);
  pavBase.position.set(pavX, 2.3, pavZ);
  pavBase.castShadow = true;
  pavBase.receiveShadow = true;
  wf.add(pavBase);
  const pavGlass = new THREE.Mesh(new THREE.BoxGeometry(pavW + 0.14, 2.2, pavD - 4), materials.glass);
  pavGlass.position.set(pavX, 2.6, pavZ);
  wf.add(pavGlass);
  const pavRoof = new THREE.Mesh(new THREE.BoxGeometry(pavW + 3.2, 0.6, pavD + 5), materials.cream);
  pavRoof.position.set(pavX - 0.8, 4.75, pavZ);
  pavRoof.castShadow = true;
  wf.add(pavRoof);
  registerBox(pavX - pavW / 2, pavX + pavW / 2, pavZ - pavD / 2, pavZ + pavD / 2);

  // Bilingual ferry jetty sign gantry spanning cleanly above the drive-on lane (y=6.2m!)
  const ferrySignTex = makeSignTexture({
    lines: ['FORT KOCHI – VYPEEN FERRY  ·  WATER METRO', 'ഫോർട്ട് കൊച്ചി – വൈപ്പിൻ ഫെറി'],
    bg: '#0e7490',
    fg: '#ffffff',
    accent: '#facc15',
    width: 1024,
    height: 192,
  });
  const ferrySignMat = new THREE.MeshStandardMaterial({
    map: ferrySignTex,
    emissiveMap: ferrySignTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });
  if (lights) lights.add(ferrySignMat, 1.35, 'street');
  const gLegL = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7.0, 0.6), materials.iron);
  gLegL.position.set(fj.x - 12, 3.5, fj.landZ - 4);
  const gLegR = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7.0, 0.6), materials.iron);
  gLegR.position.set(fj.x + 12, 3.5, fj.landZ - 4);
  const gBoard = new THREE.Mesh(new THREE.BoxGeometry(24, 2.2, 0.5), ferrySignMat);
  gBoard.position.set(fj.x, 6.4, fj.landZ - 4);
  wf.add(gLegL, gLegR, gBoard);

  // West pier edge bollards & black rubber fender tires
  const bollards = [];
  const fenders = [];
  for (let pz = fj.pierEndZ + 4; pz <= fj.landZ - 8; pz += 11) {
    pushInst(bollards, fj.x - fj.w / 2 + 1.2, 0.55, pz);
    pushInst(fenders, fj.x - fj.w / 2 - 0.15, -0.15, pz + 3.5, 1, 1, 1, Math.PI / 2);
  }
  wf.add(makeInst(new THREE.CylinderGeometry(0.24, 0.28, 0.72, 8), materials.iron, bollards));
  wf.add(makeInst(new THREE.TorusGeometry(0.55, 0.22, 6, 12), materials.iron, fenders));

  // Folding steel Ro-Ro boarding ramp at pier head
  const roroRamp = new THREE.Mesh(new THREE.BoxGeometry(11, 0.35, 8.5), materials.iron);
  roroRamp.position.set(fj.x - 3, 0.08, fj.pierEndZ - 3.6);
  roroRamp.rotation.x = 0.06;
  wf.add(roroRamp);

  // Pulsing green harbour beacon at pier tip
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x22c55e,
    emissiveIntensity: 1.0,
    roughness: 0.2,
  });
  if (lights) lights.add(beaconMat, 2.4, 'beacon');
  const bPole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 4.6, 8), materials.iron);
  bPole.position.set(fj.x - fj.w / 2 + 1.8, 2.5, fj.pierEndZ + 1.5);
  const bHead = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), beaconMat);
  bHead.position.set(fj.x - fj.w / 2 + 1.8, 5.0, fj.pierEndZ + 1.5);
  wf.add(bPole, bHead);

  // =========================================================================
  // 8. VICTORIAN STREETLAMPS, BENCHES & LEANING COCONUT PALMS
  // =========================================================================
  const lampGlobeMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e2,
    emissive: 0xffd078,
    emissiveIntensity: 0.18,
    roughness: 0.2,
  });
  if (lights) lights.add(lampGlobeMat, 2.1, 'street');
  wf.add(makeInst(new THREE.CylinderGeometry(0.08, 0.14, 4.6, 6), materials.iron, lampPoles, { castShadow: true }));
  wf.add(makeInst(new THREE.SphereGeometry(0.3, 8, 6), lampGlobeMat, lampGlobes));
  wf.add(makeInst(new THREE.BoxGeometry(1, 1, 1), materials.teak, benches, { castShadow: true }));

  // Leaning beachfront & promenade coconut palms (instanced + breeze sway uniform)
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x6f553c, roughness: 0.92 });
  const palmLeafMat = createBreezePalmMaterial(0x2f6a30);
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 1, 7);
  trunkGeo.translate(0, 0.5, 0);
  const frondGeo = new THREE.ConeGeometry(1.15, 4.2, 4);
  frondGeo.scale(1, 1, 0.25);
  frondGeo.translate(0, 2.1, 0);

  const trunks = [];
  const fronds = [];
  const palmCoords = [];
  // Beach edge palms
  for (let z = -150; z <= 120; z += 22) {
    palmCoords.push([-322 - ((Math.abs(z) * 7) % 16), z, 0.14]);
  }
  // Vasco Square & promenade backing palms
  for (const [px, pz] of [[-120, -242], [-108, -238], [-15, -248], [12, -270], [48, -285], [82, -290], [-200, -220], [-290, -172]]) {
    palmCoords.push([px, pz, 0.1]);
  }
  for (let i = 0; i < palmCoords.length; i++) {
    const [px, pz, lean] = palmCoords[i];
    const h = 10 + (i % 5) * 1.4;
    const yaw = (i * 1.7) % (Math.PI * 2);
    const rotZ = Math.sin(yaw) * lean;
    const rotX = Math.cos(yaw) * lean;
    pushInst(trunks, px, 0.02, pz, 1, h, 1, yaw, rotX, rotZ);
    const topX = px + Math.sin(rotZ) * h * 0.65;
    const topZ = pz - Math.sin(rotX) * h * 0.65;
    for (let f = 0; f < 6; f++) {
      const fy = (f / 6) * Math.PI * 2 + yaw;
      pushInst(fronds, topX, h - 0.1, topZ, 1, 1, 1, fy, 1.15 + (f % 2) * 0.18, 0);
    }
  }
  wf.add(makeInst(trunkGeo, palmTrunkMat, trunks, { castShadow: true }));
  wf.add(makeInst(frondGeo, palmLeafMat, fronds, { castShadow: true }));

  // =========================================================================
  // 9. ANIMATION UPDATE (zero per-frame allocations!)
  // =========================================================================
  function update(t = 0, _dt = 0, lightState = null) {
    const night = typeof lightState === 'number' ? lightState : (lightState?.night ?? 0);
    const sunset = lightState?.sunset ?? Math.max(0, 1 - Math.abs(night - 0.45) * 2.2);

    // Subtle Arabian Sea swell & drift
    if (waterMat.map) {
      waterMat.map.offset.x = (t * 0.014) % 1;
      waterMat.map.offset.y = (t * 0.008) % 1;
    }
    // Gentle shoreline foam breathing
    foamMat.opacity = 0.28 + Math.sin(t * 1.35) * 0.12;
    shimmerMat.opacity = Math.max(0, sunset * 0.34);

    // Iconic Cheena Vala dipping rhythm (out of phase across all 13 nets)
    for (let i = 0; i < netPivots.length; i++) {
      netPivots[i].rotation.x = Math.sin(t * 0.36 + i * 0.85) * 0.22 + 0.08;
    }

    // Palm breeze shader clock
    palmLeafMat.userData.uTime.value = t;

    // Harbour pier beacon slow green blink
    beaconMat.emissiveIntensity = (0.5 + night * 2.2) * (Math.sin(t * 2.2) > 0 ? 1 : 0.22);
  }

  return { update };
}

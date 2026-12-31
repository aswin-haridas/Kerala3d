/**
 * Cochin International Airport (CIAL / COK) — Landside Environment.
 *
 * Builds:
 * 1. World's first 100% solar-powered airport solar farms (NE & West arrays,
 *    split cleanly around cargoRoad, A-frame racks, fences, inverter cabins,
 *    and bilingual monument signage).
 * 2. Divided palm-lined Approach Boulevard connecting real OSM Airport Road,
 *    iconic CIAL Welcome Arch / Entry Canopy (Kerala terracotta accents +
 *    sweeping steel arch + bilingual signage), OSM roundabouts, and green
 *    overhead highway directional gantries.
 * 3. Terminal 3 & Terminal 1 forecourts, curb drop-off lanes, zebra crossings,
 *    taxi/auto/KSRTC bus shelters, entrance roundabouts with animated Kerala
 *    lotus fountain centerpieces, split surface parking lots with solar
 *    carport canopies & varied instanced Kerala vehicles, and surrounding
 *    tropical greenery blending into Nedumbassery.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  AIRPORT_ANGLE,
  APPROACH_ROAD,
  FIRE_STATION,
  FORECOURT,
  PARKING_LOT,
  SOLAR_FARM,
  TERMINAL_1,
  TERMINAL_3,
  CARGO,
  HANGAR,
  ATC_TOWER,
  localBoxToCollider,
} from './layout.js';
import { makeSignTexture } from './materials.js';

// Deterministic PRNG (mulberry32) so layout & scatter stay reproducible.
function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeSimpleTex(w, h, draw, { repeatX = 1, repeatY = 1, srgb = true } = {}) {
  const c = makeCanvas(w, h);
  if (!c) {
    const tex = new THREE.DataTexture(new Uint8Array([160, 160, 160, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createInstanced(geo, mat, matrices, { colors = null, castShadow = false, receiveShadow = true } = {}) {
  if (!matrices.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
  for (let i = 0; i < matrices.length; i++) {
    mesh.setMatrixAt(i, matrices[i]);
    if (colors) mesh.setColorAt(i, colors[i]);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (colors && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

function composeMat(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, target = new THREE.Matrix4()) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  return target.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
}

function rectFlatMesh(x0, x1, z0, z1, y, mat, { receiveShadow = true } = {}) {
  const w = x1 - x0;
  const d = z1 - z0;
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

function roadSegmentMesh(x0, z0, x1, z1, width, y, mat) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const angle = Math.atan2(dz, dx);
  const geo = new THREE.PlaneGeometry(len, width);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  mesh.rotation.y = -angle;
  mesh.receiveShadow = true;
  return mesh;
}

function discFlatMesh(cx, cz, radius, y, mat, segments = 48) {
  const geo = new THREE.CircleGeometry(radius, segments);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(cx, y, cz);
  mesh.receiveShadow = true;
  return mesh;
}

function ringFlatMesh(cx, cz, innerR, outerR, y, mat, segments = 64) {
  const geo = new THREE.RingGeometry(innerR, outerR, segments);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(cx, y, cz);
  mesh.receiveShadow = true;
  return mesh;
}

function addStripedKerbRing(parent, cx, cz, radius, height, thickness, matY, matK, segments = 40) {
  const segLen = (2 * Math.PI * radius) / segments;
  const geo = new THREE.BoxGeometry(segLen * 1.03, height, thickness);
  const yellowMats = [];
  const darkMats = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const x = cx + Math.cos(a) * radius;
    const z = cz + Math.sin(a) * radius;
    const m = composeMat(x, height / 2 + 0.04, z, 0, -a + Math.PI / 2, 0);
    if (i % 2 === 0) yellowMats.push(m);
    else darkMats.push(m);
  }
  const my = createInstanced(geo, matY, yellowMats, { castShadow: false, receiveShadow: true });
  const mk = createInstanced(geo, matK, darkMats, { castShadow: false, receiveShadow: true });
  if (my) parent.add(my);
  if (mk) parent.add(mk);
}

function addKerbLine(parent, x0, z0, x1, z1, height, thickness, matY, matK, step = 2.4) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.5) return;
  const count = Math.max(1, Math.round(len / step));
  const segLen = len / count;
  const yaw = -Math.atan2(dz, dx);
  const geo = new THREE.BoxGeometry(segLen * 1.01, height, thickness);
  const yMats = [];
  const kMats = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const m = composeMat(x0 + dx * t, height / 2 + 0.04, z0 + dz * t, 0, yaw, 0);
    if (i % 2 === 0) yMats.push(m);
    else kMats.push(m);
  }
  const my = createInstanced(geo, matY, yMats);
  const mk = createInstanced(geo, matK, kMats);
  if (my) parent.add(my);
  if (mk) parent.add(mk);
}

// Reusable point-in-rect helper for clearance checks.
const inRect = (x, z, r, pad = 0) => (
  x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad
);

// Build coconut & royal palm geometries styled after src/zones/trees/coconut-palm.js.
function buildCoconutPalmGeometries() {
  const trunk = mergeGeometries([
    new THREE.CylinderGeometry(0.14, 0.28, 3.8, 7).translate(0.08, 1.8, 0.02),
    new THREE.CylinderGeometry(0.12, 0.14, 3.9, 7).rotateZ(-0.08).translate(0.32, 5.5, 0.08),
    new THREE.CylinderGeometry(0.11, 0.12, 3.6, 7).rotateZ(-0.1).translate(0.68, 9.0, 0.14),
    new THREE.CylinderGeometry(0.16, 0.13, 0.7, 7).translate(0.84, 10.9, 0.18),
  ]);
  const top = [0.84, 11.15, 0.18];
  const fronds = [];
  const rand = mulberry32(419);
  for (let i = 0; i < 12; i++) {
    const tier = i < 4 ? 0 : i < 9 ? 1 : 2;
    const len = tier === 0 ? 3.8 : tier === 1 ? 4.8 : 4.2;
    const w = tier === 1 ? 1.35 : 1.18;
    const lift = tier === 0 ? 1.12 : tier === 1 ? 0.56 : 0.08;
    const droop = tier === 0 ? 1.0 : tier === 1 ? 1.48 : 1.7;
    const yaw = (i * 2.39996 + (rand() - 0.5) * 0.2) % (Math.PI * 2);
    const g = new THREE.PlaneGeometry(w, len, 2, 4).translate(0, len / 2, 0);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const t = pos.getY(v) / len;
      const x = pos.getX(v);
      const a = lift - t * droop;
      const arcY = Math.sin((lift + a) * 0.5) * t * len;
      const arcZ = Math.cos((lift + a) * 0.5) * t * len;
      const fold = Math.abs(x) * (0.4 + t * 0.2);
      pos.setXYZ(v, x, arcY - fold, arcZ);
    }
    g.computeVertexNormals();
    g.rotateY(yaw).translate(top[0], top[1], top[2]);
    fronds.push(g);
  }
  const crown = mergeGeometries(fronds);
  return { trunk, crown, top };
}

function buildRoyalPalmGeometries() {
  const trunk = mergeGeometries([
    new THREE.CylinderGeometry(0.24, 0.34, 4.2, 8).translate(0, 2.1, 0),
    new THREE.CylinderGeometry(0.20, 0.25, 5.8, 8).translate(0, 7.0, 0),
    new THREE.CylinderGeometry(0.18, 0.21, 1.5, 8).translate(0, 10.6, 0), // smooth green crownshaft height
  ]);
  const topY = 11.2;
  const fronds = [];
  for (let i = 0; i < 11; i++) {
    const tier = i < 4 ? 0 : 1;
    const len = tier === 0 ? 3.4 : 4.1;
    const lift = tier === 0 ? 0.95 : 0.34;
    const droop = tier === 0 ? 0.92 : 1.32;
    const yaw = (i * 2.39996) % (Math.PI * 2);
    const g = new THREE.PlaneGeometry(1.18, len, 2, 4).translate(0, len / 2, 0);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const t = pos.getY(v) / len;
      const x = pos.getX(v);
      const a = lift - t * droop;
      pos.setXYZ(v, x, Math.sin((lift + a) * 0.5) * t * len - Math.abs(x) * 0.34, Math.cos((lift + a) * 0.5) * t * len);
    }
    g.computeVertexNormals();
    g.rotateY(yaw).translate(0, topY, 0);
    fronds.push(g);
  }
  const crown = mergeGeometries(fronds);
  return { trunk, crown };
}

function makeSwayingFrondMaterial(uTime, colorHex = 0x4f7d32) {
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.78,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float dist = length(position.xz);
        #ifdef USE_INSTANCING
          vec4 root = instanceMatrix[3];
        #else
          vec4 root = modelMatrix[3];
        #endif
        float phase = root.x * 0.09 + root.z * 0.11;
        float sway = (sin(uTime * 1.15 + phase + dist * 0.4) + 0.28 * sin(uTime * 2.7 + phase * 1.6)) * 0.055 * dist;
        transformed.x += sway;
        transformed.z += sway * 0.42;
        transformed.y += cos(uTime * 1.5 + phase + dist * 0.5) * 0.02 * dist;`);
  };
  mat.customProgramCacheKey = () => `cialPalmSway:${colorHex}`;
  return mat;
}

// Low-poly crisp Kerala vehicle geometries (local +X forward, bottom at y = 0).
function buildCarGeometry({ len, width, bodyH, cabLen, cabH, cabOffX }) {
  const parts = [];
  const lower = new THREE.BoxGeometry(len, bodyH, width).translate(0, 0.34 + bodyH / 2, 0);
  const cabin = new THREE.BoxGeometry(cabLen, cabH, width * 0.88).translate(cabOffX, 0.34 + bodyH + cabH / 2 - 0.04, 0);
  parts.push(lower, cabin);
  return mergeGeometries(parts);
}

function buildCarGlassGeometry({ cabLen, cabH, bodyH, width, cabOffX }) {
  return new THREE.BoxGeometry(cabLen * 1.015, cabH * 0.7, width * 0.905)
    .translate(cabOffX, 0.34 + bodyH + cabH * 0.46, 0);
}

function buildWheelCluster(wheelX, wheelZ, radius = 0.34, width = 0.22) {
  const geo = new THREE.CylinderGeometry(radius, radius, width, 8);
  geo.rotateX(Math.PI / 2);
  return mergeGeometries([
    geo.clone().translate(wheelX, radius, wheelZ),
    geo.clone().translate(wheelX, radius, -wheelZ),
    geo.clone().translate(-wheelX, radius, wheelZ),
    geo.clone().translate(-wheelX, radius, -wheelZ),
  ]);
}

function buildAutoBodyGeometry() {
  return mergeGeometries([
    new THREE.BoxGeometry(2.55, 0.62, 1.32).translate(0, 0.52, 0), // lower tub
    new THREE.BoxGeometry(0.62, 0.78, 1.24).translate(0.92, 1.18, 0), // front shield
  ]);
}

function buildAutoCanopyGeometry() {
  return mergeGeometries([
    new THREE.BoxGeometry(2.25, 0.22, 1.34).translate(-0.18, 1.66, 0),
    new THREE.BoxGeometry(1.5, 0.84, 1.26).translate(-0.55, 1.2, 0),
  ]);
}

function buildBusBodyGeometry() {
  return new THREE.BoxGeometry(10.8, 2.35, 2.52).translate(0, 0.48 + 1.175, 0);
}

function buildBusStripeGeometry() {
  return new THREE.BoxGeometry(10.84, 0.56, 2.55).translate(0, 1.15, 0);
}

function buildBusGlassGeometry() {
  return new THREE.BoxGeometry(10.4, 0.86, 2.56).translate(0.05, 2.08, 0);
}

function buildSolarGravelMat() {
  const tex = makeSimpleTex(256, 256, (ctx, w, h) => {
    const r = mulberry32(909);
    ctx.fillStyle = '#5c6654';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 6500; i++) {
      const v = 90 + Math.round((r() - 0.5) * 44);
      ctx.fillStyle = `rgba(${v},${v + 2},${v - 4},0.55)`;
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
    ctx.fillStyle = 'rgba(72,98,52,0.22)';
    for (let y = 0; y < h; y += 32) ctx.fillRect(0, y, w, 12);
  }, { repeatX: 12, repeatY: 6 });
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0.0 });
}

function buildDarkKerbMat() {
  return new THREE.MeshStandardMaterial({ color: 0x222528, roughness: 0.85 });
}

function buildBougainvilleaMat(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.0 });
}

// Evaluate spine polyline & tangent at a given parametric distance or segment.
function sampleSpinePoint(spine, segIdx, t) {
  const [x0, z0] = spine[segIdx];
  const [x1, z1] = spine[segIdx + 1];
  return {
    x: x0 + (x1 - x0) * t,
    z: z0 + (z1 - z0) * t,
    dx: x1 - x0,
    dz: z1 - z0,
    len: Math.hypot(x1 - x0, z1 - z0),
  };
}

export function buildLandside({ group, addCollider, materials, lights, toWorld, localAngle = AIRPORT_ANGLE }) {
  const landside = new THREE.Group();
  landside.name = 'CIAL_Landside';
  group.add(landside);

  const registerBox = (x0, x1, z0, z1, extraRot = 0) => {
    if (!addCollider) return;
    if (localAngle === AIRPORT_ANGLE) {
      addCollider(localBoxToCollider({ x0, x1, z0, z1 }, extraRot));
      return;
    }
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const w = toWorld ? toWorld(cx, cz) : { x: cx, z: cz };
    addCollider({ x: w.x, z: w.z, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2, r: -localAngle + extraRot });
  };

  const registerCylinder = (lx, lz, radius) => {
    if (radius <= 2) {
      registerBox(lx - radius, lx + radius, lz - radius, lz + radius, 0);
      return;
    }
    // Inscribed octagon from two squares (max corner reach 0.99 * radius, never pokes into circular carriageways)
    const h = radius * 0.7;
    registerBox(lx - h, lx + h, lz - h, lz + h, 0);
    registerBox(lx - h, lx + h, lz - h, lz + h, Math.PI / 4);
  };

  const uTime = { value: 0 };
  const rand = mulberry32(202509);

  // Shared materials for landside accents
  const darkKerbMat = buildDarkKerbMat();
  const solarGravelMat = buildSolarGravelMat();
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0x6f7982, roughness: 0.45, metalness: 0.65 });
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xc2c8ce, roughness: 0.25, metalness: 0.85 });
  const trunkCoconutMat = new THREE.MeshStandardMaterial({ color: 0x8a7d6d, roughness: 0.94 });
  const trunkRoyalMat = new THREE.MeshStandardMaterial({ color: 0x9b9a94, roughness: 0.86 });
  const crownCoconutMat = makeSwayingFrondMaterial(uTime, 0x558432);
  const crownRoyalMat = makeSwayingFrondMaterial(uTime, 0x3f7531);
  const shadeCanopyMat = makeSwayingFrondMaterial(uTime, 0x36662c);
  const bougMagenta = buildBougainvilleaMat(0xc42274);
  const bougCoral = buildBougainvilleaMat(0xd94b38);
  const shrubGreen = buildBougainvilleaMat(0x2f5f28);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.92 });
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x826242, roughness: 0.78 });
  const concreteCurbMat = new THREE.MeshStandardMaterial({ color: 0xc2beb6, roughness: 0.86 });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1b8cb8,
    roughness: 0.08,
    metalness: 0.35,
    transparent: true,
    opacity: 0.92,
  });
  const fountainJetMat = new THREE.MeshStandardMaterial({
    color: 0xdff6ff,
    emissive: 0x5ec8f0,
    emissiveIntensity: 0.35,
    roughness: 0.12,
    transparent: true,
    opacity: 0.72,
  });
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e6,
    emissive: 0xffd58a,
    emissiveIntensity: 0.3,
    roughness: 0.25,
  });
  const inverterLedMat = new THREE.MeshStandardMaterial({
    color: 0x22ff88,
    emissive: 0x16dd72,
    emissiveIntensity: 0.65,
    roughness: 0.2,
  });
  const signGlowMatProps = (tex) => new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: 0xffffff,
    emissiveIntensity: 0.28,
    roughness: 0.38,
    metalness: 0.08,
  });
  const uplightMat = new THREE.MeshStandardMaterial({
    color: 0xfff0c8,
    emissive: 0xffc864,
    emissiveIntensity: 0.35,
    roughness: 0.25,
  });
  const lotusPetalMat = new THREE.MeshStandardMaterial({
    color: 0xf4eee0,
    roughness: 0.38,
    metalness: 0.08,
  });

  if (lights) {
    lights.add(lampHeadMat, 2.4, 'road');
    lights.add(uplightMat, 2.1, 'fountain');
    lights.add(fountainJetMat, 0.9, 'fountain');
  }

  // Ground lawns under landside sectors (y = 0.0, cleanly below paving & roads).
  const landsideLawns = [
    [-1160, -680, -700, -372], // West solar farm lawn
    [-680, 300, -875, -515],   // Central forecourt / parking / boulevard lawn
    [260, 960, -860, -525],    // NE solar & cargo verge lawn
    [-1050, -670, -875, -750], // Entry corridor verge
  ];
  for (const [x0, x1, z0, z1] of landsideLawns) {
    landside.add(rectFlatMesh(x0, x1, z0, z1, 0.0, materials.grassAirside));
  }

  // Helper collector arrays for global instanced greenery & lighting
  const cocoMats = [];
  const royalMats = [];
  const shadeMats = [];
  const bougMagMats = [];
  const bougCorMats = [];
  const shrubMats = [];
  const poleMats = [];
  const armMats = [];
  const lampMats = [];
  const bollardMats = [];

  const isBlockedForTree = (x, z, pad = 4) => {
    if (inRect(x, z, { x0: -1830, x1: 1830, z0: -380, z1: 120 }, pad)) return true; // Airside
    if (inRect(x, z, TERMINAL_3, pad + 6)) return true;
    if (inRect(x, z, TERMINAL_1, pad + 6)) return true;
    if (inRect(x, z, FORECOURT.t3Curb, pad)) return true;
    if (inRect(x, z, FORECOURT.t1Curb, pad)) return true;
    if (inRect(x, z, FORECOURT.plaza, pad)) return true;
    if (inRect(x, z, ATC_TOWER, pad + 8)) return true;
    if (inRect(x, z, CARGO, pad + 6)) return true;
    if (inRect(x, z, HANGAR, pad + 6)) return true;
    if (inRect(x, z, FIRE_STATION, pad + 6)) return true;
    if (inRect(x, z, SOLAR_FARM.northeast, pad)) return true;
    if (inRect(x, z, SOLAR_FARM.west, pad)) return true;
    if (inRect(x, z, PARKING_LOT.west, pad)) return true;
    if (inRect(x, z, PARKING_LOT.east, pad)) return true;
    // Keep approach spine, connectors, cargoRoad clear
    if (Math.hypot(x - FORECOURT.roundabout.lx, z - FORECOURT.roundabout.lz) < FORECOURT.roundabout.outerRadius + pad) return true;
    if (Math.hypot(x - FORECOURT.t1Roundabout.lx, z - FORECOURT.t1Roundabout.lz) < FORECOURT.t1Roundabout.outerRadius + pad) return true;
    for (const rb of APPROACH_ROAD.osmRoundabouts) {
      if (Math.hypot(x - rb.lx, z - rb.lz) < rb.radius + 9 + pad) return true;
    }
    if (x >= -24 && x <= 4 && z >= -870 && z <= -540) return true; // centralBoulevard
    if (x >= -472 && x <= -448 && z >= -850 && z <= -550) return true; // t1Connector
    if (x >= 548 && x <= 572 && z >= -870 && z <= -515) return true; // cargoRoad
    if (z <= -770 && z >= -872 && x >= -1040 && x <= 585) return true; // main approach road envelope
    return false;
  };

  // =========================================================================
  // 1. SOLAR FARMS — World's First 100% Solar-Powered Airport
  // =========================================================================
  const solarGroup = new THREE.Group();
  solarGroup.name = 'CIAL_SolarFarms';
  landside.add(solarGroup);

  const panelW = 12.2;
  const panelD = 3.2;
  const panelTilt = 0.21; // ~12° tilted south (+Z) toward Kerala sun
  const panelY = 1.45;
  const tableGeo = new THREE.BoxGeometry(panelW, 0.08, panelD);
  const legGeo = new THREE.BoxGeometry(0.16, 1.9, 0.16);
  const railGeo = new THREE.BoxGeometry(panelW * 0.94, 0.1, 0.1);
  const braceGeo = new THREE.BoxGeometry(0.1, 0.1, 2.25);

  const solarPanelMats = [];
  const solarLegMats = [];
  const solarRailMats = [];
  const solarBraceMats = [];
  const fencePostMats = [];
  const fenceRailMats = [];

  // Transformer / Inverter Cabins tucked cleanly into open maintenance aisles (zero panel overlap)
  const inverterSpots = [
    [340, -694],
    [522, -694],
    [735, -694],
    [-780, -520],
    [-980, -520],
  ];

  const cargoRoadGap = { x0: 545, x1: 575 }; // Keep cargoRoad (x=560, w=14) completely unobstructed!

  const nearInverter = (x, z) => inverterSpots.some(([ix, iz]) => Math.abs(x - ix) < 9.5 && Math.abs(z - iz) < 6.0);

  const populateSolarBlock = (block, skipCargoRoad = false) => {
    const padX0 = block.x0;
    const padX1 = block.x1;
    if (skipCargoRoad && padX0 < cargoRoadGap.x1 && padX1 > cargoRoadGap.x0) {
      solarGroup.add(rectFlatMesh(padX0, cargoRoadGap.x0, block.z0, block.z1, 0.018, solarGravelMat));
      solarGroup.add(rectFlatMesh(cargoRoadGap.x1, padX1, block.z0, block.z1, 0.018, solarGravelMat));
    } else {
      solarGroup.add(rectFlatMesh(padX0, padX1, block.z0, block.z1, 0.018, solarGravelMat));
    }

    const rowStepZ = 7.6;
    const colStepX = panelW + 2.2;
    for (let z = block.z0 + 4.5; z <= block.z1 - 4.5; z += rowStepZ) {
      for (let x = block.x0 + panelW / 2 + 2; x <= block.x1 - panelW / 2 - 2; x += colStepX) {
        if (skipCargoRoad && x + panelW / 2 + 1.2 > cargoRoadGap.x0 && x - panelW / 2 - 1.2 < cargoRoadGap.x1) continue;
        if (nearInverter(x, z)) continue;
        // Tilted monocrystalline panel facing south (+Z)
        solarPanelMats.push(composeMat(x, panelY, z, panelTilt, 0, 0));
        // Rear & front galvanized steel A-frame legs anchored firmly into ground
        for (const ox of [-panelW * 0.36, 0, panelW * 0.36]) {
          solarLegMats.push(composeMat(x + ox, 0.85, z - 0.82, 0, 0, 0, 1, 0.92, 1));
          solarLegMats.push(composeMat(x + ox, 0.56, z + 0.82, 0, 0, 0, 1, 0.62, 1));
          solarBraceMats.push(composeMat(x + ox, 1.05, z, panelTilt, 0, 0));
        }
        solarRailMats.push(composeMat(x, panelY - 0.11, z - 0.62, 0, 0, 0));
        solarRailMats.push(composeMat(x, panelY - 0.11, z + 0.62, 0, 0, 0));
      }
    }
  };

  const addSolarFenceRect = (x0, x1, z0, z1, register = true) => {
    const postStep = 9.0;
    const addEdge = (ax, az, bx, bz) => {
      const len = Math.hypot(bx - ax, bz - az);
      const count = Math.max(2, Math.ceil(len / postStep) + 1);
      const yaw = -Math.atan2(bz - az, bx - ax);
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        fencePostMats.push(composeMat(ax + (bx - ax) * t, 1.15, az + (bz - az) * t));
      }
      fenceRailMats.push(composeMat((ax + bx) / 2, 1.95, (az + bz) / 2, 0, yaw, 0, len, 1, 1));
      fenceRailMats.push(composeMat((ax + bx) / 2, 0.95, (az + bz) / 2, 0, yaw, 0, len, 1, 1));
      if (register) {
        const rx0 = Math.min(ax, bx) - 0.3;
        const rx1 = Math.max(ax, bx) + 0.3;
        const rz0 = Math.min(az, bz) - 0.3;
        const rz1 = Math.max(az, bz) + 0.3;
        registerBox(rx0, rx1, rz0, rz1);
      }
    };
    addEdge(x0, z0, x1, z0);
    addEdge(x0, z1, x1, z1);
    addEdge(x0, z0, x0, z1);
    addEdge(x1, z0, x1, z1);
  };

  for (const b of SOLAR_FARM.northeast.blocks) populateSolarBlock(b, true);
  for (const b of SOLAR_FARM.west.blocks) populateSolarBlock(b, false);

  // Fence NE solar in two clean halves around cargoRoad so road stays 100% open!
  addSolarFenceRect(SOLAR_FARM.northeast.x0, cargoRoadGap.x0, SOLAR_FARM.northeast.z0, SOLAR_FARM.northeast.z1);
  addSolarFenceRect(cargoRoadGap.x1, SOLAR_FARM.northeast.x1, SOLAR_FARM.northeast.z0, SOLAR_FARM.northeast.z1);
  addSolarFenceRect(SOLAR_FARM.west.x0, SOLAR_FARM.west.x1, SOLAR_FARM.west.z0, SOLAR_FARM.west.z1);

  const solarPanelsMesh = createInstanced(tableGeo, materials.solarPanel, solarPanelMats, { castShadow: true, receiveShadow: true });
  const solarLegsMesh = createInstanced(legGeo, materials.steel, solarLegMats);
  const solarRailsMesh = createInstanced(railGeo, materials.steel, solarRailMats);
  const solarBracesMesh = createInstanced(braceGeo, materials.steel, solarBraceMats);
  const fencePostsMesh = createInstanced(new THREE.BoxGeometry(0.14, 2.3, 0.14), fenceMat, fencePostMats);
  const fenceRailsMesh = createInstanced(new THREE.BoxGeometry(1, 0.08, 0.08), fenceMat, fenceRailMats);
  [solarPanelsMesh, solarLegsMesh, solarRailsMesh, solarBracesMesh, fencePostsMesh, fenceRailsMesh].forEach((m) => {
    if (m) solarGroup.add(m);
  });

  // Render Transformer / Inverter Cabins in the maintenance aisles
  for (const [ix, iz] of inverterSpots) {
    const cabin = new THREE.Group();
    cabin.position.set(ix, 0, iz);
    const body = new THREE.Mesh(new THREE.BoxGeometry(8.6, 3.2, 4.4), materials.plasterWall);
    body.position.y = 1.6;
    body.castShadow = true;
    body.receiveShadow = true;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.35, 5.0), materials.cialBlue);
    roof.position.y = 3.35;
    const louver = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.4, 0.14), materials.darkSteel);
    louver.position.set(-1.6, 1.7, 2.24);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.2, 0.12), materials.steel);
    door.position.set(2.3, 1.1, 2.23);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.2, 0.15), inverterLedMat);
    led.position.set(2.3, 2.55, 2.26);
    cabin.add(body, roof, louver, door, led);
    solarGroup.add(cabin);
    registerBox(ix - 4.6, ix + 4.6, iz - 2.5, iz + 2.5);
  }

  // Iconic bilingual Solar Farm Monument Sign Boards
  const buildSolarMonument = (lx, lz, yaw) => {
    const mon = new THREE.Group();
    mon.position.set(lx, 0, lz);
    mon.rotation.y = yaw;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(17.5, 1.0, 2.2), materials.granitePlinth);
    plinth.position.y = 0.5;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    mon.add(plinth);

    for (const px of [-7.6, 7.6]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.65, 6.2, 0.9), materials.cialBlue);
      pylon.position.set(px, 3.6, 0);
      pylon.castShadow = true;
      mon.add(pylon);
    }

    const signTex = makeSignTexture({
      lines: [
        { text: 'COCHIN INTERNATIONAL AIRPORT', size: 46, color: '#fef08a' },
        { text: "WORLD'S FIRST SOLAR POWERED AIRPORT", size: 42, color: '#ffffff' },
        { text: 'ലോകത്തിലെ ആദ്യത്തെ സൗരോർജ്ജ വിമാനത്താവളം', size: 32, color: '#dbeafe' },
      ],
      bg: '#082952',
      accent: '#eab308',
      border: '#facc15',
      width: 1280,
      height: 320,
    });
    const signMat = signGlowMatProps(signTex);
    if (lights) lights.add(signMat, 1.15, 'sign');

    const board = new THREE.Mesh(new THREE.BoxGeometry(14.8, 3.8, 0.45), materials.darkSteel);
    board.position.y = 4.6;
    board.castShadow = true;
    mon.add(board);

    const faceF = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 3.5), signMat);
    faceF.position.set(0, 4.6, 0.24);
    const faceB = faceF.clone();
    faceB.rotation.y = Math.PI;
    faceB.position.z = -0.24;
    mon.add(faceF, faceB);

    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(12.0, 0.14, 0.22), uplightMat);
    lightBar.position.set(0, 1.08, 0.85);
    const lightBarB = lightBar.clone();
    lightBarB.position.z = -0.85;
    mon.add(lightBar, lightBarB);

    solarGroup.add(mon);
    registerBox(lx - 8.8, lx + 8.8, lz - 1.2, lz + 1.2, yaw);
  };

  buildSolarMonument(294, -695, -Math.PI / 2); // Outside NE fence facing T3 east parking & boulevard
  buildSolarMonument(-730, -700, Math.PI * 0.15); // Facing arriving cars past gate arch

  // =========================================================================
  // 2. APPROACH BOULEVARD, OSM ROUNDABOUTS, WELCOME GATE & GANTRIES
  // =========================================================================
  const roadGroup = new THREE.Group();
  roadGroup.name = 'CIAL_ApproachRoad';
  landside.add(roadGroup);

  const spine = APPROACH_ROAD.spine;
  const blvdW = APPROACH_ROAD.totalWidth; // 21 m

  // Pave spine approach road segments cleanly at y = 0.055
  for (let i = 0; i < spine.length - 1; i++) {
    const [x0, z0] = spine[i];
    const [x1, z1] = spine[i + 1];
    roadGroup.add(roadSegmentMesh(x0, z0, x1, z1, blvdW, 0.055, materials.asphalt));
    const len = Math.hypot(x1 - x0, z1 - z0);
    const dx = (x1 - x0) / len;
    const dz = (z1 - z0) / len;
    const nx = -dz;
    const nz = dx;

    // White shoulder lines
    for (const side of [-1, 1]) {
      const off = blvdW / 2 - 0.65;
      roadGroup.add(roadSegmentMesh(
        x0 + nx * side * off, z0 + nz * side * off,
        x1 + nx * side * off, z1 + nz * side * off,
        0.24, 0.078, materials.markingWhite,
      ));
    }

    // Raised grass/yellow-black kerb median between roundabouts & gate
    const startTrim = i === 0 ? 10 : 28;
    const endTrim = i === spine.length - 2 ? 12 : 28;
    if (len - startTrim - endTrim > 24) {
      const mx0 = x0 + dx * startTrim;
      const mz0 = z0 + dz * startTrim;
      const mx1 = x1 - dx * endTrim;
      const mz1 = z1 - dz * endTrim;
      const medianW = APPROACH_ROAD.medianWidth;
      // Split median around the gate arch at index 1->2? Stop median nicely before gate arch.
      const isBeforeGate = i === 1;
      const isAfterGate = i === 2;
      const a0 = isAfterGate ? 24 : 0;
      const a1 = isBeforeGate ? 24 : 0;
      const sx = mx0 + dx * a0;
      const sz = mz0 + dz * a0;
      const ex = mx1 - dx * a1;
      const ez = mz1 - dz * a1;
      const mLen = Math.hypot(ex - sx, ez - sz);
      if (mLen > 12) {
        const med = roadSegmentMesh(sx, sz, ex, ez, medianW, 0.14, materials.grassAirside);
        roadGroup.add(med);
        addKerbLine(roadGroup, sx + nx * (medianW / 2), sz + nz * (medianW / 2), ex + nx * (medianW / 2), ez + nz * (medianW / 2), 0.18, 0.28, materials.curbYellow, darkKerbMat);
        addKerbLine(roadGroup, sx - nx * (medianW / 2), sz - nz * (medianW / 2), ex - nx * (medianW / 2), ez - nz * (medianW / 2), 0.18, 0.28, materials.curbYellow, darkKerbMat);

        // Royal palms, bougainvillea beds, and double-arm streetlights along median
        const palmStep = 22;
        const nPalms = Math.floor((mLen - 10) / palmStep);
        for (let p = 0; p <= nPalms; p++) {
          const t = (p * palmStep + 5) / mLen;
          const px = sx + (ex - sx) * t;
          const pz = sz + (ez - sz) * t;
          royalMats.push(composeMat(px, 0.14, pz, 0, rand() * Math.PI * 2, 0, 0.92 + rand() * 0.18, 0.88 + rand() * 0.24, 0.92 + rand() * 0.18));
          if (p < nPalms) {
            const bt = ((p + 0.5) * palmStep + 5) / mLen;
            const bx = sx + (ex - sx) * bt;
            const bz = sz + (ez - sz) * bt;
            (p % 2 === 0 ? bougMagMats : bougCorMats).push(composeMat(bx, 0.55, bz, 0, rand() * 6.28, 0, 1.15, 0.68, 1.15));
            poleMats.push(composeMat(bx, 4.3, bz));
            const rot = -Math.atan2(dz, dx) + Math.PI / 2;
            armMats.push(composeMat(bx, 8.45, bz, 0, rot, 0, 4.8, 1, 1));
            lampMats.push(composeMat(bx + nx * 2.25, 8.32, bz + nz * 2.25));
            lampMats.push(composeMat(bx - nx * 2.25, 8.32, bz - nz * 2.25));
          }
        }
      }
    }
  }

  // OSM Roundabouts (RB-T1, RB-T3, RB-E)
  for (const rb of APPROACH_ROAD.osmRoundabouts) {
    roadGroup.add(discFlatMesh(rb.lx, rb.lz, rb.radius + 9, 0.056, materials.asphalt, 48));
    roadGroup.add(discFlatMesh(rb.lx, rb.lz, rb.radius - 2.5, 0.14, materials.grassAirside, 36));
    addStripedKerbRing(roadGroup, rb.lx, rb.lz, rb.radius - 2.3, 0.22, 0.36, materials.curbYellow, darkKerbMat, 36);
    roadGroup.add(ringFlatMesh(rb.lx, rb.lz, rb.radius + 8.3, rb.radius + 8.65, 0.078, materials.markingWhite, 48));
    royalMats.push(composeMat(rb.lx, 0.14, rb.lz, 0, rand() * 6.28, 0, 1.1, 1.12, 1.1));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const sx = rb.lx + Math.cos(a) * (rb.radius * 0.45);
      const sz = rb.lz + Math.sin(a) * (rb.radius * 0.45);
      (k % 2 === 0 ? bougMagMats : bougCorMats).push(composeMat(sx, 0.65, sz, 0, a, 0, 1.35, 0.78, 1.35));
    }
    registerCylinder(rb.lx, rb.lz, rb.radius - 3.2);
  }

  // Central T3 axial boulevard, T1 connector & Cargo Road
  const paveConnector = ({ from: [x0, z0], to: [x1, z1], width }, { median = false } = {}) => {
    roadGroup.add(roadSegmentMesh(x0, z0, x1, z1, width, 0.054, materials.asphalt));
    const len = Math.hypot(x1 - x0, z1 - z0);
    const dx = (x1 - x0) / len;
    const dz = (z1 - z0) / len;
    const nx = -dz;
    const nz = dx;
    for (const s of [-1, 1]) {
      const off = width / 2 - 0.5;
      roadGroup.add(roadSegmentMesh(x0 + nx * s * off, z0 + nz * s * off, x1 + nx * s * off, z1 + nz * s * off, 0.22, 0.078, materials.markingWhite));
    }
    if (median && len > 80) {
      const sx = x0 + dx * 28;
      const sz = z0 + dz * 28;
      const ex = x1 - dx * 42;
      const ez = z1 - dz * 42;
      const mLen = Math.hypot(ex - sx, ez - sz);
      roadGroup.add(roadSegmentMesh(sx, sz, ex, ez, 2.8, 0.14, materials.grassAirside));
      addKerbLine(roadGroup, sx + nx * 1.4, sz + nz * 1.4, ex + nx * 1.4, ez + nz * 1.4, 0.18, 0.24, materials.curbYellow, darkKerbMat);
      addKerbLine(roadGroup, sx - nx * 1.4, sz - nz * 1.4, ex - nx * 1.4, ez - nz * 1.4, 0.18, 0.24, materials.curbYellow, darkKerbMat);
      const count = Math.floor(mLen / 22);
      for (let i = 0; i <= count; i++) {
        const t = i / Math.max(1, count);
        const px = sx + (ex - sx) * t;
        const pz = sz + (ez - sz) * t;
        royalMats.push(composeMat(px, 0.14, pz, 0, rand() * 6.28, 0, 0.92, 0.95 + rand() * 0.18, 0.92));
        if (i < count) {
          const bt = (i + 0.5) / Math.max(1, count);
          const bx = sx + (ex - sx) * bt;
          const bz = sz + (ez - sz) * bt;
          bougMagMats.push(composeMat(bx, 0.5, bz, 0, rand() * 6.28, 0, 0.95, 0.65, 0.95));
          poleMats.push(composeMat(bx, 4.3, bz));
          armMats.push(composeMat(bx, 8.45, bz, 0, -Math.atan2(dz, dx) + Math.PI / 2, 0, 4.4, 1, 1));
          lampMats.push(composeMat(bx + nx * 2.05, 8.32, bz + nz * 2.05));
          lampMats.push(composeMat(bx - nx * 2.05, 8.32, bz - nz * 2.05));
        }
      }
    } else {
      // Dashed yellow centerline for non-median connector roads
      for (let d = 14; d < len - 14; d += 12) {
        roadGroup.add(roadSegmentMesh(x0 + dx * d, z0 + dz * d, x0 + dx * (d + 5), z0 + dz * (d + 5), 0.22, 0.078, materials.markingYellow));
      }
    }
  };

  paveConnector(APPROACH_ROAD.centralBoulevard, { median: true });
  paveConnector(APPROACH_ROAD.t1Connector, { median: false });
  paveConnector(APPROACH_ROAD.cargoRoad, { median: false });

  // Double-arm / roadside streetlights along Cargo Road & T1 Connector shoulders
  for (let z = -820; z <= -545; z += 36) {
    poleMats.push(composeMat(568.5, 4.3, z));
    armMats.push(composeMat(567.2, 8.45, z, 0, 0, 0, 2.6, 1, 1));
    lampMats.push(composeMat(566.1, 8.32, z));
    if (z <= -615) {
      poleMats.push(composeMat(-469.5, 4.3, z));
      armMats.push(composeMat(-468.2, 8.45, z, 0, 0, 0, 2.6, 1, 1));
      lampMats.push(composeMat(-467.1, 8.32, z));
    }
  }

  // Iconic CIAL Welcome Arch / Entry Canopy spanning the Approach Boulevard
  const buildWelcomeGate = () => {
    const g = APPROACH_ROAD.gateArch;
    const roadAngle = Math.atan2(spine[3][1] - spine[1][1], spine[3][0] - spine[1][0]); // aligns perpendicular to road
    const gate = new THREE.Group();
    gate.name = 'CIAL_WelcomeGate';
    gate.position.set(g.lx, 0, g.lz);
    gate.rotation.y = -roadAngle + Math.PI / 2; // local X spans road width, local Z along traffic!

    const span = g.width; // 34 m total -> piers cleanly outside 21 m carriageway
    const pierX = span / 2 - 1.6; // ±15.4 m (clear width ~27.8 m!)
    const clearH = g.clearanceHeight; // 11 m

    for (const side of [-1, 1]) {
      const px = side * pierX;
      // Granite plinth base + laterite/cream clad architectural pier
      const base = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.4, 6.4), materials.granitePlinth);
      base.position.set(px, 1.2, 0);
      base.castShadow = true;
      base.receiveShadow = true;
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(2.6, clearH - 1.0, 5.2), materials.creamFacade);
      shaft.position.set(px, 2.4 + (clearH - 1.0) / 2, 0);
      shaft.castShadow = true;
      const goldBand = new THREE.Mesh(new THREE.BoxGeometry(2.72, 0.45, 5.32), materials.goldAccent);
      goldBand.position.set(px, clearH - 1.2, 0);
      const cialCap = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.1, 5.9), materials.cialBlue);
      cialCap.position.set(px, clearH + 0.5, 0);
      gate.add(base, shaft, goldBand, cialCap);

      // Small security / welcome wing kiosk outside the road pier
      const wing = new THREE.Mesh(new THREE.BoxGeometry(4.6, 3.2, 3.8), materials.lateriteWall);
      wing.position.set(px + side * 3.8, 1.6, 0);
      wing.castShadow = true;
      const wingRoof = new THREE.Mesh(new THREE.ConeGeometry(4.0, 1.6, 4), materials.terracottaRoof);
      wingRoof.rotation.y = Math.PI / 4;
      wingRoof.scale.set(1.25, 1, 1.0);
      wingRoof.position.set(px + side * 3.8, 3.9, 0);
      wingRoof.castShadow = true;
      gate.add(wing, wingRoof);

      // Register collider strictly on the pier + outer wing (leaving full carriageway open!)
      const localYaw = -roadAngle + Math.PI / 2;
      const pierCx = px + side * 1.9;
      const c = Math.cos(localYaw);
      const s = Math.sin(localYaw);
      const wx = g.lx + pierCx * c;
      const wz = g.lz - pierCx * s;
      registerBox(wx - 4.2, wx + 4.2, wz - 3.3, wz + 3.3, localYaw);
    }

    // Sweeping arched steel truss spanning cleanly over the boulevard
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-pierX, clearH + 0.4, 0),
      new THREE.Vector3(-pierX * 0.45, clearH + 5.2, 0),
      new THREE.Vector3(0, clearH + 6.4, 0),
      new THREE.Vector3(pierX * 0.45, clearH + 5.2, 0),
      new THREE.Vector3(pierX, clearH + 0.4, 0),
    ]);
    for (const zOff of [-2.0, 2.0]) {
      const archGeo = new THREE.TubeGeometry(archCurve, 28, 0.42, 8, false);
      const archMesh = new THREE.Mesh(archGeo, materials.steel);
      archMesh.position.z = zOff;
      archMesh.castShadow = true;
      gate.add(archMesh);
    }

    // Horizontal canopy beam & Kerala terracotta Mangalore-tile sloped canopy accent
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 2.6, 2.8, 6.2), materials.cialBlue);
    beam.position.set(0, clearH + 1.9, 0);
    beam.castShadow = true;
    gate.add(beam);

    const goldTrim = new THREE.Mesh(new THREE.BoxGeometry(span + 2.8, 0.28, 6.4), materials.goldAccent);
    goldTrim.position.set(0, clearH + 0.45, 0);
    gate.add(goldTrim);

    // Pitched Kerala terracotta eaves on top of canopy beam
    const eaveSlopeF = new THREE.Mesh(new THREE.BoxGeometry(span + 5.2, 0.28, 4.4), materials.terracottaRoof);
    eaveSlopeF.position.set(0, clearH + 4.05, 1.95);
    eaveSlopeF.rotation.x = 0.34;
    eaveSlopeF.castShadow = true;
    const eaveSlopeB = eaveSlopeF.clone();
    eaveSlopeB.position.z = -1.95;
    eaveSlopeB.rotation.x = -0.34;
    const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(span + 5.4, 0.42, 0.55), materials.goldAccent);
    ridgeCap.position.set(0, clearH + 4.82, 0);
    gate.add(eaveSlopeF, eaveSlopeB, ridgeCap);

    // Backlit bilingual fascia signs facing BOTH arriving (-X) and departing (+X) traffic
    const gateSignTex = makeSignTexture({
      lines: [
        { text: 'COCHIN INTERNATIONAL AIRPORT', size: 60, color: '#fef08a' },
        { text: 'കൊച്ചി അന്താരാഷ്ട്ര വിമാനത്താവളം', size: 42, color: '#ffffff' },
        { text: 'WELCOME · സ്വാഗതം', size: 34, color: '#93c5fd' },
      ],
      bg: '#08264c',
      accent: '#eab308',
      width: 1536,
      height: 320,
    });
    const gateSignMat = signGlowMatProps(gateSignTex);
    if (lights) lights.add(gateSignMat, 1.35, 'sign');

    const signF = new THREE.Mesh(new THREE.PlaneGeometry(span - 3.6, 2.55), gateSignMat);
    signF.position.set(0, clearH + 1.95, 3.16);
    const signB = signF.clone();
    signB.rotation.y = Math.PI;
    signB.position.z = -3.16;
    gate.add(signF, signB);

    // Under-canopy soffit downlight strips
    const soffitLight = new THREE.Mesh(new THREE.BoxGeometry(span - 6, 0.12, 0.65), lampHeadMat);
    soffitLight.position.set(0, clearH + 0.44, 0);
    gate.add(soffitLight);

    roadGroup.add(gate);
  };
  buildWelcomeGate();

  // Overhead green highway directional gantry signs
  const buildGantry = (lx, lz, yaw, span, clearH, lines) => {
    const gantry = new THREE.Group();
    gantry.position.set(lx, 0, lz);
    gantry.rotation.y = yaw;

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, clearH + 2.2, 8), materials.steel);
      leg.position.set(side * (span / 2), (clearH + 2.2) / 2, 0);
      leg.castShadow = true;
      gantry.add(leg);
    }
    const truss = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, 0.55, 0.55), materials.steel);
    truss.position.set(0, clearH + 1.5, 0);
    gantry.add(truss);

    const tex = makeSignTexture({
      lines,
      bg: '#0d5e34',
      fg: '#ffffff',
      accent: '#ffffff',
      border: '#e5e7eb',
      width: 1280,
      height: 256,
    });
    const signMat = signGlowMatProps(tex);
    if (lights) lights.add(signMat, 0.9, 'sign');

    const panel = new THREE.Mesh(new THREE.BoxGeometry(Math.min(span - 3.2, 16), 2.8, 0.28), materials.darkSteel);
    panel.position.set(0, clearH + 1.2, 0.4);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(span - 3.5, 15.6), 2.55), signMat);
    face.position.set(0, clearH + 1.2, 0.56);
    const faceBack = face.clone();
    faceBack.rotation.y = Math.PI;
    faceBack.position.z = 0.24;
    gantry.add(panel, face, faceBack);

    roadGroup.add(gantry);
    // Colliders only on outer legs
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    for (const side of [-1, 1]) {
      const ox = side * (span / 2);
      registerCylinder(lx + ox * cs, lz - ox * sn, 0.85);
    }
  };

  buildGantry(-560, -824, Math.PI / 2 - 0.07, 25, 7.6, [
    { text: '↑ Terminal 3 · International   ↗ Parking', size: 46 },
    { text: '↘ Terminal 1 · Domestic   → Cargo Complex', size: 40, color: '#fef08a' },
  ]);
  buildGantry(-10, -735, 0, 26, 7.4, [
    { text: '↓ Terminal 3 · International Arrivals / Departures', size: 44 },
    { text: '← West Parking   East Parking →', size: 38, color: '#fef08a' },
  ]);
  buildGantry(320, -855, Math.PI / 2, 24, 7.4, [
    { text: '→ CIAL Cargo Complex · Solar Farm', size: 46 },
    { text: '← Terminal 3 · Terminal 1', size: 38, color: '#fef08a' },
  ]);

  // =========================================================================
  // 3. FORECOURT, PLAZAS, SHELTERS & LOTUS FOUNTAIN ROUNDABOUTS
  // =========================================================================
  const fcGroup = new THREE.Group();
  fcGroup.name = 'CIAL_Forecourt';
  landside.add(fcGroup);

  // T3 & T1 Drop-off / Pickup curb lanes (keep clear for AIRPORT_STARTS!)
  const { t3Curb, t1Curb, plaza, roundabout, t1Roundabout } = FORECOURT;
  fcGroup.add(rectFlatMesh(t3Curb.x0, t3Curb.x1, t3Curb.z0, t3Curb.z1, 0.056, materials.asphalt));
  fcGroup.add(rectFlatMesh(t1Curb.x0, t1Curb.x1, t1Curb.z0, t1Curb.z1, 0.056, materials.asphalt));
  // Textured paver pedestrian plazas
  fcGroup.add(rectFlatMesh(plaza.x0, plaza.x1, plaza.z0, plaza.z1, 0.044, materials.paverPlaza));
  fcGroup.add(rectFlatMesh(t1Curb.x0, t1Curb.x1, -555, t1Curb.z0, 0.044, materials.paverPlaza));
  // Inter-terminal connector sidewalk behind T1/T3 & roundabout-to-curb road aprons
  fcGroup.add(rectFlatMesh(-305, -255, -528, -468, 0.056, materials.asphalt));
  fcGroup.add(roadSegmentMesh(roundabout.lx, roundabout.lz, roundabout.lx, t3Curb.z0, 22, 0.057, materials.asphalt));
  fcGroup.add(roadSegmentMesh(t1Roundabout.lx, t1Roundabout.lz, t1Roundabout.lx, t1Curb.z0, 16, 0.057, materials.asphalt));

  // Painted curb lane dashes beneath T3 & T1 canopies
  for (let x = t3Curb.x0 + 18; x < t3Curb.x1 - 18; x += 12) {
    fcGroup.add(rectFlatMesh(x, x + 5.5, -502, -501.65, 0.082, materials.markingWhite));
    fcGroup.add(rectFlatMesh(x, x + 5.5, -514, -513.65, 0.082, materials.markingWhite));
  }
  for (let x = t1Curb.x0 + 18; x < t1Curb.x1 - 18; x += 12) {
    fcGroup.add(rectFlatMesh(x, x + 5.5, -492, -491.65, 0.082, materials.markingWhite));
    fcGroup.add(rectFlatMesh(x, x + 5.5, -505, -504.65, 0.082, materials.markingWhite));
  }

  // Painted Zebra Crossings leading directly from plazas to terminal doors
  const addZebra = (cx, z0, z1, width = 8) => {
    const stripeCount = Math.floor((z1 - z0) / 1.8);
    for (let i = 0; i < stripeCount; i++) {
      const sz = z0 + 0.5 + i * 1.8;
      fcGroup.add(rectFlatMesh(cx - width / 2, cx + width / 2, sz, sz + 0.9, 0.083, materials.markingWhite));
    }
  };
  for (const zx of [-185, -95, 75, 165]) addZebra(zx, -527, -478, 8);
  for (const zx of [-540, -380]) addZebra(zx, -517, -468, 7);

  // Yellow/black Kerala kerbs separating curb lanes & plazas
  addKerbLine(fcGroup, t3Curb.x0, t3Curb.z0, -50, t3Curb.z0, 0.2, 0.3, materials.curbYellow, darkKerbMat);
  addKerbLine(fcGroup, 30, t3Curb.z0, t3Curb.x1, t3Curb.z0, 0.2, 0.3, materials.curbYellow, darkKerbMat);
  addKerbLine(fcGroup, t1Curb.x0, t1Curb.z0, -492, t1Curb.z0, 0.2, 0.3, materials.curbYellow, darkKerbMat);
  addKerbLine(fcGroup, -428, t1Curb.z0, t1Curb.x1, t1Curb.z0, 0.2, 0.3, materials.curbYellow, darkKerbMat);

  // Stainless steel bollards & waiting benches along terminal curb edge (never in lanes!)
  for (let x = t3Curb.x0 + 12; x <= t3Curb.x1 - 12; x += 6) {
    if (Math.abs(x - (-10)) < 16) continue;
    bollardMats.push(composeMat(x, 0.45, t3Curb.z0 - 0.8));
    bollardMats.push(composeMat(x, 0.45, t3Curb.z1 - 0.9));
  }
  for (let x = t1Curb.x0 + 12; x <= t1Curb.x1 - 12; x += 6) {
    if (Math.abs(x - (-460)) < 14) continue;
    bollardMats.push(composeMat(x, 0.45, t1Curb.z0 - 0.8));
  }

  const benchMats = [];
  for (const bx of [-150, -135, -70, 52, 118, 134, -515, -405]) {
    const bz = bx < -280 ? -524 : -534;
    benchMats.push(composeMat(bx, 0.44, bz));
  }
  const benchGeo = mergeGeometries([
    new THREE.BoxGeometry(2.6, 0.14, 0.62).translate(0, 0.08, 0),
    new THREE.BoxGeometry(2.6, 0.42, 0.12).translate(0, 0.34, -0.26),
    new THREE.BoxGeometry(0.16, 0.44, 0.52).translate(-1.05, -0.2, 0),
    new THREE.BoxGeometry(0.16, 0.44, 0.52).translate(1.05, -0.2, 0),
  ]);
  const benchesMesh = createInstanced(benchGeo, benchMat, benchMats, { castShadow: true, receiveShadow: true });
  if (benchesMesh) fcGroup.add(benchesMesh);

  // Taxi / Auto / KSRTC Bus Bay Shelters along T3 Plaza & T1 Edge
  const buildShelter = (lx, lz, len, label, mlLabel) => {
    const s = new THREE.Group();
    s.position.set(lx, 0, lz);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(len, 0.24, 4.4), materials.cialBlue);
    roof.position.y = 3.25;
    roof.castShadow = true;
    const glassBack = new THREE.Mesh(new THREE.BoxGeometry(len - 0.8, 2.5, 0.14), materials.glassCurtain);
    glassBack.position.set(0, 1.55, -1.7);
    s.add(roof, glassBack);
    for (const px of [-len * 0.42, 0, len * 0.42]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 3.2, 8), materials.steel);
      post.position.set(px, 1.6, -1.65);
      s.add(post);
    }
    const stripTex = makeSignTexture({
      lines: [
        { text: label, size: 42, color: '#fef08a' },
        { text: mlLabel, size: 28, color: '#ffffff' },
      ],
      bg: '#082952',
      accent: '#eab308',
      width: 1024,
      height: 160,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(len - 1, 9.5), 0.95), signGlowMatProps(stripTex));
    sign.position.set(0, 3.25, 2.24);
    const signBack = sign.clone();
    signBack.rotation.y = Math.PI;
    signBack.position.z = -2.24;
    s.add(sign, signBack);
    if (lights) lights.add(sign.material, 0.75, 'sign');
    fcGroup.add(s);
    registerBox(lx - len / 2, lx + len / 2, lz - 2.0, lz + 2.0);
  };

  buildShelter(-165, -544, 18, 'PREPAID TAXI & AUTO', 'പ്രീപെയ്ഡ് ടാക്സി / ഓട്ടോ');
  buildShelter(145, -544, 22, 'KSRTC AC BUS BAY', 'കെ.എസ്.ആർ.ടി.സി ബസ് ബേ');
  buildShelter(-525, -536, 15, 'PREPAID TAXI / AUTO', 'ടാക്സി / ഓട്ടോ');

  // Plaza ornamental palm planters & forecourt light poles
  for (const [px, pz] of [[-125, -548], [-80, -548], [60, -548], [105, -548], [-495, -542], [-425, -542]]) {
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, 0.55, 12), concreteCurbMat);
    rim.position.set(px, 0.275, pz);
    fcGroup.add(rim);
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.58, 12), materials.grassAirside);
    soil.position.set(px, 0.28, pz);
    fcGroup.add(soil);
    royalMats.push(composeMat(px, 0.45, pz, 0, rand() * 6.28, 0, 0.78, 0.85, 0.78));
    bougMagMats.push(composeMat(px + 1.1, 0.72, pz + 0.6, 0, rand() * 6.28, 0, 0.8, 0.5, 0.8));
    poleMats.push(composeMat(px + 3.8, 4.3, pz));
    lampMats.push(composeMat(px + 3.8, 8.55, pz));
  }

  // Animated Kerala Lotus Fountain Roundabouts (T3 main + T1)
  const fountainAnim = [];
  const buildLotusRoundabout = ({ lx, lz, outerRadius, innerRadius }, scale = 1.0) => {
    const rb = new THREE.Group();
    rb.position.set(lx, 0, lz);
    fcGroup.add(rb);

    // Asphalt circulatory carriageway
    rb.add(discFlatMesh(0, 0, outerRadius, 0.058, materials.asphalt, 64));
    rb.add(ringFlatMesh(0, 0, outerRadius - 0.55, outerRadius - 0.15, 0.08, materials.markingWhite, 64));
    rb.add(ringFlatMesh(0, 0, (outerRadius + innerRadius) / 2 - 0.12, (outerRadius + innerRadius) / 2 + 0.12, 0.08, materials.markingYellow, 64));

    // Striped outer/inner yellow-black Kerala kerbs
    addStripedKerbRing(rb, 0, 0, innerRadius + 0.15, 0.26, 0.42, materials.curbYellow, darkKerbMat, 40);

    // Central raised manicured island & granite fountain basin
    const lawnDisc = new THREE.Mesh(new THREE.CylinderGeometry(innerRadius, innerRadius + 0.2, 0.22, 48), materials.grassAirside);
    lawnDisc.position.y = 0.11;
    lawnDisc.receiveShadow = true;
    rb.add(lawnDisc);

    const basinR = innerRadius * 0.62;
    const basinRim = new THREE.Mesh(new THREE.CylinderGeometry(basinR + 0.45, basinR + 0.6, 0.72, 36), materials.granitePlinth);
    basinRim.position.y = 0.46;
    basinRim.castShadow = true;
    basinRim.receiveShadow = true;
    rb.add(basinRim);

    const waterDisc = new THREE.Mesh(new THREE.CircleGeometry(basinR - 0.05, 36), waterMat);
    waterDisc.rotation.x = -Math.PI / 2;
    waterDisc.position.y = 0.83;
    rb.add(waterDisc);

    // Sculpted concentric ripple ring for gentle shimmer
    const ripple = new THREE.Mesh(new THREE.RingGeometry(basinR * 0.24, basinR * 0.34, 32), fountainJetMat);
    ripple.rotation.x = -Math.PI / 2;
    ripple.position.y = 0.85;
    rb.add(ripple);

    // Kerala Lotus sculpture centerpiece
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.4 * scale, 2.2 * scale, 2.4 * scale, 16), materials.granitePlinth);
    pedestal.position.y = 1.6 * scale;
    pedestal.castShadow = true;
    rb.add(pedestal);

    const lotusGroup = new THREE.Group();
    lotusGroup.position.y = 2.65 * scale;
    // Two staggered rings of gracefully sculpted lotus petals
    const petalGeo = new THREE.ConeGeometry(1.15 * scale, 3.2 * scale, 6).scale(1, 1, 0.34);
    for (let ring = 0; ring < 2; ring++) {
      const count = ring === 0 ? 8 : 6;
      const tilt = ring === 0 ? 1.05 : 0.62;
      const rOff = (ring === 0 ? 1.55 : 0.82) * scale;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + ring * 0.35;
        const p = new THREE.Mesh(petalGeo, lotusPetalMat);
        p.position.set(Math.cos(a) * rOff, (ring * 0.65 + 0.5) * scale, Math.sin(a) * rOff);
        p.rotation.y = -a + Math.PI / 2;
        p.rotation.x = tilt;
        p.castShadow = true;
        lotusGroup.add(p);
      }
    }
    // Antique brass kalash finial at crown of lotus
    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.85 * scale, 1), materials.goldAccent);
    finial.scale.set(0.75, 1.4, 0.75);
    finial.position.y = 2.5 * scale;
    lotusGroup.add(finial);
    rb.add(lotusGroup);

    // Fountain central spray jet & basin uplights
    const jet = new THREE.Mesh(new THREE.ConeGeometry(0.65 * scale, 4.4 * scale, 12, 1, true), fountainJetMat);
    jet.position.y = 3.2 * scale;
    jet.rotation.x = Math.PI;
    rb.add(jet);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.24, 8), uplightMat);
      lamp.position.set(Math.cos(a) * (basinR + 0.15), 0.9, Math.sin(a) * (basinR + 0.15));
      rb.add(lamp);
      // Outer ring of royal palms & bougainvillea shrubs on lawn berm
      const px = lx + Math.cos(a) * (innerRadius - 2.6);
      const pz = lz + Math.sin(a) * (innerRadius - 2.6);
      royalMats.push(composeMat(px, 0.22, pz, 0, a, 0, 0.76 * scale + 0.18, 0.78 * scale + 0.2, 0.76 * scale + 0.18));
      const sa = a + Math.PI / 6;
      const sx = lx + Math.cos(sa) * (innerRadius - 2.8);
      const sz = lz + Math.sin(sa) * (innerRadius - 2.8);
      (i % 2 === 0 ? bougMagMats : bougCorMats).push(composeMat(sx, 0.68, sz, 0, sa, 0, 1.25 * scale + 0.3, 0.72, 1.25 * scale + 0.3));
    }

    fountainAnim.push({ ripple, jet, baseJetY: 3.2 * scale, phase: lx * 0.1 });
    registerCylinder(lx, lz, innerRadius * 0.88);
  };

  buildLotusRoundabout(roundabout, 1.0);
  buildLotusRoundabout(t1Roundabout, 0.72);

  // =========================================================================
  // 4. SPLIT SURFACE PARKING LOTS, SOLAR CARPORTS & INSTANCED KERALA VEHICLES
  // =========================================================================
  const parkGroup = new THREE.Group();
  parkGroup.name = 'CIAL_ParkingLots';
  landside.add(parkGroup);

  const stripeMats = [];
  const carportPanelMats = [];
  const carportPostMats = [];

  // Instanced vehicle buckets
  const sedanMats = [];
  const sedanColors = [];
  const suvMats = [];
  const suvColors = [];
  const autoMats = [];
  const busMats = [];

  const sedanPalette = [
    new THREE.Color(0xf4f4f2), // Pearl white
    new THREE.Color(0xd2d6dc), // Silver
    new THREE.Color(0xb8292f), // Deep red
    new THREE.Color(0x1f4b82), // Midnight blue
    new THREE.Color(0x5b626a), // Slate grey
    new THREE.Color(0x7c2938), // Maroon
  ];
  const suvPalette = [
    new THREE.Color(0xf5f5f3), // White Innova
    new THREE.Color(0xc9cdd2), // Silver SUV
    new THREE.Color(0x78624d), // Bronze
    new THREE.Color(0x3a4148), // Dark graphite
  ];

  // Note: PARKING_LOT.west spans x:-580..-110, crossed by t1Connector (x:-468..-452)!
  // Split cleanly into westOuter (-578..-474) and westMain (-446..-114) so t1Connector stays 100% open!
  const parkingWings = [
    { x0: -578, x1: -474, z0: -756, z1: -624, carportRow: true },
    { x0: -446, x1: -114, z0: -756, z1: -624, carportRow: true },
    { x0: PARKING_LOT.east.x0, x1: PARKING_LOT.east.x1, z0: PARKING_LOT.east.z0, z1: PARKING_LOT.east.z1, carportRow: true },
  ];

  const stallW = 3.0;
  const stallD = 5.4;
  for (const w of parkingWings) {
    parkGroup.add(rectFlatMesh(w.x0, w.x1, w.z0, w.z1, 0.038, materials.asphalt));
    // Perimeter yellow/black kerbs with entry breaks along north & south edges
    addKerbLine(parkGroup, w.x0, w.z0, w.x0, w.z1, 0.16, 0.24, materials.curbYellow, darkKerbMat);
    addKerbLine(parkGroup, w.x1, w.z0, w.x1, w.z1, 0.16, 0.24, materials.curbYellow, darkKerbMat);

    // Double-loaded parking rows separated by wide 7.5 m driving aisles
    const rowStepZ = 18.5;
    let rowIdx = 0;
    for (let zc = w.z0 + 11; zc <= w.z1 - 11; zc += rowStepZ) {
      rowIdx++;
      const isSolarCarport = w.carportRow && rowIdx <= 2;
      const startX = w.x0 + 8;
      const endX = w.x1 - 8;

      // Center row divider stripe
      stripeMats.push(composeMat((startX + endX) / 2, 0.072, zc, 0, 0, 0, endX - startX, 0.02, 0.14));

      // Light poles along center divider every 34 m
      for (let lx = startX + 10; lx <= endX - 10; lx += 34) {
        poleMats.push(composeMat(lx, 4.3, zc));
        armMats.push(composeMat(lx, 8.45, zc, 0, Math.PI / 2, 0, 2.8, 1, 1));
        lampMats.push(composeMat(lx, 8.32, zc + 1.25));
        lampMats.push(composeMat(lx, 8.32, zc - 1.25));
      }

      // Solar carport shade canopy over VIP / front rows (classic CIAL landmark feature!)
      if (isSolarCarport) {
        for (let cx = startX + 6; cx <= endX - 6; cx += 12.2) {
          carportPanelMats.push(composeMat(cx, 3.65, zc, 0.09, 0, 0));
          carportPostMats.push(composeMat(cx - 4.2, 1.8, zc));
          carportPostMats.push(composeMat(cx + 4.2, 1.8, zc));
        }
      }

      let rowHasCars = false;
      for (const side of [-1, 1]) {
        const stallZ = zc + side * (stallD / 2 + 0.15);
        for (let sx = startX; sx <= endX; sx += stallW) {
          stripeMats.push(composeMat(sx, 0.072, stallZ, 0, 0, 0, 0.12, 0.02, stallD));
          // Populate realistic ~62% occupancy
          if (sx + stallW <= endX && rand() < 0.62) {
            rowHasCars = true;
            const px = sx + stallW / 2 + (rand() - 0.5) * 0.25;
            const pz = stallZ + (rand() - 0.5) * 0.35;
            const yaw = (side === -1 ? Math.PI / 2 : -Math.PI / 2) + (rand() - 0.5) * 0.06;
            if (rand() < 0.32) {
              suvMats.push(composeMat(px, 0.04, pz, 0, yaw, 0));
              suvColors.push(suvPalette[Math.floor(rand() * suvPalette.length)]);
            } else {
              sedanMats.push(composeMat(px, 0.04, pz, 0, yaw, 0));
              sedanColors.push(sedanPalette[Math.floor(rand() * sedanPalette.length)]);
            }
          }
        }
      }
      // Register compact block collider only across parked stalls (never blocking 7.5 m driving aisles!)
      if (rowHasCars) {
        registerBox(startX, endX, zc - 4.8, zc + 4.8);
      }
    }
  }

  // Dedicated Yellow-Black Auto-Rickshaw Bay near T3 & T1 taxi shelters
  for (let i = 0; i < 6; i++) {
    autoMats.push(composeMat(-176 + i * 3.1, 0.04, -536, 0, 0.12, 0));
  }
  for (let i = 0; i < 4; i++) {
    autoMats.push(composeMat(-532 + i * 3.0, 0.04, -527, 0, 0.1, 0));
  }
  // Dedicated KSRTC / Feeder Bus Bay parked cleanly alongside plaza shelter
  for (let i = 0; i < 3; i++) {
    busMats.push(composeMat(122 + i * 16.5, 0.04, -534, 0, 0, 0));
  }
  registerBox(-178, -158, -537.5, -534.5);
  registerBox(116, 162, -536.2, -531.8);

  const stripesMesh = createInstanced(new THREE.BoxGeometry(1, 1, 1), materials.markingWhite, stripeMats, { receiveShadow: true });
  const carportPanelsMesh = createInstanced(new THREE.BoxGeometry(11.9, 0.12, 10.6), materials.solarPanel, carportPanelMats, { castShadow: true, receiveShadow: true });
  const carportPostsMesh = createInstanced(new THREE.BoxGeometry(0.28, 3.6, 0.28), materials.darkSteel, carportPostMats, { castShadow: true });
  [stripesMesh, carportPanelsMesh, carportPostsMesh].forEach((m) => {
    if (m) parkGroup.add(m);
  });

  // Render instanced vehicle fleets (painted bodies + glass + wheels)
  const vehicleBodyMat = new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.28 });
  const autoYellowMat = new THREE.MeshStandardMaterial({ color: 0xf0b818, roughness: 0.45, metalness: 0.12 });
  const autoBlackMat = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.65 });
  const busBlueMat = new THREE.MeshStandardMaterial({ color: 0x0e5fa8, roughness: 0.38, metalness: 0.2 });
  const busCreamMat = new THREE.MeshStandardMaterial({ color: 0xf1efe6, roughness: 0.45 });

  const sedanSpec = { len: 4.35, width: 1.76, bodyH: 0.62, cabLen: 2.25, cabH: 0.56, cabOffX: -0.18 };
  const suvSpec = { len: 4.7, width: 1.88, bodyH: 0.78, cabLen: 2.95, cabH: 0.68, cabOffX: -0.35 };
  const sedanWheels = buildWheelCluster(1.38, 0.84, 0.32, 0.2);
  const suvWheels = buildWheelCluster(1.5, 0.9, 0.36, 0.24);
  const busWheels = buildWheelCluster(3.4, 1.2, 0.48, 0.28);

  [
    createInstanced(buildCarGeometry(sedanSpec), vehicleBodyMat, sedanMats, { colors: sedanColors, castShadow: true }),
    createInstanced(buildCarGlassGeometry(sedanSpec), materials.darkGlass, sedanMats),
    createInstanced(sedanWheels, tireMat, sedanMats),

    createInstanced(buildCarGeometry(suvSpec), vehicleBodyMat, suvMats, { colors: suvColors, castShadow: true }),
    createInstanced(buildCarGlassGeometry(suvSpec), materials.darkGlass, suvMats),
    createInstanced(suvWheels, tireMat, suvMats),

    createInstanced(buildAutoBodyGeometry(), autoYellowMat, autoMats, { castShadow: true }),
    createInstanced(buildAutoCanopyGeometry(), autoBlackMat, autoMats, { castShadow: true }),

    createInstanced(buildBusBodyGeometry(), busCreamMat, busMats, { castShadow: true }),
    createInstanced(buildBusStripeGeometry(), busBlueMat, busMats),
    createInstanced(buildBusGlassGeometry(), materials.darkGlass, busMats),
    createInstanced(busWheels, tireMat, busMats),
  ].forEach((m) => { if (m) parkGroup.add(m); });

  // =========================================================================
  // 5. SURROUNDING TROPICAL GREENERY (Blending CIAL into lush Nedumbassery)
  // =========================================================================
  // Scatter coconut palms & lush shade canopies around the perimeter & verge belts
  const scatterBelts = [
    { x0: -1240, x1: 1180, z0: -910, z1: -862, step: 34, jitter: 12 }, // North outer edge along airport rd
    { x0: -1280, x1: -1125, z0: -780, z1: -370, step: 30, jitter: 11 }, // Far west lush belt
    { x0: 900, x1: 1260, z0: -830, z1: -500, step: 34, jitter: 12 },   // Northeast cargo/solar border
    { x0: -690, x1: -595, z0: -760, z1: -520, step: 28, jitter: 9 },   // Between west solar & T1 parking
    { x0: 252, x1: 295, z0: -790, z1: -560, step: 24, jitter: 7 },     // Between east parking & NE solar
    { x0: -1020, x1: -690, z0: -775, z1: -670, step: 26, jitter: 8 },  // Entry greenbelt south of welcome road
    { x0: -1780, x1: 1780, z0: 108, z1: 158, step: 42, jitter: 14 },   // South perimeter coconut backdrop
  ];

  for (const b of scatterBelts) {
    for (let x = b.x0; x <= b.x1; x += b.step) {
      for (let z = b.z0; z <= b.z1; z += b.step) {
        const tx = x + (rand() - 0.5) * b.jitter;
        const tz = z + (rand() - 0.5) * b.jitter;
        if (isBlockedForTree(tx, tz, 6)) continue;
        const roll = rand();
        const sc = 0.85 + rand() * 0.42;
        if (roll < 0.62) {
          cocoMats.push(composeMat(tx, 0, tz, 0, rand() * Math.PI * 2, 0, sc, 0.85 + rand() * 0.35, sc));
          registerCylinder(tx, tz, 0.45);
        } else if (roll < 0.86) {
          shadeMats.push(composeMat(tx, 0, tz, 0, rand() * Math.PI * 2, 0, sc * 1.15, sc * 0.95, sc * 1.15));
          registerCylinder(tx, tz, 0.55);
        } else {
          shrubMats.push(composeMat(tx, 0.9, tz, 0, rand() * 6.28, 0, 1.8 + rand() * 1.2, 0.9 + rand() * 0.5, 1.8 + rand() * 1.2));
        }
      }
    }
  }

  // Instantiate palms, canopies, shrubs, bollards, and boulevard streetlights
  const cocoGeo = buildCoconutPalmGeometries();
  const royalGeo = buildRoyalPalmGeometries();
  const shadeGeo = new THREE.DodecahedronGeometry(3.8, 1);
  shadeGeo.scale(1.2, 0.72, 1.2).translate(0, 4.9, 0);
  const shadeTrunkGeo = new THREE.CylinderGeometry(0.28, 0.46, 3.6, 7).translate(0, 1.8, 0);
  const shrubGeo = new THREE.IcosahedronGeometry(1.15, 0);

  const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 8.6, 6);
  const armGeo = new THREE.BoxGeometry(1, 0.12, 0.12);
  const lampGeo = new THREE.BoxGeometry(0.68, 0.16, 0.32);
  const bollardGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.9, 8);

  [
    createInstanced(cocoGeo.trunk, trunkCoconutMat, cocoMats, { castShadow: true }),
    createInstanced(cocoGeo.crown, crownCoconutMat, cocoMats, { castShadow: true }),
    createInstanced(royalGeo.trunk, trunkRoyalMat, royalMats, { castShadow: true }),
    createInstanced(royalGeo.crown, crownRoyalMat, royalMats, { castShadow: true }),
    createInstanced(shadeTrunkGeo, trunkCoconutMat, shadeMats, { castShadow: true }),
    createInstanced(shadeGeo, shadeCanopyMat, shadeMats, { castShadow: true }),
    createInstanced(shrubGeo, bougMagenta, bougMagMats),
    createInstanced(shrubGeo, bougCoral, bougCorMats),
    createInstanced(shrubGeo, shrubGreen, shrubMats),
    createInstanced(poleGeo, materials.steel, poleMats),
    createInstanced(armGeo, materials.steel, armMats),
    createInstanced(lampGeo, lampHeadMat, lampMats),
    createInstanced(bollardGeo, bollardMat, bollardMats),
  ].forEach((m) => { if (m) landside.add(m); });

  return {
    update(t, _dt, lightState) {
      uTime.value = t;
      // Subtle animated fountain ripple expansion & breathing spray height
      for (let i = 0; i < fountainAnim.length; i++) {
        const f = fountainAnim[i];
        const pulse = 0.5 + 0.5 * Math.sin(t * 1.9 + f.phase);
        const s = 0.85 + pulse * 0.95;
        f.ripple.scale.set(s, s, 1);
        f.jet.scale.y = 0.9 + 0.14 * Math.sin(t * 3.1 + f.phase * 1.7);
      }
      // Subtle inverter status LED heartbeat
      inverterLedMat.emissiveIntensity = 0.45 + 0.35 * Math.sin(t * 2.4);
      // Optional direct monsoon/night tweak if caller passes lightState without lights registry
      if (!lights && lightState && typeof lightState.night === 'number') {
        lampHeadMat.emissiveIntensity = 0.3 + lightState.night * 2.2;
        uplightMat.emissiveIntensity = 0.3 + lightState.night * 1.9;
      }
    },
  };
}

/**
 * Jawaharlal Nehru International Stadium, Kaloor, Kochi (JLN / Kaloor Stadium)
 * — Outer Plaza, Ring Road, Metro Link, Welcome Monument, Parking & Greenery.
 *
 * Strictly uses airport-verified conventions:
 * - Collider rotation r = -STADIUM_ANGLE + extraRot (matches grid.js overlapsBox)
 * - Inscribed octagon colliders (h = 0.7 * radius at 0 & π/4) for circular islands/monuments
 * - Zero per-frame allocations inside update(t, dt, lightState)
 * - Entire ring road, 4 cardinal approach roads, Gate 1 VIP drive-in lane,
 *   and all 3 STADIUM_STARTS stay 100% open & drivable!
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BOWL,
  PLAZA,
  STADIUM_ANGLE,
  inscribedOctagonColliders,
  localBoxToCollider,
} from './layout.js';
import { makeSignTexture } from './materials.js';
import { roads } from './osmTwin.js';

const onRoad = (x0, x1, z0, z1) => roads.blocked([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

function composeMat(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
}

function ellipticalRingMesh(innerRx, innerRz, outerRx, outerRz, y, mat, uvScale = 16, segments = 96) {
  const outer = new THREE.Shape();
  outer.absellipse(0, 0, outerRx, outerRz, 0, Math.PI * 2, false, 0);
  const hole = new THREE.Path();
  hole.absellipse(0, 0, innerRx, innerRz, 0, Math.PI * 2, true, 0);
  outer.holes.push(hole);
  const geo = new THREE.ShapeGeometry(outer, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / uvScale, pos.getZ(i) / uvScale);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = y;
  mesh.receiveShadow = true;
  return mesh;
}

function rectFlatMesh(x0, x1, z0, z1, y, mat, uvScale = 0) {
  const w = x1 - x0;
  const d = z1 - z0;
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  if (uvScale > 0) {
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) / uvScale, pos.getZ(i) / uvScale);
    }
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  mesh.receiveShadow = true;
  return mesh;
}

function roadSegmentMesh(x0, z0, x1, z1, width, y, mat, uvScale = 0) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const geo = new THREE.PlaneGeometry(len, width);
  geo.rotateX(-Math.PI / 2);
  if (uvScale > 0) {
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) / uvScale, pos.getZ(i) / uvScale);
    }
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  mesh.rotation.y = -Math.atan2(dz, dx);
  mesh.receiveShadow = true;
  return mesh;
}

// Compute ellipse tangent angle so kerb/rail blocks follow curvature smoothly
function ellipseTangentYaw(rx, rz, theta) {
  const tx = -rx * Math.sin(theta);
  const tz = rz * Math.cos(theta);
  return -Math.atan2(tz, tx);
}

// Swaying palm frond material driven by a single uTime float uniform (zero per-frame JS work).
function makeSwayingFrondMaterial(uTime, colorHex = 0x4b7d31) {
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
        float sway = (sin(uTime * 1.15 + phase + dist * 0.42) + 0.25 * sin(uTime * 2.6 + phase * 1.5)) * 0.055 * dist;
        transformed.x += sway;
        transformed.z += sway * 0.4;
        transformed.y += cos(uTime * 1.45 + phase + dist * 0.5) * 0.018 * dist;`);
  };
  mat.customProgramCacheKey = () => `jlnPalmSway:${colorHex}`;
  return mat;
}

function buildCoconutPalmGeometries() {
  const trunk = mergeGeometries([
    new THREE.CylinderGeometry(0.14, 0.28, 3.8, 7).translate(0.08, 1.8, 0.02),
    new THREE.CylinderGeometry(0.12, 0.14, 3.9, 7).rotateZ(-0.08).translate(0.32, 5.5, 0.08),
    new THREE.CylinderGeometry(0.11, 0.12, 3.6, 7).rotateZ(-0.1).translate(0.68, 9.0, 0.14),
    new THREE.CylinderGeometry(0.16, 0.13, 0.7, 7).translate(0.84, 10.9, 0.18),
  ]);
  const top = [0.84, 11.15, 0.18];
  const fronds = [];
  const rand = mulberry32(711);
  for (let i = 0; i < 12; i++) {
    const tier = i < 4 ? 0 : i < 9 ? 1 : 2;
    const len = tier === 0 ? 3.8 : tier === 1 ? 4.7 : 4.1;
    const w = tier === 1 ? 1.3 : 1.12;
    const lift = tier === 0 ? 1.1 : tier === 1 ? 0.54 : 0.1;
    const droop = tier === 0 ? 1.0 : tier === 1 ? 1.45 : 1.68;
    const yaw = (i * 2.39996 + (rand() - 0.5) * 0.2) % (Math.PI * 2);
    const g = new THREE.PlaneGeometry(w, len, 2, 4).translate(0, len / 2, 0);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const t = pos.getY(v) / len;
      const x = pos.getX(v);
      const a = lift - t * droop;
      pos.setXYZ(
        v,
        x,
        Math.sin((lift + a) * 0.5) * t * len - Math.abs(x) * (0.38 + t * 0.18),
        Math.cos((lift + a) * 0.5) * t * len,
      );
    }
    g.computeVertexNormals();
    g.rotateY(yaw).translate(top[0], top[1], top[2]);
    fronds.push(g);
  }
  return { trunk, crown: mergeGeometries(fronds) };
}

function buildRoyalPalmGeometries() {
  const trunk = mergeGeometries([
    new THREE.CylinderGeometry(0.24, 0.34, 4.2, 8).translate(0, 2.1, 0),
    new THREE.CylinderGeometry(0.2, 0.25, 5.8, 8).translate(0, 7.0, 0),
    new THREE.CylinderGeometry(0.18, 0.21, 1.5, 8).translate(0, 10.6, 0),
  ]);
  const fronds = [];
  for (let i = 0; i < 11; i++) {
    const tier = i < 4 ? 0 : 1;
    const len = tier === 0 ? 3.3 : 4.0;
    const lift = tier === 0 ? 0.94 : 0.34;
    const droop = tier === 0 ? 0.9 : 1.3;
    const yaw = (i * 2.39996) % (Math.PI * 2);
    const g = new THREE.PlaneGeometry(1.16, len, 2, 4).translate(0, len / 2, 0);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const t = pos.getY(v) / len;
      const x = pos.getX(v);
      const a = lift - t * droop;
      pos.setXYZ(v, x, Math.sin((lift + a) * 0.5) * t * len - Math.abs(x) * 0.32, Math.cos((lift + a) * 0.5) * t * len);
    }
    g.computeVertexNormals();
    g.rotateY(yaw).translate(0, 11.2, 0);
    fronds.push(g);
  }
  return { trunk, crown: mergeGeometries(fronds) };
}

// Low-poly crisp Kerala vehicle geometries (+X forward, tires grounded at y = 0).
function buildCarGeometry({ len, width, bodyH, cabLen, cabH, cabOffX }) {
  return mergeGeometries([
    new THREE.BoxGeometry(len, bodyH, width).translate(0, 0.34 + bodyH / 2, 0),
    new THREE.BoxGeometry(cabLen, cabH, width * 0.88).translate(cabOffX, 0.34 + bodyH + cabH / 2 - 0.04, 0),
  ]);
}

function buildCarGlassGeometry({ cabLen, cabH, bodyH, width, cabOffX }) {
  return new THREE.BoxGeometry(cabLen * 1.015, cabH * 0.7, width * 0.905)
    .translate(cabOffX, 0.34 + bodyH + cabH * 0.46, 0);
}

function buildWheelCluster(wx, wz, r = 0.32, w = 0.2) {
  const g = new THREE.CylinderGeometry(r, r, w, 8);
  g.rotateX(Math.PI / 2);
  return mergeGeometries([
    g.clone().translate(wx, r, wz),
    g.clone().translate(wx, r, -wz),
    g.clone().translate(-wx, r, wz),
    g.clone().translate(-wx, r, -wz),
  ]);
}

function buildAutoBodyGeometry() {
  return mergeGeometries([
    new THREE.BoxGeometry(2.55, 0.62, 1.32).translate(0, 0.52, 0),
    new THREE.BoxGeometry(0.62, 0.78, 1.24).translate(0.92, 1.18, 0),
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
  return new THREE.BoxGeometry(10.84, 0.58, 2.55).translate(0, 1.18, 0);
}

function buildBusGlassGeometry() {
  return new THREE.BoxGeometry(10.4, 0.86, 2.56).translate(0.05, 2.08, 0);
}

const inEllipse = (x, z, rx, rz, pad = 0) => (
  (x * x) / ((rx + pad) * (rx + pad)) + (z * z) / ((rz + pad) * (rz + pad)) <= 1
);

export function buildPlaza({ group, addCollider, materials, lights, toWorld, localAngle = STADIUM_ANGLE }) {
  const plaza = new THREE.Group();
  plaza.name = 'JLN_Plaza';
  group.add(plaza);

  const registerBox = (x0, x1, z0, z1, extraRot = 0) => {
    if (!addCollider) return;
    if (localAngle === STADIUM_ANGLE) {
      addCollider(localBoxToCollider({ x0, x1, z0, z1 }, extraRot));
      return;
    }
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const w = toWorld ? toWorld(cx, cz) : { x: cx, z: cz };
    addCollider({ x: w.x, z: w.z, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2, r: -localAngle + extraRot });
  };

  const registerCircle = (lx, lz, radius) => {
    if (!addCollider) return;
    if (radius <= 2) {
      registerBox(lx - radius, lx + radius, lz - radius, lz + radius, 0);
      return;
    }
    if (localAngle === STADIUM_ANGLE) {
      for (const c of inscribedOctagonColliders(lx, lz, radius)) addCollider(c);
      return;
    }
    const h = radius * 0.7;
    registerBox(lx - h, lx + h, lz - h, lz + h, 0);
    registerBox(lx - h, lx + h, lz - h, lz + h, Math.PI / 4);
  };

  const uTime = { value: 0 };
  const rand = mulberry32(202611);

  // Shared plaza accent materials
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x3b6829, roughness: 0.96, metalness: 0.0 });
  const darkKerbMat = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.85 });
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xc2c9d0, roughness: 0.25, metalness: 0.86 });
  const trunkCoconutMat = new THREE.MeshStandardMaterial({ color: 0x8a7d6d, roughness: 0.94 });
  const trunkRoyalMat = new THREE.MeshStandardMaterial({ color: 0x9b9a94, roughness: 0.86 });
  const crownCoconutMat = makeSwayingFrondMaterial(uTime, 0x528231);
  const crownRoyalMat = makeSwayingFrondMaterial(uTime, 0x3d7330);
  const bougYellowMat = new THREE.MeshStandardMaterial({ color: 0xe6b41c, roughness: 0.82 });
  const bougMagentaMat = new THREE.MeshStandardMaterial({ color: 0xc42274, roughness: 0.82 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.92 });
  const darkGlassMat = new THREE.MeshStandardMaterial({ color: 0x163848, roughness: 0.08, metalness: 0.65 });
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x7d5d3f, roughness: 0.78 });
  const ballWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.3, metalness: 0.08 });
  const ballBlackMat = new THREE.MeshStandardMaterial({ color: 0x142238, roughness: 0.36, metalness: 0.16 });
  const canopyGlassMat = new THREE.MeshStandardMaterial({
    color: 0xcbe5f5,
    roughness: 0.14,
    metalness: 0.25,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
  });
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e6,
    emissive: 0xffd580,
    emissiveIntensity: 0.32,
    roughness: 0.25,
  });
  const uplightMat = new THREE.MeshStandardMaterial({
    color: 0xfff2c2,
    emissive: 0xffcb5c,
    emissiveIntensity: 0.4,
    roughness: 0.25,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x188cb8,
    roughness: 0.08,
    metalness: 0.35,
    transparent: true,
    opacity: 0.92,
  });
  const signGlowMat = (tex) => new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: 0xffffff,
    emissiveIntensity: 0.3,
    roughness: 0.36,
    metalness: 0.08,
  });

  if (lights) {
    lights.add(lampHeadMat, 2.35, 'plaza');
    lights.add(uplightMat, 2.1, 'monument');
  }

  // Base manicured stadium grounds lawn (y = 0.0)
  plaza.add(rectFlatMesh(-275, 275, -285, 275, 0.0, grassMat, 24));

  // Global instanced element buckets
  const kerbYellowMats = [];
  const kerbDarkMats = [];
  const bollardMats = [];
  const poleMats = [];
  const armMats = [];
  const lampMats = [];
  const cocoMats = [];
  const royalMats = [];
  const bougYelMats = [];
  const bougMagMats = [];
  const benchMats = [];

  // =========================================================================
  // 1. CONCOURSE, ELLIPTICAL RING ROAD, SIDEWALK & CARDINAL APPROACH ROADS
  // =========================================================================
  const { concourse, ringRoad, sidewalk, mainPlaza, approachRoads } = PLAZA;

  // Inner concourse paver promenade (y = 0.032)
  plaza.add(ellipticalRingMesh(
    concourse.innerRx, concourse.innerRz,
    concourse.outerRx, concourse.outerRz,
    0.032, materials.paverPlaza, 14, 96,
  ));

  // Outer sidewalk paver ring (y = 0.042)
  plaza.add(ellipticalRingMesh(
    sidewalk.innerRx, sidewalk.innerRz,
    sidewalk.outerRx, sidewalk.outerRz,
    0.042, materials.paverPlaza, 14, 96,
  ));

  // Main North VIP Plaza (y = 0.042)
  plaza.add(rectFlatMesh(mainPlaza.x0, mainPlaza.x1, mainPlaza.z0, mainPlaza.z1, 0.042, materials.paverPlaza, 14));

  // Completely open & drivable elliptical ring road asphalt (y = 0.055)
  plaza.add(ellipticalRingMesh(
    ringRoad.innerRx, ringRoad.innerRz,
    ringRoad.outerRx, ringRoad.outerRz,
    0.055, materials.asphalt, 18, 96,
  ));

  // Painted white edge stripes & dashed yellow center lane along ring road (y = 0.078)
  plaza.add(ellipticalRingMesh(ringRoad.innerRx + 0.5, ringRoad.innerRz + 0.5, ringRoad.innerRx + 0.85, ringRoad.innerRz + 0.85, 0.078, materials.markingWhite, 10, 96));
  plaza.add(ellipticalRingMesh(ringRoad.outerRx - 0.85, ringRoad.outerRz - 0.85, ringRoad.outerRx - 0.5, ringRoad.outerRz - 0.5, 0.078, materials.markingWhite, 10, 96));

  const dashMats = [];
  const dashCount = 72;
  for (let i = 0; i < dashCount; i++) {
    const a = (i / dashCount) * Math.PI * 2;
    const x = ringRoad.centerRx * Math.cos(a);
    const z = ringRoad.centerRz * Math.sin(a);
    dashMats.push(composeMat(x, 0.078, z, 0, ellipseTangentYaw(ringRoad.centerRx, ringRoad.centerRz, a), 0, 4.8, 0.02, 0.24));
  }
  const dashMesh = createInstanced(new THREE.BoxGeometry(1, 1, 1), materials.markingYellow, dashMats);
  if (dashMesh) plaza.add(dashMesh);

  // Cardinal approach roads (y = 0.058, sit cleanly over sidewalk & plaza!)
  for (const [key, seg] of Object.entries(approachRoads)) {
    const [x0, z0] = seg.from;
    const [x1, z1] = seg.to;
    plaza.add(roadSegmentMesh(x0, z0, x1, z1, seg.width, 0.058, materials.asphalt, 16));
    // Dashed centerline & edge markings
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;
    for (const s of [-1, 1]) {
      const off = seg.width / 2 - 0.45;
      plaza.add(roadSegmentMesh(x0 + nx * s * off, z0 + nz * s * off, x1 + nx * s * off, z1 + nz * s * off, 0.2, 0.08, materials.markingWhite));
    }
    for (let d = 6; d < len - 10; d += 10) {
      plaza.add(roadSegmentMesh(x0 + ux * d, z0 + uz * d, x0 + ux * (d + 4.5), z0 + uz * (d + 4.5), 0.2, 0.08, materials.markingYellow));
    }
    // Drive-in connector straight from north road to GATE-1 (0, -128)
    if (key === 'north') {
      plaza.add(roadSegmentMesh(0, -162, 0, -126, seg.width, 0.058, materials.asphalt, 16));
    }
  }

  // Painted zebra crossings across north approach road at VIP plaza & Gate 1
  for (const cz of [-212, -174]) {
    for (let sx = -5.6; sx <= 5.6; sx += 1.6) {
      plaza.add(rectFlatMesh(sx - 0.45, sx + 0.45, cz - 2.6, cz + 2.6, 0.082, materials.markingWhite));
    }
  }

  // Yellow/black Kerala-style kerb rings with clean gaps at the 4 approach roads & Gate 1
  const addEllipticalKerb = (rx, rz, count, isOuter) => {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const x = rx * Math.cos(a);
      const z = rz * Math.sin(a);
      // Leave generous openings at all 4 cardinal roads (north/south/east/west)
      if (Math.abs(x) < 11.5 && Math.abs(z) > rz * 0.85) continue;
      if (Math.abs(z) < 9.5 && Math.abs(x) > rx * 0.85) continue;
      const yaw = ellipseTangentYaw(rx, rz, a);
      const segLen = (2 * Math.PI * Math.hypot(rx * Math.sin(a), rz * Math.cos(a))) / count;
      const m = composeMat(x, 0.13, z, 0, yaw, 0, segLen * 1.02, 0.18, 0.34);
      if (i % 2 === 0) kerbYellowMats.push(m);
      else kerbDarkMats.push(m);

      // Stainless bollards on inner concourse kerb & streetlights on outer sidewalk
      if (!isOuter && i % 3 === 0) {
        bollardMats.push(composeMat(x * 0.985, 0.46, z * 0.985));
      }
      if (isOuter && i % 6 === 0) {
        const lx = x * 1.025;
        const lz = z * 1.025;
        poleMats.push(composeMat(lx, 4.3, lz));
        armMats.push(composeMat(lx * 0.992, 8.45, lz * 0.992, 0, yaw + Math.PI / 2, 0, 2.8, 1, 1));
        lampMats.push(composeMat(lx * 0.984, 8.32, lz * 0.984));
      }
    }
  };
  addEllipticalKerb(ringRoad.innerRx - 0.18, ringRoad.innerRz - 0.18, 144, false);
  addEllipticalKerb(ringRoad.outerRx + 0.18, ringRoad.outerRz + 0.18, 156, true);

  // =========================================================================
  // 2. WELCOME MONUMENT — Sculptural Football Plinth & Bilingual Sign
  // =========================================================================
  const wm = PLAZA.welcomeMonument; // (-32, -196, radius: 6.5) — clear of Gate 1 north lane!
  const monGroup = new THREE.Group();
  monGroup.name = 'JLN_WelcomeMonument';
  monGroup.position.set(wm.lx, 0, wm.lz);
  plaza.add(monGroup);

  const plinthBase = new THREE.Mesh(new THREE.CylinderGeometry(wm.radius, wm.radius + 0.4, 0.85, 8), materials.granite);
  plinthBase.position.y = 0.425;
  plinthBase.castShadow = true;
  plinthBase.receiveShadow = true;
  const basinRing = new THREE.Mesh(new THREE.CylinderGeometry(wm.radius - 0.6, wm.radius - 0.5, 0.92, 24), materials.blastersBlue);
  basinRing.position.y = 0.46;
  const waterDisc = new THREE.Mesh(new THREE.CircleGeometry(wm.radius - 0.95, 24), waterMat);
  waterDisc.rotation.x = -Math.PI / 2;
  waterDisc.position.y = 0.94;
  monGroup.add(plinthBase, basinRing, waterDisc);

  // Sculptural golden fins cradling a giant iconic football
  const cradleGroup = new THREE.Group();
  cradleGroup.position.y = 1.85;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.2, 1.35), materials.blastersYellow);
    fin.position.set(Math.cos(a) * 1.45, 0.95, Math.sin(a) * 1.45);
    fin.rotation.y = -a + Math.PI / 2;
    fin.rotation.x = -0.28;
    fin.castShadow = true;
    cradleGroup.add(fin);
  }
  const ballGroup = new THREE.Group();
  ballGroup.position.y = 3.15;
  const ballCore = new THREE.Mesh(new THREE.IcosahedronGeometry(2.05, 1), ballWhiteMat);
  ballCore.castShadow = true;
  const ballPanels = new THREE.Mesh(new THREE.IcosahedronGeometry(2.08, 0), ballBlackMat);
  ballPanels.scale.setScalar(0.995);
  ballGroup.add(ballCore, ballPanels);
  cradleGroup.add(ballGroup);
  monGroup.add(cradleGroup);

  // Uplight ring on plinth
  const monUplights = new THREE.Mesh(new THREE.TorusGeometry(wm.radius - 1.25, 0.14, 8, 24), uplightMat);
  monUplights.rotation.x = Math.PI / 2;
  monUplights.position.y = 0.98;
  monGroup.add(monUplights);

  // Bilingual monument sign board facing arriving visitors
  const wmTex = makeSignTexture({
    lines: [
      { text: 'KOCHI · JLN STADIUM', size: 58, color: '#facc15' },
      { text: 'HOME OF KERALA BLASTERS · മഞ്ഞപ്പട', size: 36, color: '#ffffff' },
    ],
    bg: '#0b3c8a',
    accent: '#facc15',
    border: '#facc15',
    width: 1024,
    height: 240,
  });
  const wmSignMat = signGlowMat(wmTex);
  if (lights) lights.add(wmSignMat, 1.3, 'monument');

  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(8.8, 2.2, 0.36), materials.darkSteel);
  signBoard.position.set(0, 1.9, wm.radius - 1.3);
  signBoard.castShadow = true;
  const signFront = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 1.95), wmSignMat);
  signFront.position.set(0, 1.9, wm.radius - 1.1);
  const signBack = signFront.clone();
  signBack.rotation.y = Math.PI;
  signBack.position.z = wm.radius - 1.5;
  monGroup.add(signBoard, signFront, signBack);

  registerCircle(wm.lx, wm.lz, wm.radius - 0.3);

  // =========================================================================
  // 3. TICKET BOOTHS, TURNSTILE CANOPIES & MATCHDAY KIOSKS
  // =========================================================================
  const buildTicketBooth = (lx, lz, yaw, label, mlLabel) => {
    const booth = new THREE.Group();
    booth.position.set(lx, 0, lz);
    booth.rotation.y = yaw;

    const base = new THREE.Mesh(new THREE.BoxGeometry(8.6, 3.1, 3.6), materials.blastersBlue);
    base.position.y = 1.55;
    base.castShadow = true;
    base.receiveShadow = true;
    const windowStrip = new THREE.Mesh(new THREE.BoxGeometry(7.6, 1.25, 0.14), materials.skyboxGlass);
    windowStrip.position.set(0, 1.7, 1.82);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.35, 5.2), materials.blastersYellow);
    roof.position.y = 3.28;
    roof.castShadow = true;
    const tex = makeSignTexture({
      lines: [
        { text: label, size: 46, color: '#0b3c8a' },
        { text: mlLabel, size: 30, color: '#111827' },
      ],
      bg: '#facc15',
      accent: '#0b3c8a',
      width: 1024,
      height: 160,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 0.92), signGlowMat(tex));
    sign.position.set(0, 3.3, 2.62);
    const signB = sign.clone();
    signB.rotation.y = Math.PI;
    signB.position.z = -2.62;
    if (lights) lights.add(sign.material, 0.95, 'plaza');
    booth.add(base, windowStrip, roof, sign, signB);
    plaza.add(booth);
    registerBox(lx - 4.5, lx + 4.5, lz - 2.1, lz + 2.1, yaw);
  };

  // Flanking booths tucked strictly inside concourse outside ring road inner kerb & clear of Gate 1 lane!
  buildTicketBooth(-25, -138, Math.PI, 'GATE 1 TICKETS', 'ടിക്കറ്റ് കൗണ്ടർ');
  buildTicketBooth(25, -138, Math.PI, 'VIP ENTRY DESK', 'വി.ഐ.പി പ്രവേശനം');
  buildTicketBooth(122, -24, Math.PI / 2, 'EAST GATE TICKETS', 'കിഴക്കൻ കൗണ്ടർ');
  buildTicketBooth(22, 138, 0, 'MANJAPPADA STAND', 'മഞ്ഞപ്പട ഗാലറി');
  buildTicketBooth(-122, 24, -Math.PI / 2, 'PRESS & MEDIA', 'മീഡിയ കൗണ്ടർ');

  // Food / Fan Merchandise Kiosks on North VIP Plaza (well clear of x=0 north lane & monument)
  const kioskSpecs = [
    [34, -192, 'MANJAPPADA STORE', 'ജേഴ്സി & ഫാൻ ഷോപ്പ്'],
    [34, -214, 'KOCHI CHAYA & SNACKS', 'ചായ & ലഘുഭക്ഷണം'],
    [-52, -214, 'REFRESHMENTS', 'കൂൾ ഡ്രിങ്ക്സ്'],
    [-52, -184, 'STADIUM INFO', 'വിവര കേന്ദ്രം'],
  ];
  for (const [kx, kz, title, ml] of kioskSpecs) {
    const k = new THREE.Group();
    k.position.set(kx, 0, kz);
    const body = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.9, 4.0), materials.granite);
    body.position.y = 1.45;
    body.castShadow = true;
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.72, 4.8), materials.blastersYellow);
    fascia.position.y = 3.2;
    fascia.castShadow = true;
    const tex = makeSignTexture({
      lines: [
        { text: title, size: 42, color: '#facc15' },
        { text: ml, size: 28, color: '#ffffff' },
      ],
      bg: '#0b3c8a',
      accent: '#facc15',
      width: 1024,
      height: 160,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 0.85), signGlowMat(tex));
    sign.position.set(0, 3.2, 2.42);
    const signBack = sign.clone();
    signBack.rotation.y = Math.PI;
    signBack.position.z = -2.42;
    if (lights) lights.add(sign.material, 0.85, 'plaza');
    k.add(body, fascia, sign, signBack);
    plaza.add(k);
    registerBox(kx - 3.6, kx + 3.6, kz - 2.2, kz + 2.2);
  }

  // Plaza seating benches along north VIP promenade
  for (const [bx, bz, byaw] of [
    [-16, -184, Math.PI / 2], [16, -184, -Math.PI / 2],
    [-16, -214, Math.PI / 2], [16, -214, -Math.PI / 2],
    [-16, -228, 0], [16, -228, 0],
  ]) {
    if (!onRoad(bx - 1.3, bx + 1.3, bz - 1.3, bz + 1.3)) benchMats.push(composeMat(bx, 0.44, bz, 0, byaw, 0));
  }

  // =========================================================================
  // 4. KALOOR METRO LINK WALKWAY & SHADE CANOPY
  // =========================================================================
  const mw = PLAZA.metroWalkway;
  const [mx0, mz0] = mw.from;
  const [mx1, mz1] = mw.to;
  const mLen = Math.hypot(mx1 - mx0, mz1 - mz0);
  const mAngle = Math.atan2(mz1 - mz0, mx1 - mx0);
  const metroGroup = new THREE.Group();
  metroGroup.name = 'JLN_MetroLink';
  metroGroup.position.set((mx0 + mx1) / 2, 0, (mz0 + mz1) / 2);
  metroGroup.rotation.y = -mAngle;
  plaza.add(metroGroup);

  const walkPad = new THREE.Mesh(new THREE.PlaneGeometry(mLen + 6, mw.width), materials.paverPlaza);
  walkPad.rotation.x = -Math.PI / 2;
  walkPad.position.y = 0.044;
  walkPad.receiveShadow = true;
  metroGroup.add(walkPad);

  // Curved glass & steel shade canopy spanning metro link walkway
  const canopyRoof = new THREE.Mesh(new THREE.BoxGeometry(mLen, 0.18, mw.width + 1.2), canopyGlassMat);
  canopyRoof.position.y = 4.65;
  metroGroup.add(canopyRoof);
  for (const side of [-1, 1]) {
    const trim = new THREE.Mesh(new THREE.BoxGeometry(mLen, 0.28, 0.25), side === -1 ? materials.blastersBlue : materials.blastersYellow);
    trim.position.set(0, 4.65, side * (mw.width / 2 + 0.55));
    metroGroup.add(trim);
  }
  const ribStep = 9;
  const ribCount = Math.floor(mLen / ribStep);
  for (let i = 0; i <= ribCount; i++) {
    const rx = -mLen / 2 + (i / ribCount) * mLen;
    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 4.6, 8), materials.steel);
      col.position.set(rx, 2.3, side * (mw.width / 2 - 0.1));
      col.castShadow = true;
      metroGroup.add(col);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, mw.width + 1.2), materials.steel);
    beam.position.set(rx, 4.55, 0);
    metroGroup.add(beam);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, mw.width * 0.65), lampHeadMat);
    strip.position.set(rx, 4.42, 0);
    metroGroup.add(strip);
  }

  // Metro entry portal sign at the north-west terminus
  const metroTex = makeSignTexture({
    lines: [
      { text: 'JLN STADIUM METRO STATION', size: 46, color: '#ffffff' },
      { text: 'കലൂർ സ്റ്റേഡിയം മെട്രോ · KOCHI METRO', size: 32, color: '#facc15' },
    ],
    bg: '#0d7e9c',
    accent: '#facc15',
    width: 1024,
    height: 180,
  });
  const metroSignMat = signGlowMat(metroTex);
  if (lights) lights.add(metroSignMat, 1.15, 'plaza');
  const mSign = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.75, mw.width + 0.8), materials.darkSteel);
  mSign.position.set(-mLen / 2, 5.55, 0);
  const mFace = new THREE.Mesh(new THREE.PlaneGeometry(mw.width + 0.4, 1.55), metroSignMat);
  mFace.rotation.y = -Math.PI / 2;
  mFace.position.set(-mLen / 2 - 0.18, 5.55, 0);
  const mFaceB = mFace.clone();
  mFaceB.rotation.y = Math.PI / 2;
  mFaceB.position.x = -mLen / 2 + 0.18;
  metroGroup.add(mSign, mFace, mFaceB);

  // =========================================================================
  // 5. SURFACE PARKING LOTS & INSTANCED MATCHDAY KERALA VEHICLES
  // =========================================================================
  const parkingGroup = new THREE.Group();
  parkingGroup.name = 'JLN_Parking';
  plaza.add(parkingGroup);

  const stripeMats = [];
  const sedanMats = [];
  const sedanColors = [];
  const suvMats = [];
  const suvColors = [];
  const autoMats = [];
  const busMats = [];

  const sedanPalette = [
    new THREE.Color(0xf4f4f2),
    new THREE.Color(0xd2d6dc),
    new THREE.Color(0xb8292f),
    new THREE.Color(0x1f4b82),
    new THREE.Color(0x5b626a),
    new THREE.Color(0xe6b41c), // Fan yellow!
  ];
  const suvPalette = [
    new THREE.Color(0xf5f5f3),
    new THREE.Color(0xc9cdd2),
    new THREE.Color(0x3a4148),
    new THREE.Color(0x78624d),
  ];

  // Split parking wings around cardinal approach roads so zero cars/stripes cross roads!
  const wings = [
    { x0: -242, x1: -172, z0: -92, z1: -12, axis: 'x', hasBus: false }, // West North
    { x0: -242, x1: -172, z0: 12, z1: 92, axis: 'x', hasBus: false },   // West South
    { x0: 172, x1: 242, z0: -92, z1: -12, axis: 'x', hasBus: false },   // East North
    { x0: 172, x1: 242, z0: 12, z1: 92, axis: 'x', hasBus: true },      // East South (Coach bay)
    { x0: -92, x1: -12, z0: 188, z1: 242, axis: 'z', hasBus: false },   // South West
    { x0: 12, x1: 92, z0: 188, z1: 242, axis: 'z', hasBus: true },      // South East (Coach bay)
  ];

  const stallW = 3.1;
  const stallD = 5.4;
  for (const w of wings) {
    parkingGroup.add(rectFlatMesh(w.x0, w.x1, w.z0, w.z1, 0.036, materials.asphalt, 18));

    if (w.axis === 'x') {
      // Double-loaded rows running along Z inside east/west wings
      const xStep = 19;
      for (let xc = w.x0 + 12; xc <= w.x1 - 12; xc += xStep) {
        const zA = w.z0 + 6;
        const zB = w.z1 - 6;
        stripeMats.push(composeMat(xc, 0.072, (zA + zB) / 2, 0, 0, 0, 0.14, 0.02, zB - zA));
        poleMats.push(composeMat(xc, 4.3, (zA + zB) / 2));
        armMats.push(composeMat(xc, 8.45, (zA + zB) / 2, 0, 0, 0, 2.8, 1, 1));
        lampMats.push(composeMat(xc - 1.25, 8.32, (zA + zB) / 2));
        lampMats.push(composeMat(xc + 1.25, 8.32, (zA + zB) / 2));

        let rowOccupied = false;
        for (const side of [-1, 1]) {
          const sx = xc + side * (stallD / 2 + 0.15);
          for (let sz = zA; sz <= zB; sz += stallW) {
            stripeMats.push(composeMat(sx, 0.072, sz, 0, 0, 0, stallD, 0.02, 0.12));
            if (sz + stallW <= zB && rand() < 0.72) {
              rowOccupied = true;
              const yaw = (side === -1 ? 0 : Math.PI) + (rand() - 0.5) * 0.06;
              if (rand() < 0.32) {
                suvMats.push(composeMat(sx, 0.04, sz + stallW / 2, 0, yaw, 0));
                suvColors.push(suvPalette[Math.floor(rand() * suvPalette.length)]);
              } else {
                sedanMats.push(composeMat(sx, 0.04, sz + stallW / 2, 0, yaw, 0));
                sedanColors.push(sedanPalette[Math.floor(rand() * sedanPalette.length)]);
              }
            }
          }
        }
        if (rowOccupied) registerBox(xc - 4.8, xc + 4.8, zA, zB);
      }
      if (w.hasBus) {
        for (let bz = w.z0 + 18; bz <= w.z1 - 18; bz += 16) {
          busMats.push(composeMat(w.x1 - 9, 0.04, bz, 0, Math.PI / 2, 0));
        }
        registerBox(w.x1 - 11.2, w.x1 - 6.8, w.z0 + 12, w.z1 - 12);
      }
    } else {
      // South wing rows running along X
      const zStep = 19;
      for (let zc = w.z0 + 11; zc <= w.z1 - 11; zc += zStep) {
        if (w.hasBus && zc > w.z1 - 24) {
          for (let bx = w.x0 + 16; bx <= w.x1 - 16; bx += 16) {
            busMats.push(composeMat(bx, 0.04, zc, 0, 0, 0));
          }
          registerBox(w.x0 + 10, w.x1 - 10, zc - 2.2, zc + 2.2);
          continue;
        }
        const xA = w.x0 + 6;
        const xB = w.x1 - 6;
        stripeMats.push(composeMat((xA + xB) / 2, 0.072, zc, 0, 0, 0, xB - xA, 0.02, 0.14));
        poleMats.push(composeMat((xA + xB) / 2, 4.3, zc));
        lampMats.push(composeMat((xA + xB) / 2, 8.55, zc));
        let rowOccupied = false;
        for (const side of [-1, 1]) {
          const sz = zc + side * (stallD / 2 + 0.15);
          for (let sx = xA; sx <= xB; sx += stallW) {
            stripeMats.push(composeMat(sx, 0.072, sz, 0, 0, 0, 0.12, 0.02, stallD));
            if (sx + stallW <= xB && rand() < 0.72 && !onRoad(sx, sx + stallW, sz - stallD / 2, sz + stallD / 2)) {
              rowOccupied = true;
              const yaw = (side === -1 ? Math.PI / 2 : -Math.PI / 2) + (rand() - 0.5) * 0.06;
              if (rand() < 0.34) {
                suvMats.push(composeMat(sx + stallW / 2, 0.04, sz, 0, yaw, 0));
                suvColors.push(suvPalette[Math.floor(rand() * suvPalette.length)]);
              } else {
                sedanMats.push(composeMat(sx + stallW / 2, 0.04, sz, 0, yaw, 0));
                sedanColors.push(sedanPalette[Math.floor(rand() * sedanPalette.length)]);
              }
            }
          }
        }
        let end = xB; // a mapped road cuts across the end of the south-west rows
        while (end > xA && onRoad(xA, end, zc - 4.8, zc + 4.8)) end -= stallW;
        if (rowOccupied) registerBox(xA, end, zc - 4.8, zc + 4.8);
      }
    }
  }

  // Auto-rickshaw stand bay near North-East VIP Plaza edge
  for (let i = 0; i < 6; i++) {
    autoMats.push(composeMat(48 + (i % 3) * 3.4, 0.04, -182 - Math.floor(i / 3) * 3.8, 0, Math.PI, 0));
  }
  registerBox(46, 57, -188, -180);

  const stripesMesh = createInstanced(new THREE.BoxGeometry(1, 1, 1), materials.markingWhite, stripeMats);
  if (stripesMesh) parkingGroup.add(stripesMesh);

  const vehBodyMat = new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.28 });
  const autoYellowMat = new THREE.MeshStandardMaterial({ color: 0xf0b818, roughness: 0.45, metalness: 0.12 });
  const autoBlackMat = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.65 });
  const busYellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42, metalness: 0.12 });
  const busBlueMat = new THREE.MeshStandardMaterial({ color: 0x0b3c8a, roughness: 0.38, metalness: 0.2 });

  const sedanSpec = { len: 4.35, width: 1.76, bodyH: 0.62, cabLen: 2.25, cabH: 0.56, cabOffX: -0.18 };
  const suvSpec = { len: 4.7, width: 1.88, bodyH: 0.78, cabLen: 2.95, cabH: 0.68, cabOffX: -0.35 };
  const sedanWheels = buildWheelCluster(1.38, 0.84, 0.32, 0.2);
  const suvWheels = buildWheelCluster(1.5, 0.9, 0.36, 0.24);
  const busWheels = buildWheelCluster(3.4, 1.2, 0.48, 0.28);

  [
    createInstanced(buildCarGeometry(sedanSpec), vehBodyMat, sedanMats, { colors: sedanColors, castShadow: true }),
    createInstanced(buildCarGlassGeometry(sedanSpec), darkGlassMat, sedanMats),
    createInstanced(sedanWheels, tireMat, sedanMats),

    createInstanced(buildCarGeometry(suvSpec), vehBodyMat, suvMats, { colors: suvColors, castShadow: true }),
    createInstanced(buildCarGlassGeometry(suvSpec), darkGlassMat, suvMats),
    createInstanced(suvWheels, tireMat, suvMats),

    createInstanced(buildAutoBodyGeometry(), autoYellowMat, autoMats, { castShadow: true }),
    createInstanced(buildAutoCanopyGeometry(), autoBlackMat, autoMats, { castShadow: true }),

    createInstanced(buildBusBodyGeometry(), busYellowMat, busMats, { castShadow: true }),
    createInstanced(buildBusStripeGeometry(), busBlueMat, busMats),
    createInstanced(buildBusGlassGeometry(), darkGlassMat, busMats),
    createInstanced(busWheels, tireMat, busMats),
  ].forEach((m) => { if (m) parkingGroup.add(m); });

  // =========================================================================
  // 6. TROPICAL PALMS & BOUGAINVILLEA LANDSCAPING (Blending into Kaloor)
  // =========================================================================
  // Royal palm avenue lining the north VIP plaza
  for (let z = -230; z <= -180; z += 16) {
    for (const [x, shrubs] of [[-14.5, bougYelMats], [14.5, bougMagMats]]) {
      const palm = composeMat(x, 0.04, z, 0, rand() * 6.28, 0, 0.92, 0.94 + rand() * 0.14, 0.92);
      const shrub = composeMat(x, 0.52, z + 5, 0, rand() * 6.28, 0, 1.05, 0.65, 1.05);
      if (!onRoad(x - 0.6, x + 0.6, z - 0.6, z + 0.6)) royalMats.push(palm);
      if (!onRoad(x - 1.2, x + 1.2, z + 3.8, z + 6.2)) shrubs.push(shrub);
    }
  }

  // Ornamental shrubs around welcome monument base
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    (i % 2 === 0 ? bougYelMats : bougMagMats).push(composeMat(
      wm.lx + Math.cos(a) * (wm.radius + 1.4),
      0.48,
      wm.lz + Math.sin(a) * (wm.radius + 1.4),
      0, a, 0, 1.15, 0.6, 1.15,
    ));
  }

  // Outer perimeter coconut & royal palms strictly outside ring road, parking, roads & metro link
  const isBlocked = (x, z) => {
    if (inEllipse(x, z, ringRoad.outerRx, ringRoad.outerRz, 9)) return true; // Bowl, concourse, ring road, sidewalk
    if (x >= -78 && x <= 78 && z >= -242 && z <= -160) return true; // Main VIP plaza
    if (x >= -14 && x <= 14 && z >= -285 && z <= 275) return true;  // North & south approach roads
    if (z >= -14 && z <= 14 && Math.abs(x) <= 275) return true;     // East & west approach roads
    if (x >= -252 && x <= -164 && z >= -100 && z <= 100) return true; // West parking
    if (x >= 164 && x <= 252 && z >= -100 && z <= 100) return true;   // East parking
    if (x >= -102 && x <= 102 && z >= 180 && z <= 252) return true;   // South parking
    if (onRoad(x - 0.6, x + 0.6, z - 0.6, z + 0.6)) return true;
    // Keep metro link corridor clear
    if (x >= -112 && x <= -20 && z >= -290 && z <= -220) return true;
    // Keep floodlight bases clear just in case
    for (const fl of BOWL.floodlights) {
      if (Math.hypot(x - fl.lx, z - fl.lz) < fl.baseRadius + 6) return true;
    }
    return false;
  };

  for (let x = -265; x <= 265; x += 22) {
    for (let z = -265; z <= 265; z += 22) {
      const tx = x + (rand() - 0.5) * 9;
      const tz = z + (rand() - 0.5) * 9;
      if (isBlocked(tx, tz)) continue;
      const sc = 0.85 + rand() * 0.38;
      if (rand() < 0.72) {
        cocoMats.push(composeMat(tx, 0, tz, 0, rand() * 6.28, 0, sc, 0.86 + rand() * 0.3, sc));
      } else {
        royalMats.push(composeMat(tx, 0, tz, 0, rand() * 6.28, 0, sc, 0.9 + rand() * 0.25, sc));
      }
      registerCircle(tx, tz, 0.45);
    }
  }

  // Instantiate all shared furniture, greenery, kerbs & matchday streetlights
  const cocoGeo = buildCoconutPalmGeometries();
  const royalGeo = buildRoyalPalmGeometries();
  const shrubGeo = new THREE.IcosahedronGeometry(1.1, 0);
  const benchGeo = mergeGeometries([
    new THREE.BoxGeometry(2.6, 0.14, 0.62).translate(0, 0.08, 0),
    new THREE.BoxGeometry(2.6, 0.42, 0.12).translate(0, 0.34, -0.26),
    new THREE.BoxGeometry(0.16, 0.44, 0.52).translate(-1.05, -0.2, 0),
    new THREE.BoxGeometry(0.16, 0.44, 0.52).translate(1.05, -0.2, 0),
  ]);

  [
    createInstanced(new THREE.BoxGeometry(1, 1, 1), materials.curbYellow, kerbYellowMats),
    createInstanced(new THREE.BoxGeometry(1, 1, 1), darkKerbMat, kerbDarkMats),
    createInstanced(new THREE.CylinderGeometry(0.09, 0.11, 0.92, 8), bollardMat, bollardMats),
    createInstanced(new THREE.CylinderGeometry(0.09, 0.14, 8.6, 6), materials.steel, poleMats),
    createInstanced(new THREE.BoxGeometry(1, 0.12, 0.12), materials.steel, armMats),
    createInstanced(new THREE.BoxGeometry(0.68, 0.16, 0.32), lampHeadMat, lampMats),
    createInstanced(cocoGeo.trunk, trunkCoconutMat, cocoMats, { castShadow: true }),
    createInstanced(cocoGeo.crown, crownCoconutMat, cocoMats, { castShadow: true }),
    createInstanced(royalGeo.trunk, trunkRoyalMat, royalMats, { castShadow: true }),
    createInstanced(royalGeo.crown, crownRoyalMat, royalMats, { castShadow: true }),
    createInstanced(shrubGeo, bougYellowMat, bougYelMats),
    createInstanced(shrubGeo, bougMagentaMat, bougMagMats),
    createInstanced(benchGeo, benchMat, benchMats, { castShadow: true }),
  ].forEach((m) => { if (m) plaza.add(m); });

  return {
    update(t, _dt, lightState) {
      uTime.value = t;
      // Subtle slow spin on the sculptural welcome football centerpiece
      ballGroup.rotation.y = t * 0.28;
      // Subtle breathing uplight shimmer if called without light registry
      if (!lights && lightState && typeof lightState.night === 'number') {
        lampHeadMat.emissiveIntensity = 0.32 + lightState.night * 2.1;
        uplightMat.emissiveIntensity = 0.35 + lightState.night * 1.9;
      }
    },
  };
}

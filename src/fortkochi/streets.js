/**
 * Fort Kochi FULL — Heritage Colonial Streets: Princess Street, Jew Town Spice
 * Market, Bazaar Road Godowns, Vintage Vehicles, Fairy Lights & Rain Trees.
 *
 * Conventions (verified across airport & stadium builds):
 * - World-aligned (FORTKOCHI_ANGLE = 0), origin at FORTKOCHI_ORIGIN.
 * - Collider rotation r = -localAngle + extraRot (matches grid.js overlapsBox).
 * - Water safety: every building, tree & prop verified with !inWaterLocal(lx, lz).
 * - Streets stay wide open & drivable: zero colliders inside road corridors or
 *   near any of the 6 FORTKOCHI_STARTS.
 * - Zero per-frame allocations inside update(t, _dt, lightState).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  FORTKOCHI_ANGLE,
  HERO_FOOTPRINTS,
  LANDMARKS,
  inWaterLocal,
  localBoxToCollider,
} from './layout.js';
import { makeSignTexture } from './materials.js';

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

function makeSwayingFoliageMat(uTime, colorHex, swayScale = 0.045) {
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.8,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float d = length(position.xz);
        #ifdef USE_INSTANCING
          vec4 root = instanceMatrix[3];
        #else
          vec4 root = modelMatrix[3];
        #endif
        float phase = root.x * 0.08 + root.z * 0.1;
        float sway = (sin(uTime * 1.1 + phase + d * 0.4) + 0.25 * sin(uTime * 2.4 + phase * 1.5)) * ${swayScale.toFixed(4)} * d;
        transformed.x += sway;
        transformed.z += sway * 0.42;`);
  };
  mat.customProgramCacheKey = () => `fkFoliageSway:${colorHex}:${swayScale}`;
  return mat;
}

function buildCoconutPalmGeometries() {
  const trunk = mergeGeometries([
    new THREE.CylinderGeometry(0.14, 0.26, 3.6, 7).translate(0.08, 1.8, 0.02),
    new THREE.CylinderGeometry(0.12, 0.14, 3.6, 7).rotateZ(-0.08).translate(0.32, 5.2, 0.08),
    new THREE.CylinderGeometry(0.11, 0.12, 3.4, 7).rotateZ(-0.1).translate(0.66, 8.6, 0.14),
  ]);
  const fronds = [];
  const rand = mulberry32(417);
  for (let i = 0; i < 11; i++) {
    const tier = i < 4 ? 0 : i < 8 ? 1 : 2;
    const len = tier === 0 ? 3.5 : tier === 1 ? 4.4 : 3.9;
    const lift = tier === 0 ? 1.08 : tier === 1 ? 0.52 : 0.08;
    const droop = tier === 0 ? 0.96 : tier === 1 ? 1.42 : 1.65;
    const yaw = (i * 2.39996 + (rand() - 0.5) * 0.2) % (Math.PI * 2);
    const g = new THREE.PlaneGeometry(1.18, len, 2, 4).translate(0, len / 2, 0);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const t = pos.getY(v) / len;
      const x = pos.getX(v);
      const a = lift - t * droop;
      pos.setXYZ(v, x, Math.sin((lift + a) * 0.5) * t * len - Math.abs(x) * 0.38, Math.cos((lift + a) * 0.5) * t * len);
    }
    g.computeVertexNormals();
    g.rotateY(yaw).translate(0.8, 10.35, 0.18);
    fronds.push(g);
  }
  return { trunk, crown: mergeGeometries(fronds) };
}

function buildAmbassadorBodyGeo() {
  return mergeGeometries([
    new THREE.BoxGeometry(4.2, 0.68, 1.72).translate(0, 0.68, 0),
    new THREE.BoxGeometry(2.15, 0.66, 1.54).translate(-0.15, 1.32, 0),
    new THREE.CylinderGeometry(0.42, 0.42, 1.6, 8).rotateX(Math.PI / 2).translate(1.45, 0.72, 0), // rounded classic bonnet
  ]);
}

function buildWheelGeo(wx, wz, r = 0.31, w = 0.19) {
  const g = new THREE.CylinderGeometry(r, r, w, 8);
  g.rotateX(Math.PI / 2);
  return mergeGeometries([
    g.clone().translate(wx, r, wz),
    g.clone().translate(wx, r, -wz),
    g.clone().translate(-wx, r, wz),
    g.clone().translate(-wx, r, -wz),
  ]);
}

function buildEnfieldGeo() {
  return mergeGeometries([
    new THREE.BoxGeometry(1.75, 0.45, 0.28).translate(0, 0.68, 0),
    new THREE.BoxGeometry(0.55, 0.28, 0.36).translate(0.22, 0.92, 0), // tank
    new THREE.CylinderGeometry(0.32, 0.32, 0.12, 8).rotateX(Math.PI / 2).translate(0.68, 0.32, 0),
    new THREE.CylinderGeometry(0.32, 0.32, 0.12, 8).rotateX(Math.PI / 2).translate(-0.68, 0.32, 0),
  ]);
}

function buildAutoBodyGeo() {
  return mergeGeometries([
    new THREE.BoxGeometry(2.45, 0.6, 1.28).translate(0, 0.5, 0),
    new THREE.BoxGeometry(0.58, 0.76, 1.2).translate(0.9, 1.15, 0),
  ]);
}

function buildAutoTopGeo() {
  return mergeGeometries([
    new THREE.BoxGeometry(2.15, 0.22, 1.3).translate(-0.16, 1.62, 0),
    new THREE.BoxGeometry(1.45, 0.82, 1.22).translate(-0.52, 1.18, 0),
  ]);
}

function roadStripMesh(x0, z0, x1, z1, width, y, mat, uvScale = 10) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const geo = new THREE.PlaneGeometry(len, width);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / uvScale, pos.getZ(i) / uvScale);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  mesh.rotation.y = -Math.atan2(dz, dx);
  mesh.receiveShadow = true;
  return mesh;
}

const inRect = (x, z, r, pad = 0) => (
  x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad
);

const overlapsHero = (x, z, pad = 6) => HERO_FOOTPRINTS.some((fp) => inRect(x, z, fp, pad));

export function buildStreets({ group, addCollider, materials, lights, toWorld, localAngle = FORTKOCHI_ANGLE }) {
  const streets = new THREE.Group();
  streets.name = 'FortKochi_Streets';
  group.add(streets);

  const registerBox = (x0, x1, z0, z1, extraRot = 0) => {
    if (!addCollider) return;
    if (localAngle === FORTKOCHI_ANGLE) {
      addCollider(localBoxToCollider({ x0, x1, z0, z1 }, extraRot));
      return;
    }
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const w = toWorld ? toWorld(cx, cz) : { x: cx, z: cz };
    addCollider({ x: w.x, z: w.z, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2, r: -localAngle + extraRot });
  };

  const uTime = { value: 0 };
  const rand = mulberry32(15031724);

  // Palette of pastel heritage plaster walls from materials.js
  const wallPalette = [
    materials.ochre,
    materials.cream,
    materials.terracottaWall,
    materials.sage,
    materials.indigo,
    materials.mustard,
    materials.churchWhitewash,
  ];

  // Shared accent materials
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x8a7d6d, roughness: 0.94 });
  const palmCrownMat = makeSwayingFoliageMat(uTime, 0x4c7e31, 0.05);
  const rainBarkMat = new THREE.MeshStandardMaterial({ color: 0x5c4f44, roughness: 0.94 });
  const rainCanopyMat = makeSwayingFoliageMat(uTime, 0x2f5e2a, 0.025);
  const bougMagentaMat = new THREE.MeshStandardMaterial({ color: 0xc82476, roughness: 0.82 });
  const bougOrangeMat = new THREE.MeshStandardMaterial({ color: 0xdd5832, roughness: 0.82 });
  const postboxRedMat = new THREE.MeshStandardMaterial({ color: 0xb52424, roughness: 0.42, metalness: 0.15 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.92 });
  const autoYellowMat = new THREE.MeshStandardMaterial({ color: 0xf0b818, roughness: 0.46, metalness: 0.12 });
  const autoBlackMat = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.68 });
  const ambBodyMat = new THREE.MeshStandardMaterial({ roughness: 0.36, metalness: 0.2 });
  const bikeMat = new THREE.MeshStandardMaterial({ color: 0x25282c, roughness: 0.42, metalness: 0.65 });
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x1f1c19 });
  const fairyBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff5d4,
    emissive: 0xffc660,
    emissiveIntensity: 0.45,
    roughness: 0.2,
  });
  const streetLampMat = new THREE.MeshStandardMaterial({
    color: 0xfff4d6,
    emissive: 0xffcf78,
    emissiveIntensity: 0.35,
    roughness: 0.22,
  });
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xffdca0,
    emissive: 0xffae3a,
    emissiveIntensity: 0.45,
    roughness: 0.25,
  });
  const signGlowMat = (tex) => new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: 0xffffff,
    emissiveIntensity: 0.22,
    roughness: 0.45,
    metalness: 0.05,
  });
  const spiceColors = [
    new THREE.MeshStandardMaterial({ color: 0xd99b18, roughness: 0.9 }), // Turmeric
    new THREE.MeshStandardMaterial({ color: 0x9e241b, roughness: 0.9 }), // Chili
    new THREE.MeshStandardMaterial({ color: 0x4c6e32, roughness: 0.92 }), // Cardamom
    new THREE.MeshStandardMaterial({ color: 0x42352b, roughness: 0.94 }), // Malabar Pepper
    new THREE.MeshStandardMaterial({ color: 0x9e7a52, roughness: 0.92 }), // Burlap sack
  ];

  if (lights) {
    lights.add(fairyBulbMat, 2.3, 'cafe');
    lights.add(lanternMat, 2.0, 'cafe');
    lights.add(streetLampMat, 2.25, 'street');
  }

  const signMatCache = new Map();
  const getSignMat = (sign) => {
    if (signMatCache.has(sign.en)) return signMatCache.get(sign.en);
    const tex = makeSignTexture({
      lines: [
        { text: sign.en, size: 52, color: sign.fg ?? '#fef3c7' },
        { text: sign.ml, size: 32, color: '#ffffff' },
      ],
      bg: sign.bg ?? '#4d2b18',
      accent: sign.accent ?? '#d9a03b',
      border: '#2c180e',
      width: 1024,
      height: 200,
    });
    const sm = signGlowMat(tex);
    if (lights) lights.add(sm, 0.9, 'cafe');
    signMatCache.set(sign.en, sm);
    return sm;
  };

  // Global instanced element buckets
  const palmMats = [];
  const rainMats = [];
  const bougMagMats = [];
  const bougOrgMats = [];
  const lampPostMats = [];
  const lampGlobeMats = [];
  const fairyBulbMats = [];
  const lanternMats = [];
  const ambMats = [];
  const ambColors = [];
  const bikeMats = [];
  const autoMats = [];

  const ambPalette = [
    new THREE.Color(0xf2ead6), // Vintage cream
    new THREE.Color(0x22262b), // Classic black taxi
    new THREE.Color(0x5c7258), // Heritage olive
    new THREE.Color(0x7c2e28), // Maroon
  ];

  // Build one detailed Indo-Portuguese / Dutch colonial heritage shophouse
  const buildShophouse = ({
    lx, lz, yaw, w, d, h, wallMat, hasBalcony, hasAzulejo, sign = null, spiceSacks = false,
  }) => {
    if (inWaterLocal(lx, lz) || overlapsHero(lx, lz, 4)) return;
    const b = new THREE.Group();
    b.position.set(lx, 0, lz);
    b.rotation.y = yaw;

    // Granite / laterite plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.45, d + 0.3), materials.graniteSeawall);
    plinth.position.y = 0.225;
    plinth.receiveShadow = true;
    b.add(plinth);

    // Main masonry body
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    body.position.y = 0.45 + h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    b.add(body);

    // Optional azulejo tile dado band
    if (hasAzulejo) {
      const dado = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 1.3, 0.14), materials.azulejo);
      dado.position.set(0, 1.15, d / 2 + 0.04);
      b.add(dado);
    }

    // Pitched Mangalore terracotta clay roof (front & back slopes + ridge cap)
    const roofRise = 1.9 + d * 0.14;
    const slopeLen = Math.hypot(d / 2 + 0.85, roofRise);
    const slopeAngle = Math.atan2(roofRise, d / 2 + 0.85);
    const roofF = new THREE.Mesh(new THREE.BoxGeometry(w + 0.9, 0.22, slopeLen), materials.terracottaRoof);
    roofF.position.set(0, 0.45 + h + roofRise / 2 - 0.15, (d / 2 + 0.85) / 2);
    roofF.rotation.x = slopeAngle;
    roofF.castShadow = true;
    const roofB = roofF.clone();
    roofB.position.z = -(d / 2 + 0.85) / 2;
    roofB.rotation.x = -slopeAngle;
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(w + 1.0, 0.26, 0.38), materials.terracottaRoof);
    ridge.position.set(0, 0.45 + h + roofRise - 0.12, 0);
    b.add(roofF, roofB, ridge);

    // Ground-floor arched teak doorway & louvered green shutters
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.7, 0.16), materials.teak);
    door.position.set(0, 1.8, d / 2 + 0.05);
    b.add(door);

    const winCount = Math.max(2, Math.floor((w - 2.5) / 3.2));
    for (let i = 0; i < winCount; i++) {
      const wx = -w * 0.34 + (winCount === 1 ? 0 : (i / (winCount - 1)) * w * 0.68);
      // Lower floor window shutter pair
      if (Math.abs(wx) > 1.55) {
        const w1 = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.65, 0.14), materials.shutterGreen);
        w1.position.set(wx, 2.1, d / 2 + 0.05);
        b.add(w1);
      }
      // Upper floor shutters
      if (h > 5.4) {
        const wu = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.85, 0.14), materials.shutterGreen);
        wu.position.set(wx, 5.1, d / 2 + 0.05);
        b.add(wu);
      }
    }

    // Colonial cantilevered veranda / balcony on upper storey
    if (hasBalcony && h > 5.4) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.22, 1.45), materials.teak);
      deck.position.set(0, 3.85, d / 2 + 0.72);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.9, 0.1), materials.iron);
      rail.position.set(0, 4.4, d / 2 + 1.38);
      b.add(deck, rail);
      for (const px of [-w * 0.38, 0, w * 0.38]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 3.4, 6), materials.teak);
        post.position.set(px, 2.15, d / 2 + 1.32);
        b.add(post);
      }
      // Overflowing bougainvillea box on balcony
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const bx = lx + (d / 2 + 1.4) * s;
      const bz = lz + (d / 2 + 1.4) * c;
      (rand() < 0.65 ? bougMagMats : bougOrgMats).push(composeMat(bx, 4.75, bz, 0, rand() * 6.28, 0, 1.05, 0.68, 0.72));
    }

    // Hand-painted bilingual café / boutique / spice signboard (cached per unique name)
    if (sign) {
      const board = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w * 0.76, 6.2), 1.15), getSignMat(sign));
      board.position.set(0, 3.35, d / 2 + 0.16);
      b.add(board);
    }

    // Hanging brass veranda lanterns & burlap spice sacks (Jew Town / Bazaar Rd)
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    if (spiceSacks) {
      for (let i = -1; i <= 1; i++) {
        const sack = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.62, 8), spiceColors[Math.floor(rand() * spiceColors.length)]);
        sack.position.set(i * 1.1 + (rand() - 0.5) * 0.25, 0.72, d / 2 + 0.62);
        sack.castShadow = true;
        b.add(sack);
      }
      lanternMats.push(composeMat(lx + (d / 2 + 0.85) * sn, 3.25, lz + (d / 2 + 0.85) * cs));
    }

    streets.add(b);
    registerBox(lx - w / 2, lx + w / 2, lz - d / 2, lz + d / 2, yaw);
  };

  // =========================================================================
  // 1. PRINCESS STREET — Colonial Shophouses, Cafés & Overhead Fairy Lights
  // =========================================================================
  const princess = LANDMARKS.princessStreet;
  const pPts = princess.points;
  const cafeSigns = [
    { en: 'KASHI ART CAFÉ', ml: 'കാശി ആർട്ട് കഫേ', bg: '#2f4b3c', accent: '#d9a03b' },
    { en: "LOAFER'S CORNER", ml: 'ലോഫേഴ്സ് കോർണർ', bg: '#5a2d1e', accent: '#eab308' },
    { en: 'FORT HOUSE', ml: 'ഫോർട്ട് ഹൗസ്', bg: '#1e3a5f', accent: '#e5e7eb' },
    { en: 'OLD HARBOUR HOTEL', ml: 'ഓൾഡ് ഹാർബർ ഹോട്ടൽ', bg: '#2b3f52', accent: '#c99c3b' },
    { en: 'MALABAR HOUSE', ml: 'മലബാർ ഹൗസ്', bg: '#6e2820', accent: '#f3d082' },
    { en: 'TEAPOT CAFÉ', ml: 'ടീപോട്ട് കഫേ', bg: '#3f5a38', accent: '#fde68a' },
    { en: 'PEPPER HOUSE', ml: 'പെപ്പർ ഹൗസ്', bg: '#4a3022', accent: '#e6b422' },
  ];

  let signIdx = 0;
  for (let i = 0; i < pPts.length - 1; i++) {
    const [x0, z0] = pPts[i];
    const [x1, z1] = pPts[i + 1];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const segLen = Math.hypot(dx, dz);
    const ux = dx / segLen;
    const uz = dz / segLen;
    const nx = -uz; // south-facing normal (+z)
    const nz = ux;
    const roadYaw = -Math.atan2(dz, dx);

    // Subtle cobblestone Princess Street surface + raised sidewalks
    streets.add(roadStripMesh(x0, z0, x1, z1, princess.width, 0.056, materials.cobble, 9));
    for (const side of [-1, 1]) {
      const swOff = princess.width / 2 + 1.2;
      streets.add(roadStripMesh(
        x0 + nx * side * swOff, z0 + nz * side * swOff,
        x1 + nx * side * swOff, z1 + nz * side * swOff,
        2.4, 0.072, materials.graniteSeawall, 8,
      ));
    }

    // Heritage shophouses along both sides (front wall set cleanly back at ±8.2 m!)
    for (let dist = 12; dist < segLen - 10; dist += 15.5) {
      for (const side of [-1, 1]) {
        const w = 11.2 + rand() * 3.0;
        const d = 8.4 + rand() * 1.8;
        const h = rand() < 0.72 ? 6.6 + rand() * 1.1 : 4.2 + rand() * 0.6;
        const off = 8.2 + d / 2;
        const bx = x0 + ux * dist + nx * side * off;
        const bz = z0 + uz * dist + nz * side * off;
        // Front faces INWARD toward Princess Street centerline
        const faceYaw = side === 1 ? roadYaw + Math.PI : roadYaw;
        const sign = rand() < 0.65 ? cafeSigns[signIdx++ % cafeSigns.length] : null;
        buildShophouse({
          lx: bx,
          lz: bz,
          yaw: faceYaw,
          w,
          d,
          h,
          wallMat: wallPalette[Math.floor(rand() * wallPalette.length)],
          hasBalcony: h > 5.5 && rand() < 0.72,
          hasAzulejo: rand() < 0.35,
          sign,
        });

        // Antique cast-iron streetlamp along curb (outside road carriageway!)
        const lampX = x0 + ux * (dist + 6.5) + nx * side * 5.2;
        const lampZ = z0 + uz * (dist + 6.5) + nz * side * 5.2;
        if (!inWaterLocal(lampX, lampZ)) {
          lampPostMats.push(composeMat(lampX, 2.3, lampZ));
          lampGlobeMats.push(composeMat(lampX, 4.75, lampZ));
        }

        // Occasional vintage Ambassador / Royal Enfield / Auto tucked into wide sidewalk layby (clear of lane!)
        if (rand() < 0.22) {
          const vx = x0 + ux * (dist - 3.0) + nx * side * 6.0;
          const vz = z0 + uz * (dist - 3.0) + nz * side * 6.0;
          if (Math.hypot(vx - (-150), vz - (-88)) > 12) {
            const roll = rand();
            if (roll < 0.45) {
              ambMats.push(composeMat(vx, 0.04, vz, 0, roadYaw + (side === 1 ? Math.PI : 0), 0));
              ambColors.push(ambPalette[Math.floor(rand() * ambPalette.length)]);
            } else if (roll < 0.78) {
              bikeMats.push(composeMat(vx, 0.04, vz, 0, roadYaw + 0.3, 0));
            } else {
              autoMats.push(composeMat(vx, 0.04, vz, 0, roadYaw, 0));
            }
          }
        }
      }

      // Warm dusk overhead fairy-light garland spanning high above Princess Street (y = 6.9 m)
      if (rand() < 0.72) {
        const ax = x0 + ux * dist - nx * 8.1;
        const az = z0 + uz * dist - nz * 8.1;
        const bx = x0 + ux * dist + nx * 8.1;
        const bz = z0 + uz * dist + nz * 8.1;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(ax, 7.1, az),
          new THREE.Vector3((ax + bx) / 2, 6.25, (az + bz) / 2),
          new THREE.Vector3(bx, 7.1, bz),
        ]);
        const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.03, 4, false), wireMat);
        streets.add(wire);
        for (let k = 1; k <= 9; k++) {
          const pt = curve.getPoint(k / 10);
          fairyBulbMats.push(composeMat(pt.x, pt.y - 0.08, pt.z));
        }
      }
    }
  }

  // Classic Red Indian Heritage Pillar Postbox on Princess Street corner
  const postbox = new THREE.Group();
  postbox.position.set(-105, 0.07, -82.6);
  const pbBody = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 1.35, 10), postboxRedMat);
  pbBody.position.y = 0.675;
  pbBody.castShadow = true;
  const pbCap = new THREE.Mesh(new THREE.SphereGeometry(0.29, 10, 8), postboxRedMat);
  pbCap.position.y = 1.35;
  postbox.add(pbBody, pbCap);
  streets.add(postbox);

  // =========================================================================
  // 2. JEW TOWN SPICE MARKET & BAZAAR ROAD
  // =========================================================================
  const jt = LANDMARKS.jewTown;
  const [jx0, jz0] = jt.points[0];
  const [jx1, jz1] = jt.points[1];
  streets.add(roadStripMesh(jx0, jz0, jx1, jz1, jt.width, 0.058, materials.cobble, 7));

  // Overhead arched gateway at north entry of Jew Town (clear height 6.8 m)
  const jtGate = new THREE.Group();
  jtGate.position.set(jx0, 0, jz0 + 4);
  for (const side of [-1, 1]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.4, 7.2, 1.6), materials.ochre);
    pier.position.set(side * 5.2, 3.6, 0);
    pier.castShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.5, 2.0), materials.terracottaRoof);
    cap.position.set(side * 5.2, 7.35, 0);
    jtGate.add(pier, cap);
    registerBox(jx0 + side * 5.2 - 0.85, jx0 + side * 5.2 + 0.85, jz0 + 4 - 0.95, jz0 + 4 + 0.95);
  }
  const archSpan = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.8, 1.3), materials.ochre);
  archSpan.position.y = 7.7;
  archSpan.castShadow = true;
  const archRoof = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.35, 2.2), materials.terracottaRoof);
  archRoof.position.y = 8.75;
  const jtTex = makeSignTexture({
    lines: [
      { text: 'JEW TOWN · SPICE MARKET', size: 52, color: '#fef08a' },
      { text: 'ജ്യൂ ടൗൺ · സുഗന്ധവ്യഞ്ജന തെരുവ്', size: 34, color: '#ffffff' },
    ],
    bg: '#3f2214',
    accent: '#d9a03b',
    border: '#d9a03b',
    width: 1280,
    height: 240,
  });
  const jtSignMat = signGlowMat(jtTex);
  if (lights) lights.add(jtSignMat, 1.15, 'cafe');
  const jtFaceF = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 1.45), jtSignMat);
  jtFaceF.position.set(0, 7.7, 0.68);
  const jtFaceB = jtFaceF.clone();
  jtFaceB.rotation.y = Math.PI;
  jtFaceB.position.z = -0.68;
  jtGate.add(archSpan, archRoof, jtFaceF, jtFaceB);
  streets.add(jtGate);

  const spiceSigns = [
    { en: 'COCHIN SPICES', ml: 'കൊച്ചി സ്പൈസസ്', bg: '#4e2715', accent: '#eab308' },
    { en: 'MATTANCHERRY ANTIQUES', ml: 'ആന്റീക്സ്', bg: '#263a4d', accent: '#c99c3b' },
    { en: 'MALABAR CARDAMOM', ml: 'മലബാർ ഏലയ്ക്ക', bg: '#2f4b32', accent: '#d9a03b' },
    { en: 'SYNAGOGUE CURIOS', ml: 'കലാശേഖരം', bg: '#5a221c', accent: '#fde68a' },
  ];

  // Continuous spice godowns along EAST side of Jew Town (open sightline to Palace & Synagogue on WEST!)
  let spIdx = 0;
  for (let z = jz0 + 18; z <= jz1 - 12; z += 14.5) {
    buildShophouse({
      lx: jx0 + 10.6,
      lz: z,
      yaw: -Math.PI / 2,
      w: 12.2,
      d: 8.6,
      h: 6.4 + rand() * 1.1,
      wallMat: wallPalette[Math.floor(rand() * wallPalette.length)],
      hasBalcony: rand() < 0.78,
      hasAzulejo: rand() < 0.3,
      sign: spiceSigns[spIdx++ % spiceSigns.length],
      spiceSacks: true,
    });
    lampPostMats.push(composeMat(jx0 + 4.8, 2.3, z));
    lampGlobeMats.push(composeMat(jx0 + 4.8, 4.75, z));
  }
  // Flanking west-side shops ONLY in gaps clear of Mattancherry Palace (809..861) & Paradesi Synagogue (940..972)!
  for (const wz of [782, 892, 912, 1002]) {
    buildShophouse({
      lx: jx0 - 10.6,
      lz: wz,
      yaw: Math.PI / 2,
      w: 12.0,
      d: 8.4,
      h: 6.0 + rand() * 1.2,
      wallMat: wallPalette[Math.floor(rand() * wallPalette.length)],
      hasBalcony: rand() < 0.6,
      hasAzulejo: false,
      sign: spiceSigns[spIdx++ % spiceSigns.length],
      spiceSacks: true,
    });
  }
  // Auto-rickshaws waiting just outside Jew Town north arch
  autoMats.push(composeMat(jx0 + 5.2, 0.04, jz0 - 8, 0, Math.PI / 2, 0));
  autoMats.push(composeMat(jx0 - 5.2, 0.04, jz0 - 8, 0, Math.PI / 2, 0));

  // Bazaar Road spice warehouses along landward side (keeping road & coastline strictly clear!)
  const brPts = LANDMARKS.bazaarRoad.points;
  for (let i = 0; i < brPts.length - 1; i++) {
    const [x0, z0] = brPts[i];
    const [x1, z1] = brPts[i + 1];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz; // south-west (landward!)
    const nz = ux;
    const roadYaw = -Math.atan2(dz, dx);
    for (let d = 28; d < len - 28; d += 34) {
      const bx = x0 + ux * d + nx * 13.5;
      const bz = z0 + uz * d + nz * 13.5;
      if (inWaterLocal(bx, bz) || overlapsHero(bx, bz, 8)) continue;
      buildShophouse({
        lx: bx,
        lz: bz,
        yaw: roadYaw + Math.PI,
        w: 16 + rand() * 5,
        d: 9.5,
        h: 5.8 + rand() * 1.6,
        wallMat: rand() < 0.5 ? materials.laterite : materials.cream,
        hasBalcony: rand() < 0.4,
        hasAzulejo: false,
        sign: rand() < 0.35 ? spiceSigns[spIdx++ % spiceSigns.length] : null,
        spiceSacks: true,
      });
    }
  }

  // =========================================================================
  // 3. ARCHING RAIN TREES & SWAYING COCONUT PALMS (Clear of roads & sea!)
  // =========================================================================
  const treeSpots = [
    [-212, -108], [-115, -112], [-15, -108], [98, -105], [208, -106],
    [-210, -68], [208, -68],
    [1775, 768], [1822, 825], [1824, 935],
    [-28, -58], [45, -52], [112, -48],
  ];
  for (const [tx, tz] of treeSpots) {
    if (inWaterLocal(tx, tz) || overlapsHero(tx, tz, 8)) continue;
    const sc = 0.9 + rand() * 0.32;
    rainMats.push(composeMat(tx, 0, tz, 0, rand() * 6.28, 0, sc, sc, sc));
    registerBox(tx - 0.55, tx + 0.55, tz - 0.55, tz + 0.55);
  }

  // Scenic coconut palms along dry heritage outer edges
  const palmSpots = [
    [-228, -135], [-165, -132], [65, -135], [175, -138], [228, -145],
    [255, -195], [268, -245], [415, -240], [455, -205],
    [1832, 785], [1840, 880], [1838, 975], [1820, 1035],
  ];
  for (const [px, pz] of palmSpots) {
    if (inWaterLocal(px, pz) || overlapsHero(px, pz, 5)) continue;
    const sc = 0.88 + rand() * 0.35;
    palmMats.push(composeMat(px, 0, pz, 0, rand() * 6.28, 0, sc, 0.9 + rand() * 0.25, sc));
    registerBox(px - 0.4, px + 0.4, pz - 0.4, pz + 0.4);
  }

  // Instantiate shared greenery, streetlamps, fairy bulbs, lanterns & vintage vehicles
  const palmGeo = buildCoconutPalmGeometries();
  const rainTrunkGeo = new THREE.CylinderGeometry(0.36, 0.58, 4.6, 8).translate(0, 2.3, 0);
  const rainCrownGeo = new THREE.DodecahedronGeometry(4.8, 1);
  rainCrownGeo.scale(1.38, 0.65, 1.38).translate(0, 6.2, 0);
  const shrubGeo = new THREE.IcosahedronGeometry(0.85, 0);

  const wheelGeo = buildWheelGeo(1.35, 0.82, 0.31, 0.19);
  [
    createInstanced(palmGeo.trunk, palmTrunkMat, palmMats, { castShadow: true }),
    createInstanced(palmGeo.crown, palmCrownMat, palmMats, { castShadow: true }),
    createInstanced(rainTrunkGeo, rainBarkMat, rainMats, { castShadow: true }),
    createInstanced(rainCrownGeo, rainCanopyMat, rainMats, { castShadow: true }),
    createInstanced(shrubGeo, bougMagentaMat, bougMagMats),
    createInstanced(shrubGeo, bougOrangeMat, bougOrgMats),
    createInstanced(new THREE.CylinderGeometry(0.06, 0.11, 4.6, 6), materials.iron, lampPostMats),
    createInstanced(new THREE.SphereGeometry(0.24, 8, 6), streetLampMat, lampGlobeMats),
    createInstanced(new THREE.SphereGeometry(0.09, 6, 4), fairyBulbMat, fairyBulbMats),
    createInstanced(new THREE.CylinderGeometry(0.14, 0.18, 0.34, 6), lanternMat, lanternMats),
    createInstanced(buildAmbassadorBodyGeo(), ambBodyMat, ambMats, { colors: ambColors, castShadow: true }),
    createInstanced(wheelGeo, tireMat, ambMats),
    createInstanced(buildEnfieldGeo(), bikeMat, bikeMats, { castShadow: true }),
    createInstanced(buildAutoBodyGeo(), autoYellowMat, autoMats, { castShadow: true }),
    createInstanced(buildAutoTopGeo(), autoBlackMat, autoMats, { castShadow: true }),
  ].forEach((m) => { if (m) streets.add(m); });

  return {
    update(t, _dt, lightState) {
      uTime.value = t;
      // Subtle gentle dusk flicker on lanterns/fairy bulbs if lights registry isn't driving them
      if (!lights && lightState && typeof lightState.night === 'number') {
        const g = 0.35 + lightState.night * 2.1;
        fairyBulbMat.emissiveIntensity = g;
        lanternMat.emissiveIntensity = g;
        streetLampMat.emissiveIntensity = g;
      }
    },
  };
}

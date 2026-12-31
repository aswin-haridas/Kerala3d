/**
 * 1:1 OpenStreetMap exact-polygon digital twin + real CC-licensed Wikimedia
 * Commons photo facades for Fort Kochi & Mattancherry / Jew Town.
 *
 * Data source: src/fortkochi/osmData.json (live Overpass API extract:
 * 6,240 buildings, 764 POIs, 37 piers, 10 beaches, 24 parks, 2 historic walls).
 * Photo textures: public/textures/landmarks/*.jpg (CC BY / CC BY-SA —
 * see public/textures/landmarks/CREDITS.md).
 *
 * Conventions:
 * - World-aligned (FORTKOCHI_ANGLE = 0), origin at FORTKOCHI_ORIGIN.
 * - All walls use exact CCW-from-above winding (signedAreaXZ < 0) so every
 *   normal points strictly outward with zero inverted faces.
 * - Collider rotation r = -localAngle + extraRot (exact match with grid.js).
 * - DOM-safe texture loading for headless Node smoke tests.
 * - Zero per-frame allocations inside update(t, dt, lightState).
 */
import * as THREE from 'three';
import osmData from './osmData.json' with { type: 'json' };
import {
  FORTKOCHI_ANGLE,
  FORTKOCHI_STARTS,
  LANDMARKS,
  WATER_LEVEL,
  inWaterLocal,
  localBoxToCollider,
  toLocal,
  toWorld as defaultToWorld,
} from './layout.js';
import { makeSignTexture } from './materials.js';

// Fort Kochi colonial & Mattancherry heritage palette (vertex colors tint plaster texture)
const HERITAGE_WALL_PALETTE = [
  0xf2ead6, // warm limewash cream
  0xdfaa46, // Dutch ochre
  0xcc6f4a, // terracotta plaster
  0x99ad92, // coastal sage
  0x4f6b96, // muted Malabar indigo
  0xd6ab42, // mustard
  0xe8dfd0, // aged coral stone
  0xd9c7ad, // heritage taupe
];

const HERO_MATCHES = [
  {
    key: 'santa-cruz',
    photo: 'textures/landmarks/santa-cruz-basilica.jpg',
    test: (b) => b.id === 'w52981122' || (b.name && /santa cruz cathedral basilica/i.test(b.name)),
    wallTint: 0xf7f3ea,
    roofTint: 0x9c3f24,
    label: 'SANTA CRUZ CATHEDRAL BASILICA',
    ml: 'സാന്താക്രൂസ് കത്തീഡ്രൽ ബസിലിക്ക',
    accent: 'basilica',
  },
  {
    key: 'st-francis',
    photo: 'textures/landmarks/st-francis-church.jpg',
    test: (b) => b.id === 'w411229869' || (b.name && /st\.?\s*francis church/i.test(b.name)),
    wallTint: 0xf5f1e6,
    roofTint: 0x913b22,
    label: 'ST. FRANCIS CHURCH (1503)',
    ml: 'സെന്റ് ഫ്രാൻസിസ് ചർച്ച്',
    accent: 'stfrancis',
  },
  {
    key: 'bastion-bungalow',
    photo: 'textures/landmarks/bastion-bungalow.jpg',
    test: (b) => b.id === 'w722704258' || (b.name && /bastion bungalow/i.test(b.name)),
    wallTint: 0xebcfa0,
    roofTint: 0x8e3a20,
    label: 'BASTION BUNGALOW',
    ml: 'ബാസ്റ്റ്യൻ ബംഗ്ലാവ്',
  },
  {
    key: 'aspinwall-house',
    photo: 'textures/landmarks/aspinwall-house.jpg',
    test: (b) => b.id === 'w722975375' || (b.name && /aspinwall/i.test(b.name)),
    wallTint: 0xdfa73c,
    roofTint: 0x88351c,
    label: 'ASPINWALL HOUSE · BIENNALE',
    ml: 'ആസ്പിൻവാൾ ഹൗസ്',
  },
  {
    key: 'mattancherry-palace',
    photo: 'textures/landmarks/mattancherry-palace.jpg',
    test: (b) => b.id === 'w53018554' || (b.name && /dutch palace|mattancherry palace/i.test(b.name)),
    wallTint: 0xf5eedb,
    roofTint: 0x963b1f,
    label: 'MATTANCHERRY (DUTCH) PALACE',
    ml: 'മട്ടാഞ്ചേരി കൊട്ടാരം',
  },
  {
    key: 'paradesi-synagogue',
    photo: 'textures/landmarks/paradesi-synagogue.jpg',
    test: (b) => b.id === 'w589578696' || (b.name && /paradesi synagogue/i.test(b.name)),
    wallTint: 0xf6f4ef,
    roofTint: 0x8c3922,
    label: 'PARADESI SYNAGOGUE (1568)',
    ml: 'പരദേശി സിനഗോഗ്',
    accent: 'synagogue',
  },
];

function hashId(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function signedAreaXZ(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    a += x0 * z1 - x1 * z0;
  }
  return a * 0.5;
}

function normalizeRing(raw, ccwFromAbove = true) {
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const pts = [];
  for (const p of raw) {
    if (!Number.isFinite(p?.[0]) || !Number.isFinite(p?.[1])) continue;
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.15) pts.push([p[0], p[1]]);
  }
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.15) {
    pts.pop();
  }
  if (pts.length < 3) return null;
  const area = signedAreaXZ(pts);
  if (Math.abs(area) < 1.0) return null;
  // CCW from +Y looking down has signedAreaXZ < 0
  if (ccwFromAbove && area > 0) pts.reverse();
  if (!ccwFromAbove && area < 0) pts.reverse();
  return pts;
}

function ringCentroid(ring) {
  let sx = 0;
  let sz = 0;
  for (const [x, z] of ring) {
    sx += x;
    sz += z;
  }
  return [sx / ring.length, sz / ring.length];
}

function makeHeritageWallTex() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f4efe6';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle stucco grain
  for (let i = 0; i < 2400; i++) {
    const x = (i * 73) % 256;
    const y = (i * 151) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(60,48,36,0.04)' : 'rgba(255,252,245,0.05)';
    ctx.fillRect(x, y, 2, 2);
  }
  // Louvered colonial shutter bands + base plinth darkening
  for (let row = 0; row < 2; row++) {
    const y = row * 128 + 34;
    ctx.fillStyle = 'rgba(42,36,30,0.08)';
    ctx.fillRect(0, row * 128, 256, 5);
    for (let col = 0; col < 4; col++) {
      const x = col * 64 + 18;
      ctx.fillStyle = 'rgba(42,72,56,0.62)'; // shutter green
      ctx.fillRect(x, y, 28, 46);
      ctx.fillStyle = 'rgba(24,36,30,0.35)';
      ctx.fillRect(x + 12, y, 3, 46);
    }
  }
  ctx.fillStyle = 'rgba(45,38,32,0.18)';
  ctx.fillRect(0, 232, 256, 24);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function loadLandmarkPhotoSafe(path) {
  if (typeof document === 'undefined') return null;
  const tex = new THREE.TextureLoader().load(path);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Fast numeric BufferGeometry accumulator (avoids mergeGeometries memory spikes on 6,240 buildings)
function makeBuilder() {
  const pos = [];
  const norm = [];
  const uv = [];
  const col = [];
  const c = new THREE.Color();
  return {
    tri(ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, u0, v0, u1, v1, u2, v2, hex, shade = 1) {
      c.setHex(hex).multiplyScalar(shade);
      pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
      uv.push(u0, v0, u1, v1, u2, v2);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b);
    },
    build() {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.computeBoundingSphere();
      return geo;
    },
    triCount: () => pos.length / 9,
  };
}

function computeObbFromRing(ring) {
  // Orient along longest wall edge for tight road-friendly colliders
  let bestLen = 0;
  let bestAngle = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len > bestLen) {
      bestLen = len;
      bestAngle = -Math.atan2(z1 - z0, x1 - x0);
    }
  }
  const ca = Math.cos(bestAngle);
  const sa = Math.sin(bestAngle);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [x, z] of ring) {
    const u = x * ca - z * sa;
    const v = x * sa + z * ca;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const cu = (minU + maxU) / 2;
  const cv = (minV + maxV) / 2;
  const cx = cu * ca + cv * sa;
  const cz = -cu * sa + cv * ca;
  return {
    cx,
    cz,
    hw: (maxU - minU) / 2,
    hd: (maxV - minV) / 2,
    yaw: bestAngle,
  };
}

function obbHitsPoint(obb, px, pz, pad = 0) {
  const dx = px - obb.cx;
  const dz = pz - obb.cz;
  const ca = Math.cos(obb.yaw);
  const sa = Math.sin(obb.yaw);
  const u = dx * ca - dz * sa;
  const v = dx * sa + dz * ca;
  return Math.abs(u) <= obb.hw + pad && Math.abs(v) <= obb.hd + pad;
}

function distToPolyline(px, pz, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / lenSq)) : 0;
    const d = Math.hypot(px - (x0 + dx * t), pz - (z0 + dz * t));
    if (d < best) best = d;
  }
  return best;
}

export function buildFortKochiOsmTwin({ group, addCollider, materials, lights, toWorld = defaultToWorld, localAngle = FORTKOCHI_ANGLE }) {
  const twin = new THREE.Group();
  twin.name = 'FortKochi_OsmTwin';
  group.add(twin);

  const startLocals = Object.values(FORTKOCHI_STARTS).map(([wx, wz]) => toLocal(wx, wz));
  let colliderCount = 0;

  // Lightweight spatial hash of real drivable OSM highway sample points so L-shaped
  // building OBB corners never falsely block narrow Fort Kochi / Mattancherry lanes.
  const roadGrid = new Map();
  const RCELL = 16;
  const rKey = (cx, cz) => cx * 65536 + cz;
  for (const hw of (osmData.highways || [])) {
    if (!['primary', 'secondary', 'tertiary', 'residential', 'unclassified'].includes(hw.kind)) continue;
    for (let i = 0; i < hw.pts.length - 1; i++) {
      const [x0, z0] = hw.pts[i];
      const [x1, z1] = hw.pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(len / 4));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const px = x0 + (x1 - x0) * t;
        const pz = z0 + (z1 - z0) * t;
        const k = rKey(Math.floor(px / RCELL), Math.floor(pz / RCELL));
        let arr = roadGrid.get(k);
        if (!arr) { arr = []; roadGrid.set(k, arr); }
        arr.push([px, pz]);
      }
    }
  }
  const obbTouchesRoad = (obb, pad = 1.2) => {
    const reach = Math.hypot(obb.hw, obb.hd) + pad;
    const x0 = Math.floor((obb.cx - reach) / RCELL);
    const x1 = Math.floor((obb.cx + reach) / RCELL);
    const z0 = Math.floor((obb.cz - reach) / RCELL);
    const z1 = Math.floor((obb.cz + reach) / RCELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const arr = roadGrid.get(rKey(cx, cz));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          if (obbHitsPoint(obb, arr[i][0], arr[i][1], pad)) return true;
        }
      }
    }
    return false;
  };

  const registerObb = (obb) => {
    if (!addCollider) return;
    if (startLocals.some((s) => obbHitsPoint(obb, s.lx, s.lz, 2.2))) return;
    if (localAngle === FORTKOCHI_ANGLE) {
      const w = toWorld(obb.cx, obb.cz);
      addCollider({ x: w.x, z: w.z, hw: obb.hw, hd: obb.hd, r: -localAngle + obb.yaw });
    } else {
      addCollider(localBoxToCollider({
        x0: obb.cx - obb.hw,
        x1: obb.cx + obb.hw,
        z0: obb.cz - obb.hd,
        z1: obb.cz + obb.hd,
      }, obb.yaw));
    }
    colliderCount++;
  };

  const registerPolygonColliders = (ring) => {
    if (!addCollider || ring.length < 3) return;
    const obb = computeObbFromRing(ring);
    if (obb.hw <= 0.6 || obb.hd <= 0.6) return;
    if (!obbTouchesRoad(obb, 1.35)) {
      registerObb(obb);
      return;
    }
    // Use exact thin wall-edge colliders so L-shaped/angled footprints never overshoot narrow lanes
    for (let e = 0; e < ring.length; e++) {
      const [x0, z0] = ring[e];
      const [x1, z1] = ring[(e + 1) % ring.length];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.8) continue;
      const edgeObb = {
        cx: (x0 + x1) / 2,
        cz: (z0 + z1) / 2,
        hw: len / 2,
        hd: 0.32,
        yaw: -Math.atan2(z1 - z0, x1 - x0),
      };
      if (!obbTouchesRoad(edgeObb, 0.85)) registerObb(edgeObb);
    }
  };

  const wallBuf = makeBuilder();
  const roofBuf = makeBuilder();
  const pierBuf = makeBuilder();
  const beachBuf = makeBuilder();
  const parkBuf = makeBuilder();

  const heroHits = new Map();
  let buildingCount = 0;
  let totalTris = 0;

  // =========================================================================
  // 1. ALL 6,240 REAL OSM BUILDING POLYGONS (Batched into 2 draw calls!)
  // =========================================================================
  const buildings = osmData.buildings || [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const ring = normalizeRing(b.ring, true);
    if (!ring) continue;
    const h = Math.max(3.2, Math.min(34, Number(b.h) || 5.4));
    const baseY = 0.04;
    const topY = baseY + h;
    const [cx, cz] = ringCentroid(ring);
    const seed = hashId(b.id || String(i));
    const hero = HERO_MATCHES.find((hm) => hm.test(b));

    const wallHex = hero ? hero.wallTint : HERITAGE_WALL_PALETTE[seed % HERITAGE_WALL_PALETTE.length];
    const roofHex = hero
      ? hero.roofTint
      : (h > 10.5 ? 0x7c7b78 : ((seed & 3) === 0 ? 0x823722 : 0x994227));

    // Extrude exact CCW wall faces with outward normals
    let bestEdge = null;
    for (let e = 0; e < ring.length; e++) {
      const [x0, z0] = ring[e];
      const [x1, z1] = ring[(e + 1) % ring.length];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.1) continue;
      // Outward horizontal normal for signedAreaXZ < 0 (CCW from above)
      const nx = -dz / len;
      const nz = dx / len;
      const uLen = Math.max(1, len / 8);
      const vH = Math.max(1, h / 6.5);
      // Slight directional shading for instant architectural depth
      const shade = 0.9 + 0.12 * (nx * 0.6 - nz * 0.8);
      wallBuf.tri(x0, baseY, z0, x1, baseY, z1, x1, topY, z1, nx, 0, nz, 0, 0, uLen, 0, uLen, vH, wallHex, shade);
      wallBuf.tri(x0, baseY, z0, x1, topY, z1, x0, topY, z0, nx, 0, nz, 0, 0, uLen, vH, 0, vH, wallHex, shade);
      if (!bestEdge || len > bestEdge.len) {
        bestEdge = { x0, z0, x1, z1, nx, nz, len };
      }
    }

    // Roof cap: hipped Mangalore clay roof for simple small heritage footprints, exact triangulated cap otherwise
    const hasHoles = Array.isArray(b.holes) && b.holes.length > 0;
    const areaAbs = Math.abs(signedAreaXZ(ring));
    if (!hasHoles && !hero && ring.length <= 6 && h <= 11.0 && areaAbs < 950) {
      const rise = Math.min(3.4, 1.3 + Math.sqrt(areaAbs) * 0.11);
      for (let e = 0; e < ring.length; e++) {
        const [x0, z0] = ring[e];
        const [x1, z1] = ring[(e + 1) % ring.length];
        const ux = x1 - x0;
        const uz = z1 - z0;
        const vx = cx - x0;
        const vz = cz - z0;
        const nrx = uz * rise;
        const nry = -(ux * vz - uz * vx); // positive since area < 0
        const nrz = -ux * rise;
        const nLen = Math.hypot(nrx, nry, nrz) || 1;
        roofBuf.tri(
          x0, topY, z0,
          x1, topY, z1,
          cx, topY + rise, cz,
          nrx / nLen, Math.abs(nry) / nLen, nrz / nLen,
          0, 0, 1, 0, 0.5, 1,
          roofHex, 0.94 + (e % 2) * 0.08,
        );
      }
    } else {
      const contour = ring.map(([x, z]) => new THREE.Vector2(x, -z));
      const holePaths = hasHoles
        ? b.holes.map((hr) => normalizeRing(hr, false)).filter(Boolean).map((hr) => hr.map(([x, z]) => new THREE.Vector2(x, -z)))
        : [];
      const holeFlat = holePaths.flat();
      const allPts = ring.concat(holeFlat.map((v) => [v.x, -v.y]));
      try {
        const tris = THREE.ShapeUtils.triangulateShape(contour, holePaths);
        for (const [i0, i1, i2] of tris) {
          const p0 = allPts[i0];
          const p1 = allPts[i1];
          const p2 = allPts[i2];
          if (!p0 || !p1 || !p2) continue;
          // Ensure upward normal winding (+Y)
          const cr = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
          if (cr < 0) {
            roofBuf.tri(p0[0], topY, p0[1], p1[0], topY, p1[1], p2[0], topY, p2[1], 0, 1, 0, 0, 0, 1, 0, 1, 1, roofHex, 1.0);
          } else {
            roofBuf.tri(p0[0], topY, p0[1], p2[0], topY, p2[1], p1[0], topY, p1[1], 0, 1, 0, 0, 0, 1, 0, 1, 1, roofHex, 1.0);
          }
        }
      } catch {
        // Skip degenerate triangulation silently while walls still render
      }
    }

    // Track hero landmark match for real CC facade photo & signature silhouette
    if (hero && !heroHits.has(hero.key) && bestEdge) {
      heroHits.set(hero.key, { hero, b, ring, cx, cz, h, baseY, topY, bestEdge });
    }

    // Oriented collider along longest wall edge (exact edge fallback when near real OSM roads)
    registerPolygonColliders(ring);
    buildingCount++;
  }

  const wallTex = makeHeritageWallTex();
  const wallsMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });
  const roofsMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.04,
  });

  const wallsMesh = new THREE.Mesh(wallBuf.build(), wallsMat);
  wallsMesh.castShadow = false;
  wallsMesh.receiveShadow = true;
  const roofsMesh = new THREE.Mesh(roofBuf.build(), roofsMat);
  roofsMesh.castShadow = false;
  roofsMesh.receiveShadow = true;
  twin.add(wallsMesh, roofsMesh);
  totalTris += wallBuf.triCount() + roofBuf.triCount();

  // =========================================================================
  // 2. EXACT OSM PIERS, BEACHES, PARKS & HISTORIC WALLS
  // =========================================================================
  let pierCount = 0;
  for (const pier of (osmData.piers || [])) {
    const pts = pier.pts || pier.ring;
    if (!Array.isArray(pts) || pts.length < 2) continue;
    const y = 0.24;
    if (pier.isArea && pts.length >= 3) {
      const ring = normalizeRing(pts, true);
      if (!ring) continue;
      const contour = ring.map(([x, z]) => new THREE.Vector2(x, -z));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      for (const [i0, i1, i2] of tris) {
        const p0 = ring[i0];
        const p1 = ring[i1];
        const p2 = ring[i2];
        pierBuf.tri(p0[0], y, p0[1], p2[0], y, p2[1], p1[0], y, p1[1], 0, 1, 0, 0, 0, 1, 0, 1, 1, 0x806a52, 1.0);
      }
    } else {
      const hw = 1.6;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, z0] = pts[i];
        const [x1, z1] = pts[i + 1];
        const dx = x1 - x0;
        const dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        if (len < 0.2) continue;
        const nx = (-dz / len) * hw;
        const nz = (dx / len) * hw;
        pierBuf.tri(x0 - nx, y, z0 - nz, x0 + nx, y, z0 + nz, x1 + nx, y, z1 + nz, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0x7b634b, 1.0);
        pierBuf.tri(x0 - nx, y, z0 - nz, x1 + nx, y, z1 + nz, x1 - nx, y, z1 - nz, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0x7b634b, 1.0);
      }
    }
    pierCount++;
  }
  const piersMesh = new THREE.Mesh(pierBuf.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
  twin.add(piersMesh);
  totalTris += pierBuf.triCount();

  // Exact OSM Beaches (y = 0.022 above water)
  for (const beach of (osmData.beaches || [])) {
    const ring = normalizeRing(beach.ring, true);
    if (!ring) continue;
    const tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, -z)), []);
    for (const [i0, i1, i2] of tris) {
      const p0 = ring[i0];
      const p1 = ring[i1];
      const p2 = ring[i2];
      const cr = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
      if (cr < 0) beachBuf.tri(p0[0], 0.022, p0[1], p1[0], 0.022, p1[1], p2[0], 0.022, p2[1], 0, 1, 0, 0, 0, 1, 0, 1, 1, 0xd8bf8d, 1.0);
      else beachBuf.tri(p0[0], 0.022, p0[1], p2[0], 0.022, p2[1], p1[0], 0.022, p1[1], 0, 1, 0, 0, 0, 1, 0, 1, 1, 0xd8bf8d, 1.0);
    }
  }
  const beachesMesh = new THREE.Mesh(beachBuf.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
  twin.add(beachesMesh);
  totalTris += beachBuf.triCount();

  // Exact OSM Parks & Historic Cemeteries (y = 0.032)
  for (const park of (osmData.parks || [])) {
    const ring = normalizeRing(park.ring, true);
    if (!ring) continue;
    const tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, -z)), []);
    const hex = park.name && /cemetery/i.test(park.name) ? 0x5c6e4b : 0x3b6d2e;
    for (const [i0, i1, i2] of tris) {
      const p0 = ring[i0];
      const p1 = ring[i1];
      const p2 = ring[i2];
      const cr = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
      if (cr < 0) parkBuf.tri(p0[0], 0.032, p0[1], p1[0], 0.032, p1[1], p2[0], 0.032, p2[1], 0, 1, 0, 0, 0, 1, 0, 1, 1, hex, 1.0);
      else parkBuf.tri(p0[0], 0.032, p0[1], p2[0], 0.032, p2[1], p1[0], 0.032, p1[1], 0, 1, 0, 0, 0, 1, 0, 1, 1, hex, 1.0);
    }
  }
  const parksMesh = new THREE.Mesh(parkBuf.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
  twin.add(parksMesh);
  totalTris += parkBuf.triCount();

  // Exact OSM Historic Walls (laterite, h = 2.6 m)
  for (const wall of (osmData.walls || [])) {
    const pts = wall.pts || wall.ring;
    if (!Array.isArray(pts) || pts.length < 2) continue;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.5) continue;
      const yaw = -Math.atan2(z1 - z0, x1 - x0);
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, 2.6, 0.8), materials.laterite);
      m.position.set((x0 + x1) / 2, 1.3, (z0 + z1) / 2);
      m.rotation.y = yaw;
      twin.add(m);
      registerObb({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hw: len / 2, hd: 0.4, yaw });
      totalTris += 12;
    }
  }

  // =========================================================================
  // 3. REAL CC-LICENSED WIKIMEDIA COMMONS FACADE PHOTOS & HERO SILHOUETTES
  // =========================================================================
  const heroGroup = new THREE.Group();
  heroGroup.name = 'FortKochi_HeroPhotos';
  twin.add(heroGroup);

  const galleryLightMat = new THREE.MeshStandardMaterial({
    color: 0xfff0c8,
    emissive: 0xffc864,
    emissiveIntensity: 0.35,
    roughness: 0.25,
  });
  if (lights) lights.add(galleryLightMat, 1.6, 'warm');

  let texturedHeroes = 0;
  for (const entry of heroHits.values()) {
    const { hero, cx, cz, h, topY, bestEdge } = entry;
    const photoTex = loadLandmarkPhotoSafe(hero.photo);
    const frameW = Math.min(Math.max(bestEdge.len * 0.82, 6.0), 18.0);
    const frameH = Math.min(Math.max(h * 0.72, 4.0), frameW * 0.68);
    const ex = (bestEdge.x0 + bestEdge.x1) / 2 + bestEdge.nx * 0.22;
    const ez = (bestEdge.z0 + bestEdge.z1) / 2 + bestEdge.nz * 0.22;
    const yaw = Math.atan2(bestEdge.nx, bestEdge.nz); // local +Z faces outward along (nx, nz)

    const panelMat = photoTex
      ? new THREE.MeshStandardMaterial({
        map: photoTex,
        emissiveMap: photoTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.16,
        roughness: 0.55,
      })
      : new THREE.MeshStandardMaterial({ color: 0xe6dcc8, roughness: 0.8 });
    if (lights) lights.add(panelMat, 0.75, 'warm');

    const holder = new THREE.Group();
    holder.position.set(ex, frameH / 2 + 1.2, ez);
    holder.rotation.y = yaw;
    const backing = new THREE.Mesh(new THREE.BoxGeometry(frameW + 0.5, frameH + 0.5, 0.22), materials.teak);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(frameW, frameH), panelMat);
    face.position.z = 0.13;
    const uplight = new THREE.Mesh(new THREE.BoxGeometry(frameW * 0.7, 0.14, 0.26), galleryLightMat);
    uplight.position.set(0, -frameH / 2 - 0.35, 0.26);
    holder.add(backing, face, uplight);
    heroGroup.add(holder);

    // Rooftop bilingual heritage plaque above the exact real OSM building
    const signTex = makeSignTexture({
      lines: [
        { text: hero.label, size: 46, color: '#fef08a' },
        { text: hero.ml, size: 32, color: '#ffffff' },
      ],
      bg: '#2c1f14',
      accent: '#c99c3b',
      border: '#c99c3b',
      width: 1024,
      height: 196,
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.25,
      roughness: 0.42,
    });
    if (lights) lights.add(signMat, 0.85, 'warm');
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.9, 0.28), materials.teak);
    signBoard.position.set(cx, topY + 3.2, cz);
    signBoard.rotation.y = yaw;
    const sf = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 1.65), signMat);
    sf.position.z = 0.16;
    const sb = sf.clone();
    sb.rotation.y = Math.PI;
    sb.position.z = -0.16;
    signBoard.add(sf, sb);
    heroGroup.add(signBoard);

    // Signature architectural skyline silhouettes on the exact real OSM footprint
    if (hero.accent === 'basilica') {
      for (const s of [-5.8, 5.8]) {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(4.4, 10.5, 4.4), materials.churchWhitewash);
        tower.position.set(cx + Math.cos(yaw) * s, topY + 5.25, cz - Math.sin(yaw) * s);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(2.6, 7.2, 4), materials.churchWhitewash);
        spire.position.set(tower.position.x, topY + 14.0, tower.position.z);
        spire.rotation.y = Math.PI / 4;
        const cross = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.8, 0.24), materials.brass);
        cross.position.set(tower.position.x, topY + 18.2, tower.position.z);
        heroGroup.add(tower, spire, cross);
      }
    } else if (hero.accent === 'stfrancis') {
      const gable = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.4, 1.4), materials.churchWhitewash);
      gable.position.set(cx, topY + 2.2, cz);
      gable.rotation.y = yaw;
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.45, 0.65, 8), materials.brass);
      bell.position.set(cx, topY + 3.0, cz);
      heroGroup.add(gable, bell);
    } else if (hero.accent === 'synagogue') {
      const clockTower = new THREE.Mesh(new THREE.BoxGeometry(4.2, 8.2, 4.2), materials.churchWhitewash);
      clockTower.position.set(cx + 6.5, topY + 4.1, cz);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(3.2, 2.8, 4), materials.terracottaRoof);
      cap.position.set(cx + 6.5, topY + 9.6, cz);
      cap.rotation.y = Math.PI / 4;
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), materials.brass);
      finial.position.set(cx + 6.5, topY + 11.2, cz);
      heroGroup.add(clockTower, cap, finial);
    }
    texturedHeroes++;
    totalTris += 60;
  }

  // Outdoor CC photo heritage plaques for Chinese Fishing Nets & Princess Street
  const outdoorPlaques = [
    { path: 'textures/landmarks/chinese-fishing-nets.jpg', lx: -136, lz: -216, yaw: 0.2, title: 'CHINESE FISHING NETS · ചീനവലകൾ' },
    { path: 'textures/landmarks/princess-street.jpg', lx: -115, lz: -98.5, yaw: 0, title: 'PRINCESS STREET · പ്രിൻസസ് സ്ട്രീറ്റ്' },
  ];
  for (const op of outdoorPlaques) {
    if (inWaterLocal(op.lx, op.lz)) continue;
    const pTex = loadLandmarkPhotoSafe(op.path);
    const pMat = pTex
      ? new THREE.MeshStandardMaterial({ map: pTex, emissiveMap: pTex, emissive: 0xffffff, emissiveIntensity: 0.14, roughness: 0.55 })
      : materials.cream;
    const g = new THREE.Group();
    g.position.set(op.lx, 0, op.lz);
    g.rotation.y = op.yaw;
    for (const s of [-2.4, 2.4]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.2, 6), materials.iron);
      post.position.set(s, 1.6, 0);
      g.add(post);
    }
    const board = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.4, 0.18), materials.teak);
    board.position.y = 2.6;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.0), pMat);
    face.position.set(0, 2.6, 0.11);
    const faceB = face.clone();
    faceB.rotation.y = Math.PI;
    faceB.position.z = -0.11;
    g.add(board, face, faceB);
    heroGroup.add(g);
    registerObb({ cx: op.lx, cz: op.lz, hw: 2.8, hd: 0.35, yaw: op.yaw });
    texturedHeroes++;
    totalTris += 20;
  }

  // =========================================================================
  // 4. REAL NAMED OSM POI HERITAGE SIGNPOSTS
  // =========================================================================
  const priorityKinds = new Set(['attraction', 'museum', 'historic', 'ruins', 'place_of_worship', 'cafe', 'restaurant', 'hotel', 'ferry_terminal']);
  const streetPolys = [
    LANDMARKS.princessStreet.points,
    LANDMARKS.jewTown.points,
    LANDMARKS.bazaarRoad.points,
  ];
  const seenPoiNames = new Set();
  const poiSignCache = new Map();
  let poiCount = 0;

  for (const poi of (osmData.pois || [])) {
    if (poiCount >= 42) break;
    if (!poi.name || seenPoiNames.has(poi.name)) continue;
    if (!priorityKinds.has(poi.kind) && !poi.tags?.historic && !poi.tags?.tourism) continue;
    if (inWaterLocal(poi.x, poi.z)) continue;
    if (startLocals.some((s) => Math.hypot(poi.x - s.lx, poi.z - s.lz) < 8)) continue;
    if (streetPolys.some((pts) => distToPolyline(poi.x, poi.z, pts) < 5.0)) continue;

    seenPoiNames.add(poi.name);
    let sm = poiSignCache.get(poi.name);
    if (!sm) {
      const lines = [{ text: poi.name.slice(0, 32), size: 46, color: '#fef08a' }];
      if (poi.ml) lines.push({ text: poi.ml.slice(0, 32), size: 32, color: '#ffffff' });
      const tex = makeSignTexture({ lines, bg: '#2f2117', accent: '#d9a03b', width: 768, height: 160 });
      sm = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.2, roughness: 0.45 });
      if (lights) lights.add(sm, 0.75, 'warm');
      poiSignCache.set(poi.name, sm);
    }

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.3, 6), materials.iron);
    post.position.set(poi.x, 1.65, poi.z);
    const board = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.72, 0.1), materials.teak);
    board.position.set(poi.x, 3.15, poi.z);
    const f1 = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.58), sm);
    f1.position.z = 0.06;
    const f2 = f1.clone();
    f2.rotation.y = Math.PI;
    f2.position.z = -0.06;
    board.add(f1, f2);
    heroGroup.add(post, board);
    poiCount++;
    totalTris += 20;
  }

  // Water-edge visual guard: keep base above WATER_LEVEL strictly
  if (WATER_LEVEL >= 0) throw new Error('WATER_LEVEL must stay negative');

  return {
    stats: {
      buildings: buildingCount,
      piers: pierCount,
      pois: poiCount,
      texturedHeroes,
      tris: totalTris,
      colliders: colliderCount,
    },
    update(t, _dt, lightState) {
      if (!lights && lightState && typeof lightState.night === 'number') {
        galleryLightMat.emissiveIntensity = 0.35 + lightState.night * 1.9;
      }
      // Subtle evening breathing sheen on gallery uplights
      if (t > 0 && lightState?.night > 0.2) {
        galleryLightMat.emissiveIntensity = (1.3 + 0.15 * Math.sin(t * 1.4)) * lightState.night;
      }
    },
  };
}

/**
 * 1:1 OpenStreetMap exact-polygon digital twin + CC-licensed Wikimedia Commons
 * photo facades for Jawaharlal Nehru International Stadium, Kaloor, Kochi.
 *
 * Data source: src/stadium/osmData.json (real Overpass API extract, r5400182,
 * 588 surrounding Kaloor buildings, St Alberts College Ground, parking lots,
 * JLN Stadium Kochi Metro Station).
 * Photo texture: public/textures/landmarks/jln-stadium.jpg (CC BY-SA 4.0 —
 * see public/textures/landmarks/CREDITS.md).
 *
 * Keeps bowl.js (3-tier yellow/blue seating, roof canopy, 4 floodlights,
 * Gate 1 drive-in tunnel), field.js (FIFA pitch), and life.js (supporter flags)
 * cleanly visible and unobstructed while replacing generic grey boxes around
 * Kaloor with exact real-world OSM polygons.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import osmData from './osmData.json' with { type: 'json' };
import { createRoadClearance, roadPieces } from '../attractions/roadClearance.js';
import {
  PLAZA,
  STADIUM_ANGLE,
  STADIUM_STARTS,
  onStadiumClearance,
  toLocal,
  toWorld as defaultToWorld,
} from './layout.js';
import { makeSignTexture } from './materials.js';

/** The mapped roads that are drawn here, and the stadium's own approach roads. */
export const roads = createRoadClearance([
  ...roadPieces(osmData.highways, (lx, lz) => {
    const { x, z } = defaultToWorld(lx, lz);
    return onStadiumClearance(x, z);
  }),
  ...Object.values(PLAZA.approachRoads).map(({ from, to, width }) => [...from, ...to, width]),
]);

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

const KALOOR_PALETTE = [
  0xe8e0cf, // warm Kerala plaster cream
  0xdcd4c4, // aged stone plaster
  0xf2ecdf, // whitewashed concrete
  0xd8c3a5, // pale sandstone
  0xc9b8a0, // warm taupe
  0xe2b89a, // soft terracotta tint
  0xb9cad4, // glass commercial blue-grey
  0xcbd5ce, // muted sage concrete
];

function signedArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    a += x0 * z1 - x1 * z0;
  }
  return a * 0.5;
}

function normalizeRing(raw) {
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const pts = [];
  for (const p of raw) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.15) pts.push([p[0], p[1]]);
  }
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.15) {
    pts.pop();
  }
  if (pts.length < 3) return null;
  // Ensure CCW winding in (x, -z) shape space -> CW in (x, z) -> signedArea(x, z) < 0
  if (signedArea(pts) > 0) pts.reverse();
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

function buildWindowFacadeTex() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f2efe8';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle Kaloor multi-storey window bands tinted cleanly by vertex colors
  for (let row = 0; row < 4; row++) {
    const y = row * 64 + 16;
    ctx.fillStyle = 'rgba(20,26,34,0.12)';
    ctx.fillRect(0, row * 64, 256, 4);
    for (let col = 0; col < 4; col++) {
      const x = col * 64 + 12;
      ctx.fillStyle = (row + col) % 3 === 0 ? 'rgba(38,62,82,0.58)' : 'rgba(28,44,58,0.52)';
      ctx.fillRect(x, y, 40, 34);
      ctx.fillStyle = 'rgba(235,244,255,0.22)';
      ctx.fillRect(x + 2, y + 2, 16, 12);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function loadLandmarkPhotoSafe(path) {
  if (typeof document === 'undefined') return null;
  const loader = new THREE.TextureLoader();
  const tex = loader.load(path);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Push vertical wall quads for a polygon ring from `y0` to `y1`,
 * with vertex colors and meter-scaled UVs. Outward normals verified.
 */
function buildWallGeo(ring, y0, y1, colorHex, uvScaleX = 12, uvScaleY = 12) {
  const pos = [];
  const uvs = [];
  const col = [];
  const c = new THREE.Color(colorHex);
  let uDist = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const u0 = uDist / uvScaleX;
    const u1 = (uDist + len) / uvScaleX;
    const v0 = y0 / uvScaleY;
    const v1 = y1 / uvScaleY;

    // For ring oriented with signedArea(x,z) < 0, outward normal points along (+dz, 0, -dx)
    // Verify triangle winding matches (+dz, 0, -dx): (p1-p0) x (p2-p0) = (dx,0,dz) x (0,h,0) = (-h*dz, 0, h*dx)
    // Flip order so normal faces (+dz, 0, -dx):
    pos.push(
      x0, y0, z0, x0, y1, z0, x1, y1, z1,
      x0, y0, z0, x1, y1, z1, x1, y0, z1,
    );
    uvs.push(u0, v0, u0, v1, u1, v1, u0, v0, u1, v1, u1, v0);
    for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
    uDist += len;
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Build flat horizontal polygon cap at height `y` (supports optional holes). */
function buildCapGeo(ring, y, holes = [], colorHex = null, uvScale = 12) {
  const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const h of holes) {
    const normH = normalizeRing(h);
    if (!normH) continue;
    // Hole winding opposite outer shape
    normH.reverse();
    shape.holes.push(new THREE.Path(normH.map(([x, z]) => new THREE.Vector2(x, -z))));
  }
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  const pos = geo.attributes.position;
  const uvs = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uvs.setXY(i, pos.getX(i) / uvScale, pos.getZ(i) / uvScale);
  }
  if (colorHex !== null) {
    const c = new THREE.Color(colorHex);
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  // Ensure non-indexed for safe merging with wall geos
  const out = geo.index ? geo.toNonIndexed() : geo;
  if (out !== geo) geo.dispose();
  out.computeVertexNormals();
  return out;
}

/** Deterministic string hash for repeatable Kaloor building palette colors. */
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Fit minimal OBB along building's longest edge, or thin boxes along the walls where that would reach onto a road. */
function registerPolygonCollider(ring, addWorldBox) {
  let bestLen = 0;
  let bestDx = 1;
  let bestDz = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len > bestLen) {
      bestLen = len;
      bestDx = (x1 - x0) / len;
      bestDz = (z1 - z0) / len;
    }
  }
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, z] of ring) {
    const u = x * bestDx + z * bestDz;
    const v = -x * bestDz + z * bestDx;
    if (u < u0) u0 = u;
    if (u > u1) u1 = u;
    if (v < v0) v0 = v;
    if (v > v1) v1 = v;
  }
  const uc = (u0 + u1) * 0.5;
  const vc = (v0 + v1) * 0.5;
  const cx = uc * bestDx - vc * bestDz;
  const cz = uc * bestDz + vc * bestDx;
  const hw = (u1 - u0) * 0.5;
  const hd = (v1 - v0) * 0.5;
  if (hw < 0.8 || hd < 0.8) return false;
  const corner = (u, v) => [u * bestDx - v * bestDz, u * bestDz + v * bestDx];
  if (roads.blocked([corner(u0, v0), corner(u1, v0), corner(u1, v1), corner(u0, v1)])) {
    ring.forEach(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length];
      const [mx, mz, half] = [(ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2];
      addWorldBox({ x0: mx - half, x1: mx + half, z0: mz - 0.2, z1: mz + 0.2 }, -Math.atan2(bz - az, bx - ax));
    });
    return true;
  }
  const rot = -Math.atan2(bestDz, bestDx);
  addWorldBox({ x0: cx - hw, x1: cx + hw, z0: cz - hd, z1: cz + hd }, rot);
  return true;
}

/**
 * Check whether polygon ring overlaps any STADIUM_STARTS point (with safety margin).
 */
function overlapsAnyStart(ring, margin = 8) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of ring) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  for (const [, [sx, sz]] of Object.entries(STADIUM_STARTS)) {
    const { lx, lz } = toLocal(sx, sz);
    if (lx >= x0 - margin && lx <= x1 + margin && lz >= z0 - margin && lz <= z1 + margin) return true;
  }
  return false;
}

/**
 * Build exact-polygon 1:1 OSM digital twin for JLN International Stadium & surrounding Kaloor.
 */
export function buildStadiumOsmTwin({
  group,
  addCollider = () => {},
  materials,
  lights,
  toWorld = defaultToWorld,
  localAngle = STADIUM_ANGLE,
}) {
  const root = new THREE.Group();
  root.name = 'stadium-osm-twin';
  group.add(root);

  const addWorldBox = ({ x0, x1, z0, z1 }, extraRot = 0) => {
    const w = toWorld((x0 + x1) / 2, (z0 + z1) / 2);
    addCollider({
      x: w.x,
      z: w.z,
      hw: (x1 - x0) / 2,
      hd: (z1 - z0) / 2,
      r: -localAngle + extraRot,
    });
  };

  let colliderCount = 0;
  const stats = {
    stadiumPolygons: 0,
    buildings: 0,
    pitches: 0,
    parkingLots: 0,
    stations: 0,
    photoBanners: 0,
    poiSigns: 0,
    colliders: 0,
    tris: 0,
  };

  // 1. Exact OSM stadium multipolygon `r5400182` contour plinth & subtle rim accent
  //    (Keeps bowl.js 3-tier seating, roof, floodlights & Gate 1 drive-in tunnel unobstructed!)
  for (const st of osmData.stadiums ?? []) {
    const outer = normalizeRing(st.ring);
    if (!outer) continue;
    const plinthGeo = buildCapGeo(outer, 0.14, st.holes ?? [], 0xd4d0c6, 16);
    const plinth = new THREE.Mesh(plinthGeo, materials.concrete);
    plinth.receiveShadow = true;
    root.add(plinth);

    // Low outer curb lip tracing exact real-world OSM 29-vertex stadium footprint
    const outerRim = buildWallGeo(outer, 0.0, 0.34, 0x0b3c8a, 14, 2);
    if (outerRim) {
      const rimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
      root.add(new THREE.Mesh(outerRim, rimMat));
    }
    stats.stadiumPolygons++;
  }

  // 2. Real OSM surrounding pitches (skip main bowl pitch w363018495 so field.js stays crisp!)
  const pitchGeos = [];
  for (const p of osmData.pitches ?? []) {
    const ring = normalizeRing(p.ring);
    if (!ring) continue;
    stats.pitches++;
    const [pcx, pcz] = ringCentroid(ring);
    // Skip main stadium field already built by field.js
    if (Math.hypot(pcx, pcz) < 60) continue;
    pitchGeos.push(buildCapGeo(ring, 0.055, [], 0x2f7f34, 18));
  }
  if (pitchGeos.length) {
    const m = new THREE.Mesh(mergeGeometries(pitchGeos), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94 }));
    m.receiveShadow = true;
    root.add(m);
  }

  // 3. Real OSM outer parking lots (only outside stadium ringRoad so zero Z-fighting with plaza.js!)
  const parkGeos = [];
  for (const pk of osmData.parking ?? []) {
    const ring = normalizeRing(pk.ring);
    if (!ring) continue;
    stats.parkingLots++;
    const [px, pz] = ringCentroid(ring);
    const e = (px / PLAZA.ringRoad.outerRx) ** 2 + (pz / PLAZA.ringRoad.outerRz) ** 2;
    if (e < 1.35) continue; // Keep plaza.js VIP plaza & Gate 1 clean
    parkGeos.push(buildCapGeo(ring, 0.035, [], 0x45494e, 14));
  }
  if (parkGeos.length) {
    const m = new THREE.Mesh(mergeGeometries(parkGeos), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
    m.receiveShadow = true;
    root.add(m);
  }

  // 4. All 588 surrounding real Kaloor exact-polygon buildings (batched into 2 draw calls!)
  const wallGeos = [];
  const roofGeos = [];
  const poiSignTargets = [];
  for (const b of osmData.buildings ?? []) {
    if (b.id === 'r5400182') continue; // stadium itself rendered by bowl.js + exact plinth above
    const mapped = normalizeRing(b.ring);
    const outline = mapped && roads.trim(mapped, b.holes);
    if (!outline) continue;
    const [ring, ...holes] = outline;
    const [bcx, bcz] = ringCentroid(ring);
    // Double-safety: skip any building whose vertices poke into stadium ring road + 5m kerb!
    const rxClear = PLAZA.ringRoad.outerRx + 5;
    const rzClear = PLAZA.ringRoad.outerRz + 5;
    const hitsRing = ring.some(([vx, vz]) => (vx / rxClear) ** 2 + (vz / rzClear) ** 2 < 1.0);
    if (hitsRing) continue;

    const h = Math.max(3.6, Math.min(48, b.h || (b.levels ? b.levels * 3.4 : 6.0)));
    const seed = hashStr(b.id);
    const wallHex = KALOOR_PALETTE[seed % KALOOR_PALETTE.length];
    const isTerracotta = h <= 8.5 && (seed % 5 === 0 || /temple|church|house|home/i.test(b.name ?? ''));
    const roofHex = isTerracotta ? 0x9b452c : (seed % 3 === 0 ? 0x7d8084 : 0xa3a098);

    const wGeo = buildWallGeo(ring, 0, h, wallHex, 14, 12);
    if (wGeo) wallGeos.push(wGeo);
    const rGeo = buildCapGeo(ring, h + 0.02, holes, roofHex, 14);
    roofGeos.push(rGeo);
    stats.buildings++;

    // Register colliders for surrounding buildings within 420m (skip any touching STADIUM_STARTS)
    if (Math.hypot(bcx, bcz) < 420 && !overlapsAnyStart(ring, 6)) {
      if (registerPolygonCollider(ring, addWorldBox)) colliderCount++;
    }

    // Collect notable named Kaloor landmarks for crisp signage
    if (b.name && /vyapar|kudiyirickal|rajarajeshwari|ചന്ത|market|tower|hospital|hotel/i.test(b.name) && poiSignTargets.length < 6) {
      poiSignTargets.push({ x: bcx, z: bcz, y: h + 1.8, name: b.name });
    }
  }

  if (wallGeos.length) {
    const wallTex = buildWindowFacadeTex();
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.06,
    });
    const wallsMesh = new THREE.Mesh(mergeGeometries(wallGeos), wallMat);
    wallsMesh.castShadow = false;
    wallsMesh.receiveShadow = true;
    root.add(wallsMesh);
  }
  if (roofGeos.length) {
    const roofMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
    });
    const roofsMesh = new THREE.Mesh(mergeGeometries(roofGeos), roofMat);
    roofsMesh.receiveShadow = true;
    root.add(roofsMesh);
  }

  // 5. Real OSM `JLN Stadium` Kochi Metro Station (`n4903755244` at [-38.4, -384.1])
  for (const st of osmData.stations ?? []) {
    stats.stations++;
    const stGrp = new THREE.Group();
    // The mapped point lies on one carriageway: the piers stand between the two, in line with them.
    stGrp.position.set(st.x, 0, st.z - 9.7);
    stGrp.rotation.y = 0.149;
    root.add(stGrp);

    // Elevated Kochi Metro teal-and-white viaduct station canopy (clear headroom over road!)
    const deckY = 8.2;
    const canopy = new THREE.Mesh(UNIT_BOX, new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.4, metalness: 0.35 }));
    canopy.scale.set(42, 1.4, 14);
    canopy.position.y = deckY + 4.8;
    stGrp.add(canopy);

    const concourse = new THREE.Mesh(UNIT_BOX, materials.concrete);
    concourse.scale.set(38, 1.2, 11.5);
    concourse.position.y = deckY;
    stGrp.add(concourse);

    const glass = new THREE.Mesh(UNIT_BOX, materials.skyboxGlass);
    glass.scale.set(36, 3.6, 10.8);
    glass.position.y = deckY + 2.4;
    stGrp.add(glass);

    // Dual central viaduct support piers (flanking clear of road)
    for (const px of [-13, 13]) {
      const pier = new THREE.Mesh(UNIT_BOX, materials.concrete);
      pier.scale.set(1.8, deckY, 1.8);
      pier.position.set(px, deckY * 0.5, 0);
      stGrp.add(pier);
    }

    const metroTex = makeSignTexture({
      lines: [
        { text: 'KOCHI METRO · JLN STADIUM', size: 68, weight: '700' },
        { text: st.ml || 'ജെ. എൽ. എൻ സ്റ്റേഡിയം', size: 54, color: '#facc15' },
      ],
      bg: '#0e7490',
      fg: '#ffffff',
      accent: '#facc15',
      border: '#facc15',
      width: 1280,
      height: 256,
    });
    const metroMat = new THREE.MeshStandardMaterial({
      map: metroTex,
      emissive: 0xffffff,
      emissiveMap: metroTex,
      emissiveIntensity: 0.5,
      roughness: 0.35,
    });
    if (lights) lights.add(metroMat, 1.3, 'plaza');
    for (const [sz, ry] of [[7.2, 0], [-7.2, Math.PI]]) {
      const board = new THREE.Mesh(new THREE.PlaneGeometry(18, 3.4), metroMat);
      board.position.set(0, deckY + 4.8, sz);
      board.rotation.y = ry;
      stGrp.add(board);
    }
  }

  // 6. Real Wikimedia Commons CC BY-SA 4.0 photo facade banners (`jln-stadium.jpg`)
  const photoTex = loadLandmarkPhotoSafe('textures/landmarks/jln-stadium.jpg');
  const photoMat = new THREE.MeshStandardMaterial({
    ...(photoTex ? { map: photoTex, emissive: 0xffffff, emissiveMap: photoTex } : { color: 0x1d4ed8, emissive: 0x1d4ed8 }),
    emissiveIntensity: 0.32,
    roughness: 0.36,
    metalness: 0.1,
  });
  if (lights) lights.add(photoMat, 1.05, 'scoreboard');

  // 4 sleek exterior concourse hero photo monolith banners facing outward toward ring road
  // Placed inside PLAZA.concourse (r=110..136) — clear of Gate 1 lane (x=0) & ring road (r=136..150)!
  const bannerAngles = [
    { lx: 24, lz: -131, ry: Math.PI },       // North Main VIP Plaza flanking Gate 1 right
    { lx: -24, lz: -131, ry: Math.PI },      // North Main VIP Plaza flanking Gate 1 left
    { lx: 116, lz: 22, ry: Math.PI / 2 },    // East concourse facing ring road
    { lx: -116, lz: 22, ry: -Math.PI / 2 },  // West concourse facing ring road
  ];
  for (const b of bannerAngles) {
    const frame = new THREE.Group();
    frame.position.set(b.lx, 0, b.lz);
    frame.rotation.y = b.ry;
    root.add(frame);

    // Tall steel frame monolith rising cleanly from concourse paver deck
    for (const sx of [-5.2, 5.2]) {
      const leg = new THREE.Mesh(UNIT_BOX, materials.darkSteel);
      leg.scale.set(0.45, 9.6, 0.45);
      leg.position.set(sx, 4.8, -0.2);
      frame.add(leg);
    }
    const backing = new THREE.Mesh(UNIT_BOX, materials.blastersBlue);
    backing.scale.set(11.6, 7.6, 0.42);
    backing.position.set(0, 6.2, -0.18);
    frame.add(backing);

    const screen = new THREE.Mesh(new THREE.PlaneGeometry(10.8, 6.8), photoMat);
    screen.position.set(0, 6.2, 0.08);
    frame.add(screen);

    stats.photoBanners++;
  }

  // 7. Subtle real OSM named landmark rooftop signs around Kaloor
  for (const t of poiSignTargets) {
    const tex = makeSignTexture({
      lines: [t.name.slice(0, 32)],
      bg: '#0b3c8a',
      fg: '#ffffff',
      accent: '#facc15',
      border: null,
      width: 768,
      height: 160,
    });
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    if (lights) lights.add(mat, 0.9, 'plaza');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(12, 2.4), mat);
    sign.position.set(t.x, t.y, t.z);
    sign.rotation.y = Math.atan2(-t.x, -t.z);
    root.add(sign);
    stats.poiSigns++;
  }

  stats.colliders = colliderCount;
  let tris = 0;
  root.traverse((o) => {
    if (o.isMesh) {
      const n = o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count;
      tris += n / 3;
    }
  });
  stats.tris = Math.round(tris);

  return {
    stats,
    update(_t = 0, _dt = 0, _lightState = null) {
      // Static exact-polygon OSM twin; photo/sign glows managed smoothly via `lights` registry.
    },
  };
}

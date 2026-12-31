/**
 * 1:1 OpenStreetMap exact-polygon digital twin + CC BY-SA 4.0 Wikimedia Commons
 * photo facades for Cochin International Airport (CIAL / COK), Nedumbassery.
 *
 * Data source: src/airport/osmData.json (real Overpass API extract: 3400.5 m
 * Runway 09/27, 52 taxiways, 7 aprons, 139 solar array polygons, 320 buildings
 * incl. CIAL Terminal-3, Terminal 1, Terminal 2, Cargo Terminal, ATC Tower,
 * 9 hangars, CIAL Fire Station, and CIAL Convention Centre).
 * Photo textures: public/textures/landmarks/cok-terminal-3.jpg & cok-solar.jpg
 * (CC BY-SA 4.0 — see public/textures/landmarks/CREDITS.md).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import osmData from './osmData.json' with { type: 'json' };
import { createRoadClearance, roadPieces } from '../attractions/roadClearance.js';
import { AIRPORT_ANGLE, AIRPORT_STARTS, onAirportClearance, toLocal, toWorld as layoutToWorld } from './layout.js';
import { makeSignTexture } from './materials.js';

function signedAreaXZ(ring) {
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
    if (!Number.isFinite(p?.[0]) || !Number.isFinite(p?.[1])) continue;
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.15) pts.push([p[0], p[1]]);
  }
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.15) {
    pts.pop();
  }
  if (pts.length < 3) return null;
  // Negative area in (x, z) === CCW in (x, -z) XY shape space (upward +Y & outward walls!)
  if (signedAreaXZ(pts) > 0) pts.reverse();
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

function makeShapeFromXZ(ring, holes = []) {
  const shape = new THREE.Shape();
  ring.forEach(([x, z], i) => {
    if (i === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  for (const rawHole of holes) {
    const hPts = normalizeRing(rawHole);
    if (!hPts) continue;
    hPts.reverse(); // CW hole in shape space
    const path = new THREE.Path();
    hPts.forEach(([x, z], i) => {
      if (i === 0) path.moveTo(x, -z);
      else path.lineTo(x, -z);
    });
    path.closePath();
    shape.holes.push(path);
  }
  return shape;
}

function buildFlatPolyGeo(ring, y, holes = [], tileMeters = 20) {
  const geo = new THREE.ShapeGeometry(makeShapeFromXZ(ring, holes));
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  if (tileMeters > 0) {
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) / tileMeters, pos.getZ(i) / tileMeters);
    }
    uv.needsUpdate = true;
  }
  return geo;
}

function buildWallGeo(ring, y0, y1, colorHex = null) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const c = colorHex !== null ? new THREE.Color(colorHex) : null;
  let dist = 0;

  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    const segLen = Math.hypot(x1 - x0, z1 - z0);
    if (segLen < 0.05) continue;
    const u0 = dist / 12;
    const u1 = (dist + segLen) / 12;
    dist += segLen;
    const vTop = (y1 - y0) / 10;

    // Outward CCW winding verified for signedAreaXZ(ring) < 0
    positions.push(
      x0, y0, z0, x1, y0, z1, x1, y1, z1,
      x0, y0, z0, x1, y1, z1, x0, y1, z0,
    );
    uvs.push(
      u0, 0, u1, 0, u1, vTop,
      u0, 0, u1, vTop, u0, vTop,
    );
    if (c) {
      for (let k = 0; k < 6; k++) colors.push(c.r, c.g, c.b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (c) geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildRibbonGeo(pts, width, y, tileMeters = 20) {
  const positions = [];
  const uvs = [];
  const indices = [];
  let dist = 0;
  const hw = width / 2;

  for (let i = 0; i < pts.length; i++) {
    const cur = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    if (i > 0) dist += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    const tx = next[0] - prev[0];
    const tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    positions.push(
      cur[0] - nx * hw, y, cur[1] - nz * hw,
      cur[0] + nx * hw, y, cur[1] + nz * hw,
    );
    const v = tileMeters > 0 ? dist / tileMeters : dist;
    uvs.push(0, v, width / (tileMeters || 1), v);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = i * 2;
    // Outward UP (+Y) winding
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function loadPhotoTexture(relPath) {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([180, 190, 200, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const loader = new THREE.TextureLoader();
  const tex = loader.load(relPath);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeDecalMat(width, height, draw) {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1);
    tex.needsUpdate = true;
    return new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  }
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  draw(c.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -20,
  });
}

function countTris(root) {
  let tris = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const g = o.geometry;
    const count = g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3;
    tris += o.isInstancedMesh ? count * o.count : count;
  });
  return Math.round(tris);
}

const ADJACENT_PALETTE = [
  0xe7dfd0, 0xd8d0c0, 0xcabfaa, 0xe4ccb4, 0xd4c4b0, 0xc8d2d8, 0xd5dad2,
];

const roads = createRoadClearance(roadPieces(osmData.highways, (lx, lz) => {
  const { x, z } = layoutToWorld(lx, lz);
  return onAirportClearance(x, z);
}));

const CANOPY_HEADROOM = 5;
const POST = 0.3;
/** Porches, covered walks and link bridges that vehicles pass under. */
const isOverhead = ({ tags }) => tags?.building === 'roof' || tags?.layer >= 1;
const canopyPosts = (ring) => ring
  .map(([x, z]) => [[x - POST, z - POST], [x - POST, z + POST], [x + POST, z + POST], [x + POST, z - POST]])
  .filter((post) => !roads.blocked(post));

export function buildAirportOsmTwin({
  group,
  addCollider,
  materials,
  lights,
  toWorld = layoutToWorld,
  localAngle = AIRPORT_ANGLE,
}) {
  const twin = new THREE.Group();
  twin.name = 'airport_osm_twin';
  group.add(twin);

  const startLocalPts = Object.values(AIRPORT_STARTS).map(([sx, sz]) => toLocal(sx, sz));
  const nearStart = (cx, cz, pad = 16) => (
    startLocalPts.some((s) => Math.hypot(s.lx - cx, s.lz - cz) < pad)
  );

  let colliderCount = 0;
  const registerEdgeCollider = (x0, z0, x1, z1) => {
    if (!addCollider) return;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) return;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    if (nearStart(cx, cz, 8)) return;
    const w = toWorld(cx, cz);
    const edgeAngle = Math.atan2(dz, dx);
    addCollider({
      x: w.x,
      z: w.z,
      hw: len / 2,
      hd: 0.25,
      // Matches grid.js overlapsBox() so hw aligns strictly along world edge
      r: -localAngle - edgeAngle,
    });
    colliderCount++;
  };

  // =========================================================================
  // 1. EXACT OSM APRONS (7 polygons, concrete expansion joints)
  // =========================================================================
  const apronGeos = [];
  for (const ap of osmData.aeroways.aprons) {
    const ring = normalizeRing(ap.ring);
    if (!ring) continue;
    apronGeos.push(buildFlatPolyGeo(ring, 0.052, [], 22));
  }
  if (apronGeos.length) {
    const m = new THREE.Mesh(mergeGeometries(apronGeos, false), materials.concreteApron);
    m.receiveShadow = true;
    twin.add(m);
  }

  // =========================================================================
  // 2. EXACT OSM TAXIWAYS (52 ribbons + yellow centerline markings)
  // =========================================================================
  const twyDeckGeos = [];
  const twyLineGeos = [];
  for (const twy of osmData.aeroways.taxiways) {
    if (!Array.isArray(twy.pts) || twy.pts.length < 2) continue;
    const w = twy.width || 23;
    twyDeckGeos.push(buildRibbonGeo(twy.pts, w, 0.058, 18));
    twyLineGeos.push(buildRibbonGeo(twy.pts, 0.36, 0.102, 10));
  }
  if (twyDeckGeos.length) {
    const m = new THREE.Mesh(mergeGeometries(twyDeckGeos, false), materials.asphalt);
    m.receiveShadow = true;
    twin.add(m);
  }
  if (twyLineGeos.length) {
    twin.add(new THREE.Mesh(mergeGeometries(twyLineGeos, false), materials.markingYellow));
  }

  // =========================================================================
  // 3. EXACT OSM RUNWAY 09/27 (3400.5 m × 45 m + shoulders + markings)
  // =========================================================================
  const rwyGeos = [];
  const rwyShoulderGeos = [];
  const rwyWhiteGeos = [];
  for (const rwy of osmData.aeroways.runways) {
    if (!Array.isArray(rwy.pts) || rwy.pts.length < 2) continue;
    const w = rwy.width || 45;
    rwyShoulderGeos.push(buildRibbonGeo(rwy.pts, w + 15, 0.048, 18));
    rwyGeos.push(buildRibbonGeo(rwy.pts, w, 0.072, 24));

    const p0 = rwy.pts[0];
    const p1 = rwy.pts[rwy.pts.length - 1];
    const totalLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const ux = (p1[0] - p0[0]) / totalLen;
    const uz = (p1[1] - p0[1]) / totalLen;
    const nx = -uz;
    const nz = ux;
    const rwyYaw = Math.atan2(ux, uz); // length along local Z when rotating Plane

    // Solid white edge stripes
    for (const side of [-1, 1]) {
      const off = side * (w / 2 - 1.0);
      const ptsOff = rwy.pts.map(([x, z]) => [x + nx * off, z + nz * off]);
      rwyWhiteGeos.push(buildRibbonGeo(ptsOff, 0.9, 0.098, 10));
    }
    // Centerline dashes
    for (let d = 140; d < totalLen - 160; d += 50) {
      const a = [p0[0] + ux * d, p0[1] + uz * d];
      const b = [p0[0] + ux * (d + 30), p0[1] + uz * (d + 30)];
      rwyWhiteGeos.push(buildRibbonGeo([a, b], 0.9, 0.098, 10));
    }
    // Piano keys + threshold bars + aiming points at both ends
    for (const dir of [0, 1]) {
      const base = dir === 0 ? p0 : p1;
      const inward = dir === 0 ? 1 : -1;
      const bx = base[0] + ux * inward * 1.2;
      const bz = base[1] + uz * inward * 1.2;
      rwyWhiteGeos.push(buildRibbonGeo([[bx - nx * (w / 2 - 0.6), bz - nz * (w / 2 - 0.6)], [bx + nx * (w / 2 - 0.6), bz + nz * (w / 2 - 0.6)]], 2.2, 0.099, 10));
      for (let k = 0; k < 6; k++) {
        for (const side of [-1, 1]) {
          const off = side * (3.2 + k * 3.3);
          const a = [base[0] + ux * inward * 6 + nx * off, base[1] + uz * inward * 6 + nz * off];
          const b = [base[0] + ux * inward * 36 + nx * off, base[1] + uz * inward * 36 + nz * off];
          rwyWhiteGeos.push(buildRibbonGeo([a, b], 1.8, 0.099, 10));
        }
      }
      // Aiming points
      for (const side of [-1, 1]) {
        const off = side * 11.5;
        const a = [base[0] + ux * inward * 276 + nx * off, base[1] + uz * inward * 276 + nz * off];
        const b = [base[0] + ux * inward * 324 + nx * off, base[1] + uz * inward * 324 + nz * off];
        rwyWhiteGeos.push(buildRibbonGeo([a, b], 9.2, 0.099, 10));
      }

      // Painted 09 / 27 numerals aligned with real OSM runway heading
      const numGeo = new THREE.PlaneGeometry(24, 30);
      numGeo.rotateX(-Math.PI / 2);
      const numMat = makeDecalMat(256, 256, (ctx, cw, ch) => {
        ctx.fillStyle = '#ecebe4';
        ctx.font = '800 165px "Inter", "Helvetica Neue", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.save();
        ctx.translate(cw / 2, ch / 2);
        ctx.scale(0.86, 1.3);
        ctx.fillText(dir === 0 ? '09' : '27', 0, 8);
        ctx.restore();
      });
      const numMesh = new THREE.Mesh(numGeo, numMat);
      numMesh.position.set(base[0] + ux * inward * 78, 0.101, base[1] + uz * inward * 78);
      numMesh.rotation.y = dir === 0 ? rwyYaw + Math.PI : rwyYaw;
      twin.add(numMesh);
    }
  }
  if (rwyShoulderGeos.length) {
    const m = new THREE.Mesh(mergeGeometries(rwyShoulderGeos, false), materials.asphalt);
    m.receiveShadow = true;
    twin.add(m);
  }
  if (rwyGeos.length) {
    const m = new THREE.Mesh(mergeGeometries(rwyGeos, false), materials.runwayAsphalt);
    m.receiveShadow = true;
    twin.add(m);
  }
  if (rwyWhiteGeos.length) {
    twin.add(new THREE.Mesh(mergeGeometries(rwyWhiteGeos, false), materials.markingWhite));
  }

  // =========================================================================
  // 4. EXACT 139 REAL SOLAR ARRAY POLYGONS (batched in 2 draw calls!)
  // =========================================================================
  const solarTopGeos = [];
  const solarWallGeos = [];
  for (const s of osmData.solar) {
    const mapped = normalizeRing(s.ring);
    const ring = mapped && roads.trim(mapped)?.[0];
    if (!ring) continue;
    solarTopGeos.push(buildFlatPolyGeo(ring, 1.25, [], 8));
    solarWallGeos.push(buildWallGeo(ring, 0, 1.25));
  }
  if (solarWallGeos.length) {
    twin.add(new THREE.Mesh(mergeGeometries(solarWallGeos, false), materials.steel));
  }
  if (solarTopGeos.length) {
    const m = new THREE.Mesh(mergeGeometries(solarTopGeos, false), materials.solarPanel);
    m.receiveShadow = true;
    twin.add(m);
  }

  // =========================================================================
  // 5. EXACT 320 EXTRUDED REAL OSM BUILDINGS (batched by material!)
  // =========================================================================
  const termWallGeos = [];
  const termRoofGeos = [];
  const hangarWallGeos = [];
  const hangarRoofGeos = [];
  const towerWallGeos = [];
  const towerRoofGeos = [];
  const otherWallGeos = [];
  const otherRoofGeos = [];
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff2828,
    emissive: 0xff2828,
    emissiveIntensity: 1.0,
    roughness: 0.25,
  });
  if (lights) lights.add(beaconMat, 2.5, 'beacon');

  let terminal3Center = null;
  const poiSignTargets = [];
  let extrudedBuildings = 0;

  for (let i = 0; i < osmData.buildings.length; i++) {
    const b = osmData.buildings[i];
    const mapped = normalizeRing(b.ring);
    const overhead = isOverhead(b);
    const outline = mapped && (overhead ? [mapped, ...(b.holes ?? [])] : roads.trim(mapped, b.holes));
    if (!outline) continue;
    const [ring, ...holes] = outline;
    const h = Math.max(overhead ? CANOPY_HEADROOM + 0.6 : 3.5, Math.min(55, b.h || 6));
    const posts = overhead ? canopyPosts(ring) : [];
    const aeroway = b.tags?.aeroway;
    const [cx, cz] = ringCentroid(ring);
    extrudedBuildings++;

    if (aeroway === 'terminal') {
      termWallGeos.push(buildWallGeo(ring, 0, h));
      termRoofGeos.push(buildFlatPolyGeo(ring, h, holes, 18));
      if (b.name?.includes('Terminal-3')) terminal3Center = [cx, cz, h];
      if (b.name) poiSignTargets.push({ name: b.name, cx, cz, y: h + 3.2, accent: '#eab308', bg: '#0b2f5c' });
    } else if (aeroway === 'hangar') {
      hangarWallGeos.push(buildWallGeo(ring, 0, h));
      hangarRoofGeos.push(buildFlatPolyGeo(ring, h, holes, 16));
      if (b.name) poiSignTargets.push({ name: b.name, cx, cz, y: h + 2.8, accent: '#38bdf8', bg: '#1e293b' });
    } else if (aeroway === 'tower') {
      towerWallGeos.push(buildWallGeo(ring, 0, h));
      towerRoofGeos.push(buildFlatPolyGeo(ring, h, holes, 10));
      // Glass observation cab collar + pulsing aviation beacon on top
      const cabRing = ring.map(([x, z]) => [cx + (x - cx) * 1.18, cz + (z - cz) * 1.18]);
      termWallGeos.push(buildWallGeo(cabRing, h - 5.5, h));
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), beaconMat);
      beacon.position.set(cx, h + 4.5, cz);
      twin.add(beacon);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.35, 4.5, 6), materials.steel);
      mast.position.set(cx, h + 2.25, cz);
      twin.add(mast);
      poiSignTargets.push({ name: 'COK ATC TOWER', cx, cz, y: h + 7.2, accent: '#ef4444', bg: '#111827' });
    } else {
      const col = ADJACENT_PALETTE[i % ADJACENT_PALETTE.length];
      otherWallGeos.push(buildWallGeo(ring, overhead ? CANOPY_HEADROOM : 0, h, col));
      posts.forEach((post) => otherWallGeos.push(buildWallGeo(post, 0, CANOPY_HEADROOM, col)));
      otherRoofGeos.push(buildFlatPolyGeo(ring, h, holes, 14));
      if (b.name && /CIAL|Convention|Fire Station|Flight Kitchen/i.test(b.name)) {
        poiSignTargets.push({ name: b.name, cx, cz, y: h + 3.0, accent: '#eab308', bg: '#0b2f5c' });
      }
    }

    // Solid edge colliders around real OSM footprint (skipping any point near AIRPORT_STARTS)
    for (const outline of overhead ? posts : [ring]) {
      for (let e = 0; e < outline.length; e++) registerEdgeCollider(...outline[e], ...outline[(e + 1) % outline.length]);
    }
  }

  const addMerged = (geos, mat, { castShadow = false, receiveShadow = true } = {}) => {
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    twin.add(mesh);
  };

  addMerged(termWallGeos, materials.glassCurtain, { castShadow: true });
  addMerged(termRoofGeos, materials.terracottaRoof, { castShadow: true });
  addMerged(hangarWallGeos, materials.corrugatedMetal, { castShadow: true });
  addMerged(hangarRoofGeos, materials.darkSteel, { castShadow: true });
  addMerged(towerWallGeos, materials.plasterWall, { castShadow: true });
  addMerged(towerRoofGeos, materials.darkSteel, { castShadow: true });
  addMerged(otherWallGeos, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }));
  addMerged(otherRoofGeos, materials.granitePlinth);

  // =========================================================================
  // 6. REAL CC BY-SA 4.0 FACADE / LANDMARK PHOTO BANNERS & POI SIGNS
  // =========================================================================
  let photoBanners = 0;
  const addPhotoBoard = (x, z, y, width, height, relPath, caption, rotY = 0) => {
    const tex = loadPhotoTexture(relPath);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: 0.22,
      roughness: 0.4,
    });
    if (lights) lights.add(mat, 0.95, 'apron');
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    holder.rotation.y = rotY;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 1.2, height + 1.2, 0.8), materials.darkSteel);
    holder.add(frame);
    for (const side of [-1, 1]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
      face.position.z = side * 0.44;
      if (side < 0) face.rotation.y = Math.PI;
      holder.add(face);
    }
    if (caption) {
      const capTex = makeSignTexture({
        lines: [caption],
        bg: '#0b2f5c',
        fg: '#fef3c7',
        accent: '#eab308',
        width: 768,
        height: 96,
      });
      const capMat = new THREE.MeshStandardMaterial({ map: capTex, emissiveMap: capTex, emissive: 0xffffff, emissiveIntensity: 0.2, roughness: 0.45 });
      if (lights) lights.add(capMat, 0.8, 'apron');
      const cap = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 2.2, 0.6), capMat);
      cap.position.y = -height / 2 - 1.6;
      holder.add(cap);
    }
    twin.add(holder);
    photoBanners++;
  };

  if (terminal3Center) {
    const [tx, tz, th] = terminal3Center;
    addPhotoBoard(tx, tz - 58, th + 10, 32, 22, 'textures/landmarks/cok-terminal-3.jpg', 'COCHIN INTERNATIONAL AIRPORT · TERMINAL 3 (CC BY-SA 4.0)', 0);
  }
  // Solar farm accent billboard near the largest northern real solar block
  addPhotoBoard(-300, -760, 14, 28, 18.5, 'textures/landmarks/cok-solar.jpg', 'CIAL SOLAR POWER PLANT · 100% SOLAR AIRPORT', 0);

  // Named building rooftop signage (readable from approach & air)
  for (const s of poiSignTargets) {
    const tex = makeSignTexture({
      lines: [s.name.toUpperCase()],
      bg: s.bg,
      fg: '#ffffff',
      accent: s.accent,
      width: 640,
      height: 128,
    });
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: 0.25,
      roughness: 0.42,
    });
    if (lights) lights.add(mat, 1.0, 'apron');
    const board = new THREE.Mesh(new THREE.BoxGeometry(Math.min(34, 14 + s.name.length * 0.9), 4.2, 0.6), mat);
    board.position.set(s.cx, s.y, s.cz);
    twin.add(board);
  }

  const stats = {
    runways: osmData.aeroways.runways.length,
    taxiways: osmData.aeroways.taxiways.length,
    aprons: osmData.aeroways.aprons.length,
    solarArrays: osmData.solar.length,
    buildings: extrudedBuildings,
    pois: poiSignTargets.length,
    photoBanners,
    colliders: colliderCount,
    tris: countTris(twin),
  };

  function update(t = 0, _dt = 0, lightState = null) {
    const night = typeof lightState === 'number' ? lightState : (lightState?.night ?? 0);
    const blink = Math.sin(t * 2.4) > 0.15 ? 1.0 : 0.2;
    beaconMat.emissiveIntensity = (0.45 + night * 2.4) * blink;
  }

  return { update, stats };
}

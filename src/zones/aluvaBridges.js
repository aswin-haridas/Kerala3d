import * as THREE from 'three';
import { heightAt, HIGHWAY } from '../world/mapData.js';
import { localFrame } from '../render/batch.js';
import { createBatch } from '../world/onGround.js';
import { closestOnLine } from '../geometry/polyline.js';
import { addMerged } from '../geometry/shapes.js';
import { createSignTexture } from '../render/textures.js';
import { createTexture } from './materials.js';

const HIGHWAY_CLEAR = HIGHWAY.halfWidth + 1.0;
const isClearOfHighway = (pts) => pts.every(([px, pz]) => closestOnLine(px, pz, HIGHWAY.centre).distance >= HIGHWAY_CLEAR);

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
const unitSphere = new THREE.SphereGeometry(0.5, 12, 8);

function masonryPierTexture() {
  return createTexture(256, 256, (ctx, random) => {
    ctx.fillStyle = '#5f5b55';
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 10; row++) {
      const y = row * 26;
      const offset = (row % 2) * 28;
      for (let col = -1; col < 6; col++) {
        const tone = 104 + Math.floor(random() * 34);
        ctx.fillStyle = `rgb(${tone},${tone - 3},${tone - 8})`;
        ctx.fillRect(col * 56 + offset + 2, y + 2, 52, 22);
      }
    }
  });
}

function concreteArchVault(spanLength, archRise, width, thickness) {
  const half = spanLength / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(-half, archRise + thickness);
  shape.lineTo(half, archRise + thickness);
  shape.lineTo(half, 0);
  const segs = 22;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = half - t * spanLength;
    const y = Math.sin(t * Math.PI) * archRise;
    shape.lineTo(z, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  // Orient extrusion along X width, span along Z
  geo.translate(0, 0, -width / 2);
  geo.rotateY(Math.PI / 2);
  return geo;
}

function bowstringArchRib(spanLength, archRise, ribWidth, ribDepth) {
  const segs = 20;
  const pts = Array.from({ length: segs + 1 }, (_, i) => {
    const t = i / segs;
    const z = (t - 0.5) * spanLength;
    const y = Math.sin(t * Math.PI) * archRise;
    return new THREE.Vector3(0, y, z);
  });
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 24, ribDepth * 0.5, 8, false);
  geo.scale(ribWidth / ribDepth, 1, 1);
  return geo;
}

const bridgePalettes = new WeakMap();

function createBridgePalette(materials, animatables) {
  if (bridgePalettes.has(materials)) return bridgePalettes.get(materials);
  const masonryMap = masonryPierTexture();
  masonryMap.repeat.set(2, 2);
  const masonry = new THREE.MeshStandardMaterial({ map: masonryMap, roughness: 0.92, metalness: 0.04 });
  const heritageConcrete = new THREE.MeshStandardMaterial({ color: 0xe6e0d2, roughness: 0.88, metalness: 0.02 });
  const steelTruss = new THREE.MeshStandardMaterial({ color: 0x565d63, roughness: 0.52, metalness: 0.65 });
  const lampGlow = new THREE.MeshStandardMaterial({ color: 0xffe4a0, emissive: 0xffba52, emissiveIntensity: 0.2, roughness: 0.3 });
  animatables.lamps.push({ material: lampGlow });
  const palette = {
    masonry,
    heritageConcrete,
    modernConcrete: materials.concrete,
    asphalt: materials.asphalt,
    metal: materials.metal,
    steelTruss,
    lampGlow,
  };
  bridgePalettes.set(materials, palette);
  return palette;
}

function addBridgePlaque(scene, animatables, culler, { title, sub, bg, fg, accent, x, y, z, yaw, width, height }) {
  const map = createSignTexture({ bg, fg, accent, title, sub, w: 1024, h: 256 });
  const mat = new THREE.MeshStandardMaterial({
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: animatables.signGlow ?? 0.25,
    roughness: 0.45,
  });
  animatables.signMats.add(mat);
  [0, Math.PI].forEach((turn) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw + turn;
    scene.add(mesh);
    culler.add(mesh, x, z, 0, 560);
  });
}

function buildTripleArchSpan(scene, context, { x, z, yaw, length = 141, width = 6.5, deckOffset = 5.4, heritage = true, addTiltedPillar = false }) {
  const { animatables, colliders, culler, materials } = context;
  const palette = createBridgePalette(materials, animatables);
  const deckY = Math.max(heightAt(x, z), 0.1) + deckOffset;
  const spans = 3;
  const spanLen = length / spans;
  const at = localFrame(x, z, yaw);

  const concreteMat = heritage ? palette.heritageConcrete : palette.modernConcrete;
  const concreteBatch = createBatch(unitBox, concreteMat, { castShadow: true, far: 1800 });
  const pierBatch = createBatch(unitBox, palette.masonry, { castShadow: true, far: 1800 });
  const asphaltBatch = createBatch(unitBox, palette.asphalt, { far: 1600 });
  const lampPostBatch = createBatch(unitCyl, palette.metal, { far: 1100 });
  const lampGlowBatch = createBatch(unitSphere, palette.lampGlow, { far: 1100 });
  const archGeos = [];

  // Drivable deck surface + subtle kerb (NO collider on carriageway!)
  asphaltBatch.place(x, deckY + 0.04, z, width - 1.1, 0.12, length, yaw, heritage ? 0x62605c : 0x52514e);

  // Triple concrete arch vaults
  for (let i = 0; i < spans; i++) {
    const along = ((i + 0.5) / spans - 0.5) * length;
    const [ax, az] = at(0, along);
    const archGeo = concreteArchVault(spanLen - 1.8, heritage ? 4.4 : 3.9, width, heritage ? 1.15 : 1.0);
    archGeo.rotateY(yaw).translate(ax, deckY - (heritage ? 5.55 : 4.9), az);
    archGeos.push(archGeo);
  }

  // Masonry river piers with triangular cutwater noses (no 2D collider blocking road deck)
  for (let i = 0; i <= spans; i++) {
    const along = (i / spans - 0.5) * length;
    const [px, pz] = at(0, along);
    const bottom = Math.min(heightAt(px, pz) - 2.0, -2.5);
    const pierH = deckY - 0.4 - bottom;
    pierBatch.place(px, bottom + pierH / 2, pz, width + 1.4, pierH, 2.8, yaw, 0xbab4aa);
    // Cutwater prows upstream & downstream
    [-1, 1].forEach((side) => {
      const [nx, nz] = at(side * (width / 2 + 1.05), along);
      pierBatch.place(nx, bottom + pierH / 2, nz, 1.8, pierH * 0.96, 1.8, yaw + Math.PI / 4, 0xa8a298);
    });
  }

  // Heritage panelled concrete parapet balustrades OR modern concrete crash rails
  // Keep inner walls, portal columns & colliders strictly outside the NH 544 carriageway
  [-1, 1].forEach((side) => {
    const across = side * (width / 2 - 0.28);
    const [rx, rz] = at(across, 0);
    const [rStartX, rStartZ] = at(across, -length / 2);
    const [rEndX, rEndZ] = at(across, length / 2);
    const clear = isClearOfHighway([[rStartX, rStartZ], [rx, rz], [rEndX, rEndZ]]);
    if (!clear) return;

    const railH = heritage ? 1.12 : 1.0;
    concreteBatch.place(rx, deckY + railH / 2, rz, 0.36, railH, length, yaw, heritage ? 0xebe5d7 : 0xc8c7c2);
    concreteBatch.place(rx, deckY + railH + 0.08, rz, 0.5, 0.16, length, yaw, heritage ? 0xf2ede0 : 0xd5d4ce);
    colliders.add({ x: rx, z: rz, hw: 0.25, hd: length / 2, r: yaw });

    const posts = Math.round(length / (heritage ? 9.4 : 14));
    for (let p = 0; p <= posts; p++) {
      const along = (p / posts - 0.5) * length;
      const [px, pz] = at(across, along);
      concreteBatch.place(px, deckY + railH * 0.58, pz, 0.62, railH + 0.22, 0.62, yaw, heritage ? 0xf4efe3 : 0xd0cfca);
      if (p % 2 === 0) {
        lampPostBatch.place(px, deckY + railH + 2.3, pz, 0.14, 4.4, 0.14, yaw, heritage ? 0x2f3b35 : 0x5c646a);
        lampGlowBatch.place(px, deckY + railH + 4.6, pz, 0.34, 0.34, 0.34, 0, 0xffe4a0);
      }
    }
    if (heritage) {
      for (let b = 0; b < Math.floor(length / 3); b++) {
        const along = (b / Math.floor(length / 3) - 0.5) * length + 1.5;
        const [bx, bz] = at(across, along);
        concreteBatch.place(bx, deckY + 0.6, bz, 0.44, 0.62, 1.8, yaw, 0xdfd8c8);
      }
    }
  });

  // Tilted historic construction pillar standing in Periyar near the 1940 bridge
  if (addTiltedPillar) {
    const [tx, tz] = at(width / 2 + 12.5, -18);
    if (isClearOfHighway([[tx, tz]])) {
      const ty = Math.min(heightAt(tx, tz) - 1, -1);
      const ph = 7.4;
      pierBatch.place(tx, ty + ph / 2, tz, 2.2, ph, 2.2, yaw + 0.3, 0x99938a, 0, 0.22);
    }
  }

  // Travancore heritage plaque on old bridge entrance (outer pillar only when near highway)
  if (heritage) {
    const [sx, sz] = at(0, length / 2 + 0.5);
    addBridgePlaque(scene, animatables, culler, {
      title: 'MARTHANDA VARMA BRIDGE',
      sub: 'മാർത്താണ്ഡവർമപ്പാലം · EST. 1940',
      bg: '#f4eee0',
      fg: '#3e2723',
      accent: '#b45309',
      x: sx,
      y: deckY + 6.2,
      z: sz,
      yaw,
      width: 6.2,
      height: 1.3,
    });
    [-width / 2 + 0.2, width / 2 - 0.2].forEach((across) => {
      const [px, pz] = at(across, length / 2 + 0.5);
      if (isClearOfHighway([[px, pz]])) {
        concreteBatch.place(px, deckY + 2.4, pz, 0.72, 4.8, 0.72, yaw, 0xf2ede0);
      }
    });
  }

  const archMesh = addMerged(scene, archGeos, concreteMat, { castShadow: true });
  if (archMesh) culler.add(archMesh, x, z, 0, 1800);
  [concreteBatch, pierBatch, asphaltBatch, lampPostBatch, lampGlowBatch].forEach((b) => b.build(scene, culler));
}

export function buildMarthandaVarmaTwinBridges(scene, context, oldBridge, newBridge) {
  // Orient from start->end points if polyline provided, else center+yaw
  const resolveSpan = (spec, fallbackLength, fallbackWidth) => {
    if (Array.isArray(spec?.pts) && spec.pts.length >= 2) {
      const a = spec.pts[0];
      const b = spec.pts[spec.pts.length - 1];
      return {
        x: (a[0] + b[0]) / 2,
        z: (a[1] + b[1]) / 2,
        yaw: Math.atan2(b[0] - a[0], b[1] - a[1]),
        length: Math.max(90, Math.hypot(b[0] - a[0], b[1] - a[1])),
        width: spec.width ?? fallbackWidth,
      };
    }
    return {
      x: spec.x,
      z: spec.z,
      yaw: spec.yaw ?? 0,
      length: spec.length ?? fallbackLength,
      width: spec.width ?? fallbackWidth,
    };
  };

  const oldSpan = resolveSpan(oldBridge, 141, 6.2);
  buildTripleArchSpan(scene, context, { ...oldSpan, heritage: true, addTiltedPillar: true });

  if (newBridge) {
    const newSpan = resolveSpan(newBridge, 144, 8.8);
    buildTripleArchSpan(scene, context, { ...newSpan, heritage: false });
  } else {
    // Graceful parallel 2002 twin deck slightly west of the 1940 bridge
    const offset = localFrame(oldSpan.x, oldSpan.z, oldSpan.yaw)(-12.2, 0);
    buildTripleArchSpan(scene, context, { ...oldSpan, x: offset[0], z: offset[1], width: 8.8, heritage: false });
  }
}

export function buildMangalapuzhaBridge(scene, context, spec, { bowstring = true } = {}) {
  const { animatables, colliders, culler, materials } = context;
  const palette = createBridgePalette(materials, animatables);

  let x; let z; let yaw; let length; let width;
  if (Array.isArray(spec?.pts) && spec.pts.length >= 2) {
    const a = spec.pts[0];
    const b = spec.pts[spec.pts.length - 1];
    x = (a[0] + b[0]) / 2;
    z = (a[1] + b[1]) / 2;
    yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
    length = Math.max(100, Math.hypot(b[0] - a[0], b[1] - a[1]));
    width = spec.width ?? (bowstring ? 7.8 : 8.8);
  } else {
    x = spec.x;
    z = spec.z;
    yaw = spec.yaw ?? 0;
    length = spec.length ?? 149.7;
    width = spec.width ?? (bowstring ? 7.8 : 8.8);
  }

  const deckY = Math.max(heightAt(x, z), 0.1) + 5.8;
  const spans = 3;
  const spanLen = length / spans;
  const at = localFrame(x, z, yaw);

  const concreteBatch = createBatch(unitBox, bowstring ? palette.heritageConcrete : palette.modernConcrete, { castShadow: true, far: 1800 });
  const pierBatch = createBatch(unitBox, palette.masonry, { castShadow: true, far: 1800 });
  const asphaltBatch = createBatch(unitBox, palette.asphalt, { far: 1600 });
  const lampPostBatch = createBatch(unitCyl, palette.metal, { far: 1100 });
  const lampGlowBatch = createBatch(unitSphere, palette.lampGlow, { far: 1100 });
  const archGeos = [];

  // Road deck + girder underside
  asphaltBatch.place(x, deckY + 0.05, z, width - 0.8, 0.12, length, yaw, 0x5c5a57);
  concreteBatch.place(x, deckY - 0.48, z, width + 0.4, 0.9, length, yaw, bowstring ? 0xd8d5ce : 0xc8c7c2);

  // Iconic 3 RCC bow-string overhead arch ribs framing the outer edges of NH 544 (clear of ±10.7m carriageways)
  const hwHit = closestOnLine(x, z, HIGHWAY.centre);
  const archHalfSpan = hwHit.distance < HIGHWAY_CLEAR ? HIGHWAY.halfWidth + 1.15 : width / 2 - 0.35;
  const hwAt = hwHit.distance < HIGHWAY_CLEAR ? localFrame(hwHit.x, hwHit.z, yaw) : at;

  if (bowstring) {
    for (let i = 0; i < spans; i++) {
      const along = ((i + 0.5) / spans - 0.5) * length;
      [-archHalfSpan, archHalfSpan].forEach((side) => {
        const [rx, rz] = hwAt(side, along);
        const rib = bowstringArchRib(spanLen - 1.4, 7.6, 0.72, 0.88);
        rib.rotateY(yaw).translate(rx, deckY + 0.1, rz);
        archGeos.push(rib);

        const hangers = 8;
        for (let h = 1; h < hangers; h++) {
          const t = h / hangers;
          const hzLocal = along + (t - 0.5) * (spanLen - 1.4);
          const topY = Math.sin(t * Math.PI) * 7.6;
          const [hx, hz] = hwAt(side, hzLocal);
          concreteBatch.place(hx, deckY + topY / 2, hz, 0.24, topY, 0.24, yaw, 0xe4e2dc);
        }
      });
      for (let b = 2; b <= 6; b += 2) {
        const t = b / 8;
        const bzLocal = along + (t - 0.5) * (spanLen - 1.4);
        const topY = Math.sin(t * Math.PI) * 7.6;
        const [tx, tz] = hwAt(0, bzLocal);
        concreteBatch.place(tx, deckY + topY, tz, archHalfSpan * 2, 0.42, 0.42, yaw, 0xdedcd5);
      }
    }
  }

  // Piers (no 2D collider blocking road deck)
  for (let i = 0; i <= spans; i++) {
    const along = (i / spans - 0.5) * length;
    const [px, pz] = at(0, along);
    const bottom = Math.min(heightAt(px, pz) - 2.0, -2.5);
    const pierH = deckY - 0.8 - bottom;
    pierBatch.place(px, bottom + pierH / 2, pz, width + 1.2, pierH, 2.6, yaw, 0xb6b0a6);
  }
  // Outer parapet walls & colliders strictly outside HIGHWAY_CLEAR
  [-1, 1].forEach((side) => {
    const across = side * archHalfSpan;
    const [rx, rz] = hwAt(across, 0);
    const [rsx, rsz] = hwAt(across, -length / 2);
    const [rex, rez] = hwAt(across, length / 2);
    if (!isClearOfHighway([[rsx, rsz], [rx, rz], [rex, rez]])) return;
    if (!bowstring) return;
    concreteBatch.place(rx, deckY + 0.55, rz, 0.36, 1.0, length, yaw, 0xdfddd6);
    colliders.add({ x: rx, z: rz, hw: 0.24, hd: length / 2, r: yaw });
    for (let p = 0; p <= 8; p++) {
      const [lx, lz] = hwAt(across, (p / 8 - 0.5) * length);
      lampPostBatch.place(lx, deckY + 2.8, lz, 0.14, 4.2, 0.14, yaw, 0x454d54);
      lampGlowBatch.place(lx, deckY + 4.95, lz, 0.32, 0.32, 0.32, 0, 0xffe4a0);
    }
  });

  const ribMesh = addMerged(scene, archGeos, palette.heritageConcrete, { castShadow: true });
  if (ribMesh) culler.add(ribMesh, x, z, 0, 1800);
  [concreteBatch, pierBatch, asphaltBatch, lampPostBatch, lampGlowBatch].forEach((b) => b.build(scene, culler));
}

export function buildAluvaRailwayBridge(scene, context, spec) {
  const { animatables, culler, materials } = context;
  const palette = createBridgePalette(materials, animatables);

  let x; let z; let yaw; let length;
  if (Array.isArray(spec?.pts) && spec.pts.length >= 2) {
    const a = spec.pts[0];
    const b = spec.pts[spec.pts.length - 1];
    x = (a[0] + b[0]) / 2;
    z = (a[1] + b[1]) / 2;
    yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
    length = Math.max(60, Math.hypot(b[0] - a[0], b[1] - a[1]));
  } else {
    x = spec.x;
    z = spec.z;
    yaw = spec.yaw ?? 0;
    length = spec.length ?? 242;
  }

  const width = 10.6;
  const deckY = Math.max(heightAt(x, z), 0.1) + 6.4;
  const spans = Math.max(4, Math.round(length / 38));
  const spanLen = length / spans;
  const at = localFrame(x, z, yaw);

  const steelBatch = createBatch(unitBox, palette.steelTruss, { castShadow: true, far: 1900 });
  const pierBatch = createBatch(unitBox, palette.masonry, { castShadow: true, far: 1900 });
  const deckBatch = createBatch(unitBox, materials.concrete, { castShadow: true, far: 1700 });
  const mastBatch = createBatch(unitBox, palette.metal, { far: 1200 });

  // Double-track railway deck + adjacent Aluva–Thuruth pedestrian walkway
  deckBatch.place(x, deckY, z, width, 0.5, length, yaw, 0x73706a);
  const [wx, wz] = at(width / 2 + 1.25, 0);
  deckBatch.place(wx, deckY - 0.1, wz, 2.2, 0.3, length, yaw, 0xbab6ae);
  const [wrx, wrz] = at(width / 2 + 2.25, 0);
  steelBatch.place(wrx, deckY + 0.65, wrz, 0.1, 1.2, length, yaw, 0x4b5359);

  // Steel through-truss spans (top/bottom chords, verticals, X-bracing diagonals)
  for (let i = 0; i < spans; i++) {
    const startAlong = (i / spans - 0.5) * length;
    const midAlong = startAlong + spanLen / 2;
    const trussH = 6.2;
    [-width / 2, 0, width / 2].forEach((side) => {
      const [bx, bz] = at(side, midAlong);
      steelBatch.place(bx, deckY + 0.2, bz, 0.42, 0.62, spanLen - 0.8, yaw, 0x4f565c);
      steelBatch.place(bx, deckY + trussH, bz, 0.38, 0.46, spanLen - 2.6, yaw, 0x565e65);
      const panels = 5;
      for (let p = 0; p <= panels; p++) {
        const zLocal = startAlong + (p / panels) * spanLen;
        const [vx, vz] = at(side, zLocal);
        steelBatch.place(vx, deckY + trussH / 2, vz, 0.28, trussH, 0.28, yaw, 0x5c646b);
        if (p < panels) {
          const diagZ = zLocal + spanLen / (panels * 2);
          const [dx, dz] = at(side, diagZ);
          const diagLen = Math.hypot(spanLen / panels, trussH);
          const tilt = Math.atan2(spanLen / panels, trussH);
          steelBatch.place(dx, deckY + trussH / 2, dz, 0.18, diagLen, 0.18, yaw, 0x484f55, 0, p % 2 === 0 ? tilt : -tilt);
        }
      }
    });
    // Overhead lateral cross struts
    for (let p = 1; p < 5; p++) {
      const [cx, cz] = at(0, startAlong + (p / 5) * spanLen);
      steelBatch.place(cx, deckY + trussH, cz, width, 0.28, 0.28, yaw, 0x565e65);
    }
    // 25kV AC OHE catenary portal
    const [mx, mz] = at(0, midAlong);
    mastBatch.place(mx, deckY + 4.8, mz, width + 0.6, 0.18, 0.18, yaw, 0x8d959b);
  }

  // Heavy dressed-masonry river piers
  for (let i = 0; i <= spans; i++) {
    const along = (i / spans - 0.5) * length;
    const [px, pz] = at(0, along);
    const bottom = Math.min(heightAt(px, pz) - 2.0, -2.5);
    const pierH = deckY - 0.3 - bottom;
    pierBatch.place(px, bottom + pierH / 2, pz, width + 1.8, pierH, 3.0, yaw, 0x8f8a82);
  }

  [steelBatch, pierBatch, deckBatch, mastBatch].forEach((b) => b.build(scene, culler));
}

export function buildRiverJetty(scene, context, spot) {
  const { animatables, colliders, culler, materials } = context;
  const palette = createBridgePalette(materials, animatables);
  const { x, z, yaw = 0 } = spot;
  const base = Math.max(heightAt(x, z), 0.1);
  const at = localFrame(x, z, yaw);
  const wood = new THREE.MeshStandardMaterial({ color: 0x5d3d24, roughness: 0.8 });

  const deck = createBatch(unitBox, wood, { castShadow: true, far: 900 });
  const posts = createBatch(unitCyl, palette.metal, { far: 700 });
  const glow = createBatch(unitSphere, palette.lampGlow, { far: 700 });

  deck.place(x, base + 0.9, z, 3.8, 0.24, 15.0, yaw, 0x765032);
  for (let along = -6; along <= 6; along += 3) {
    [-1.6, 1.6].forEach((side) => {
      const [px, pz] = at(side, along);
      posts.place(px, base + 0.1, pz, 0.24, 3.2, 0.24, yaw, 0x454a4f);
    });
  }
  const [lx, lz] = at(0, 7.2);
  posts.place(lx, base + 2.4, lz, 0.12, 3.0, 0.12, yaw, 0x3b4147);
  glow.place(lx, base + 3.95, lz, 0.28, 0.28, 0.28, 0, 0xffe4a0);
  colliders.add({ x, z, hw: 1.9, hd: 7.4, r: yaw });

  [deck, posts, glow].forEach((b) => b.build(scene, culler));
}

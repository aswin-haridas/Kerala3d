/**
 * Iconic architectural landmarks for Cochin International Airport (CIAL / COK):
 * - Terminal 3 (International): Multi-tiered Kerala Mangalore-tile roofs, grand
 *   nalukettu entrance pavilion, double-height backlit blue-green curtain wall,
 *   sweeping departure drop-off porte-cochère canopy, bilingual glowing signage,
 *   airside boarding pier & articulated glass aerobridges docked at T3-1..T3-6.
 * - Terminal 1 (Domestic): Cohesive Kerala sloped-roof domestic terminal with
 *   drop-off canopy, bilingual signage, aerobridges at T1-1..T1-6, and covered
 *   Kerala-styled link corridor connecting T1 and T3.
 * - ATC Tower: Tapered octagonal concrete shaft with ribs, observation gallery,
 *   cantilevered 360° outward-angled glass cab, radar radome, VHF antennas,
 *   rotating anemometer, and pulsing red aviation obstruction beacon.
 * - Cargo Terminal, MRO / CIASL Twin Arch Hangars & ARFF Fire Station.
 */
import * as THREE from 'three';
import {
  AIRPORT_ANGLE,
  APRON,
  ATC_TOWER,
  CARGO,
  FIRE_STATION,
  FORECOURT,
  HANGAR,
  STANDS,
  TERMINAL_1,
  TERMINAL_3,
  toWorld as defaultToWorld,
} from './layout.js';
import { makeSignTexture } from './materials.js';

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
const UNIT_OCT = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
const UNIT_SPHERE = new THREE.SphereGeometry(0.5, 14, 10);

const _dummy = new THREE.Object3D();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Vector3();

/** Push one triangle with automatic outward normal verification against `outDir`. */
function pushTri(pos, uvs, a, b, c, ua, ub, uc, outDir) {
  _vA.set(a[0], a[1], a[2]);
  _vB.set(b[0], b[1], b[2]);
  _vC.set(c[0], c[1], c[2]);
  _e1.subVectors(_vB, _vA);
  _e2.subVectors(_vC, _vA);
  _n.crossVectors(_e1, _e2);
  if (outDir) {
    _c.set(outDir[0], outDir[1], outDir[2]);
    if (_n.dot(_c) < 0) {
      pos.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
      uvs.push(ua[0], ua[1], uc[0], uc[1], ub[0], ub[1]);
      return;
    }
  }
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
}

function pushQuad(pos, uvs, a, b, c, d, uSpan, vSpan, outDir) {
  pushTri(pos, uvs, a, b, c, [0, 0], [uSpan, 0], [uSpan, vSpan], outDir);
  pushTri(pos, uvs, a, c, d, [0, 0], [uSpan, vSpan], [0, vSpan], outDir);
}

/**
 * Create a hipped Kerala Mangalore-tile roof geometry centered at (0, 0, 0) base.
 * UV scaled in real meters (`tileScale` m per texture repeat).
 */
function createHipRoofGeometry(width, depth, rise, insetRatio = 0.85, tileScale = 6.5) {
  const hw = width / 2;
  const hd = depth / 2;
  const alongX = width >= depth;
  const inset = Math.min(hw, hd) * insetRatio;
  const p0 = alongX ? [-hw + inset, rise, 0] : [0, rise, -hd + inset];
  const p1 = alongX ? [hw - inset, rise, 0] : [0, rise, hd - inset];
  const nw = [-hw, 0, -hd];
  const ne = [hw, 0, -hd];
  const se = [hw, 0, hd];
  const sw = [-hw, 0, hd];

  const pos = [];
  const uvs = [];
  if (alongX) {
    const slope = Math.hypot(hd, rise);
    pushQuad(pos, uvs, sw, se, p1, p0, width / tileScale, slope / tileScale, [0, hd, rise]);
    pushQuad(pos, uvs, ne, nw, p0, p1, width / tileScale, slope / tileScale, [0, -hd, -rise]);
    const endSlope = Math.hypot(inset, rise);
    pushTri(pos, uvs, nw, sw, p0, [0, 0], [depth / tileScale, 0], [depth * 0.5 / tileScale, endSlope / tileScale], [-rise, inset, 0]);
    pushTri(pos, uvs, se, ne, p1, [0, 0], [depth / tileScale, 0], [depth * 0.5 / tileScale, endSlope / tileScale], [rise, inset, 0]);
  } else {
    const slope = Math.hypot(hw, rise);
    pushQuad(pos, uvs, nw, sw, p1, p0, depth / tileScale, slope / tileScale, [-hw, rise, 0]);
    pushQuad(pos, uvs, se, ne, p0, p1, depth / tileScale, slope / tileScale, [hw, rise, 0]);
    const endSlope = Math.hypot(inset, rise);
    pushTri(pos, uvs, ne, nw, p0, [0, 0], [width / tileScale, 0], [width * 0.5 / tileScale, endSlope / tileScale], [0, inset, -rise]);
    pushTri(pos, uvs, sw, se, p1, [0, 0], [width / tileScale, 0], [width * 0.5 / tileScale, endSlope / tileScale], [0, inset, rise]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a Kerala flared double-pitched gable roof (with optional flared lower eaves)
 * ridge running along `ridgeAlongX` (true = X, false = Z). Returns { roof, gables }.
 */
function createGableRoofGeometry(width, depth, rise, ridgeAlongX = false, flare = 0.0, tileScale = 6.0) {
  const hw = width / 2;
  const hd = depth / 2;
  const pos = [];
  const uvs = [];
  const gPos = [];
  const gUvs = [];

  if (!ridgeAlongX) {
    // Ridge runs along Z (classic Kerala entrance pavilion gable facing north/south!)
    const over = hw * flare;
    const slope = Math.hypot(hw + over, rise);
    pushQuad(pos, uvs, [-hw, 0, hd + over], [-hw, 0, -hd - over], [0, rise, -hd - over * 1.6], [0, rise, hd + over * 1.6],
      (depth + over * 2) / tileScale, slope / tileScale, [-rise, hw, 0]);
    pushQuad(pos, uvs, [hw, 0, -hd - over], [hw, 0, hd + over], [0, rise, hd + over * 1.6], [0, rise, -hd - over * 1.6],
      (depth + over * 2) / tileScale, slope / tileScale, [rise, hw, 0]);
    pushTri(gPos, gUvs, [-hw, 0, -hd], [hw, 0, -hd], [0, rise, -hd], [0, 0], [width / 4, 0], [width / 8, rise / 4], [0, 0, -1]);
    pushTri(gPos, gUvs, [hw, 0, hd], [-hw, 0, hd], [0, rise, hd], [0, 0], [width / 4, 0], [width / 8, rise / 4], [0, 0, 1]);
  } else {
    const over = hd * flare;
    const slope = Math.hypot(hd + over, rise);
    pushQuad(pos, uvs, [-hw - over, 0, hd], [hw + over, 0, hd], [hw + over * 1.6, rise, 0], [-hw - over * 1.6, rise, 0],
      (width + over * 2) / tileScale, slope / tileScale, [0, hd, rise]);
    pushQuad(pos, uvs, [hw + over, 0, -hd], [-hw - over, 0, -hd], [-hw - over * 1.6, rise, 0], [hw + over * 1.6, rise, 0],
      (width + over * 2) / tileScale, slope / tileScale, [0, hd, -rise]);
    pushTri(gPos, gUvs, [-hw, 0, hd], [-hw, 0, -hd], [-hw, rise, 0], [0, 0], [depth / 4, 0], [depth / 8, rise / 4], [-1, 0, 0]);
    pushTri(gPos, gUvs, [hw, 0, -hd], [hw, 0, hd], [hw, rise, 0], [0, 0], [depth / 4, 0], [depth / 8, rise / 4], [1, 0, 0]);
  }

  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  roof.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  roof.computeVertexNormals();

  const gables = new THREE.BufferGeometry();
  gables.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
  gables.setAttribute('uv', new THREE.Float32BufferAttribute(gUvs, 2));
  gables.computeVertexNormals();
  return { roof, gables };
}

/** Build a curved arch barrel-vault shell for the MRO / CIASL hangars. */
function createBarrelRoofGeometry(span, length, archHeight, segments = 20, tileScale = 10) {
  const halfSpan = span / 2;
  const halfLen = length / 2;
  const pos = [];
  const uvs = [];
  let arcDist = 0;
  let prevX = -halfSpan;
  let prevY = 0;

  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const angle = Math.PI * (1 - t); // PI -> 0
    const x = Math.cos(angle) * halfSpan;
    const y = Math.sin(angle) * archHeight;
    const segLen = Math.hypot(x - prevX, y - prevY);
    const u0 = arcDist / tileScale;
    const u1 = (arcDist + segLen) / tileScale;
    const vLen = length / tileScale;
    const midX = (prevX + x) * 0.5;
    const midY = (prevY + y) * 0.5;

    pushTri(pos, uvs, [prevX, prevY, -halfLen], [x, y, -halfLen], [x, y, halfLen], [u0, 0], [u1, 0], [u1, vLen], [midX, midY, 0]);
    pushTri(pos, uvs, [prevX, prevY, -halfLen], [x, y, halfLen], [prevX, prevY, halfLen], [u0, 0], [u1, vLen], [u0, vLen], [midX, midY, 0]);

    arcDist += segLen;
    prevX = x;
    prevY = y;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Create a world-scaled BoxGeometry UV-mapped per face so textures never stretch on big walls. */
function makeScaledBox(w, h, d, uvMeters = 10) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (ny > 0.5) uv.setXY(i, x / uvMeters, z / uvMeters);
    else if (nx > 0.5) uv.setXY(i, z / uvMeters, y / uvMeters);
    else uv.setXY(i, x / uvMeters, y / uvMeters);
  }
  return geo;
}

/** Instanced batch helper for clean low-draw-call mullions, rafters, columns, downlights. */
function createInstancer(geometry, material, { castShadow = false, receiveShadow = true } = {}) {
  const entries = [];
  return {
    add(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
      entries.push([x, y, z, sx, sy, sz, rx, ry, rz]);
    },
    build(parent) {
      if (!entries.length) return null;
      const mesh = new THREE.InstancedMesh(geometry, material, entries.length);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      for (let i = 0; i < entries.length; i++) {
        const [x, y, z, sx, sy, sz, rx, ry, rz] = entries[i];
        _dummy.position.set(x, y, z);
        _dummy.rotation.set(rx, ry, rz);
        _dummy.scale.set(sx, sy, sz);
        _dummy.updateMatrix();
        mesh.setMatrixAt(i, _dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      parent.add(mesh);
      return mesh;
    },
  };
}

/** Build a glowing bilingual sign board mounted cleanly at local (x, y, z). */
function addSignBoard(parent, lights, {
  lines,
  bg = '#0b2f5c',
  fg = '#ffffff',
  accent = '#d4a63a',
  border = '#d4a63a',
  width = 16,
  height = 3.2,
  texW = 1024,
  texH = 256,
  x = 0,
  y = 0,
  z = 0,
  rotY = 0,
  baseGlow = 1.25,
  lightGroup = 'terminal',
  frameMat = null,
}) {
  const tex = makeSignTexture({ lines, bg, fg, accent, border, width: texW, height: texH });
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: baseGlow * 0.25,
    roughness: 0.36,
    metalness: 0.08,
  });
  if (lights) lights.add(mat, baseGlow, lightGroup);

  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = rotY;

  if (frameMat) {
    const backing = new THREE.Mesh(new THREE.BoxGeometry(width + 0.5, height + 0.45, 0.32), frameMat);
    backing.position.z = -0.17;
    holder.add(backing);
  }
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  holder.add(panel);
  parent.add(holder);
  return holder;
}

/** Add a glowing warm ceiling downlight / fascia strip instancer. */
function makeEmissiveMat(color, baseGlow = 1.6, roughness = 0.2) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: baseGlow * 0.15,
    roughness,
    metalness: 0.05,
  });
}

function buildTerminalMaterials(base) {
  const teakTimber = new THREE.MeshStandardMaterial({
    color: 0x3b2214,
    roughness: 0.78,
    metalness: 0.04,
  });
  const warmTimber = new THREE.MeshStandardMaterial({
    color: 0x5c361e,
    roughness: 0.72,
    metalness: 0.04,
  });
  const canopyRoofMat = new THREE.MeshStandardMaterial({
    color: 0xd9e4eb,
    roughness: 0.26,
    metalness: 0.38,
    side: THREE.DoubleSide,
  });
  const canopySoffitMat = new THREE.MeshStandardMaterial({
    color: 0x2c3640,
    roughness: 0.58,
    metalness: 0.45,
    side: THREE.DoubleSide,
  });
  const ridgeCapMat = new THREE.MeshStandardMaterial({
    color: 0x6b2814,
    roughness: 0.7,
    metalness: 0.08,
  });
  const mullionMat = new THREE.MeshStandardMaterial({
    color: 0x222c34,
    roughness: 0.34,
    metalness: 0.78,
  });
  const concreteShaft = new THREE.MeshStandardMaterial({
    color: 0xc8c3b8,
    roughness: 0.86,
    metalness: 0.05,
  });
  const concreteLight = new THREE.MeshStandardMaterial({
    color: 0xe8e4dc,
    roughness: 0.8,
    metalness: 0.04,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x16181a,
    roughness: 0.94,
    metalness: 0.05,
  });
  const bridgeSideGlass = new THREE.MeshStandardMaterial({
    color: 0x3b7a8c,
    roughness: 0.12,
    metalness: 0.38,
    transparent: true,
    opacity: 0.78,
  });
  const atcGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1d5b54,
    roughness: 0.08,
    metalness: 0.58,
    envMapIntensity: 2.2,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });
  const fireRed = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.38,
    metalness: 0.22,
  });
  const shutterMat = new THREE.MeshStandardMaterial({
    color: 0x4b5563,
    roughness: 0.55,
    metalness: 0.52,
  });
  const interiorWarmGlow = makeEmissiveMat(0xffd28a, 1.35, 0.45);
  const interiorBandGlow = makeEmissiveMat(0xffe4b3, 1.55, 0.35);
  const canopyLightGlow = makeEmissiveMat(0xfff0cc, 1.85, 0.2);
  const bridgeGlow = makeEmissiveMat(0xffe8ba, 1.4, 0.35);
  const redBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xff2a1f,
    emissive: 0xff1e10,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const arffBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xff6a1a,
    emissive: 0xff3b0d,
    emissiveIntensity: 1.8,
    roughness: 0.22,
  });

  // Slightly richer tinted curtain wall clone so terminals read crisp blue-green glass
  const tCurtain = base.glassCurtain.clone();
  tCurtain.envMapIntensity = 2.1;

  return {
    ...base,
    tCurtain,
    teakTimber,
    warmTimber,
    canopyRoofMat,
    canopySoffitMat,
    ridgeCapMat,
    mullionMat,
    concreteShaft,
    concreteLight,
    rubberMat,
    bridgeSideGlass,
    atcGlassMat,
    fireRed,
    shutterMat,
    interiorWarmGlow,
    interiorBandGlow,
    canopyLightGlow,
    bridgeGlow,
    redBeaconMat,
    arffBeaconMat,
  };
}

/**
 * Shared builder for Terminal 3 (International) & Terminal 1 (Domestic):
 * Kerala terracotta hipped & gabled multi-tier roofs, teak eaves/rafters,
 * backlit double-height glass curtain walls, granite piers, departure canopy,
 * bilingual fascia signage, and airside boarding pier.
 */
function buildKeralaTerminal(parent, mats, lights, addWorldBox, spec, isHero) {
  const { x0, x1, z0, z1, height, ridgeHeight, canopy } = spec;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const width = x1 - x0;
  const depth = z1 - z0;
  const roofRise = ridgeHeight - height;
  const term = new THREE.Group();
  parent.add(term);

  // Batch repeated architectural details into minimal draw calls
  const mullions = createInstancer(UNIT_BOX, mats.mullionMat);
  const rafters = createInstancer(UNIT_BOX, mats.teakTimber);
  const piers = createInstancer(UNIT_BOX, mats.granitePlinth, { castShadow: isHero });
  const downlights = createInstancer(UNIT_CYL, mats.canopyLightGlow);
  const interiorBands = createInstancer(UNIT_BOX, mats.interiorBandGlow);

  // 1. Solid granite base plinth (slightly wider than building box)
  const plinthH = 1.25;
  const plinth = new THREE.Mesh(makeScaledBox(width + 3, plinthH, depth + 2.4, 8), mats.granitePlinth);
  plinth.position.set(cx, plinthH / 2, cz);
  plinth.receiveShadow = true;
  term.add(plinth);

  // 2. Warm backlit interior hall core (recessed behind curtain wall glass)
  const core = new THREE.Mesh(
    makeScaledBox(width - 4.4, height - 1.6, depth - 4.4, 16),
    mats.interiorWarmGlow,
  );
  core.position.set(cx, (height - 1.6) / 2 + 0.8, cz);
  term.add(core);

  // Dark departure hall ceiling & floor mezzanine slab silhouettes visible through glass
  for (const frac of [0.46, 0.9]) {
    const slab = new THREE.Mesh(UNIT_BOX, mats.darkSteel);
    slab.scale.set(width - 0.6, 0.55, depth - 0.6);
    slab.position.set(cx, height * frac, cz);
    term.add(slab);
  }

  // Warm recessed ceiling downlight strips visible across front & rear facades
  const stripStep = isHero ? 16 : 14;
  for (let x = x0 + 12; x <= x1 - 12; x += stripStep) {
    for (const faceZ of [z0 + 1.2, z1 - 1.2]) {
      interiorBands.add(x, height * 0.42, faceZ, stripStep * 0.58, 0.25, 0.3);
      interiorBands.add(x, height * 0.84, faceZ, stripStep * 0.58, 0.28, 0.3);
    }
  }

  // 3. Double-height blue-green curtain-wall glass shell (sits slightly proud of interior core)
  const glassShellH = height - plinthH;
  const glassGeo = makeScaledBox(width - 0.8, glassShellH, depth - 0.8, 18);
  const glassMat = mats.tCurtain.clone();
  glassMat.transparent = true;
  glassMat.opacity = 0.72;
  const glassShell = new THREE.Mesh(glassGeo, glassMat);
  glassShell.position.set(cx, plinthH + glassShellH / 2, cz);
  glassShell.castShadow = true;
  glassShell.receiveShadow = true;
  term.add(glassShell);

  // Cream plaster / granite lower spandrel parapet band on sides & upper cornice
  const bandMat = isHero ? mats.creamFacade : mats.plasterWall;
  const upperCornice = new THREE.Mesh(makeScaledBox(width + 1.4, 1.85, depth + 1.4, 14), bandMat);
  upperCornice.position.set(cx, height - 0.9, cz);
  upperCornice.castShadow = true;
  upperCornice.receiveShadow = true;
  term.add(upperCornice);

  // Crisp CIAL royal-blue architectural fascia band beneath eaves
  const fasciaBand = new THREE.Mesh(UNIT_BOX, mats.cialBlue);
  fasciaBand.scale.set(width + 1.8, 0.75, depth + 1.8);
  fasciaBand.position.set(cx, height - 0.05, cz);
  term.add(fasciaBand);

  // Gold accent pin-stripe framing the blue band
  const goldTrim = new THREE.Mesh(UNIT_BOX, mats.goldAccent);
  goldTrim.scale.set(width + 2.1, 0.2, depth + 2.1);
  goldTrim.position.set(cx, height - 0.45, cz);
  term.add(goldTrim);

  // Horizontal window transoms & vertical curtain mullions (batched!)
  const mullionStep = isHero ? 8 : 8;
  for (let x = x0 + 4; x <= x1 - 4; x += mullionStep) {
    mullions.add(x, plinthH + glassShellH / 2, z0 - 0.02, 0.24, glassShellH, 0.36);
    mullions.add(x, plinthH + glassShellH / 2, z1 + 0.02, 0.24, glassShellH, 0.36);
  }
  for (let z = z0 + 6; z <= z1 - 6; z += 8) {
    mullions.add(x0 - 0.02, plinthH + glassShellH / 2, z, 0.36, glassShellH, 0.24);
    mullions.add(x1 + 0.02, plinthH + glassShellH / 2, z, 0.36, glassShellH, 0.24);
  }
  for (const hFrac of [0.28, 0.56, 0.8]) {
    const ty = plinthH + glassShellH * hFrac;
    mullions.add(cx, ty, z0 - 0.04, width, 0.26, 0.32);
    mullions.add(cx, ty, z1 + 0.04, width, 0.26, 0.32);
    mullions.add(x0 - 0.04, ty, cz, 0.32, 0.26, depth);
    mullions.add(x1 + 0.04, ty, cz, 0.32, 0.26, depth);
  }

  // Monumental granite structural piers along landside & airside facades
  const pierStep = isHero ? 32 : 32;
  for (let x = x0 + 8; x <= x1 - 8; x += pierStep) {
    piers.add(x, height / 2, z0 - 0.55, 2.2, height, 1.8);
    piers.add(x, height / 2, z1 + 0.55, 2.2, height, 1.8);
  }
  // Strong corner granite pylons anchoring the Kerala roofline
  for (const sx of [x0 + 3, x1 - 3]) {
    for (const sz of [z0 + 3, z1 - 3]) {
      piers.add(sx, height / 2, sz, 7.2, height + 0.4, 7.2);
    }
  }

  // 4. Sweeping multi-tiered Kerala Mangalore clay-tile roof with deep overhangs
  const eaveOver = isHero ? 5.2 : 4.2;
  const roofW = width + eaveOver * 2;
  const roofD = depth + eaveOver * 2;
  const mainHip = new THREE.Mesh(
    createHipRoofGeometry(roofW, roofD, roofRise + 2.2, 0.45, 7.0),
    mats.terracottaRoof,
  );
  mainHip.position.set(cx, height + 0.1, cz);
  mainHip.castShadow = true;
  mainHip.receiveShadow = true;
  term.add(mainHip);

  // Dark teak timber fascia skirt framing the overhanging eaves
  const fasciaEave = new THREE.Mesh(UNIT_BOX, mats.teakTimber);
  fasciaEave.scale.set(roofW + 0.4, 0.65, roofD + 0.4);
  fasciaEave.position.set(cx, height + 0.15, cz);
  term.add(fasciaEave);

  // Dark ridge cap along the main roof spine
  const ridgeLen = roofW - Math.min(roofW, roofD) * 0.45;
  const ridgeCap = new THREE.Mesh(UNIT_BOX, mats.ridgeCapMat);
  ridgeCap.scale.set(ridgeLen + 1.5, 0.65, 1.2);
  ridgeCap.position.set(cx, height + roofRise + 2.35, cz);
  term.add(ridgeCap);

  // Exposed dark timber rafters underneath the sweeping eaves (instanced!)
  const rafterStep = isHero ? 7 : 8;
  for (let x = x0 - 2; x <= x1 + 2; x += rafterStep) {
    rafters.add(x, height - 0.15, z0 - eaveOver * 0.48, 0.34, 0.46, eaveOver * 1.1, 0.1, 0, 0);
    rafters.add(x, height - 0.15, z1 + eaveOver * 0.48, 0.34, 0.46, eaveOver * 1.1, -0.1, 0, 0);
  }

  // Secondary lower Kerala terracotta skirt awning wrapping the mid-height airside gallery
  const skirtD = 6.4;
  const skirtRoof = new THREE.Mesh(
    createHipRoofGeometry(width + 4, skirtD * 2, 2.2, 0.1, 6.0),
    mats.terracottaRoof,
  );
  skirtRoof.position.set(cx, isHero ? 10.6 : 8.6, z1 + 1.4);
  skirtRoof.receiveShadow = true;
  term.add(skirtRoof);

  // 5. Traditional Kerala Gabled Pavilions (Nalukettu palace roof crown!)
  const pavilions = isHero
    ? [
        { x: cx, w: 96, d: depth + 24, rise: 11.2, tier2W: 62, tier2D: depth + 30, tier2Rise: 7.4, hero: true },
        { x: cx - 155, w: 58, d: depth + 16, rise: 7.8, tier2W: 0, tier2D: 0, tier2Rise: 0, hero: false },
        { x: cx + 155, w: 58, d: depth + 16, rise: 7.8, tier2W: 0, tier2D: 0, tier2Rise: 0, hero: false },
      ]
    : [
        { x: cx, w: 66, d: depth + 18, rise: 7.8, tier2W: 40, tier2D: depth + 24, tier2Rise: 5.2, hero: true },
      ];

  for (const pav of pavilions) {
    // Raised clerestory pavilion drum rising cleanly through the main hip roof
    const drumH = pav.hero ? 5.6 : 3.2;
    const drumY = height + drumH / 2 - 0.2;
    const drum = new THREE.Mesh(makeScaledBox(pav.w * 0.78, drumH, pav.d * 0.86, 12), mats.creamFacade);
    drum.position.set(pav.x, drumY, cz);
    drum.castShadow = true;
    drum.receiveShadow = true;
    term.add(drum);

    // Clerestory glowing windows in the central nalukettu drum
    const drumGlass = new THREE.Mesh(
      makeScaledBox(pav.w * 0.72, drumH * 0.56, pav.d * 0.88, 12),
      mats.interiorBandGlow,
    );
    drumGlass.position.set(pav.x, drumY + 0.2, cz);
    term.add(drumGlass);

    // Main double-pitched Kerala gable roof facing north & south
    const g1 = createGableRoofGeometry(pav.w, pav.d, pav.rise, false, 0.14, 5.8);
    const g1Roof = new THREE.Mesh(g1.roof, mats.terracottaRoof);
    g1Roof.position.set(pav.x, height + drumH - 0.3, cz);
    g1Roof.castShadow = true;
    g1Roof.receiveShadow = true;
    term.add(g1Roof);

    const g1Face = new THREE.Mesh(g1.gables, mats.teakTimber);
    g1Face.position.set(pav.x, height + drumH - 0.3, cz);
    term.add(g1Face);

    // Ridge beam + ornamental brass Kerala gable finials (mukhappu spires)
    const pTopY = height + drumH - 0.3 + pav.rise;
    const pRidge = new THREE.Mesh(UNIT_BOX, mats.ridgeCapMat);
    pRidge.scale.set(1.2, 0.72, pav.d * 1.18);
    pRidge.position.set(pav.x, pTopY, cz);
    term.add(pRidge);

    for (const endZ of [cz - pav.d * 0.58, cz + pav.d * 0.58]) {
      const spire = new THREE.Mesh(UNIT_CYL, mats.goldAccent);
      spire.scale.set(0.38, 2.8, 0.38);
      spire.position.set(pav.x, pTopY + 1.3, endZ);
      term.add(spire);
      const orb = new THREE.Mesh(UNIT_SPHERE, mats.goldAccent);
      orb.scale.setScalar(0.85);
      orb.position.set(pav.x, pTopY + 2.75, endZ);
      term.add(orb);
    }

    // Hero crown second tier on the central pavilion
    if (pav.tier2W > 0) {
      const t2Y = height + drumH + pav.rise * 0.55;
      const g2 = createGableRoofGeometry(pav.tier2W, pav.tier2D * 0.56, pav.tier2Rise, false, 0.16, 5.2);
      const g2Roof = new THREE.Mesh(g2.roof, mats.terracottaRoof);
      g2Roof.position.set(pav.x, t2Y, cz);
      g2Roof.castShadow = true;
      term.add(g2Roof);
      const g2Face = new THREE.Mesh(g2.gables, mats.teakTimber);
      g2Face.position.set(pav.x, t2Y, cz);
      term.add(g2Face);
    }
  }

  // 6. Grand Departure Drop-Off Canopy / Porte-Cochère (100% drivable underneath!)
  const canW = canopy.x1 - canopy.x0;
  const canD = canopy.z1 - canopy.z0;
  const canCx = (canopy.x0 + canopy.x1) / 2;
  const canCz = (canopy.z0 + canopy.z1) / 2;
  const canH = canopy.height;

  // Gently arched curved steel & glass canopy deck spanning the entire forecourt drop-off lane
  const archGeo = createBarrelRoofGeometry(canD + 2.6, canW, isHero ? 2.8 : 2.1, 14, 12);
  archGeo.rotateY(Math.PI / 2); // arch spans along Z, length along X
  const archCanopy = new THREE.Mesh(archGeo, mats.canopyRoofMat);
  archCanopy.position.set(canCx, canH, canCz);
  archCanopy.castShadow = true;
  archCanopy.receiveShadow = true;
  term.add(archCanopy);

  // Dark steel edge fascia beams on outer edge of canopy
  const edgeBeam = new THREE.Mesh(UNIT_BOX, mats.cialBlue);
  edgeBeam.scale.set(canW + 0.8, isHero ? 1.5 : 1.25, 0.9);
  edgeBeam.position.set(canCx, canH + 0.3, canopy.z0 - 0.6);
  term.add(edgeBeam);

  const edgeTrim = new THREE.Mesh(UNIT_BOX, mats.goldAccent);
  edgeTrim.scale.set(canW + 1.0, 0.24, 1.0);
  edgeTrim.position.set(canCx, canH - 0.38, canopy.z0 - 0.65);
  term.add(edgeTrim);

  // Warm recessed soffit liner panel & instanced downlights shining onto drop-off lane
  const soffit = new THREE.Mesh(UNIT_BOX, mats.canopySoffitMat);
  soffit.scale.set(canW - 0.4, 0.28, canD - 0.2);
  soffit.position.set(canCx, canH - 0.05, canCz);
  term.add(soffit);

  const ribStep = isHero ? 28 : 24;
  for (let x = canopy.x0 + 8; x <= canopy.x1 - 8; x += ribStep) {
    // Arched structural canopy steel rib
    const rib = new THREE.Mesh(UNIT_BOX, mats.steel);
    rib.scale.set(0.65, 0.72, canD + 1.2);
    rib.position.set(x, canH + 0.15, canCz);
    term.add(rib);

    // Tapered architectural columns strictly along the OUTER curb line (never blocking the road!)
    const colZ = canopy.z0 + 0.6;
    const col = new THREE.Mesh(UNIT_CYL, mats.concreteLight);
    col.scale.set(0.9, canH + 0.2, 0.9);
    col.position.set(x, (canH + 0.2) / 2, colZ);
    col.castShadow = true;
    term.add(col);
    const collar = new THREE.Mesh(UNIT_CYL, mats.granitePlinth);
    collar.scale.set(1.28, 1.6, 1.28);
    collar.position.set(x, 0.8, colZ);
    term.add(collar);
    // Tiny collider only at the outer curb column edge
    addWorldBox({ x0: x - 0.55, x1: x + 0.55, z0: colZ - 0.55, z1: colZ + 0.55 });

    // Glowing ceiling downlights under canopy
    downlights.add(x, canH - 0.22, canopy.z0 + canD * 0.3, 1.1, 0.12, 1.1);
    downlights.add(x, canH - 0.22, canopy.z0 + canD * 0.7, 1.1, 0.12, 1.1);
  }

  // 7. Crisp glowing bilingual signage (facing North landside road & South airside apron!)
  if (isHero) {
    // Landside canopy fascia sign (hero focal point on arrival!)
    addSignBoard(term, lights, {
      lines: [
        { text: 'COCHIN INTERNATIONAL AIRPORT', size: 70, weight: '700' },
        { text: 'കൊച്ചി അന്താരാഷ്ട്ര വിമാനത്താവളം · TERMINAL 3', size: 52, color: '#fde68a' },
      ],
      bg: '#082a54',
      fg: '#ffffff',
      accent: '#d4a63a',
      border: '#d4a63a',
      width: 44,
      height: 5.4,
      texW: 1536,
      texH: 256,
      x: cx,
      y: canH + 2.9,
      z: canopy.z0 - 1.1,
      rotY: Math.PI, // faces -Z (north, toward approach boulevard & roundabout)
      baseGlow: 1.5,
      frameMat: mats.darkSteel,
    });
    const gateFrontOffset = 5.4;
    // High pavilion crown sign visible from kilometers away along Airport Rd
    addSignBoard(term, lights, {
      lines: [
        { text: 'TERMINAL 3 · INTERNATIONAL', size: 76, weight: '700' },
        { text: 'ടെർമിനൽ 3 · അന്താരാഷ്ട്രം', size: 56, color: '#fde68a' },
      ],
      bg: '#0b3568',
      fg: '#ffffff',
      accent: '#e0aa1e',
      border: '#e0aa1e',
      width: 42,
      height: 5.2,
      texW: 1536,
      texH: 256,
      x: cx,
      y: height + 2.4,
      z: z0 - gateFrontOffset,
      rotY: Math.PI,
      baseGlow: 1.45,
      frameMat: mats.darkSteel,
    });
    // Airside sign facing apron & Runway 09/27
    addSignBoard(term, lights, {
      lines: [
        { text: 'COCHIN INTERNATIONAL AIRPORT · COK', size: 70, weight: '700' },
        { text: 'കൊച്ചി അന്താരാഷ്ട്ര വിമാനത്താവളം · T3', size: 52, color: '#fde68a' },
      ],
      bg: '#082a54',
      fg: '#ffffff',
      accent: '#d4a63a',
      border: '#d4a63a',
      width: 46,
      height: 5.4,
      texW: 1536,
      texH: 256,
      x: cx,
      y: height + 2.2,
      z: z1 + gateFrontOffset,
      rotY: 0, // faces +Z (south, toward apron & runway)
      baseGlow: 1.4,
      frameMat: mats.darkSteel,
    });
  } else {
    // Terminal 1 Domestic landside canopy sign
    addSignBoard(term, lights, {
      lines: [
        { text: 'TERMINAL 1 · DOMESTIC', size: 74, weight: '700' },
        { text: 'ടെർമിനൽ 1 · ആഭ്യന്തര ടെർമിനൽ', size: 54, color: '#fde68a' },
      ],
      bg: '#082a54',
      fg: '#ffffff',
      accent: '#d4a63a',
      border: '#d4a63a',
      width: 34,
      height: 4.8,
      texW: 1280,
      texH: 256,
      x: cx,
      y: canH + 2.6,
      z: canopy.z0 - 1.1,
      rotY: Math.PI,
      baseGlow: 1.45,
      frameMat: mats.darkSteel,
    });
    // Airside T1 sign
    addSignBoard(term, lights, {
      lines: [
        { text: 'TERMINAL 1 · DOMESTIC · COK', size: 70, weight: '700' },
        { text: 'ആഭ്യന്തര ടെർമിനൽ', size: 54, color: '#fde68a' },
      ],
      bg: '#082a54',
      fg: '#ffffff',
      accent: '#d4a63a',
      border: '#d4a63a',
      width: 34,
      height: 4.8,
      texW: 1280,
      texH: 256,
      x: cx,
      y: height + 1.8,
      z: z1 + 3.8,
      rotY: 0,
      baseGlow: 1.35,
      frameMat: mats.darkSteel,
    });
  }

  // Solid building collider (canopy driving lane stays 100% open & drivable!)
  addWorldBox({ x0, x1, z0, z1 });

  mullions.build(term);
  rafters.build(term);
  piers.build(term);
  downlights.build(term);
  interiorBands.build(term);
}

/**
 * Covered Kerala-styled connecting walkway / link corridor bridging Terminal 1 and Terminal 3.
 */
function buildTerminalConnector(parent, mats, lights, addWorldBox) {
  const { x0, x1, z0, z1 } = FORECOURT.connectorWalk;
  const cx = (x0 + x1) / 2;
  const width = x1 - x0;
  // Build clean raised covered skywalk spanning T1 ↔ T3 near the main axis
  const cz = (z0 + z1) / 2 + 4;
  const walkD = 26;
  const deckY = 5.4;
  const deckH = 5.2;

  const grp = new THREE.Group();
  parent.add(grp);

  // Granite piers supporting the link corridor (clear underpass possible)
  for (const px of [x0 + 6, x1 - 6]) {
    for (const pz of [cz - 10, cz + 10]) {
      const col = new THREE.Mesh(UNIT_BOX, mats.granitePlinth);
      col.scale.set(2.2, deckY, 2.2);
      col.position.set(px, deckY / 2, pz);
      col.castShadow = true;
      grp.add(col);
    }
  }

  // Elevated deck slab
  const slab = new THREE.Mesh(makeScaledBox(width + 2, 1.0, walkD + 1, 8), mats.concreteLight);
  slab.position.set(cx, deckY, cz);
  slab.castShadow = true;
  grp.add(slab);

  // Warm backlit interior glass link corridor
  const inner = new THREE.Mesh(UNIT_BOX, mats.interiorBandGlow);
  inner.scale.set(width + 1, deckH - 0.8, walkD - 4);
  inner.position.set(cx, deckY + deckH / 2, cz);
  grp.add(inner);

  const glass = new THREE.Mesh(makeScaledBox(width + 2, deckH, walkD, 10), mats.tCurtain);
  glass.position.set(cx, deckY + deckH / 2, cz);
  glass.material = mats.tCurtain.clone();
  glass.material.transparent = true;
  glass.material.opacity = 0.65;
  grp.add(glass);

  // Kerala terracotta sloped pitched roof crowning the connector
  const roof = new THREE.Mesh(
    createHipRoofGeometry(width + 6, walkD + 6, 4.2, 0.2, 6.0),
    mats.terracottaRoof,
  );
  roof.position.set(cx, deckY + deckH + 0.1, cz);
  roof.castShadow = true;
  grp.add(roof);

  const eave = new THREE.Mesh(UNIT_BOX, mats.teakTimber);
  eave.scale.set(width + 6.2, 0.45, walkD + 6.2);
  eave.position.set(cx, deckY + deckH + 0.15, cz);
  grp.add(eave);

  // Ground-level solid colonnade base barrier only along center spine
  addWorldBox({ x0: x0 + 4, x1: x1 - 4, z0: cz - walkD / 2, z1: cz + walkD / 2 });
}

/**
 * Build articulated glass passenger boarding bridges (aerobridges / jetways)
 * accurately docked to every stand with `jetBridge === true` (`T3-1..6`, `T1-1..6`).
 */
function buildAerobridges(parent, mats, lights) {
  const jbGroup = new THREE.Group();
  parent.add(jbGroup);
  const serviceRoadZ = APRON.serviceRoadZ; // -364 (bridge spans cleanly overhead!)

  STANDS.filter((s) => s.jetBridge).forEach((stand, idx) => {
    const isT3 = stand.terminal === 'T3';
    const term = isT3 ? TERMINAL_3 : TERMINAL_1;
    const isWide = stand.class === 'E';

    // Pier attachment point on terminal airside wall
    const gateZ = term.airsideZ; // -375
    const rotundaZ = gateZ + 3.2; // -371.8 (safely north of service road)
    const rotundaX = stand.lx - (isWide ? 11.5 : 8.5);
    const pierY = isWide ? 5.1 : 4.7;

    // Aircraft forward port (left = -X when facing north -Z) boarding door position
    const doorX = stand.lx - (isWide ? 3.1 : 2.1);
    const doorZ = stand.noseZ + (isWide ? 8.0 : 5.4);
    const doorY = isWide ? 4.85 : 3.55;

    // Fixed elevated stub corridor extending from terminal facade out to rotunda
    const stubLen = rotundaZ - gateZ;
    const stub = new THREE.Mesh(UNIT_BOX, mats.concreteLight);
    stub.scale.set(3.2, 3.0, stubLen + 0.6);
    stub.position.set(rotundaX, pierY, gateZ + stubLen / 2);
    stub.castShadow = true;
    jbGroup.add(stub);

    const stubWin = new THREE.Mesh(UNIT_BOX, mats.bridgeSideGlass);
    stubWin.scale.set(3.32, 1.55, stubLen);
    stubWin.position.set(rotundaX, pierY + 0.15, gateZ + stubLen / 2);
    jbGroup.add(stubWin);

    // Rotunda node & heavy steel support pillar north of service road
    const rotunda = new THREE.Mesh(UNIT_CYL, mats.concreteLight);
    rotunda.scale.set(4.1, 3.25, 4.1);
    rotunda.position.set(rotundaX, pierY, rotundaZ);
    rotunda.castShadow = true;
    jbGroup.add(rotunda);

    const rotCap = new THREE.Mesh(UNIT_CYL, mats.cialBlue);
    rotCap.scale.set(4.25, 0.45, 4.25);
    rotCap.position.set(rotundaX, pierY + 1.68, rotundaZ);
    jbGroup.add(rotCap);

    const rotPillar = new THREE.Mesh(UNIT_CYL, mats.darkSteel);
    rotPillar.scale.set(0.85, pierY - 1.2, 0.85);
    rotPillar.position.set(rotundaX, (pierY - 1.2) / 2, rotundaZ);
    jbGroup.add(rotPillar);

    // Gate number sign plaque on terminal airside wall above bridge
    const gateNum = `G${idx + 1}`;
    addSignBoard(jbGroup, lights, {
      lines: [gateNum, stand.id],
      bg: '#0b3568',
      fg: '#ffffff',
      accent: '#eab308',
      border: null,
      width: 3.4,
      height: 1.7,
      texW: 256,
      texH: 128,
      x: rotundaX,
      y: pierY + 3.0,
      z: gateZ + 0.35,
      rotY: 0,
      baseGlow: 1.1,
      lightGroup: 'apron',
    });

    // Articulated telescopic glass boarding tunnel spanning from rotunda → aircraft port door
    const dx = doorX - rotundaX;
    const dz = doorZ - rotundaZ;
    const dy = doorY - pierY;
    const horizLen = Math.hypot(dx, dz);
    const totalLen = Math.hypot(horizLen, dy);
    const yaw = Math.atan2(dx, dz);
    const pitch = -Math.atan2(dy, horizLen);

    const tunnel = new THREE.Group();
    tunnel.position.set(rotundaX, pierY, rotundaZ);
    tunnel.rotation.order = 'YXZ';
    tunnel.rotation.y = yaw;
    tunnel.rotation.x = pitch;
    jbGroup.add(tunnel);

    // Outer solid steel roof & floor decks + glazed passenger sidewalls
    const tW = 2.65;
    const tH = 2.75;
    const tFloor = new THREE.Mesh(UNIT_BOX, mats.darkSteel);
    tFloor.scale.set(tW + 0.15, 0.32, totalLen);
    tFloor.position.set(0, -tH / 2 + 0.16, totalLen / 2);
    tFloor.castShadow = true;
    tunnel.add(tFloor);

    const tRoof = new THREE.Mesh(UNIT_BOX, mats.concreteLight);
    tRoof.scale.set(tW + 0.25, 0.28, totalLen);
    tRoof.position.set(0, tH / 2 - 0.14, totalLen / 2);
    tRoof.castShadow = true;
    tunnel.add(tRoof);

    // CIAL blue fascia racing stripe along tunnel top sides
    const tStripe = new THREE.Mesh(UNIT_BOX, mats.cialBlue);
    tStripe.scale.set(tW + 0.32, 0.32, totalLen);
    tStripe.position.set(0, tH / 2 - 0.42, totalLen / 2);
    tunnel.add(tStripe);

    // Side tinted glass panels
    for (const side of [-1, 1]) {
      const pane = new THREE.Mesh(UNIT_BOX, mats.bridgeSideGlass);
      pane.scale.set(0.1, tH - 0.72, totalLen - 0.6);
      pane.position.set(side * (tW / 2 - 0.04), -0.05, totalLen / 2);
      tunnel.add(pane);
    }

    // Subtle interior glowing ceiling light strip inside tunnel
    const glowStrip = new THREE.Mesh(UNIT_BOX, mats.bridgeGlow);
    glowStrip.scale.set(0.55, 0.12, totalLen - 1.2);
    glowStrip.position.set(0, tH / 2 - 0.34, totalLen / 2);
    tunnel.add(glowStrip);

    // Vertical structural frames dividing telescopic segments
    for (const frac of [0.33, 0.66, 0.94]) {
      const collar = new THREE.Mesh(UNIT_BOX, mats.steel);
      collar.scale.set(tW + 0.38, tH + 0.16, 0.42);
      collar.position.set(0, 0, totalLen * frac);
      tunnel.add(collar);
    }

    // Rubber accordion docking hood + cab at the aircraft end
    const hoodX = doorX;
    const hoodZ = doorZ;
    const hood = new THREE.Mesh(UNIT_BOX, mats.rubberMat);
    hood.scale.set(2.85, 3.05, 1.85);
    hood.position.set(hoodX, doorY, hoodZ);
    hood.rotation.y = Math.PI / 2; // hood faces +X directly against left side of fuselage!
    jbGroup.add(hood);

    // Twin elevated steel bogie support legs placed safely SOUTH of APRON.serviceRoadZ (-364)
    const legT = 0.76;
    let legX = rotundaX + dx * legT;
    let legZ = rotundaZ + dz * legT;
    if (legZ < serviceRoadZ + 3.2) legZ = serviceRoadZ + 3.2;
    const legY = pierY + dy * legT - tH / 2;
    const legBeam = new THREE.Mesh(UNIT_BOX, mats.steel);
    legBeam.scale.set(2.4, 0.38, 0.52);
    legBeam.position.set(legX, legY, legZ);
    jbGroup.add(legBeam);
    for (const off of [-0.95, 0.95]) {
      const leg = new THREE.Mesh(UNIT_CYL, mats.steel);
      leg.scale.set(0.32, Math.max(0.8, legY - 0.4), 0.32);
      leg.position.set(legX + off, (legY + 0.4) / 2, legZ);
      jbGroup.add(leg);
      // Bogie rubber wheel
      const wheel = new THREE.Mesh(UNIT_CYL, mats.rubberMat);
      wheel.scale.set(0.75, 0.36, 0.75);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(legX + off, 0.42, legZ);
      jbGroup.add(wheel);
    }
  });

  if (lights) lights.add(mats.bridgeGlow, 1.15, 'apron');
}

/**
 * Iconic COK Air Traffic Control (ATC) Tower:
 * Tapered octagonal concrete shaft with recessed architectural ribs,
 * observation gallery deck, cantilevered 360° green-tinted glass cab with
 * outward-angled mullions, radar radome, VHF antennas, spinning vane, and
 * pulsing red aviation obstruction beacon.
 */
function buildAtcTower(parent, mats, lights, addWorldBox) {
  const { lx: cx, lz: cz } = ATC_TOWER.center;
  const grp = new THREE.Group();
  grp.position.set(cx, 0, cz);
  parent.add(grp);

  // Heavy granite octagonal base plinth + operations podium
  const basePlinth = new THREE.Mesh(UNIT_OCT, mats.granitePlinth);
  basePlinth.scale.set(22, 3.2, 22);
  basePlinth.position.y = 1.6;
  basePlinth.castShadow = true;
  basePlinth.receiveShadow = true;
  grp.add(basePlinth);

  const podium = new THREE.Mesh(UNIT_OCT, mats.concreteLight);
  podium.scale.set(17.5, 4.4, 17.5);
  podium.position.y = 5.2;
  podium.castShadow = true;
  grp.add(podium);

  // Tapered octagonal concrete shaft (y = 7..40m)
  const shaftGeo = new THREE.CylinderGeometry(4.1, 6.8, 33, 8);
  const shaft = new THREE.Mesh(shaftGeo, mats.concreteShaft);
  shaft.position.y = 23.5;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  grp.add(shaft);

  // 8 recessed dark architectural fins / ribs running up the octagonal shaft
  const ribInst = createInstancer(UNIT_BOX, mats.darkSteel);
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const rMid = 5.25;
    ribInst.add(Math.cos(ang) * rMid, 23.5, Math.sin(ang) * rMid, 0.55, 32, 0.85, 0, -ang + Math.PI / 2, 0);
  }
  ribInst.build(grp);

  // Narrow vertical stairwell glazing facing west toward terminals
  const slit = new THREE.Mesh(UNIT_BOX, mats.interiorBandGlow);
  slit.scale.set(0.9, 28, 0.25);
  slit.position.set(-5.05, 22, 0);
  slit.rotation.y = Math.PI / 2;
  slit.rotation.z = -0.075;
  grp.add(slit);

  // Mid-height observation / radar equipment gallery deck (y = 33m)
  const midDeck = new THREE.Mesh(UNIT_OCT, mats.concreteLight);
  midDeck.scale.set(12.2, 1.4, 12.2);
  midDeck.position.y = 33;
  midDeck.castShadow = true;
  grp.add(midDeck);

  const midRail = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 1.1, 8, 1, true), mats.darkSteel);
  midRail.material = mats.darkSteel.clone();
  midRail.material.side = THREE.DoubleSide;
  midRail.position.y = 34.25;
  grp.add(midRail);

  // Flared cab support neck / cantilevered catwalk collar (y = 39.5..43.2m)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 4.2, 3.6, 8), mats.concreteLight);
  neck.position.y = 41.3;
  neck.castShadow = true;
  grp.add(neck);

  const catwalk = new THREE.Mesh(UNIT_OCT, mats.darkSteel);
  catwalk.scale.set(15.2, 0.55, 15.2);
  catwalk.position.y = 43.15;
  grp.add(catwalk);

  // Glowing warm ATC control console interior ring (clearly visible through green glass!)
  const cabCore = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.0, 4.4, 8), mats.interiorWarmGlow);
  cabCore.position.y = 45.6;
  grp.add(cabCore);

  // Cantilevered 360° green-tinted glass cab angled OUTWARD at top (real glare reduction!)
  const cabGlassGeo = new THREE.CylinderGeometry(7.2, 5.4, 5.8, 8, 1, true);
  const cabGlass = new THREE.Mesh(cabGlassGeo, mats.atcGlassMat);
  cabGlass.position.y = 46.2;
  grp.add(cabGlass);

  // 8 outward-angled structural steel mullions along cab corners
  const cabMullions = createInstancer(UNIT_BOX, mats.darkSteel);
  const slopeAng = Math.atan2(7.2 - 5.4, 5.8); // ~17.2 deg outward lean
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const rMid = 6.28;
    cabMullions.add(Math.cos(ang) * rMid, 46.2, Math.sin(ang) * rMid, 0.34, 6.2, 0.38, -slopeAng * Math.sin(ang), -ang, slopeAng * Math.cos(ang));
  }
  cabMullions.build(grp);

  // Wide cantilevered control cab roof disc with CIAL blue accent rim (y = 49.4m)
  const cabRoof = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 7.6, 1.3, 8), mats.concreteLight);
  cabRoof.position.y = 49.55;
  cabRoof.castShadow = true;
  grp.add(cabRoof);

  const roofBand = new THREE.Mesh(new THREE.CylinderGeometry(8.25, 8.2, 0.42, 8), mats.cialBlue);
  roofBand.position.y = 49.35;
  grp.add(roofBand);

  // White geodesic radar radome sphere on roof
  const radomeBase = new THREE.Mesh(UNIT_CYL, mats.concreteLight);
  radomeBase.scale.set(2.4, 1.2, 2.4);
  radomeBase.position.set(1.8, 50.8, 1.2);
  grp.add(radomeBase);

  const radome = new THREE.Mesh(new THREE.SphereGeometry(2.05, 16, 12), mats.concreteLight);
  radome.position.set(1.8, 52.3, 1.2);
  grp.add(radome);

  // VHF / UHF antenna array masts
  for (const [ax, az, ah] of [[-2.6, 2.2, 4.2], [-2.8, -2.1, 3.6], [3.2, -2.4, 3.8]]) {
    const ant = new THREE.Mesh(UNIT_CYL, mats.steel);
    ant.scale.set(0.14, ah, 0.14);
    ant.position.set(ax, 50.2 + ah / 2, az);
    grp.add(ant);
  }

  // Rotating meteorological anemometer / surface radar scanner vane on roof
  const radarPivot = new THREE.Group();
  radarPivot.position.set(-1.5, 51.3, 0);
  const vaneMast = new THREE.Mesh(UNIT_CYL, mats.steel);
  vaneMast.scale.set(0.28, 2.2, 0.28);
  radarPivot.add(vaneMast);
  const vaneBar = new THREE.Mesh(UNIT_BOX, mats.fireRed);
  vaneBar.scale.set(3.4, 0.34, 0.22);
  vaneBar.position.y = 1.0;
  radarPivot.add(vaneBar);
  grp.add(radarPivot);

  // Central pinnacle mast reaching y = 56m + pulsing red aviation obstruction beacon!
  const mast = new THREE.Mesh(UNIT_CYL, mats.steel);
  mast.scale.set(0.22, 6.0, 0.22);
  mast.position.set(0, 53.0, 0);
  grp.add(mast);

  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.58, 12, 10), mats.redBeaconMat);
  beacon.position.set(0, 56.0, 0);
  grp.add(beacon);

  const beaconHalo = new THREE.PointLight(0xff2a1f, 35, 90, 1.5);
  beaconHalo.position.set(0, 56.2, 0);
  grp.add(beaconHalo);

  if (lights) {
    lights.add(mats.atcGlassMat, 0.4, 'terminal');
    lights.add(mats.redBeaconMat, 2.5, 'beacon');
  }

  addWorldBox({ x0: cx - 10.5, x1: cx + 10.5, z0: cz - 10.5, z1: cz + 10.5 });
  return { radarPivot, beaconMat: mats.redBeaconMat, beaconLight: beaconHalo };
}

/**
 * Wide low-slung Cargo Terminal Complex with loading docks, rollup shutters,
 * side canopies, office corner block, and bilingual signage.
 */
function buildCargoTerminal(parent, mats, lights, addWorldBox) {
  const { x0, x1, z0, z1, height } = CARGO;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const width = x1 - x0;
  const depth = z1 - z0;
  const grp = new THREE.Group();
  parent.add(grp);

  // Concrete warehouse plinth / loading dock level
  const plinth = new THREE.Mesh(makeScaledBox(width + 4, 1.4, depth + 4, 12), mats.granitePlinth);
  plinth.position.set(cx, 0.7, cz);
  plinth.receiveShadow = true;
  grp.add(plinth);

  // Main corrugated steel warehouse body
  const body = new THREE.Mesh(makeScaledBox(width, height - 1.4, depth, 14), mats.corrugatedMetal);
  body.position.set(cx, 1.4 + (height - 1.4) / 2, cz);
  body.castShadow = true;
  body.receiveShadow = true;
  grp.add(body);

  // Crisp CIAL blue fascia band wrapping top perimeter
  const fascia = new THREE.Mesh(UNIT_BOX, mats.cialBlue);
  fascia.scale.set(width + 1.2, 2.2, depth + 1.2);
  fascia.position.set(cx, height - 0.8, cz);
  grp.add(fascia);

  const stripe = new THREE.Mesh(UNIT_BOX, mats.goldAccent);
  stripe.scale.set(width + 1.5, 0.35, depth + 1.5);
  stripe.position.set(cx, height - 1.9, cz);
  grp.add(stripe);

  // Subtle low-pitched shed/hip roof
  const roof = new THREE.Mesh(
    createHipRoofGeometry(width + 6, depth + 6, 3.2, 0.3, 14),
    mats.corrugatedMetal,
  );
  roof.position.set(cx, height + 0.25, cz);
  roof.castShadow = true;
  roof.receiveShadow = true;
  grp.add(roof);

  // Weather canopies over BOTH landside truck loading docks (north) & airside apron doors (south)
  for (const [edgeZ, dir] of [[z0, -1], [z1, 1]]) {
    const can = new THREE.Mesh(UNIT_BOX, mats.steel);
    can.scale.set(width - 4, 0.55, 11);
    can.position.set(cx, 6.8, edgeZ + dir * 5.2);
    can.castShadow = true;
    grp.add(can);
  }

  // Batched corrugated rollup shutter doors along north & south dock aprons
  const shutters = createInstancer(UNIT_BOX, mats.shutterMat);
  const bumpers = createInstancer(UNIT_BOX, mats.curbYellow);
  for (let x = x0 + 20; x <= x1 - 52; x += 22) {
    // Landside truck dock shutters
    shutters.add(x, 3.6, z0 - 0.25, 7.2, 4.8, 0.4);
    bumpers.add(x - 4.1, 1.8, z0 - 0.6, 0.55, 1.4, 0.55);
    bumpers.add(x + 4.1, 1.8, z0 - 0.6, 0.55, 1.4, 0.55);
    // Airside ULD cargo shutters
    shutters.add(x, 4.2, z1 + 0.25, 9.5, 6.0, 0.4);
  }
  shutters.build(grp);
  bumpers.build(grp);

  // Corner 2-storey Cargo Customs / Operations office block with glazed curtain wall (west end)
  const offW = 42;
  const office = new THREE.Mesh(makeScaledBox(offW, height + 2.4, 28, 10), mats.creamFacade);
  office.position.set(x0 + offW / 2 - 2, (height + 2.4) / 2, z0 + 18);
  office.castShadow = true;
  grp.add(office);

  const offGlass = new THREE.Mesh(makeScaledBox(offW + 0.4, 6.4, 28.4, 10), mats.tCurtain);
  offGlass.position.set(x0 + offW / 2 - 2, height - 3.6, z0 + 18);
  grp.add(offGlass);

  // Bilingual Cargo Terminal signs on BOTH landside (north) & airside (south) faces
  const cargoSign = {
    lines: [
      { text: 'CARGO TERMINAL', size: 78, weight: '700' },
      { text: 'കാർഗോ ടെർമിനൽ · CIAL', size: 58, color: '#fde68a' },
    ],
    bg: '#082a54',
    fg: '#ffffff',
    accent: '#eab308',
    border: '#eab308',
    width: 34,
    height: 4.8,
    texW: 1280,
    texH: 256,
    baseGlow: 1.3,
    frameMat: mats.darkSteel,
  };
  addSignBoard(grp, lights, { ...cargoSign, x: cx, y: height - 0.5, z: z0 - 1.1, rotY: Math.PI });
  addSignBoard(grp, lights, { ...cargoSign, x: cx, y: height - 0.5, z: z1 + 1.1, rotY: 0 });

  addWorldBox({ x0, x1, z0, z1 });
}

/**
 * Twin wide-span curved corrugated arch MRO / CIASL Maintenance Hangars
 * with semi-open sliding bay doors facing south onto `APRON.hangarPad`.
 */
function buildMroHangar(parent, mats, lights, addWorldBox) {
  const { x0, x1, z0, z1, height } = HANGAR;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const width = x1 - x0;
  const depth = z1 - z0;
  const grp = new THREE.Group();
  parent.add(grp);

  const bayW = width / 2; // 90m each bay
  const wallH = height * 0.68; // 15m vertical sidewalls
  const archH = height * 0.42; // ~9.2m arch crown above wallH

  // Interior warm concrete back/floor shell visible through semi-open bay doors
  const backWall = new THREE.Mesh(makeScaledBox(width, wallH, 4, 12), mats.concreteShaft);
  backWall.position.set(cx, wallH / 2, z0 + 2);
  backWall.castShadow = true;
  grp.add(backWall);

  // Side walls & center structural spine between twin bays
  for (const wx of [x0 + 2, cx, x1 - 2]) {
    const sw = new THREE.Mesh(makeScaledBox(4, wallH, depth, 12), mats.corrugatedMetal);
    sw.position.set(wx, wallH / 2, cz);
    sw.castShadow = true;
    grp.add(sw);
  }

  // Twin curved corrugated arch roofs + rear gable drums + interior floodlights
  const floods = createInstancer(UNIT_BOX, mats.canopyLightGlow);
  for (const bx of [x0 + bayW / 2, x0 + bayW * 1.5]) {
    const arch = new THREE.Mesh(
      createBarrelRoofGeometry(bayW + 2, depth + 4, archH, 20, 12),
      mats.corrugatedMetal,
    );
    arch.position.set(bx, wallH, cz);
    arch.castShadow = true;
    arch.receiveShadow = true;
    grp.add(arch);

    // Dark recessed interior rear upper arch fill
    const rearArch = new THREE.Mesh(
      new THREE.CircleGeometry(bayW / 2, 20, 0, Math.PI),
      mats.darkSteel,
    );
    rearArch.scale.set(1, archH / (bayW / 2), 1);
    rearArch.position.set(bx, wallH, z0 + 3);
    grp.add(rearArch);

    // Exposed dark steel arch truss framing the open south hangar mouth
    const mouthBeam = new THREE.Mesh(UNIT_BOX, mats.cialBlue);
    mouthBeam.scale.set(bayW + 0.4, 2.2, 1.8);
    mouthBeam.position.set(bx, wallH - 0.8, z1 - 0.8);
    grp.add(mouthBeam);

    // Semi-open sliding hangar bay doors (leaving wide 48m opening per bay!)
    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(makeScaledBox(20, wallH - 2, 1.1, 8), mats.shutterMat);
      door.position.set(bx + side * (bayW / 2 - 11.5), (wallH - 2) / 2, z1 - 0.5);
      door.castShadow = true;
      grp.add(door);
    }

    // Floodlight strips illuminating hangar mouth & interior maintenance bay
    for (const fx of [-30, 0, 30]) {
      floods.add(bx + fx, wallH - 2.1, z1 + 0.2, 4.5, 0.35, 0.65);
      floods.add(bx + fx, wallH - 0.6, cz - 10, 6.0, 0.35, 0.8);
    }
  }
  floods.build(grp);

  // Glowing CIASL / CIAL MRO Hangar signage over the apron bays
  addSignBoard(grp, lights, {
    lines: [
      { text: 'CIAL MRO · CIASL HANGAR', size: 74, weight: '700' },
      { text: 'വിമാന അറ്റകുറ്റപ്പണി ഹാങ്ങർ', size: 54, color: '#fde68a' },
    ],
    bg: '#082a54',
    fg: '#ffffff',
    accent: '#eab308',
    border: '#eab308',
    width: 34,
    height: 4.5,
    texW: 1280,
    texH: 256,
    x: cx,
    y: wallH + 2.6,
    z: z1 + 1.2,
    rotY: 0,
    baseGlow: 1.25,
    frameMat: mats.darkSteel,
  });

  // Back + side wall colliders (south bays remain realistically semi-open onto hangarPad!)
  addWorldBox({ x0, x1, z0, z1: z0 + 5 });
  addWorldBox({ x0, x1: x0 + 5, z0, z1 });
  addWorldBox({ x0: cx - 2.5, x1: cx + 2.5, z0, z1 });
  addWorldBox({ x0: x1 - 5, x1, z0, z1 });
}

/**
 * Crisp white & aviation-red ARFF Crash/Fire Station with 4 tall apparatus bay doors,
 * raised corner watch room, and animated flashing roof beacon.
 */
function buildFireStation(parent, mats, lights, addWorldBox) {
  const { x0, x1, z0, z1, height } = FIRE_STATION;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const width = x1 - x0;
  const depth = z1 - z0;
  const grp = new THREE.Group();
  parent.add(grp);

  // Main white plaster station block with bold aviation-red top & plinth stripes
  const main = new THREE.Mesh(makeScaledBox(width, height, depth, 10), mats.concreteLight);
  main.position.set(cx, height / 2, cz);
  main.castShadow = true;
  main.receiveShadow = true;
  grp.add(main);

  const redTop = new THREE.Mesh(UNIT_BOX, mats.fireRed);
  redTop.scale.set(width + 0.8, 1.5, depth + 0.8);
  redTop.position.set(cx, height - 0.65, cz);
  grp.add(redTop);

  const redBase = new THREE.Mesh(UNIT_BOX, mats.fireRed);
  redBase.scale.set(width + 0.5, 0.9, depth + 0.5);
  redBase.position.set(cx, 0.45, cz);
  grp.add(redBase);

  // 4 tall red-framed apparatus bay doors facing SOUTH (+Z toward Taxiway A & Runway 09/27!)
  const baySpan = width * 0.72;
  const bayStart = x0 + 7;
  for (let i = 0; i < 4; i++) {
    const bx = bayStart + (i + 0.5) * (baySpan / 4);
    const frame = new THREE.Mesh(UNIT_BOX, mats.fireRed);
    frame.scale.set(11.4, 7.6, 0.5);
    frame.position.set(bx, 3.8, z1 + 0.15);
    grp.add(frame);

    const door = new THREE.Mesh(UNIT_BOX, mats.darkSteel);
    door.scale.set(9.8, 6.8, 0.62);
    door.position.set(bx, 3.4, z1 + 0.2);
    grp.add(door);

    // Subtle glass strip on apparatus door
    const strip = new THREE.Mesh(UNIT_BOX, mats.interiorBandGlow);
    strip.scale.set(8.6, 0.95, 0.7);
    strip.position.set(bx, 5.1, z1 + 0.22);
    grp.add(strip);
  }

  // Raised east corner ARFF watch / observation room overlooking runway & taxiways
  const towerX = x1 - 11;
  const towerZ = z1 - 12;
  const watchBase = new THREE.Mesh(makeScaledBox(16, 7.5, 16, 8), mats.concreteLight);
  watchBase.position.set(towerX, height + 3.75, towerZ);
  watchBase.castShadow = true;
  grp.add(watchBase);

  const watchGlass = new THREE.Mesh(UNIT_BOX, mats.atcGlassMat);
  watchGlass.scale.set(16.3, 3.2, 16.3);
  watchGlass.position.set(towerX, height + 5.1, towerZ);
  grp.add(watchGlass);

  const watchCap = new THREE.Mesh(UNIT_BOX, mats.fireRed);
  watchCap.scale.set(18.2, 1.0, 18.2);
  watchCap.position.set(towerX, height + 7.6, towerZ);
  grp.add(watchCap);

  // Flashing red/amber beacon atop ARFF watch room
  const arffBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.65, 12, 10), mats.arffBeaconMat);
  arffBeacon.position.set(towerX, height + 8.7, towerZ);
  grp.add(arffBeacon);

  addSignBoard(grp, lights, {
    lines: [
      { text: 'ARFF · FIRE & RESCUE', size: 78, weight: '700' },
      { text: 'വിമാനത്താവള അഗ്നിശമന സേന', size: 52, color: '#fef08a' },
    ],
    bg: '#991b1b',
    fg: '#ffffff',
    accent: '#ffffff',
    border: '#ffffff',
    width: 22,
    height: 3.1,
    texW: 1024,
    texH: 192,
    x: x0 + 34,
    y: height - 0.6,
    z: z1 + 0.85,
    rotY: 0,
    baseGlow: 1.25,
    frameMat: mats.darkSteel,
  });

  if (lights) lights.add(mats.arffBeaconMat, 2.0, 'beacon');
  addWorldBox({ x0, x1, z0, z1 });
  return { arffBeaconMat: mats.arffBeaconMat };
}

/**
 * Build all CIAL terminals, aerobridges, ATC tower, cargo complex, MRO hangar & ARFF station.
 */
export function buildTerminals({
  group,
  addCollider = () => {},
  materials,
  lights,
  toWorld = defaultToWorld,
  localAngle = AIRPORT_ANGLE,
}) {
  const mats = buildTerminalMaterials(materials);
  const root = new THREE.Group();
  root.name = 'airport-terminals';
  group.add(root);

  const addWorldBox = ({ x0, x1, z0, z1 }) => {
    const w = toWorld((x0 + x1) / 2, (z0 + z1) / 2);
    addCollider({
      x: w.x,
      z: w.z,
      hw: (x1 - x0) / 2,
      hd: (z1 - z0) / 2,
      r: -localAngle,
    });
  };

  buildKeralaTerminal(root, mats, lights, addWorldBox, TERMINAL_3, true);
  buildKeralaTerminal(root, mats, lights, addWorldBox, TERMINAL_1, false);
  buildTerminalConnector(root, mats, lights, addWorldBox);
  buildAerobridges(root, mats, lights);
  const atc = buildAtcTower(root, mats, lights, addWorldBox);
  buildCargoTerminal(root, mats, lights, addWorldBox);
  buildMroHangar(root, mats, lights, addWorldBox);
  const arff = buildFireStation(root, mats, lights, addWorldBox);

  // Register shared terminal emissive glow materials once with lights registry
  if (lights) {
    lights.add(mats.interiorWarmGlow, 1.2, 'terminal');
    lights.add(mats.interiorBandGlow, 1.35, 'terminal');
    lights.add(mats.canopyLightGlow, 1.8, 'terminal');
  }

  return {
    update(t = 0, _dt = 0, lightState = null) {
      // Slow radar/anemometer rotation atop ATC tower
      atc.radarPivot.rotation.y = t * 1.45;

      // Realistic aviation red obstruction beacon (~1.0 Hz smooth pulse)
      const nightBoost = lightState?.night ?? 0.3;
      const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2.0);
      const sharp = pulse * pulse * pulse;
      atc.beaconMat.emissiveIntensity = 0.6 + sharp * (2.6 + nightBoost * 1.4);
      atc.beaconLight.intensity = 10 + sharp * (42 + nightBoost * 32);

      // ARFF double-flash emergency roof beacon
      const fPhase = (t * 1.2) % 1;
      const fFlash = (fPhase < 0.1 || (fPhase > 0.22 && fPhase < 0.32)) ? 1 : 0;
      arff.arffBeaconMat.emissiveIntensity = 0.35 + fFlash * (2.2 + nightBoost * 1.2);
    },
  };
}

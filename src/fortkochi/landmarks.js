/**
 * Hero Heritage Monuments of Fort Kochi & Mattancherry:
 * 1. Santa Cruz Cathedral Basilica (twin Gothic spires, rose window, stained glass)
 * 2. St. Francis Church (1503 — stepped Portuguese bell gable, oldest in India)
 * 3. Bastion Bungalow (1667 — Indo-Dutch circular bastion corner & veranda)
 * 4. Dutch Cemetery (1724 — mossy laterite wall, wrought-iron gate, obelisks)
 * 5. Aspinwall House (Kochi-Muziris Biennale ochre waterfront courtyard + flags)
 * 6. Parade Ground (manicured historic turf, white rails, spreading rain trees)
 * 7. Mattancherry Palace / Dutch Palace (Kerala nalukettu courtyard + shrine)
 * 8. Paradesi Synagogue (1568 — whitewashed landmark clock tower + Jew Town gate)
 */
import * as THREE from 'three';
import {
  FORTKOCHI_ANGLE,
  LANDMARKS,
  toWorld as defaultToWorld,
} from './layout.js';
import { makeSignTexture } from './materials.js';

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
const UNIT_SPHERE = new THREE.SphereGeometry(0.5, 12, 10);
const UNIT_CONE = new THREE.ConeGeometry(0.5, 1, 8);

const _dummy = new THREE.Object3D();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _n = new THREE.Vector3();
const _d = new THREE.Vector3();

function pushTri(pos, uvs, a, b, c, ua, ub, uc, outDir) {
  _vA.set(a[0], a[1], a[2]);
  _vB.set(b[0], b[1], b[2]);
  _vC.set(c[0], c[1], c[2]);
  _e1.subVectors(_vB, _vA);
  _e2.subVectors(_vC, _vA);
  _n.crossVectors(_e1, _e2);
  if (outDir) {
    _d.set(outDir[0], outDir[1], outDir[2]);
    if (_n.dot(_d) < 0) {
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

/** Hipped Mangalore-tile roof geometry with meter-scaled UVs and verified outward normals. */
function createHipRoofGeo(width, depth, rise, insetRatio = 0.72, tileScale = 5.5) {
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

/** Pitched gable roof along X or Z. Returns { roof, gables }. */
function createGableRoofGeo(width, depth, rise, ridgeAlongZ = true, tileScale = 5.0) {
  const hw = width / 2;
  const hd = depth / 2;
  const pos = [];
  const uvs = [];
  const gPos = [];
  const gUvs = [];
  if (ridgeAlongZ) {
    const slope = Math.hypot(hw, rise);
    pushQuad(pos, uvs, [-hw, 0, hd], [-hw, 0, -hd], [0, rise, -hd], [0, rise, hd], depth / tileScale, slope / tileScale, [-rise, hw, 0]);
    pushQuad(pos, uvs, [hw, 0, -hd], [hw, 0, hd], [0, rise, hd], [0, rise, -hd], depth / tileScale, slope / tileScale, [rise, hw, 0]);
    pushTri(gPos, gUvs, [-hw, 0, -hd], [hw, 0, -hd], [0, rise, -hd], [0, 0], [1, 0], [0.5, 1], [0, 0, -1]);
    pushTri(gPos, gUvs, [hw, 0, hd], [-hw, 0, hd], [0, rise, hd], [0, 0], [1, 0], [0.5, 1], [0, 0, 1]);
  } else {
    const slope = Math.hypot(hd, rise);
    pushQuad(pos, uvs, [-hw, 0, hd], [hw, 0, hd], [hw, rise, 0], [-hw, rise, 0], width / tileScale, slope / tileScale, [0, hd, rise]);
    pushQuad(pos, uvs, [hw, 0, -hd], [-hw, 0, -hd], [-hw, rise, 0], [hw, rise, 0], width / tileScale, slope / tileScale, [0, hd, -rise]);
    pushTri(gPos, gUvs, [-hw, 0, hd], [-hw, 0, -hd], [-hw, rise, 0], [0, 0], [1, 0], [0.5, 1], [-1, 0, 0]);
    pushTri(gPos, gUvs, [hw, 0, -hd], [hw, 0, hd], [hw, rise, 0], [0, 0], [1, 0], [0.5, 1], [1, 0, 0]);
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

function createInstancer(geometry, material, { castShadow = false, receiveShadow = true } = {}) {
  const list = [];
  return {
    add(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
      list.push([x, y, z, sx, sy, sz, rx, ry, rz]);
    },
    build(parent) {
      if (!list.length) return null;
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      for (let i = 0; i < list.length; i++) {
        const [x, y, z, sx, sy, sz, rx, ry, rz] = list[i];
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

function addPlaque(parent, lights, {
  lines,
  bg = '#f4ead2',
  fg = '#2c221a',
  accent = '#8c3b20',
  border = '#5a3a22',
  width = 6,
  height = 1.6,
  texW = 1024,
  texH = 256,
  x = 0,
  y = 2.2,
  z = 0,
  rotY = 0,
  twoSided = false,
  baseGlow = 0.85,
}) {
  const tex = makeSignTexture({ lines, bg, fg, accent, border, width: texW, height: texH });
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: 0xffe8c2,
    emissiveMap: tex,
    emissiveIntensity: baseGlow * 0.25,
    roughness: 0.45,
  });
  if (lights) lights.add(mat, baseGlow, 'warm');
  (twoSided ? [0, Math.PI] : [0]).forEach((turn) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY + turn;
    parent.add(mesh);
  });
}

function makeCanvasTexSafe(size, draw) {
  if (typeof document === 'undefined') {
    const t = new THREE.DataTexture(new Uint8Array([220, 210, 185, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeRoseWindowMat() {
  const tex = makeCanvasTexSafe(256, (ctx, s) => {
    const h = s / 2;
    ctx.fillStyle = '#1d2b44';
    ctx.fillRect(0, 0, s, s);
    const g = ctx.createRadialGradient(h, h, 8, h, h, h * 0.46);
    g.addColorStop(0, '#ffe89a');
    g.addColorStop(0.45, '#e87a38');
    g.addColorStop(0.75, '#2563eb');
    g.addColorStop(1, '#1e293b');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(h, h, h * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f8f5ec';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(h, h, h * 0.46, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(h, h);
      ctx.lineTo(h + Math.cos(a) * h * 0.46, h + Math.sin(a) * h * 0.46);
      ctx.stroke();
    }
  });
  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: 0xffd28a,
    emissiveMap: tex,
    emissiveIntensity: 0.45,
    roughness: 0.2,
  });
}

function makeClockFaceMat() {
  const tex = makeCanvasTexSafe(256, (ctx, s) => {
    const h = s / 2;
    ctx.fillStyle = '#f7f3e6';
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#243038';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(h, h, h * 0.44, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(h + Math.cos(a) * h * 0.34, h + Math.sin(a) * h * 0.34, i % 3 === 0 ? 7 : 4, 0, Math.PI * 2);
      ctx.fill();
    }
    // Clock hands (approx 10:10)
    ctx.lineCap = 'round';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(h, h); ctx.lineTo(h - 38, h - 24); ctx.stroke();
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(h, h); ctx.lineTo(h + 52, h - 32); ctx.stroke();
  });
  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: 0xffe8ba,
    emissiveMap: tex,
    emissiveIntensity: 0.25,
    roughness: 0.35,
  });
}

function addCross(parent, x, y, z, scale, mat) {
  const v = new THREE.Mesh(UNIT_BOX, mat);
  v.scale.set(0.24 * scale, 2.2 * scale, 0.24 * scale);
  v.position.set(x, y + 1.1 * scale, z);
  parent.add(v);
  const h = new THREE.Mesh(UNIT_BOX, mat);
  h.scale.set(1.25 * scale, 0.24 * scale, 0.24 * scale);
  h.position.set(x, y + 1.55 * scale, z);
  parent.add(h);
}

/** 1. Santa Cruz Cathedral Basilica (Twin Gothic Spires facing North toward start point). */
function buildSantaCruzBasilica(parent, mats, lights, addWorldBox) {
  const { x: cx, z: cz } = LANDMARKS.santaCruzBasilica;
  const grp = new THREE.Group();
  grp.position.set(cx, 0, cz);
  parent.add(grp);

  const stainedGlow = new THREE.MeshStandardMaterial({
    color: 0x3b6cb8,
    emissive: 0xffb85c,
    emissiveIntensity: 0.45,
    roughness: 0.25,
  });
  const roseMat = makeRoseWindowMat();
  if (lights) {
    lights.add(stainedGlow, 1.35, 'warm');
    lights.add(roseMat, 1.5, 'warm');
  }

  // Plinth & main Gothic nave (oriented North-South facing -Z toward (-128, 114))
  const plinth = new THREE.Mesh(UNIT_BOX, mats.graniteSeawall);
  plinth.scale.set(29, 1.0, 48);
  plinth.position.y = 0.5;
  plinth.receiveShadow = true;
  grp.add(plinth);

  const nave = new THREE.Mesh(UNIT_BOX, mats.churchWhitewash);
  nave.scale.set(18, 14.5, 42);
  nave.position.set(0, 8.2, 2);
  nave.castShadow = true;
  nave.receiveShadow = true;
  grp.add(nave);

  // Flanking lower side aisles
  for (const s of [-1, 1]) {
    const aisle = new THREE.Mesh(UNIT_BOX, mats.churchWhitewash);
    aisle.scale.set(5.5, 8.5, 36);
    aisle.position.set(s * 11.4, 5.2, 4);
    aisle.castShadow = true;
    grp.add(aisle);
  }

  // Steep Mangalore clay-tile nave roof
  const { roof, gables } = createGableRoofGeo(20.5, 43.5, 6.2, true, 5.2);
  const rMesh = new THREE.Mesh(roof, mats.terracottaRoof);
  rMesh.position.set(0, 15.4, 2);
  rMesh.castShadow = true;
  grp.add(rMesh);
  const gMesh = new THREE.Mesh(gables, mats.churchWhitewash);
  gMesh.position.set(0, 15.4, 2);
  grp.add(gMesh);

  // Gothic buttresses & glowing lancet stained-glass windows along both flanks
  const buttresses = createInstancer(UNIT_BOX, mats.cream, { castShadow: true });
  const lancets = createInstancer(UNIT_BOX, stainedGlow);
  for (let i = -2; i <= 2; i++) {
    const lz = i * 7.2 + 2;
    for (const s of [-1, 1]) {
      buttresses.add(s * 14.2, 4.8, lz, 1.3, 9.2, 1.1);
      lancets.add(s * 9.08, 10.6, lz + 3.4, 0.25, 5.2, 1.7);
      lancets.add(s * 14.18, 5.2, lz + 3.4, 0.22, 3.6, 1.35);
    }
  }
  buttresses.build(grp);
  lancets.build(grp);

  // Monumental North Front Wall (-Z) with central Gothic doorway & glowing rose window
  const frontGable = new THREE.Mesh(UNIT_BOX, mats.cream);
  frontGable.scale.set(20, 17.5, 3.2);
  frontGable.position.set(0, 9.2, -18.5);
  frontGable.castShadow = true;
  grp.add(frontGable);

  const door = new THREE.Mesh(UNIT_BOX, mats.teak);
  door.scale.set(5.2, 6.2, 0.6);
  door.position.set(0, 4.1, -20.1);
  grp.add(door);

  const rose = new THREE.Mesh(new THREE.CircleGeometry(3.2, 24), roseMat);
  rose.position.set(0, 12.2, -20.22);
  rose.rotation.y = Math.PI;
  grp.add(rose);

  // Twin Towering Gothic Bell Spires reaching y = 28m (+ brass crosses!)
  for (const s of [-1, 1]) {
    const tx = s * 10.6;
    const tz = -16.8;
    const tower = new THREE.Mesh(UNIT_BOX, mats.churchWhitewash);
    tower.scale.set(6.4, 19.5, 6.4);
    tower.position.set(tx, 9.75, tz);
    tower.castShadow = true;
    grp.add(tower);

    const belfry = new THREE.Mesh(UNIT_BOX, mats.cream);
    belfry.scale.set(6.9, 1.0, 6.9);
    belfry.position.set(tx, 19.4, tz);
    grp.add(belfry);

    // Belfry arched dark louver openings
    for (const faceZ of [tz - 3.25, tz + 3.25]) {
      const arch = new THREE.Mesh(UNIT_BOX, mats.iron);
      arch.scale.set(1.8, 3.8, 0.2);
      arch.position.set(tx, 16.0, faceZ);
      grp.add(arch);
    }

    const spire = new THREE.Mesh(UNIT_CONE, mats.cream);
    spire.scale.set(6.6, 8.6, 6.6);
    spire.position.set(tx, 24.0, tz);
    spire.rotation.y = Math.PI / 8;
    spire.castShadow = true;
    grp.add(spire);

    addCross(grp, tx, 28.2, tz, 1.15, mats.brass);
  }
  addCross(grp, 0, 21.6, -18.5, 1.0, mats.brass);

  // Heritage plaque facing north toward start point (-128, 114)
  addPlaque(grp, lights, {
    lines: [
      { text: 'SANTA CRUZ CATHEDRAL BASILICA', size: 60, weight: '700' },
      { text: 'സാന്താക്രൂസ് കത്തീഡ്രൽ ബസിലിക്ക · FORT KOCHI', size: 46, color: '#8c3b20' },
    ],
    width: 9.0,
    height: 2.1,
    x: 0,
    y: 2.4,
    z: -24.5,
    rotY: Math.PI,
  });

  // Solid building collider (starts north of z = 114, leaving (-128, 114) completely clear!)
  addWorldBox({ x0: cx - 14.5, x1: cx + 14.5, z0: cz - 20.5, z1: cz + 23.5 });
}

/** 2. St. Francis Church (1503 — stepped Portuguese bell gable, oldest European church in India). */
function buildStFrancisChurch(parent, mats, lights, addWorldBox) {
  const { x: cx, z: cz } = LANDMARKS.stFrancisChurch;
  const grp = new THREE.Group();
  grp.position.set(cx, 0, cz);
  parent.add(grp);

  // Lawn base
  const lawn = new THREE.Mesh(UNIT_BOX, mats.grass);
  lawn.scale.set(50, 0.14, 30);
  lawn.position.y = 0.07;
  lawn.receiveShadow = true;
  grp.add(lawn);

  // Main whitewashed Portuguese nave (oriented east-west facing -X toward Parade Ground)
  const nave = new THREE.Mesh(UNIT_BOX, mats.churchWhitewash);
  nave.scale.set(36, 9.2, 16);
  nave.position.set(2, 4.8, 0);
  nave.castShadow = true;
  nave.receiveShadow = true;
  grp.add(nave);

  // Thick sloping side buttresses
  const butt = createInstancer(UNIT_BOX, mats.churchWhitewash, { castShadow: true });
  for (let i = -2; i <= 2; i++) {
    for (const s of [-1, 1]) {
      butt.add(2 + i * 7.2, 3.0, s * 8.6, 1.4, 5.8, 1.5);
    }
  }
  butt.build(grp);

  // Overhanging Mangalore clay-tile roof
  const { roof, gables } = createGableRoofGeo(37.5, 19.2, 4.8, false, 5.0);
  const rMesh = new THREE.Mesh(roof, mats.terracottaRoof);
  rMesh.position.set(2, 9.3, 0);
  rMesh.castShadow = true;
  grp.add(rMesh);
  const gMesh = new THREE.Mesh(gables, mats.churchWhitewash);
  gMesh.position.set(2, 9.3, 0);
  grp.add(gMesh);

  // Iconic stepped Portuguese bell gable facing west (-X)
  const facadeBase = new THREE.Mesh(UNIT_BOX, mats.churchWhitewash);
  facadeBase.scale.set(1.6, 12.2, 17.5);
  facadeBase.position.set(-16.2, 6.1, 0);
  facadeBase.castShadow = true;
  grp.add(facadeBase);

  const gableStep = new THREE.Mesh(UNIT_BOX, mats.churchWhitewash);
  gableStep.scale.set(1.6, 3.6, 10.2);
  gableStep.position.set(-16.2, 13.8, 0);
  grp.add(gableStep);

  const bellTop = new THREE.Mesh(UNIT_BOX, mats.cream);
  bellTop.scale.set(1.7, 2.8, 4.2);
  bellTop.position.set(-16.2, 16.5, 0);
  grp.add(bellTop);

  // Hanging brass bell inside arched niche
  const bell = new THREE.Mesh(UNIT_CONE, mats.brass);
  bell.scale.set(1.1, 1.3, 1.1);
  bell.position.set(-16.5, 16.2, 0);
  grp.add(bell);
  addCross(grp, -16.2, 17.8, 0, 0.9, mats.brass);

  // Arched teak double doors + shuttered flank windows
  const door = new THREE.Mesh(UNIT_BOX, mats.teak);
  door.scale.set(0.5, 4.6, 3.6);
  door.position.set(-17.0, 2.4, 0);
  grp.add(door);

  for (let i = -2; i <= 1; i++) {
    for (const s of [-1, 1]) {
      const win = new THREE.Mesh(UNIT_BOX, mats.shutterGreen);
      win.scale.set(1.6, 2.8, 0.25);
      win.position.set(2 + i * 7.2 + 3.6, 4.6, s * 8.1);
      grp.add(win);
    }
  }

  addPlaque(grp, lights, {
    lines: [
      { text: 'ST. FRANCIS CHURCH · EST. 1503', size: 64, weight: '700' },
      { text: 'സെന്റ് ഫ്രാൻസിസ് പള്ളി · FORT KOCHI', size: 48, color: '#8c3b20' },
    ],
    width: 8.2,
    height: 1.9,
    x: -22.5,
    y: 2.3,
    z: 7.5,
    rotY: -Math.PI / 2,
  });

  addWorldBox({ x0: cx - 17.5, x1: cx + 20.5, z0: cz - 9.2, z1: cz + 9.2 });
}

/** 3. Bastion Bungalow (1667 — Indo-Dutch circular bastion corner & pillared veranda). */
function buildBastionBungalow(parent, mats, lights, addWorldBox) {
  const { x: cx, z: cz } = LANDMARKS.bastionBungalow;
  const grp = new THREE.Group();
  grp.position.set(cx, 0, cz);
  parent.add(grp);

  // Exposed laterite plinth base
  const plinth = new THREE.Mesh(UNIT_BOX, mats.laterite);
  plinth.scale.set(34, 1.4, 24);
  plinth.position.y = 0.7;
  plinth.receiveShadow = true;
  grp.add(plinth);

  // 2-storey cream colonial residence
  const body = new THREE.Mesh(UNIT_BOX, mats.cream);
  body.scale.set(30, 8.2, 20);
  body.position.y = 5.4;
  body.castShadow = true;
  body.receiveShadow = true;
  grp.add(body);

  // Iconic Dutch circular corner bastion tower on NW corner!
  const bastion = new THREE.Mesh(UNIT_CYL, mats.laterite);
  bastion.scale.set(11.5, 4.8, 11.5);
  bastion.position.set(-14.5, 2.4, -9.5);
  bastion.castShadow = true;
  grp.add(bastion);
  const bastionUpper = new THREE.Mesh(UNIT_CYL, mats.cream);
  bastionUpper.scale.set(10.8, 4.2, 10.8);
  bastionUpper.position.set(-14.5, 6.8, -9.5);
  grp.add(bastionUpper);
  const bastionCap = new THREE.Mesh(UNIT_CONE, mats.terracottaRoof);
  bastionCap.scale.set(13.2, 3.8, 13.2);
  bastionCap.position.set(-14.5, 10.7, -9.5);
  grp.add(bastionCap);

  // Deep pillared colonial veranda + green Dutch louvered shutters
  const cols = createInstancer(UNIT_CYL, mats.churchWhitewash);
  const shutters = createInstancer(UNIT_BOX, mats.shutterGreen);
  for (let i = -3; i <= 3; i++) {
    cols.add(i * 4.4, 3.6, -11.4, 0.55, 5.2, 0.55);
    cols.add(i * 4.4, 3.6, 11.4, 0.55, 5.2, 0.55);
    shutters.add(i * 4.2, 6.9, -10.1, 1.5, 2.2, 0.25);
    shutters.add(i * 4.2, 3.6, -10.1, 1.5, 2.2, 0.25);
    shutters.add(i * 4.2, 6.9, 10.1, 1.5, 2.2, 0.25);
  }
  cols.build(grp);
  shutters.build(grp);

  // Sweeping Mangalore clay-tile hipped roof
  const roof = new THREE.Mesh(createHipRoofGeo(38, 28, 4.8, 0.4, 4.8), mats.terracottaRoof);
  roof.position.y = 9.4;
  roof.castShadow = true;
  grp.add(roof);

  addPlaque(grp, lights, {
    lines: [
      { text: 'BASTION BUNGALOW · EST. 1667', size: 64, weight: '700' },
      { text: 'ബാസ്റ്റ്യൻ ബംഗ്ലാവ് · INDO-DUTCH HERITAGE', size: 46, color: '#8c3b20' },
    ],
    width: 7.4,
    height: 1.8,
    x: 0,
    y: 2.3,
    z: -13.6,
    rotY: Math.PI,
  });

  addWorldBox({ x0: cx - 18.5, x1: cx + 17.5, z0: cz - 13.0, z1: cz + 12.0 });
}

/** 4. Dutch Cemetery (1724 — mossy laterite walls, wrought-iron gate, obelisks & headstones). */
function buildDutchCemetery(parent, mats, lights, addWorldBox) {
  const { x: cx, z: cz, w, d } = LANDMARKS.dutchCemetery;
  const grp = new THREE.Group();
  grp.position.set(cx, 0, cz);
  parent.add(grp);

  const ground = new THREE.Mesh(UNIT_BOX, mats.grass);
  ground.scale.set(w - 1, 0.14, d - 1);
  ground.position.y = 0.07;
  ground.receiveShadow = true;
  grp.add(ground);

  // Mossy laterite perimeter walls (gap on north face for iron arch gate!)
  const wallH = 2.6;
  const wallT = 0.9;
  const addWall = (lx, lz, lw, ld) => {
    const m = new THREE.Mesh(UNIT_BOX, mats.laterite);
    m.scale.set(lw, wallH, ld);
    m.position.set(lx, wallH / 2, lz);
    m.castShadow = true;
    m.receiveShadow = true;
    grp.add(m);
    addWorldBox({ x0: cx + lx - lw / 2, x1: cx + lx + lw / 2, z0: cz + lz - ld / 2, z1: cz + lz + ld / 2 });
  };
  addWall(0, d / 2, w, wallT);
  addWall(-w / 2, 0, wallT, d);
  addWall(w / 2, 0, wallT, d);
  addWall(-w * 0.3, -d / 2, w * 0.4, wallT);
  addWall(w * 0.3, -d / 2, w * 0.4, wallT);

  // Iconic 1724 iron arch gate on north entrance
  for (const s of [-1, 1]) {
    const pier = new THREE.Mesh(UNIT_BOX, mats.laterite);
    pier.scale.set(1.8, 4.4, 1.8);
    pier.position.set(s * 5.2, 2.2, -d / 2);
    grp.add(pier);
  }
  const arch = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.22, 8, 20, Math.PI), mats.iron);
  arch.position.set(0, 4.4, -d / 2);
  grp.add(arch);

  addPlaque(grp, lights, {
    lines: [
      { text: 'DUTCH CEMETERY · 1724', size: 70, weight: '700' },
      { text: 'ഡച്ച് സെമിത്തേരി · FORT KOCHI', size: 48, color: '#facc15' },
    ],
    bg: '#262a2e',
    fg: '#f4ead2',
    accent: '#c99c3b',
    border: '#c99c3b',
    width: 6.4,
    height: 1.6,
    x: 0,
    y: 4.9,
    z: -d / 2 - 0.3,
    rotY: Math.PI,
  });

  // Instanced weathered granite obelisks, pyramidal tombs & ledger stones
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x9b988e, roughness: 0.92 });
  const obelisks = createInstancer(UNIT_CONE, stoneMat, { castShadow: true });
  const slabs = createInstancer(UNIT_BOX, stoneMat);
  let seed = 1724;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let row = -3; row <= 3; row++) {
    for (let col = -4; col <= 4; col++) {
      if (Math.abs(col) < 1 && row < -1) continue; // clear gate walkway
      const tx = col * 5.4 + (rnd() - 0.5) * 1.4;
      const tz = row * 5.6 + (rnd() - 0.5) * 1.4;
      const r = rnd();
      if (r < 0.22) {
        slabs.add(tx, 0.9, tz, 1.5, 1.8, 1.5);
        obelisks.add(tx, 3.2, tz, 1.2, 2.8, 1.2);
      } else if (r < 0.58) {
        slabs.add(tx, 0.35, tz, 1.4, 0.65, 2.4, 0, (rnd() - 0.5) * 0.2, 0);
      } else {
        slabs.add(tx, 0.85, tz, 0.95, 1.7, 0.32, 0, (rnd() - 0.5) * 0.25, 0);
      }
    }
  }
  obelisks.build(grp);
  slabs.build(grp);
}

/** 5. Aspinwall House (Kochi-Muziris Biennale waterfront ochre courtyard + animated art flags). */
function buildAspinwallHouse(parent, mats, lights, addWorldBox) {
  const { x: cx, z: cz, w, d, h } = LANDMARKS.aspinwallHouse;
  const grp = new THREE.Group();
  grp.position.set(cx, 0, cz);
  parent.add(grp);

  // Waterfront cobblestone courtyard
  const court = new THREE.Mesh(UNIT_BOX, mats.cobble);
  court.scale.set(w, 0.16, d);
  court.position.y = 0.08;
  court.receiveShadow = true;
  grp.add(court);

  // U-shaped ochre & cream heritage spice godown wings opening toward the harbour (-Z)
  const addWing = (lx, lz, lw, ld, wh) => {
    const wall = new THREE.Mesh(UNIT_BOX, mats.ochre);
    wall.scale.set(lw, wh, ld);
    wall.position.set(lx, wh / 2, lz);
    wall.castShadow = true;
    wall.receiveShadow = true;
    grp.add(wall);
    const roof = new THREE.Mesh(createHipRoofGeo(lw + 3.4, ld + 3.4, 3.6, 0.35, 5.2), mats.terracottaRoof);
    roof.position.set(lx, wh, lz);
    roof.castShadow = true;
    grp.add(roof);
    addWorldBox({ x0: cx + lx - lw / 2, x1: cx + lx + lw / 2, z0: cz + lz - ld / 2, z1: cz + lz + ld / 2 });
  };
  addWing(0, d / 2 - 9, w - 4, 16, h * 0.85);    // South main heritage block
  addWing(-w / 2 + 9, -2, 16, d - 12, h * 0.72); // West godown wing
  addWing(w / 2 - 9, -2, 16, d - 12, h * 0.72);  // East godown wing

  // Cream colonnade arches & green shutters on main courtyard face
  const cols = createInstancer(UNIT_CYL, mats.churchWhitewash);
  for (let i = -4; i <= 4; i++) {
    cols.add(i * 5.8, 3.2, d / 2 - 18.2, 0.65, 6.2, 0.65);
  }
  cols.build(grp);

  // Sculptural Biennale courtyard centerpiece plinth
  const plinth = new THREE.Mesh(UNIT_BOX, mats.terracottaWall);
  plinth.scale.set(6, 1.2, 6);
  plinth.position.set(0, 0.6, -4);
  grp.add(plinth);
  const artRing = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.35, 10, 24), mats.brass);
  artRing.position.set(0, 4.0, -4);
  grp.add(artRing);

  // Fluttering Kochi-Muziris Biennale art flags lining the harbourfront
  const flagMat = new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.65, side: THREE.DoubleSide });
  const flagMat2 = new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.65, side: THREE.DoubleSide });
  const flags = [];
  for (let i = -2; i <= 2; i++) {
    const px = i * 11;
    const pz = -d / 2 + 2;
    const pole = new THREE.Mesh(UNIT_CYL, mats.iron);
    pole.scale.set(0.18, 9.5, 0.18);
    pole.position.set(px, 4.75, pz);
    grp.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.8), i % 2 === 0 ? flagMat : flagMat2);
    flag.position.set(px + 1.6, 8.2, pz);
    grp.add(flag);
    flags.push(flag);
  }

  addPlaque(grp, lights, {
    lines: [
      { text: 'ASPINWALL HOUSE · KOCHI BIENNALE', size: 58, weight: '700' },
      { text: 'ആസ്പിൻവാൾ ഹൗസ് · കൊച്ചി മുസിരിസ് ബിനാലെ', size: 42, color: '#fef08a' },
    ],
    bg: '#7c2d12',
    fg: '#ffffff',
    accent: '#facc15',
    border: '#facc15',
    width: 11.5,
    height: 2.6,
    x: 0,
    y: 4.6,
    z: -d / 2 + 1.2,
    rotY: Math.PI,
  });

  return { flags, artRing };
}

/** 6. Parade Ground (historic lush turf, whitewashed rails, ancient spreading rain trees). */
function buildParadeGround(parent, mats, lights, addWorldBox) {
  const { x: cx, z: cz, w, d } = LANDMARKS.paradeGround;
  const grp = new THREE.Group();
  grp.position.set(cx, 0, cz);
  parent.add(grp);

  // Lush manicured turf slightly above base to avoid Z-fighting
  const turf = new THREE.Mesh(UNIT_BOX, mats.grass);
  turf.scale.set(w, 0.12, d);
  turf.position.y = 0.06;
  turf.receiveShadow = true;
  grp.add(turf);

  // Classic sandy cricket pitch strip at center of the Parade Ground
  const pitch = new THREE.Mesh(UNIT_BOX, mats.sand);
  pitch.scale.set(3.2, 0.15, 22);
  pitch.position.y = 0.075;
  grp.add(pitch);

  // Low whitewashed perimeter posts & rails (wide gaps on all 4 cardinal sides!)
  const railMat = mats.churchWhitewash;
  const posts = createInstancer(UNIT_BOX, railMat);
  const rails = createInstancer(UNIT_BOX, railMat);
  for (let x = -w / 2; x <= w / 2; x += 6) {
    if (Math.abs(x) < 9) continue; // open entrance gap
    for (const sz of [-d / 2, d / 2]) {
      posts.add(x, 0.65, sz, 0.35, 1.3, 0.35);
      rails.add(x, 1.05, sz, 6.0, 0.18, 0.18);
    }
  }
  for (let z = -d / 2; z <= d / 2; z += 6) {
    if (Math.abs(z) < 9) continue;
    for (const sx of [-w / 2, w / 2]) {
      posts.add(sx, 0.65, z, 0.35, 1.3, 0.35);
      rails.add(sx, 1.05, z, 0.18, 0.18, 6.0);
    }
  }
  posts.build(grp);
  rails.build(grp);

  // Ancient spreading Fort Kochi rain trees ringing the Parade Ground perimeter
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x453528, roughness: 0.94 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2f5e2e, roughness: 0.92 });
  const trunks = createInstancer(UNIT_CYL, barkMat, { castShadow: true });
  const canopies = createInstancer(UNIT_SPHERE, canopyMat, { castShadow: true });
  const ringPts = [
    [-w / 2 + 5, -d / 2 + 6], [-w / 4, -d / 2 + 5], [w / 4, -d / 2 + 5], [w / 2 - 5, -d / 2 + 6],
    [-w / 2 + 5, d / 2 - 6], [-w / 4, d / 2 - 5], [w / 4, d / 2 - 5], [w / 2 - 5, d / 2 - 6],
    [-w / 2 + 5, -d / 4], [-w / 2 + 5, d / 4], [w / 2 - 5, -d / 4], [w / 2 - 5, d / 4],
  ];
  for (const [tx, tz] of ringPts) {
    trunks.add(tx, 3.6, tz, 1.45, 7.2, 1.45);
    canopies.add(tx, 8.6, tz, 15.5, 6.2, 15.5);
    canopies.add(tx + 3.2, 7.8, tz - 2.1, 10.2, 4.8, 10.2);
    addWorldBox({ x0: cx + tx - 0.8, x1: cx + tx + 0.8, z0: cz + tz - 0.8, z1: cz + tz + 0.8 });
  }
  trunks.build(grp);
  canopies.build(grp);

  addPlaque(grp, lights, {
    lines: [
      { text: 'PARADE GROUND · FORT KOCHI', size: 64, weight: '700' },
      { text: 'പരേഡ് ഗ്രൗണ്ട് · HISTORIC LAWN', size: 48, color: '#8c3b20' },
    ],
    width: 7.2,
    height: 1.7,
    x: 0,
    y: 2.1,
    z: -d / 2 + 1.5,
    rotY: Math.PI,
  });
}

/** 7. Mattancherry Palace / Dutch Palace (Classic Kerala double-storey nalukettu courtyard). */
function buildMattancherryPalace(parent, mats, lights, addWorldBox) {
  const { x: cx, z: cz, w, d, h } = LANDMARKS.mattancherryPalace;
  const grp = new THREE.Group();
  grp.position.set(cx, 0, cz);
  parent.add(grp);

  const warmGlow = new THREE.MeshStandardMaterial({
    color: 0xffe4aa,
    emissive: 0xffba52,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  if (lights) lights.add(warmGlow, 1.2, 'warm');

  // Quiet inner nalukettu courtyard pavement
  const court = new THREE.Mesh(UNIT_BOX, mats.cobble);
  court.scale.set(w - 2, 0.25, d - 2);
  court.position.y = 0.12;
  court.receiveShadow = true;
  grp.add(court);

  // 4 Kerala whitewashed double-storey wings enclosing the central open courtyard!
  const wallT = 10.5;
  const wh = h * 0.72;
  const wings = [
    [0, -d / 2 + wallT / 2 + 1, w - 2, wallT], // North
    [0, d / 2 - wallT / 2 - 1, w - 2, wallT],  // South
    [-w / 2 + wallT / 2 + 1, 0, wallT, d - wallT * 2 - 2], // West
    [w / 2 - wallT / 2 - 1, 0, wallT, d - wallT * 2 - 2],  // East
  ];
  for (const [wx, wz, ww, wd] of wings) {
    const wall = new THREE.Mesh(UNIT_BOX, mats.churchWhitewash);
    wall.scale.set(ww, wh, wd);
    wall.position.set(wx, wh / 2, wz);
    wall.castShadow = true;
    wall.receiveShadow = true;
    grp.add(wall);

    // Dark teak upper window gallery band
    const winBand = new THREE.Mesh(UNIT_BOX, mats.teak);
    winBand.scale.set(ww + 0.35, 1.9, wd + 0.35);
    winBand.position.set(wx, wh - 2.3, wz);
    grp.add(winBand);

    // Deep overhanging flared Kerala Mangalore-tile roof
    const roof = new THREE.Mesh(createHipRoofGeo(ww + 5.0, wd + 5.0, 4.2, 0.35, 4.8), mats.terracottaRoof);
    roof.position.set(wx, wh, wz);
    roof.castShadow = true;
    grp.add(roof);
  }

  // Central courtyard traditional Pazhayannur Bhagavathi shrine (sreekovil)
  const shrine = new THREE.Mesh(UNIT_BOX, mats.cream);
  shrine.scale.set(8.5, 4.8, 8.5);
  shrine.position.set(0, 2.4, 0);
  shrine.castShadow = true;
  grp.add(shrine);
  const shrineRoof = new THREE.Mesh(createHipRoofGeo(12.2, 12.2, 3.6, 0.85, 4.2), mats.terracottaRoof);
  shrineRoof.position.set(0, 4.8, 0);
  grp.add(shrineRoof);
  const finial = new THREE.Mesh(UNIT_CYL, mats.brass);
  finial.scale.set(0.35, 1.8, 0.35);
  finial.position.set(0, 9.0, 0);
  grp.add(finial);
  const lamp = new THREE.Mesh(UNIT_SPHERE, warmGlow);
  lamp.scale.setScalar(0.75);
  lamp.position.set(0, 2.6, 5.2);
  grp.add(lamp);

  // Bilingual plaque facing East toward Mattancherry / Jew Town lane (x=1798)
  addPlaque(grp, lights, {
    lines: [
      { text: 'MATTANCHERRY PALACE (DUTCH PALACE)', size: 54, weight: '700' },
      { text: 'മട്ടാഞ്ചേരി കൊട്ടാരം · C. 1545', size: 48, color: '#8c3b20' },
    ],
    width: 9.8,
    height: 2.2,
    x: w / 2 + 1.8,
    y: 3.4,
    z: 0,
    rotY: Math.PI / 2,
  });

  addWorldBox({ x0: cx - w / 2 + 1, x1: cx + w / 2 - 1, z0: cz - d / 2 + 1, z1: cz + d / 2 - 1 });
}

/** 8. Paradesi Synagogue (1568 — whitewashed landmark clock tower + arched Jew Town courtyard). */
function buildParadesiSynagogue(parent, mats, lights, addWorldBox) {
  const { x: cx, z: cz, w, d } = LANDMARKS.paradesiSynagogue;
  const grp = new THREE.Group();
  grp.position.set(cx, 0, cz);
  parent.add(grp);

  const clockMat = makeClockFaceMat();
  const warmWin = new THREE.MeshStandardMaterial({
    color: 0xffdf9e,
    emissive: 0xffb852,
    emissiveIntensity: 0.45,
    roughness: 0.3,
  });
  if (lights) {
    lights.add(clockMat, 1.15, 'warm');
    lights.add(warmWin, 1.35, 'warm');
  }

  // Main whitewashed sanctuary hall with subtle blue-and-white azulejo porcelain base plinth
  const plinth = new THREE.Mesh(UNIT_BOX, mats.azulejo);
  plinth.scale.set(28, 1.3, 20);
  plinth.position.set(-6, 0.65, 0);
  grp.add(plinth);

  const hall = new THREE.Mesh(UNIT_BOX, mats.churchWhitewash);
  hall.scale.set(27, 8.6, 19);
  hall.position.set(-6, 5.5, 0);
  hall.castShadow = true;
  hall.receiveShadow = true;
  grp.add(hall);

  const hallRoof = new THREE.Mesh(createHipRoofGeo(31, 23, 4.4, 0.35, 4.8), mats.terracottaRoof);
  hallRoof.position.set(-6, 9.7, 0);
  hallRoof.castShadow = true;
  grp.add(hallRoof);

  // Warm chandelier glow peeking through arched sanctuary windows
  for (let i = -2; i <= 2; i++) {
    for (const s of [-1, 1]) {
      const win = new THREE.Mesh(UNIT_BOX, warmWin);
      win.scale.set(1.8, 3.2, 0.25);
      win.position.set(-6 + i * 4.8, 5.8, s * 9.55);
      grp.add(win);
    }
  }

  // Iconic 1568 Whitewashed Clock Tower rising at the East end toward Jew Town!
  const tx = 14.5;
  const tower = new THREE.Mesh(UNIT_BOX, mats.churchWhitewash);
  tower.scale.set(7.6, 15.2, 7.6);
  tower.position.set(tx, 7.6, 0);
  tower.castShadow = true;
  grp.add(tower);

  const cornice = new THREE.Mesh(UNIT_BOX, mats.cream);
  cornice.scale.set(8.4, 0.6, 8.4);
  cornice.position.set(tx, 15.1, 0);
  grp.add(cornice);

  // Multi-face clock dials facing all 4 cardinal directions
  const dialGeo = new THREE.PlaneGeometry(3.4, 3.4);
  [
    [0, 12.2, 3.86, 0],
    [0, 12.2, -3.86, Math.PI],
    [3.86, 12.2, 0, Math.PI / 2],
    [-3.86, 12.2, 0, -Math.PI / 2],
  ].forEach(([dx, dy, dz, ry]) => {
    const face = new THREE.Mesh(dialGeo, clockMat);
    face.position.set(tx + dx, dy, dz);
    face.rotation.y = ry;
    grp.add(face);
  });

  // Pyramidal terracotta clock tower cap + brass finial
  const cap = new THREE.Mesh(UNIT_CONE, mats.terracottaRoof);
  cap.scale.set(9.4, 4.4, 9.4);
  cap.position.set(tx, 17.5, 0);
  cap.rotation.y = Math.PI / 4;
  cap.castShadow = true;
  grp.add(cap);
  const spire = new THREE.Mesh(UNIT_CYL, mats.brass);
  spire.scale.set(0.28, 1.4, 0.28);
  spire.position.set(tx, 20.1, 0);
  grp.add(spire);

  // Arched whitewashed Jew Town courtyard gateway facing East (x = cx + w/2)
  addPlaque(grp, lights, {
    lines: [
      { text: 'PARADESI SYNAGOGUE · EST. 1568', size: 58, weight: '700' },
      { text: 'പരദേശി സിനഗോഗ് · JEW TOWN', size: 48, color: '#1e4b8a' },
    ],
    bg: '#f5f1e6',
    fg: '#1e293b',
    accent: '#2563eb',
    border: '#1e4b8a',
    width: 8.6,
    height: 2.0,
    x: tx + 4.4,
    y: 4.4,
    z: 0,
    rotY: Math.PI / 2,
  });

  // Solid compound collider (stays well west of Jew Town lane at x=1798!)
  addWorldBox({ x0: cx - 20, x1: cx + 19, z0: cz - 10.5, z1: cz + 10.5 });
}

/**
 * Build all 8 hero heritage monuments of Fort Kochi & Mattancherry.
 */
export function buildLandmarks({
  group,
  addCollider = () => {},
  materials,
  lights,
  toWorld = defaultToWorld,
  localAngle = FORTKOCHI_ANGLE,
}) {
  const root = new THREE.Group();
  root.name = 'fortkochi-landmarks';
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

  buildSantaCruzBasilica(root, materials, lights, addWorldBox);
  buildStFrancisChurch(root, materials, lights, addWorldBox);
  buildBastionBungalow(root, materials, lights, addWorldBox);
  buildDutchCemetery(root, materials, lights, addWorldBox);
  const aspinwall = buildAspinwallHouse(root, materials, lights, addWorldBox);
  buildParadeGround(root, materials, lights, addWorldBox);
  buildMattancherryPalace(root, materials, lights, addWorldBox);
  buildParadesiSynagogue(root, materials, lights, addWorldBox);

  return {
    update(t = 0, _dt = 0) {
      // Gentle coastal breeze fluttering Kochi-Muziris Biennale flags at Aspinwall House
      for (let i = 0; i < aspinwall.flags.length; i++) {
        aspinwall.flags[i].rotation.y = Math.sin(t * 2.1 + i * 0.9) * 0.22;
      }
      // Subtle slow rotation of brass Biennale courtyard ring sculpture
      aspinwall.artRing.rotation.y = t * 0.22;
    },
  };
}

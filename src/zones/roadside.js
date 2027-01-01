import * as THREE from 'three';
import { drawAsLeaves } from '../render/leaves.js';
import { localFrame } from '../render/batch.js';
import { geo, heightAt, HOME, HOME_ROAD } from '../world/mapData.js';
import { closestOnLine, frames, insidePolygon, resample } from '../geometry/polyline.js';
import { beam, createRandom, flatten, polygonGeometry, sweep } from '../geometry/shapes.js';
import { createBatch, drape, drapeArea } from '../world/onGround.js';
import { createSignTexture } from '../render/textures.js';
import { box, paint, place } from './junction.js';
import { machansModel } from './machans.js';
import { createTexture } from './materials.js';
import { metroJuiceModel } from './metroJuice.js';
import { ROAD_POLES, roadClearance, ROAD_POLE_LINKS, spanWires, wireMesh } from './roads.js';
import { containerModel, propertyBoardModel, teaShopBoardModel, travellerVanModel, yardGateModel } from './yardProps.js';
import { nodes } from '../render/nodes.js';

const { oldWall, vines, bushes, kerb, parapets, stripedGuard, noticeBoard, banner, creepers, shopPaving, yardMouth, ...spots } = geo.roadside;

function addVeeArms(group, iron) {
  [-1, 1].forEach((side) => {
    box(group, iron, [0.95, 0.08, 0.08], [side * 0.4, 8.35, 0], [0, 0, side * 0.55]);
    box(group, iron, [0.12, 0.3, 0.12], [side * 0.8, 8.75, 0]);
  });
  box(group, iron, [0.12, 0.35, 0.12], [0, 9, 0]);
}

function poleModel({ x, z, yaw, vee, strut }) {
  const group = new THREE.Group();
  const [concrete, iron, black, orange] = [0x57534b, 0x34373a, 0x17181a, 0xdb8a22].map((color) => paint(color));
  box(group, concrete, [0.24, vee ? 9 : 8.4, 0.3], [0, vee ? 4.4 : 4.1, 0]);
  if (vee) addVeeArms(group, iron);
  else box(group, iron, [1.5, 0.09, 0.09], [0, 7.85, 0]);
  box(group, iron, [0.9, 0.08, 0.08], [0, 7.05, 0]);
  box(group, iron, [1.2, 0.05, 0.05], [-0.7, 6.1, 0], [0, 0, -0.12]);
  box(group, paint(0xd5d8da), [0.5, 0.1, 0.2], [-1.4, 6.18, 0]);
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 6, 18), black);
  coil.position.set(-0.05, 5.85, 0.2);
  group.add(coil);
  if (vee) box(group, orange, [0.27, 0.8, 0.33], [0, 2.3, 0]);
  else box(group, paint(0xb9b6ab), [0.02, 0.6, 0.24], [-0.13, 1.9, 0]);
  if (strut) {
    const [across, along] = localFrame(0, 0, -yaw)(strut[0] - x, strut[1] - z);
    const foot = new THREE.Vector3(across, -0.2, along);
    const reach = new THREE.Vector3(0, 7.2, 0).sub(foot);
    const leaning = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, reach.length(), 7), iron);
    leaning.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), reach.clone().normalize());
    leaning.position.copy(foot).addScaledVector(reach, 0.5);
    group.add(leaning);
  }
  return group;
}

function buildPoles(scene, context) {
  ROAD_POLES.forEach((pole) => place(scene, context, poleModel(pole), [pole.x, pole.z], pole.yaw, [0.28, 0.32]));
  const carriers = ROAD_POLES.filter((pole) => !pole.twin);
  const chain = carriers.slice(1).flatMap((pole, i) => spanWires(carriers[i], pole));
  scene.add(wireMesh([...chain, ...ROAD_POLE_LINKS.flatMap(({ from, to }) => spanWires(from, to))]));
}

const PANEL = 2.4;
function panelsBetween([ax, az], [bx, bz]) {
  const span = Math.hypot(bx - ax, bz - az);
  const count = Math.ceil(span / PANEL);
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 0.5) / count;
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, yaw: Math.atan2(bx - ax, bz - az), length: span / count };
  });
}

function buildOldWall(scene, { culler, materials, colliders }) {
  const panels = createBatch(new THREE.BoxGeometry(1, 1, 1), materials.oldWall, { castShadow: true, far: 420 });
  oldWall.slice(1).flatMap((end, i) => panelsBetween(oldWall[i], end)).forEach(({ x, z, yaw, length }) => {
    if (roadClearance(x, z) < 0.5) return;
    panels.add(x, 1.25, z, 0.16, 2.9, length, yaw, 0x6a685c);
    panels.add(x, 1.3, z, 0.3, 3, 0.3, yaw, 0x57564c);
    panels.add(x, 2.75, z, 0.32, 0.14, length + 0.3, yaw, 0x6a6c52);
    colliders.add({ x, z, hw: 0.16, hd: length / 2, r: yaw });
  });
  panels.build(scene, culler);
}

function pushTri(pos, norm, col, ax, ay, az, bx, by, bz, cx, cy, cz, ca, cb, cc, nx = 0, ny = 1, nz = 0) {
  pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  const len = Math.hypot(nx, ny, nz) || 1;
  const ux = nx / len; const uy = ny / len; const uz = nz / len;
  norm.push(ux, uy, uz, ux, uy, uz, ux, uy, uz);
  col.push(ca, ca, ca, cb, cb, cb, cc, cc, cc);
}

function finalizeColored(pos, norm, col) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geometry;
}

function colocasiaGeometry() {
  const pos = []; const norm = []; const col = [];
  const random = createRandom(607);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + (random() - 0.5) * 0.45;
    const ca = Math.cos(a); const sa = Math.sin(a);
    const px = -sa; const pz = ca;
    const reach = 0.42 + random() * 0.24;
    const stemH = 0.52 + random() * 0.36;
    const leafL = 0.42 + random() * 0.2;
    const leafW = 0.24 + random() * 0.1;
    // Stalk
    const sx = ca * reach * 0.72; const sz = sa * reach * 0.72;
    pushTri(pos, norm, col, -px * 0.025, -0.04, -pz * 0.025, px * 0.025, -0.04, pz * 0.025, sx, stemH, sz, 0.3, 0.3, 0.62, ca * 0.4, 0.85, sa * 0.4);
    // Broad ribbed heart-shaped elephant-ear blade (4 tris per leaf)
    const tx = sx + ca * leafL; const tz = sz + sa * leafL; const ty = stemH - 0.22 - random() * 0.1;
    const bx = sx - ca * 0.16; const bz = sz - sa * 0.16; const by = stemH + 0.07;
    const mx = sx + ca * leafL * 0.34; const mz = sz + sa * leafL * 0.34; const my = stemH + 0.03;
    const lw = leafW;
    const lx = mx - px * lw; const lz = mz - pz * lw; const ly = my - 0.05;
    const rx = mx + px * lw; const rz = mz + pz * lw; const ry = my - 0.05;
    const lbX = bx - px * lw * 0.58; const lbZ = bz - pz * lw * 0.58;
    const rbX = bx + px * lw * 0.58; const rbZ = bz + pz * lw * 0.58;
    pushTri(pos, norm, col, sx, stemH, sz, tx, ty, tz, lx, ly, lz, 0.66, 1.0, 0.94, -px * 0.3 + ca * 0.2, 0.88, -pz * 0.3 + sa * 0.2);
    pushTri(pos, norm, col, sx, stemH, sz, rx, ry, rz, tx, ty, tz, 0.66, 0.94, 1.0, px * 0.3 + ca * 0.2, 0.88, pz * 0.3 + sa * 0.2);
    pushTri(pos, norm, col, sx, stemH, sz, lx, ly, lz, lbX, by - 0.02, lbZ, 0.58, 0.92, 0.88, -px * 0.25, 0.9, -pz * 0.25);
    pushTri(pos, norm, col, sx, stemH, sz, rbX, by - 0.02, rbZ, rx, ry, rz, 0.58, 0.88, 0.92, px * 0.25, 0.9, pz * 0.25);
  }
  return finalizeColored(pos, norm, col);
}

function fernGeometry() {
  const pos = []; const norm = []; const col = [];
  const random = createRandom(719);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + (random() - 0.5) * 0.4;
    const ca = Math.cos(a); const sa = Math.sin(a);
    const px = -sa; const pz = ca;
    const len = 0.56 + random() * 0.34;
    const archH = 0.28 + random() * 0.2;
    const segs = 4;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const d0 = len * t0; const d1 = len * t1;
      const y0 = Math.sin(t0 * Math.PI * 0.86) * archH;
      const y1 = Math.sin(t1 * Math.PI * 0.86) * archH;
      const w0 = (0.04 + 0.14 * Math.sin(t0 * Math.PI));
      const w1 = (0.02 + 0.14 * Math.sin(t1 * Math.PI));
      const c0 = 0.38 + t0 * 0.62;
      const c1 = 0.38 + t1 * 0.62;
      const x0 = ca * d0; const z0 = sa * d0;
      const x1 = ca * d1; const z1 = sa * d1;
      pushTri(pos, norm, col, x0 - px * w0, y0, z0 - pz * w0, x0 + px * w0, y0, z0 + pz * w0, x1 - px * w1, y1, z1 - pz * w1, c0, c0, c1, ca * 0.15, 0.96, sa * 0.15);
      pushTri(pos, norm, col, x0 + px * w0, y0, z0 + pz * w0, x1 + px * w1, y1, z1 + pz * w1, x1 - px * w1, y1, z1 - pz * w1, c0, c1, c1, ca * 0.15, 0.96, sa * 0.15);
    }
  }
  return finalizeColored(pos, norm, col);
}

function vergeTuftGeometry() {
  const pos = []; const norm = []; const col = [];
  const random = createRandom(823);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + (random() - 0.5) * 0.5;
    const ca = Math.cos(a); const sa = Math.sin(a);
    const px = -sa; const pz = ca;
    const rad = 0.05 + random() * 0.28;
    const x = ca * rad; const z = sa * rad;
    const h = 0.34 + random() * 0.36;
    const lean = 0.16 + random() * 0.24;
    const w = 0.036 + random() * 0.018;
    const mx = x + ca * lean * 0.4; const mz = z + sa * lean * 0.4; const mh = h * 0.56;
    const tx = x + ca * lean; const tz = z + sa * lean;
    pushTri(pos, norm, col, x - px * w, -0.02, z - pz * w, x + px * w, -0.02, z + pz * w, mx - px * w * 0.55, mh, mz - pz * w * 0.55, 0.54, 0.54, 0.84, 0, 1, 0);
    pushTri(pos, norm, col, x + px * w, -0.02, z + pz * w, mx + px * w * 0.55, mh, mz + pz * w * 0.55, mx - px * w * 0.55, mh, mz - pz * w * 0.55, 0.54, 0.84, 0.84, 0, 1, 0);
    pushTri(pos, norm, col, mx - px * w * 0.55, mh, mz - pz * w * 0.55, mx + px * w * 0.55, mh, mz + pz * w * 0.55, tx, h, tz, 0.84, 0.84, 1.0, 0, 1, 0);
  }
  return finalizeColored(pos, norm, col);
}

function blossomClusterGeometry() {
  const pos = []; const norm = []; const col = [];
  const random = createRandom(941);
  for (let i = 0; i < 6; i++) {
    const a = random() * Math.PI * 2;
    const r = 0.06 + random() * 0.28;
    const cx = Math.cos(a) * r; const cz = Math.sin(a) * r;
    const cy = (random() - 0.35) * 0.26;
    const s = 0.075 + random() * 0.048;
    const tilt = (random() - 0.5) * 0.9;
    const dx = Math.cos(a + 0.5) * s; const dz = Math.sin(a + 0.5) * s;
    const px = -dz; const pz = dx;
    const sh = 0.78 + random() * 0.22;
    pushTri(pos, norm, col, cx - dx, cy, cz - dz, cx + px, cy + 0.055, cz + pz, cx + dx, cy + tilt * 0.04, cz + dz, sh * 0.82, sh, sh, px, 1, pz);
    pushTri(pos, norm, col, cx - dx, cy, cz - dz, cx + dx, cy + tilt * 0.04, cz + dz, cx - px, cy + 0.045, cz - pz, sh * 0.82, sh, sh * 0.95, -px, 1, -pz);
  }
  return finalizeColored(pos, norm, col);
}

function mossPatchGeometry() {
  const pos = []; const norm = []; const col = [];
  const random = createRandom(509);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + (random() - 0.5) * 0.5;
    const ox = Math.cos(a) * (0.14 + random() * 0.22);
    const oz = Math.sin(a) * (0.14 + random() * 0.22);
    const rx = 0.28 + random() * 0.26;
    const rz = 0.22 + random() * 0.22;
    const crown = 0.035 + random() * 0.025;
    for (let k = 0; k < 5; k++) {
      const t0 = (k / 5) * Math.PI * 2;
      const t1 = ((k + 1) / 5) * Math.PI * 2;
      pushTri(pos, norm, col,
        ox, crown, oz,
        ox + Math.cos(t1) * rx, 0, oz + Math.sin(t1) * rz,
        ox + Math.cos(t0) * rx, 0, oz + Math.sin(t0) * rz,
        0.96, 0.56, 0.56, 0, 1, 0);
    }
  }
  return finalizeColored(pos, norm, col);
}

function litterPatchGeometry() {
  const pos = []; const norm = []; const col = [];
  const random = createRandom(653);
  for (let i = 0; i < 12; i++) {
    const a = random() * Math.PI * 2;
    const r = random() * 0.65;
    const cx = Math.cos(a) * r; const cz = Math.sin(a) * r;
    const rot = random() * Math.PI * 2;
    const len = 0.08 + random() * 0.07;
    const wid = len * 0.42;
    const ca = Math.cos(rot); const sa = Math.sin(rot);
    const shade = 0.65 + random() * 0.35;
    pushTri(pos, norm, col,
      cx - ca * len, 0.008, cz - sa * len,
      cx + ca * len, 0.006, cz + sa * len,
      cx + sa * wid, 0.018, cz - ca * wid,
      shade * 0.85, shade * 0.9, shade, 0, 1, 0);
    pushTri(pos, norm, col,
      cx - ca * len, 0.008, cz - sa * len,
      cx - sa * wid, 0.015, cz + ca * wid,
      cx + ca * len, 0.006, cz + sa * len,
      shade * 0.85, shade * 0.95, shade * 0.9, 0, 1, 0);
  }
  return finalizeColored(pos, norm, col);
}

function buildClearanceCheck() {
  const pavedPolys = [
    geo.yard,
    geo.junction?.apron,
    geo.junction?.pavers,
    yardMouth,
    shopPaving,
    spots.forecourt,
    ...(geo.water ?? []),
    ...(geo.sandbanks ?? []),
  ].filter((poly) => Array.isArray(poly) && poly.length >= 3).map((poly) => {
    const xs = poly.map((p) => p[0]);
    const zs = poly.map((p) => p[1]);
    return { poly, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  });
  const keepOuts = [
    [spots.metroJuice.at, 8.2],
    [spots.machans.at, 6.8],
    [spots.yardGate.at, 5.4],
    [spots.container.at, 4.4],
    [spots.van.at, 3.8],
    [noticeBoard.at, 1.8],
    [spots.teaShopBoard.at, 1.4],
    [spots.propertyBoard.at, 1.4],
  ];
  const toHomeLocal = localFrame(0, 0, -HOME.yaw);
  const streams = (geo.streams ?? []).filter((line) => Array.isArray(line) && line.length >= 2).map((line) => {
    const xs = line.map((p) => p[0]);
    const zs = line.map((p) => p[1]);
    return { line, x0: Math.min(...xs) - 3.5, x1: Math.max(...xs) + 3.5, z0: Math.min(...zs) - 3.5, z1: Math.max(...zs) + 3.5 };
  });
  return (x, z, minRoadClear = 0.45) => {
    if (roadClearance(x, z) < minRoadClear) return false;
    const [hx, hz] = toHomeLocal(x - HOME.x, z - HOME.z);
    if (hx >= -8.2 && hx <= 9.8 && hz >= -17.5 && hz <= -1.0) return false;
    for (let i = 0; i < keepOuts.length; i++) {
      const [at, rad] = keepOuts[i];
      if (Math.hypot(x - at[0], z - at[1]) < rad) return false;
    }
    for (let i = 0; i < pavedPolys.length; i++) {
      const p = pavedPolys[i];
      if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 && insidePolygon(x, z, p.poly)) return false;
    }
    for (let i = 0; i < streams.length; i++) {
      const s = streams[i];
      if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 && closestOnLine(x, z, s.line).distance < 3.4) return false;
    }
    return true;
  };
}

function buildGreenery(scene, { culler, species }) {
  const [geometry, material] = species.shrub.near[0];
  const random = createRandom(417);
  const clear = buildClearanceCheck();
  const alongWall = frames(resample(oldWall, 1.6))
    .filter(({ x, z }) => roadClearance(x, z) > 1.5 && random() < vines)
    .map(({ x, z }) => ({ x, z, up: random() * 1.6 - 0.4, size: 0.5 + random() * 0.4 }));
  const alongFence = frames(resample(creepers, 0.9)).filter(({ x, z }) => roadClearance(x, z) > 0.9)
    .map(({ x, z }) => ({ x, z, up: random() * 0.3 - 0.35, size: 0.5 + random() * 0.35 }));
  const plants = [...alongWall, ...alongFence, ...bushes.map(([x, z, size]) => ({ x, z, up: 0, size }))];
  const mesh = new THREE.InstancedMesh(geometry, material, plants.length);
  const spot = new THREE.Object3D();
  plants.forEach(({ x, z, up, size }, i) => {
    spot.position.set(x, heightAt(x, z) + up, z);
    spot.rotation.y = random() * Math.PI * 2;
    spot.scale.setScalar(size);
    spot.updateMatrix();
    mesh.setMatrixAt(i, spot.matrix);
    mesh.setColorAt(i, new THREE.Color().setHSL(0.24 + random() * 0.05, 0.42, 0.36 + random() * 0.12));
  });
  mesh.castShadow = true;
  scene.add(drawAsLeaves(mesh));
  culler.add(mesh, oldWall[0][0], oldWall[0][1], 0, 300);

  const makeFoliageMaterial = (roughness, key) => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness });
    if (nodes) return nodes.upNormalMaterial(mat);
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
      );
    };
    mat.customProgramCacheKey = () => key;
    return mat;
  };
  const foliageMat = makeFoliageMaterial(0.82, 'roadside-foliage-upnormal');
  const matteFoliageMat = makeFoliageMaterial(0.94, 'roadside-matte-foliage-upnormal');
  const flatGroundMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.98,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -6,
  });

  const colocasia = createBatch(colocasiaGeometry(), foliageMat, { castShadow: true, far: 185 });
  const ferns = createBatch(fernGeometry(), matteFoliageMat, { castShadow: false, far: 155 });
  const vergeGrass = createBatch(vergeTuftGeometry(), matteFoliageMat, { castShadow: false, far: 135 });
  const flowers = createBatch(blossomClusterGeometry(), foliageMat, { castShadow: false, far: 210 });
  const moss = createBatch(mossPatchGeometry(), flatGroundMat, { castShadow: false, far: 110 });
  const litter = createBatch(litterPatchGeometry(), flatGroundMat, { castShadow: false, far: 95 });

  const pick = (arr) => arr[Math.floor(random() * arr.length)];
  const LEAF_GREENS = [0x3d6e2c, 0x4b7c32, 0x346127, 0x56873a];
  const FERN_GREENS = [0x4f7d2f, 0x5d8d35, 0x406c28, 0x6c963d];
  const VERGE_GREENS = [0x5f8236, 0x6e903e, 0x7a9240, 0x52742e, 0x829644];
  const MOSS_GREENS = [0x3a5824, 0x446328, 0x334d20];
  const LITTER_TONES = [0x7e5430, 0x6d4728, 0x8f6638, 0x5b3f25];
  const BOUGAINVILLEA = [0xc92e6f, 0xd83b7a, 0xb6265f, 0xde5672];
  const HIBISCUS = [0xc9352b, 0xd8552f, 0xdf8234];

  const addFlowerAccent = (x, up, z, scale = 1, bougainvillea = true) => {
    const palette = bougainvillea ? BOUGAINVILLEA : HIBISCUS;
    flowers.add(x, up, z, scale, scale * (0.85 + random() * 0.3), scale, random() * Math.PI * 2, pick(palette));
  };

  // Rich cascading bougainvillea & hibiscus over existing wall vines, fence creepers, and bushes
  alongWall.forEach(({ x, z, up, size }) => {
    if (random() < 0.62) addFlowerAccent(x + (random() - 0.5) * 0.6, up + 0.9 + random() * 0.9, z + (random() - 0.5) * 0.6, 0.9 + size * 0.65, true);
  });
  alongFence.forEach(({ x, z, up, size }) => {
    if (random() < 0.45) addFlowerAccent(x + (random() - 0.5) * 0.45, up + 0.65 + random() * 0.4, z + (random() - 0.5) * 0.45, 0.7 + size * 0.5, random() < 0.7);
  });
  bushes.forEach(([bx, bz, size]) => {
    const bursts = 2 + Math.floor(random() * 2);
    for (let i = 0; i < bursts; i++) {
      addFlowerAccent(bx + (random() - 0.5) * 0.9 * size, 0.65 + random() * 0.55 * size, bz + (random() - 0.5) * 0.9 * size, 0.75 + random() * 0.45, random() < 0.65);
    }
    const cx = bx + (random() - 0.5) * 1.4;
    const cz = bz + (random() - 0.5) * 1.4;
    if (clear(cx, cz, 0.8)) colocasia.add(cx, -0.02, cz, 0.85 + random() * 0.45, 0.85 + random() * 0.45, 0.85 + random() * 0.45, random() * Math.PI * 2, pick(LEAF_GREENS));
  });

  // Soften base of oldWall, creepers, kerb, parapets, and yardWall
  const dressWallEdge = (line, step, sideSign, density) => {
    frames(resample(line, step)).forEach(({ x, z, rx, rz }) => {
      const ox = x + rx * sideSign * (0.45 + random() * 0.55);
      const oz = z + rz * sideSign * (0.45 + random() * 0.55);
      if (clear(ox, oz, 0.42)) {
        if (random() < density * 0.85) vergeGrass.add(ox, -0.01, oz, 0.8 + random() * 0.6, 0.75 + random() * 0.65, 0.8 + random() * 0.6, random() * Math.PI * 2, pick(VERGE_GREENS));
        if (random() < density * 0.42) moss.add(ox + (random() - 0.5) * 0.4, 0.025, oz + (random() - 0.5) * 0.4, 0.8 + random() * 0.7, 1, 0.8 + random() * 0.7, random() * Math.PI * 2, pick(MOSS_GREENS));
        if (random() < density * 0.48) litter.add(ox + (random() - 0.5) * 0.7, 0.028, oz + (random() - 0.5) * 0.7, 0.85 + random() * 0.55, 1, 0.85 + random() * 0.55, random() * Math.PI * 2, pick(LITTER_TONES));
      }
      const fx = x + rx * sideSign * (0.65 + random() * 0.75);
      const fz = z + rz * sideSign * (0.65 + random() * 0.75);
      if (random() < density * 0.5 && clear(fx, fz, 0.8)) {
        ferns.add(fx, -0.01, fz, 0.78 + random() * 0.52, 0.75 + random() * 0.55, 0.78 + random() * 0.52, random() * Math.PI * 2, pick(FERN_GREENS));
      }
      if (random() < density * 0.28) {
        const cx = x + rx * sideSign * (0.85 + random() * 0.9);
        const cz = z + rz * sideSign * (0.85 + random() * 0.9);
        if (clear(cx, cz, 1.0)) {
          const s = 0.75 + random() * 0.55;
          colocasia.add(cx, -0.02, cz, s, s * (0.9 + random() * 0.35), s, random() * Math.PI * 2, pick(LEAF_GREENS));
        }
      }
    });
  };

  dressWallEdge(oldWall, 1.8, -1, 0.95);
  dressWallEdge(oldWall, 2.2, 1, 0.75);
  dressWallEdge(creepers, 1.5, -1, 0.9);
  dressWallEdge(creepers, 1.8, 1, 0.8);
  dressWallEdge(kerb, 2.1, -1, 0.72);
  dressWallEdge(kerb, 2.1, 1, 0.72);
  if (Array.isArray(geo.yardWall) && geo.yardWall.length >= 2) {
    dressWallEdge(geo.yardWall, 3.2, -1, 0.65);
    dressWallEdge(geo.yardWall, 3.2, 1, 0.65);
  }

  // Parapet corners get damp ferns and grass tufts
  parapets.forEach(({ at: [px, pz], length, yaw }) => {
    [-1, 1].forEach((end) => {
      const [ex, ez] = localFrame(px, pz, yaw)(0, end * (length / 2 + 0.45));
      if (clear(ex, ez, 0.55)) {
        vergeGrass.add(ex, -0.01, ez, 1.05, 1.0, 1.05, random() * Math.PI * 2, pick(VERGE_GREENS));
        ferns.add(ex + (random() - 0.5) * 0.4, -0.01, ez + (random() - 0.5) * 0.4, 0.9, 0.9, 0.9, random() * Math.PI * 2, pick(FERN_GREENS));
      }
    });
  });

  // Multi-species tropical verge clumps along HOME_ROAD (Ambattukavu-Kunnathery Road)
  if (HOME_ROAD?.points?.length >= 2) {
    const roadHalf = (HOME_ROAD.width ?? 5.2) / 2;
    frames(resample(HOME_ROAD.points, 3.4)).forEach(({ x, z, rx, rz }) => {
      [-1, 1].forEach((side) => {
        const roll = random();
        const edgeDist = roadHalf + 0.65 + random() * 1.15;
        const vx = x + rx * side * edgeDist;
        const vz = z + rz * side * edgeDist;
        if (!clear(vx, vz, 0.45)) return;
        if (roll < 0.58) {
          vergeGrass.add(vx, -0.01, vz, 0.8 + random() * 0.55, 0.72 + random() * 0.6, 0.8 + random() * 0.55, random() * Math.PI * 2, pick(VERGE_GREENS));
          if (random() < 0.34) litter.add(vx - rx * side * 0.35, 0.028, vz - rz * side * 0.35, 0.85 + random() * 0.45, 1, 0.85 + random() * 0.45, random() * Math.PI * 2, pick(LITTER_TONES));
        } else if (roll < 0.78 && clear(vx, vz, 0.75)) {
          ferns.add(vx, -0.01, vz, 0.75 + random() * 0.5, 0.72 + random() * 0.48, 0.75 + random() * 0.5, random() * Math.PI * 2, pick(FERN_GREENS));
        } else if (roll < 0.90 && clear(vx, vz, 1.05)) {
          const s = 0.72 + random() * 0.52;
          colocasia.add(vx, -0.02, vz, s, s * (0.88 + random() * 0.3), s, random() * Math.PI * 2, pick(LEAF_GREENS));
        } else if (clear(vx, vz, 1.1)) {
          const s = 0.95 + random() * 0.3;
          colocasia.add(vx, -0.02, vz, s * 0.85, s * 0.78, s * 0.85, random() * Math.PI * 2, pick(LEAF_GREENS));
          ferns.add(vx + (random() - 0.5) * 0.35, -0.01, vz + (random() - 0.5) * 0.35, s, s * 0.92, s, random() * Math.PI * 2, pick(FERN_GREENS));
          addFlowerAccent(vx, 0.32 + random() * 0.24, vz, 0.72 + random() * 0.38, random() < 0.68);
        }
      });
    });
  }

  [colocasia, ferns, vergeGrass, flowers, moss, litter].forEach((batch) => batch.build(scene, culler));
}

const posterTexture = () => createTexture(512, 128, (ctx) => {
  ctx.fillStyle = '#d8d6cf';
  ctx.fillRect(0, 0, 512, 128);
  for (let x = 6; x < 500; x += 72) {
    ctx.fillStyle = '#e9a75a';
    ctx.fillRect(x, 8, 66, 70);
    ctx.fillStyle = '#f4f2ea';
    ctx.fillRect(x, 78, 66, 38);
    ctx.fillStyle = '#2f5aa8';
    ctx.fillRect(x + 5, 84, 56, 12);
    ctx.fillRect(x + 14, 102, 38, 6);
  }
});

function buildParapets(scene, context) {
  const concrete = paint(0x8a867b, { roughness: 0.95 });
  const posters = new THREE.MeshStandardMaterial({ map: posterTexture(), roughness: 0.8 });
  parapets.forEach(({ at, length, yaw, face }) => {
    const group = new THREE.Group();
    box(group, concrete, [0.28, 1.7, length], [0, 0.6, 0]);
    box(group, posters, [0.02, 0.85, length * 0.86], [face * 0.15, 0.95, 0]);
    place(scene, context, group, at, yaw, [0.28, length]);
  });
}

function buildStripedGuard(scene, context) {
  const group = new THREE.Group();
  const [yellow, black] = [0xe2c23a, 0x24241f].map((color) => paint(color));
  const stripes = 9;
  for (let i = 0; i < stripes; i++) {
    box(group, i % 2 ? black : yellow, [0.3, 1.1, stripedGuard.length / stripes], [0, 0.45, (i + 0.5 - stripes / 2) * (stripedGuard.length / stripes)]);
  }
  place(scene, context, group, stripedGuard.at, stripedGuard.yaw, [0.3, stripedGuard.length]);
}

const signMaterial = (text) => new THREE.MeshStandardMaterial({ map: createSignTexture(text), roughness: 0.6 });

function buildNoticeBoard(scene, context) {
  const group = new THREE.Group();
  const post = paint(0x4a4d50);
  [-1, 1].forEach((side) => box(group, post, [0.07, 2.4, 0.07], [0, 1.2, side * 0.9]));
  box(group, paint(0x28407e), [0.06, 1.1, 1.8], [0, 1.75, 0]);
  place(scene, context, group, noticeBoard.at, noticeBoard.yaw, [0.1, 1.9]);
}

function buildBanner(scene, { colliders }) {
  const material = signMaterial({ bg: '#1f3fa0', fg: '#ff8fb0', accent: '#ffffff', title: banner.title, sub: '', w: 1024, h: 128 });
  const [[ax, az], [bx, bz]] = banner.posts;
  const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
  const ground = heightAt(x, z);
  const group = new THREE.Group();
  banner.posts.forEach(([px, pz]) => {
    box(group, paint(0x6b6e70), [0.12, 6.2, 0.12], [px, ground + 3, pz]);
    colliders.add({ x: px, z: pz, hw: 0.08, hd: 0.08 });
  });
  const span = Math.hypot(bx - ax, bz - az);
  [0, Math.PI].forEach((turn) => {
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(span, 1.1), material);
    cloth.position.set(x, ground + 5.4, z);
    cloth.rotation.y = Math.atan2(bz - az, ax - bx) + turn;
    group.add(cloth);
  });
  scene.add(group);
}

function buildShopsAndYard(scene, context) {
  const { metroJuice, machans, container, yardGate, teaShopBoard, propertyBoard, van } = spots;
  const { colliders } = context;
  const stand = (model, { at, yaw }) => {
    const flat = flatten(model);
    flat.position.set(at[0], heightAt(...at), at[1]);
    flat.rotation.y = yaw;
    scene.add(flat);
  };
  const block = ({ at, yaw }, [across, along], [w, d]) => {
    const [x, z] = localFrame(...at, yaw)(across, along);
    colliders.add({ x, z, hw: w / 2, hd: d / 2, r: yaw });
  };
  stand(metroJuiceModel(context), metroJuice);
  block(metroJuice, [0, -2.6], [12.4, 5.2]);
  stand(machansModel(context), machans);
  block(machans, [0, 0], [9, 4.6]);
  stand(yardGateModel(), yardGate);
  [-2.9, 2.9].forEach((across) => block(yardGate, [across, -1.4], [0.5, 3.2]));
  place(scene, context, containerModel(), container.at, container.yaw, [6.1, 2.5]);
  place(scene, context, teaShopBoardModel(), teaShopBoard.at, teaShopBoard.yaw, [0.9, 0.2]);
  place(scene, context, propertyBoardModel(), propertyBoard.at, propertyBoard.yaw, [0.2, 0.2]);
  place(scene, context, travellerVanModel(), van.at, van.yaw, [2, 6]);
}

function buildYardMouth(scene, { materials }) {
  const mouth = new THREE.Mesh(drapeArea(polygonGeometry(yardMouth, 0.055, 4)), materials.asphalt);
  mouth.receiveShadow = true;
  scene.add(mouth);
  const paving = new THREE.Mesh(drapeArea(polygonGeometry(shopPaving, 0.07, 4)), materials.paver);
  paving.receiveShadow = true;
  scene.add(paving);
  const kerbStone = new THREE.Mesh(drape(sweep(resample(kerb, 3), beam(0.28, -0.1, 0.24))), paint(0x5c5a4d, { roughness: 1 }));
  kerbStone.receiveShadow = true;
  scene.add(kerbStone);
}

export function buildRoadside(scene, context) {
  buildPoles(scene, context);
  buildOldWall(scene, context);
  buildGreenery(scene, context);
  buildParapets(scene, context);
  buildStripedGuard(scene, context);
  buildNoticeBoard(scene, context);
  buildBanner(scene, context);
  buildShopsAndYard(scene, context);
  buildYardMouth(scene, context);
}

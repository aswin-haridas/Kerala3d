import * as THREE from 'three';
import { heightAt } from '../world/mapData.js';
import { localFrame } from '../render/batch.js';
import { createBatch } from '../world/onGround.js';
import { addMerged } from '../geometry/shapes.js';
import { createSignTexture } from '../render/textures.js';
import { roadClearance } from './roads.js';

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);

const JUNCTION = { x: 2108.9, z: -3171.3 };

function addBoard(scene, animatables, culler, { title, sub, bg, fg, accent, x, y, z, yaw, width, height, twoSided = false }) {
  const map = createSignTexture({ bg, fg, accent, title, sub, w: Math.max(512, title.length * 44), h: 192 });
  const mat = new THREE.MeshStandardMaterial({
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: animatables.signGlow ?? 0.25,
    roughness: 0.45,
  });
  animatables.signMats.add(mat);
  (twoSided ? [0, Math.PI] : [0]).forEach((turn) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw + turn;
    scene.add(mesh);
    culler.add(mesh, x, z, 0, 480);
  });
}

function placer(batches, cx, base, cz, yaw) {
  const at = localFrame(cx, cz, yaw);
  return (key, across, y, along, w, h, d, color = 0xffffff, extraYaw = 0) => {
    const [px, pz] = at(across, along);
    batches[key].place(px, base + y, pz, w, h, d, yaw + extraYaw, color);
    return [px, pz];
  };
}

function hipRoof(cx, baseY, cz, width, depth, rise, yaw, color) {
  const w = width / 2;
  const d = depth / 2;
  const alongWidth = width >= depth;
  const inset = Math.min(w, d) * 0.9;
  const ridge = alongWidth ? [[-w + inset, 0], [w - inset, 0]] : [[0, -d + inset], [0, d - inset]];
  const c = { a: [-w, 0, -d], b: [w, 0, -d], c: [w, 0, d], e: [-w, 0, d] };
  const [p, q] = ridge.map(([rx, rz]) => [rx, rise, rz]);
  const faces = alongWidth
    ? [[c.e, c.c, q, p], [c.b, c.a, p, q], [c.a, c.e, p], [c.c, c.b, q]]
    : [[c.a, c.e, q, p], [c.c, c.b, p, q], [c.b, c.a, p], [c.e, c.c, q]];
  const pos = [];
  const uvs = [];
  faces.forEach((face) => {
    const [o, e] = face;
    const len = Math.hypot(e[0] - o[0], e[2] - o[2]) || 1;
    const ux = (e[0] - o[0]) / len;
    const uz = (e[2] - o[2]) / len;
    (face.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]).forEach((i) => {
      const [px, py, pz] = face[i];
      const run = (px - o[0]) * ux + (pz - o[2]) * uz;
      const out = Math.hypot(px - o[0] - ux * run, pz - o[2] - uz * run);
      pos.push(px, py, pz);
      uvs.push(run / 2.6, Math.hypot(out, py) / 2.6);
    });
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const tint = new THREE.Color(color).toArray();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(pos.map((_, i) => tint[i % 3]), 3));
  geo.rotateY(yaw).translate(cx, baseY, cz);
  geo.computeVertexNormals();
  return geo;
}

function buildHpStationEast(scene, ctx, b) {
  const { animatables, culler, colliders } = ctx;
  const cx = 2131.5;
  const cz = -3184.0;
  const yaw = -0.34;
  const base = heightAt(cx, cz);
  const put = placer(b, cx, base, cz, yaw);
  const at = localFrame(cx, cz, yaw);

  // Paved forecourt apron (normal/depth mapped paver)
  put('paver', 0, 0.08, 0, 22, 0.16, 17, 0xd8d3c9);

  // Blue & red HP canopy
  put('paint', 0, 5.2, 1.0, 17.5, 0.72, 11.2, 0x0d3b8e);
  put('paint', 0, 5.62, 1.0, 17.7, 0.28, 11.4, 0xd62828);
  put('paint', 0, 4.82, 1.0, 17.1, 0.12, 10.8, 0xf4f5f7);

  // Canopy fascia signs
  [-1, 1].forEach((side) => {
    const [sx, sz] = at(0, 1.0 + side * 5.72);
    addBoard(scene, animatables, culler, {
      title: 'HP  HINDUSTAN PETROLEUM',
      sub: 'പമ്പ് ജംഗ്ഷൻ · PUMP JUNCTION',
      bg: '#0d3b8e',
      fg: '#ffffff',
      accent: '#ff4d4d',
      x: sx,
      y: base + 5.25,
      z: sz,
      yaw: yaw + (side > 0 ? 0 : Math.PI),
      width: 12.6,
      height: 1.05,
    });
  });

  // 4 steel canopy columns + underside lights
  [-5.6, 5.6].forEach((ax) => [-2.8, 4.8].forEach((az) => {
    put('metal', ax, 2.45, az, 0.42, 4.9, 0.42, 0xe9eef2);
    put('paint', ax, 0.5, az, 0.54, 1.0, 0.54, 0xd62828);
    const [px, pz] = at(ax, az);
    if (roadClearance(px, pz) > 1.2) colliders.add({ x: px, z: pz, hw: 0.3, hd: 0.3, r: yaw });
  }));
  [-5, -1.7, 1.7, 5].forEach((ax) => [-1.8, 3.6].forEach((az) => {
    put('lamp', ax, 4.74, az, 0.9, 0.08, 0.9, 0xffffff);
  }));

  // 2 fuel dispenser islands with 4 red/blue pumps
  [-3.8, 3.8].forEach((ax) => {
    put('concrete', ax, 0.19, 1.0, 2.2, 0.24, 5.6, 0xcac6bc);
    [-1.4, 1.4].forEach((az) => {
      put('paint', ax, 0.95, 1.0 + az, 0.62, 1.32, 0.85, 0xf2f4f7);
      put('paint', ax, 1.42, 1.0 + az, 0.66, 0.38, 0.9, 0x0d3b8e);
      put('paint', ax, 0.56, 1.0 + az, 0.66, 0.45, 0.88, 0xd62828);
      put('glass', ax, 1.05, 1.0 + az + 0.44, 0.44, 0.26, 0.06, 0x16242b);
      put('metal', ax, 0.45, 1.0 + az + (az > 0 ? 0.95 : -0.95), 0.14, 0.72, 0.14, 0xf2c94c);
    });
    const [ix, iz] = at(ax, 1.0);
    if (roadClearance(ix, iz) > 1.2) colliders.add({ x: ix, z: iz, hw: 0.85, hd: 2.5, r: yaw });
  });

  // Back office & lubricant store
  put('plaster', 0, 2.0, -5.8, 12.4, 4.0, 4.6, 0xf4f0e6);
  put('paint', 0, 3.7, -5.8, 12.7, 0.55, 4.9, 0x0d3b8e);
  put('glass', -2.2, 1.5, -3.45, 3.4, 2.2, 0.14, 0x355364);
  put('glass', 2.4, 1.5, -3.45, 2.8, 2.2, 0.14, 0x2f4b5c);
  put('metal', 5.2, 2.8, -3.42, 0.85, 0.55, 0.35, 0xdedfda);
  const [ox, oz] = at(0, -5.8);
  colliders.add({ x: ox, z: oz, hw: 6.2, hd: 2.3, r: yaw });

  // Tall HP price monolith pylon on the corner
  const [mx, mz] = put('paint', -8.8, 3.8, 6.2, 1.6, 7.6, 0.55, 0x0d3b8e);
  put('paint', -8.8, 7.4, 6.2, 1.66, 0.7, 0.6, 0xd62828);
  addBoard(scene, animatables, culler, {
    title: 'HP',
    sub: 'PETROL · DIESEL',
    bg: '#d62828',
    fg: '#ffffff',
    accent: '#ffd34d',
    x: mx,
    y: base + 6.4,
    z: mz + 0.31,
    yaw,
    width: 1.5,
    height: 1.8,
    twoSided: true,
  });
  if (roadClearance(mx, mz) > 1.2) colliders.add({ x: mx, z: mz, hw: 0.85, hd: 0.4, r: yaw });
}

function buildHpStationWest(scene, ctx, b) {
  const { animatables, culler, colliders } = ctx;
  const cx = 2088.0;
  const cz = -3194.5;
  const yaw = 0.2;
  const base = heightAt(cx, cz);
  const put = placer(b, cx, base, cz, yaw);
  const at = localFrame(cx, cz, yaw);

  put('paver', 0, 0.08, 0, 14, 0.16, 11, 0xd5d0c6);
  put('paint', 0, 4.4, 0, 11.4, 0.6, 7.6, 0x0d3b8e);
  put('paint', 0, 4.75, 0, 11.6, 0.24, 7.8, 0xd62828);
  [-3.8, 3.8].forEach((ax) => [-2.1, 2.1].forEach((az) => {
    put('metal', ax, 2.1, az, 0.32, 4.2, 0.32, 0xe9eef2);
  }));
  [-2.6, 2.6].forEach((ax) => {
    put('paint', ax, 0.9, 0, 0.56, 1.25, 0.8, 0xf2f4f7);
    put('paint', ax, 1.35, 0, 0.6, 0.35, 0.84, 0xd62828);
  });
  put('lamp', -2.5, 4.05, 0, 0.7, 0.08, 0.7, 0xffffff);
  put('lamp', 2.5, 4.05, 0, 0.7, 0.08, 0.7, 0xffffff);
  const [sx, sz] = at(0, 3.9);
  addBoard(scene, animatables, culler, {
    title: 'HP FUEL',
    sub: 'AIR · NITROGEN',
    bg: '#0d3b8e',
    fg: '#ffffff',
    accent: '#ff4d4d',
    x: sx,
    y: base + 4.45,
    z: sz,
    yaw,
    width: 6.2,
    height: 0.75,
  });
  const [px, pz] = at(0, -1.6);
  if (roadClearance(px, pz) > 1.8) colliders.add({ x: px, z: pz, hw: 4.5, hd: 2.2, r: yaw });
}

function zebraTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = 'rgba(242, 240, 232, 0.9)';
  for (let x = 8; x < 248; x += 36) ctx.fillRect(x, 8, 20, 112);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildJunctionSignals(scene, ctx, b) {
  const { animatables, culler } = ctx;
  const base = heightAt(JUNCTION.x, JUNCTION.z);
  const zebraMat = new THREE.MeshStandardMaterial({
    map: zebraTexture(),
    transparent: true,
    depthWrite: false,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -20,
  });
  const zebraGeo = new THREE.PlaneGeometry(7.6, 2.8).rotateX(-Math.PI / 2);

  const legs = [
    { x: 2098.0, z: -3170.5, yaw: Math.PI / 2 },
    { x: 2108.5, z: -3184.5, yaw: 0.04 },
    { x: 2121.0, z: -3165.5, yaw: 1.15 },
  ];
  legs.forEach((leg) => {
    const mesh = new THREE.Mesh(zebraGeo, zebraMat);
    mesh.position.set(leg.x, heightAt(leg.x, leg.z) + 0.11, leg.z);
    mesh.rotation.y = leg.yaw;
    scene.add(mesh);
    culler.add(mesh, leg.x, leg.z, 0, 320);
  });

  // 2 signal poles perched off the road edge
  [
    { x: 2100.5, z: -3179.0, yaw: 0.25 },
    { x: 2117.5, z: -3160.2, yaw: -2.4 },
  ].forEach(({ x, z, yaw }) => {
    if (roadClearance(x, z) < 0.7) return;
    const py = heightAt(x, z);
    const put = placer(b, x, py, z, yaw);
    put('cyl', 0, 2.9, 0, 0.16, 5.8, 0.16, 0x3b4248);
    put('metal', 0, 5.2, 0.18, 0.36, 1.08, 0.26, 0x1e2226);
    put('lamp', 0, 5.52, 0.32, 0.22, 0.22, 0.06, 0xff3b30);
    put('lamp', 0, 5.2, 0.32, 0.22, 0.22, 0.06, 0xffcc00);
    put('lamp', 0, 4.88, 0.32, 0.22, 0.22, 0.06, 0x34c759);
  });

  // Green Kerala highway direction sign
  const [gx, gz] = [2119.5, -3177.2];
  if (roadClearance(gx, gz) > 0.6) {
    const gy = heightAt(gx, gz);
    const put = placer(b, gx, gy, gz, -0.35);
    put('cyl', -1.2, 2.0, 0, 0.11, 4.0, 0.11, 0x7e878e);
    put('cyl', 1.2, 2.0, 0, 0.11, 4.0, 0.11, 0x7e878e);
    addBoard(scene, animatables, culler, {
      title: '<- RAILWAY STN  |  BYPASS ^  |  PERUMBAVOOR ->',
      sub: 'പമ്പ് ജംഗ്ഷൻ · PUMP JUNCTION, ALUVA',
      bg: '#135e3b',
      fg: '#ffffff',
      accent: '#f5c518',
      x: gx,
      y: gy + 3.65,
      z: gz,
      yaw: -0.35,
      width: 4.8,
      height: 1.35,
      twoSided: true,
    });
  }

  // Roadside street lamps around Pump Junction
  [
    [2078, -3175], [2098, -3210], [2138, -3168], [2154, -3146], [2102, -3158],
  ].forEach(([lx, lz]) => {
    if (roadClearance(lx, lz) < 0.7) return;
    const ly = heightAt(lx, lz);
    const put = placer(b, lx, ly, lz, 0);
    put('cyl', 0, 3.8, 0, 0.16, 7.6, 0.16, 0x455a64);
    put('metal', 0, 7.55, 0.6, 0.1, 0.1, 1.2, 0x455a64);
    put('lamp', 0, 7.45, 1.15, 0.42, 0.1, 0.24, 0xfff0b2);
  });
  void base;
}

function buildBusShelter(scene, ctx, b) {
  const { animatables, culler, colliders } = ctx;
  const cx = 2168.5;
  const cz = -3158.0;
  const yaw = -0.38;
  const base = heightAt(cx, cz);
  const put = placer(b, cx, base, cz, yaw);

  put('concrete', 0, 0.1, 0, 6.4, 0.2, 2.4, 0xbfb9ae);
  [-2.8, 0, 2.8].forEach((ax) => put('metal', ax, 1.45, -0.9, 0.12, 2.7, 0.12, 0x3b6e8c));
  put('paint', 0, 1.25, -0.98, 5.8, 1.6, 0.1, 0x1e4e6e);
  put('paint', 0, 2.82, 0.05, 6.6, 0.18, 2.8, 0x2b7a9e);
  put('metal', 0, 0.56, -0.4, 4.8, 0.08, 0.55, 0xcad2d6);
  addBoard(scene, animatables, culler, {
    title: 'PUMP JUNCTION',
    sub: 'പമ്പ് ജംങ്ഷൻ · BUS STOP',
    bg: '#135e3b',
    fg: '#ffffff',
    accent: '#ffd34d',
    x: cx,
    y: base + 2.45,
    z: cz + 0.35,
    yaw,
    width: 3.4,
    height: 0.65,
    twoSided: true,
  });
  if (roadClearance(cx, cz) > 1.2) colliders.add({ x: cx, z: cz, hw: 3.2, hd: 1.2, r: yaw });
}

function buildFurnitureArcade(scene, ctx, b) {
  const { animatables, culler, colliders } = ctx;
  const cx = 2145.5;
  const cz = -3228.0;
  const yaw = -Math.PI / 2 - 0.08;
  const base = heightAt(cx, cz);
  const put = placer(b, cx, base, cz, yaw);
  const at = localFrame(cx, cz, yaw);

  put('plaster', 0, 5.4, 0, 42, 10.8, 12.5, 0xf2ebda);
  [3.6, 7.2, 10.8].forEach((y) => put('concrete', 0, y, 0.35, 42.6, 0.28, 13.2, 0xd8cbb2));
  for (let i = -16; i <= 16; i += 8) {
    put('glass', i, 1.8, 6.32, 6.6, 2.9, 0.14, 0x304a59);
    put('glass', i, 5.3, 6.32, 5.8, 1.8, 0.14, 0x385869);
    put('glass', i, 8.9, 6.32, 5.8, 1.8, 0.14, 0x324e5d);
    put('paint', i, 3.35, 6.85, 7.4, 0.18, 1.4, 0xa8452f);
  }
  put('concrete', 0, 11.4, 0, 42.6, 0.9, 13.0, 0xefe8d6);

  const shops = [
    { along: -15, title: 'PRIYADARSINI FURNITURES', sub: 'പ്രിയദർശിനി ഫർണിച്ചേഴ്സ്', bg: '#7a1c1c', accent: '#ffd34d' },
    { along: -5, title: 'NEW TIP TOP FURNITURES', sub: 'ടിപ്പ് ടോപ്പ് ഫർണിച്ചേഴ്സ്', bg: '#0f4c81', accent: '#ffffff' },
    { along: 5, title: 'JOSE FURNITURES', sub: 'ജോസ് ഫർണിച്ചേഴ്സ്', bg: '#14532d', accent: '#fde047' },
    { along: 15, title: 'ROYAL FOOD COURT', sub: 'റോയൽ ഫുഡ് കോർട്ട് · 24H', bg: '#92400e', accent: '#fde047' },
  ];
  shops.forEach((shop) => {
    const [sx, sz] = at(shop.along, 6.55);
    addBoard(scene, animatables, culler, {
      title: shop.title,
      sub: shop.sub,
      bg: shop.bg,
      fg: '#ffffff',
      accent: shop.accent,
      x: sx,
      y: base + 4.15,
      z: sz,
      yaw,
      width: 7.4,
      height: 1.1,
    });
  });

  const [bx, bz] = at(0, 0);
  colliders.add({ x: bx, z: bz, hw: 21, hd: 6.3, r: yaw });
}

function buildMathaTheatre(scene, ctx, b) {
  const { animatables, culler, colliders } = ctx;
  const cx = 2176.5;
  const cz = -3098.0;
  const yaw = -0.35;
  const base = heightAt(cx, cz);
  const put = placer(b, cx, base, cz, yaw);
  const at = localFrame(cx, cz, yaw);

  put('plaster', 0, 5.8, 0, 26, 11.6, 32, 0xe8e0d0);
  put('paint', 0, 10.6, 16.2, 26.6, 1.8, 0.7, 0x9b1c1c);
  put('paint', 0, 4.1, 17.6, 18.0, 0.5, 4.0, 0x1f2937);
  put('glass', 0, 1.8, 16.1, 11.0, 3.0, 0.16, 0x263845);
  [-7.5, 7.5].forEach((ax) => put('lamp', ax, 3.85, 18.4, 1.6, 0.14, 0.8, 0xffe4a0));
  [-4.5, 4.5].forEach((ax) => {
    const [px, pz] = at(ax, 16.2);
    addBoard(scene, animatables, culler, {
      title: 'NOW SHOWING',
      sub: 'MALAYALAM · 3D',
      bg: '#111827',
      fg: '#fde047',
      accent: '#ef4444',
      x: px,
      y: base + 2.2,
      z: pz,
      yaw,
      width: 2.2,
      height: 2.8,
    });
  });
  const [sx, sz] = at(0, 16.65);
  addBoard(scene, animatables, culler, {
    title: 'MATHA MADHURYA THEATRE',
    sub: 'മാതാ മധുര്യ തിയേറ്റർ · ALUVA',
    bg: '#7f1d1d',
    fg: '#ffffff',
    accent: '#fde047',
    x: sx,
    y: base + 10.6,
    z: sz,
    yaw,
    width: 18,
    height: 1.5,
  });
  colliders.add({ x: cx, z: cz, hw: 13, hd: 16, r: yaw });
}

function buildMunicipality(scene, ctx, b, roofs) {
  const { animatables, culler, colliders } = ctx;
  const cx = 2127.0;
  const cz = -3292.0;
  const yaw = 0.08;
  const base = heightAt(cx, cz);
  const put = placer(b, cx, base, cz, yaw);
  const at = localFrame(cx, cz, yaw);

  put('plaster', 0, 4.4, 0, 22, 8.8, 16, 0xf6f3ea);
  put('concrete', 0, 4.5, 0, 22.8, 0.35, 16.8, 0xd9cbb2);
  put('plaster', 0, 2.2, 9.6, 8.0, 4.4, 3.6, 0xf6f3ea);
  [-3.2, 3.2].forEach((ax) => put('cyl', ax, 2.1, 11.2, 0.48, 4.2, 0.48, 0xffffff));
  for (let ax = -8; ax <= 8; ax += 4) {
    put('glass', ax, 2.1, 8.08, 1.8, 2.0, 0.14, 0x355364);
    put('glass', ax, 6.4, 8.08, 1.8, 2.0, 0.14, 0x355364);
  }
  roofs.push(hipRoof(cx, base + 8.8, cz, 23.8, 17.8, 2.8, yaw, 0xa04a34));
  const [sx, sz] = at(0, 11.5);
  addBoard(scene, animatables, culler, {
    title: 'ALUVA MUNICIPALITY',
    sub: 'ആലുവ നഗരസഭ',
    bg: '#1e3a5f',
    fg: '#ffffff',
    accent: '#f5c518',
    x: sx,
    y: base + 4.3,
    z: sz,
    yaw,
    width: 6.4,
    height: 1.0,
  });
  colliders.add({ x: cx, z: cz, hw: 11, hd: 8.2, r: yaw });
}

function buildCsiChurch(scene, ctx, b, roofs) {
  const { colliders } = ctx;
  const cx = 2252.9;
  const cz = -3180.5;
  const yaw = -Math.PI / 2;
  const base = heightAt(cx, cz);
  const put = placer(b, cx, base, cz, yaw);

  put('plaster', 0, 4.6, 0, 13.5, 9.2, 30, 0xf8f6ef);
  roofs.push(hipRoof(cx, base + 9.2, cz, 15.0, 31.5, 3.6, yaw, 0x9b4530));
  put('plaster', 0, 8.2, 16.0, 4.8, 16.4, 4.8, 0xfbfaf5);
  put('concrete', 0, 16.5, 16.0, 5.4, 0.4, 5.4, 0xd4c29a);
  put('paint', 0, 18.8, 16.0, 0.28, 3.8, 0.28, 0xffffff);
  put('paint', 0, 19.6, 16.0, 2.0, 0.28, 0.28, 0xffffff);
  for (let az = -10; az <= 10; az += 5) [-6.8, 6.8].forEach((ax) => {
    put('glass', ax, 4.5, az, 0.16, 4.2, 1.3, 0x3b5c78);
  });
  colliders.add({ x: cx, z: cz, hw: 7, hd: 15.5, r: yaw });
}

export function buildPumpJunction(scene, context) {
  const { culler, materials } = context;
  const b = {
    plaster: createBatch(unitBox, materials.plaster, { castShadow: true, far: 950 }),
    concrete: createBatch(unitBox, materials.concrete, { castShadow: true, far: 950 }),
    paver: createBatch(unitBox, materials.paver, { receiveShadow: true, far: 650 }),
    paint: createBatch(unitBox, materials.paint, { castShadow: true, far: 950 }),
    metal: createBatch(unitBox, materials.metal, { castShadow: true, far: 700 }),
    glass: createBatch(unitBox, materials.glass, { far: 700 }),
    lamp: createBatch(unitBox, materials.lampGlow, { far: 600 }),
    cyl: createBatch(unitCyl, materials.metal, { castShadow: true, far: 700 }),
  };
  const roofs = [];

  buildHpStationEast(scene, context, b);
  buildHpStationWest(scene, context, b);
  buildJunctionSignals(scene, context, b);
  buildBusShelter(scene, context, b);
  buildFurnitureArcade(scene, context, b);
  buildMathaTheatre(scene, context, b);
  buildMunicipality(scene, context, b, roofs);
  buildCsiChurch(scene, context, b, roofs);

  Object.values(b).forEach((batch) => batch.build(scene, culler));
  if (roofs.length) {
    const mesh = addMerged(scene, roofs, materials.roofs.tile, { castShadow: true });
    if (mesh) culler.add(mesh, JUNCTION.x, JUNCTION.z, 0, 1200);
  }
}

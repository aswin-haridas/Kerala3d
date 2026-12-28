import * as THREE from 'three';
import { createRandom } from '../shapes.js';
import { box, paint } from './junction.js';
import { createTexture } from './materials.js';

const FONT = '-apple-system, BlinkMacSystemFont, sans-serif';
const MIRRORED = [-1, 1];

function addMesh(group, geometry, material, position, rotation = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  group.add(mesh);
  return mesh;
}

function corrugatedSheet([w, h], pitch, depth) {
  const columns = Math.round(w / pitch) * 4;
  const geometry = new THREE.PlaneGeometry(w, h, columns, 1);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    if ((i % (columns + 1)) % 4 > 1) position.setZ(i, -depth);
  }
  return geometry;
}

const sheetSteel = (options) => new THREE.MeshStandardMaterial({
  roughness: 0.8, metalness: 0.15, flatShading: true, side: THREE.DoubleSide, ...options,
});

const rustyBlueTexture = () => createTexture(512, 256, (ctx, random) => {
  ctx.scale(0.5, 0.5);
  ctx.fillStyle = '#5b7c93';
  ctx.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 260; i++) {
    const fromTop = random() < 0.65;
    const length = 40 + random() ** 2 * 400;
    const top = fromTop ? 0 : 512 - length;
    const streak = ctx.createLinearGradient(0, top, 0, top + length);
    const rust = `${105 + random() * 45}, ${58 + random() * 22}, ${34 + random() * 14}`;
    streak.addColorStop(fromTop ? 0 : 1, `rgba(${rust}, 0.75)`);
    streak.addColorStop(fromTop ? 1 : 0, `rgba(${rust}, 0)`);
    ctx.fillStyle = streak;
    ctx.fillRect(random() * 1024, top, 3 + random() * 22, length);
  }
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(178, 196, 204, ${random() * 0.2})`;
    ctx.fillRect(random() * 1024, random() * 512, 4 + random() * 26, 20 + random() * 120);
  }
});

export function containerModel() {
  const group = new THREE.Group();
  const walls = sheetSteel({ map: rustyBlueTexture() });
  const shutter = sheetSteel({ color: 0x86604a });
  const [rust, block, dark] = [0x7a4a32, 0x8f8c84, 0x15181a].map((color) => paint(color));
  const [floor, height, middle] = [0.6, 2.6, 1.9];

  for (const side of MIRRORED) {
    const facing = side > 0 ? 0 : Math.PI;
    addMesh(group, corrugatedSheet([5.9, 2.4], 0.28, 0.05), walls, [0, middle, side * 1.19], [0, facing, 0]);
    addMesh(group, corrugatedSheet([2.3, 2.4], 0.28, 0.05), walls, [side * 3, middle, 0], [0, side * Math.PI / 2, 0]);
    for (const y of [floor + 0.07, floor + height - 0.07]) {
      box(group, rust, [6.06, 0.14, 0.12], [0, y, side * 1.16]);
      box(group, rust, [0.12, 0.14, 2.2], [side * 2.97, y, 0]);
    }
    for (const end of MIRRORED) {
      box(group, rust, [0.14, height, 0.14], [end * 2.96, middle, side * 1.15]);
      box(group, block, [0.5, floor, 0.5], [end * 2.6, floor / 2, side * 0.9]);
    }
    box(group, block, [0.5, floor, 0.5], [0, floor / 2, side * 0.9]);
  }
  box(group, rust, [5.9, 0.06, 2.3], [0, floor + height - 0.06, 0]);
  box(group, rust, [5.9, 0.06, 2.3], [0, floor + 0.05, 0]);

  addMesh(group, corrugatedSheet([0.9, 1], 0.1, 0.02), shutter, [-0.5, 1.6, 1.23], [0, 0, Math.PI / 2]);
  for (const side of MIRRORED) {
    box(group, rust, [0.06, 1, 0.07], [-0.5 + side * 0.53, 1.6, 1.2]);
    box(group, rust, [1.12, 0.06, 0.07], [-0.5, 1.6 + side * 0.48, 1.2]);
  }
  box(group, dark, [0.5, 0.4, 0.04], [2.1, 2.35, 1.19]);
  box(group, rust, [0.66, 0.05, 0.16], [2.1, 2.59, 1.25], [0.25, 0, 0]);
  return group;
}

export function yardGateModel() {
  const group = new THREE.Group();
  const concrete = paint(0xa39f95, { roughness: 0.95 });
  const sheet = sheetSteel({ color: 0x35444f });
  const frame = paint(0x2a363f, { metalness: 0.2 });
  const [leafLength, leafHeight, leafCentre] = [2.7, 2.1, -1.62];

  for (const side of MIRRORED) {
    const x = side * 2.9;
    box(group, concrete, [0.4, 2.5, 0.4], [x, 1.25, 0]);
    box(group, concrete, [0.5, 0.1, 0.5], [x, 2.55, 0]);
    addMesh(group, corrugatedSheet([leafLength, leafHeight], 0.18, 0.03), sheet, [x, 1.2, leafCentre], [0, -side * Math.PI / 2, 0]);
    for (const y of [0.17, 1.2, 2.23]) box(group, frame, [0.06, 0.06, leafLength], [x + side * 0.05, y, leafCentre]);
    for (const end of MIRRORED) box(group, frame, [0.07, 2.12, 0.07], [x, 1.2, leafCentre + end * leafLength / 2]);
    for (const y of [0.5, 1.9]) box(group, frame, [0.05, 0.12, 0.12], [x, y, -0.24]);
  }
  return group;
}

const teaShopTexture = () => createTexture(256, 480, (ctx) => {
  ctx.scale(0.5, 0.5);
  ctx.fillStyle = '#b3211f';
  ctx.fillRect(0, 0, 512, 960);
  ctx.fillStyle = '#1c4f9c';
  ctx.fillRect(0, 0, 512, 220);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 96px ${FONT}`;
  ctx.fillText('TEA SHOP', 256, 112, 460);
  ctx.font = `700 84px ${FONT}`;
  ['ചായ', 'കാപ്പി', 'കൂൾഡ്രിങ്ക്സ്', 'സ്നാക്സ്'].forEach((item, row) => ctx.fillText(item, 256, 320 + row * 172, 460));
});

function addHuskHeap(group, [centreX, centreZ]) {
  const random = createRandom(25);
  const husks = [0x7b5a3a, 0x5f4329, 0x6f7d3a].map((color) => paint(color, { roughness: 1 }));
  const geometry = new THREE.SphereGeometry(0.12, 8, 6);
  for (let i = 0; i < 25; i++) {
    const spread = Math.sqrt(random());
    const angle = random() * Math.PI * 2;
    const y = 0.09 + (1 - spread) * 0.32;
    const position = [centreX + Math.cos(angle) * spread * 0.55, y, centreZ + Math.sin(angle) * spread * 0.45];
    addMesh(group, geometry, husks[i % 3], position, [random() * 3, random() * 3, 0]).scale.set(1.25, 0.8, 1);
  }
}

export function teaShopBoardModel() {
  const group = new THREE.Group();
  const steel = paint(0x4a4f52);
  box(group, steel, [0.8, 1.5, 0.03], [0, 1.1, 0]);
  for (const side of MIRRORED) box(group, steel, [0.04, 1.85, 0.04], [side * 0.36, 0.925, -0.035]);
  addMesh(group, new THREE.PlaneGeometry(0.8, 1.5), new THREE.MeshStandardMaterial({ map: teaShopTexture(), roughness: 0.6 }), [0, 1.1, 0.018]);
  addHuskHeap(group, [1.05, 0]);
  return group;
}

const propertyTexture = () => createTexture(256, 144, (ctx) => {
  ctx.scale(0.5, 0.5);
  ctx.fillStyle = '#1d4a93';
  ctx.fillRect(0, 0, 512, 288);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 62px ${FONT}`;
  ['THIS PROPERTY', 'BELONGS TO', 'KMRL'].forEach((line, row) => ctx.fillText(line, 256, 60 + row * 84, 470));
});

export function propertyBoardModel() {
  const group = new THREE.Group();
  const steel = paint(0x80868a);
  box(group, steel, [0.07, 3, 0.07], [0, 1.5, -0.05]);
  box(group, steel, [1.1, 0.62, 0.03], [0, 2.45, 0]);
  addMesh(group, new THREE.PlaneGeometry(1.1, 0.62), new THREE.MeshStandardMaterial({ map: propertyTexture(), roughness: 0.6 }), [0, 2.45, 0.018]);
  box(group, paint(0xe8b81c), [1.1, 0.14, 0.035], [0, 2.84, 0]);
  return group;
}

function vanBodyGeometry(axles) {
  const [sill, axleHeight, archRadius] = [0.45, 0.36, 0.5];
  const archStart = Math.asin((sill - axleHeight) / archRadius);
  const profile = new THREE.Shape();
  profile.moveTo(-2.85, sill);
  for (const z of axles) profile.absarc(z, axleHeight, archRadius, Math.PI - archStart, archStart, true);
  for (const [z, y] of [[2.9, sill], [2.85, 1.15], [2.4, 1.4], [1.7, 2.48], [-2.85, 2.48]]) profile.lineTo(z, y);
  const geometry = new THREE.ExtrudeGeometry(profile, { depth: 1.88, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 1, curveSegments: 6 });
  return geometry.translate(0, 0, -0.94).rotateY(-Math.PI / 2);
}

export function travellerVanModel() {
  const group = new THREE.Group();
  const axles = [-1.65, 1.95];
  const white = paint(0xeceeec, { roughness: 0.4 });
  const glass = paint(0x161c21, { roughness: 0.15, metalness: 0.3 });
  const [rubber, trim, hub, lamp, tailLamp] = [0x1a1a1b, 0x2b2e30, 0xa9adb0, 0xf4f1e2, 0xa81e1a].map((color) => paint(color));
  const tyre = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 12);
  const rim = new THREE.CylinderGeometry(0.19, 0.19, 0.26, 8);

  addMesh(group, vanBodyGeometry(axles), white, [0, 0, 0]);
  box(group, trim, [1.5, 0.6, 5.4], [0, 0.6, 0]);
  box(group, white, [1, 0.08, 1.2], [0, 2.56, -0.6]);
  box(group, glass, [1.72, 1.12, 0.03], [0, 1.975, 2.1], [-Math.atan2(0.7, 1.08), 0, 0]);
  for (const side of MIRRORED) {
    for (let i = 0; i < 4; i++) box(group, glass, [0.03, 0.68, 0.88], [side * 0.99, 1.8, -2.24 + i * 0.94]);
    box(group, glass, [0.03, 0.6, 0.62], [side * 0.99, 1.76, 1.48]);
    box(group, trim, [0.02, 0.06, 4.9], [side * 0.99, 1.05, -0.2]);
    box(group, trim, [0.16, 0.26, 0.08], [side * 1.08, 1.6, 2.05]);
    box(group, lamp, [0.34, 0.2, 0.04], [side * 0.68, 0.98, 2.91]);
    box(group, tailLamp, [0.14, 0.34, 0.04], [side * 0.85, 1.05, -2.9]);
    for (const z of axles) {
      addMesh(group, tyre, rubber, [side * 0.88, 0.36, z], [0, 0, Math.PI / 2]);
      addMesh(group, rim, hub, [side * 0.88, 0.36, z], [0, 0, Math.PI / 2]);
    }
  }
  box(group, trim, [0.9, 0.18, 0.04], [0, 0.98, 2.91]);
  box(group, trim, [1.9, 0.22, 0.12], [0, 0.55, 2.95]);
  box(group, trim, [1.9, 0.18, 0.12], [0, 0.52, -2.92]);
  box(group, glass, [1.5, 0.62, 0.03], [0, 1.86, -2.9]);
  addMesh(group, tyre, rubber, [0.3, 1.1, -3], [Math.PI / 2, 0, 0]);
  addMesh(group, rim, hub, [0.3, 1.1, -3], [Math.PI / 2, 0, 0]);
  return group;
}

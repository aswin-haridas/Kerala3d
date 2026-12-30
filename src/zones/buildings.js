import * as THREE from 'three';
import { geo, heightAt, HIGHWAY, HOME, inPocket } from '../mapData.js';
import { createBatch, localFrame } from '../batch.js';
import { createGrid } from '../grid.js';
import { closestOnLine, frames, insidePolygon, resample } from '../polyline.js';
import { addMerged, hash } from '../shapes.js';
import { createSignTexture } from '../textures.js';
import { buildHeroHouse } from './heroHouse.js';
import { tileKey } from '../tiles.js';
import { lanesInTile, roadClearance } from './roads.js';

const FLOOR = 3.1;
const DETAIL_RANGE = 340;
const WALL_PAINTS = [0xf1ead8, 0xf5f3ec, 0xefe0b4, 0xe9d3bd, 0xd9e4d2, 0xe8c9c0, 0xcfdde6, 0xf0e7cf, 0xe3dccb, 0xdfe6c4, 0xf3d9a4, 0xd8cfe0];
const TRIMS = [0xffffff, 0xa8583a, 0x6f8a5a, 0xc98f4a, 0x8a5a4a, 0xf2efe6, 0x5f7f95];
const COMPOUND_WALLS = [0xe9e5da, 0x9a968a, 0xb5a48c, 0xefe9dc, 0x8f8d80, 0xd9b9ae, 0xc8c3b4, 0xa97f63];
const WOOD = 0x5b3a24;
const PANES = [0x11181b, 0x1b2529, 0x0d1214, 0x8d8370, 0x6d7f7c, 0x141c1f];
const SHOP_WORDS = [
  ['BAKERY', '& COOL BAR'], ['MEDICALS', ''], ['VEGETABLES', '& FRUITS'], ['TYRE WORKS', 'PUNCTURE · ALIGNMENT'],
  ['TEA SHOP', 'ചായക്കട'], ['ELECTRICALS', '& PLUMBING'], ['MOBILES', 'SALES · SERVICE'], ['TEXTILES', ''],
  ['FURNITURE', ''], ['AUTO SPARES', ''], ['HOTEL', 'ഹോട്ടൽ · MEALS READY'], ['STATIONERY', '& PHOTOSTAT'],
];
const SIGN_COLORS = [['#0f4c81', '#ffd34d'], ['#b91c1c', '#ffe08a'], ['#14532d', '#fde047'], ['#f5c518', '#b91c1c'], ['#1f2937', '#5eead4'], ['#ffffff', '#1d4ed8']];

const pick = (list, value) => list[Math.floor(value * list.length) % list.length];

const DEEPEST_BURIAL = 1;
function standOnLand(building) {
  const at = localFrame(building.x, building.z, building.yaw);
  const [w, d] = [building.width / 2, building.depth / 2];
  const corners = [[-w, -d], [w, -d], [w, d], [-w, d]].map((corner) => heightAt(...at(...corner)));
  const base = Math.max(heightAt(...at(0, d)), Math.max(...corners) - DEEPEST_BURIAL);
  return { ...building, base, foundation: base - Math.min(...corners) + 0.2 };
}

function facingRoad(building) {
  const turn = Math.round((building.f - building.r) / (Math.PI / 2));
  const sideways = Math.abs(turn) % 2 === 1;
  return standOnLand({
    ...building,
    yaw: building.r + turn * (Math.PI / 2),
    width: sideways ? building.d : building.w,
    depth: sideways ? building.w : building.d,
    seed: hash(building.x, building.z),
  });
}

const heroCentre = localFrame(HOME.x, HOME.z, HOME.yaw)(0, -(HOME.roadWidth / 2 + 6));
const daycareSpot = localFrame(HOME.x, HOME.z, HOME.yaw)(32, -12);

function selectBuildings(mapped) {
  const list = mapped
    .filter((b) => Math.hypot(b.x - heroCentre[0], b.z - heroCentre[1]) > 13 || b.name)
    .filter((b) => Math.hypot(b.x + 273.9, b.z - 473.9) > 6)
    .filter((b) => closestOnLine(b.x, b.z, HIGHWAY.centre).distance > HIGHWAY.halfWidth + Math.min(b.w, b.d) / 2)
    .filter((b) => b.w * b.d > 180 || roadClearance(b.x, b.z) > Math.min(b.w, b.d) / 2 - 0.6)
    .map(facingRoad);
  const daycare = list.find((b) => Math.hypot(b.x - daycareSpot[0], b.z - daycareSpot[1]) < 9);
  if (daycare) daycare.name = 'ABC Daycare & Play School';
  return list;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);
unitBox.userData.shared = true;
const unitCylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
unitCylinder.userData.shared = true;

function createKit(scene, { culler, materials }) {
  const batches = {
    walls: createBatch(unitBox, materials.plaster, { castShadow: true }),
    slabs: createBatch(unitBox, materials.plaster, { castShadow: true, far: 700 }),
    trim: createBatch(unitBox, materials.paint, { castShadow: true, far: DETAIL_RANGE }),
    glass: createBatch(unitBox, materials.glass, { far: DETAIL_RANGE }),
    steel: createBatch(unitBox, materials.metal, { castShadow: true, far: DETAIL_RANGE }),
    tanks: createBatch(unitCylinder, materials.paint, { castShadow: true, far: 600 }),
    columns: createBatch(unitCylinder, materials.plaster, { castShadow: true, far: DETAIL_RANGE }),
    pipes: createBatch(unitCylinder, materials.paint, { castShadow: true, far: 200 }),
    grills: createBatch(unitBox, materials.metal, { far: 130 }),
    compound: createBatch(unitBox, materials.oldWall, { castShadow: true, far: 420 }),
  };
  return {
    batches,
    roofs: { tile: [], sheet: [] },
    * build() {
      for (const batch of Object.values(batches)) yield* batch.steps(scene, culler);
      for (const kind of ['tile', 'sheet']) {
        addMerged(scene, this.roofs[kind], materials.roofs[kind], { castShadow: true })?.geometry.computeBoundingSphere();
        yield;
      }
    },
  };
}

function placer(batches, { x, z, yaw, base = heightAt(x, z) }) {
  const at = localFrame(x, z, yaw);
  return (batch, across, y, along, w, h, d, color) => {
    const [px, pz] = at(across, along);
    batches[batch].place(px, base + y, pz, w, h, d, yaw, color);
  };
}

function pitchedRoof({ x, z, yaw, base }, width, depth, eaves, rise, hipped, color) {
  const w = width / 2;
  const d = depth / 2;
  const alongWidth = width >= depth;
  const inset = hipped ? Math.min(w, d) * 0.95 : 0;
  const ridge = alongWidth ? [[-w + inset, 0], [w - inset, 0]] : [[0, -d + inset], [0, d - inset]];
  const corner = { a: [-w, 0, -d], b: [w, 0, -d], c: [w, 0, d], e: [-w, 0, d] };
  const [p, q] = ridge.map(([rx, rz]) => [rx, rise, rz]);
  const faces = alongWidth
    ? [[corner.e, corner.c, q, p], [corner.b, corner.a, p, q], [corner.a, corner.e, p], [corner.c, corner.b, q]]
    : [[corner.a, corner.e, q, p], [corner.c, corner.b, p, q], [corner.b, corner.a, p], [corner.e, corner.c, q]];
  const scale = hipped ? 3.2 : 1.6;
  const positions = [];
  const uvs = [];
  faces.forEach((face) => {
    const [origin, end] = face;
    const length = Math.hypot(end[0] - origin[0], end[2] - origin[2]);
    const ux = (end[0] - origin[0]) / length;
    const uz = (end[2] - origin[2]) / length;
    const triangles = face.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2];
    triangles.forEach((i) => {
      const [px, py, pz] = face[i];
      const run = (px - origin[0]) * ux + (pz - origin[2]) * uz;
      const outward = Math.hypot(px - origin[0] - ux * run, pz - origin[2] - uz * run);
      positions.push(px, py, pz);
      uvs.push(run / scale, Math.hypot(outward, py) / scale);
    });
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const tint = new THREE.Color(color);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(positions.map((_, i) => tint.toArray()[i % 3]), 3));
  geometry.rotateY(yaw).translate(x, base + eaves, z);
  geometry.computeVertexNormals();
  return geometry;
}

function addWindow(put, side, offset, y, span, { width, depth }, trim) {
  const front = side === 'front' || side === 'back';
  const sign = side === 'front' || side === 'right' ? 1 : -1;
  const reach = sign * ((front ? depth : width) / 2);
  const place = (batch, out, dy, w, h, thick, color) => (front
    ? put(batch, offset, y + dy, reach + sign * out, w, h, thick, color)
    : put(batch, reach + sign * out, y + dy, offset, thick, h, w, color));
  place('trim', 0.02, 0, span + 0.16, 1.36, 0.12, trim);
  place('glass', 0.05, 0, span, 1.2, 0.12, pick(PANES, hash(offset + reach, y)));
  [-0.25, 0.25].forEach((rise) => place('grills', 0.12, rise, span, 0.025, 0.025, 0x3b3f42));
  for (let bar = -1; bar <= 1; bar++) place('trim', 0.09, 0, 0.05, 1.2, 0.08, trim);
  place('trim', 0.27, 0.82, span + 0.5, 0.09, 0.6, 0xe9e6dd);
}

function addWindows(put, house, floors, trim) {
  const frontCount = Math.max(2, Math.floor(house.width / 3.4));
  const sideCount = Math.max(1, Math.floor(house.depth / 4));
  for (let floor = 0; floor < floors; floor++) {
    const y = 0.45 + floor * FLOOR + 1.75;
    for (let i = 0; i < frontCount; i++) {
      const offset = ((i + 0.5) / frontCount - 0.5) * house.width;
      if (floor > 0 || i !== house.doorSlot) addWindow(put, 'front', offset, y, 1.5, house, trim);
      if (i % 2 === 0) addWindow(put, 'back', offset, y, 1.2, house, trim);
    }
    for (let i = 0; i < sideCount; i++) {
      const offset = ((i + 0.5) / sideCount - 0.5) * house.depth;
      addWindow(put, 'left', offset, y, 1.1, house, trim);
      addWindow(put, 'right', offset, y, 1.1, house, trim);
    }
  }
}

function addPorch(put, house, floors, trim, doorAcross) {
  const front = house.depth / 2;
  const span = Math.min(house.width * 0.55, 4.6);
  put('trim', doorAcross, 1.5, front + 0.04, 1.15, 2.15, 0.12, WOOD);
  if (roadClearance(...localFrame(house.x, house.z, house.yaw)(doorAcross, front + 2.7)) < 0.6) return;
  put('slabs', doorAcross, 0.24, front + 1.1, span, 0.42, 2.2, 0xa56a52);
  put('slabs', doorAcross, 0.1, front + 2.4, span * 0.6, 0.2, 0.6, 0xa56a52);
  put('slabs', doorAcross, FLOOR + 0.35, front + 1.15, span + 0.4, 0.2, 2.5, 0xf3f0e8);
  [-1, 1].forEach((side) => put('columns', doorAcross + side * (span / 2 - 0.2), 1.85, front + 2, 0.3, 2.9, 0.3, 0xf6f4ee));
  [-0.28, 0.28].forEach((side) => [0.95, 2.02].forEach((y) => put('trim', doorAcross + side, y, front + 0.11, 0.42, 0.86, 0.04, 0x4a2e1c)));
  if (floors < 2) return;
  put('steel', doorAcross, FLOOR + 1.35, front + 2.25, span + 0.2, 0.06, 0.06, 0xc9ced1);
  for (let i = 0; i <= 8; i++) put('steel', doorAcross + (i / 8 - 0.5) * (span + 0.1), FLOOR + 0.9, front + 2.25, 0.05, 0.95, 0.05, 0xc9ced1);
}

function addFittings(put, { width, depth, seed }, top, trim) {
  const front = depth / 2 + 0.07;
  const side = seed > 0.5 ? 1 : -1;
  put('pipes', side * (width / 2 - 0.25), top / 2, front, 0.1, top, 0.1, 0xb9b4a8);
  put('pipes', -side * (width / 2 + 0.07), top / 2, -depth * 0.3, 0.1, top, 0.1, 0xb9b4a8);
  put('trim', side * (width / 2 - 0.7), 1.75, front, 0.34, 0.46, 0.14, 0x6f7478);
  put('pipes', side * (width / 2 - 0.7), (top + 1.9) / 2, front, 0.035, top - 1.9, 0.035, 0x2c2e30);
  if (seed < 0.35) return;
  put('trim', side * (width / 2 + 0.24), top - 1.1, depth * 0.12, 0.36, 0.6, 0.86, 0xdedfda);
  put('grills', side * (width / 2 + 0.43), top - 1.1, depth * 0.12, 0.03, 0.46, 0.46, 0x2b2e30);
  put('slabs', 0, 0.62, 0, width + 0.05, 0.36, depth + 0.05, trim);
}

function addEaves(put, { width, depth }, base, rise, hipped, color) {
  const [w, d] = [width + 1.7, depth + 1.7];
  [-1, 1].forEach((side) => {
    put('trim', 0, base - 0.06, side * (d / 2), w, 0.2, 0.07, color);
    put('trim', side * (w / 2), base - 0.06, 0, 0.07, 0.2, d, color);
  });
  const ridge = Math.max(0.5, Math.abs(w - d) + (hipped ? Math.min(w, d) * 0.05 : Math.min(w, d)));
  if (w >= d) put('trim', 0, base + rise, 0, ridge, 0.16, 0.3, color);
  else put('trim', 0, base + rise, 0, 0.3, 0.16, ridge, color);
}

function addFlatRoof(put, house, top, trim, roofs, seed) {
  const { width, depth } = house;
  put('slabs', 0, top + 0.08, 0, width + 0.9, 0.16, depth + 0.9, 0xa9a598);
  [[0, depth / 2, width, 0.14], [0, -depth / 2, width, 0.14], [width / 2, 0, 0.14, depth], [-width / 2, 0, 0.14, depth]]
    .forEach(([across, along, w, d]) => put('slabs', across, top + 0.55, along, w + 0.1, 0.8, d + 0.1, trim));
  [-1, 1].forEach((side) => {
    put('slabs', 0, top + 0.98, side * (depth / 2), width + 0.34, 0.07, 0.3, 0xd2cec2);
    put('slabs', side * (width / 2), top + 0.98, 0, 0.3, 0.07, depth + 0.34, 0xd2cec2);
  });
  put('walls', -width * 0.22, top + 1.3, -depth * 0.24, 2.6, 2.4, 3, 0xe9e4d6);
  put('slabs', -width * 0.22, top + 2.55, -depth * 0.24, 3, 0.12, 3.4, 0xa9a598);
  if (house.canopy || (seed > 0.55 && Math.min(width, depth) > 6)) {
    const color = house.canopy ?? pick([0x7f9db8, 0xa24b3c, 0x9aa3a6, 0x4f7a68, 0xb0b5b8], hash(seed, 2));
    [-1, 1].forEach((a) => [-1, 0, 1].forEach((b) => put('steel', a * (width / 2 - 0.1), top + 1.6, b * (depth / 2 - 0.1), 0.1, 3, 0.1, 0x8d9498)));
    roofs.sheet.push(pitchedRoof(house, width + 1.6, depth + 1.6, top + 3, Math.min(width, depth) * 0.16, false, color));
    return;
  }
  put('tanks', width * 0.28, top + 0.95, -depth * 0.28, 1.25, 1.5, 1.25, seed > 0.25 ? 0x1b1c1e : 0xe8e8e4);
}

function houseFloors({ use, levels, roof, seed, width, depth }) {
  if (levels) return levels;
  if (use === 'apartments') return 9;
  if (roof === 'tile') return seed > 0.7 ? 2 : 1;
  return (width * depth > 70 && seed > 0.35) || seed > 0.8 ? 2 : 1;
}

const shopFloors = ({ levels, roof, seed }) => levels ?? (roof === 'flat' ? 1 + Math.floor(seed * 2.99) : 1);
const blockFloors = ({ levels, seed }) => levels ?? 2 + Math.floor(seed * 2.4);

function addHouse(house, kit) {
  const put = placer(kit.batches, house);
  const { seed, width, depth } = house;
  const floors = houseFloors(house);
  const paint = house.paint ?? pick(WALL_PAINTS, hash(house.x, seed));
  const trim = pick(TRIMS, hash(seed, house.z));
  const top = 0.45 + floors * FLOOR;
  const slots = Math.max(2, Math.floor(width / 3.4));
  house.doorSlot = Math.floor(seed * 97) % slots;
  const doorAcross = ((house.doorSlot + 0.5) / slots - 0.5) * width;

  put('walls', 0, top / 2, 0, width, top, depth, paint);
  put('slabs', 0, 0.22, 0, width + 0.16, 0.46, depth + 0.16, 0x8f857a);
  for (let floor = 1; floor < floors; floor++) put('slabs', 0, 0.45 + floor * FLOOR, 0, width + 0.24, 0.24, depth + 0.24, trim);
  addWindows(put, house, floors, seed > 0.5 ? WOOD : 0xf2f0ea);
  addPorch(put, house, floors, trim, doorAcross);
  addFittings(put, house, top, trim);
  if (house.roof === 'flat') addFlatRoof(put, house, top, trim, kit.roofs, hash(house.z, 3));
  else {
    const tiled = house.roof === 'tile';
    const color = tiled ? pick([0xb5563a, 0xa04a34, 0x8f4a38, 0xc26a48], seed) : pick([0x4f7fae, 0x9aa3a6, 0xa24b3c, 0x7d8d92], seed);
    const rise = Math.min(width, depth) * (tiled ? 0.34 : 0.2);
    kit.roofs[tiled ? 'tile' : 'sheet'].push(pitchedRoof(house, width + 1.7, depth + 1.7, top - 0.12, rise, tiled, color));
    addEaves(put, house, top - 0.12, rise, tiled, tiled ? 0x6e3a28 : 0x7f868a);
  }
}

const signPlane = new THREE.PlaneGeometry(1, 1);
signPlane.userData.shared = true;

const sharedSigns = new Map();
const isStockSign = (title) => SHOP_WORDS.some(([word]) => word === title);

function createSigns(scene, { animatables, culler }) {
  const ownSigns = new Map();
  const materialFor = (title, sub, [bg, accent]) => {
    const cache = isStockSign(title) ? sharedSigns : ownSigns;
    if (!cache.has(title)) {
      const map = createSignTexture({ bg, fg: bg === '#ffffff' ? '#111827' : '#ffffff', accent, title, sub, w: Math.max(640, title.length * 50), h: 192 });
      const material = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: animatables.signGlow, roughness: 0.5 });
      material.userData.shared = cache === sharedSigns;
      animatables.signMats.add(material);
      cache.set(title, material);
    }
    return cache.get(title);
  };
  return (title, sub, colors, [x, z], y, yaw, width, height) => {
    const sign = new THREE.Mesh(signPlane, materialFor(title, sub, colors));
    sign.position.set(x, y, z);
    sign.rotation.y = yaw;
    sign.scale.set(width, height, 1);
    scene.add(sign);
    culler.add(sign, x, z, 0, 420);
  };
}

function addShop(shop, kit, sign) {
  const put = placer(kit.batches, shop);
  const at = localFrame(shop.x, shop.z, shop.yaw);
  const { width, depth, seed } = shop;
  const floors = shopFloors(shop);
  const top = 4 + (floors - 1) * 3.4;
  const front = depth / 2;
  const paint = pick([0xe9e4d8, 0x9aa0a5, 0xd9d3c4, 0xc9d3da, 0xefe9dc, 0xb7bcc0], hash(seed, 5));
  const showroom = Boolean(shop.name) && width > 9;
  put('walls', 0, top / 2, 0, width, top, depth, paint);
  put('slabs', 0, 0.12, front + 1.3, width + 0.4, 0.24, 2.6, 0x9d978b);

  const units = Math.max(1, Math.round(width / 3.6));
  const unit = width / units;
  for (let i = 0; i < units; i++) {
    const across = (i + 0.5) * unit - width / 2;
    if (showroom) put('glass', across, 1.75, front + 0.05, unit - 0.25, 3, 0.14, 0x3d5866);
    else put('steel', across, 1.5, front + 0.05, unit - 0.5, 2.6, 0.14, shop.shutters ? shop.shutters[i % 2] : hash(across, seed) > 0.4 ? 0x7f8a92 : 0x3a5f85);
    for (let floor = 1; floor < floors; floor++) {
      put('glass', across, 4 + (floor - 1) * 3.4 + 1.7, front + 0.04, unit - 0.7, 1.7, 0.12, 0x32505f);
      put('trim', across, 4 + (floor - 1) * 3.4 + 2.7, front + 0.35, unit - 0.4, 0.09, 0.7, 0xe9e6dd);
    }
  }
  put('trim', 0, 3.45, front + 1.1, width, 0.12, 2.2, pick([0x2d6a8e, 0xb5442f, 0x9aa3a6, 0x3f7a58], hash(seed, 8)));

  const [word, detail] = pick(SHOP_WORDS, hash(shop.z, seed));
  const colors = pick(SIGN_COLORS, hash(seed, 11));
  const boards = shop.name || width < 9 ? 1 : 2;
  for (let i = 0; i < boards; i++) {
    const boardWidth = Math.min(width / boards - 0.4, shop.name ? 14 : 6);
    const across = (i + 0.5) * (width / boards) - width / 2;
    const [title, sub] = shop.name ? [shop.name.toUpperCase(), ''] : i === 0 ? [word, detail] : pick(SHOP_WORDS, hash(seed, 21));
    put('trim', across, 4.25, front + 0.16, boardWidth + 0.16, Math.min(1.7, boardWidth / 3) + 0.16, 0.2, 0x3a3f44);
    sign(title, sub, colors, at(across, front + 0.28), shop.base + 4.25, shop.yaw, boardWidth, Math.min(1.7, boardWidth / 3));
  }
  if (shop.roof === 'flat') addFlatRoof(put, shop, top, 0xdedacf, kit.roofs, hash(shop.z, 3));
  else kit.roofs.sheet.push(pitchedRoof(shop, width + 1.4, depth + 1.4, top - 0.1, Math.min(width, depth) * 0.16, false, pick([0x4f7fae, 0x9aa3a6, 0xa24b3c], seed)));
}

function addTemple(temple, kit) {
  const put = placer(kit.batches, temple);
  const { width, depth } = temple;
  put('walls', 0, 1.7, 0, width, 3.4, depth, 0xe8d9b8);
  put('slabs', 0, 0.3, 0, width + 1.2, 0.6, depth + 1.2, 0x8c8478);
  put('trim', 0, 1.6, depth / 2 + 0.05, 1.5, 2.4, 0.15, WOOD);
  kit.roofs.tile.push(pitchedRoof(temple, width + 2.6, depth + 2.6, 3.2, Math.min(width, depth) * 0.36, true, 0xa04a34));
  const upper = Math.min(width, depth) * 0.45;
  put('walls', 0, 5.6, 0, upper, 2.4, upper, 0xb5563a);
  kit.roofs.tile.push(pitchedRoof(temple, upper + 1.8, upper + 1.8, 6.6, upper * 0.55, true, 0x8f4a38));
  put('columns', 0, 5, depth / 2 + 5, 0.28, 10, 0.28, 0xc9a23a);
}

let mosqueDomeMat = null;
function addMosque(mosque, kit, scene, materials) {
  const put = placer(kit.batches, mosque);
  const { width, depth, x, z } = mosque;
  put('walls', 0, 3.7, 0, width, 7.4, depth, 0xf4f3ec);
  put('slabs', 0, 7.5, 0, width + 0.8, 0.3, depth + 0.8, 0x5fa777);
  addWindows(put, mosque, 2, 0x5fa777);
  if (!mosqueDomeMat) {
    mosqueDomeMat = materials.paint.clone();
    mosqueDomeMat.color.set(0x4f9a6c);
    mosqueDomeMat.userData.shared = true;
  }
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mosqueDomeMat);
  dome.scale.setScalar(Math.min(width, depth) * 0.24);
  dome.position.set(x, mosque.base + 7.6, z);
  scene.add(dome);
  [-1, 1].forEach((side) => {
    const [across, along] = [side * (width / 2 - 0.6), depth / 2 - 0.6];
    put('columns', across, 7, along, 1.3, 14, 1.3, 0xf4f3ec);
    put('tanks', across, 14.4, along, 1.7, 0.9, 1.7, 0x4f9a6c);
  });
}

function addWarehouse(shed, kit) {
  const put = placer(kit.batches, shed);
  const { width, depth, seed } = shed;
  put('walls', 0, 2.6, 0, width, 5.2, depth, 0xc9c3b4);
  put('steel', 0, 1.9, depth / 2 + 0.05, Math.min(4.5, width * 0.5), 3.8, 0.15, 0x5b6a75);
  kit.roofs.sheet.push(pitchedRoof(shed, width + 1.2, depth + 1.2, 5.1, Math.min(width, depth) * 0.15, false, pick([0xa24b3c, 0x9aa3a6, 0x4f7fae], seed)));
}

function addTinShop(shop, kit) {
  const put = placer(kit.batches, shop);
  const { width, depth } = shop;
  const [lower, upper, rust] = [shop.paint ?? 0x2c4a78, shop.paint ? 0x8d2f28 : 0x9db0c4, 0xa8452f];
  put('steel', 0, 1.5, 0, width, 3, depth, lower);
  put('steel', 0, 4.3, 0, width - 0.6, 2.6, depth - 0.6, upper);
  const posts = Math.round(width / 1.2);
  for (let i = 0; i <= posts; i++) put('steel', (i / posts - 0.5) * width, 1.5, depth / 2 + 0.03, 0.06, 3, 0.06, 0x223a5e);
  [0.4, 1.1].forEach((out, i) => put('steel', 0, 3.2 - i * 0.28, depth / 2 + out, width + 0.8, 0.07, 0.86, rust));
  put('compound', -width * 0.3, 0.9, depth / 2 + 1.4, width * 0.3, 1.8, 0.2, 0xe9e5da);
  kit.roofs.sheet.push(pitchedRoof(shop, width + 1.6, depth + 1.6, 5.5, 1.5, false, 0x7a5a48));
}

const BLOCK_PAINTS = [0xefe6cf, 0xe9d9b6, 0xf1efe8, 0xd9dfe2, 0xe6c9b0, 0xd5dccb];
const STOREY = 3.5;

function addBlock(block, kit) {
  const put = placer(kit.batches, block);
  const { width, depth, seed } = block;
  const floors = blockFloors(block);
  const top = 0.5 + floors * STOREY;
  const paint = pick(BLOCK_PAINTS, hash(block.x, seed));
  const trim = pick(TRIMS, hash(seed, block.z));
  put('walls', 0, top / 2, 0, width, top, depth, paint);
  put('slabs', 0, 0.25, 0, width + 0.2, 0.5, depth + 0.2, 0x8f857a);
  const faces = [[width, depth / 2, (across, out) => [across, out]], [width, -depth / 2, (across, out) => [across, out]],
    [depth, width / 2, (across, out) => [out, across]], [depth, -width / 2, (across, out) => [out, across]]];
  faces.forEach(([length, reach, spot], face) => {
    const bays = Math.max(1, Math.round(length / 4.2));
    const bay = length / bays;
    const out = Math.sign(reach);
    const panel = (batch, across, y, away, w, h, thick, color) => {
      const [px, pz] = spot(across, reach + out * away);
      put(batch, px, y, pz, face < 2 ? w : thick, h, face < 2 ? thick : w, color);
    };
    for (let floor = 0; floor < floors; floor++) {
      const y = 0.5 + floor * STOREY;
      panel('slabs', 0, y + STOREY - 0.18, 0.3, length + 0.8, 0.14, 0.8, trim);
      for (let i = 0; i < bays; i++) panel('glass', (i + 0.5) * bay - length / 2, y + 1.85, 0.04, bay - 1.3, 1.6, 0.12, pick(PANES, hash(i + reach, y)));
    }
    for (let i = 0; i <= bays; i++) panel('slabs', (i / bays - 0.5) * length, top / 2, 0.12, 0.4, top, 0.3, trim);
  });
  put('trim', 0, 1.65, depth / 2 + 0.1, 2.6, 2.4, 0.16, WOOD);
  addFlatRoof(put, block, top, trim, kit.roofs, 0.3);
  if (roadClearance(...localFrame(block.x, block.z, block.yaw)(0, depth / 2 + 3.4)) < 1.5) return;
  put('slabs', 0, 3.3, depth / 2 + 1.7, 6, 0.24, 3.4, 0xf3f0e8);
  [-2.6, 2.6].forEach((across) => put('columns', across, 1.6, depth / 2 + 3, 0.36, 3.2, 0.36, 0xf6f4ee));
}

function addChurch(church, kit) {
  const put = placer(kit.batches, church);
  const { width, depth } = church;
  const height = Math.min(11, 5 + Math.min(width, depth) * 0.3);
  const front = depth / 2;
  put('walls', 0, height / 2, 0, width, height, depth, 0xf5f2e9);
  kit.roofs.tile.push(pitchedRoof(church, width + 1, depth + 1, height, Math.min(width, depth) * 0.4, false, 0xa04a34));
  const tower = Math.min(5, width * 0.3);
  put('walls', 0, height * 0.85, front + 0.6, tower, height * 1.7, tower, 0xfaf8f1);
  put('slabs', 0, height * 1.7, front + 0.6, tower + 0.7, 0.35, tower + 0.7, 0xc9a86a);
  put('walls', 0, height * 1.7 + 1, front + 0.6, tower * 0.6, 2, tower * 0.6, 0xfaf8f1);
  put('steel', 0, height * 1.7 + 3.4, front + 0.6, 0.22, 3, 0.22, 0xe8e4d6);
  put('steel', 0, height * 1.7 + 3.9, front + 0.6, 1.5, 0.22, 0.22, 0xe8e4d6);
  put('trim', 0, 1.7, front + 0.65 + tower / 2, 1.9, 3, 0.14, WOOD);
  const bays = Math.max(2, Math.floor(depth / 4));
  for (let i = 0; i < bays; i++) [-1, 1].forEach((side) => (
    put('glass', side * (width / 2 + 0.02), height * 0.5, ((i + 0.5) / bays - 0.5) * depth, 0.12, height * 0.45, 1.1, 0x3d5866)));
}

const isShop = (building) => building.use === 'shop'
  || /Hotel|Restaurant|Food|Thattukada/.test(building.name ?? '')
  || closestOnLine(building.x, building.z, HIGHWAY.centre).distance < HIGHWAY.halfWidth + 32;

function addFoundation(building, kit) {
  const { width, depth, foundation } = building;
  placer(kit.batches, building)('compound', 0, -foundation / 2, 0, width + 0.2, foundation, depth + 0.2, 0x9a8f80);
}

function addBuilding(building, kit, sign, scene, materials) {
  addFoundation(building, kit);
  if (building.use === 'worship') {
    if (/Masjid|Juma/.test(building.name)) addMosque(building, kit, scene, materials);
    else addTemple(building, kit);
  } else if (building.use === 'church') addChurch(building, kit);
  else if (building.use === 'block') {
    addBlock(building, kit);
    if (building.name) sign(building.name.toUpperCase(), '', SIGN_COLORS[0], localFrame(building.x, building.z, building.yaw)(0, building.depth / 2 + 3.5), building.base + 3.9, building.yaw, Math.min(building.width, 11), 1.2);
  } else if (building.use === 'industrial') {
    addWarehouse(building, kit);
    if (building.name) sign(building.name.toUpperCase(), '', SIGN_COLORS[4], localFrame(building.x, building.z, building.yaw)(0, building.depth / 2 + 0.2), building.base + 4.5, building.yaw, Math.min(building.width, 10), 1.2);
  } else if (building.use === 'tinshop') addTinShop(building, kit);
  else if (isShop(building)) addShop(building, kit, sign);
  else if (building.width * building.depth > 260 && building.roof !== 'flat') addWarehouse(building, kit);
  else {
    addHouse(building, kit);
    if (building.name) {
      const at = localFrame(building.x, building.z, building.yaw);
      sign(building.name.toUpperCase(), '', SIGN_COLORS[2], at(0, building.depth / 2 + 0.35), building.base + 3.3, building.yaw, Math.min(building.width, 6), 1.1);
    }
  }
}

function addGate(put, across, along, seed) {
  [-1, 1].forEach((side) => {
    put('compound', across, 1, along + side * 1.85, 0.5, 2, 0.5, 0xe6e1d4);
    put('compound', across, 2.06, along + side * 1.85, 0.64, 0.14, 0.64, 0xf4f1e8);
  });
  const color = pick([0x2b2f33, 0xaab2b7, 0x7a3b2a, 0x2f5d50, 0xd6d9da], seed);
  [0.25, 0.95, 1.65].forEach((y) => put('steel', across, y, along, 0.06, 0.08, 3.2, color));
  for (let i = -7; i <= 7; i++) put('steel', across, 0.95, along + i * 0.22, 0.04, 1.5, 0.05, color);
}

const WALL_FOOTING = 0.5;
const OPEN_STRETCH = 14;
const WALLED_SHARE = 0.55;
function openPlot(x, z) {
  const [px, pz] = [Math.floor(x / OPEN_STRETCH), Math.floor(z / OPEN_STRETCH)];
  return inPocket(x, z) && hash(px, pz) < WALLED_SHARE ? { x: px, z: pz, seed: 0 } : undefined;
}
const crowdsRoad = (x, z, yaw, lane) => [-2, 0, 2].some((along) => {
  const [px, pz] = localFrame(x, z, yaw)(0, along);
  return roadClearance(px, pz, lane) < 1.2 || closestOnLine(px, pz, lane.points).distance < lane.width / 2 + 0.5;
});

function* buildCompoundWalls(houses, kit, colliders, key) {
  const nearby = createGrid(26);
  houses.forEach((house) => nearby.add(house, house.x, house.z, 34));
  const gated = new Set();
  const houseBehind = (x, z, outX, outZ) => nearby.near(x, z).reduce((best, house) => {
    const dx = house.x - x;
    const dz = house.z - z;
    const behind = dx * outX + dz * outZ;
    const aside = Math.abs(dx * outZ - dz * outX);
    const distance = Math.hypot(dx, dz);
    const fronts = behind > 0 && behind < 24 && aside < house.width / 2 + 5;
    return fronts && distance < best.distance ? { house, distance } : best;
  }, { distance: Infinity }).house;
  const facesGate = (house, x, z) => {
    const away = localFrame(house.x, house.z, house.yaw);
    const reach = Math.hypot(house.x - x, house.z - z);
    const [gx, gz] = away(0, reach);
    return Math.hypot(gx - x, gz - z) < 3;
  };

  const wallsBeside = ({ lane, points }) => frames(resample(points, 4.2)).forEach(({ x, z, y, rx, rz, yaw }) => {
    if (y > 0.2) return;
    [-1, 1].forEach((side) => {
      const offset = side * (lane.width / 2 + 0.95);
      const px = x + rx * offset;
      const pz = z + rz * offset;
      if (Math.hypot(px - HOME.x, pz - HOME.z) < 8.5 || crowdsRoad(px, pz, yaw, lane) || insidePolygon(px, pz, geo.roadside.forecourt) || colliders.blocks(px, pz, 0.6)) return;
      const owner = houseBehind(px, pz, rx * side, rz * side);
      const house = owner ?? openPlot(px, pz);
      if (!house || (isShop(house) && Math.hypot(house.x - px, house.z - pz) < 14)) return;
      const put = placer(kit.batches, { x: px, z: pz, yaw });
      if (owner && !gated.has(house) && facesGate(house, px, pz)) {
        gated.add(house);
        addGate(put, 0, 0, house.seed);
        colliders.add({ x: px, z: pz, hw: 0.2, hd: 2.1, r: yaw });
        return;
      }
      if (house.seed > 0.93) return;
      const height = 1.25 + hash(house.x, 4) * 0.6;
      put('compound', 0, (height - WALL_FOOTING) / 2, 0, 0.18, height + WALL_FOOTING, 4.3, pick(COMPOUND_WALLS, hash(house.z, 6)));
      put('compound', 0, height + 0.04, 0, 0.28, 0.09, 4.3, 0xb9b4a6);
      put('compound', 0, (height + 0.12) / 2, 2.1, 0.3, height + 0.12, 0.3, 0xc9c4b6);
      put('compound', 0, height + 0.15, 2.1, 0.38, 0.07, 0.38, 0xb9b4a6);
      colliders.add({ x: px, z: pz, hw: 0.12, hd: 2.15, r: yaw });
    });
  });
  for (const piece of lanesInTile(key).filter(({ lane }) => lane.width < 5.7)) {
    wallsBeside(piece);
    yield;
  }
}

function addHome(scene, colliders) {
  const house = buildHeroHouse();
  const at = localFrame(HOME.x, HOME.z, HOME.yaw);
  const [x, z] = at(0, -(HOME.roadWidth / 2 + 7.2));
  house.position.set(x, heightAt(x, z), z);
  house.rotation.y = HOME.yaw;
  scene.add(house);
  const [cx, cz] = at(0, -(HOME.roadWidth / 2 + 7.2));
  colliders.add({ x: cx, z: cz, hw: 6.1, hd: 6, r: HOME.yaw });
}

function outlineOf(building) {
  const { use, width, depth } = building;
  if (use === 'worship' || use === 'church') return 6;
  if (use === 'block') return 0.5 + blockFloors(building) * STOREY;
  if (use === 'industrial' || use === 'tinshop') return 5.6;
  if (isShop(building)) return 4 + (shopFloors(building) - 1) * 3.4;
  if (width * depth > 260 && building.roof !== 'flat') return 5.6;
  return 0.45 + houseFloors(building) * FLOOR;
}

const DISTANT_ROOFS = { tile: 0x9c5540, sheet: 0x7f8f9c, flat: 0xa9a598 };

export function buildDistantBuildings(scene, { culler, materials }, mapped) {
  const walls = createBatch(unitBox, materials.paint, { far: 1300 });
  const roofs = createBatch(unitBox, materials.paint, { far: 1300 });
  selectBuildings(mapped).forEach((building) => {
    const { x, z, yaw, width, depth, roof, base, foundation } = building;
    const height = outlineOf(building);
    walls.place(x, base + (height - foundation) / 2, z, width, height + foundation, depth, yaw, pick(WALL_PAINTS, hash(x, building.seed)));
    roofs.place(x, base + height + 0.5, z, width + 1.2, 1, depth + 1.2, yaw, DISTANT_ROOFS[roof]);
  });
  [walls, roofs].forEach((batch) => batch.build(scene, culler));
}

export function* buildBuildings(scene, context, key, mapped) {
  const { colliders, materials } = context;
  const buildings = selectBuildings(mapped);
  const kit = createKit(scene, context);
  const sign = createSigns(scene, context);
  if (tileKey(HOME.x, HOME.z) === key) addHome(scene, colliders);
  for (const building of buildings) {
    addBuilding(building, kit, sign, scene, materials);
    colliders.add({ x: building.x, z: building.z, hw: building.width / 2, hd: building.depth / 2, r: building.yaw });
    yield;
  }
  yield* buildCompoundWalls(buildings, kit, colliders, key);
  yield* kit.build();
  return buildings;
}

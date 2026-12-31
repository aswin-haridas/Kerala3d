import * as THREE from 'three';
import { createSignTexture } from '../render/textures.js';
import { box, paint } from './junction.js';
import { createTexture } from './materials.js';

const POST_COLUMNS = [-4.3, -1.45, 1.45, 4.3];
const POST_ROWS = [-2.3, 2.3];
const EAVES = 5.8;
const SOLAR_TILT = 0.2;
const DISHES = ['#d98a35', '#b5402b', '#7f9c3a', '#e0bd68', '#8c4a22', '#c9682f'];

const createMaterials = (context) => ({
  steel: paint(0x7d8387, { metalness: 0.4, roughness: 0.5 }),
  counterSteel: paint(0xb9bfc2, { metalness: 0.6, roughness: 0.35 }),
  sheet: paint(0x4b5154, { map: context.materials.sheet.map, side: THREE.DoubleSide, metalness: 0.3 }),
  solar: paint(0xffffff, { map: createSolarTexture(), metalness: 0.3, roughness: 0.3 }),
  red: paint(0xb3231d),
  dark: paint(0x1b1a19, { roughness: 0.95 }),
  shelf: paint(0x5b4a3b),
  goods: paint(0xc98f3c),
  white: paint(0xe9e8e2),
  furniture: paint(0x2c2623),
  concrete: paint(0x8f8b83, { roughness: 0.95 }),
});

function createSolarTexture() {
  return createTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#13244a';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#4c6390';
    for (let offset = 0; offset < 256; offset += 32) {
      ctx.fillRect(offset, 0, 1.5, 256);
      ctx.fillRect(0, offset, 256, 1.5);
    }
    ctx.strokeStyle = '#c3c9cf';
    ctx.lineWidth = 8;
    ctx.strokeRect(0, 0, 256, 256);
  });
}

function paintDish(ctx, x, y, radius, color) {
  [['#e8e2d4', radius], [color, radius * 0.78], ['#f0d27a', radius * 0.25]].forEach(([fill, size]) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  });
}

function createPosterTexture() {
  return createTexture(256, 512, (ctx) => {
    ctx.fillStyle = '#12110f';
    ctx.fillRect(0, 0, 256, 512);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f0b73a';
    ctx.font = '800 44px sans-serif';
    ctx.fillText('MACHANS', 128, 60, 230);
    DISHES.forEach((color, index) => {
      paintDish(ctx, 70 + (index % 2) * 116, 135 + Math.floor(index / 2) * 115, 48, color);
    });
    ['#2f7fb8', '#3f9a4a', '#f0b73a'].forEach((color, index) => {
      ctx.fillStyle = color;
      ctx.fillRect(12 + index * 80, 440, 72, 56);
    });
  });
}

function createFoodStripTexture() {
  return createTexture(512, 80, (ctx) => {
    ctx.fillStyle = '#12110f';
    ctx.fillRect(0, 0, 512, 80);
    DISHES.forEach((color, index) => paintDish(ctx, 44 + index * 85, 40, 33, color));
  });
}

function addPicture(group, map, [width, height], [x, y, z]) {
  const picture = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({ map, roughness: 0.6 }),
  );
  picture.position.set(x, y, z);
  group.add(picture);
}

function addTrussAlongX(group, steel, z) {
  const bays = 12;
  const bay = 8.6 / bays;
  box(group, steel, [8.7, 0.07, 0.07], [0, EAVES - 0.05, z]);
  box(group, steel, [8.7, 0.07, 0.07], [0, EAVES - 0.5, z]);
  for (let index = 0; index < bays; index += 1) {
    const lean = Math.atan2(0.45, bay) * (index % 2 ? -1 : 1);
    box(group, steel, [Math.hypot(bay, 0.45), 0.04, 0.04], [-4.3 + bay * (index + 0.5), EAVES - 0.275, z], [0, 0, lean]);
  }
}

function addTrussAlongZ(group, steel, x) {
  const bays = 6;
  const bay = 4.6 / bays;
  box(group, steel, [0.07, 0.07, 4.7], [x, EAVES - 0.05, 0]);
  box(group, steel, [0.07, 0.07, 4.7], [x, EAVES - 0.5, 0]);
  for (let index = 0; index < bays; index += 1) {
    const lean = Math.atan2(0.45, bay) * (index % 2 ? -1 : 1);
    box(group, steel, [0.04, 0.04, Math.hypot(bay, 0.45)], [x, EAVES - 0.275, -2.3 + bay * (index + 0.5)], [lean, 0, 0]);
  }
}

function addCanopy(group, { steel, sheet, concrete }) {
  POST_COLUMNS.forEach((x) => {
    POST_ROWS.forEach((z) => {
      box(group, steel, [0.12, EAVES, 0.12], [x, EAVES / 2, z]);
      box(group, concrete, [0.35, 0.2, 0.35], [x, 0.1, z]);
    });
    addTrussAlongZ(group, steel, x);
  });
  POST_ROWS.forEach((z) => addTrussAlongX(group, steel, z));
  box(group, sheet, [10.2, 0.05, 6.2], [0, EAVES + 0.12, 0], [0.03, 0, 0]);
}

function addSolarPanels(group, { steel, solar }) {
  const heightAt = (z) => 6.8 - z * Math.tan(SOLAR_TILT);
  POST_COLUMNS.forEach((x) => {
    [-1.9, 1.9].forEach((z) => {
      const height = heightAt(z) - EAVES;
      box(group, steel, [0.07, height, 0.07], [x, EAVES + height / 2, z]);
    });
    box(group, steel, [0.06, 0.08, 4.8], [x, 6.74, 0], [SOLAR_TILT, 0, 0]);
  });
  for (let column = 0; column < 8; column += 1) {
    [-1.65, 0, 1.65].forEach((z) => {
      box(group, solar, [1.1, 0.04, 1.62], [-3.99 + column * 1.14, heightAt(z) + 0.03, z], [SOLAR_TILT, 0, 0]);
    });
  }
}

function addShopUnit(group, { red, dark, shelf, goods, counterSteel }, x) {
  box(group, dark, [2.8, 2.7, 0.08], [x, 1.35, -2.42]);
  box(group, dark, [2.8, 0.08, 1.5], [x, 2.7, -1.7]);
  [-1.38, 1.38].forEach((side) => box(group, red, [0.1, 2.75, 1.5], [x + side, 1.375, -1.7]));
  box(group, red, [2.86, 0.6, 0.1], [x, 2.75, -0.93]);
  box(group, red, [2.5, 0.9, 0.5], [x, 0.45, -1.15]);
  box(group, counterSteel, [2.6, 0.05, 0.62], [x, 0.93, -1.13]);
  [1.35, 1.85].forEach((y) => {
    box(group, shelf, [2.6, 0.04, 0.3], [x, y, -2.22]);
    [-1, -0.5, 0, 0.5, 1].forEach((offset) => box(group, goods, [0.3, 0.24, 0.2], [x + offset, y + 0.14, -2.22]));
  });
}

function addSigns(group, { steel, dark }) {
  const sign = createSignTexture({ title: 'MACHANS', sub: '', bg: '#17150f', fg: '#f0b73a', accent: '#f0b73a', w: 640, h: 200 });
  box(group, steel, [0.1, 3.8, 0.1], [2.8, 1.9, 2.36]);
  box(group, dark, [3.24, 1.5, 0.06], [2.8, 3.06, 2.45]);
  addPicture(group, sign, [3.2, 1], [2.8, 3.3, 2.49]);
  addPicture(group, createFoodStripTexture(), [3.2, 0.46], [2.8, 2.55, 2.49]);
  [-0.55, 0.55].forEach((side) => box(group, steel, [0.06, 4.5, 0.06], [-0.3 + side, 2.25, 1.9]));
  box(group, dark, [1.2, 2.2, 0.05], [-0.3, 3.4, 1.95]);
  addPicture(group, createPosterTexture(), [1.12, 2.12], [-0.3, 3.4, 1.985]);
}

function addTable(group, top, legs, [width, height, depth], x, z) {
  box(group, top, [width, 0.05, depth], [x, height, z]);
  [-1, 1].forEach((sideX) => [-1, 1].forEach((sideZ) => {
    box(group, legs, [0.05, height, 0.05], [x + sideX * (width / 2 - 0.06), height / 2, z + sideZ * (depth / 2 - 0.06)]);
  }));
}

function addChair(group, material, x, z, facing) {
  addTable(group, material, material, [0.4, 0.45, 0.4], x, z);
  box(group, material, [0.4, 0.45, 0.04], [x, 0.7, z - facing * 0.19]);
}

function addFurniture(group, { counterSteel, steel, white, furniture }) {
  [[-0.4, 1.3], [1.5, 1.5]].forEach(([x, z]) => {
    addTable(group, counterSteel, steel, [1.5, 0.88, 0.65], x, z);
    box(group, counterSteel, [1.4, 0.04, 0.55], [x, 0.3, z]);
  });
  [-3.3, 3.3].forEach((x) => {
    addTable(group, furniture, furniture, [1, 0.74, 0.7], x, 0.9);
    [-0.28, 0.28].forEach((offset) => {
      addChair(group, furniture, x + offset, 0.3, 1);
      addChair(group, furniture, x + offset, 1.5, -1);
    });
  });
  [-1, 1].forEach((side) => {
    [-0.5, 0.5].forEach((end) => box(group, white, [0.06, 1.05, 0.06], [-2.1 + end, 0.51, 2.1 + side * 0.17], [-side * 0.3, 0, 0]));
    box(group, white, [1, 0.06, 0.04], [-2.1, 0.4, 2.1 + side * 0.2]);
  });
  box(group, white, [1.2, 0.08, 0.1], [-2.1, 1.03, 2.1]);
}

export function machansModel(context) {
  const group = new THREE.Group();
  const materials = createMaterials(context);
  addCanopy(group, materials);
  addSolarPanels(group, materials);
  [-2.95, 0, 2.95].forEach((x) => addShopUnit(group, materials, x));
  addSigns(group, materials);
  addFurniture(group, materials);
  return group;
}

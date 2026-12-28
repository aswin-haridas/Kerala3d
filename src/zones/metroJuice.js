import * as THREE from 'three';
import { box, paint } from './junction.js';
import { createTexture } from './materials.js';

const HALF_WIDTH = 6.2;
const DEPTH = 5.5;
const FLOOR = 0.1;
const FASCIA_BOTTOM = 2.7;
const FASCIA_HEIGHT = 1.3;
const FASCIA_MIDDLE = FASCIA_BOTTOM + FASCIA_HEIGHT / 2;
const PIXELS_PER_METRE = 100;
const SCOOPS = ['#f7c6d4', '#7b4a2b', '#f6e3a1', '#8fcf6a', '#e8533f', '#f39a2d', '#b58bd6', '#fff3e0'];

const signMaterial = (width, height, draw) =>
  new THREE.MeshStandardMaterial({
    map: createTexture(Math.round(width * PIXELS_PER_METRE), Math.round(height * PIXELS_PER_METRE), (ctx) => {
      ctx.scale(0.5, 0.5);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      draw(ctx, ctx.canvas.width * 2, ctx.canvas.height * 2);
    }),
    roughness: 0.6,
  });

function write(ctx, text, font, color, x, y, maxWidth) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y, maxWidth);
}

function drawCamerry(ctx, w, h) {
  ctx.fillStyle = '#c8141d';
  ctx.fillRect(0, 0, w, h);
  write(ctx, 'Camerry', 'italic 700 132px Georgia, serif', '#ffffff', w * 0.5, h * 0.42, w * 0.85);
  write(ctx, 'ICE CREAM', '700 42px Arial, sans-serif', '#ffe066', w * 0.5, h * 0.8, w * 0.6);
}

function drawMetroJuice(ctx, w, h) {
  ctx.fillStyle = '#f6f5f0';
  ctx.fillRect(0, 0, w, h);
  write(ctx, 'METRO JUICE', '900 104px Arial, sans-serif', '#c8141d', w * 0.5, h * 0.42, w * 0.9);
  write(ctx, 'METRO YARD, 2ND GATE', '700 40px Arial, sans-serif', '#1f2a5a', w * 0.5, h * 0.76, w * 0.8);
}

function drawTub(ctx, x, base, size, first) {
  [[-0.27, 0], [0.27, 1], [0, 2]].forEach(([shift, offset]) => {
    ctx.fillStyle = SCOOPS[(first + offset) % SCOOPS.length];
    ctx.beginPath();
    ctx.arc(x + shift * size, base - size * (offset === 2 ? 0.95 : 0.68), size * 0.3, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.fillStyle = '#fdfdfb';
  ctx.beginPath();
  ctx.moveTo(x - size * 0.58, base - size * 0.6);
  ctx.lineTo(x + size * 0.58, base - size * 0.6);
  ctx.lineTo(x + size * 0.42, base);
  ctx.lineTo(x - size * 0.42, base);
  ctx.fill();
  ctx.fillStyle = SCOOPS[(first + 4) % SCOOPS.length];
  ctx.fillRect(x - size * 0.46, base - size * 0.4, size * 0.92, size * 0.16);
}

function drawTubs(ctx, w, h) {
  ctx.fillStyle = '#c8141d';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 6; i++) drawTub(ctx, w * (0.1 + i * 0.16), h * 0.9, i % 2 ? 120 : 145, i * 3);
}

function drawBiryani(ctx, w, h) {
  ctx.fillStyle = '#1b1d20';
  ctx.fillRect(0, 0, w, h);
  write(ctx, 'ബിരിയാണി', '700 58px "Malayalam Sangam MN", "Noto Sans Malayalam", sans-serif', '#ffd23f', w / 2, h * 0.3, w * 0.86);
  ctx.fillStyle = '#e9e4d8';
  ctx.beginPath();
  ctx.ellipse(w / 2, h * 0.73, w * 0.34, h * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d98a26';
  ctx.beginPath();
  ctx.ellipse(w / 2, h * 0.69, w * 0.25, h * 0.11, 0, 0, Math.PI * 2);
  ctx.fill();
}

const chequeredTiles = () => {
  const map = createTexture(128, 128, (ctx) => {
    ctx.fillStyle = '#a8322b';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#b5493d';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillRect(64, 64, 64, 64);
  });
  map.repeat.set(15, 8);
  return new THREE.MeshStandardMaterial({ map, roughness: 0.55 });
};

const wireMesh = () => {
  const map = createTexture(64, 64, (ctx) => {
    ctx.clearRect(0, 0, 64, 64);
    ctx.strokeStyle = '#8b9194';
    ctx.lineWidth = 9;
    ctx.strokeRect(0, 0, 64, 64);
  });
  map.repeat.set(6, 22);
  return new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7 });
};

const createPalette = ({ materials }) => ({
  steel: paint(0x8d9396, { metalness: 0.4 }),
  roof: paint(0x4a4f52, { map: materials.sheet.map, side: THREE.DoubleSide, metalness: 0.3 }),
  tiles: chequeredTiles(),
  mesh: wireMesh(),
  concrete: paint(0x9b9a94),
  white: paint(0xeeece6),
  red: paint(0xc3161f),
  green: paint(0x1f8a4c),
  blue: paint(0x1d55a8),
  black: paint(0x24272a),
  wood: paint(0x4a2f20),
  coconut: paint(0x6f9a35),
  melon: paint(0x2f6b32),
  orange: paint(0xe88a1f),
  yellow: paint(0xe9c53a),
});

function add(group, geometry, material, [x, y, z]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function sign(group, material, w, h, position) {
  add(group, new THREE.PlaneGeometry(w, h), material, position);
}

function buildShell(group, m) {
  box(group, m.concrete, [HALF_WIDTH * 2, FLOOR, DEPTH + 1.2], [0, FLOOR / 2, (1.2 - DEPTH) / 2]);
  add(group, new THREE.PlaneGeometry(HALF_WIDTH * 2, DEPTH + 1.2), m.tiles, [0, FLOOR + 0.01, (1.2 - DEPTH) / 2]).rotation.x = -Math.PI / 2;
  box(group, m.roof, [HALF_WIDTH * 2 + 0.4, 0.05, DEPTH + 0.3], [0, 3.05, -DEPTH / 2 - 0.2], [-0.06, 0, 0]);
  for (const x of [-6.1, -2, 1.6, 6.1]) {
    box(group, m.steel, [0.09, FASCIA_BOTTOM + FASCIA_HEIGHT, 0.09], [x, (FASCIA_BOTTOM + FASCIA_HEIGHT) / 2, -0.12]);
    box(group, m.steel, [0.09, 2.85, 0.09], [x, 1.42, -DEPTH + 0.1]);
    box(group, m.steel, [0.06, 0.08, DEPTH - 0.2], [x, 2.84, -DEPTH / 2], [-0.06, 0, 0]);
  }
  box(group, m.white, [7.2, 2.4, 0.1], [-1.2, 1.3, -5]);
}

function buildFascia(group, m) {
  const parts = [
    [-4.1, 4.2, m.red, drawCamerry],
    [-0.2, 3.6, m.white, drawMetroJuice],
    [3.9, 4.6, m.red, drawTubs],
  ];
  for (const [x, width, backing, draw] of parts) {
    box(group, backing, [width - 0.03, FASCIA_HEIGHT, 0.08], [x, FASCIA_MIDDLE, -0.04]);
    sign(group, signMaterial(width, FASCIA_HEIGHT, draw), width - 0.05, FASCIA_HEIGHT - 0.04, [x, FASCIA_MIDDLE, 0.012]);
  }
}

function buildFoldedGates(group, m) {
  for (let i = 0; i < 5; i++) {
    const turn = i % 2 ? 1.1 : -1.1;
    const x = -5.85 + i * 0.27;
    add(group, new THREE.PlaneGeometry(0.55, 2.3), m.mesh, [x, 1.3, 0.1]).rotation.y = turn;
    for (const y of [0.16, 1.3, 2.44]) box(group, m.steel, [0.56, 0.04, 0.03], [x, y, 0.1], [0, turn, 0]);
    box(group, m.steel, [0.04, 2.32, 0.04], [x + 0.135, 1.3, i % 2 ? -0.14 : 0.34]);
  }
}

function table(group, material, [w, h, d], [x, z]) {
  box(group, material, [w, 0.06, d], [x, FLOOR + h - 0.03, z]);
  for (const sideX of [-1, 1]) {
    for (const sideZ of [-1, 1]) {
      box(group, material, [0.06, h - 0.06, 0.06], [x + sideX * (w / 2 - 0.06), FLOOR + (h - 0.06) / 2, z + sideZ * (d / 2 - 0.06)]);
    }
  }
}

function crate(group, material, [x, y, z], [w, h, d] = [0.6, 0.32, 0.42]) {
  box(group, material, [w, 0.03, d], [x, y + 0.015, z]);
  for (const side of [-1, 1]) {
    box(group, material, [w, h, 0.03], [x, y + h / 2, z + side * (d / 2 - 0.015)]);
    box(group, material, [0.03, h, d], [x + side * (w / 2 - 0.015), y + h / 2, z]);
  }
}

function heap(group, material, radius, [columns, rows], [x, y, z], spacing = radius * 2) {
  const fruit = new THREE.SphereGeometry(radius, 10, 7);
  for (let layer = 0; layer < 2; layer++) {
    for (let i = 0; i < columns - layer; i++) {
      for (let j = 0; j < rows - layer; j++) {
        add(group, fruit, material, [
          x + (i - (columns - layer - 1) / 2) * spacing,
          y + radius + layer * radius * 1.45,
          z + (j - (rows - layer - 1) / 2) * spacing,
        ]);
      }
    }
  }
}

function buildCoconutTable(group, m) {
  table(group, m.wood, [1.5, 0.78, 0.8], [-2.8, 0.2]);
  heap(group, m.coconut, 0.12, [6, 3], [-2.8, FLOOR + 0.78, 0.2]);
  crate(group, m.blue, [-2.8, FLOOR, 0.2], [0.9, 0.34, 0.5]);
  heap(group, m.coconut, 0.12, [3, 2], [-2.8, FLOOR + 0.14, 0.2]);
}

function buildFreezer(group, m) {
  box(group, m.black, [1.35, 0.08, 0.62], [-0.6, FLOOR + 0.04, 0.1]);
  box(group, m.red, [1.45, 0.76, 0.7], [-0.6, FLOOR + 0.46, 0.1]);
  box(group, m.white, [1.5, 0.08, 0.74], [-0.6, FLOOR + 0.88, 0.1]);
  box(group, m.steel, [0.3, 0.03, 0.03], [-0.6, FLOOR + 0.88, 0.49]);
}

function buildCounter(group, m) {
  box(group, m.white, [3.5, 0.95, 0.6], [0.8, FLOOR + 0.475, -2.2]);
  box(group, m.black, [3.6, 0.05, 0.7], [0.8, FLOOR + 0.975, -2.2]);
  const jar = new THREE.CylinderGeometry(0.09, 0.09, 0.26, 12);
  const lid = new THREE.CylinderGeometry(0.095, 0.095, 0.04, 12);
  const contents = [m.orange, m.yellow, m.red, m.green, m.white];
  for (let i = 0; i < 11; i++) {
    const x = -0.75 + i * 0.27;
    add(group, jar, contents[i % contents.length], [x, FLOOR + 1.13, -2.1]);
    add(group, lid, m.black, [x, FLOOR + 1.28, -2.1]);
  }
  box(group, m.steel, [0.3, 0.42, 0.3], [2.35, FLOOR + 1.21, -2.2]);
}

function buildMelonTray(group, m) {
  [m.green, m.blue, m.black].forEach((material, i) => {
    crate(group, material, [1.4 + i * 0.64, FLOOR, -0.8]);
    crate(group, [m.blue, m.black, m.green][i], [1.4 + i * 0.64, FLOOR + 0.33, -0.8]);
  });
  crate(group, m.black, [2.04, FLOOR + 0.66, -0.8], [1.95, 0.12, 0.8]);
  heap(group, m.melon, 0.15, [4, 2], [1.75, FLOOR + 0.69, -0.8]);
  heap(group, m.orange, 0.06, [4, 5], [2.68, FLOOR + 0.69, -0.8]);
}

function chair(group, material, [x, z], turn) {
  const seat = new THREE.Group();
  box(seat, material, [0.44, 0.04, 0.42], [0, 0.43, 0]);
  box(seat, material, [0.44, 0.4, 0.04], [0, 0.66, -0.21], [-0.14, 0, 0]);
  for (const side of [-1, 1]) {
    box(seat, material, [0.04, 0.04, 0.4], [side * 0.22, 0.63, 0]);
    for (const front of [-1, 1]) box(seat, material, [0.05, front > 0 ? 0.63 : 0.43, 0.05], [side * 0.2, front > 0 ? 0.315 : 0.215, front * 0.18]);
  }
  seat.position.set(x, FLOOR, z);
  seat.rotation.y = turn;
  group.add(seat);
}

function buildSeating(group, m) {
  for (const [x, z] of [[-3.4, -2.2], [-4.6, -3.8], [4.3, -2], [4.3, -4]]) {
    table(group, m.wood, [1.1, 0.74, 0.7], [x, z]);
    chair(group, m.green, [x - 0.85, z], Math.PI / 2);
    chair(group, m.blue, [x + 0.85, z], -Math.PI / 2);
    chair(group, z > -3 ? m.blue : m.green, [x, z + 0.65], Math.PI);
  }
}

function buildBiryaniBoard(group, m) {
  box(group, m.black, [0.8, 1.15, 0.05], [6.7, 0.85, 1], [-0.08, 0, 0]);
  for (const side of [-1, 1]) {
    box(group, m.steel, [0.04, 1.45, 0.04], [6.7 + side * 0.4, 0.72, 1], [-0.08, 0, 0]);
    box(group, m.steel, [0.04, 1.4, 0.04], [6.7 + side * 0.4, 0.69, 0.78], [0.25, 0, 0]);
  }
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.1), signMaterial(1.52, 2.2, drawBiryani));
  face.position.set(6.7, 0.853, 1.032);
  face.rotation.x = -0.08;
  group.add(face);
}

export function metroJuiceModel(context) {
  const group = new THREE.Group();
  const palette = createPalette(context);
  for (const build of [buildShell, buildFascia, buildFoldedGates, buildCoconutTable, buildFreezer, buildCounter, buildMelonTray, buildSeating, buildBiryaniBoard]) {
    build(group, palette);
  }
  return group;
}

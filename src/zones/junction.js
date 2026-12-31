import * as THREE from 'three';
import { geo, heightAt } from '../world/mapData.js';
import { localFrame } from '../render/batch.js';
import { insidePolygon } from '../geometry/polyline.js';
import { createRandom, flatten, polygonGeometry } from '../geometry/shapes.js';
import { drapeArea } from '../world/onGround.js';
import { bladeTuft } from './ground.js';
import { createTexture } from './materials.js';
import { roadClearance } from './roads.js';

const { apron, pavers, laneYaw, bareTree, kiosk, blueBox, stall, cart, plaque, stones, tallGrass } = geo.junction;

export const paint = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });

const wireNet = () => {
  const texture = createTexture(64, 64, (ctx) => {
    ctx.clearRect(0, 0, 64, 64);
    ctx.strokeStyle = '#3b4144';
    ctx.lineWidth = 7;
    ctx.strokeRect(0, 0, 64, 64);
  });
  texture.repeat.set(12, 9);
  return texture;
};

export function box(group, material, [w, h, d], [x, y, z], [tiltX, turn, tiltZ] = [0, 0, 0]) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(tiltX, turn, tiltZ);
  group.add(mesh);
}

export function place(scene, { colliders }, group, [x, z], yaw, [w, d]) {
  const flat = flatten(group);
  flat.position.set(x, heightAt(x, z), z);
  flat.rotation.y = yaw;
  scene.add(flat);
  colliders.add({ x, z, hw: w / 2, hd: d / 2, r: yaw });
}

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

function kioskModel(sheet) {
  const group = new THREE.Group();
  const [base, frame, inside] = [0x566168, 0x30363a, 0x23282b].map((color) => paint(color));
  const net = new THREE.MeshStandardMaterial({ map: wireNet(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7 });
  box(group, base, [1.9, 1.05, 2.3], [0, 0.6, 0]);
  CORNERS.forEach(([i, k]) => box(group, frame, [0.09, 2.6, 0.09], [i * 0.93, 1.35, k * 1.13]));
  [1.15, 2.55].forEach((y) => [-1, 1].forEach((side) => {
    box(group, frame, [0.08, 0.08, 2.3], [side * 0.93, y, 0]);
    box(group, frame, [1.9, 0.08, 0.08], [0, y, side * 1.13]);
  }));
  [-1, 1].forEach((side) => {
    box(group, frame, [0.07, 1.4, 0.07], [side * 0.93, 1.85, 0]);
    box(group, frame, [0.07, 1.4, 0.07], [0, 1.85, side * 1.13]);
    box(group, net, [0.02, 1.4, 2.2], [side * 0.92, 1.85, 0]);
    box(group, net, [1.8, 1.4, 0.02], [0, 1.85, side * 1.12]);
    box(group, sheet, [1.3, 0.04, 2.9], [side * 0.58, 2.8, 0], [0, 0, -side * 0.28]);
  });
  box(group, inside, [1.5, 0.5, 1.7], [0, 1.35, 0]);
  box(group, paint(0x3b86c4), [0.05, 1, 0.8], [-0.7, 1.9, 0.5]);
  return group;
}

function blueBoxModel(sheet) {
  const group = new THREE.Group();
  const [blue, seam] = [0x3f9be0, 0x2b78b6].map((color) => paint(color, { roughness: 0.5 }));
  box(group, blue, [1.5, 2.2, 1.7], [0, 1.3, 0]);
  [-0.35, 0.35].forEach((y) => box(group, seam, [1.53, 0.04, 1.73], [0, 1.3 + y * 2, 0]));
  box(group, seam, [1.53, 2.2, 0.04], [0, 1.3, 0]);
  box(group, sheet, [1.9, 0.05, 2], [0, 2.46, 0], [0, 0, -0.06]);
  return group;
}

function stallModel(sheet) {
  const group = new THREE.Group();
  const [post, wood, dark] = [0x4b4f50, 0x5d4632, 0x2c2c2e].map((color) => paint(color));
  CORNERS.forEach(([i, k]) => box(group, post, [0.07, 2.5, 0.07], [i * 1.2, 1.25, k * 2.5]));
  box(group, sheet, [3, 0.04, 5.8], [0, 2.55, 0], [0, 0, -0.13]);
  [-1.4, 1.2].forEach((along) => {
    box(group, wood, [0.8, 0.06, 1.7], [0.2, 0.8, along]);
    CORNERS.forEach(([i, k]) => box(group, wood, [0.06, 0.8, 0.06], [0.2 + i * 0.34, 0.4, along + k * 0.75]));
    box(group, dark, [0.35, 0.45, 1.6], [-0.75, 0.23, along]);
  });
  return group;
}

function cartModel(sheet) {
  const group = new THREE.Group();
  box(group, paint(0xd9a92e), [1.3, 1, 2.4], [0, 0.85, 0]);
  box(group, paint(0x2f8fb8), [1.32, 0.45, 2.42], [0, 0.75, 0]);
  CORNERS.forEach(([i, k]) => box(group, paint(0x3c4042), [0.06, 1.3, 0.06], [i * 0.6, 1.95, k * 1.15]));
  box(group, sheet, [2, 0.05, 2.9], [0, 2.6, 0], [0, 0, -0.08]);
  return group;
}

function plaqueModel() {
  const group = new THREE.Group();
  const stone = paint(0x77736a, { roughness: 0.95 });
  box(group, stone, [1.6, 1.15, 0.2], [0, 0.55, 0]);
  box(group, paint(0x25282a, { roughness: 0.4 }), [1.25, 0.75, 0.04], [0, 0.62, 0.1]);
  return group;
}

function branchBetween(from, to, thick, thin) {
  const reach = to.clone().sub(from);
  const sides = thick > 0.09 ? 7 : 3;
  return new THREE.CylinderGeometry(thin, thick, reach.length() * 1.03, sides, 1, true)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), reach.clone().normalize()))
    .translate(...from.clone().add(to).multiplyScalar(0.5));
}

const FORKS = 5;
function growBareTree() {
  const random = createRandom(3310);
  const [branches, tips] = [[], []];
  const grow = (from, heading, length, thickness, depth) => {
    const to = from.clone().addScaledVector(heading, length);
    const thinner = Math.max(0.012, thickness * 0.63);
    branches.push(branchBetween(from, to, thickness, thinner));
    if (depth === FORKS) {
      tips.push(to);
      return;
    }
    const children = depth === 0 || depth === 2 || depth === 4 ? 3 : 2;
    const start = random() * Math.PI * 2;
    for (let i = 0; i < children; i++) {
      const around = start + (i / children) * Math.PI * 2 + random() * 0.7;
      const spread = 0.45 + random() * 0.5;
      const next = heading.clone().add(new THREE.Vector3(Math.cos(around) * spread, 0.12, Math.sin(around) * spread)).normalize();
      grow(to, next, length * (0.72 + random() * 0.2), thinner, depth + 1);
    }
  };
  grow(new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(0.05, 1, 0.03).normalize(), 3.4, 0.34, 0);
  return { branches, tips, random };
}

function bareTreeModel() {
  const { branches, tips, random } = growBareTree();
  const group = new THREE.Group();
  const bark = paint(0x55493c, { roughness: 0.95 });
  branches.forEach((geometry) => group.add(new THREE.Mesh(geometry, bark)));
  const leaf = paint(0x7f9440, { side: THREE.DoubleSide });
  tips.filter(() => random() < 0.05).forEach((tip) => {
    for (let i = 0; i < 9; i++) {
      const card = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.17), leaf);
      card.position.copy(tip).add(new THREE.Vector3(random() - 0.5, random() - 0.7, random() - 0.5).multiplyScalar(0.7));
      card.rotation.set(random() * 3, random() * 6, random() * 3);
      group.add(card);
    }
  });
  return group;
}

function buildSurfaces(scene, { materials }) {
  const lay = (polygon, height, material) => {
    const mesh = new THREE.Mesh(drapeArea(polygonGeometry(polygon, height, 4)), material);
    mesh.receiveShadow = true;
    scene.add(mesh);
  };
  lay(pavers, 0.066, materials.paver);
  lay(apron, 0.074, materials.freshAsphalt);
}

const onHardGround = (x, z) => insidePolygon(x, z, apron) || insidePolygon(x, z, pavers);

function buildTallGrass(scene, { culler }, { centre: [cx, cz], reach, count, height, within = geo.field }) {
  const random = createRandom(5521);
  const tuft = bladeTuft();
  const shade = Array.from(tuft.attributes.tip.array).flatMap((tip) => [0.3 + tip * 0.5, 0.42 + tip * 0.55, 0.12 + tip * 0.2]);
  tuft.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  const grass = new THREE.InstancedMesh(tuft, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 }), count);
  const blade = new THREE.Object3D();
  const tint = new THREE.Color();
  let planted = 0;
  while (planted < count) {
    const [x, z] = [cx + (random() - 0.5) * reach * 2, cz + (random() - 0.5) * reach * 2];
    const clearance = roadClearance(x, z);
    const nearness = 1 - clearance / 9;
    if (clearance < 0.35 || random() > nearness || onHardGround(x, z) || !insidePolygon(x, z, within)) continue;
    const size = (0.55 + random() * 0.75) * height;
    blade.position.set(x, heightAt(x, z), z);
    blade.rotation.y = random() * Math.PI * 2;
    blade.scale.set(1.3, size, 1.3);
    blade.updateMatrix();
    grass.setMatrixAt(planted, blade.matrix);
    grass.setColorAt(planted, tint.setHSL(0.2 + random() * 0.06, 0.55, 0.26 + random() * 0.16));
    planted++;
  }
  grass.receiveShadow = false;
  scene.add(grass);
  culler.add(grass, cx, cz, 0, 170);
}

function buildStones(scene, { colliders }) {
  const group = new THREE.Group();
  const stone = paint(0x5f5b52, { roughness: 1 });
  stones.forEach(([x, z], i) => {
    box(group, stone, [0.26, 0.75, 0.24], [x, heightAt(x, z) + 0.2, z], [0.06 * (i % 3), i, 0.08]);
    colliders.add({ x, z, hw: 0.13, hd: 0.13 });
  });
  scene.add(flatten(group));
}

const LITTER = [0xe8e6df, 0xc0392b, 0xd9d4c4, 0x3f6fa8];
function buildLitter(scene) {
  const random = createRandom(88);
  const group = new THREE.Group();
  const colors = LITTER.map((color) => paint(color));
  for (let i = 0; i < 16; i++) {
    const [x, z] = localFrame(...plaque, laneYaw)(random() * 2.4 - 0.2, random() * -9 + 4);
    box(group, colors[i % 4], [0.12 + random() * 0.14, 0.03, 0.1 + random() * 0.08], [x, heightAt(x, z) + 0.09, z], [0, random() * 6, random() * 0.3]);
  }
  scene.add(flatten(group));
}

export function buildJunction(scene, context) {
  const sheet = paint(0x8b8279, { map: context.materials.sheet.map, metalness: 0.2, side: THREE.DoubleSide });
  const rusty = paint(0x6b5c50, { side: THREE.DoubleSide });
  buildSurfaces(scene, context);
  place(scene, context, kioskModel(rusty), kiosk, laneYaw, [1.9, 2.3]);
  place(scene, context, blueBoxModel(rusty), blueBox, laneYaw, [1.5, 1.7]);
  place(scene, context, stallModel(sheet), stall, laneYaw, [2.4, 5]);
  place(scene, context, cartModel(rusty), cart, laneYaw, [1.3, 2.4]);
  place(scene, context, plaqueModel(), plaque, 0.75, [1.6, 0.2]);
  place(scene, context, bareTreeModel(), bareTree, 0, [0.8, 0.8]);
  buildStones(scene, context);
  buildLitter(scene);
  tallGrass.forEach((patch) => buildTallGrass(scene, context, patch));
}

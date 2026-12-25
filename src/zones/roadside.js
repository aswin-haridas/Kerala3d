import * as THREE from 'three';
import { createBatch, localFrame } from '../batch.js';
import { geo, heightAt } from '../mapData.js';
import { frames, resample } from '../polyline.js';
import { beam, createRandom, drape, drapeArea, flatten, polygonGeometry, sweep } from '../shapes.js';
import { createSignTexture } from '../textures.js';
import { box, paint, place } from './junction.js';
import { machansModel } from './machans.js';
import { createTexture } from './materials.js';
import { metroJuiceModel } from './metroJuice.js';
import { ROAD_POLES, roadClearance, ROAD_POLE_LINKS, spanWires, wireMesh } from './roads.js';
import { containerModel, propertyBoardModel, teaShopBoardModel, travellerVanModel, yardGateModel } from './yardProps.js';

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

function buildGreenery(scene, { culler, species }) {
  const [geometry, material] = species.shrub.near[0];
  const random = createRandom(417);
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
  scene.add(mesh);
  culler.add(mesh, oldWall[0][0], oldWall[0][1], 0, 300);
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

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { UNREFLECTED_LAYER } from '../batch.js';
import { flatten, mergePaint } from '../shapes.js';
import { moulded, splitFaces } from './bodywork.js';

export function createAutoMesh(bodyColor = 0xf5be14) {
  const g = new THREE.Group();
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x14171a, roughness: 0.32, metalness: 0.35 });
  const paintMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.3, metalness: 0.22 });
  const canvasRoofMat = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.88 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.14 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.92 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x7cb8cc, roughness: 0.1, transparent: true, opacity: 0.72 });

  const tub = new THREE.Mesh(rounded(1.34, 0.66, 2.35, 0.14), blackMat);
  tub.position.set(0, 0.56, -0.1);
  tub.castShadow = true;
  g.add(tub);

  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.64, 0.72, 16), blackMat);
  nose.scale.set(1.0, 1, 0.82);
  nose.position.set(0, 0.66, 1.02);
  g.add(nose);

  const cabin = new THREE.Mesh(rounded(1.3, 0.82, 1.75, 0.12), paintMat);
  cabin.position.set(0, 1.24, -0.35);
  cabin.castShadow = true;
  g.add(cabin);

  const roofShape = new THREE.Shape();
  roofShape.moveTo(-0.67, 0);
  roofShape.quadraticCurveTo(0, 0.42, 0.67, 0);
  roofShape.lineTo(0.67, -0.05);
  roofShape.quadraticCurveTo(0, 0.34, -0.67, -0.05);
  roofShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
    depth: 1.98,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  roofGeo.translate(0, 0, -0.99);
  const roof = new THREE.Mesh(roofGeo, canvasRoofMat);
  roof.position.set(0, 1.66, -0.18);
  roof.castShadow = true;
  g.add(roof);

  const ws = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.62, 0.06), glassMat);
  ws.position.set(0, 1.32, 0.78);
  ws.rotation.x = -0.18;
  g.add(ws);

  [[0, 0.26, 1.08], [-0.66, 0.26, -0.82], [0.66, 0.26, -0.82]].forEach(([wx, wy, wz]) => {
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.17, 16), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.position.set(wx, wy, wz);
    g.add(tire);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.19, 12), chromeMat);
    rim.rotation.z = Math.PI / 2;
    rim.position.set(wx, wy, wz);
    g.add(rim);
  });

  [-0.46, 0.46].forEach((tx) => {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.08), new THREE.MeshBasicMaterial({ color: 0xdc2626 }));
    tl.position.set(tx, 0.64, -1.29);
    g.add(tl);
  });
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.04), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
  plate.position.set(0, 0.56, -1.3);
  g.add(plate);

  g.add(autoRiders());

  return g;
}

let sharedAutoRiders = null;

function buildAutoRiders() {
  const riders = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0x9b6644, roughness: 0.64, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x171412, roughness: 0.88 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.35 });
  const driverShirt = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.78 });
  const passShirt = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.76 });
  const pantMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.86 });

  const makePerson = (shirtMat, x, y, z, isDriver = false) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);

    const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.14, 4, 8), pantMat);
    hips.rotation.z = Math.PI / 2;
    hips.position.set(0, 0.08, 0.02);
    p.add(hips);
    [-0.095, 0.095].forEach((lx) => {
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.24, 4, 8), pantMat);
      thigh.rotation.x = Math.PI / 2;
      thigh.position.set(lx, 0.10, 0.16);
      p.add(thigh);
      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.24, 4, 8), pantMat);
      shin.position.set(lx, -0.02, 0.28);
      p.add(shin);
    });

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.26, 5, 10), shirtMat);
    torso.scale.set(1.12, 1.0, 0.76);
    torso.position.set(0, 0.30, 0);
    p.add(torso);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.018, 5, 10), shirtMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.47, 0.01);
    p.add(collar);

    [-0.19, 0.19].forEach((ax) => {
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.072, 8, 7), shirtMat);
      shoulder.position.set(ax, 0.41, 0.01);
      p.add(shoulder);

      const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.18, 4, 8), shirtMat);
      upperArm.position.set(ax * 1.02, 0.31, isDriver ? 0.08 : 0.05);
      upperArm.rotation.x = isDriver ? -0.62 : -0.35;
      p.add(upperArm);

      const foreArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.040, 0.17, 4, 8), skinMat);
      foreArm.position.set(ax * 0.90, isDriver ? 0.26 : 0.19, isDriver ? 0.22 : 0.15);
      foreArm.rotation.x = isDriver ? -1.15 : -0.85;
      p.add(foreArm);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.036, 7, 6), skinMat);
      hand.position.set(ax * 0.78, isDriver ? 0.27 : 0.15, isDriver ? 0.32 : 0.22);
      p.add(hand);
    });

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.10, 8), skinMat);
    neck.position.set(0, 0.50, 0.01);
    p.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.118, 10, 8), skinMat);
    head.scale.set(0.92, 1.08, 0.98);
    head.position.set(0, 0.62, 0.01);
    p.add(head);

    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.124, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat
    );
    hair.scale.set(0.94, 1.05, 1.0);
    hair.position.set(0, 0.635, -0.012);
    p.add(hair);

    [-0.038, 0.038].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 5, 5), eyeMat);
      eye.position.set(ex, 0.635, 0.108);
      p.add(eye);
    });

    return p;
  };

  riders.add(makePerson(driverShirt, 0, 0.72, 0.30, true));
  riders.add(makePerson(passShirt, -0.22, 0.76, -0.45, false));
  return mergePaint(riders);
}

const autoRiders = () => (sharedAutoRiders ??= buildAutoRiders()).clone();

const standard = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const rounded = (width, height, depth, radius) => new RoundedBoxGeometry(width, height, depth, 2, radius);
const SIDES = [-1, 1];

const CAR_BODY = moulded([
  [-1.93, 0.46, 0.8, 0.66], [-1.84, 0.34, 0.94, 0.8], [-1.5, 0.27, 1, 0.85], [-0.6, 0.25, 1, 0.88], [0.4, 0.25, 0.98, 0.88],
  [1, 0.26, 0.94, 0.87], [1.5, 0.29, 0.84, 0.84], [1.82, 0.35, 0.72, 0.76], [1.94, 0.44, 0.6, 0.62],
], { squareness: 6 });
const CAR_CABIN = moulded([
  [-1.72, 0.8, 0.96, 0.7], [-1.45, 0.8, 1.22, 0.76], [-1.1, 0.8, 1.45, 0.79], [-0.4, 0.8, 1.52, 0.8],
  [0.2, 0.8, 1.46, 0.79], [0.7, 0.8, 1.2, 0.77], [1.12, 0.8, 0.94, 0.72],
], { squareness: 5, lean: 0.2 });
const isCarGlass = (x, y, z) => {
  const onSlope = (z > 0.27 || z < -1.13) && Math.abs(x) < 0.56 && y > 0.98;
  const onSide = Math.abs(x) > 0.58 && y > 1.02 && y < 1.37 && z > -1.15 && z < 0.42 && Math.abs(z + 0.32) > 0.05;
  return onSlope || onSide;
};
const [CAR_GLASS, CAR_ROOF] = splitFaces(CAR_CABIN, isCarGlass);

function buildCar(color) {
  const car = new THREE.Group();
  const paint = standard(color, 0.26, 0.35);
  const glass = standard(0x10191f, 0.06, 0.6);
  const dark = standard(0x16181a, 0.75);
  const lamp = standard(0xf4f1e2, 0.12, 0.2);
  const tail = standard(0xa31818, 0.2);
  const plate = standard(0xf3f3ee, 0.6);
  part(car, CAR_BODY, paint, 0, 0, 0);
  part(car, CAR_ROOF, paint, 0, 0, 0);
  part(car, CAR_GLASS, glass, 0, 0, 0);
  part(car, rounded(1.1, 0.13, 0.12, 0.05), dark, 0, 0.62, 1.88);
  part(car, rounded(1.2, 0.12, 0.12, 0.05), dark, 0, 0.42, 1.84);
  part(car, rounded(0.46, 0.11, 0.02, 0.008), plate, 0, 0.47, 1.94);
  part(car, rounded(0.46, 0.11, 0.02, 0.008), plate, 0, 0.62, -1.94);
  SIDES.forEach((side) => {
    part(car, rounded(0.34, 0.14, 0.26, 0.06), lamp, side * 0.57, 0.7, 1.75).rotation.y = side * 0.35;
    part(car, rounded(0.26, 0.2, 0.2, 0.06), tail, side * 0.6, 0.82, -1.8).rotation.y = side * -0.3;
    part(car, rounded(0.2, 0.13, 0.1, 0.045), paint, side * 0.92, 1.03, 0.55);
    part(car, rounded(0.03, 0.05, 2.1, 0.012), dark, side * 0.885, 0.36, 0);
    [0.05, -0.8].forEach((z) => part(car, rounded(0.03, 0.03, 0.16, 0.012), dark, side * 0.87, 0.86, z));
  });
  addWheels(car, 0.32, [[-0.78, 1.2], [0.78, 1.2], [-0.78, -1.2], [0.78, -1.2]]);
  return car;
}

function buildBus(color = 0x16a34a) {
  const bus = new THREE.Group();
  const paint = standard(color, 0.32, 0.2);
  const stripe = standard(0xf8fafc, 0.35);
  const glass = standard(0x141d26, 0.08, 0.4);
  const dark = standard(0x181a1d, 0.8);
  const lamp = standard(0xf4f1e2, 0.15, 0.2);
  const tail = standard(0xa31818, 0.25);
  const board = standard(0xe9b21c, 0.6);
  part(bus, rounded(2.45, 2.7, 9.2, 0.2), paint, 0, 1.78, 0);
  part(bus, rounded(2.49, 0.34, 8.9, 0.02), stripe, 0, 1.42, 0);
  part(bus, rounded(2.1, 1.05, 0.12, 0.05), glass, 0, 2.2, 4.57);
  part(bus, rounded(1.9, 0.75, 0.12, 0.05), glass, 0, 2.3, -4.57);
  part(bus, rounded(1.7, 0.26, 0.12, 0.04), board, 0, 2.9, 4.56);
  part(bus, rounded(2.3, 0.3, 0.2, 0.08), dark, 0, 0.58, 4.58);
  part(bus, rounded(2.3, 0.3, 0.2, 0.08), dark, 0, 0.58, -4.58);
  part(bus, rounded(1.5, 0.14, 4.6, 0.06), stripe, 0, 3.17, -0.6);
  SIDES.forEach((side) => {
    for (let i = 0; i < 7; i++) part(bus, rounded(0.06, 0.78, 1.02, 0.025), glass, side * 1.215, 2.28, 3.45 - i * 1.17);
    part(bus, rounded(0.36, 0.26, 0.12, 0.05), lamp, side * 0.86, 0.98, 4.57);
    part(bus, rounded(0.22, 0.4, 0.1, 0.04), tail, side * 0.96, 1.05, -4.58);
    part(bus, rounded(0.1, 0.36, 0.2, 0.04), dark, side * 1.36, 2.3, 4.5);
  });
  addWheels(bus, 0.48, [[-1.1, 2.9], [1.1, 2.9], [-1.1, -2.7], [1.1, -2.7]]);
  return bus;
}

function part(group, geometry, material, x, y, z) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

const WHEEL_WIDTH = 0.24;
const TYRE_PROFILE = [[0.6, -0.42], [0.92, -0.5], [1, -0.36], [1, 0.36], [0.92, 0.5], [0.6, 0.42]];
const wheelCache = new Map();
let wheelMats = null;

function getWheelAssets(radius) {
  wheelMats ??= {
    rubber: standard(0x181a1d, 0.92),
    metal: standard(0xaab0b6, 0.35, 0.7),
    shade: standard(0x08090a, 1),
  };
  if (!wheelCache.has(radius)) {
    wheelCache.set(radius, {
      tyre: new THREE.LatheGeometry(TYRE_PROFILE.map(([out, along]) => new THREE.Vector2(out * radius, along * WHEEL_WIDTH)), 16).rotateZ(Math.PI / 2),
      hub: new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, WHEEL_WIDTH * 0.9, 12).rotateZ(Math.PI / 2),
      cap: new THREE.CylinderGeometry(radius * 0.2, radius * 0.24, WHEEL_WIDTH * 0.98, 8).rotateZ(Math.PI / 2),
      arch: new THREE.CylinderGeometry(radius * 1.16, radius * 1.16, WHEEL_WIDTH * 0.84, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2),
    });
  }
  return { ...wheelMats, ...wheelCache.get(radius) };
}

function addWheels(group, radius, places, { arches = true } = {}) {
  const { rubber, metal, shade, tyre, hub, cap, arch } = getWheelAssets(radius);
  places.forEach(([x, z]) => {
    part(group, tyre, rubber, x, radius, z);
    part(group, hub, metal, x, radius, z);
    part(group, cap, shade, x, radius, z);
    if (arches) part(group, arch, shade, x, radius, z);
  });
}

function buildTruck(color) {
  const truck = new THREE.Group();
  const cab = standard(color, 0.35, 0.2);
  const load = standard(0xb8763a, 0.75);
  const rib = standard(0x8f5626, 0.8);
  const glass = standard(0x141d26, 0.08, 0.4);
  const dark = standard(0x181a1d, 0.8);
  const lamp = standard(0xf4f1e2, 0.15, 0.2);
  const tail = standard(0xa31818, 0.25);
  const board = standard(0xe9b21c, 0.6);
  part(truck, rounded(2.36, 2.3, 1.95, 0.2), cab, 0, 1.68, 3.2);
  part(truck, rounded(2.06, 0.82, 0.12, 0.05), glass, 0, 2.12, 4.14);
  part(truck, rounded(2.1, 0.34, 0.5, 0.1), board, 0, 2.86, 3.7);
  part(truck, rounded(1.3, 0.42, 0.1, 0.04), dark, 0, 1.3, 4.16);
  part(truck, rounded(2.4, 0.3, 0.26, 0.09), dark, 0, 0.72, 4.16);
  part(truck, rounded(2.46, 2.1, 5.9, 0.06), load, 0, 2.1, -0.9);
  part(truck, rounded(1.1, 0.35, 7.6, 0.05), dark, 0, 0.8, 0);
  part(truck, rounded(2.3, 0.16, 0.14, 0.05), dark, 0, 0.62, -3.86);
  SIDES.forEach((side) => {
    part(truck, rounded(0.06, 0.66, 0.9, 0.025), glass, side * 1.17, 2.14, 3.35);
    part(truck, rounded(0.32, 0.24, 0.12, 0.05), lamp, side * 0.86, 1.22, 4.15);
    part(truck, rounded(0.24, 0.18, 0.1, 0.04), tail, side * 0.98, 0.86, -3.86);
    part(truck, rounded(0.1, 0.4, 0.2, 0.04), dark, side * 1.32, 2.2, 4);
    for (let i = 0; i < 8; i++) part(truck, rounded(0.08, 2.12, 0.1, 0.03), rib, side * 1.24, 2.1, 1.9 - i * 0.8);
    [1.15, 2.1, 3.08].forEach((y) => part(truck, rounded(0.08, 0.1, 5.9, 0.03), rib, side * 1.25, y, -0.9));
  });
  addWheels(truck, 0.5, [[-1.08, 3], [1.08, 3], [-1.08, -1.6], [1.08, -1.6], [-1.08, -2.8], [1.08, -2.8]]);
  return truck;
}

function limb(group, material, radius, from, to) {
  const [start, end] = [from, to].map((point) => new THREE.Vector3(...point));
  const along = end.clone().sub(start);
  const mesh = part(group, new THREE.CapsuleGeometry(radius, along.length(), 4, 12), material, ...start.add(end).multiplyScalar(0.5).toArray());
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize());
}

// Sits astride the seat at z = back; without hands on the bars it is a passenger holding on.
function addRider(group, shirtColor, helmetColor, { hands = null, feet = 0.4, back = -0.2, seat = 0.94 } = {}) {
  const shirt = standard(shirtColor, 0.8);
  const trousers = standard(0x2a3140, 0.85);
  const skin = standard(0x9b6644, 0.65);
  const shoe = standard(0x15171a, 0.7);
  const helmet = standard(helmetColor, 0.3);
  const visor = standard(0x0c1216, 0.1);
  limb(group, trousers, 0.13, [-0.06, seat + 0.03, back], [0.06, seat + 0.03, back]);
  limb(group, shirt, 0.15, [0, seat + 0.14, back], [0, seat + 0.4, back + 0.07]);
  limb(group, shirt, 0.075, [-0.15, seat + 0.45, back + 0.08], [0.15, seat + 0.45, back + 0.08]);
  limb(group, skin, 0.05, [0, seat + 0.5, back + 0.09], [0, seat + 0.6, back + 0.1]);
  SIDES.forEach((side) => {
    const [reach, handY, handZ] = hands ?? [0.13, seat + 0.18, back + 0.34];
    const elbow = [side * 0.29, (seat + 0.45 + handY) / 2 - 0.06, (back + 0.08 + handZ) / 2 - 0.03];
    limb(group, trousers, 0.075, [side * 0.1, seat, back], [side * 0.19, seat - 0.06, back + 0.38]);
    limb(group, trousers, 0.058, [side * 0.19, seat - 0.06, back + 0.38], [side * 0.17, feet + 0.06, back + 0.3]);
    limb(group, shoe, 0.045, [side * 0.17, feet, back + 0.27], [side * 0.17, feet, back + 0.42]);
    limb(group, shirt, 0.055, [side * 0.2, seat + 0.44, back + 0.08], elbow);
    limb(group, skin, 0.04, elbow, [side * reach, handY, handZ]);
  });
  part(group, new THREE.SphereGeometry(0.135, 14, 10).scale(0.92, 1.05, 1.08), helmet, 0, seat + 0.72, back + 0.1);
  part(group, new THREE.SphereGeometry(0.137, 14, 6, Math.PI * 0.2, Math.PI * 0.6, Math.PI * 0.36, Math.PI * 0.26).scale(0.94, 1.05, 1.1), visor, 0, seat + 0.72, back + 0.105);
}

const RIDER_SHIRTS = [0xd9d4c7, 0x3f6f9c, 0xa33b33, 0x4c7a4a, 0xe0a93b, 0x2b2f3a];
const RIDER_HELMETS = [0x1c1f24, 0xb3261e, 0xe8e6df, 0x24344d];
const riderCache = [];
function mopedRiders(i) {
  const look = i % 6;
  return (riderCache[look] ??= (() => {
    const riders = new THREE.Group();
    addRider(riders, RIDER_SHIRTS[look], RIDER_HELMETS[look % 4], { hands: MOPED_HANDS, back: -0.14, seat: 0.86, feet: 0.36 });
    if (look % 3 === 1) addRider(riders, RIDER_SHIRTS[(look + 2) % 6], RIDER_HELMETS[(look + 1) % 4], { back: -0.5, seat: 0.88, feet: 0.36 });
    return mergePaint(riders);
  })()).clone();
}
const MOPED_HANDS = [0.3, 1.04, 0.16];

function buildBike(color) {
  const bike = new THREE.Group();
  const paint = standard(color, 0.28, 0.4);
  const metal = standard(0x9aa0a6, 0.35, 0.7);
  const dark = standard(0x1c1f24, 0.5);
  const lamp = standard(0xf4f1e2, 0.15, 0.2);
  part(bike, new THREE.SphereGeometry(0.2, 20, 14).scale(0.8, 0.75, 1.5), paint, 0, 0.86, 0.22);
  part(bike, rounded(0.24, 0.12, 0.7, 0.055), dark, 0, 0.86, -0.32);
  part(bike, rounded(0.24, 0.3, 0.4, 0.09), metal, 0, 0.5, 0.05);
  part(bike, new THREE.SphereGeometry(0.1, 16, 12), lamp, 0, 0.95, 0.62);
  limb(bike, metal, 0.03, [0, 0.3, 0.68], [0, 1.02, 0.5]);
  limb(bike, dark, 0.02, [-0.34, 1.06, 0.44], [0.34, 1.06, 0.44]);
  limb(bike, metal, 0.04, [0.15, 0.36, 0.1], [0.15, 0.4, -0.72]);
  addRider(bike, 0x9fb4c9, 0x1c1f24, { hands: [0.3, 1.07, 0.4], feet: 0.42 });
  addWheels(bike, 0.3, [[0, 0.66], [0, -0.62]], { arches: false });
  bike.children.slice(-6).forEach((wheel) => wheel.scale.set(0.45, 1, 1));
  return bike;
}

const VEHICLES = {
  car: { build: buildCar, hw: 0.9, hd: 1.9 },
  bus: { build: buildBus, hw: 1.25, hd: 4.6 },
  truck: { build: buildTruck, hw: 1.25, hd: 4.2 },
  bike: { build: buildBike, hw: 0.35, hd: 0.95 },
  auto: { build: createAutoMesh, hw: 0.68, hd: 1.3 },
};

const vehicleCache = new Map();
export const createParkedVehicle = (kind, color) => {
  const key = `${kind}:${color}`;
  if (!vehicleCache.has(key)) vehicleCache.set(key, flatten(VEHICLES[kind].build(color)));
  return vehicleCache.get(key).clone();
};

const PAINTS = [0xf4f5f5, 0xb9bec4, 0x8f1d1d, 0x24344d, 0xe8e6df, 0x3c4146, 0xc9502b, 0x2d6a8e];
const HIGHWAY_MIX = ['car', 'bike', 'truck', 'car', 'bus', 'auto', 'car', 'bike', 'car', 'truck', 'auto', 'car', 'bike', 'bus'];
const HIGHWAY_SPEEDS = { car: 16, bike: 13, truck: 10.5, bus: 11.5, auto: 9 };
const BUS_PAINTS = [0xb8232c, 0x1c6fb0, 0xf0efe8, 0x16866a];

const LIGHT_LAYOUT = {
  car: {
    head: [[-0.55, 0.6, 1.78], [0.55, 0.6, 1.78]],
    headSize: [0.26, 0.11, 0.04],
    tail: [[-0.6, 0.72, -1.83], [0.6, 0.72, -1.83]],
    tailSize: [0.22, 0.12, 0.04],
  },
  bus: {
    head: [[-0.86, 0.98, 4.78], [0.86, 0.98, 4.78]],
    headSize: [0.36, 0.24, 0.12],
    tail: [[-0.96, 1.05, -4.78], [0.96, 1.05, -4.78]],
    tailSize: [0.24, 0.36, 0.12],
  },
  truck: {
    head: [[-0.86, 1.22, 4.02], [0.86, 1.22, 4.02]],
    headSize: [0.32, 0.22, 0.12],
    tail: [[-0.98, 0.86, -3.96], [0.98, 0.86, -3.96]],
    tailSize: [0.24, 0.18, 0.1],
  },
  bike: {
    head: [[0, 0.79, 0.53]],
    headSize: [0.1, 0.1, 0.04],
    tail: [[0, 0.68, -0.95]],
    tailSize: [0.09, 0.06, 0.03],
  },
  auto: {
    head: [[0, 0.86, 1.02]],
    headSize: [0.13, 0.13, 0.05],
    tail: [[-0.46, 0.64, -1.32], [0.46, 0.64, -1.32]],
    tailSize: [0.18, 0.12, 0.09],
  },
};

const trafficHeadLightMat = new THREE.MeshStandardMaterial({
  color: 0xfff8dc,
  emissive: 0xffe8a3,
  emissiveIntensity: 0,
  roughness: 0.15,
  metalness: 0.1,
});
const trafficTailLightMat = new THREE.MeshStandardMaterial({
  color: 0xef4444,
  emissive: 0xdc2626,
  emissiveIntensity: 0,
  roughness: 0.2,
  metalness: 0.05,
});

const placedBoxes = (size, places) => mergeGeometries(places.map((place) => new THREE.BoxGeometry(...size).translate(...place)));

const lightCache = new Map();
function lightsOf(kind) {
  if (!lightCache.has(kind)) {
    const { headSize, head, tailSize, tail } = LIGHT_LAYOUT[kind];
    lightCache.set(kind, new THREE.Group().add(
      new THREE.Mesh(placedBoxes(headSize, head), trafficHeadLightMat),
      new THREE.Mesh(placedBoxes(tailSize, tail), trafficTailLightMat),
    ));
  }
  return lightCache.get(kind).clone();
}

const SIMPLE_FROM = 60;
const HIDDEN_FROM = 500;
const SWITCH_SLACK = 0.08;
function fitBody(entry, body, simpleBody = null, riders = null) {
  const vehicle = entry.mesh;
  vehicle.clear();
  vehicle.levels.length = 0;
  const dressed = (shape) => new THREE.Group().add(...[shape, lightsOf(entry.kind), riders?.clone()].filter(Boolean));
  vehicle.addLevel(dressed(body), 0);
  if (simpleBody) vehicle.addLevel(dressed(simpleBody), SIMPLE_FROM, SWITCH_SLACK);
  vehicle.addLevel(new THREE.Object3D(), HIDDEN_FROM, SWITCH_SLACK);
  vehicle.traverse((part) => part.layers.set(UNREFLECTED_LAYER));
}

export function setTrafficLightGlow(headlightIntensity = 0, taillightIntensity = 0) {
  trafficHeadLightMat.emissiveIntensity = headlightIntensity;
  trafficTailLightMat.emissiveIntensity = taillightIntensity;
}

export function reactToHorn(traffic = [], x = 0, z = 0, radius = 26) {
  const r2 = radius * radius;
  let count = 0;
  for (let i = 0; i < traffic.length; i++) {
    const entry = traffic[i];
    const ex = entry.box ? entry.box.x : entry.mesh.position.x;
    const ez = entry.box ? entry.box.z : entry.mesh.position.z;
    const dx = ex - x;
    const dz = ez - z;
    if (dx * dx + dz * dz <= r2) {
      entry.hornYield = Math.max(entry.hornYield || 0, 1.6);
      count++;
    }
  }
  return count;
}

export function buildTraffic(scene, traffic, { highway, laneWidth, carriagewayOffset, homeRoad, townRoutes = [] }) {
  const byKind = { auto: [], car: [], bus: [], truck: [], bike: [] };
  const add = (kind, paint, route) => {
    const { hw, hd } = VEHICLES[kind];
    const mesh = new THREE.LOD();
    const entry = {
      mesh,
      kind,
      wheels: [],
      hornYield: 0,
      wheelRadius: kind === 'bus' ? 0.5 : kind === 'truck' ? 0.5 : 0.32,
      ...route,
      box: { x: 0, z: 0, hw, hd, vx: 0, vz: 0 },
    };
    fitBody(entry, createParkedVehicle(kind, paint));
    byKind[kind].push(entry);
    scene.add(mesh);
    traffic.push(entry);
  };

  [-1, 1].forEach((side) => HIGHWAY_MIX.forEach((kind, i) => {
    const slow = HIGHWAY_SPEEDS[kind] < 12 ? 1 : -1;
    add(kind, kind === 'bus' ? BUS_PAINTS[(i + (side > 0 ? 1 : 0)) % 4] : PAINTS[(i * 3 + (side > 0 ? 2 : 0)) % PAINTS.length], {
      curve: highway,
      roams: true,
      t: (i + (side > 0 ? 0.4 : 0)) / HIGHWAY_MIX.length,
      speed: HIGHWAY_SPEEDS[kind],
      dir: -side,
      laneOffset: side * (carriagewayOffset + slow * laneWidth * 0.5),
    });
  }));
  [['auto', 0xf5be14, 0.2, 1], ['bike', 0x8f1d1d, 0.42, -1], ['auto', 0xf5be14, 0.7, -1], ['bike', 0x24344d, 0.9, 1]]
    .forEach(([kind, paint, t, dir]) => add(kind, paint, { curve: homeRoad, t, speed: 5.5, dir, laneOffset: -dir * 1.35 }));

  townRoutes.forEach((route, rIdx) => {
    if (!route?.curve) return;
    const kinds = Array.isArray(route.kinds) && route.kinds.length ? route.kinds : ['auto', 'bike', 'car', 'bus'];
    const count = Math.max(1, route.count ?? kinds.length);
    const baseOffset = route.laneOffset ?? 1.8;
    for (let i = 0; i < count; i++) {
      const kind = VEHICLES[kinds[i % kinds.length]] ? kinds[i % kinds.length] : 'auto';
      const dir = route.dir ?? (i % 2 === 0 ? 1 : -1);
      const paint = kind === 'auto'
        ? 0xf5be14
        : kind === 'bus'
          ? BUS_PAINTS[(i + rIdx) % BUS_PAINTS.length]
          : PAINTS[(i * 2 + rIdx * 3) % PAINTS.length];
      add(kind, paint, {
        curve: route.curve,
        t: ((i + 0.15) / count + rIdx * 0.13) % 1,
        speed: route.speed ?? Math.round((HIGHWAY_SPEEDS[kind] || 10) * 0.55 * 10) / 10,
        dir,
        laneOffset: route.dir != null ? baseOffset : -dir * Math.abs(baseOffset),
      });
    }
  });

  upgradeTrafficModels(byKind);
}

function downscaleTexture(texture, maxSize = 512) {
  const img = texture?.image;
  if (!img || !img.width || !img.height || (img.width <= maxSize && img.height <= maxSize)) return;
  const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close?.();
  texture.dispose();
  texture.image = canvas;
  texture.anisotropy = 2;
  texture.needsUpdate = true;
}

const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'];
const loader = new GLTFLoader();

function loadNormalizedModel(url, targetLength, onReady) {
  loader.load(url, ({ scene: model }) => {
    const seen = new Set();
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    model.scale.setScalar(targetLength / Math.max(size.x, size.z, 0.001));
    if (size.x > size.z) model.rotation.y = Math.PI / 2;
    const box = new THREE.Box3().setFromObject(model);
    const centre = box.getCenter(new THREE.Vector3());
    model.position.sub(new THREE.Vector3(centre.x, box.min.y, centre.z));
    model.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((mat) => TEXTURE_SLOTS.forEach((slot) => {
        const tex = mat?.[slot];
        if (!tex || seen.has(tex)) return;
        seen.add(tex);
        downscaleTexture(tex, 256);
      }));
    });
    onReady(simplifyVehicle(model), simplified(new THREE.Group().add(model)));
  }, undefined, () => {});
}

function pixelsOf({ image }) {
  const { width, height } = image;
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

const wrapTo = (value, size) => Math.min(size - 1, Math.floor((value - Math.floor(value)) * size));

function paintFromMaterial(geometry, { color, map }) {
  const { position, uv } = geometry.attributes;
  const pixels = map?.image && uv ? pixelsOf(map) : null;
  const colors = new Float32Array(position.count * 3);
  const shade = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    shade.set(0xffffff);
    if (pixels) {
      const { width, height, data } = pixels;
      const at = (wrapTo(uv.getY(i), height) * width + wrapTo(uv.getX(i), width)) * 4;
      shade.setRGB(data[at] / 255, data[at + 1] / 255, data[at + 2] / 255, THREE.SRGBColorSpace);
    }
    shade.multiply(color).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.deleteAttribute('uv');
  return geometry;
}

const simpleMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
function simplified(model) {
  const painted = flatten(model).children.map(({ geometry, material }) => paintFromMaterial(geometry, material));
  const mesh = new THREE.Mesh(mergeGeometries(painted), simpleMaterial);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const isWheel = ({ name }) => /wheel|roda_/i.test(name);

function simplifyVehicle(model) {
  model.updateMatrixWorld(true);
  const template = new THREE.Group();
  const body = mergePaint(model, { skip: isWheel });
  model.matrixWorld.decompose(body.position, body.quaternion, body.scale);
  template.add(body);
  model.traverse((node) => {
    if (!isWheel(node) || isWheel(node.parent)) return;
    const wheel = mergePaint(node, { plain: () => true });
    wheel.name = 'wheel';
    node.matrixWorld.decompose(wheel.position, wheel.quaternion, wheel.scale);
    template.add(wheel);
  });
  return template;
}

function useModel(entries, model, simpleBody, ridersFor = () => null) {
  entries.forEach((entry, i) => {
    const body = model.clone(true);
    entry.wheels = body.children.filter(isWheel);
    fitBody(entry, body, simpleBody.clone(), ridersFor(i));
  });
}

function upgradeTrafficModels(byKind) {
  loadNormalizedModel('models/tuktuk/indian-auto-rickshaw.glb', 2.65, (model, simpleBody) => {
    useModel(byKind.auto, model, simpleBody, autoRiders);
  });
  loadNormalizedModel('models/vehicles/city-bus.glb', 9.6, (model, simpleBody) => useModel(byKind.bus, model, simpleBody));
  loadNormalizedModel('models/vehicles/cargo-truck.glb', 8.0, (model, simpleBody) => useModel(byKind.truck, model, simpleBody));
  loadNormalizedModel('models/vehicles/moped.glb', 1.85, (model, simpleBody) => useModel(byKind.bike, model, simpleBody, mopedRiders));
  loadNormalizedModel('models/vehicles/1980s-hatchback.glb', 3.7, (model, simpleBody) => useModel(byKind.car.filter((_, i) => i % 3 !== 1), model, simpleBody));
  loadNormalizedModel('models/vehicles/off-road-4x4.glb', 4.1, (model, simpleBody) => useModel(byKind.car.filter((_, i) => i % 3 === 1), model, simpleBody));
}

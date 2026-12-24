import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { flatten } from '../shapes.js';

export function createAutoMesh(bodyColor = 0xf5be14) {
  const g = new THREE.Group();
  const blackMat = new THREE.MeshPhysicalMaterial({ color: 0x14171a, roughness: 0.3, metalness: 0.35, clearcoat: 0.8 });
  const paintMat = new THREE.MeshPhysicalMaterial({ color: bodyColor, roughness: 0.28, metalness: 0.22, clearcoat: 0.9 });
  const canvasRoofMat = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.88 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.14 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.92 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x7cb8cc, roughness: 0.08, clearcoat: 1.0, transparent: true, opacity: 0.72 });

  const tub = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.66, 2.35), blackMat);
  tub.position.set(0, 0.56, -0.1);
  tub.castShadow = true;
  g.add(tub);

  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.64, 0.72, 16), blackMat);
  nose.scale.set(1.0, 1, 0.82);
  nose.position.set(0, 0.66, 1.02);
  g.add(nose);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.82, 1.75), paintMat);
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

  addAutoRiders(g);

  return g;
}

function addAutoRiders(group) {
  const skinMat = new THREE.MeshStandardMaterial({ color: 0x9b6644, roughness: 0.64, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x171412, roughness: 0.88 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.35 });
  const driverShirt = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.78 });
  const passShirt = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.76 });
  const pantMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.86 });

  const makePerson = (shirtMat, x, y, z, isDriver = false) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);

    const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.14, 10, 18), pantMat);
    hips.rotation.z = Math.PI / 2;
    hips.position.set(0, 0.08, 0.02);
    p.add(hips);
    [-0.095, 0.095].forEach((lx) => {
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.24, 10, 16), pantMat);
      thigh.rotation.x = Math.PI / 2;
      thigh.position.set(lx, 0.10, 0.16);
      p.add(thigh);
      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.24, 10, 16), pantMat);
      shin.position.set(lx, -0.02, 0.28);
      p.add(shin);
    });

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.26, 12, 20), shirtMat);
    torso.scale.set(1.12, 1.0, 0.76);
    torso.position.set(0, 0.30, 0);
    torso.castShadow = true;
    p.add(torso);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.018, 10, 18), shirtMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.47, 0.01);
    p.add(collar);

    [-0.19, 0.19].forEach((ax) => {
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.072, 14, 14), shirtMat);
      shoulder.position.set(ax, 0.41, 0.01);
      p.add(shoulder);

      const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.18, 10, 16), shirtMat);
      upperArm.position.set(ax * 1.02, 0.31, isDriver ? 0.08 : 0.05);
      upperArm.rotation.x = isDriver ? -0.62 : -0.35;
      p.add(upperArm);

      const foreArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.040, 0.17, 10, 16), skinMat);
      foreArm.position.set(ax * 0.90, isDriver ? 0.26 : 0.19, isDriver ? 0.22 : 0.15);
      foreArm.rotation.x = isDriver ? -1.15 : -0.85;
      p.add(foreArm);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 12), skinMat);
      hand.position.set(ax * 0.78, isDriver ? 0.27 : 0.15, isDriver ? 0.32 : 0.22);
      p.add(hand);
    });

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.10, 16), skinMat);
    neck.position.set(0, 0.50, 0.01);
    p.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.118, 20, 20), skinMat);
    head.scale.set(0.92, 1.08, 0.98);
    head.position.set(0, 0.62, 0.01);
    head.castShadow = true;
    p.add(head);

    [-0.108, 0.108].forEach((ex) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), skinMat);
      ear.position.set(ex, 0.615, 0.0);
      p.add(ear);
    });

    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.124, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat
    );
    hair.scale.set(0.94, 1.05, 1.0);
    hair.position.set(0, 0.635, -0.012);
    p.add(hair);

    [-0.038, 0.038].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 8), eyeMat);
      eye.position.set(ex, 0.635, 0.108);
      p.add(eye);
    });

    return p;
  };

  group.add(makePerson(driverShirt, 0, 0.72, 0.30, true));
  group.add(makePerson(passShirt, -0.22, 0.76, -0.45, false));
}

function extrudeSide(outline, width) {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const bevel = { bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.05, bevelSegments: 2 };
  return new THREE.ExtrudeGeometry(shape, { depth: width - 0.16, ...bevel }).translate(0, 0, -width / 2 + 0.08).rotateY(-Math.PI / 2);
}

function buildCar(color) {
  const car = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.35 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x17242c, roughness: 0.08, metalness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.7 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xf4f1e2, roughness: 0.2 });
  const tail = new THREE.MeshStandardMaterial({ color: 0xa31818, roughness: 0.3 });
  part(car, extrudeSide([[-1.86, 0.32], [1.84, 0.32], [1.88, 0.66], [1.72, 0.86], [0.88, 0.98], [-1.74, 1], [-1.9, 0.72]], 1.72), paint, 0, 0, 0);
  part(car, extrudeSide([[-1.68, 0.98], [1, 0.96], [0.3, 1.42], [-1.28, 1.44]], 1.5), glass, 0, 0, 0);
  part(car, extrudeSide([[-1.3, 1.42], [0.3, 1.4], [0.16, 1.5], [-1.14, 1.52]], 1.42), paint, 0, 0, 0);
  [-0.55, 0.35].forEach((z) => part(car, new THREE.BoxGeometry(1.6, 0.46, 0.07), paint, 0, 1.2, z - 0.25));
  part(car, new THREE.BoxGeometry(1.5, 0.2, 0.08), dark, 0, 0.5, 1.92);
  [-0.62, 0.62].forEach((x) => {
    part(car, new THREE.BoxGeometry(0.34, 0.15, 0.1), lamp, x, 0.74, 1.88);
    part(car, new THREE.BoxGeometry(0.24, 0.24, 0.1), tail, x, 0.82, -1.9);
  });
  addWheels(car, 0.31, [[-0.76, 1.18], [0.76, 1.18], [-0.76, -1.2], [0.76, -1.2]]);
  return car;
}

function buildBus(color = 0x16a34a) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.25 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.12 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x181a1d, roughness: 0.92 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(2.45, 2.75, 9.2), bodyMat);
  body.position.y = 1.75;
  body.castShadow = true;
  g.add(body);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.45, 9.25), stripeMat);
  stripe.position.y = 1.45;
  g.add(stripe);

  const winBand = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.95, 8.2), glassMat);
  winBand.position.y = 2.3;
  g.add(winBand);

  [[-1.22, 2.9], [1.22, 2.9], [-1.22, -2.7], [1.22, -2.7]].forEach(([wx, wz]) => {
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.26, 12), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.position.set(wx, 0.46, wz);
    g.add(tire);
  });
  return g;
}

function part(group, geometry, material, x, y, z) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function addWheels(group, radius, places) {
  const rubber = new THREE.MeshStandardMaterial({ color: 0x181a1d, roughness: 0.92 });
  const geometry = new THREE.CylinderGeometry(radius, radius, 0.24, 12).rotateZ(Math.PI / 2);
  places.forEach(([x, z]) => part(group, geometry, rubber, x, radius, z));
}

function buildTruck(color) {
  const truck = new THREE.Group();
  const cab = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.2 });
  const load = new THREE.MeshStandardMaterial({ color: 0xb8763a, roughness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.12 });
  part(truck, new THREE.BoxGeometry(2.4, 2.1, 1.9), cab, 0, 1.75, 3.2);
  part(truck, new THREE.BoxGeometry(2.2, 0.8, 0.1), glass, 0, 2.15, 4.16);
  part(truck, new THREE.BoxGeometry(2.5, 2.2, 5.9), load, 0, 2.05, -0.9);
  part(truck, new THREE.BoxGeometry(1.1, 0.35, 7.6), glass, 0, 0.75, 0);
  addWheels(truck, 0.5, [[-1.1, 3], [1.1, 3], [-1.1, -1.6], [1.1, -1.6], [-1.1, -2.9], [1.1, -2.9]]);
  return truck;
}

function buildBike(color) {
  const bike = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.4 });
  const shirt = new THREE.MeshStandardMaterial({ color: 0x9fb4c9, roughness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.7 });
  part(bike, new THREE.BoxGeometry(0.3, 0.38, 1.1), paint, 0, 0.68, 0);
  part(bike, new THREE.BoxGeometry(0.7, 0.05, 0.05), dark, 0, 1.05, 0.48);
  part(bike, new THREE.CapsuleGeometry(0.17, 0.45, 4, 8), shirt, 0, 1.2, -0.12);
  part(bike, new THREE.BoxGeometry(0.42, 0.18, 0.55), dark, 0, 0.88, 0.05);
  part(bike, new THREE.SphereGeometry(0.15, 10, 8), dark, 0, 1.68, -0.08);
  addWheels(bike, 0.3, [[0, 0.62], [0, -0.62]]);
  bike.children.slice(-2).forEach((wheel) => wheel.scale.set(0.45, 1, 1));
  return bike;
}

const VEHICLES = {
  car: { build: buildCar, hw: 0.9, hd: 1.9 },
  bus: { build: buildBus, hw: 1.25, hd: 4.6 },
  truck: { build: buildTruck, hw: 1.25, hd: 4.2 },
  bike: { build: buildBike, hw: 0.35, hd: 0.95 },
  auto: { build: createAutoMesh, hw: 0.68, hd: 1.3 },
};

export const createParkedVehicle = (kind, color) => flatten(VEHICLES[kind].build(color));

const PAINTS = [0xf4f5f5, 0xb9bec4, 0x8f1d1d, 0x24344d, 0xe8e6df, 0x3c4146, 0xc9502b, 0x2d6a8e];
const HIGHWAY_MIX = ['car', 'bike', 'truck', 'car', 'bus', 'auto', 'car', 'bike', 'car', 'truck', 'auto', 'car', 'bike', 'bus'];
const HIGHWAY_SPEEDS = { car: 16, bike: 13, truck: 10.5, bus: 11.5, auto: 9 };
const BUS_PAINTS = [0xb8232c, 0x1c6fb0, 0xf0efe8, 0x16866a];

export function buildTraffic(scene, traffic, { highway, laneWidth, carriagewayOffset, homeRoad }) {
  const autos = [];
  const add = (kind, paint, route) => {
    const { hw, hd } = VEHICLES[kind];
    const mesh = kind === 'auto' ? new THREE.Group().add(createParkedVehicle('auto', paint)) : createParkedVehicle(kind, paint);
    if (kind === 'auto') autos.push(mesh);
    scene.add(mesh);
    traffic.push({ mesh, ...route, box: { x: 0, z: 0, hw, hd, vx: 0, vz: 0 } });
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

  upgradeAutos(autos);
}

function upgradeAutos(autos) {
  new GLTFLoader().load('/models/tuktuk/indian-auto-rickshaw.glb', ({ scene: model }) => {
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    model.scale.setScalar(2.65 / Math.max(size.x, size.z));
    if (size.x > size.z) model.rotation.y = Math.PI / 2;
    const box = new THREE.Box3().setFromObject(model);
    const centre = box.getCenter(new THREE.Vector3());
    model.position.sub(new THREE.Vector3(centre.x, box.min.y, centre.z));
    model.traverse((child) => { child.castShadow = child.isMesh; });
    autos.forEach((auto) => {
      auto.clear();
      auto.add(model.clone(true));
      addAutoRiders(auto);
    });
  });
}

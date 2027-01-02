import * as THREE from 'three';
import { flatten } from '../geometry/shapes.js';
import { restWhileHidden } from '../render/batch.js';

function buildMetroTrain() {
  const train = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f7,
    roughness: 0.28,
    metalness: 0.15,
  });
  const tealMat = new THREE.MeshStandardMaterial({
    color: 0x00a8a8,
    roughness: 0.3,
    metalness: 0.22,
  });
  const winMat = new THREE.MeshStandardMaterial({
    color: 0x162936,
    roughness: 0.12,
    metalness: 0.45,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.55, metalness: 0.3 });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.7, metalness: 0.4 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6c8 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });

  const carLen = 10.6;
  const gap = 0.75;

  for (let i = -1; i <= 1; i++) {
    const cz = i * (carLen + gap);
    const car = new THREE.Group();
    car.position.z = cz;

    const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.52, 0.52, carLen - 0.5), skirtMat);
    skirt.position.y = 0.34;
    car.add(skirt);

    const body = new THREE.Mesh(new THREE.BoxGeometry(2.74, 2.38, carLen), bodyMat);
    body.position.y = 1.68;
    body.castShadow = true;
    car.add(body);

    const band = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.56, carLen + 0.04), tealMat);
    band.position.y = 1.12;
    car.add(band);

    const wins = new THREE.Mesh(new THREE.BoxGeometry(2.79, 0.72, carLen - 1.2), winMat);
    wins.position.y = 1.98;
    car.add(wins);

    [-2.8, 2.8].forEach((az) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.28, 2.4), roofMat);
      pod.position.set(0, 3.0, az);
      car.add(pod);
    });

    if (i < 1) {
      const bellows = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.0, gap + 0.1), skirtMat);
      bellows.position.set(0, 1.6, carLen * 0.5 + gap * 0.5);
      car.add(bellows);
    }

    if (i === 1 || i === -1) {
      const dir = i;
      const faceZ = dir * (carLen * 0.5 + 0.04);
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.92, 0.16), winMat);
      windshield.position.set(0, 2.02, faceZ);
      windshield.rotation.x = dir * -0.18;
      car.add(windshield);

      const lightMat = dir === 1 ? headMat : tailMat;
      [-0.86, 0.86].forEach((lx) => {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), lightMat);
        lamp.position.set(lx, 0.96, faceZ + dir * 0.02);
        car.add(lamp);
      });
    }

    train.add(car);
  }
  return train;
}

function buildRailTrain() {
  const train = new THREE.Group();
  const locoBodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.42, metalness: 0.25 });
  const locoRedMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45, metalness: 0.25 });
  const coachBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4e89, roughness: 0.52, metalness: 0.22 });
  const creamStripeMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.5 });
  const yellowStripeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.48 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.72, metalness: 0.3 });
  const bogieMat = new THREE.MeshStandardMaterial({ color: 0x1f2428, roughness: 0.82, metalness: 0.4 });
  const winMat = new THREE.MeshStandardMaterial({ color: 0x182530, roughness: 0.2, metalness: 0.5 });

  const locoZ = 34;
  const loco = new THREE.Group();
  loco.position.z = locoZ;
  const lSkirt = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.65, 13.8), bogieMat);
  lSkirt.position.y = 0.45;
  loco.add(lSkirt);
  const lBody = new THREE.Mesh(new THREE.BoxGeometry(2.96, 2.55, 14.4), locoBodyMat);
  lBody.position.y = 2.0;
  lBody.castShadow = true;
  loco.add(lBody);
  const lBand = new THREE.Mesh(new THREE.BoxGeometry(3.02, 0.65, 14.45), locoRedMat);
  lBand.position.y = 1.45;
  loco.add(lBand);
  const lRoof = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.28, 13.8), roofMat);
  lRoof.position.y = 3.4;
  loco.add(lRoof);
  const lWin = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.68, 0.14), winMat);
  lWin.position.set(0, 2.48, 7.22);
  loco.add(lWin);
  const lLight = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.26, 0.1), new THREE.MeshBasicMaterial({ color: 0xfff5c0 }));
  lLight.position.set(0, 3.05, 7.25);
  loco.add(lLight);
  train.add(loco);

  const coachLen = 14.2;
  const coachGap = 0.9;
  for (let i = 0; i < 5; i++) {
    const cz = locoZ - 7.2 - 1.2 - coachLen * 0.5 - i * (coachLen + coachGap);
    const coach = new THREE.Group();
    coach.position.z = cz;

    const bogies = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.6, coachLen - 0.8), bogieMat);
    bogies.position.y = 0.42;
    coach.add(bogies);

    const shell = new THREE.Mesh(new THREE.BoxGeometry(2.92, 2.45, coachLen), coachBlueMat);
    shell.position.y = 1.92;
    shell.castShadow = true;
    coach.add(shell);

    const cream = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.22, coachLen + 0.04), creamStripeMat);
    cream.position.y = 2.66;
    coach.add(cream);

    const yellow = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.18, coachLen + 0.04), yellowStripeMat);
    yellow.position.y = 1.24;
    coach.add(yellow);

    const winBand = new THREE.Mesh(new THREE.BoxGeometry(2.95, 0.68, coachLen - 1.8), winMat);
    winBand.position.y = 2.04;
    coach.add(winBand);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.86, 0.36, coachLen + 0.06), roofMat);
    roof.position.y = 3.3;
    coach.add(roof);

    train.add(coach);
  }

  return train;
}

function splitIntoCars(train, scale) {
  const cars = new THREE.Group();
  [...train.children].forEach((source) => {
    const holder = new THREE.Group();
    const offset = source.position.z * scale.z;
    source.position.z = 0;
    source.scale.copy(scale);
    holder.add(source);
    const car = flatten(holder);
    car.userData.offset = offset;
    car.position.z = offset;
    cars.add(car);
  });
  return cars;
}

let metroTemplate = null;
let railTemplate = null;

const copyOf = (template) => {
  const train = template.clone(true);
  train.children.forEach(restWhileHidden);
  return train;
};
export const createMetroTrain = () => {
  metroTemplate ??= splitIntoCars(buildMetroTrain(), new THREE.Vector3(1.05, 1.12, 2));
  return copyOf(metroTemplate);
};
export const createRailTrain = () => {
  railTemplate ??= splitIntoCars(buildRailTrain(), new THREE.Vector3(1.08, 1.12, 1.6));
  return copyOf(railTemplate);
};

const position = new THREE.Vector3();
const ahead = new THREE.Vector3();

const CAR_VISIBLE = 1500;
/** Coaches far from the `viewer` are hidden, because they are only a few pixels wide there. */
export function placeTrain(train, curve, length, travelled, viewer = null) {
  train.children.forEach((car) => {
    const t = (travelled + car.userData.offset) / length;
    car.visible = t >= 0 && t <= 1;
    if (!car.visible) return;
    curve.getPointAt(t, position);
    if (viewer && Math.hypot(position.x - viewer.x, position.z - viewer.z) > CAR_VISIBLE) {
      car.visible = false;
      return;
    }
    curve.getTangentAt(t, ahead);
    car.position.copy(position);
    car.lookAt(ahead.add(position));
  });
}

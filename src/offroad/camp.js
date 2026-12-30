import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { holdStill } from '../render/batch.js';
import { vehicleCopy } from '../zones/trafficModels.js';
import { height, heightsReady } from './mountains.js';
import { CAMP, MOUNTAIN_STARTS } from './region.js';

const SHOWN = 1500;
const PEOPLE_SHOWN = 170;
const TENTS = [-150, -112, -74, 74, 112, 150].map((degrees, i) => ({ turn: (degrees * Math.PI) / 180, out: 10 + (i % 2) * 2.2, tint: [0xffffff, 0xffa27a, 0xb9c4ff][i % 3] }));
const JEEPS = [{ across: -7.5, along: 13.5, turn: 0.5, color: 0x7d1416 }, { across: 6.5, along: 14, turn: -0.35, color: 0x33373b }];
const FLAGS = [0x1f6fb5, 0xf2f2ee, 0xb8322a, 0x2f7d46, 0xe3b329];
const FRIENDS = [
  ['trekker', 0.4, 2.3], ['man-denim', 1.5, 2.5], ['woman-purple', 2.5, 2.3], ['man-shirt', 3.9, 2.6], ['trekker', 5.2, 2.4],
];

const material = (color, roughness = 0.85, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const up = new THREE.Vector3(0, 1, 0);

const slopeAt = (x, z, reach) => new THREE.Vector3(height(x - reach, z) - height(x + reach, z), 2 * reach, height(x, z - reach) - height(x, z + reach)).normalize();

/** Stand something on the hillside, leaning with it as much as `lean` asks. */
function settle(object, x, z, yaw, { reach = 1.2, lean = 1, sink = 0 } = {}) {
  object.position.set(x, height(x, z) - sink, z);
  object.quaternion.setFromUnitVectors(up, slopeAt(x, z, reach).lerp(up, 1 - lean).normalize())
    .multiply(new THREE.Quaternion().setFromAxisAngle(up, yaw));
}

function bannerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#123f33';
  ctx.fillRect(0, 0, 1024, 192);
  ctx.strokeStyle = '#e3b329';
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, 1000, 168);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 78px sans-serif';
  ctx.fillText('KOLUKKUMALAI BASE CAMP', 512, 98, 960);
  ctx.fillStyle = '#e3b329';
  ctx.font = '46px sans-serif';
  ctx.fillText(`Munnar · ${Math.round(height(CAMP.x, CAMP.z)).toLocaleString('en-IN')} m`, 512, 155);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function flameTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const glow = ctx.createRadialGradient(32, 44, 2, 32, 38, 28);
  glow.addColorStop(0, '#fff3c0');
  glow.addColorStop(0.35, '#ffb02e');
  glow.addColorStop(0.7, 'rgba(232,75,12,0.55)');
  glow.addColorStop(1, 'rgba(120,20,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.moveTo(32, 0);
  ctx.quadraticCurveTo(62, 40, 32, 64);
  ctx.quadraticCurveTo(2, 40, 32, 0);
  ctx.fill();
  return new THREE.CanvasTexture(canvas);
}

function buildFire() {
  const fire = new THREE.Group();
  const stones = Array.from({ length: 11 }, (_, i) => {
    const turn = (i / 11) * Math.PI * 2;
    return new THREE.IcosahedronGeometry(0.17, 1).scale(1, 0.75, 1.1).rotateY(i).translate(Math.cos(turn) * 0.62, 0.05, Math.sin(turn) * 0.62);
  });
  fire.add(new THREE.Mesh(mergeGeometries(stones), material(0x5c5852)));
  const logs = Array.from({ length: 5 }, (_, i) => new THREE.CylinderGeometry(0.05, 0.065, 0.8, 7).rotateZ(1).translate(0.18, 0.18, 0).rotateY(i * 1.26));
  const wood = material(0x3a271a);
  fire.add(new THREE.Mesh(mergeGeometries(logs), wood));
  const ash = new THREE.Mesh(new THREE.CircleGeometry(0.55, 14).rotateX(-Math.PI / 2).translate(0, 0.05, 0), new THREE.MeshStandardMaterial({ color: 0x241510, emissive: 0xff4a08, emissiveIntensity: 1.2 }));
  fire.add(ash);
  const flameLook = new THREE.SpriteMaterial({ map: flameTexture(), blending: THREE.AdditiveBlending, depthWrite: false });
  const flames = [[0, 0, 0.95], [0.16, 0.08, 0.65], [-0.15, -0.06, 0.7], [0.02, -0.16, 0.6]].map(([x, z, size]) => {
    const flame = new THREE.Sprite(flameLook);
    flame.center.set(0.5, 0);
    flame.position.set(x, 0.1, z);
    flame.userData.size = size;
    fire.add(flame);
    return flame;
  });
  const seats = [0.95, 2, 3.2, 4.6, 5.7].map((turn) => new THREE.CylinderGeometry(0.17, 0.19, 1.3, 9).rotateZ(Math.PI / 2).rotateY(Math.PI / 2 - turn).translate(Math.sin(turn) * 1.75, 0.15, Math.cos(turn) * 1.75));
  const benches = new THREE.Mesh(mergeGeometries(seats), wood);
  benches.castShadow = true;
  fire.add(benches);
  return { fire, flames };
}

function buildKitchen() {
  const kitchen = new THREE.Group();
  const poles = [[-1.7, -1.3], [1.7, -1.3], [-1.7, 1.3], [1.7, 1.3]].map(([x, z]) => new THREE.CylinderGeometry(0.035, 0.035, 2.9, 7).translate(x, 0.95, z));
  const wood = [new THREE.BoxGeometry(2.2, 0.06, 0.8).translate(0, 0.78, 0), ...[[-1, -0.3], [1, -0.3], [-1, 0.3], [1, 0.3]].map(([x, z]) => new THREE.BoxGeometry(0.07, 1.1, 0.07).translate(x, 0.23, z))];
  const steel = [new THREE.CylinderGeometry(0.17, 0.15, 0.24, 16).translate(-0.5, 0.93, 0), new THREE.CylinderGeometry(0.11, 0.13, 0.2, 14).translate(0.05, 0.91, 0.1)];
  const drums = [-1.35, -0.95].map((x) => new THREE.CylinderGeometry(0.17, 0.17, 0.6, 14).translate(x, 0.15, 0.85));
  const roof = new THREE.PlaneGeometry(4, 3.2, 12, 8).rotateX(-Math.PI / 2);
  const { position } = roof.attributes;
  for (let i = 0; i < position.count; i++) position.setY(i, 2.38 + 0.42 * (1 - Math.abs(position.getZ(i)) / 1.6) - 0.12 * (1 - (position.getX(i) / 2) ** 2));
  roof.computeVertexNormals();
  const cloth = new THREE.MeshStandardMaterial({ color: 0x1d5fa3, roughness: 0.7, side: THREE.DoubleSide });
  [[poles, material(0x8b8f92, 0.4, 0.7)], [wood, material(0x7a5534)], [steel, material(0xc3c8cb, 0.25, 0.85)], [drums, material(0x1f4e8c, 0.6)], [[roof], cloth]].forEach(([parts, look]) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts), look);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    kitchen.add(mesh);
  });
  return kitchen;
}

/** A line of small coloured flags sagging between two points. */
function bunting(from, to) {
  const count = Math.round(from.distanceTo(to) / 0.45);
  const colour = new THREE.Color();
  const flags = Array.from({ length: count }, (_, i) => {
    const t = (i + 0.5) / count;
    const at = from.clone().lerp(to, t);
    const flag = new THREE.PlaneGeometry(0.3, 0.26).rotateY(-Math.atan2(to.z - from.z, to.x - from.x)).translate(at.x, at.y - 0.2 - 3 * t * (1 - t), at.z);
    colour.set(FLAGS[i % FLAGS.length]);
    flag.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: 4 }, () => colour.toArray()).flat(), 3));
    return flag;
  });
  return mergeGeometries(flags);
}

export function createCamp(scene, colliders) {
  const people = [];
  const nobody = [];
  let camp = null;
  let flames = [];

  const [startX, startZ] = MOUNTAIN_STARTS.Kolukkumalai;
  const facing = Math.atan2(startX - CAMP.x, startZ - CAMP.z); // the camp's front looks to the track
  const spot = (turn, out) => [CAMP.x + Math.sin(facing + turn) * out, CAMP.z + Math.cos(facing + turn) * out];
  const spotAcross = (across, along) => [CAMP.x + Math.cos(facing) * across + Math.sin(facing) * along, CAMP.z - Math.sin(facing) * across + Math.cos(facing) * along];

  function build() {
    camp = new THREE.Group();
    const still = new THREE.Group();
    camp.add(still);

    const made = buildFire();
    ({ flames } = made);
    settle(made.fire, CAMP.x, CAMP.z, 0);
    camp.add(made.fire);
    colliders.add({ x: CAMP.x, z: CAMP.z, hw: 0.7, hd: 0.7 });

    const kitchen = buildKitchen();
    const [kx, kz] = spot(Math.PI, 8.5);
    settle(kitchen, kx, kz, facing, { lean: 0 });
    still.add(kitchen);
    colliders.add({ x: kx, z: kz, hw: 1.8, hd: 1.4, r: facing });

    const poles = [-3.2, 3.2].map((across) => {
      const [x, z] = spotAcross(across, 17.5);
      colliders.add({ x, z, hw: 0.1, hd: 0.1 });
      return new THREE.Vector3(x, height(x, z), z);
    });
    const top = Math.max(...poles.map(({ y }) => y)) + 3.6;
    const posts = new THREE.Mesh(mergeGeometries(poles.map(({ x, y, z }) => new THREE.CylinderGeometry(0.07, 0.09, top - y + 0.8, 8).translate(x, (top + y - 0.4) / 2, z))), material(0x5a3e28));
    posts.castShadow = true;
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 1.15), new THREE.MeshStandardMaterial({ map: bannerTexture(), roughness: 0.8 }));
    banner.position.set((poles[0].x + poles[1].x) / 2, top - 0.6, (poles[0].z + poles[1].z) / 2);
    banner.rotation.y = facing;
    banner.translateZ(0.09);
    const reverse = banner.clone();
    reverse.rotateY(Math.PI);
    reverse.translateZ(0.18);
    const kitchenTop = new THREE.Vector3(kx, kitchen.position.y + 2.7, kz);
    const lines = new THREE.Mesh(mergeGeometries(poles.map(({ x, z }) => bunting(new THREE.Vector3(x, top, z), kitchenTop))), new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 }));
    still.add(posts, banner, reverse, lines);

    new GLTFLoader().load('models/camp/tent.glb', ({ scene: tent }) => {
      const holder = new THREE.Object3D();
      tent.traverse((child) => {
        if (!child.isMesh) return;
        const mesh = new THREE.InstancedMesh(child.geometry, child.material, TENTS.length);
        TENTS.forEach(({ turn, out, tint }, i) => {
          const [x, z] = spot(turn, out);
          settle(holder, x, z, facing + turn + Math.PI);
          holder.updateMatrix();
          mesh.setMatrixAt(i, holder.matrix);
          mesh.setColorAt(i, new THREE.Color(tint));
        });
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        still.add(mesh);
        holdStill(mesh);
      });
    }, undefined, console.error);
    TENTS.forEach(({ turn, out }) => {
      const [x, z] = spot(turn, out);
      colliders.add({ x, z, hw: 1.1, hd: 1.1, r: facing + turn });
    });

    JEEPS.forEach(({ across, along, turn, color }) => {
      const [x, z] = spotAcross(across, along);
      colliders.add({ x, z, hw: 0.95, hd: 1.95, r: facing + turn });
      vehicleCopy('thar', color).then((jeep) => {
        settle(jeep, x, z, facing + turn, { reach: 1.3 });
        still.add(jeep);
        holdStill(jeep);
      }).catch(console.error);
    });

    const stand = (look, x, z, yaw) => people.push({ look, x, y: height(x, z), z, yaw, walked: 0, moving: false, size: 0.95 + (people.length % 4) * 0.025 });
    FRIENDS.forEach(([look, turn, out]) => {
      const [x, z] = spot(turn, out);
      stand(look, x, z, Math.atan2(CAMP.x - x, CAMP.z - z));
    });
    stand('man-shirt', ...spot(Math.PI, 7.1), facing + Math.PI);
    stand('woman-shawl', ...spotAcross(-5.3, 12.4), facing - 1.2);
    stand('trekker', ...spotAcross(-5.6, 13.7), facing + 2.4);
    people.forEach(({ x, z }) => colliders.add({ x, z, hw: 0.2, hd: 0.2 }));
    holdStill(still);
    scene.add(camp);
  }

  return {
    /** Everyone at the camp, if they are close enough to see. */
    update(x, z, t) {
      const distance = Math.hypot(x - CAMP.x, z - CAMP.z);
      if (!camp && distance < SHOWN && heightsReady()) build();
      if (!camp) return nobody;
      camp.visible = distance < SHOWN;
      flames.forEach((flame, i) => {
        const { size } = flame.userData;
        flame.scale.set(size * (0.6 + 0.08 * Math.sin(t * 9 + i * 2)), size * (1 + 0.22 * Math.sin(t * 11 + i * 1.7) + 0.1 * Math.sin(t * 23 + i)), 1);
      });
      return distance < PEOPLE_SHOWN ? people : nobody;
    },
  };
}

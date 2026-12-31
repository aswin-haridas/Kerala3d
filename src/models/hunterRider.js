import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

export const HUNTER_SUITS = {
  ferrari: 'Ferrari',
  bmw: 'BMW',
  monster: 'Monster',
};

export async function loadHunterRiderTextures() {
  const loader = new THREE.TextureLoader();
  const textures = await Promise.all(Object.keys(HUNTER_SUITS).map(async (id) => {
    const texture = await loader.loadAsync(`models/hunter-350/${id}-rider.webp`);
    texture.colorSpace = THREE.SRGBColorSpace;
    return [id, texture];
  }));
  return Object.fromEntries(textures);
}

// The supplied suit textures are packed into a single atlas that fits this pose.
function mapAtlas(geometry, [x, y, width, height]) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (x + 1 + uv.getX(i) * (width - 2)) / 512, 1 - (y + 1 + (1 - uv.getY(i)) * (height - 2)) / 512);
  }
  return geometry;
}

function piece(parent, name, geometry, material, position, scale) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.fromArray(position);
  mesh.scale.fromArray(scale);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function fabricShape(profile, atlas) {
  const geometry = new THREE.LatheGeometry(profile.map(([radius, height]) => new THREE.Vector2(radius, height)), 24);
  return mapAtlas(geometry.rotateY(-Math.PI / 2), atlas);
}

function fitSegment(mesh, start, end) {
  mesh.position.copy(start);
  mesh.scale.y = mesh.userData.direction.subVectors(end, start).length();
  mesh.quaternion.setFromUnitVectors(UP, mesh.userData.direction.normalize());
}

export function mountHunterRider(root, steering, texture) {
  const rider = new THREE.Group();
  rider.name = 'hunter_rider';
  root.add(rider);

  const fabric = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x242026, roughness: 0.63 });
  const shell = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.35 });
  const visor = new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.17, metalness: 0.25 });
  const sphere = new THREE.SphereGeometry(1, 24, 16);
  const jacket = fabricShape([
    [0, 0], [0.124, 0.035], [0.148, 0.105], [0.141, 0.194],
    [0.162, 0.294], [0.192, 0.369], [0.169, 0.404], [0.073, 0.43], [0, 0.43],
  ], [0, 0, 512, 256]);
  const torso = piece(rider, 'Racing jacket', jacket, fabric, [0, 0.822, -0.256], [1, 1, 0.65]);
  torso.rotation.x = 0.36;
  const helmet = mapAtlas(sphere.clone().rotateY(Math.PI / 2), [256, 384, 256, 128]);
  const head = piece(rider, 'Racing helmet', helmet, shell,
    [0, 1.397, -0.085], [0.117, 0.133, 0.129]);
  head.rotation.x = 0.12;
  piece(head, 'Helmet visor', new THREE.SphereGeometry(1.018, 24, 8, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.35, Math.PI * 0.22),
    visor, [0, 0, 0], [1, 1, 1]);
  const collar = piece(rider, 'Collar', sphere, leather, [0, 1.245, -0.108], [0.077, 0.054, 0.074]);

  function limb(name, radii, atlas, start, end) {
    const [wide, narrow] = radii;
    const geometry = fabricShape([
      [0, -0.15], [wide * 0.83, -0.09], [wide, 0.07], [wide * 0.96, 0.26],
      [narrow * 1.08, 0.78], [narrow, 1], [0, 1.11],
    ], atlas);
    const mesh = piece(rider, name, geometry, fabric, [0, 0, 0], [1, 1, 1]);
    mesh.userData.direction = new THREE.Vector3();
    fitSegment(mesh, start, end);
    return mesh;
  }

  const arms = [-1, 1].map((sign) => {
    const hip = new THREE.Vector3(sign * 0.092, 0.885, -0.252);
    const knee = new THREE.Vector3(sign * 0.215, 0.687, 0.038);
    const ankle = new THREE.Vector3(sign * 0.214, 0.342, -0.161);
    const pants = [256, 256, 256, 128];
    limb('Thigh', [0.102, 0.071], pants, hip, knee);
    limb('Shin', [0.068, 0.043], pants, knee, ankle);
    const boot = piece(rider, 'Racing boot', mapAtlas(sphere.clone(), [0, 384, 256, 128]), fabric,
      [ankle.x, 0.316, -0.112], [0.051, 0.043, 0.106]);
    boot.rotation.x = 0.2;

    const shoulder = new THREE.Vector3(sign * 0.158, 1.197, -0.117);
    const elbow = new THREE.Vector3(sign * 0.254, 1.066, 0.075);
    const grip = [sign * 0.329 - 0.0015, 1.057, 0.312];
    const glove = piece(steering, 'Glove', sphere, leather, grip.map((value, i) => value - steering.position.getComponent(i)),
      [0.055, 0.046, 0.052]);
    const sleeve = [0, 256, 256, 128];
    const upper = limb('Upper sleeve', [0.078, 0.055], sleeve, shoulder, elbow);
    const lower = limb('Forearm', [0.055, 0.036], sleeve, elbow, new THREE.Vector3(...grip));
    return { shoulder, elbow, glove, upper, lower, neutralGrip: new THREE.Vector3(...grip) };
  });

  const hand = new THREE.Vector3();
  const bend = new THREE.Vector3();
  return {
    setTexture(texture) {
      fabric.map = shell.map = texture;
    },
    setDriverView(driverView) {
      head.visible = collar.visible = torso.visible = !driverView;
    },
    pose() {
      for (const { shoulder, elbow, glove, upper, lower, neutralGrip } of arms) {
        hand.copy(glove.position).applyMatrix4(steering.matrix);
        bend.copy(hand).sub(neutralGrip).multiplyScalar(0.43).add(elbow);
        fitSegment(upper, shoulder, bend);
        fitSegment(lower, bend, hand);
      }
    },
  };
}

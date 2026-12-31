import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Lamps sit on the model's own lenses: [size, places], in metres.
const MODELS = {
  auto: { head: [[0.12, 0.1, 0.03], [[-0.21, 0.81, 1.08], [0.21, 0.81, 1.08]]], tail: [[0.1, 0.1, 0.03], [[-0.5, 0.56, -1.36], [0.5, 0.56, -1.36]]] },
  bus: { head: [[0.24, 0.12, 0.04], [[-0.72, 0.65, 5.08], [0.72, 0.65, 5.08]]], tail: [[0.12, 0.3, 0.04], [[-0.95, 0.85, -5.11], [0.95, 0.85, -5.11]]] },
  truck: { head: [[0.22, 0.14, 0.04], [[-0.9, 0.98, 3.64], [0.9, 0.98, 3.64]]], tail: [[0.16, 0.12, 0.04], [[-0.95, 0.9, -3.57], [0.95, 0.9, -3.57]]] },
  pulsar: { head: [[0.12, 0.09, 0.03], [[0, 0.88, 0.71]]], tail: [[0.12, 0.05, 0.03], [[0, 0.79, -0.91]]] },
  vespa: { head: [[0.12, 0.1, 0.03], [[0, 1, 0.43]]], tail: [[0.08, 0.06, 0.03], [[0, 0.5, -0.88]]] },
  eeco: { head: [[0.24, 0.1, 0.03], [[-0.62, 0.76, 1.7], [0.62, 0.76, 1.7]]], tail: [[0.08, 0.26, 0.03], [[-0.78, 0.85, -1.79], [0.78, 0.85, -1.79]]] },
  zen: { head: [[0.24, 0.09, 0.03], [[-0.55, 0.6, 1.56], [0.55, 0.6, 1.56]]], tail: [[0.16, 0.12, 0.03], [[-0.6, 0.7, -1.7], [0.6, 0.7, -1.7]]] },
  thar: { head: [[0.16, 0.16, 0.03], [[-0.55, 0.95, 1.79], [0.55, 0.95, 1.79]]], tail: [[0.08, 0.22, 0.03], [[-0.8, 0.92, -1.64], [0.8, 0.92, -1.64]]] },
};
const LOOKS = { auto: ['auto'], bus: ['bus'], truck: ['truck'], bike: ['pulsar', 'vespa', 'pulsar'], car: ['eeco', 'zen', 'eeco', 'thar', 'zen'] };
const PAINTS = [0xf1f2f2, 0xaeb4ba, 0x7d1416, 0x1d2c4a, 0x33373b, 0xd8d3c4, 0x23577a];
const ZEN_PAINTS = [0xb9bec4, 0xd4d7da]; // its bumpers and fenders are silver on every one
const HELMETS = [0x1c1f24, 0x9e1f19, 0xdedbd2, 0x24344d];
const CREWS = {
  auto: [['auto-driver_shirt', 'auto-passenger_shawl'], ['auto-driver_shirt'], ['auto-driver_shirt', 'auto-passenger_purple']],
  pulsar: [['pulsar-rider_shirt'], ['pulsar-rider_denim', 'pulsar-pillion_purple'], ['pulsar-rider_denim'], ['pulsar-rider_shirt', 'pulsar-pillion_shawl']],
  vespa: [['vespa-rider_denim'], ['vespa-rider_purple']],
};

const WHEEL_PAINT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
const RUBBER = 0.02;
const DARK = 0.05;

/** Lifts near-black tyres to the grey of worn rubber and leaves the lighter rims alone. */
export function greyTyres(colors) {
  for (let i = 0; i < colors.count; i++) {
    const shade = [colors.getX(i), colors.getY(i), colors.getZ(i)];
    const lift = RUBBER * Math.max(0, 1 - Math.max(...shade) / DARK);
    colors.setXYZ(i, ...shade.map((value) => value + lift));
  }
}

const RIM_EDGE = 0.75; // share of the wheel's radius
const STEEL = [0.2, 0.2, 0.19];
/** Gives a wheel painted black all over a steel rim. Takes and returns geometry whose triangles share no corners. */
export function steelRims(geometry, radius) {
  const { position, color } = geometry.attributes;
  const isRim = (i) => Math.hypot(position.getY(i), position.getZ(i)) < radius * RIM_EDGE;
  const corners = Array.from({ length: color.count }, (_, i) => i);
  if (corners.some((i) => isRim(i) && Math.max(color.getX(i), color.getY(i), color.getZ(i)) > 0.1)) return geometry;
  for (let i = 0; i < color.count; i += 3) {
    const face = [i, i + 1, i + 2];
    if (face.every(isRim)) face.forEach((corner) => color.setXYZ(corner, ...STEEL));
  }
  return geometry;
}

/** Tips a model whose wheels are not level until every tyre touches the road. */
export function standOnWheels(parts, wheels) {
  const [rear, front] = [...wheels].sort((a, b) => a.position.z - b.position.z).filter((_, i, { length }) => i === 0 || i === length - 1);
  const gap = ({ position, userData }) => position.y - userData.r;
  const tilt = Math.asin((gap(front) - gap(rear)) / Math.hypot(front.position.z - rear.position.z, front.position.y - rear.position.y));
  const lift = rear.userData.r - rear.position.y * Math.cos(tilt) + rear.position.z * Math.sin(tilt);
  parts.forEach((part) => {
    part.rotation.x = tilt;
    part.position.y = lift;
  });
}

const loader = new GLTFLoader();
const models = new Map();
const paints = new Map();
const helmetPaints = new Map();
let crewPeople = null;
let helmetShape = null;

const paintOf = (color) => {
  if (!paints.has(color)) paints.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.3 }));
  return paints.get(color);
};
const helmetOf = (color) => {
  if (!helmetPaints.has(color)) helmetPaints.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.3 }));
  return helmetPaints.get(color);
};
const VISOR = new THREE.MeshStandardMaterial({ color: 0x0c1216, roughness: 0.1 });

function buildHelmet() {
  const shell = new THREE.SphereGeometry(0.128, 20, 16).scale(0.94, 1.06, 1.12);
  const visor = new THREE.SphereGeometry(0.1295, 20, 8, Math.PI * 0.1, Math.PI * 0.8, Math.PI * 0.4, Math.PI * 0.2).scale(0.95, 1.06, 1.125);
  return { shell, visor };
}

function loadModel(name) {
  if (!models.has(name)) {
    models.set(name, loader.loadAsync(`models/traffic/${name}.glb`).then(({ scene }) => {
      const [model] = scene.children;
      model.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = !child.material.transparent;
        child.receiveShadow = true;
        if (!child.parent.name.startsWith('wheel_')) return;
        child.geometry = steelRims(unpacked(child), child.parent.userData.r);
        greyTyres(child.geometry.attributes.color);
        child.material = WHEEL_PAINT;
      });
      return model;
    }));
  }
  return models.get(name);
}

/** A copy of a real vehicle, repainted; its wheels are the children named wheel_*. */
export async function vehicleCopy(name, color) {
  const copy = (await loadModel(name)).clone();
  copy.traverse((child) => {
    if (child.material?.name === 'bodypaint') child.material = paintOf(color);
  });
  return copy;
}

function clothTexture(id) {
  let texture;
  const loaded = new Promise((done) => { texture = new THREE.TextureLoader().load(`models/people/${id}.webp`, done, undefined, done); });
  texture.userData.loaded = loaded;
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const loadCrew = () => (crewPeople ??= loader.loadAsync('models/people/riders.glb').then(async ({ scene }) => {
  const people = new Map();
  const cloth = new Map();
  scene.traverse((child) => {
    if (!child.isMesh) return;
    const id = child.material.name;
    if (!cloth.has(id)) cloth.set(id, new THREE.MeshStandardMaterial({ map: clothTexture(id), alphaTest: 0.5, roughness: 0.85, side: THREE.DoubleSide }));
    child.material = cloth.get(id);
    child.castShadow = true;
    people.set(child.name, child);
  });
  await Promise.all([...cloth.values()].map(({ map }) => map.userData.loaded)); // the far copies read its colours
  return people;
}));

function seatCrew(mesh, people, names, helmets, i) {
  helmetShape ??= buildHelmet();
  names.forEach((name, n) => {
    const person = people.get(name);
    mesh.add(person.clone());
    if (!helmets) return;
    const [x, y, z] = person.userData.head;
    const helmet = new THREE.Mesh(helmetShape.shell, helmetOf(HELMETS[(i + n) % HELMETS.length]));
    helmet.add(new THREE.Mesh(helmetShape.visor, VISOR));
    helmet.position.set(x, y + 0.07, z + 0.02);
    helmet.castShadow = true;
    mesh.add(helmet);
  });
}

const lampGeometry = ([size, places]) => mergeGeometries(places.map((place) => new THREE.BoxGeometry(...size).translate(...place)));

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

const FAR_PAINT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
const farShapes = new Map();

/** The packed models store whole numbers, which cannot be moved into place without rounding. */
function unpacked(mesh) {
  const geometry = mesh.geometry.clone();
  Object.entries(geometry.attributes).forEach(([name, from]) => {
    const values = new Float32Array(from.count * from.itemSize);
    for (let i = 0; i < from.count; i++) for (let n = 0; n < from.itemSize; n++) values[i * from.itemSize + n] = from.getComponent(i, n);
    geometry.setAttribute(name, new THREE.BufferAttribute(values, from.itemSize));
  });
  return geometry.index ? geometry.toNonIndexed() : geometry;
}

/** The same vehicle and riders in two draws, for when it is far away. */
function farCopy(key, near, color, { wheels = [], look = FAR_PAINT } = {}) {
  if (!farShapes.has(key)) {
    const parts = { paint: [], rest: [] };
    near.updateMatrixWorld(true);
    const inverse = near.matrixWorld.clone().invert();
    const omitted = new Set();
    wheels.forEach((wheel) => wheel.traverse((child) => omitted.add(child)));
    near.traverse((child) => {
      if (!child.isMesh || omitted.has(child)) return;
      const { material } = child;
      const geometry = unpacked(child).applyMatrix4(inverse.clone().multiply(child.matrixWorld));
      const painted = material.name === 'bodypaint' || material === paints.get(color);
      if (!painted && !geometry.attributes.color) paintFromMaterial(geometry, material);
      ['uv', painted && 'color'].forEach((name) => name && geometry.deleteAttribute(name));
      parts[painted ? 'paint' : 'rest'].push(geometry);
    });
    farShapes.set(key, { paint: parts.paint.length && mergeGeometries(parts.paint), rest: mergeGeometries(parts.rest) });
  }
  const { paint, rest } = farShapes.get(key);
  const far = new THREE.Group().add(new THREE.Mesh(rest, look));
  if (paint) far.add(new THREE.Mesh(paint, paintOf(color)));
  far.children.forEach((mesh) => { mesh.castShadow = mesh.receiveShadow = true; });
  return far;
}

/** Swap each kind of simple stand-in for its real model once that has loaded. */
export function upgradeTraffic(byKind, lamps, fitBody) {
  Object.entries(byKind).forEach(([kind, entries]) => entries.forEach(async (entry, i) => {
    const name = LOOKS[kind][i % LOOKS[kind].length];
    const crews = CREWS[name];
    try {
      const paint = name === 'zen' ? ZEN_PAINTS[i % 2] : PAINTS[(i * 3) % PAINTS.length];
      const [copy, people] = await Promise.all([vehicleCopy(name, paint), crews && loadCrew()]);
      const crew = crews && i % crews.length;
      const wheels = copy.children.filter((child) => child.name.startsWith('wheel_'));
      if (crews) seatCrew(copy, people, crews[crew], kind === 'bike', i);
      const model = MODELS[name];
      model.headGeometry ??= lampGeometry(model.head);
      model.tailGeometry ??= lampGeometry(model.tail);
      const lights = new THREE.Group().add(new THREE.Mesh(model.headGeometry, lamps.head), new THREE.Mesh(model.tailGeometry, lamps.tail));
      const far = farCopy(`${name}:${crew}`, copy, paint, { wheels });
      const farWheels = wheels.map((wheel) => {
        const simplified = farCopy(`${name}:${wheel.name}`, wheel, paint, { look: WHEEL_PAINT });
        simplified.position.copy(wheel.position);
        simplified.quaternion.copy(wheel.quaternion);
        simplified.scale.copy(wheel.scale);
        simplified.userData.r = wheel.userData.r;
        far.add(simplified);
        return simplified;
      });
      standOnWheels([copy, far, lights], wheels);
      fitBody(entry, copy, far, lights);
      entry.wheels = [...wheels, ...farWheels];
      const along = wheels.map((wheel) => wheel.position.z);
      entry.axles = [Math.max(...along), Math.min(...along)];
    } catch (error) {
      console.error(error); // the stand-in stays
    }
  }));
}

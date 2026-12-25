import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { buildAmbattukavuWorld } from './world.js';
import { createAutoMesh } from './zones/vehicles.js';
import { placeTrain } from './zones/trains.js';
import {
  LANDMARKS,
  STREETVIEW_NODES,
  SPAWN,
  BOUNDS,
  HIGHWAY,
  heightAt,
  landmark,
  neighbourhoodAt,
} from './mapData.js';
import { carReachAcross, createCar, placeCar, rideOver, TOP_SPEED, updateCar } from './car.js';
import { createEngine, createEngineSound, fireUp, STARTER_SECONDS, updateEngine } from './engine.js';
import { createPipeline } from './render.js';
import { createSharpness } from './sharpness.js';
import { closestOnLine } from './polyline.js';
import { groundHeight, surfaceHeight } from './zones/roads.js';
import { createBackfire } from './backfire.js';
import { gunzipText } from './gunzip.js';
import { sharpenPhotos } from './zones/materials.js';
import { createChevronTexture, createCarShadowTexture, createTyrePBR } from './textures.js';

const canvas = document.getElementById('scene');
const minimapCanvas = document.getElementById('minimap');
const mmCtx = minimapCanvas.getContext('2d');

const nextTargetEl = document.getElementById('next-target');
const toastEl = document.getElementById('toast');
const carLoadingEl = document.getElementById('car-loading');
const modeBtn = document.getElementById('btn-mode');
const viewBtn = document.getElementById('btn-view');
const soundBtn = document.getElementById('btn-sound');
const mapBtn = document.getElementById('btn-map');
const timeBtn = document.getElementById('btn-time');
const filterBtn = document.getElementById('btn-filter');
const winOverlay = document.getElementById('win-overlay');

const MAX_DPR = 1.5;
const fullSharpness = () => Math.min(window.devicePixelRatio, MAX_DPR);
let sharpness = createSharpness(fullSharpness());
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(fullSharpness());
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const WALK_NEAR = 0.15;
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, WALK_NEAR, 2600);

const hemiLight = new THREE.HemisphereLight(0xfff1dc, 0x8a7a55, 0.95);
scene.add(hemiLight);

const sunDirVec = new THREE.Vector3();
const SHADOW_HALF = 105;
const SHADOW_MAP_SIZE = 4096;
const SUN_DISTANCE = 220;
const SHADOW_HEIGHT_STEP = 8;
const SHADOW_TEXEL_WORLD = (SHADOW_HALF * 2) / SHADOW_MAP_SIZE;
const sunLight = new THREE.DirectionalLight(0xfff4d6, 1.85);
sunLight.position.set(42, 68, 28);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
sunLight.shadow.radius = 2.8;
sunLight.shadow.camera.near = 10;
sunLight.shadow.camera.far = 480;
sunLight.shadow.camera.left = -SHADOW_HALF;
sunLight.shadow.camera.right = SHADOW_HALF;
sunLight.shadow.camera.top = SHADOW_HALF;
sunLight.shadow.camera.bottom = -SHADOW_HALF;
sunLight.shadow.bias = -0.00025;
sunLight.shadow.normalBias = 0.035;
scene.add(sunLight);
scene.add(sunLight.target);

const pipeline = createPipeline(renderer, scene, camera);

const sky = new Sky();
sky.scale.setScalar(2400);
scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT = null;

const { animatables, colliders, culler, metroCurve, railCurve, stream } = buildAmbattukavuWorld(scene);

const METRO_STOPS = LANDMARKS.filter(({ id }) => id.endsWith('-metro')).map(({ x, z }) => {
  const samples = metroCurve.getSpacedPoints(600);
  const distances = samples.map((p) => Math.hypot(p.x - x, p.z - z));
  return distances.indexOf(Math.min(...distances)) / 600;
});

const TIMES = [
  {
    name: 'Morning',
    elevation: 50,
    azimuth: 38,
    turbidity: 4.5,
    rayleigh: 1.4,
    fog: 0xb7d4e2,
    fogDensity: 0.0011,
    exposure: 0.42,
    balance: [1.07, 1, 0.9],
    sunColor: 0xffe9c4,
    sunIntensity: 5.6,
    hemiIntensity: 0.7,
    lampGlow: 0.15,
    signGlow: 0.25,
    areaLightScale: 0.0,
    headlightIntensity: 0.0,
  },
  {
    name: 'Sunset',
    elevation: 6.5,
    azimuth: -72,
    turbidity: 9.5,
    rayleigh: 3.1,
    fog: 0xdba07a,
    fogDensity: 0.0015,
    exposure: 0.8,
    balance: [1.02, 1, 0.98],
    sunColor: 0xffa65c,
    sunIntensity: 3.2,
    hemiIntensity: 0.8,
    lampGlow: 0.95,
    signGlow: 1.0,
    areaLightScale: 0.85,
    headlightIntensity: 32,
  },
  {
    name: 'Evening',
    elevation: -1.2,
    azimuth: -120,
    turbidity: 8,
    rayleigh: 1.2,
    fog: 0x101c2c,
    fogDensity: 0.0022,
    exposure: 1.3,
    balance: [1, 1, 1],
    sunColor: 0x6f96c4,
    sunIntensity: 1.1,
    hemiIntensity: 1.5,
    hemiSky: 0x8ea6cf,
    lampGlow: 1.6,
    signGlow: 1.85,
    areaLightScale: 1.35,
    headlightIntensity: 55,
  },
];
let timeIdx = 0;

const GLOW_FROM = 9;
const RETRO_GLOW_FROM = 1.2;
let retroOn = true;

function toggleRetro() {
  retroOn = !retroOn;
  filterBtn.textContent = retroOn ? 'Retro On' : 'Retro Off';
  filterBtn.setAttribute('aria-pressed', String(retroOn));
}

const AREA_LIGHTS = [
  { id: 'ambattukavu-metro', y: 8.8, color: 0xe0f4ff, base: 160, dist: 70 },
  { id: 'home-pocket', y: 6.4, color: 0xffd082, base: 60, dist: 36 },
  { id: 'muttom-yard', y: 14, color: 0xdff0ff, base: 160, dist: 90 },
  { id: 'onroad-bodyshop', y: 8.5, color: 0xffe4b5, base: 80, dist: 46 },
  { id: 'hotel-hanata', y: 9, color: 0xffd89c, base: 80, dist: 46 },
  { id: 'ar-hardware', y: 7.5, color: 0xffd28a, base: 70, dist: 42 },
  { id: 'alikunjikkante', y: 6.2, color: 0xffbb66, base: 70, dist: 40 },
].map((spec) => {
  const light = new THREE.PointLight(spec.color, 0, spec.dist, 1.7);
  const { x, z } = landmark(spec.id);
  light.position.set(x, heightAt(x, z) + spec.y, z);
  scene.add(light);
  return { light, base: spec.base };
});

let bmwHeadMat = null;
const bmwHeadlights = [];

function applyTime(idx) {
  const t = TIMES[idx];
  const u = sky.material.uniforms;
  u.turbidity.value = t.turbidity;
  u.rayleigh.value = t.rayleigh;
  u.mieCoefficient.value = 0.005;
  u.mieDirectionalG.value = 0.82;

  const phi = THREE.MathUtils.degToRad(90 - t.elevation);
  const theta = THREE.MathUtils.degToRad(t.azimuth);
  sunDirVec.setFromSphericalCoords(1, phi, theta);
  u.sunPosition.value.copy(sunDirVec);

  sunLight.position.copy(sunDirVec).multiplyScalar(SUN_DISTANCE);
  sunLight.color.setHex(t.sunColor);
  sunLight.intensity = t.sunIntensity;
  hemiLight.intensity = t.hemiIntensity;
  hemiLight.color.setHex(t.hemiSky ?? 0xfff1dc);
  renderer.toneMappingExposure = t.exposure;
  scene.environmentIntensity = idx === 0 ? 0.25 : idx === 1 ? 0.4 : 0.22;

  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(10);
  Object.keys(u).forEach((k) => {
    envSky.material.uniforms[k].value = u[k].value;
  });
  envScene.add(envSky);
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0.02);
  scene.environment = envRT.texture;

  scene.fog = new THREE.FogExp2(t.fog, t.fogDensity);
  animatables.signGlow = t.signGlow;
  animatables.signMats.forEach((m) => {
    m.emissiveIntensity = t.signGlow;
  });
  animatables.lamps.forEach((b) => {
    const lit = t.lampGlow > 0.6;
    b.material.color.setHex(lit ? 0xfff0b2 : 0xe5e7eb);
    if ('emissive' in b.material) {
      b.material.emissive.setHex(lit ? 0xffcb6e : 0x000000);
      b.material.emissiveIntensity = lit ? t.lampGlow * 1.4 : 0;
    }
  });
  AREA_LIGHTS.forEach(({ light, base }) => {
    light.intensity = base * t.areaLightScale;
    light.visible = light.intensity > 0;
  });
  bmwHeadlights.forEach((hl) => {
    hl.intensity = t.headlightIntensity;
    hl.visible = hl.intensity > 0;
  });
  if (bmwHeadMat) {
    bmwHeadMat.emissiveIntensity = glowOf(t);
  }
  timeBtn.textContent = t.name;
}
applyTime(0);

const chevronTex = createChevronTexture();
const nodeMeshes = [];
STREETVIEW_NODES.forEach((n) => {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 2.4),
    new THREE.MeshBasicMaterial({ map: chevronTex, transparent: true, opacity: 0.82, depthWrite: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(n.x, heightAt(n.x, n.z) + 0.21, n.z);
  m.userData = { targetX: n.x, targetZ: n.z };
  scene.add(m);
  nodeMeshes.push(m);
});

const collected = new Set();
const beacons = LANDMARKS.map((lm) => {
  const group = new THREE.Group();
  group.position.set(lm.x, heightAt(lm.x, lm.z), lm.z);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(2.6, 0.22, 12, 32),
    new THREE.MeshBasicMaterial({ color: 0xf4b942 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.4;

  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(1.05, 0),
    new THREE.MeshStandardMaterial({
      color: 0x00d4c8,
      emissive: 0x00a896,
      emissiveIntensity: 0.8,
      roughness: 0.2,
      metalness: 0.5,
    })
  );
  gem.position.y = 4.6;

  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 1.15, 28, 16, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x00d4c8,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  beam.position.y = 14;

  group.add(ring, gem, beam);
  group.visible = false;
  scene.add(group);
  return { lm, group, gem, ring, beam };
});

const playerAuto = new THREE.Group();
const chassis = new THREE.Group();
playerAuto.add(chassis);
playerAuto.visible = false;
scene.add(playerAuto);

function createBmwMaterials() {
  const texLoader = new THREE.TextureLoader();
  const base = 'models/bmw-e30/textures/';
  const plateTex = texLoader.load(base + 'license_albedo.webp');
  plateTex.colorSpace = THREE.SRGBColorSpace;
  const plateBump = texLoader.load(base + 'license_bump.webp');
  const logoTex = texLoader.load(base + 'logo.webp');
  logoTex.colorSpace = THREE.SRGBColorSpace;
  const lensNormal = texLoader.load(base + 'lights.webp');

  return {
    paint: new THREE.MeshPhysicalMaterial({
      color: 0xc21e1e,
      metalness: 0.35,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    }),
    blackTrim: new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.55, metalness: 0.25 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe6ecf0, roughness: 0.12, metalness: 0.94 }),
    alloy: new THREE.MeshStandardMaterial({ color: 0xcfd6dc, roughness: 0.22, metalness: 0.88 }),
    tire: new THREE.MeshStandardMaterial({ ...createTyrePBR(), bumpScale: 1.5, roughness: 0.9, envMapIntensity: 0.5 }),
    brake: new THREE.MeshStandardMaterial({ color: 0x7c8288, roughness: 0.38, metalness: 0.82 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x1c3140,
      roughness: 0.05,
      metalness: 0.3,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.72,
    }),
    interior: new THREE.MeshStandardMaterial({ color: 0x1e1b18, roughness: 0.88 }),
    headlight: new THREE.MeshStandardMaterial({ color: 0xf4f1e6, emissive: 0xffedb8, roughness: 0.25 }),
    lens: new THREE.MeshPhysicalMaterial({
      color: 0xe8eef0,
      normalMap: lensNormal,
      roughness: 0.06,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
    indicator: new THREE.MeshStandardMaterial({ color: 0xe8811a, emissive: 0x7a3200, emissiveIntensity: 0.3, roughness: 0.2 }),
    taillight: new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x991b1b,
      emissiveIntensity: 0.7,
      roughness: 0.18,
    }),
    plate: new THREE.MeshStandardMaterial({ map: plateTex, bumpMap: plateBump, bumpScale: 0.02, roughness: 0.45 }),
    logo: new THREE.MeshStandardMaterial({ map: logoTex, roughness: 0.25, metalness: 0.45 }),
  };
}

const STEERING_WHEEL = {
  bounds: new THREE.Box3(new THREE.Vector3(0.265, 0.036, 2.072), new THREE.Vector3(0.843, 0.597, 2.261)),
  tilt: 0.262,
  steerRatio: 5,
};

function splitTriangles(geometry, bounds) {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const { position } = source.attributes;
  const corner = new THREE.Vector3();
  const inside = [];
  const outside = [];
  for (let i = 0; i < position.count; i += 3) {
    const triangle = [i, i + 1, i + 2];
    const contained = triangle.every((v) => bounds.containsPoint(corner.fromBufferAttribute(position, v)));
    (contained ? inside : outside).push(...triangle);
  }
  return [inside, outside].map((vertices) => source.clone().setIndex(vertices).toNonIndexed());
}

function mountSteeringWheel(interior) {
  const { bounds, tilt } = STEERING_WHEEL;
  const [wheel, rest] = splitTriangles(interior.geometry, bounds);
  const centre = bounds.getCenter(new THREE.Vector3());
  interior.geometry = rest;
  const column = new THREE.Group();
  column.position.copy(centre);
  column.rotation.x = tilt;
  bmwSteeringWheel = new THREE.Mesh(wheel.translate(-centre.x, -centre.y, -centre.z).rotateX(-tilt), interior.material);
  column.add(bmwSteeringWheel);
  interior.parent.add(column);
}

const HEADLIGHT_GLOW = { off: 0.12, on: 5 };
const glowOf = ({ headlightIntensity }) => (headlightIntensity > 0 ? HEADLIGHT_GLOW.on : HEADLIGHT_GLOW.off);

const FRONT_LAMP_PARTS = { Material: 'lens', 'Material.012': 'chrome', 'Material.013': 'headlight', 'Material.003': 'headlight' };
const FOG_LAMP_PARTS = { 'Material.002': 'blackTrim', 'Material.012': 'chrome', 'Material.017': 'headlight', 'Material.022': 'lens' };
const BUMPER_PARTS = { 'Material.002': 'blackTrim', 'Material.012': 'chrome', 'Material.015': 'indicator', 'Material.017': 'indicator' };
const GRILLE_PARTS = { 'Material.009': 'chrome' };
const dressParts = (material, mats, parts, rest) => [material].flat().map(({ name }) => mats[parts[name] ?? rest]);

const isRubber = (material) => material.name.startsWith('rubber');

const TYRE = { halfTread: 0.145, shoulderRadius: 0.467, beadRadius: 0.349, treadMinRadius: 0.46, repeatsAround: 2 };

function tyreUv(x, y, z) {
  const radius = Math.hypot(y, z);
  const around = (Math.atan2(y, z) / (Math.PI * 2) + 0.5) * TYRE.repeatsAround;
  if (radius > TYRE.treadMinRadius) return [around, 0.5 + (x / TYRE.halfTread) * 0.25];
  const down = (TYRE.shoulderRadius - radius) / (TYRE.shoulderRadius - TYRE.beadRadius);
  return [around, 0.5 + Math.sign(x) * (0.25 + 0.25 * Math.min(down, 1))];
}

function wrapTyreUvs(geometry, tyreIndex) {
  const { position, uv } = geometry.attributes;
  geometry.groups.filter((group) => group.materialIndex === tyreIndex).forEach(({ start, count }) => {
    for (let i = start; i < start + count; i += 3) {
      const corners = [i, i + 1, i + 2].map((v) => tyreUv(position.getX(v), position.getY(v), position.getZ(v)));
      const farthest = Math.max(...corners.map(([u]) => u));
      corners.forEach(([u, v], c) => {
        const crossesSeam = farthest - u > TYRE.repeatsAround / 2;
        uv.setXY(i + c, crossesSeam ? u + TYRE.repeatsAround : u, v);
      });
    }
  });
  uv.needsUpdate = true;
}

let bmwReady = false;
let bmwTailMat = null;
let bmwWheelRadius = 0.32;
const bmwSteerPivots = [];
const bmwWindows = [];
let bmwSteeringWheel = null;
const bmwFrontWheels = [];
const bmwRearWheels = [];

[-0.62, 0.62].forEach((hx) => {
  const hl = new THREE.SpotLight(0xfff1c4, TIMES[timeIdx].headlightIntensity, 46, Math.PI / 5.5, 0.55, 1.5);
  hl.position.set(hx, 0.62, 2.2);
  hl.target.position.set(hx * 0.6, 0.15, 18);
  playerAuto.add(hl);
  playerAuto.add(hl.target);
  bmwHeadlights.push(hl);
});
const bmwContactShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(3.2, 5.8),
  new THREE.MeshBasicMaterial({
    map: createCarShadowTexture(),
    transparent: true,
    depthWrite: false,
  })
);
bmwContactShadow.rotation.x = -Math.PI / 2;
bmwContactShadow.position.y = 0.022;
bmwContactShadow.visible = false;
playerAuto.add(bmwContactShadow);
const backfire = createBackfire(playerAuto);

class PackedOBJLoader extends OBJLoader {
  load(url, onLoad, onProgress, onError) {
    const showCar = async (packed) => {
      try {
        onLoad(this.parse(await gunzipText(packed)));
      } catch (error) {
        onError(error);
      }
    };
    new THREE.FileLoader(this.manager).setResponseType('arraybuffer').load(url, showCar, onProgress, onError);
  }

  parse(text) {
    return super.parse(text.replace(/^l .*$/gm, ''));
  }
}

function showCarProgress({ lengthComputable, loaded, total }) {
  if (lengthComputable) carLoadingEl.textContent = `Loading the car… ${Math.floor((loaded / total) * 100)}%`;
}

const objLoader = new PackedOBJLoader();
objLoader.load(
  'models/bmw-e30/m3-e30.obj.gzip',
  (obj) => {
    if (!obj.children.length) throw new Error('The BMW model file is missing');
    const mats = createBmwMaterials();
    bmwTailMat = mats.taillight;
    bmwHeadMat = mats.headlight;
    bmwHeadMat.emissiveIntensity = glowOf(TIMES[timeIdx]);
    const wheelRig = new THREE.Group();
    let interior = null;
    const wheelParts = { FL: {}, FR: {}, RL: {}, RR: {} };
    const bakedFrontYaw = {
      FLwheel: 31.5,
      FRwheel: 31.0,
      FLbrake: 31.3,
      FRbrake: 31.2,
    };

    obj.traverse((child) => {
      if (!child.isMesh) return;
      const n = (child.name || '').toLowerCase();
      child.castShadow = true;
      child.receiveShadow = true;

      if (n.includes('wheel')) {
        child.material = child.material.map((part) => (isRubber(part) ? mats.tire : mats.alloy));
      } else if (n.includes('brake')) {
        child.material = mats.brake;
      } else if (n.includes('window')) {
        child.material = mats.glass;
        bmwWindows.push(child);
      } else if (n.includes('rear_light')) {
        child.material = mats.taillight;
      } else if (n.includes('front_light')) {
        child.material = dressParts(child.material, mats, FRONT_LAMP_PARTS, 'chrome');
      } else if (n.includes('extra_light')) {
        child.material = dressParts(child.material, mats, FOG_LAMP_PARTS, 'chrome');
      } else if (n.includes('license_light')) {
        child.material = mats.headlight;
      } else if (n.includes('front_bumper')) {
        child.material = dressParts(child.material, mats, BUMPER_PARTS, 'paint');
      } else if (n.includes('grill')) {
        child.material = dressParts(child.material, mats, GRILLE_PARTS, 'blackTrim');
      } else if (n.includes('plate')) {
        child.material = mats.plate;
      } else if (n.includes('bmw_logo') || n.includes('m3_logo')) {
        child.material = mats.logo;
      } else if (n.includes('exhaust') || n.includes('lock') || n.includes('tow')) {
        child.material = mats.chrome;
      } else if (n.includes('wiper') || n.includes('interior') || n.includes('little_things')) {
        child.material = n.includes('interior') ? mats.interior : mats.blackTrim;
        if (n.includes('interior')) interior = child;
      } else {
        child.material = mats.paint;
      }

      const m = (child.name || '').match(/^(FL|FR|RL|RR)(wheel|brake)/);
      if (m) wheelParts[m[1]][m[2]] = child;
    });

    Object.entries(wheelParts).forEach(([corner, { wheel, brake }]) => {
      if (!wheel) return;
      wheel.geometry.computeBoundingBox();
      const wc = wheel.geometry.boundingBox.getCenter(new THREE.Vector3());
      const pivot = new THREE.Group();
      pivot.position.copy(wc);
      wheelRig.add(pivot);

      wheel.geometry.translate(-wc.x, -wc.y, -wc.z);
      const yawDeg = bakedFrontYaw[`${corner}wheel`];
      if (yawDeg) wheel.geometry.rotateY(THREE.MathUtils.degToRad(yawDeg));
      wrapTyreUvs(wheel.geometry, wheel.material.indexOf(mats.tire));
      pivot.add(wheel);
      (corner.startsWith('F') ? bmwFrontWheels : bmwRearWheels).push(wheel);

      if (brake) {
        brake.geometry.computeBoundingBox();
        const bc = brake.geometry.boundingBox.getCenter(new THREE.Vector3());
        brake.geometry.translate(-bc.x, -bc.y, -bc.z);
        const byaw = bakedFrontYaw[`${corner}brake`];
        if (byaw) brake.geometry.rotateY(THREE.MathUtils.degToRad(byaw));
        brake.position.copy(bc).sub(wc);
        pivot.add(brake);
      }

      if (corner.startsWith('F')) bmwSteerPivots.push(pivot);
    });

    if (interior) mountSteeringWheel(interior);
    obj.add(wheelRig);

    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const maxHoriz = Math.max(size.x, size.z);
    const scale = 4.35 / (maxHoriz || 1);
    bmwWheelRadius = 0.4805 * scale;
    obj.scale.setScalar(scale);

    if (size.x > size.z) {
      obj.rotation.y = Math.PI / 2;
    }

    const scaledBox = new THREE.Box3().setFromObject(obj);
    const center = scaledBox.getCenter(new THREE.Vector3());
    obj.position.x -= center.x;
    obj.position.z -= center.z;
    obj.position.y -= scaledBox.min.y;

    chassis.add(obj);
    bmwContactShadow.visible = true;
    playerAuto.updateWorldMatrix(true, true);
    playerAuto.attach(wheelRig);
    bmwReady = true;
    carLoadingEl.remove();
    streamSharpImages();
    applyDriverView();
    modeBtn.textContent = state.mode === 'auto' ? 'BMW M3 E30' : 'Walk Mode';
    if (state.mode === 'auto') showToast('1986 BMW M3 E30 ready — W/S drive, Space handbrake, Drag to orbit!');
  },
  showCarProgress,
  (err) => {
    console.warn('BMW E30 load fallback:', err);
    carLoadingEl.remove();
    streamSharpImages();
    chassis.add(createAutoMesh());
  }
);

const DRIVER_EYE = new THREE.Vector3(0.34, 1.13, -0.22);
const DRIVER_PITCH = -0.05;
const CAMERA_SETTLE_SECONDS = 10;
const MAP_ZOOM = { start: 1150, min: 90, max: 2300 };
const state = {
  mode: 'walk',
  mapView: false,
  mapZoom: MAP_ZOOM.start,
  mapPanX: 0,
  mapPanZ: 0,
  x: SPAWN.x,
  z: SPAWN.z,
  yaw: SPAWN.yaw,
  pitch: 0.04,
  chaseYawOffset: 0,
  chasePitch: 0.22,
  driverView: false,
  driverPitch: DRIVER_PITCH,
  hopTarget: null,
  won: false,
  audioCtx: null,
};

function getAudioCtx() {
  if (!state.audioCtx) {
    state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  return state.audioCtx;
}

const engine = createEngine();
const starterRecording = fetch('sounds/bmw-m6-start.mp3').then((response) => response.arrayBuffer());
let engineSound = null;
let starterTime = 0;
let crashQuietTime = 0;
const AUDIBLE_IMPACT = 1.2;
const LOUDEST_IMPACT = 14;
const CRASH_GAP_SECONDS = 0.3;
let muted = false;

function startEngineSound() {
  if (state.mode !== 'auto') return;
  const ctx = getAudioCtx();
  if (ctx.state === 'suspended') ctx.resume();
  engineSound ??= createEngineSound(ctx, starterRecording);
}

function startIgnition() {
  if (state.mode !== 'auto' || state.mapView || car.engineOn || starterTime > 0) return;
  startEngineSound();
  starterTime = STARTER_SECONDS;
  if (!muted) engineSound.crank();
}

function switchOff() {
  car.engineOn = false;
  starterTime = 0;
}

function toggleIgnition() {
  if (state.mode !== 'auto' || state.mapView) return;
  if (car.engineOn) switchOff();
  else startIgnition();
}

function runStarter(dt) {
  if (starterTime <= 0) return;
  starterTime -= dt;
  if (starterTime > 0) return;
  car.engineOn = true;
  fireUp(engine);
}

function hearCrash(dt) {
  crashQuietTime = Math.max(0, crashQuietTime - dt);
  if (car.impact < AUDIBLE_IMPACT || crashQuietTime > 0) return;
  crashQuietTime = CRASH_GAP_SECONDS;
  if (!muted && !document.hidden) engineSound?.crash(Math.min(1, car.impact / LOUDEST_IMPACT));
}

function toggleDriving() {
  setMode(state.mode === 'walk' ? 'auto' : 'walk');
  startIgnition();
}

function carStatus() {
  const kmh = Math.round(Math.abs(car.speed) * 3.6);
  if (starterTime > 0) return 'Starting…';
  if (kmh > 0) return `M3 · ${kmh} km/h`;
  return car.engineOn ? 'BMW M3 E30' : 'Engine off · E';
}

function runEngine(throttle, dt) {
  const driving = state.mode === 'auto' && !state.mapView;
  if (driving) runStarter(dt);
  const pop = driving ? updateEngine(engine, { speed: car.speed, throttle, running: car.engineOn }, dt) : 0;
  const audible = driving && !muted && !document.hidden;
  engineSound?.update(engine, audible);
  if (pop) backfire.fire(pop);
  backfire.update(dt, camera);
  if (pop && audible) engineSound?.pop(pop);
}

function toggleSound() {
  muted = !muted;
  soundBtn.textContent = muted ? 'Sound Off' : 'Sound On';
  soundBtn.setAttribute('aria-pressed', String(!muted));
}

function playChime() {
  try {
    const ctx = getAudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.08, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.38);
    });
  } catch {
    return;
  }
}

function playAutoHorn() {
  try {
    const ctx = getAudioCtx();
    const now = ctx.currentTime;
    [0, 0.16].forEach((delay) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, now + delay);
      osc.frequency.linearRampToValueAtTime(405, now + delay + 0.11);
      gain.gain.setValueAtTime(0.06, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.12);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + 0.13);
    });
  } catch {
    return;
  }
}

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

function toggleMapView(forceState) {
  state.mapView = typeof forceState === 'boolean' ? forceState : !state.mapView;
  mapBtn.classList.toggle('active', state.mapView);
  mapBtn.textContent = state.mapView ? 'Exit Map' : 'Map';
  camera.near = state.mapView ? 20 : WALK_NEAR;
  camera.updateProjectionMatrix();
  if (!state.mapView) {
    camera.up.set(0, 1, 0);
  } else {
    state.mapZoom = MAP_ZOOM.start;
    state.mapPanX = state.x;
    state.mapPanZ = state.z;
  }
}

function applyDriverView() {
  bmwWindows.forEach((pane) => { pane.visible = !state.driverView; });
  viewBtn.hidden = state.mode !== 'auto';
  soundBtn.hidden = state.mode !== 'auto';
  viewBtn.textContent = state.driverView ? 'Driver View' : 'Chase View';
  viewBtn.setAttribute('aria-pressed', String(state.driverView));
  viewBtn.classList.toggle('active', state.driverView);
}

function toggleDriverView() {
  if (state.mode !== 'auto') return;
  if (state.mapView) toggleMapView(false);
  state.driverView = !state.driverView;
  state.chaseYawOffset = 0;
  state.driverPitch = DRIVER_PITCH;
  applyDriverView();
  placeCarCamera(CAMERA_SETTLE_SECONDS);
}

function setMode(nextMode) {
  if (state.mapView) toggleMapView(false);
  state.mode = nextMode;
  state.hopTarget = null;
  if (nextMode === 'auto') {
    playerAuto.visible = true;
    putCar(state.x, state.z, state.yaw + Math.PI);
    switchOff();
    state.chaseYawOffset = 0;
    modeBtn.textContent = 'BMW M3 E30';
    modeBtn.classList.add('active');
    showToast(bmwReady ? 'Driving 1986 BMW M3 E30!' : 'Loading 1986 BMW M3 E30…');
  } else {
    if (playerAuto.visible) state.yaw = car.heading - Math.PI;
    playerAuto.visible = false;
    modeBtn.textContent = 'Walk Mode';
    modeBtn.classList.remove('active');
  }
  applyDriverView();
}

function resetGame() {
  collected.clear();
  beacons.forEach((b) => {
    b.gem.visible = true;
    b.beam.visible = true;
    b.ring.material.color.setHex(0xf4b942);
  });
  state.x = SPAWN.x;
  state.z = SPAWN.z;
  state.yaw = SPAWN.yaw;
  state.pitch = 0.04;
  putCar(state.x, state.z, state.yaw + Math.PI);
  state.hopTarget = null;
  state.won = false;
  if (state.mapView) toggleMapView(false);
  winOverlay.classList.add('hidden');
  showToast('Welcome to Ambattukavu! Explore all ' + LANDMARKS.length + ' landmarks.');
}

const keys = {};
const PEDAL_KEYS = new Set(['KeyW', 'KeyS', 'ArrowUp', 'ArrowDown']);
const DRIVE_SCROLL_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
window.addEventListener('keydown', (e) => {
  if (state.mode === 'auto' && DRIVE_SCROLL_KEYS.has(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyV') toggleDriving();
  if (e.code === 'KeyM') toggleMapView();
  if (e.code === 'KeyL') {
    timeIdx = (timeIdx + 1) % TIMES.length;
    applyTime(timeIdx);
  }
  startEngineSound();
  if (e.code === 'KeyE') toggleIgnition();
  if (PEDAL_KEYS.has(e.code)) startIgnition();
  if (e.code === 'KeyC') toggleDriverView();
  if (e.code === 'KeyN') toggleSound();
  if (e.code === 'KeyF') toggleRetro();
  if (e.code === 'KeyH') playAutoHorn();
});
window.addEventListener('keyup', (e) => {
  if (state.mode === 'auto' && e.code === 'Space') e.preventDefault();
  keys[e.code] = false;
});
window.addEventListener('blur', () => {
  Object.keys(keys).forEach((code) => { keys[code] = false; });
});

window.addEventListener('wheel', (e) => {
  if (!state.mapView) return;
  e.preventDefault();
  const factor = e.deltaY > 0 ? 1.12 : 0.89;
  state.mapZoom = THREE.MathUtils.clamp(state.mapZoom * factor, MAP_ZOOM.min, MAP_ZOOM.max);
}, { passive: false });

window.addEventListener('pointermove', (e) => {
  if (!state.mapView || !dragging) return;
  const scale = (2 * state.mapZoom * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / window.innerHeight;
  state.mapPanX = THREE.MathUtils.clamp(state.mapPanX - e.movementX * scale, BOUNDS.x0, BOUNDS.x1);
  state.mapPanZ = THREE.MathUtils.clamp(state.mapPanZ - e.movementY * scale, BOUNDS.z0, BOUNDS.z1);
});

let dragging = false;
let movedDist = 0;
let lastX = 0;
let lastY = 0;
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  movedDist = 0;
  lastX = e.clientX;
  lastY = e.clientY;
});

window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  movedDist += Math.hypot(dx, dy);
  lastX = e.clientX;
  lastY = e.clientY;

  if (state.mode === 'walk') {
    state.yaw -= dx * 0.0045;
    state.pitch = Math.max(-0.55, Math.min(0.75, state.pitch - dy * 0.0038));
  } else if (state.driverView) {
    state.chaseYawOffset = THREE.MathUtils.clamp(state.chaseYawOffset - dx * 0.0045, -2.2, 2.2);
    state.driverPitch = THREE.MathUtils.clamp(state.driverPitch - dy * 0.0038, -0.6, 0.5);
  } else {
    state.chaseYawOffset -= dx * 0.0055;
    state.chasePitch = Math.max(0.08, Math.min(0.68, state.chasePitch + dy * 0.004));
  }
});

window.addEventListener('pointerup', (e) => {
  if (!dragging) return;
  dragging = false;
  if (movedDist < 6 && state.mode === 'walk') {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(nodeMeshes);
    if (hits.length > 0) {
      const { targetX, targetZ } = hits[0].object.userData;
      state.hopTarget = { x: targetX, z: targetZ };
    }
  }
});

modeBtn.addEventListener('click', () => toggleDriving());
viewBtn.addEventListener('click', toggleDriverView);
soundBtn.addEventListener('click', toggleSound);
filterBtn.addEventListener('click', toggleRetro);
window.addEventListener('pointerup', startEngineSound);
document.addEventListener('visibilitychange', () => engineSound?.update(engine, false));
mapBtn.addEventListener('click', () => toggleMapView());
minimapCanvas.addEventListener('click', () => toggleMapView());
timeBtn.addEventListener('click', () => {
  timeIdx = (timeIdx + 1) % TIMES.length;
  applyTime(timeIdx);
});
document.getElementById('btn-replay').addEventListener('click', resetGame);
document.getElementById('btn-freeroam').addEventListener('click', () => {
  winOverlay.classList.add('hidden');
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  sharpness = createSharpness(fullSharpness());
  showAtSharpness(fullSharpness());
});

function showAtSharpness(ratio) {
  renderer.setPixelRatio(ratio);
  pipeline.resize();
}

function keepFramesQuick(frameMs) {
  if (state.mapView || !stream.isReady(ARRIVAL_RANGE)) return;
  const ratio = sharpness.sample(frameMs);
  if (ratio) showAtSharpness(ratio);
}

function canOccupy(nx, nz, radius = 0.35) {
  return !colliders.blocks(nx, nz, radius);
}

const car = Object.assign(createCar(), { y: 0, ground: 0, stepLeft: 0, bank: 0, surface: 0 });

function putCar(x, z, heading) {
  placeCar(car, x, z, heading);
  car.ground = groundHeight(x, z, Infinity);
  Object.assign(car, { y: car.ground, stepLeft: 0, bank: 0 });
  car.surface = surfaceHeight(x, z);
}
const movingObstacles = animatables.traffic.map((v) => v.box);
const chaseTarget = new THREE.Vector3();
const AXLE_REACH = 1.3;
const TRACK_REACH = 0.7;
const STEEPEST_GRADE = 0.25;

const damp = THREE.MathUtils.damp;

function tiltAlong(heading, reach) {
  const [dx, dz] = [Math.sin(heading) * reach, Math.cos(heading) * reach];
  const rise = groundHeight(car.x + dx, car.z + dz, car.ground) - groundHeight(car.x - dx, car.z - dz, car.ground);
  return Math.abs(rise) < reach * 2 * STEEPEST_GRADE ? Math.atan2(rise, reach * 2) : 0;
}

function poseCar(handbrake, dt) {
  rideOver(car, groundHeight(car.x, car.z, car.ground), dt);
  car.slope = damp(car.slope, tiltAlong(car.heading, AXLE_REACH), 12, dt);
  car.bank = damp(car.bank, tiltAlong(car.heading + Math.PI / 2, TRACK_REACH), 12, dt);
  car.surface = damp(car.surface, surfaceHeight(car.x, car.z), 14, dt);
  playerAuto.position.set(car.x, car.y + car.surface, car.z);
  playerAuto.rotation.set(-car.slope, car.heading, car.bank, 'YXZ');

  const spin = (car.speed * dt) / bmwWheelRadius;
  bmwFrontWheels.forEach((wheel) => { wheel.rotation.x += spin; });
  if (!handbrake) bmwRearWheels.forEach((wheel) => { wheel.rotation.x += spin; });
  bmwSteerPivots.forEach((pivot) => { pivot.rotation.y = car.steer; });
  if (bmwSteeringWheel) bmwSteeringWheel.rotation.z = -car.steer * STEERING_WHEEL.steerRatio;

  const roll = THREE.MathUtils.clamp(car.speed * car.yawRate * 0.004, -0.05, 0.05);
  const pitch = THREE.MathUtils.clamp(-car.accel * 0.002, -0.025, 0.03);
  chassis.rotation.z = damp(chassis.rotation.z, roll, 7, dt);
  chassis.rotation.x = damp(chassis.rotation.x, pitch, 7, dt);

  if (bmwTailMat) bmwTailMat.emissiveIntensity = car.braking ? 2.1 : 0.65;
}

function sitInCar() {
  playerAuto.updateMatrixWorld(true);
  camera.position.copy(DRIVER_EYE);
  chassis.localToWorld(camera.position);
  camera.rotation.set(state.driverPitch + car.slope, car.heading + Math.PI + state.chaseYawOffset, 0, 'YXZ');
}

function placeCarCamera(dt) {
  camera.up.set(0, 1, 0);
  if (!dragging && Math.abs(car.speed) > 1) state.chaseYawOffset *= Math.pow(0.18, dt);
  if (state.driverView) sitInCar();
  else followCar(dt);
}

function followCar(dt) {
  const distance = 7.2;
  const angle = car.heading + state.chaseYawOffset;
  const horizontal = distance * Math.cos(state.chasePitch);
  chaseTarget.set(
    car.x - Math.sin(angle) * horizontal,
    car.y + 2.3 + distance * Math.sin(state.chasePitch),
    car.z - Math.cos(angle) * horizontal
  );
  camera.position.lerp(chaseTarget, 1 - Math.exp(-9 * dt));
  camera.lookAt(car.x, car.y + 1.05, car.z);
}

function isCarBlocking(v, tanX, tanZ) {
  if (state.mode !== 'auto') return false;
  const dx = car.x - v.mesh.position.x;
  const dz = car.z - v.mesh.position.z;
  const ahead = dx * tanX * v.dir + dz * tanZ * v.dir;
  const aside = Math.abs(-dx * tanZ + dz * tanX);
  return ahead > 0 && ahead < 8 && aside < v.box.hw + carReachAcross(car) + 0.5;
}

const mapImage = new Image();
mapImage.src = 'textures/minimap-small.webp';

async function streamSharpImages() {
  await sharpenPhotos();
  const sharpMap = new Image();
  sharpMap.src = 'textures/minimap.webp';
  await sharpMap.decode();
  mapImage.src = sharpMap.src;
}
const MINIMAP_METERS = 190;
const MINIMAP_EDGE_INSET = 16;

const mapMarker = document.getElementById('map-marker');
const { clamp } = THREE.MathUtils;
const MAP_MARKER_INSET = 28;
const markerPoint = new THREE.Vector3();

function toScreen(x, z) {
  markerPoint.set(x, heightAt(x, z), z).project(camera);
  return [((markerPoint.x + 1) / 2) * window.innerWidth, ((1 - markerPoint.y) / 2) * window.innerHeight];
}

function placeMapMarker() {
  mapMarker.toggleAttribute('hidden', !state.mapView);
  if (!state.mapView) return;
  camera.updateMatrixWorld();
  const heading = state.mode === 'auto' ? car.heading : state.yaw + Math.PI;
  const [x, y] = toScreen(state.x, state.z);
  const [aheadX, aheadY] = toScreen(state.x + Math.sin(heading) * 10, state.z + Math.cos(heading) * 10);
  const left = clamp(x, MAP_MARKER_INSET, window.innerWidth - MAP_MARKER_INSET);
  const top = clamp(y, MAP_MARKER_INSET, window.innerHeight - MAP_MARKER_INSET);
  mapMarker.style.transform = `translate(${left}px, ${top}px) rotate(${Math.atan2(aheadX - x, y - aheadY)}rad)`;
}

function drawMinimapDot(x, y, radius, color) {
  mmCtx.beginPath();
  mmCtx.arc(x, y, radius, 0, Math.PI * 2);
  mmCtx.fillStyle = color;
  mmCtx.fill();
  mmCtx.lineWidth = 3;
  mmCtx.strokeStyle = '#ffffff';
  mmCtx.stroke();
}

function drawMinimapArrow(x, y, heading) {
  mmCtx.save();
  mmCtx.translate(x, y);
  mmCtx.rotate(-heading);
  mmCtx.beginPath();
  mmCtx.moveTo(0, 17);
  mmCtx.lineTo(-11, -13);
  mmCtx.lineTo(0, -7);
  mmCtx.lineTo(11, -13);
  mmCtx.closePath();
  mmCtx.fillStyle = '#e11d2e';
  mmCtx.fill();
  mmCtx.lineWidth = 3;
  mmCtx.strokeStyle = '#ffffff';
  mmCtx.stroke();
  mmCtx.restore();
}

function drawMinimap() {
  const size = minimapCanvas.width;
  const scale = size / MINIMAP_METERS;
  const half = MINIMAP_METERS / 2;
  const centerX = clamp(state.x, BOUNDS.x0 + half, BOUNDS.x1 - half);
  const centerZ = clamp(state.z, BOUNDS.z0 + half, BOUNDS.z1 - half);
  const toMapX = (x) => (x - centerX + half) * scale;
  const toMapY = (z) => (z - centerZ + half) * scale;

  mmCtx.fillStyle = '#0e1a1f';
  mmCtx.fillRect(0, 0, size, size);
  if (mapImage.complete && mapImage.naturalWidth > 0) {
    mmCtx.drawImage(mapImage, toMapX(BOUNDS.x0), toMapY(BOUNDS.z0), (BOUNDS.x1 - BOUNDS.x0) * scale, (BOUNDS.z1 - BOUNDS.z0) * scale);
  }

  const nextTarget = LANDMARKS.find((lm) => !collected.has(lm.id));
  LANDMARKS.filter((lm) => lm !== nextTarget).forEach((lm) => {
    drawMinimapDot(toMapX(lm.x), toMapY(lm.z), 7, collected.has(lm.id) ? '#22c55e' : '#f4b942');
  });
  if (nextTarget) {
    const keepInside = (value) => clamp(value, MINIMAP_EDGE_INSET, size - MINIMAP_EDGE_INSET);
    drawMinimapDot(keepInside(toMapX(nextTarget.x)), keepInside(toMapY(nextTarget.z)), 10, '#00d4c8');
  }

  drawMinimapArrow(toMapX(state.x), toMapY(state.z), state.mode === 'auto' ? car.heading : state.yaw + Math.PI);
}

let shownNeighbourhood = '';
function showNeighbourhood() {
  const name = neighbourhoodAt(state.x, state.z);
  if (name === shownNeighbourhood) return;
  shownNeighbourhood = name;
  nextTargetEl.textContent = `${name} · Free Roam`;
}

const clock = new THREE.Clock();
let lastMinimapTime = -1;
const metroLen = metroCurve ? metroCurve.getLength() || 1 : 1;
const railLen = railCurve ? railCurve.getLength() || 1 : 1;
animatables.traffic.forEach((v) => {
  if (v.curve) v.curveLen = v.curve.getLength() || 1;
});
const tmpPt = new THREE.Vector3();
const tmpTan = new THREE.Vector3();
const tmpAhead = new THREE.Vector3();

const ARRIVAL_RANGE = 320;
const ARRIVAL_BUDGET_MS = 30;
const DRIVING_BUDGET_MS = 4;
const TRAFFIC_REACH = 850;
function keepAround(t, centre, reach) {
  const middle = THREE.MathUtils.clamp(centre, reach, 1 - reach);
  return middle - reach + THREE.MathUtils.euclideanModulo(t - middle + reach, reach * 2);
}

function animate() {
  requestAnimationFrame(animate);
  const frameSeconds = clock.getDelta();
  keepFramesQuick(frameSeconds * 1000);
  const dt = Math.min(frameSeconds, 0.05);
  const t = clock.elapsedTime;

  if (!state.mapView) {
    if (state.mode === 'walk') {
      const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
      const strafe = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);

      if (fwd !== 0 || strafe !== 0) {
        state.hopTarget = null;
        const speed = keys.ShiftLeft ? 18 : 7;
        const dirX = -Math.sin(state.yaw) * fwd + Math.cos(state.yaw) * strafe;
        const dirZ = -Math.cos(state.yaw) * fwd - Math.sin(state.yaw) * strafe;
        const len = Math.hypot(dirX, dirZ) || 1;
        const nx = state.x + (dirX / len) * speed * dt;
        const nz = state.z + (dirZ / len) * speed * dt;
        if (canOccupy(nx, state.z)) state.x = nx;
        if (canOccupy(state.x, nz)) state.z = nz;
      } else if (state.hopTarget) {
        const dx = state.hopTarget.x - state.x;
        const dz = state.hopTarget.z - state.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.35) {
          state.x = state.hopTarget.x;
          state.z = state.hopTarget.z;
          state.hopTarget = null;
        } else {
          const step = Math.min(dist, 28 * dt);
          state.x += (dx / dist) * step;
          state.z += (dz / dist) * step;
        }
      }

      camera.up.set(0, 1, 0);
      state.y = groundHeight(state.x, state.z, state.y ?? Infinity);
      camera.position.set(state.x, state.y + 1.75, state.z);
      camera.rotation.set(state.pitch, state.yaw, 0, 'YXZ');
    } else {
      const input = {
        throttle: (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0),
        steer: (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0),
        handbrake: Boolean(keys.Space),
      };
      const wasRunning = car.engineOn;
      updateCar(car, input, [...colliders.near(car.x, car.z), ...movingObstacles], dt);
      hearCrash(dt);
      if (wasRunning && !car.engineOn) showToast('Engine stalled. Press E or W to restart');
      state.x = car.x;
      state.z = car.z;
      poseCar(input.handbrake, dt);
      placeCarCamera(dt);

      if (bmwReady) {
        modeBtn.textContent = carStatus();
      }
    }
  } else {
    camera.up.set(0, 0, -1);
    camera.position.set(state.mapPanX, state.mapZoom, state.mapPanZ);
    camera.lookAt(state.mapPanX, 0, state.mapPanZ);
  }

  runEngine((keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0), dt);

  const snapX = Math.round(state.x / SHADOW_TEXEL_WORLD) * SHADOW_TEXEL_WORLD;
  const snapZ = Math.round(state.z / SHADOW_TEXEL_WORLD) * SHADOW_TEXEL_WORLD;
  const snapY = Math.round(heightAt(state.x, state.z) / SHADOW_HEIGHT_STEP) * SHADOW_HEIGHT_STEP;
  sunLight.target.position.set(snapX, snapY, snapZ);
  sunLight.position.set(
    snapX + sunDirVec.x * SUN_DISTANCE,
    snapY + sunDirVec.y * SUN_DISTANCE,
    snapZ + sunDirVec.z * SUN_DISTANCE
  );

  animatables.metroTrains.forEach((metro) => {
    metro.wait -= dt;
    if (metro.wait <= 0) {
      const before = metro.t;
      metro.t += (18 * dt) / metroLen;
      const stop = METRO_STOPS.find((at) => before < at && metro.t >= at);
      if (stop) Object.assign(metro, { t: stop, wait: 3.2 });
      if (metro.t > 1) metro.t -= 1;
    }
    placeTrain(metro.train, metroCurve, metroLen, metro.t * metroLen);
  });

  animatables.railTrains.forEach((rail) => {
    rail.t = (rail.t + (24 * dt) / railLen) % 1;
    placeTrain(rail.train, railCurve, railLen, rail.t * railLen);
  });

  const playerAlong = closestOnLine(state.x, state.z, HIGHWAY.centre).fraction;
  animatables.traffic.forEach((v) => {
    if (!v.curve) return;
    const len = v.curveLen || (v.curveLen = v.curve.getLength() || 1);
    v.curve.getTangentAt(THREE.MathUtils.clamp(v.t, 0, 1), tmpTan);
    tmpTan.y = 0;
    if (tmpTan.lengthSq() > 1e-8) tmpTan.normalize();
    else tmpTan.set(0, 0, 1);

    const blocked = isCarBlocking(v, tmpTan.x, tmpTan.z);
    const curSpeed = blocked ? 0 : v.speed;
    v.t += (v.dir * curSpeed * dt) / len;
    v.t = v.roams ? keepAround(v.t, playerAlong, TRAFFIC_REACH / len) : THREE.MathUtils.euclideanModulo(v.t, 1);

    v.curve.getPointAt(v.t, tmpPt);
    v.curve.getTangentAt(v.t, tmpTan);
    const climb = Math.asin(THREE.MathUtils.clamp(tmpTan.y * v.dir, -1, 1));
    tmpTan.y = 0;
    if (tmpTan.lengthSq() > 1e-8) tmpTan.normalize();
    else tmpTan.set(0, 0, 1);

    const rightX = -tmpTan.z;
    const rightZ = tmpTan.x;
    const off = v.laneOffset || 0;
    const wx = tmpPt.x + rightX * off;
    const wz = tmpPt.z + rightZ * off;

    const [aheadX, aheadZ] = [tmpTan.x * v.dir * AXLE_REACH, tmpTan.z * v.dir * AXLE_REACH];
    const hill = Math.atan2(heightAt(wx + aheadX, wz + aheadZ) - heightAt(wx - aheadX, wz - aheadZ), AXLE_REACH * 2);
    v.mesh.position.set(wx, heightAt(wx, wz) + tmpPt.y, wz);
    v.mesh.rotation.set(-climb - hill, Math.atan2(tmpTan.x * v.dir, tmpTan.z * v.dir), 0, 'YXZ');
    v.box.r = v.mesh.rotation.y;
    if (v.box) {
      v.box.x = wx;
      v.box.z = wz;
      v.box.vx = tmpTan.x * v.dir * curSpeed;
      v.box.vz = tmpTan.z * v.dir * curSpeed;
    }
  });

  animatables.shaderUniforms.forEach(({ uTime }) => { uTime.value = t; });
  const { grass } = animatables;
  sky.position.set(camera.position.x, 0, camera.position.z);
  grass.uniforms.uTime.value = t;
  grass.uniforms.uCentre.value.set(camera.position.x, camera.position.z);
  grass.mesh.visible = !state.mapView;
  culler.update(state.x, state.z, state.mapView);
  stream.update(state.x, state.z, state.mapView, stream.isReady(ARRIVAL_RANGE) ? DRIVING_BUDGET_MS : ARRIVAL_BUDGET_MS);

  if (false) beacons.forEach((b) => {
    if (!collected.has(b.lm.id)) {
      b.gem.rotation.y += dt * 1.8;
      b.gem.position.y = 4.6 + Math.sin(t * 3) * 0.4;
      b.ring.scale.setScalar(1 + Math.sin(t * 4) * 0.08);

      const collectRadius = b.lm.id === 'home-pocket' ? 4.8 : 9.0;
      const d = Math.hypot(state.x - b.lm.x, state.z - b.lm.z);
      if (d < collectRadius) {
        collected.add(b.lm.id);
        b.gem.visible = false;
        b.beam.visible = false;
        b.ring.material.color.setHex(0x22c55e);
        playChime();
        showToast(`Visited: ${b.lm.name} (${b.lm.ml})`);

        if (collected.size === LANDMARKS.length && !state.won) {
          state.won = true;
          winOverlay.classList.remove('hidden');
        }
      }
    }
  });

  placeMapMarker();
  if (t - lastMinimapTime >= 0.06) {
    drawMinimap();
    showNeighbourhood();
    lastMinimapTime = t;
  }
  if (state.mode === 'auto' && t - lastSaveTime >= 0.4) {
    saveCarPose();
    lastSaveTime = t;
  }

  const curTime = TIMES[timeIdx];
  if (scene.fog) scene.fog.density = state.mapView ? 0.0 : curTime.fogDensity;
  const retro = retroOn && !state.mapView;
  const glow = timeIdx === 2 ? 0.14 : 0.07;
  pipeline.retro.enabled = retro;
  pipeline.retro.uniforms.uRush.value = state.mode === 'auto' ? Math.min(1, Math.abs(car.speed) / TOP_SPEED) ** 2 : 0;
  pipeline.bloom.threshold = retro ? RETRO_GLOW_FROM / curTime.exposure : GLOW_FROM;
  pipeline.bloom.strength = state.mapView ? 0.0 : glow * (retro ? 2 : 1);
  const { look } = pipeline;
  look.uSunColor.value.setHex(curTime.sunColor);
  look.uBalance.value.fromArray(curTime.balance);
  const sunWorld = tmpPt.copy(sunDirVec).multiplyScalar(500).add(camera.position).project(camera);
  look.uSunScreen.value.set(sunWorld.x * 0.5 + 0.5, sunWorld.y * 0.5 + 0.5);
  const facingSun = Math.max(0, camera.getWorldDirection(tmpAhead).dot(sunDirVec));
  look.uSunStrength.value = (timeIdx === 1 ? 0.28 : timeIdx === 0 ? 0.05 : 0.04) * facingSun;
  look.uStrength.value = damp(look.uStrength.value, state.mapView ? 0.0 : 1.0, 8, dt);

  pipeline.render();
}

const CAR_POSE_KEY = 'kerala3d_car_pose_true_scale';
let lastSaveTime = 0;

function saveCarPose() {
  try {
    localStorage.setItem(CAR_POSE_KEY, JSON.stringify({
      x: car.x,
      z: car.z,
      heading: car.heading,
    }));
  } catch { }
}

function loadCarPose() {
  try {
    const raw = localStorage.getItem(CAR_POSE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (Number.isFinite(data?.x) && Number.isFinite(data?.z) && Number.isFinite(data?.heading)) {
      return data;
    }
  } catch { }
  return null;
}

window.addEventListener('beforeunload', saveCarPose);

const savedPose = loadCarPose();
if (savedPose) {
  state.x = savedPose.x;
  state.z = savedPose.z;
  state.yaw = savedPose.heading - Math.PI;
}
setMode('auto');
if (savedPose) {
  putCar(savedPose.x, savedPose.z, savedPose.heading);
  poseCar(false, 0.016);
}
switchOff();
placeCarCamera(CAMERA_SETTLE_SECONDS);
showToast(savedPose ? 'Restored your last car position!' : 'Welcome to Ambattukavu! Free Roam.');
animate();

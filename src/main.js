import { createContactShadows } from './render/contactShadows.js';
import { startDriveRuntime } from './drive/driveRuntime.js';
import { createFrameLimiter } from './drive/frameLimiter.js';
import { createAdaptiveResolution } from './render/adaptiveResolution.js';
import { createDrivingHud } from './ui/drivingHud.js';
import { createWeather } from './environment/weather.js';
import { daylight, blendPresets } from './environment/daylight.js';
import { createWeatherEffects } from './zones/weatherEffects.js';
import { starts, findRoad, inOriginal, locationLabel } from './world/kerala.js';
import { AIRPORT_HEIGHT, onAirportClearance, onAirportPavement } from './airport/layout.js';
import { STADIUM_HEIGHT, onStadiumClearance, onStadiumPavement } from './stadium/layout.js';
import { FORTKOCHI_HEIGHT, inWater as inFortKochiWater, onFortKochiClearance, onFortKochiPavement } from './fortkochi/layout.js';
import { createGamepad, createPadHints } from './drive/gamepad.js';
import { savePhoto } from './ui/photo.js';
import { createWaypoint } from './navigation/waypoint.js';
import { loadRoadExploration } from './navigation/exploration.js';
import { drawMapBase, keepInRing } from './navigation/minimap.js';
import { DAM_STARTS } from './dams/dams.js';
import { SIGHTS } from './sights/sights.js';
import { clampToKerala, createFullMap } from './navigation/fullMap.js';
import * as THREE from 'three';
import { Sky as ShaderSky } from 'three/addons/objects/Sky.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { groupHunterWheels, loadHunter350, mountHunterSteering, turnHunterSteering } from './models/hunter350.js';
import { HUNTER_SUITS, loadHunterRiderTextures, mountHunterRider } from './models/hunterRider.js';
import { buildAmbattukavuWorld } from './world/world.js';
import { createAutoMesh, reactToHorn, setTrafficLightGlow } from './zones/vehicles.js';
import { placeTrain } from './zones/trains.js';
import {
  geo,
  LANDMARKS,
  SPAWN,
  HIGHWAY,
  heightAt,
  landmark,
  neighbourhoodAt,
  inWater,
} from './world/mapData.js';
import { BIKE_HANDLING, carReach, createCar, placeCar, rideOver, updateCar } from './drive/car.js';
import { createEngine, createEngineSound, fireUp, fitEngine, STARTER_SECONDS, updateEngine } from './drive/engine.js';
import { createSoundscape } from './sound/soundscape.js';
import { createLoadingScreen } from './ui/loading.js';
import { UNREFLECTED_LAYER } from './render/batch.js';
import { nodes } from './render/nodes.js';
import { createPipeline } from './render/render.js';
import { createAtmosphere, softenSkyGlare } from './zones/atmosphere.js';
import { closestOnLine } from './geometry/polyline.js';
import { groundHeight, LANES, roadClearance, roadSegmentsNear, surfaceHeight } from './zones/roads.js';
import { createStreetTraffic, rollWheels, standOn } from './drive/streetTraffic.js';
import { driveTrain } from './drive/trains.js';
import { createAvoidance, playerObstacle, stepAvoidance } from './drive/avoidance.js';
import { createClefPilot } from './drive/clefPilot.js';
import { playerGuidance, playerPedal } from './drive/playerPilot.js';
import { calmOf, createLanes, followSpeed, lookAhead, turnAtEnd } from './drive/trafficFlow.js';
import { clearView } from './geometry/grid.js';
import { createBackfire } from './drive/backfire.js';
import { createTyreMarks, markStrength } from './drive/tyreMarks.js';
import { mountSteering, pivotWheels, poseRoadWheel, separateCarWheels, tyreRadius } from './drive/wheels.js';
import { dressTyres, letteredTyreMaterial } from './drive/tyres.js';
import { createMountainDrive } from './offroad/drive.js';
import * as mountains from './offroad/mountains.js';
import { inMountains, MOUNTAIN_STARTS, onHills, onTracks } from './offroad/region.js';
import { assembleBmw, joinByMaterial } from './models/bmwE30.js';
import { roadWetness, sharpenPhotos } from './zones/materials.js';
import { blendOrbits, createBoom, easeInOut, orbitAround } from './render/cameraGlide.js';
import { castOnlySeenShadows } from './render/shadowSight.js';
import { createSurroundings } from './render/surroundings.js';
import { createRearMirror } from './render/rearMirror.js';
import { matchViewDistance, recommendViewDistance, setViewDistance, view } from './render/viewDistance.js';
import { createCarShadowTexture } from './render/textures.js';
import { createGameProfiler } from './dev/gameProfiler.js';

const canvas = document.getElementById('scene');
const minimapBtn = document.getElementById('btn-minimap');
const minimapCanvas = document.getElementById('minimap');
const mmCtx = minimapCanvas.getContext('2d');

const nextTargetEl = document.getElementById('next-target');
const hudConditionsEl = document.getElementById('hud-conditions');
const roadExplorationEl = document.getElementById('hud-exploration');
const minimapNorthEl = document.getElementById('minimap-north');
const toastEl = document.getElementById('toast');
const jumpSelect = document.getElementById('btn-jump');
const engineBtn = document.getElementById('btn-engine');
const viewBtn = document.getElementById('btn-view');
const vehicleBtn = document.getElementById('btn-vehicle');
const timeBtn = document.getElementById('btn-time');
const pauseBtn = document.getElementById('btn-pause');
const pauseMenu = document.getElementById('pause-menu');
const pauseTitleEl = document.getElementById('pause-title');
const resumeLabelEl = document.querySelector('#btn-resume span');
const nfsExitHintEl = document.getElementById('nfs-exit-hint');
const pauseLocationEl = document.getElementById('pause-location');
const pauseVehiclesEl = document.getElementById('pause-vehicles');
const hunterSuitsEl = document.getElementById('hunter-suits');
const hunterSuitOptionsEl = document.getElementById('hunter-suit-options');
const pauseSoundBtn = document.getElementById('pause-sound');
const pauseSoundLabel = pauseSoundBtn.querySelector('span');
const nfsCarNameEl = document.getElementById('nfs-car-name');
const nfsStatCarEl = document.getElementById('nfs-stat-car');
const nfsStatLocEl = document.getElementById('nfs-stat-loc');
const nfsStatTimeEl = document.getElementById('nfs-stat-time');
const nfsStatCamEl = document.getElementById('nfs-stat-cam');
const nfsTabBtns = Array.from(pauseMenu.querySelectorAll('.nfs-item[data-tab]'));
const nfsPips = Array.from(pauseMenu.querySelectorAll('.nfs-pip[data-tab]'));
const nfsPanels = Array.from(pauseMenu.querySelectorAll('.nfs-card[data-panel]'));
const pauseCameraBtns = Array.from(pauseMenu.querySelectorAll('[data-camera]'));
const pauseTimeBtns = Array.from(pauseMenu.querySelectorAll('[data-time]'));
const flipBtn = document.getElementById('btn-flip');
const winOverlay = document.getElementById('win-overlay');

const TARGET_W = 1920;
const TARGET_H = 1080;
/** The picture is always the largest that fits in 1080p, whatever the window or screen. */
const lockedRatio = () => Math.min(TARGET_W / Math.max(window.innerWidth, 1), TARGET_H / Math.max(window.innerHeight, 1));
const { Sky, PMREMGenerator } = nodes ?? { Sky: ShaderSky, PMREMGenerator: THREE.PMREMGenerator };
const renderer = nodes ? await nodes.createRenderer(canvas) : new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(lockedRatio());
renderer.setSize(window.innerWidth, window.innerHeight);
// Software rasterizers can return invalid environment samples and take seconds per shadow pass.
const gl = nodes ? document.createElement('canvas').getContext('webgl2') : renderer.getContext();
const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
const deviceName = gl.getParameter(debugInfo?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
const softwareRendering = /swiftshader|llvmpipe|softpipe|software rasterizer/i.test(deviceName);
matchViewDistance({ gpu: deviceName, cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory });
let autoVisualQuality = 1;
let resolutionScale = view.name === 'low' ? 0.7 : 1;
if (softwareRendering) resolutionScale = Math.min(resolutionScale, 0.55);
renderer.setPixelRatio(lockedRatio() * resolutionScale);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = !softwareRendering;
renderer.shadowMap.type = nodes ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const NEAREST_VIEW = 0.15;
const MOUNTAIN_HAZE = 0.5;
const LEAVING_MOUNTAINS = 150; // metres past the edge before the car handles as in town again
const hazeAt = (x, z) => (inMountains(x, z) ? MOUNTAIN_HAZE : 1);
let haze = 1;
const MAP_FAR = 600000;
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, NEAREST_VIEW, view.far);
camera.layers.enable(UNREFLECTED_LAYER);

const hemiLight = new THREE.HemisphereLight(0xfff1dc, 0x8a7a55, 0.95);
scene.add(hemiLight);

const sunDirVec = new THREE.Vector3();
const SHADOW_HALF = 80;
const SHADOW_AHEAD = 50;
const SHADOW_MAP_SIZE = 2048;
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
castOnlySeenShadows(sunLight, camera);

const pipeline = createPipeline(renderer, scene, camera);
const profiler = import.meta.env.DEV ? createGameProfiler(renderer.info, pipeline, pauseMenu, () => resolutionScale) : null;

const sky = new Sky();
sky.scale.setScalar(3800);
sky.renderOrder = 1; // after everything solid, so only the part that shows is painted
softenSkyGlare(sky.material);
scene.add(sky);
const atmosphere = createAtmosphere(scene);
atmosphere.setPixelRatio(lockedRatio() * resolutionScale);
function applyResolutionScale() {
  const ratio = lockedRatio() * resolutionScale;
  renderer.setPixelRatio(ratio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  atmosphere.setPixelRatio(ratio);
  pipeline.resize();
}
const adaptiveResolution = createAdaptiveResolution(resolutionScale, (scale) => {
  resolutionScale = scale;
  applyResolutionScale();
}, lowerAutomaticQuality);
const surroundings = createSurroundings();
const pmrem = softwareRendering ? null : new PMREMGenerator(renderer);
let envRT = null;

const {
  animatables,
  colliders,
  culler,
  metroCurve,
  railCurve,
  stream,
  updateSignals,
  updateBoats,
  life,
  paths,
} = buildAmbattukavuWorld(scene);

const METRO_SAMPLES = 1000;
const METRO_STOPS = (() => {
  const samples = metroCurve.getSpacedPoints(METRO_SAMPLES);
  return LANDMARKS.filter(({ id }) => id.endsWith('-metro')).map(({ x, z }) => {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const dist = Math.hypot(samples[i].x - x, samples[i].z - z);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    return best / METRO_SAMPLES;
  }).sort((a, b) => a - b);
})();

const TIMES = [
  {
    name: 'Morning',
    elevation: 50,
    azimuth: 38,
    turbidity: 4.5,
    rayleigh: 1.4,
    fog: 0xc2d0d6,
    fogDensity: 0.0012,
    exposure: 0.36,
    balance: [1.03, 1, 0.94],
    hazeStrength: 0.09,
    contrast: 1.13,
    sunColor: 0xffefd6,
    sunIntensity: 15,
    hemiIntensity: 0.3,
    lampGlow: 0.15,
    signGlow: 0.25,
    areaLightScale: 0.0,
    headlightIntensity: 0.0,
    trafficHeadGlow: 0.0,
    trafficTailGlow: 0.12,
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
    hazeStrength: 0.12,
    contrast: 1.05,
    sunColor: 0xffa65c,
    sunIntensity: 9,
    hemiIntensity: 0.6,
    lampGlow: 0.95,
    signGlow: 1.0,
    areaLightScale: 0.85,
    headlightIntensity: 32,
    trafficHeadGlow: 1.5,
    trafficTailGlow: 1.0,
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
    hazeStrength: 0.05,
    contrast: 1.06,
    sunColor: 0x6f96c4,
    sunIntensity: 1.1,
    hemiIntensity: 1.5,
    hemiSky: 0x8ea6cf,
    lampGlow: 1.6,
    signGlow: 1.85,
    areaLightScale: 1.35,
    headlightIntensity: 55,
    trafficHeadGlow: 2.3,
    trafficTailGlow: 1.6,
  },
  {
    name: 'Monsoon',
    elevation: 28,
    azimuth: 112,
    turbidity: 14,
    rayleigh: 0.45,
    fog: 0xb9c1c5,
    fogDensity: 0.0024,
    exposure: 0.55,
    balance: [0.97, 1, 1.03],
    hazeStrength: 0.08,
    contrast: 1.1,
    sunColor: 0xc3ccd2,
    sunIntensity: 0.6,
    hemiIntensity: 0.8,
    hemiSky: 0xb3bcc2,
    lampGlow: 1.15,
    signGlow: 1.3,
    areaLightScale: 0.75,
    headlightIntensity: 38,
    trafficHeadGlow: 1.75,
    trafficTailGlow: 1.3,
  },
];
TIMES.forEach((p, i) => {
  p.hemiSky ??= 0xfff1dc;
  p.environment = [0.12, 0.26, 0.24, 0.26][i];
  p.bloom = [0, 0.09, 0.16, 0.1][i];
  p.halo = [0.04, 0.16, 0.04, 0.03][i];
  p.shafts = [0.16, 0.52, 0, 0.34][i];
});
const weather = createWeather(SPAWN.x, SPAWN.z);
const weatherEffects = createWeatherEffects(scene);
const seasonBtn = document.getElementById('btn-season');
let timeIdx = 0;
let curTime = TIMES[0];
let groundMist = 0;
let curDaylight = null;
let environmentHour = -1;
let lightingElapsed = 0;

function weatherLabel() {
  const minutes = Math.floor(weather.hour * 60);
  const digits = n => String(n).padStart(2, '0');
  return digits(Math.floor(minutes / 60)) + ':' + digits(minutes % 60) + ' · ' + weather.name;
}

function jumpTime(idx) {
  weather.jump(idx, state.x, state.z);
  applyTime(true);
}

const AREA_LIGHT_SPECS = [
  { id: 'ambattukavu-metro', y: 8.8, color: 0xe0f4ff, base: 160, dist: 70 },
  { id: 'home-pocket', y: 6.4, color: 0xffd082, base: 60, dist: 36 },
  { id: 'muttom-yard', y: 14, color: 0xdff0ff, base: 160, dist: 90 },
  { id: 'onroad-bodyshop', y: 8.5, color: 0xffe4b5, base: 80, dist: 46 },
  { id: 'hotel-hanata', y: 9, color: 0xffd89c, base: 80, dist: 46 },
  { id: 'ar-hardware', y: 7.5, color: 0xffd28a, base: 70, dist: 42 },
  { id: 'alikunjikkante', y: 6.2, color: 0xffbb66, base: 70, dist: 40 },
  { id: 'companypadi-metro', y: 8.8, color: 0xe0f4ff, base: 140, dist: 70 },
  { id: 'pulinchodu-metro', y: 8.8, color: 0xe0f4ff, base: 140, dist: 70 },
  { id: 'aluva-metro', y: 9.2, color: 0xdcf7ff, base: 200, dist: 95 },
  { id: 'aluva-railway', y: 8.0, color: 0xffe1a8, base: 170, dist: 90 },
  { id: 'aluva-mahadeva-temple', y: 7.5, color: 0xffc068, base: 220, dist: 110 },
  { id: 'aluva-manappuram', y: 8.5, color: 0xffd080, base: 150, dist: 95 },
  { id: 'marthanda-varma-bridge', y: 11.5, color: 0xffcc78, base: 190, dist: 110 },
  { id: 'mangalapuzha-bridge', y: 12.0, color: 0xffcf82, base: 180, dist: 105 },
  { id: 'aluva-palace', y: 8.0, color: 0xffdaa0, base: 165, dist: 85 },
  { id: 'advaita-ashram', y: 6.5, color: 0xffd496, base: 120, dist: 70 },
  { id: 'pump-junction', y: 7.5, color: 0xffe4b8, base: 190, dist: 95 },
].map((spec) => {
  const place = landmark(spec.id);
  if (!place) return null;
  return { ...spec, x: place.x, y: heightAt(place.x, place.z) + spec.y, z: place.z };
}).filter(Boolean);

const AREA_LIGHT_POOL_SIZE = 4;
const AREA_LIGHTS = Array.from({ length: AREA_LIGHT_POOL_SIZE }, () => {
  const light = new THREE.PointLight(0xffffff, 0, 80, 1.7);
  light.visible = false;
  scene.add(light);
  return light;
});

let lastAreaX = Infinity;
let lastAreaZ = Infinity;

// A different number of lights needs new shaders, so all of them switch on or off together.
function showLamps(lit) {
  [...AREA_LIGHTS, ...bmwHeadlights].forEach((light) => { light.visible = lit; });
}

let nightPrepared = false;
function prepareNight() {
  nightPrepared = true;
  if (nodes) return; // it reads the lights only after they are switched back
  const { visible } = AREA_LIGHTS[0];
  showLamps(!visible);
  pipeline.prepare().catch(console.error);
  showLamps(visible);
}

const areaLightEntries = Array.from({ length: AREA_LIGHT_POOL_SIZE }, () => ({ spec: null, d: Infinity }));
const _lampOffColor = new THREE.Color(0xe5e7eb);
const _lampOnColor = new THREE.Color(0xfff0b2);
const _lampColor = new THREE.Color();

function updateAreaLights(x, z, scale) {
  if (scale <= 0) {
    lastAreaX = Infinity;
    lastAreaZ = Infinity;
    for (let i = 0; i < AREA_LIGHTS.length; i++) AREA_LIGHTS[i].intensity = 0;
    return;
  }
  lastAreaX = x;
  lastAreaZ = z;
  const count = AREA_LIGHTS.length;
  for (let i = 0; i < count; i++) {
    areaLightEntries[i].spec = null;
    areaLightEntries[i].d = Infinity;
  }
  for (let i = 0; i < AREA_LIGHT_SPECS.length; i++) {
    const spec = AREA_LIGHT_SPECS[i];
    const d = (spec.x - x) * (spec.x - x) + (spec.z - z) * (spec.z - z);
    if (d >= areaLightEntries[count - 1].d) continue;
    let pos = count - 1;
    while (pos > 0 && d < areaLightEntries[pos - 1].d) {
      areaLightEntries[pos].spec = areaLightEntries[pos - 1].spec;
      areaLightEntries[pos].d = areaLightEntries[pos - 1].d;
      pos--;
    }
    areaLightEntries[pos].spec = spec;
    areaLightEntries[pos].d = d;
  }
  for (let i = 0; i < count; i++) {
    const light = AREA_LIGHTS[i];
    const spec = areaLightEntries[i].spec;
    if (!spec) {
      light.intensity = 0;
      continue;
    }
    light.color.setHex(spec.color);
    light.distance = spec.dist;
    light.position.set(spec.x, spec.y, spec.z);
    light.intensity = spec.base * scale;
  }
}

let bmwHeadMat = null;
const bmwHeadlights = [];

function applyTime(refresh = false) {
  const light = daylight(weather);
  curDaylight = light;
  const t = blendPresets(TIMES, light.weights, ['sunColor', 'fog', 'hemiSky']);
  curTime = t;
  timeIdx = weather.rain >= 0.5 ? 3 : light.night >= 0.5 ? 2 : light.weights[1] > light.weights[0] ? 1 : 0;
  t.fogDensity += weather.mist * 0.005 + weather.haze * 0.0013 + weather.rain * light.night * 0.002;
  t.hazeStrength += weather.haze * 0.12;
  t.turbidity += weather.haze * 4;
  t.shafts *= 1 - light.cover;
  t.halo *= 1 - light.cover;
  const u = sky.material.uniforms;
  u.turbidity.value = t.turbidity;
  u.rayleigh.value = t.rayleigh;
  u.mieCoefficient.value = 0.005 - light.cover * 0.003;
  u.mieDirectionalG.value = 0.82;
  u.uExposure.value = t.exposure;

  const phi = THREE.MathUtils.degToRad(90 - light.elevation);
  const theta = THREE.MathUtils.degToRad(light.azimuth);
  sunDirVec.setFromSphericalCoords(1, phi, theta);
  u.sunPosition.value.copy(sunDirVec);

  sunLight.position.copy(sunLight.target.position).addScaledVector(sunDirVec, SUN_DISTANCE);
  sunLight.color.setHex(t.sunColor);
  sunLight.intensity = t.sunIntensity;
  hemiLight.intensity = t.hemiIntensity;
  hemiLight.color.setHex(t.hemiSky ?? 0xfff1dc);
  renderer.toneMappingExposure = t.exposure;
  scene.environmentIntensity = t.environment;

  // Cache the expensive sky reflection probe between game hours.
  if (pmrem && (refresh || environmentHour !== Math.floor(weather.hour))) {
    environmentHour = Math.floor(weather.hour);
    const envScene = new THREE.Scene();
    const envSky = new Sky();
    envSky.scale.setScalar(10);
    Object.keys(envSky.material.uniforms).forEach((k) => {
      envSky.material.uniforms[k].value = u[k].value;
    });
    surroundings.light(sunLight.color, t.sunIntensity, sunDirVec.y, t.hemiIntensity);
    envScene.add(envSky, surroundings.group);
    if (envRT && !nodes) envRT.dispose();
    envRT = pmrem.fromScene(envScene, 0.02, 0.1, 100, { renderTarget: nodes ? envRT : null });
    scene.environment = envRT.texture;
    envSky.geometry.dispose();
    envSky.material.dispose();
  }

  roadWetness.value = weather.wetness;
  pipeline.look.uWetness.value = roadWetness.value * autoVisualQuality;
  groundMist = THREE.MathUtils.smoothstep(weather.mist, 0.6, 1);

  scene.fog ??= new THREE.FogExp2();
  scene.fog.color.setHex(t.fog);
  scene.fog.density = state.mapView ? 0 : t.fogDensity;
  animatables.signGlow = t.signGlow;
  const signMats = animatables.signMats;
  for (let i = 0; i < signMats.length; i++) {
    signMats[i].emissiveIntensity = t.signGlow;
  }
  const lampLevel = THREE.MathUtils.smoothstep(t.lampGlow, 0.3, 0.9);
  _lampColor.copy(_lampOffColor).lerp(_lampOnColor, lampLevel);
  const lamps = animatables.lamps;
  const lampEmissive = lampLevel * t.lampGlow * 1.4;
  for (let i = 0; i < lamps.length; i++) {
    const mat = lamps[i].material;
    mat.color.copy(_lampColor);
    if ('emissive' in mat) {
      mat.emissive.setHex(0xffcb6e);
      mat.emissiveIntensity = lampEmissive;
    }
  }
  updateAreaLights(state.x, state.z, t.areaLightScale);
  for (let i = 0; i < bmwHeadlights.length; i++) {
    bmwHeadlights[i].intensity = ridingBike && i === 1 ? 0 : t.headlightIntensity;
  }
  showLamps(t.areaLightScale > 0 || t.headlightIntensity > 0);
  if (bmwHeadMat) {
    bmwHeadMat.emissiveIntensity = glowOf(t);
  }
  setTrafficLightGlow(t.trafficHeadGlow ?? 0, t.trafficTailGlow ?? 0);
  atmosphere.setTime(light, sunDirVec, t.fog, weather);
  const label = weatherLabel();
  if (timeBtn.textContent !== label) timeBtn.textContent = label;
  timeBtn.title = weather.region + ' · ' + weather.season + ' · Jump time (L)';
}

const collected = new Set();
const beacons = [];

const playerAuto = new THREE.Group();
const chassis = new THREE.Group();
const wheelRig = new THREE.Group(); // stays on the road while the body leans and dips
playerAuto.add(chassis, wheelRig);
scene.add(playerAuto);

const FRAME_LIMIT_KEY = 'kerala3d_frame_limit_v2';
const MIRROR_KEY = 'kerala3d_mirror';
let mirrorWanted = localStorage.getItem(MIRROR_KEY) !== 'off';
const rearMirror = nodes ? null : createRearMirror({
  renderer, scene, camera, seat: chassis,
  hidden: () => [animatables.grass.mesh],
});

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
      color: 0xa51717,
      metalness: 0.4,
      roughness: 0.2,
      envMapIntensity: 1.7,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    }),
    blackTrim: new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.55, metalness: 0.25 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe6ecf0, roughness: 0.12, metalness: 0.94 }),
    alloy: new THREE.MeshStandardMaterial({ color: 0xcfd6dc, roughness: 0.22, metalness: 0.88 }),
    tire: letteredTyreMaterial(),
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
  const hadIndex = Boolean(geometry.index);
  const source = hadIndex ? geometry.toNonIndexed() : geometry;
  const { position } = source.attributes;
  const corner = new THREE.Vector3();
  const inside = [];
  const outside = [];
  for (let i = 0; i < position.count; i += 3) {
    const triangle = [i, i + 1, i + 2];
    const contained = triangle.every((v) => bounds.containsPoint(corner.fromBufferAttribute(position, v)));
    (contained ? inside : outside).push(...triangle);
  }
  const parts = [inside, outside].map((vertices) => {
    const indexed = source.clone().setIndex(vertices);
    const flat = indexed.toNonIndexed();
    indexed.dispose();
    return flat;
  });
  if (hadIndex) source.dispose();
  return parts;
}

function mountSteeringWheel(interior) {
  const { bounds, tilt } = STEERING_WHEEL;
  const oldGeometry = interior.geometry;
  const [wheel, rest] = splitTriangles(oldGeometry, bounds);
  oldGeometry.dispose();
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
const glowOf = ({ headlightIntensity }) => THREE.MathUtils.lerp(HEADLIGHT_GLOW.off, HEADLIGHT_GLOW.on, Math.min(1, headlightIntensity / 32));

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
const loading = createLoadingScreen(() => {
  prepareNight();
  openStartMenu();
});
const loadedShares = { car: 0, pictures: 0, surroundings: 0 };
let bmwTailMat = null;
const bmwWheels = [];
const bmwWindows = [];
let bmwSteeringWheel = null;

[-0.62, 0.62].forEach((hx) => {
  const hl = new THREE.SpotLight(0xfff1c4, curTime.headlightIntensity, 46, Math.PI / 5.5, 0.55, 1.5);
  hl.position.set(hx, 0.62, 2.2);
  hl.target.position.set(hx * 0.6, 0.15, 18);
  playerAuto.add(hl);
  playerAuto.add(hl.target);
  bmwHeadlights.push(hl);
});
const carContactShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(3.2, 5.8),
  new THREE.MeshBasicMaterial({
    map: createCarShadowTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -32, // roads are drawn nearer than they are
  })
);
carContactShadow.rotation.x = -Math.PI / 2;
carContactShadow.position.y = 0.022;
carContactShadow.visible = false;
playerAuto.add(carContactShadow);
const backfire = createBackfire(playerAuto);
const tyreMarks = createTyreMarks(scene);
const tyreMarkPos = new THREE.Vector3();
const tyreMarkContacts = [];
let tyreMarksActive = false;
let playerMatrixFresh = false;

function ensurePlayerMatrixWorld() {
  if (!playerMatrixFresh) {
    playerAuto.updateMatrixWorld(true);
    playerMatrixFresh = true;
  }
}

function leaveTyreMarks(offroad) {
  if (!activeWheels.length || sinking) {
    tyreMarksActive = false;
    return tyreMarks.breakAll();
  }
  if (!offroad && Math.abs(car.speed) < 0.5 && !carInput.handbrake && !tyreMarksActive) return;
  ensurePlayerMatrixWorld();
  const width = ridingBike ? 0.12 : 0.22;
  let count = 0;
  let anyActive = false;
  for (let i = 0; i < activeWheels.length; i++) {
    const pivot = activeWheels[i];
    const wheel = offroad ? mountainDrive.wheelState(pivot) : null;
    if (offroad && !wheel) continue;
    pivot.getWorldPosition(tyreMarkPos);
    const radius = pivot.userData.radius ?? 0.32;
    const strength = markStrength({
      speed: car.speed,
      slip: car.slip,
      accel: car.accel,
      braking: car.braking,
      handbrake: carInput.handbrake,
      rear: pivot.position.z < 0,
      offRoad: carInput.offRoad,
      wheel,
    });
    if (strength > 0.01) anyActive = true;
    const dirt = offroad ? wheel.ground.mud > 0.15 || wheel.sink > 0.008 : carInput.offRoad;
    let entry = tyreMarkContacts[count];
    if (!entry) {
      entry = { id: i, x: 0, y: 0, z: 0, width, strength, dirt };
      tyreMarkContacts.push(entry);
    }
    entry.id = i;
    entry.x = tyreMarkPos.x;
    entry.y = tyreMarkPos.y - radius;
    entry.z = tyreMarkPos.z;
    entry.width = width;
    entry.strength = strength;
    entry.dirt = dirt;
    count++;
  }
  tyreMarkContacts.length = count;
  tyreMarks.step(tyreMarkContacts);
  tyreMarksActive = anyActive;
}

function showCarProgress({ lengthComputable, loaded, total }) {
  if (lengthComputable) loadedShares.car = (loaded / total) * 0.9;
}

let bmwModel = null;
let activeVehicleIdx = 0;
let ridingBike = false;
const loadingVehicles = new Set();
const altVehicleCache = new Map();
const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const VEHICLE_SPECS = [
  { id: 'bmw', label: 'BMW E30', targetLen: 4.35, eye: [0.34, 1.13, -0.22], mirror: [0.035, 1.192, 0.287] },
  { id: 'zen', label: 'Suzuki Zen', url: 'models/zen/zen.glb', targetLen: 3.5, eye: [-0.3, 1.12, -0.2], mirror: [-0.16, 1.18, 0.4] },
  { id: 'eeco', label: 'Suzuki Eeco', url: 'models/eeco/eeco.glb', targetLen: 3.68, eye: [-0.32, 1.42, 0.28], mirror: [-0.036, 1.568, 0.752] },
  { id: 'thar', label: 'Mahindra Thar', url: 'models/thar/thar.glb', targetLen: 3.99, eye: [0.4, 1.42, -0.12], mirror: [0.073, 1.573, 0.347] },
  { id: 'hunter350', label: 'Hunter 350', load: loadHunter350, targetLen: 2.06, eye: [0, 1.48, -0.26], bike: true },
  { id: 'evo3', label: 'Lancer Evo III', url: 'models/evo3/evo3.glb', targetLen: 4.31, eye: [-0.34, 1.08, -0.15], mirror: [-0.041, 1.22, 0.277] },
  { id: 'mercedes-560sel', label: 'Mercedes 560 SEL', url: 'models/mercedes-560sel/mercedes-560sel.glb', targetLen: 5.16, eye: [0.36, 1.12, -0.12], mirror: [0.066, 1.225, 0.369], steering: { at: [0.364, 0.87, 0.476], tilt: 0.243 } },
  { id: 'mclaren-p1', label: 'McLaren P1 GTR', url: 'models/mclaren-p1/mclaren-p1.glb', targetLen: 4.59, eye: [0.34, 0.92, -0.02], steering: { at: [0.34, 0.655, 0.44], tilt: 0.384 }, exhaust: [0, 0.5, -2.22] },
  { id: 'volkswagen-kombi', label: 'VW Kombi', url: 'models/volkswagen-kombi/volkswagen-kombi.glb', targetLen: 4.41, eye: [0.36, 1.5, 1.08], steering: { at: [0.36, 1.13, 1.48], tilt: 0.951 } },
];
let activeWheels = [];
let activeAltSteering = null;
let activeHunter = null;
let hunterSuit = 'ferrari';

gltfLoader.load(
  'models/bmw-e30/m3-e30.glb',
  ({ scene: model }) => {
    const obj = assembleBmw(model);
    const mats = createBmwMaterials();
    bmwTailMat = mats.taillight;
    bmwHeadMat = mats.headlight;
    bmwHeadMat.emissiveIntensity = glowOf(curTime);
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
      obj.add(pivot);

      wheel.geometry.translate(-wc.x, -wc.y, -wc.z);
      const yawDeg = bakedFrontYaw[`${corner}wheel`];
      if (yawDeg) wheel.geometry.rotateY(THREE.MathUtils.degToRad(yawDeg)).center();
      wrapTyreUvs(wheel.geometry, wheel.material.indexOf(mats.tire));
      const spinning = joinByMaterial([wheel]);
      wheel.removeFromParent();
      pivot.add(spinning);
      pivot.userData.spinning = spinning;
      bmwWheels.push(pivot);

      if (brake) {
        brake.geometry.computeBoundingBox();
        const bc = brake.geometry.boundingBox.getCenter(new THREE.Vector3());
        brake.geometry.translate(-bc.x, -bc.y, -bc.z);
        const byaw = bakedFrontYaw[`${corner}brake`];
        if (byaw) brake.geometry.rotateY(THREE.MathUtils.degToRad(byaw));
        brake.position.copy(bc).sub(wc);
        pivot.add(brake);
      }
    });

    if (interior) mountSteeringWheel(interior);
    const panels = obj.children.filter((child) => child.isMesh && child !== interior && !bmwWindows.includes(child));
    obj.add(joinByMaterial(panels));
    obj.remove(...panels);

    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const maxHoriz = Math.max(size.x, size.z);
    const scale = 4.35 / (maxHoriz || 1);
    obj.scale.setScalar(scale);

    if (size.x > size.z) {
      obj.rotation.y = Math.PI / 2;
    }

    const scaledBox = new THREE.Box3().setFromObject(obj);
    const center = scaledBox.getCenter(new THREE.Vector3());
    obj.position.x -= center.x;
    obj.position.z -= center.z;
    obj.position.y -= scaledBox.min.y;

    const carSpace = new THREE.Group();
    bmwWheels.forEach((wheel) => {
      carSpace.attach(wheel);
      wheel.userData.radius = tyreRadius(wheel);
    });
    chassis.add(obj);
    bmwModel = obj;
    bmwReady = true;
    if (activeVehicleIdx === 0 || altVehicleCache.has(VEHICLE_SPECS[activeVehicleIdx].id)) showActiveVehicle(VEHICLE_SPECS[activeVehicleIdx]);
    loadedShares.car = 1;
    streamSharpImages().catch(console.error).finally(() => { loadedShares.pictures = 1; });
    applyDriverView();
  },
  showCarProgress,
  (err) => {
    console.warn('BMW E30 load fallback:', err);
    loadedShares.car = 1;
    streamSharpImages().catch(console.error).finally(() => { loadedShares.pictures = 1; });
    bmwModel = createAutoMesh();
    bmwModel.visible = !VEHICLE_SPECS.some(({ id }) => altVehicleCache.get(id)?.group.visible);
    chassis.add(bmwModel);
    bmwWheels.push(...bmwModel.children.filter((child) => child.name === 'wheel_auto'));
    bmwWheels.forEach((wheel) => { wheel.userData.radius = tyreRadius(wheel); });
    if (activeVehicleIdx === 0) showActiveVehicle(VEHICLE_SPECS[0]);
  }
);

function showActiveVehicle(spec) {
  const isBmw = spec.id === 'bmw';
  if (bmwModel) bmwModel.visible = isBmw;
  carContactShadow.visible = !isBmw || bmwReady;
  ridingBike = Boolean(spec.bike);
  fitEngine(engine, spec.id);
  backfire.fitTo(spec.exhaust);
  car.handling = ridingBike ? BIKE_HANDLING : undefined;
  carContactShadow.scale.set(ridingBike ? 0.35 : 1, ridingBike ? 0.53 : 1, 1);
  bmwHeadlights[0].position.set(ridingBike ? 0 : -0.62, ridingBike ? 0.87 : 0.62, ridingBike ? 0.68 : 2.2);
  bmwHeadlights[0].target.position.x = ridingBike ? 0 : -0.62 * 0.6;
  bmwHeadlights[1].intensity = ridingBike ? 0 : bmwHeadlights[0].intensity;
  altVehicleCache.forEach(({ group }, id) => {
    group.visible = id === spec.id;
  });
  DRIVER_EYE.set(spec.eye[0], spec.eye[1], spec.eye[2]);
  rearMirror?.fit(spec.eye, spec.targetLen, spec.mirror);
  const entry = altVehicleCache.get(spec.id);
  activeWheels = isBmw ? bmwWheels : entry?.wheels ?? [];
  activeAltSteering = entry?.steering ?? null;
  activeHunter = entry?.hunter ?? null;
  wheelRig.clear();
  if (activeHunter) {
    activeHunter.rider.setTexture(activeHunter.textures[hunterSuit]);
    activeHunter.rider.setDriverView(state.driverView && !state.paused);
  } else {
    activeWheels.forEach((wheel) => wheelRig.add(wheel));
  }
  tyreMarks.breakAll();
  if (vehicleBtn) vehicleBtn.textContent = spec.label;
}

const pauseVehicleBtns = VEHICLE_SPECS.map((spec, idx) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = spec.label;
  btn.dataset.vehicle = String(idx);
  btn.setAttribute('aria-pressed', String(idx === 0));
  btn.addEventListener('click', () => selectVehicle(idx));
  pauseVehiclesEl?.appendChild(btn);
  return btn;
});

const hunterSuitBtns = Object.entries(HUNTER_SUITS).map(([id, label]) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  btn.dataset.suit = id;
  btn.addEventListener('click', () => {
    hunterSuit = id;
    syncVehicleUI();
    if (activeHunter) {
      activeHunter.rider.setTexture(activeHunter.textures[id]);
      if (state.paused) pipeline.render();
    }
  });
  hunterSuitOptionsEl.appendChild(btn);
  return btn;
});

function syncVehicleUI() {
  const { id, label } = VEHICLE_SPECS[activeVehicleIdx];
  if (nfsCarNameEl) nfsCarNameEl.textContent = label;
  if (nfsStatCarEl) nfsStatCarEl.textContent = label;
  pauseVehicleBtns.forEach((btn, i) => {
    btn.setAttribute('aria-pressed', String(i === activeVehicleIdx));
  });
  hunterSuitsEl.hidden = id !== 'hunter350';
  hunterSuitBtns.forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.suit === hunterSuit));
  });
}

const EECO_MAT_SPECS = {
  body: () => new THREE.MeshPhysicalMaterial({ color: 0xe6ebf0, metalness: 0.25, roughness: 0.2, clearcoat: 1.0, clearcoatRoughness: 0.08 }),
  clearglass: () => new THREE.MeshPhysicalMaterial({ color: 0x182a36, roughness: 0.06, metalness: 0.25, clearcoat: 1.0, transparent: true, opacity: 0.68 }),
  rim: () => new THREE.MeshStandardMaterial({ color: 0xd0d6dc, metalness: 0.85, roughness: 0.25 }),
  chrome: () => new THREE.MeshStandardMaterial({ color: 0xe6ecf0, metalness: 0.95, roughness: 0.12 }),
  mirror: () => new THREE.MeshStandardMaterial({ color: 0xe6ecf0, metalness: 0.95, roughness: 0.08 }),
  blackplastic: () => new THREE.MeshStandardMaterial({ color: 0x191c20, roughness: 0.68, metalness: 0.12 }),
  bottomblack: () => new THREE.MeshStandardMaterial({ color: 0x141618, roughness: 0.8 }),
  honeycomb: () => new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.72 }),
  grey: () => new THREE.MeshStandardMaterial({ color: 0x626870, roughness: 0.6 }),
  interior: () => new THREE.MeshStandardMaterial({ color: 0x26282b, roughness: 0.88 }),
  whiteint: () => new THREE.MeshStandardMaterial({ color: 0xc2c4c0, roughness: 0.85 }),
  seatouter: () => new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.9 }),
  seatinnerchecks: () => new THREE.MeshStandardMaterial({ color: 0x52565c, roughness: 0.92 }),
  seatbelt: () => new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.88 }),
  radio: () => new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.5 }),
  red: () => new THREE.MeshStandardMaterial({ color: 0xc81e1e, roughness: 0.2 }),
  realightglass: () => new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0x7f1d1d, emissiveIntensity: 0.45, roughness: 0.18 }),
  redbulb: () => new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.6, roughness: 0.2 }),
  indicator: () => new THREE.MeshStandardMaterial({ color: 0xe8811a, emissive: 0x7a3200, emissiveIntensity: 0.25, roughness: 0.22 }),
  orange: () => new THREE.MeshStandardMaterial({ color: 0xe8811a, roughness: 0.28 }),
  decals: () => new THREE.MeshStandardMaterial({ color: 0xd8dee4, metalness: 0.85, roughness: 0.2 }),
  reardecal: () => new THREE.MeshStandardMaterial({ color: 0xd8dee4, metalness: 0.85, roughness: 0.2 }),
};

const zenTexLoader = new THREE.TextureLoader();
const zenTexCache = new Map();
function zenTex(file, srgb = false) {
  if (!zenTexCache.has(file)) {
    const tex = zenTexLoader.load(`models/zen/textures-web/${file}.webp`);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = srgb ? 8 : 4;
    zenTexCache.set(file, tex);
  }
  return zenTexCache.get(file);
}

function zenPbr(prefix, { metalness = 0.2, roughness = 0.85, clearcoat = 0.9, useMetalMap = false, normal = false, bump = false } = {}) {
  return () => new THREE.MeshPhysicalMaterial({
    map: zenTex(`${prefix}_Base_Color`, true),
    roughnessMap: zenTex(`${prefix}_Roughness`),
    ...(useMetalMap ? { metalnessMap: zenTex(`${prefix}_Metallic`) } : {}),
    ...(normal ? { normalMap: zenTex(`${prefix}_Normal`) } : {}),
    ...(bump ? { bumpMap: zenTex(`${prefix}_Height`), bumpScale: 0.015 } : {}),
    metalness,
    roughness,
    clearcoat,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.0,
    side: THREE.DoubleSide,
  });
}

const ZEN_MAT_SPECS = {
  'car paint': zenPbr('Car_paint', { metalness: 0.2, roughness: 0.82, clearcoat: 1.0 }),
  paint: zenPbr('Car_paint', { metalness: 0.2, roughness: 0.82, clearcoat: 1.0 }),
  'body.nardo': zenPbr('Car_paint', { metalness: 0.2, roughness: 0.82, clearcoat: 1.0 }),
  fender_front: zenPbr('Fender_front', { metalness: 0.2, roughness: 0.8, clearcoat: 0.95 }),
  fender_rear: zenPbr('fender_rear', { metalness: 0.2, roughness: 0.8, clearcoat: 0.95 }),
  radiator: zenPbr('Radiator', { metalness: 0.65, roughness: 0.65, clearcoat: 0.0, useMetalMap: true, normal: true }),
  turbofan: zenPbr('Turbofan', { metalness: 0.45, roughness: 0.72, clearcoat: 0.6, useMetalMap: true }),
  turbofantexture_f: zenPbr('TurbofanTexture_F', { metalness: 0.45, roughness: 0.72, clearcoat: 0.6, useMetalMap: true }),
  turbofantexture_r: zenPbr('TurbofanTexture_R', { metalness: 0.45, roughness: 0.72, clearcoat: 0.6, useMetalMap: true, normal: true }),
  tyre: zenPbr('Tyre', { metalness: 0.05, roughness: 1.0, clearcoat: 0.0, bump: true }),
  tire: zenPbr('Tyre', { metalness: 0.05, roughness: 1.0, clearcoat: 0.0, bump: true }),
  'body.black': () => new THREE.MeshPhysicalMaterial({ color: 0x1a1d22, metalness: 0.3, roughness: 0.28, clearcoat: 0.9, clearcoatRoughness: 0.08 }),
  blackrefl: () => new THREE.MeshPhysicalMaterial({ color: 0x16191e, metalness: 0.45, roughness: 0.16, clearcoat: 1.0 }),
  wheel_stock: () => new THREE.MeshStandardMaterial({ color: 0x262a30, metalness: 0.82, roughness: 0.28 }),
  carbon: () => new THREE.MeshPhysicalMaterial({ color: 0x1f2228, metalness: 0.25, roughness: 0.34, clearcoat: 0.8 }),
  glass: () => new THREE.MeshPhysicalMaterial({
    color: 0x1d2d38,
    map: zenTex('Zen_windows_Glass_BaseColor', true),
    roughnessMap: zenTex('Zen_windows_Glass_Roughness'),
    roughness: 0.35,
    metalness: 0.25,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.62,
  }),
  headlgt_glass: () => new THREE.MeshPhysicalMaterial({
    color: 0xe6edf2,
    map: zenTex('headlamp', true),
    roughness: 0.08,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  }),
  headlight_refl: () => new THREE.MeshStandardMaterial({ color: 0xf4f1e6, emissive: 0xffe8a8, emissiveIntensity: 0.8, metalness: 0.8, roughness: 0.18 }),
  mirror_refl: () => new THREE.MeshStandardMaterial({ color: 0xe6ecf0, metalness: 0.96, roughness: 0.06 }),
  redlights: () => new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0x991b1b, emissiveIntensity: 0.9, roughness: 0.18 }),
  redlgt: () => new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xb91c1c, emissiveIntensity: 1.1, roughness: 0.18 }),
  wgtlgt: () => new THREE.MeshStandardMaterial({ color: 0xf4f4f0, emissive: 0xfff3c4, emissiveIntensity: 0.5, roughness: 0.2 }),
  indicators_front: () => new THREE.MeshStandardMaterial({ color: 0xe8811a, emissive: 0x9a3d00, emissiveIntensity: 0.55, roughness: 0.2 }),
  rubber: () => new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.92 }),
  undercarriage: () => new THREE.MeshStandardMaterial({ color: 0x181a1c, roughness: 0.85 }),
  silver: () => new THREE.MeshStandardMaterial({ color: 0xd0d6dc, metalness: 0.85, roughness: 0.22 }),
  brass: () => new THREE.MeshStandardMaterial({ color: 0xc89d42, metalness: 0.88, roughness: 0.24 }),
};

function dressNamedMaterials(root, specs) {
  const cache = new Map();
  const swap = (mat) => {
    const key = (mat?.name || '').toLowerCase();
    const factory = specs[key];
    if (!factory) {
      if (mat && 'metalness' in mat && mat.metalness > 0.8) {
        mat.metalness = 0.28;
        mat.roughness = Math.max(mat.roughness ?? 0.35, 0.3);
      }
      return mat;
    }
    if (!cache.has(key)) cache.set(key, Object.assign(factory(), { name: mat.name }));
    return cache.get(key);
  };
  root.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    child.material = Array.isArray(child.material) ? child.material.map(swap) : swap(child.material);
  });
}

function showCarLoading(spec, share) {
  if (VEHICLE_SPECS[activeVehicleIdx] !== spec) return;
  const text = `Loading ${spec.label} · ${Math.floor(share * 100)}%`;
  if (vehicleBtn) vehicleBtn.textContent = text;
  if (nfsCarNameEl) nfsCarNameEl.textContent = text;
}

async function selectVehicle(idx) {
  const spec = VEHICLE_SPECS[idx];
  if (!spec) return;
  activeVehicleIdx = idx;
  syncVehicleUI();
  if (spec.id === 'bmw' || altVehicleCache.has(spec.id)) {
    showActiveVehicle(spec);
    showToast(`Vehicle: ${spec.label}`);
    if (state.paused) pipeline.render();
    return;
  }
  showCarLoading(spec, 0);
  if (loadingVehicles.has(spec.id)) return;
  loadingVehicles.add(spec.id);
  try {
    const { scene: root } = await (spec.load ? spec.load() : gltfLoader.loadAsync(
      spec.url,
      ({ loaded, total, lengthComputable }) => {
        if (lengthComputable) showCarLoading(spec, (loaded / total) * 0.95);
      }
    ));
    const toRemove = [];
    root.traverse((child) => {
      if (child.isMesh) {
        if (/^(bg|plane|platform|curve\.\d+)$|ground|shadow|studio|dome/i.test(child.name || '')) {
          toRemove.push(child);
          return;
        }
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    toRemove.forEach((child) => child.removeFromParent());
    if (spec.id === 'eeco') dressNamedMaterials(root, EECO_MAT_SPECS);
    else if (spec.id === 'zen') dressNamedMaterials(root, ZEN_MAT_SPECS);
    if (spec.bike) groupHunterWheels(root);
    else if (spec.id === 'zen' || spec.id === 'eeco') separateCarWheels(root);
    dressTyres(root, spec.id);
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const maxHoriz = Math.max(size.x, size.z) || 1;
    const scale = spec.targetLen / maxHoriz;
    root.scale.setScalar(scale);
    if (size.x > size.z) root.rotation.y = Math.PI / 2;
    const scaledBox = new THREE.Box3().setFromObject(root);
    const center = scaledBox.getCenter(new THREE.Vector3());
    root.position.set(-center.x, -scaledBox.min.y, -center.z);
    const wrap = new THREE.Group();
    wrap.add(root);
    wrap.visible = false;
    const wheels = pivotWheels(wrap);
    const steering = spec.steering ? mountSteering(wrap, spec.steering) : null;
    wheels.forEach((wheel) => { wheel.position.y = wheel.userData.radius; });
    let hunter = null;
    if (spec.bike) {
      const [rear, front] = wheels.sort((a, b) => a.position.z - b.position.z);
      const bars = mountHunterSteering(root, front);
      const textures = await loadHunterRiderTextures();
      const rider = mountHunterRider(root, bars, textures[hunterSuit]);
      hunter = { bars, rider, textures, front, rear };
    }
    chassis.add(wrap);
    await pipeline.prepare(wrap).catch(console.error); // building its shaders while driving would freeze the picture
    altVehicleCache.set(spec.id, { group: wrap, wheels, steering, hunter });
    if (VEHICLE_SPECS[activeVehicleIdx].id === spec.id) {
      syncVehicleUI();
      showActiveVehicle(spec);
      showToast(`Vehicle: ${spec.label}`);
      if (state.paused) pipeline.render();
    }
  } catch (err) {
    console.warn('Vehicle load error:', err);
    if (VEHICLE_SPECS[activeVehicleIdx] !== spec) return;
    showToast(`Could not load ${spec.label}`);
    activeVehicleIdx = 0;
    showActiveVehicle(VEHICLE_SPECS[0]);
    syncVehicleUI();
    if (state.paused) pipeline.render();
  } finally {
    loadingVehicles.delete(spec.id);
  }
}

function cycleVehicle() {
  selectVehicle((activeVehicleIdx + 1) % VEHICLE_SPECS.length);
}

const DRIVER_EYE = new THREE.Vector3(0.34, 1.13, -0.22);
const DRIVER_PITCH = -0.05;
const CAMERA_SETTLE_SECONDS = 10;
const MAP_ZOOM = { start: 1800, min: 90, max: 500000 };
const state = {
  mapView: false,
  paused: false,
  mapZoom: MAP_ZOOM.start,
  mapPanX: 0,
  mapPanZ: 0,
  x: SPAWN.x,
  z: SPAWN.z,
  chaseYawOffset: 0,
  chasePitch: 0.22,
  driverView: false,
  driverPitch: DRIVER_PITCH,
  won: false,
  audioCtx: null,
};

let roadExploration = null;
let lastRoadExplorationTime = -1;
let shownRoadExploration = '';
loadRoadExploration().then((exploration) => {
  roadExploration = exploration;
  shownRoadExploration = '';
}).catch((error) => console.error('Road exploration could not load', error));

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

const MUSIC_TRACKS = ['AmbientLight', 'Horizon', 'TheCalling'];
let backgroundMusic;
let musicRequested = false;
let musicWorldReady = false;

function createBackgroundMusic() {
  const audio = new Audio();
  audio.preload = 'none';
  audio.volume = 0.1;
  let track = 0;
  audio.src = `sounds/music/${MUSIC_TRACKS[track]}.mp3`;
  audio.addEventListener('ended', () => {
    track = (track + 1) % MUSIC_TRACKS.length;
    audio.src = `sounds/music/${MUSIC_TRACKS[track]}.mp3`;
    syncBackgroundMusic();
  });
  return audio;
}

function syncBackgroundMusic() {
  if (muted || state.paused || document.hidden) {
    backgroundMusic?.pause();
    return;
  }
  if (!musicRequested || !musicWorldReady) return;
  backgroundMusic ??= createBackgroundMusic();
  if (backgroundMusic.paused) {
    backgroundMusic.play().catch((error) => {
      if (error.name !== 'NotAllowedError' && error.name !== 'AbortError') {
        console.warn('Background music could not play:', error);
      }
    });
  }
}

function startEngineSound() {
  const ctx = getAudioCtx();
  if (ctx.state === 'suspended') ctx.resume();
  engineSound ??= createEngineSound(ctx, starterRecording);
  if (!loading.isActive()) {
    musicRequested = true;
    syncBackgroundMusic();
  }
}

const CROWN_HEIGHT = 7;
const crownsNear = (x, z, range) => stream.treesNear(x, z, range)
  .map(([treeX, treeZ]) => ({ x: treeX, y: heightAt(treeX, treeZ) + CROWN_HEIGHT, z: treeZ }));
const soundscape = createSoundscape(getAudioCtx(), { highway: HIGHWAY.centre, waters: [...geo.water, ...geo.streams], treesNear: crownsNear });

const METRO_SPEED = 18;
const RAIL_SPEED = 24;
const trafficAudio = animatables.traffic.map(() => ({ kind: '', x: 0, y: 0, z: 0, vx: 0, vz: 0, topSpeed: 0, blocked: false }));
const metroAudio = animatables.metroTrains.map(() => ({ cars: [], speed: 0, waiting: false }));
const railAudio = animatables.railTrains.map(() => ({ cars: [], speed: RAIL_SPEED }));
const soundScene = {
  listener: null, facing: null, time: '', speed: 0, inside: false,
  traffic: trafficAudio, metroTrains: metroAudio, railTrains: railAudio,
};

function fillVisibleCars(train, out) {
  out.length = 0;
  const children = train.children;
  for (let i = 0; i < children.length; i++) {
    if (children[i].visible) out.push(children[i].position);
  }
}

function hearSurroundings(dt) {
  if (state.audioCtx.state !== 'running') return;
  const traffic = animatables.traffic;
  for (let i = 0; i < traffic.length; i++) {
    const v = traffic[i];
    const entry = trafficAudio[i];
    entry.kind = v.kind;
    entry.x = v.mesh.position.x;
    entry.y = v.mesh.position.y;
    entry.z = v.mesh.position.z;
    entry.vx = v.box.vx;
    entry.vz = v.box.vz;
    entry.topSpeed = v.speed;
    entry.blocked = v.blocked;
  }
  const metros = animatables.metroTrains;
  for (let i = 0; i < metros.length; i++) {
    const m = metros[i];
    const entry = metroAudio[i];
    fillVisibleCars(m.train, entry.cars);
    entry.waiting = m.wait > 0;
    entry.speed = entry.waiting ? 0 : m.speed ?? METRO_SPEED;
  }
  const rails = animatables.railTrains;
  for (let i = 0; i < rails.length; i++) {
    fillVisibleCars(rails[i].train, railAudio[i].cars);
  }
  soundScene.listener = camera.position;
  soundScene.facing = camera.getWorldDirection(tmpAhead);
  soundScene.weather = weather;
  soundScene.time = TIMES[timeIdx].name;
  soundScene.speed = car.speed;
  soundScene.inside = state.driverView;
  soundscape.update(soundScene, dt, !state.mapView && !muted);
}

function pauseSoundWhenHidden() {
  syncBackgroundMusic();
  if (document.hidden || state.paused) state.audioCtx.suspend();
  else state.audioCtx.resume();
}

const GARAGE_SHOTS = {
  overview: { angle: 0.72, distance: 5.2, height: 1.32 },
  cars: { angle: 0.95, distance: 5.8, height: 0.95 },
  lighting: { angle: 2.5, distance: 7.2, height: 2.1 },
  controls: { angle: 1.6, distance: 5, height: 1.1 },
  credits: { angle: 3.5, distance: 6, height: 1.3 },
};
const GARAGE_NEAREST = 3;
const GARAGE_CLEARANCE = 0.4;
let garageShot;
let garageDestination;
let garageEntry;
let garageTarget = GARAGE_SHOTS.overview;
let garageTime = 0;
let garageSide = 1;

function clearReach(turn, farthest) {
  const angle = car.heading + turn;
  let reach = GARAGE_NEAREST;
  while (reach < farthest) {
    const next = reach + GARAGE_CLEARANCE;
    if (colliders.blocks(car.x + Math.sin(angle) * next, car.z + Math.cos(angle) * next, GARAGE_CLEARANCE)) return reach;
    reach = next;
  }
  return farthest;
}
const clearGarageReach = (side) => clearReach(garageTarget.angle * side, garageTarget.distance);

const GARAGE_FARTHEST = Math.max(...Object.values(GARAGE_SHOTS).map(({ distance }) => distance));
const blocksGarageView = ({ mesh, box }) => Math.hypot(mesh.position.x - car.x, mesh.position.z - car.z) < GARAGE_FARTHEST + box.hd + 1;
const trafficShadows = createContactShadows(scene, animatables.traffic.length);
function shadeUnderTraffic() {
  if (!state.mapView) {
    camera.getWorldDirection(tmpAhead);
    const hLen = Math.hypot(tmpAhead.x, tmpAhead.z);
    if (hLen > 1e-4) trafficShadows.setCamera(camera.position.x, camera.position.z, tmpAhead.x / hLen, tmpAhead.z / hLen);
    else trafficShadows.setCamera(camera.position.x, camera.position.z, 0, 0);
  } else {
    trafficShadows.setCamera(camera.position.x, camera.position.z, 0, 0);
  }
  trafficShadows.clear();
  const traffic = animatables.traffic;
  for (let i = 0; i < traffic.length; i++) {
    const v = traffic[i];
    if (v.mesh.visible && v.placed && v.box) {
      trafficShadows.add(v.mesh.matrixWorld, v.box.hw * 3, v.box.hd * 2.6);
    }
  }
  trafficShadows.finish();
}
function hideTrafficInView() {
  const traffic = animatables.traffic;
  for (let i = 0; i < traffic.length; i++) {
    const v = traffic[i];
    if (blocksGarageView(v)) v.mesh.visible = false;
  }
  shadeUnderTraffic();
}

function sunlitSide() {
  const sunAngle = Math.atan2(sunDirVec.x, sunDirVec.z);
  return Math.sin(sunAngle - car.heading) >= 0 ? 1 : -1;
}

function clearerSide(preferred) {
  const reach = clearGarageReach(preferred);
  return reach < garageTarget.distance && clearGarageReach(-preferred) > reach ? -preferred : preferred;
}

function targetGarageShot() {
  return { turn: garageTarget.angle * garageSide, height: garageTarget.height, distance: clearGarageReach(garageSide) };
}

function setGarageTab(tab) {
  garageTarget = GARAGE_SHOTS[tab];
  garageSide = clearerSide(garageSide);
  garageDestination = targetGarageShot();
  nfsTabBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.tab === tab)));
  nfsPips.forEach((pip) => pip.setAttribute('aria-selected', String(pip.dataset.tab === tab)));
  nfsPanels.forEach((panel) => { panel.hidden = panel.dataset.panel !== tab; });
}

function frameGarageCamera(dt) {
  const still = calmMotion.matches;
  garageTime += dt;
  garageShot = still ? garageDestination : blendOrbits(garageShot, garageDestination, 1 - Math.exp(-4 * dt));
  const share = still ? 1 : easeInOut(Math.min(1, garageTime / GLIDE_SECONDS));
  const orbit = { ...garageShot, turn: garageShot.turn + (still ? 0 : Math.sin(garageTime * 0.24) * 0.14) };
  const shot = garageEntry ? blendOrbits(garageEntry.orbit, orbit, share) : orbit;
  const angle = car.heading + shot.turn;
  camera.up.set(0, 1, 0);
  camera.position.set(
    car.x + Math.sin(angle) * shot.distance,
    car.y + shot.height,
    car.z + Math.cos(angle) * shot.distance
  );
  camera.lookAt(car.x, car.y + GARAGE_LOOK_HEIGHT, car.z);
  hideCloserThan(NEAREST_VIEW);
  if (garageEntry) {
    camera.quaternion.slerp(garageEntry.facing, 1 - share);
    if (share === 1) garageEntry = null;
  }
  animatables.grass.update(camera, car);
}

function syncPauseUI() {
  const loc = placeName(state.x, state.z);
  pauseLocationEl.textContent = loc;
  if (nfsStatLocEl) nfsStatLocEl.textContent = loc;
  if (nfsStatTimeEl) nfsStatTimeEl.textContent = weatherLabel();
  seasonBtn.textContent = 'Season · ' + weather.season + ' ›';
  document.getElementById('weather-status').textContent = weather.region + ' · ' + weatherLabel();
  if (nfsStatCamEl) nfsStatCamEl.textContent = state.driverView ? 'Driver' : 'Chase';
  syncVehicleUI();
  if (pauseSoundLabel) pauseSoundLabel.textContent = muted ? 'Sound: Muted' : 'Sound: On';
  pauseSoundBtn.setAttribute('aria-pressed', String(muted));
  pauseCameraBtns.forEach((btn) => {
    const isDriver = btn.dataset.camera === 'driver';
    btn.setAttribute('aria-pressed', String(isDriver === state.driverView));
  });
  pauseTimeBtns.forEach((btn) => {
    btn.setAttribute('aria-pressed', String(Number(btn.dataset.time) === timeIdx));
  });
}

function clearKeys() {
  Object.keys(keys).forEach((code) => { keys[code] = false; });
}

function labelGarage(title, exitText) {
  pauseTitleEl.textContent = title;
  resumeLabelEl.textContent = exitText;
  nfsExitHintEl.textContent = exitText;
}

const welcome = () => (savedPose ? 'Back where you left off' : 'Welcome to Kochi & Aluva');

function openStartMenu() {
  openPause();
  labelGarage('Kerala 3D', 'Start Drive');
  pauseMenu.addEventListener('close', () => {
    startIgnition();
    showToast(`${welcome()} · ${padHints.isShown() ? 'hold the right trigger' : 'press W'} to drive`);
  }, { once: true });
}

function openPause() {
  if (loading.isActive() || pauseMenu.open) return;
  clearKeys();
  dragging = false;
  state.paused = true;
  syncBackgroundMusic();
  pipeline.look.uMotionBlur.value = 0;
  pauseBtn.setAttribute('aria-expanded', 'true');
  labelGarage('GARAGE', 'Exit Garage');
  setGarageTab('overview');
  hideTrafficInView();
  garageSide = clearerSide(sunlitSide());
  garageDestination = targetGarageShot();
  garageShot = garageDestination;
  garageTime = 0;
  garageEntry = { orbit: orbitAround(car, camera.position), facing: camera.quaternion.clone() };
  glide = null;
  bmwWindows.forEach((pane) => { pane.visible = true; });
  activeHunter?.rider.setDriverView(false);
  syncPauseUI();
  rearMirror?.update(false);
  frameGarageCamera(0);
  pipeline.render();
  state.audioCtx?.suspend();
  pauseMenu.showModal();
}

function closePause() {
  if (pauseMenu.open) pauseMenu.close();
}

function onPauseClosed() {
  state.paused = false;
  musicRequested = true;
  syncBackgroundMusic();
  pauseBtn.setAttribute('aria-expanded', 'false');
  clearKeys();
  applyDriverView();
  startGlide();
  if (!document.hidden) state.audioCtx?.resume();
}

if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e) => {
    const r = pauseMenu.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  pauseMenu.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
  pauseMenu.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e)) closePause(); });
}

function startIgnition() {
  if (state.mapView || car.engineOn || starterTime > 0) return;
  startEngineSound();
  starterTime = STARTER_SECONDS;
  if (!muted) engineSound.crank(engine.profile);
}

function switchOff() {
  car.engineOn = false;
  starterTime = 0;
}

function toggleIgnition() {
  if (state.mapView) return;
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
  const strength = Math.min(1, car.impact / LOUDEST_IMPACT);
  if (padHints.isShown()) gamepad.rumble(strength);
  if (!muted && !document.hidden) engineSound?.crash(strength);
}

function flipUpright() {
  if (!mountainDrive.isActive()) return;
  mountainDrive.flip(car);
  flipBtn.hidden = true;
}

const updateDrivingHud = createDrivingHud(document.getElementById('driving-hud'), [document.getElementById('driving-hud'), minimapBtn]);

function carStatus() {
  if (starterTime > 0) return 'Starting…';
  if (!car.engineOn) return 'Engine off · E';
  if (mountainDrive.isActive()) return mountainDrive.surface();
  return 'Engine on · E';
}

function runEngine(throttle, dt) {
  const driving = !state.mapView;
  if (driving) runStarter(dt);
  const pop = driving ? updateEngine(engine, { speed: car.speed, throttle, running: car.engineOn }, dt) : 0;
  const audible = driving && !muted && !document.hidden;
  engineSound?.update(engine, audible);
  if (pop && !ridingBike) backfire.fire(pop);
  backfire.update(dt, camera);
  if (pop && audible) engineSound?.pop(pop);
}

function toggleSound() {
  muted = !muted;
  syncBackgroundMusic();
  showToast(muted ? 'Sound off' : 'Sound on');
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
  sunLight.shadow.autoUpdate = !state.mapView;
  minimapBtn.setAttribute('aria-pressed', String(state.mapView));
  camera.near = state.mapView ? 40 : NEAREST_VIEW;
  camera.far = state.mapView ? MAP_FAR : view.far;
  camera.updateProjectionMatrix();
  underwater.hidden = true;
  if (!state.mapView) {
    fullMap.hide();
    camera.up.set(0, 1, 0);
  } else {
    state.mapZoom = MAP_ZOOM.start;
    state.mapPanX = state.x;
    state.mapPanZ = state.z;
  }
}

const placeName = (x, z) => (inOriginal(x, z) ? neighbourhoodAt : locationLabel)(x, z);

function nearestDrivePoint(x, z) {
  const hw = closestOnLine(x, z, HIGHWAY.centre);
  let best = { x: hw.x, z: hw.z, yaw: hw.yaw, distance: hw.distance, onHighway: true };
  for (const lane of LANES) {
    if (lane.width < 3.6) continue;
    const hit = closestOnLine(x, z, lane.points);
    if (hit.distance < best.distance) best = { x: hit.x, z: hit.z, yaw: hit.yaw, distance: hit.distance, onHighway: false };
  }
  return best;
}

const LEFT_LANE = 1.6; // starts lie on the middle of the road, where oncoming traffic would meet the car
function jumpToLocation(id) {
  if (!id) return;
  let target;
  if (Object.hasOwn(starts, id)) {
    const [x, z, heading] = starts[id];
    const left = Object.hasOwn(MOUNTAIN_STARTS, id) ? 0 : LEFT_LANE;
    target = { x: x + Math.cos(heading) * left, z: z - Math.sin(heading) * left, heading, label: id };
  } else if (id === 'ambattukavu-home') {
    target = { x: SPAWN.x, z: SPAWN.z, heading: SPAWN.heading, label: 'Ambattukavu (Home)' };
  } else {
    const place = landmark(id);
    if (!place) return;
    if (id === 'marthanda-varma-bridge' || id === 'mangalapuzha-bridge') {
      const hit = closestOnLine(place.x, place.z, HIGHWAY.centre);
      const backX = hit.x - Math.sin(hit.yaw) * 45;
      const backZ = hit.z - Math.cos(hit.yaw) * 45;
      const start = closestOnLine(backX, backZ, HIGHWAY.centre);
      const off = HIGHWAY.carriagewayOffset;
      target = {
        x: start.x + Math.cos(start.yaw) * off,
        z: start.z - Math.sin(start.yaw) * off,
        heading: start.yaw,
        label: place.name,
      };
    } else if (id === 'aluva-manappuram' || id === 'aluva-mahadeva-temple') {
      target = { x: place.x + 12, z: place.z + 18, heading: Math.PI, label: place.name };
    } else {
      const road = nearestDrivePoint(place.x, place.z);
      const shift = road.onHighway ? HIGHWAY.carriagewayOffset : 0;
      const px = road.x + Math.cos(road.yaw) * shift;
      const pz = road.z - Math.sin(road.yaw) * shift;
      const heading = road.distance > 12 ? Math.atan2(place.x - px, place.z - pz) : road.yaw;
      target = { x: px, z: pz, heading, label: place.name };
    }
  }
  arriveAt(target);
}

function arriveAt(target) {
  if (state.mapView) toggleMapView(false);
  mountainDrive.leave();
  tyreMarks.breakAll();
  putCar(target.x, target.z, target.heading);
  haze = hazeAt(target.x, target.z);
  state.x = car.x;
  state.z = car.z;
  state.chaseYawOffset = 0;
  poseCar(false, 0.016);
  placeCarCamera(CAMERA_SETTLE_SECONDS);
  showToast(`Jumped to ${target.label}`);
}

const FAST_TRAVEL_REACH = 1000;
async function fastTravel(place) {
  if (place.id) {
    jumpToLocation(place.id);
    return true;
  }
  const local = nearestDrivePoint(place.x, place.z);
  let road = inOriginal(local.x, local.z) ? local : { distance: Infinity };
  if (!inOriginal(place.x, place.z)) {
    try {
      const far = await findRoad(place.x, place.z);
      if (far.distance < road.distance) road = far;
    } catch (error) {
      console.error(error);
      showToast('Could not load the roads there. Try again.');
      return false;
    }
  }
  if (road.distance > FAST_TRAVEL_REACH) {
    showToast('No road near there. Zoom in and click closer to one.');
    return false;
  }
  const shift = road.onHighway ? HIGHWAY.carriagewayOffset : 0;
  const x = road.x + Math.cos(road.yaw) * shift;
  const z = road.z - Math.sin(road.yaw) * shift;
  arriveAt({ x, z, heading: road.yaw, label: placeName(x, z) });
  return true;
}

function applyDriverView() {
  bmwWindows.forEach((pane) => { pane.visible = !state.driverView; });
  activeHunter?.rider.setDriverView(state.driverView && !state.paused);
  viewBtn.textContent = state.driverView ? 'Driver View' : 'Chase View';
  viewBtn.setAttribute('aria-pressed', String(state.driverView));
  viewBtn.classList.toggle('active', state.driverView);
}

function toggleDriverView() {
  if (state.mapView) toggleMapView(false);
  state.driverView = !state.driverView;
  state.chaseYawOffset = 0;
  state.driverPitch = DRIVER_PITCH;
  if (!state.paused) {
    applyDriverView();
    placeCarCamera(CAMERA_SETTLE_SECONDS);
  }
}

function resetGame() {
  collected.clear();
  beacons.forEach((b) => {
    b.gem.visible = true;
    b.beam.visible = true;
    b.ring.material.color.setHex(0xf4b942);
  });
  putCar(SPAWN.x, SPAWN.z, SPAWN.heading);
  state.won = false;
  if (state.mapView) toggleMapView(false);
  winOverlay.classList.add('hidden');
  showToast('Welcome to Kochi & Aluva! Explore all ' + LANDMARKS.length + ' landmarks.');
}

const keys = {};
const PEDAL_KEYS = new Set(['KeyW', 'KeyS', 'ArrowUp', 'ArrowDown']);
const DRIVE_SCROLL_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
window.addEventListener('keydown', (e) => {
  if (/^(SELECT|INPUT|TEXTAREA)$/.test(e.target?.tagName)) return;
  if (pauseMenu.open) {
    if (!e.repeat && e.code === 'KeyP') closePause();
    const active = document.activeElement;
    const nav = pauseMenu.querySelector('.nfs-nav');
    const panel = pauseMenu.querySelector('.nfs-card:not([hidden])');
    const navItems = [...nav.querySelectorAll('button')];
    const panelItems = [...(panel?.querySelectorAll('button:not(:disabled), a[href], select') ?? [])]
      .filter((item) => !item.closest('[hidden]'));
    if (e.code === 'ArrowRight' && nav.contains(active) && panelItems.length) {
      e.preventDefault();
      panelItems[0].focus();
    } else if (e.code === 'ArrowLeft' && panel?.contains(active)) {
      e.preventDefault();
      nav.querySelector('[data-tab][aria-pressed="true"]')?.focus();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.code)) {
      const items = panel?.contains(active) ? panelItems : navItems;
      if (!items.length) return;
      const direction = e.code === 'ArrowUp' ? -1 : 1;
      const index = items.indexOf(active);
      const next = e.code === 'Home' || index < 0 ? 0 : e.code === 'End' ? items.length - 1
        : (index + direction + items.length) % items.length;
      e.preventDefault();
      items[next].focus();
    }
    return;
  }
  if (DRIVE_SCROLL_KEYS.has(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'Escape') {
    e.preventDefault();
    if (state.mapView) toggleMapView(false);
    else openPause();
    return;
  }
  if (e.code === 'KeyP') {
    openPause();
    return;
  }
  if (e.code === 'KeyM') toggleMapView();
  if (e.code === 'KeyL') {
    jumpTime((timeIdx + 1) % TIMES.length);
  }
  startEngineSound();
  if (playerPilot && e.code === 'KeyG') setPilot(!automatic);
  if (e.code === 'KeyE') {
    if (automatic) setPilot(false);
    toggleIgnition();
  }
  if (PEDAL_KEYS.has(e.code)) startIgnition();
  if (e.code === 'KeyC') toggleDriverView();
  if (e.code === 'KeyR') flipUpright();
  if (e.code === 'KeyF') takePhoto();
  if (e.code === 'KeyN') toggleSound();
  if (e.code === 'KeyH') {
    playAutoHorn();
    const yielded = reactToHorn(animatables.traffic, car.x, car.z);
    if (yielded > 0) showToast(`Honked — ${yielded} nearby vehicle${yielded > 1 ? 's' : ''} yielding`);
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') e.preventDefault();
  keys[e.code] = false;
});
window.addEventListener('blur', () => {
  Object.keys(keys).forEach((code) => { keys[code] = false; });
});

const mapMetresPerPixel = () => (2 * state.mapZoom * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / window.innerHeight;
const fullMap = createFullMap(document.getElementById('full-map'));

function zoomMap(factor) {
  state.mapZoom = THREE.MathUtils.clamp(state.mapZoom * factor, MAP_ZOOM.min, MAP_ZOOM.max);
}

function panMap(dx, dy) {
  const scale = mapMetresPerPixel();
  [state.mapPanX, state.mapPanZ] = clampToKerala(state.mapPanX + dx * scale, state.mapPanZ + dy * scale);
}

window.addEventListener('wheel', (e) => {
  if (!state.mapView) return;
  e.preventDefault();
  zoomMap(e.deltaY > 0 ? 1.12 : 0.89);
}, { passive: false });

window.addEventListener('pointermove', (e) => {
  if (!state.mapView || !dragging) return;
  panMap(-e.movementX, -e.movementY);
});

let mapPress;
let dragging = false;
let lastX = 0;
let lastY = 0;

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  mapPress = state.mapView ? [e.clientX, e.clientY] : null;
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
});

window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  if (state.mapView) {
    if (mapPress && Math.hypot(e.clientX - mapPress[0], e.clientY - mapPress[1]) > 5) mapPress = null;
    return;
  }
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  lookAround(dx, dy);
});

function lookAround(dx, dy) {
  if (state.driverView) {
    state.chaseYawOffset = THREE.MathUtils.clamp(state.chaseYawOffset - dx * 0.0045, -2.2, 2.2);
    state.driverPitch = THREE.MathUtils.clamp(state.driverPitch - dy * 0.0038, -0.9, 1.3);
  } else {
    state.chaseYawOffset -= dx * 0.0055;
    state.chasePitch = THREE.MathUtils.clamp(state.chasePitch - dy * 0.004, HIGHEST_LOOK, 1.2);
  }
}

function cancelDrag() {
  dragging = false;
  mapPress = null;
}
window.addEventListener('pointercancel', cancelDrag);
window.addEventListener('blur', cancelDrag);
window.addEventListener('pointerup', (e) => {
  if (state.mapView && mapPress && e.target === canvas) waypoint.pick(e.clientX, e.clientY);
  cancelDrag();
});
const JUMP_GROUPS = { beach: 'Beaches', waterfall: 'Waterfalls', view: 'Hills, temples and sights', lighthouse: 'Lighthouses', dam: 'Dams' };
const kindOfPlace = Object.fromEntries([...SIGHTS.map(({ name, kind }) => [name, kind]), ...Object.keys(DAM_STARTS).map((name) => [name, 'dam'])]);
const jumpGroups = Object.fromEntries([...Object.entries(JUMP_GROUPS), ['town', 'Kerala · towns and more']].map(([kind, label]) => {
  const group = document.createElement('optgroup');
  group.label = label;
  jumpSelect?.append(group);
  return [kind, group];
}));
for (const name of Object.keys(starts)) {
  const kind = kindOfPlace[name];
  jumpGroups[!kind ? 'town' : jumpGroups[kind] ? kind : 'view'].append(new Option(name, name));
}
jumpSelect?.addEventListener('change', () => {
  const id = jumpSelect.value;
  jumpToLocation(id);
  jumpSelect.value = '';
  jumpSelect.blur();
});
engineBtn.addEventListener('click', toggleIgnition);
Object.entries({
  'hud-start': startIgnition,
  'hud-garage': openPause,
  'hud-map': toggleMapView,
  'hud-camera': toggleDriverView,
  'hud-photo': takePhoto,
}).forEach(([id, act]) => {
  document.getElementById(id).addEventListener('click', (e) => {
    e.currentTarget.blur();
    act();
  });
});
viewBtn.addEventListener('click', toggleDriverView);
window.addEventListener('pointerup', () => { if (!state.paused) startEngineSound(); });
document.addEventListener('visibilitychange', pauseSoundWhenHidden);
minimapBtn.addEventListener('click', () => toggleMapView());
vehicleBtn?.addEventListener('click', cycleVehicle);
timeBtn.addEventListener('click', () => {
  jumpTime((timeIdx + 1) % TIMES.length);
});
flipBtn.addEventListener('click', flipUpright);
pauseBtn.addEventListener('click', openPause);
pauseMenu.addEventListener('close', onPauseClosed);
document.getElementById('btn-resume').addEventListener('click', closePause);
nfsTabBtns.forEach((btn) => btn.addEventListener('click', () => setGarageTab(btn.dataset.tab)));
pauseMenu.addEventListener('pointerover', (e) => e.target.closest('button, a')?.focus({ preventScroll: true }));
nfsPips.forEach((pip) => pip.addEventListener('click', () => setGarageTab(pip.dataset.tab)));
const viewDistanceBtns = Array.from(pauseMenu.querySelectorAll('[data-view-distance]'));
const viewDistanceLevel = document.getElementById('view-distance-level');
function chooseViewDistance(name) {
  setViewDistance(name);
  autoVisualQuality = 1;
  viewDistanceLevel.textContent = view.name;
  viewDistanceBtns.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.viewDistance === view.choice)));
  renderer.shadowMap.enabled = !softwareRendering && view.name !== 'low';
  camera.far = state.mapView ? MAP_FAR : view.far;
  camera.updateProjectionMatrix();
}
function lowerAutomaticQuality() {
  if (view.choice !== 'auto') return;
  if (view.name !== 'low') recommendViewDistance('low');
  viewDistanceLevel.textContent = view.name;
  viewDistanceBtns.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.viewDistance === view.choice)));
  renderer.shadowMap.enabled = false;
  autoVisualQuality = 0;
  camera.far = state.mapView ? MAP_FAR : view.far;
  camera.updateProjectionMatrix();
}
chooseViewDistance(view.choice);
const frameLimiter = createFrameLimiter();
const frameLimitBtns = Array.from(pauseMenu.querySelectorAll('[data-frame-limit]'));
function chooseFrameLimit(choice) {
  frameLimiter.setLimited(choice === '60');
  localStorage.setItem(FRAME_LIMIT_KEY, choice);
  frameLimitBtns.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.frameLimit === choice)));
}
chooseFrameLimit(localStorage.getItem(FRAME_LIMIT_KEY) === 'off' ? 'off' : '60');
frameLimitBtns.forEach((button) => button.addEventListener('click', () => chooseFrameLimit(button.dataset.frameLimit)));
const mirrorBtns = Array.from(pauseMenu.querySelectorAll('[data-mirror]'));
function chooseMirror(choice) {
  mirrorWanted = choice === 'on';
  localStorage.setItem(MIRROR_KEY, choice);
  mirrorBtns.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mirror === choice)));
}
document.getElementById('mirror-setting').hidden = !rearMirror;
chooseMirror(mirrorWanted ? 'on' : 'off');
mirrorBtns.forEach((button) => button.addEventListener('click', () => chooseMirror(button.dataset.mirror)));
viewDistanceBtns.forEach((button) => button.addEventListener('click', () => chooseViewDistance(button.dataset.viewDistance)));
pauseSoundBtn.addEventListener('click', () => {
  toggleSound();
  syncPauseUI();
});
pauseCameraBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const wantDriver = btn.dataset.camera === 'driver';
    if (wantDriver !== state.driverView) toggleDriverView();
    syncPauseUI();
  });
});
seasonBtn.addEventListener('click', () => {
  weather.nextSeason();
  applyTime(true);
  syncPauseUI();
  pipeline.render();
});
pauseTimeBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    jumpTime(Number(btn.dataset.time));
    syncPauseUI();
    pipeline.render();
  });
});
document.getElementById('btn-reset-car').addEventListener('click', () => {
  putCar(SPAWN.x, SPAWN.z, SPAWN.heading);
  poseCar(false, 0.016);
  switchOff();
  state.x = car.x;
  state.z = car.z;
  state.chaseYawOffset = 0;
  placeCarCamera(CAMERA_SETTLE_SECONDS);
  if (state.mapView) toggleMapView(false);
  drawMinimap();
  showNeighbourhood();
  pipeline.render();
  closePause();
  showToast('Car reset to start');
});
document.getElementById('btn-replay').addEventListener('click', resetGame);
document.getElementById('btn-freeroam').addEventListener('click', () => {
  winOverlay.classList.add('hidden');
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  applyResolutionScale();
  if (state.paused) pipeline.render();
});

const car = Object.assign(createCar(), { y: 0, ground: 0, stepLeft: 0, bank: 0, surface: 0 });

const AFLOAT = 0.7; // metres of a car under water before it starts to sink
function vehicleGround(x, z, from) {
  if (onAirportClearance(x, z)) return AIRPORT_HEIGHT + 0.08;
  if (onStadiumClearance(x, z)) return STADIUM_HEIGHT + 0.08;
  if (onFortKochiClearance(x, z) && !inFortKochiWater(x, z)) return FORTKOCHI_HEIGHT + 0.05;
  if (!onHills(x, z)) return groundHeight(x, z, from);
  const ground = mountains.tyreGround.height(x, z);
  return mountains.inDeepWater(x, z) ? Math.max(ground, mountains.waterOver(x, z) - AFLOAT) : ground;
}

const onLandmark = (x, z) => onAirportClearance(x, z) || onStadiumClearance(x, z) || onFortKochiClearance(x, z);

/** How far the tarmac under the car is drawn above the ground. */
function roadSurface(x, z) {
  if (inOriginal(x, z)) return surfaceHeight(x, z);
  return !onHills(x, z) && !onLandmark(x, z) && paths.clearance(x, z) <= 0 ? mountains.ROAD_SURFACE : 0;
}

function putCar(x, z, heading) {
  placeCar(car, x, z, heading);
  car.ground = vehicleGround(x, z, Infinity);
  Object.assign(car, { y: car.ground, stepLeft: 0, bank: 0 });
  car.surface = roadSurface(x, z);
}
const mountainDrive = createMountainDrive(mountains.tyreGround);
const movingObstacles = [...animatables.traffic.map((v) => v.box), ...life.boxes];
const combinedObstacles = [];
const chaseTarget = new THREE.Vector3();
const AXLE_REACH = 1.3;
const TRACK_REACH = 0.7;
const STEEPEST_GRADE = 0.25;

const damp = THREE.MathUtils.damp;

function tiltAlong(heading, reach) {
  const dx = Math.sin(heading) * reach;
  const dz = Math.cos(heading) * reach;
  const rise = vehicleGround(car.x + dx, car.z + dz, car.ground) - vehicleGround(car.x - dx, car.z - dz, car.ground);
  return onHills(car.x, car.z) || Math.abs(rise) < reach * 2 * STEEPEST_GRADE ? Math.atan2(rise, reach * 2) : 0;
}

function poseCar(handbrake, dt) {
  rideOver(car, vehicleGround(car.x, car.z, car.ground), dt);
  car.slope = damp(car.slope, tiltAlong(car.heading, ridingBike ? BIKE_HANDLING.wheelbase / 2 : AXLE_REACH), 12, dt);
  car.bank = damp(car.bank, tiltAlong(car.heading + Math.PI / 2, ridingBike ? BIKE_HANDLING.halfWidth : TRACK_REACH), 12, dt);
  car.surface = damp(car.surface, roadSurface(car.x, car.z), 14, dt);
  playerAuto.position.set(car.x, car.y + car.surface - SINK_DEPTH * Math.min(1, sinking / (SINK_SECONDS * 0.7)), car.z);
  playerAuto.rotation.set(-car.slope, car.heading, car.bank, 'YXZ');

  turnSteeringWheels();
  const travel = car.speed * dt;
  if (activeHunter) {
    const { bars, rider, front, rear } = activeHunter;
    turnHunterSteering(bars, car.steer);
    front.rotation.x += travel / front.userData.radius;
    if (!handbrake) rear.rotation.x += travel / rear.userData.radius;
    rider.pose();
  } else {
    for (let i = 0; i < activeWheels.length; i++) {
      const wheel = activeWheels[i];
      const locked = handbrake && wheel.position.z < 0;
      poseRoadWheel(wheel, locked ? 0 : travel, car.steer, wheel.userData.radius);
    }
  }

  const turnAcceleration = car.speed * car.yawRate;
  const roll = ridingBike
    ? THREE.MathUtils.clamp(-Math.atan(turnAcceleration / 9.8), -0.48, 0.48)
    : THREE.MathUtils.clamp(turnAcceleration * 0.004, -0.05, 0.05);
  const pitch = THREE.MathUtils.clamp(-car.accel * 0.002, -0.025, 0.03);
  chassis.rotation.z = damp(chassis.rotation.z, roll, 7, dt);
  chassis.rotation.x = damp(chassis.rotation.x, pitch, 7, dt);

  if (bmwTailMat) {
    const tailGlow = car.braking ? 2.1 : 0.65;
    if (bmwTailMat.emissiveIntensity !== tailGlow) bmwTailMat.emissiveIntensity = tailGlow;
  }
  playerMatrixFresh = false;
}

function turnSteeringWheels() {
  if (bmwSteeringWheel) bmwSteeringWheel.rotation.z = -car.steer * STEERING_WHEEL.steerRatio;
  if (activeAltSteering) activeAltSteering.rotation.z = -car.steer * STEERING_WHEEL.steerRatio;
}

function poseInMountains() {
  mountainDrive.pose(playerAuto, activeWheels);
  turnSteeringWheels();
  chassis.rotation.set(0, 0, 0);
  playerMatrixFresh = false;
}

function sitInCar() {
  ensurePlayerMatrixWorld();
  camera.position.copy(DRIVER_EYE);
  chassis.localToWorld(camera.position);
  camera.rotation.set(state.driverPitch + car.slope, car.heading + Math.PI + state.chaseYawOffset, 0, 'YXZ');
}

const GLIDE_SECONDS = 1.3;
const GARAGE_LOOK_HEIGHT = 0.78;
const CHASE_LOOK_HEIGHT = 1.05;
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
let glide = null;

function startGlide() {
  if (calmMotion.matches) {
    placeCarCamera(CAMERA_SETTLE_SECONDS);
    return;
  }
  const from = orbitAround(car, camera.position);
  glide = { seconds: 0, from, distance: from.distance, facing: camera.quaternion.clone() };
}

function glideBehindCar(dt, share) {
  const shot = blendOrbits(glide.from, orbitAround(car, camera.position), share);
  const clear = THREE.MathUtils.lerp(clearReach(shot.turn, shot.distance), shot.distance, share);
  glide.distance = THREE.MathUtils.lerp(damp(glide.distance, clear, 10, dt), shot.distance, share ** 4);
  const angle = car.heading + shot.turn;
  camera.position.set(car.x + Math.sin(angle) * glide.distance, car.y + shot.height, car.z + Math.cos(angle) * glide.distance);
  keepAboveHills(share);
  camera.lookAt(car.x, car.y + CHASE_LOOK_HEIGHT, car.z);
  camera.quaternion.slerp(glide.facing, 1 - share);
}

function glideIntoSeat(share) {
  const { turn, distance, height } = glide.from;
  const angle = car.heading + turn;
  chaseTarget.set(car.x + Math.sin(angle) * distance, car.y + height, car.z + Math.cos(angle) * distance);
  camera.position.lerp(chaseTarget, 1 - share);
  camera.quaternion.slerp(glide.facing, 1 - share);
}

const LOWEST_CHASE = 0.08; // the chase camera sinks no lower than this, and turns upward instead
const HIGHEST_LOOK = -1.3;
function placeCarCamera(dt) {
  camera.up.set(0, 1, 0);
  if (!dragging && !stickLooking && Math.abs(car.speed) > 1) {
    const settle = Math.pow(0.18, dt);
    state.chaseYawOffset *= settle;
    if (state.chasePitch < LOWEST_CHASE) state.chasePitch = LOWEST_CHASE + (state.chasePitch - LOWEST_CHASE) * settle;
  }
  if (state.driverView) {
    sitInCar();
    meetWater();
  }
  else followCar(glide ? CAMERA_SETTLE_SECONDS : dt);
  hideCloserThan(state.driverView || glide ? NEAREST_VIEW : closestWorthSeeing());
  if (!glide) return;
  glide.seconds += dt;
  const share = easeInOut(Math.min(1, glide.seconds / GLIDE_SECONDS));
  if (state.driverView) glideIntoSeat(share);
  else glideBehindCar(dt, share);
  if (share === 1) glide = null;
}

function hideCloserThan(distance) {
  if (state.mapView || Math.abs(camera.near - distance) < 0.01) return;
  camera.near = distance;
  camera.updateProjectionMatrix();
}

const CLOSE_OBJECTS = 2;
const CAR_HALF_LENGTH = 2.6;
const CAR_HEIGHT = 2;
const CORNER_OF_VIEW = 0.75; // things off to the side are this much closer in depth than in distance
/** Walls, branches and poles between the chase camera and the car are hidden, but never the car or the ground. */
function closestWorthSeeing() {
  const { x, y, z } = camera.position;
  const beyondCar = Math.max(0, Math.hypot(x - car.x, z - car.z) - CAR_HALF_LENGTH);
  const toCar = Math.hypot(beyondCar, Math.max(0, y - car.y - CAR_HEIGHT)) * CORNER_OF_VIEW;
  return THREE.MathUtils.clamp(Math.min(toCar, (y - heightAt(x, z)) / 2), NEAREST_VIEW, CLOSE_OBJECTS);
}

function keepAboveHills(clearance) {
  if (!onHills(camera.position.x, camera.position.z)) return;
  camera.position.y = Math.max(camera.position.y, mountains.height(camera.position.x, camera.position.z) + clearance);
}

const NEAREST_CHASE = 0.5;
const SQUEEZED = 2.6; // closer than this, the camera climbs to look down over the car
const easedReach = createBoom();
const openChase = new THREE.Vector3(); // where the camera would be with nothing in its way
function followCar(dt) {
  const distance = ridingBike ? 4.6 : 7.2;
  const angle = car.heading + state.chaseYawOffset;
  const pitch = Math.max(LOWEST_CHASE, state.chasePitch);
  const horizontal = distance * Math.cos(pitch);
  chaseTarget.set(
    car.x - Math.sin(angle) * horizontal,
    car.y + (ridingBike ? 1.5 : 2.3) + distance * Math.sin(pitch),
    car.z - Math.cos(angle) * horizontal
  );
  openChase.lerp(chaseTarget, 1 - Math.exp(-9 * dt));
  camera.position.copy(openChase);
  const [backX, backZ] = [openChase.x - car.x, openChase.z - car.z];
  const back = Math.hypot(backX, backZ);
  if (back > NEAREST_CHASE) {
    const clear = clearView(colliders.near, car.x, car.z, backX / back, backZ / back, back);
    const reach = Math.max(NEAREST_CHASE, easedReach(back, clear, dt));
    camera.position.x = car.x + (backX / back) * reach;
    camera.position.z = car.z + (backZ / back) * reach;
    camera.position.y += Math.max(0, SQUEEZED - reach) * 0.7;
  }
  keepAboveHills(1);
  meetWater();
  camera.lookAt(car.x, car.y + CHASE_LOOK_HEIGHT, car.z);
  camera.rotateX(pitch - state.chasePitch);
}

const ABOVE_WATER = 0.6;
const underwater = document.getElementById('underwater');
/** The chase camera stays above the water; from the driver's seat, going under fills the view with murk, not the bare bed. */
function meetWater() {
  const { x, z } = camera.position;
  const level = inWater(x, z) ? heightAt(x, z) + 0.12 : mountains.waterOver(x, z);
  if (level !== null && !state.driverView) camera.position.y = Math.max(camera.position.y, level + ABOVE_WATER);
  underwater.hidden = state.mapView || level === null || camera.position.y > level + 0.05;
}

const TRAFFIC_SIGHT = 45;
const SIDE_ROOM = 0.4;

async function streamSharpImages() {
  await sharpenPhotos();
}
const MINIMAP_METERS = 190;

const mapMarker = document.getElementById('map-marker');
const { clamp } = THREE.MathUtils;
const MAP_MARKER_INSET = 18;
const markerPoint = new THREE.Vector3();

function toScreen(x, z) {
  markerPoint.set(x, 0, z).project(camera);
  return [((markerPoint.x + 1) / 2) * window.innerWidth, ((1 - markerPoint.y) / 2) * window.innerHeight];
}

let lastMapMarkerVisible = false;
function placeMapMarker() {
  const visible = state.mapView;
  if (visible !== lastMapMarkerVisible) {
    lastMapMarkerVisible = visible;
    mapMarker.toggleAttribute('hidden', !visible);
  }
  if (!visible) return;
  camera.updateMatrixWorld();
  const [x, y] = toScreen(state.x, state.z);
  const [aheadX, aheadY] = toScreen(state.x + Math.sin(car.heading) * 10, state.z + Math.cos(car.heading) * 10);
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
  mmCtx.moveTo(0, 24);
  mmCtx.lineTo(-17, -18);
  mmCtx.lineTo(0, -9);
  mmCtx.lineTo(17, -18);
  mmCtx.closePath();
  mmCtx.fillStyle = '#ff3d7f';
  mmCtx.fill();
  mmCtx.lineWidth = 5;
  mmCtx.strokeStyle = '#ffffff';
  mmCtx.stroke();
  mmCtx.restore();
}

function drawMinimap() {
  const size = minimapCanvas.width;
  const scale = size / MINIMAP_METERS;
  const half = MINIMAP_METERS / 2;
  const centerX = state.x;
  const centerZ = state.z;
  const toMapX = (x) => (x - centerX + half) * scale;
  const toMapY = (z) => (z - centerZ + half) * scale;

  const turn = car.heading + Math.PI;
  mmCtx.save();
  mmCtx.translate(size / 2, size / 2);
  mmCtx.rotate(turn);
  mmCtx.translate(-size / 2, -size / 2);
  drawMapBase(mmCtx, centerX, centerZ, half, toMapX, toMapY, scale);
  stream.drawRoads(mmCtx, toMapX, toMapY, scale);
  let nextTarget = null;
  for (let i = 0; i < LANDMARKS.length; i++) {
    if (!collected.has(LANDMARKS[i].id)) {
      nextTarget = LANDMARKS[i];
      break;
    }
  }
  for (let i = 0; i < LANDMARKS.length; i++) {
    const lm = LANDMARKS[i];
    if (lm === nextTarget) continue;
    drawMinimapDot(toMapX(lm.x), toMapY(lm.z), 7, collected.has(lm.id) ? '#22c55e' : '#f4b942');
  }
  if (inOriginal(state.x, state.z) && nextTarget && !waypoint.active()) {
    drawMinimapDot(...keepInRing(toMapX(nextTarget.x), toMapY(nextTarget.z), size), 11, '#19e0d2');
  }

  waypoint.minimap(mmCtx, toMapX, toMapY, car.ground);
  drawMinimapArrow(toMapX(state.x), toMapY(state.z), car.heading);
  mmCtx.restore();
  minimapNorthEl.setAttribute('transform', `rotate(${THREE.MathUtils.radToDeg(turn)} 99 99)`);
}

let shownNeighbourhood = '';
let shownConditions = '';
function showNeighbourhood() {
  const name = placeName(state.x, state.z);
  if (name !== shownNeighbourhood) nextTargetEl.textContent = name;
  shownNeighbourhood = name;
  const conditions = mountainDrive.isActive() ? `${weatherLabel()} · ${mountainDrive.surface()}` : weatherLabel();
  if (conditions !== shownConditions) hudConditionsEl.textContent = conditions;
  shownConditions = conditions;
}

let lastMinimapTime = -1;
const metroLen = metroCurve ? metroCurve.getLength() || 1 : 1;
const railLen = railCurve ? railCurve.getLength() || 1 : 1;
const metroLine = { stops: METRO_STOPS, length: metroLen, cruise: METRO_SPEED, wait: 3.2 };
const railLine = { stops: [], length: railLen, cruise: RAIL_SPEED, wait: 0 };
animatables.traffic.forEach((v) => {
  if (v.curve) v.curveLen = v.curve.getLength() || 1;
});
let trafficLanes = createLanes(animatables.traffic);
const lanePeriod = (v) => (v.roams ? (TRAFFIC_REACH * 2) / v.curveLen : 1);
const tmpPt = new THREE.Vector3();
const tmpTan = new THREE.Vector3();
const tmpAhead = new THREE.Vector3();

const ARRIVAL_RANGE = 320;
const ARRIVAL_BUDGET_MS = 30;
const DRIVING_BUDGET_MS = 2;
const LOADING_BUDGET_MS = 100;
const VISIBLE_RANGE = 1000;
let lastEngineText = '';
function buildBudget(arrivalReady) {
  if (loading.isActive()) return LOADING_BUDGET_MS;
  return arrivalReady ? DRIVING_BUDGET_MS : ARRIVAL_BUDGET_MS;
}
const TRAFFIC_REACH = 850;
const TRAFFIC_VISIBLE = 600;
function keepAround(t, centre, reach) {
  const middle = THREE.MathUtils.clamp(centre, reach, 1 - reach);
  return middle - reach + THREE.MathUtils.euclideanModulo(t - middle + reach, reach * 2);
}

const streetTraffic = createStreetTraffic(animatables.traffic, paths, (x, z) => (
  onHills(x, z) ? mountains.tyreGround.height(x, z) : heightAt(x, z) + (inOriginal(x, z) ? surfaceHeight(x, z) : mountains.ROAD_SURFACE)
));
const ROAD_SHOULDER = 1.5;
const onLandmarkPavement = (x, z) => onAirportPavement(x, z) || onStadiumPavement(x, z) || onFortKochiPavement(x, z);
const isOffRoad = (x, z) => (inOriginal(x, z) ? roadClearance(x, z) : paths.clearance(x, z)) > ROAD_SHOULDER && !onLandmarkPavement(x, z);

const SINK_SECONDS = 2.5;
const SINK_DEPTH = 1.6;
let sinking = 0;
let lastOnRoad = null;
/** Off the road and in deep water: the engine dies, the car floats and settles, then it is put back where it left the road. */
function sinkInWater(dt) {
  if (!carInput.offRoad || !(inWater(car.x, car.z) || mountains.inDeepWater(car.x, car.z))) {
    sinking = 0;
    return;
  }
  if (sinking === 0) showToast('In the water! Towing you back to the road');
  sinking += dt;
  switchOff();
  car.vx *= Math.exp(-2.5 * dt);
  car.vz *= Math.exp(-2.5 * dt);
  if (sinking < SINK_SECONDS) return;
  const { x, z, yaw } = nearestDrivePoint(car.x, car.z);
  const back = lastOnRoad && (!inOriginal(car.x, car.z) || Math.hypot(lastOnRoad.x - car.x, lastOnRoad.z - car.z) < FAST_TRAVEL_REACH) ? lastOnRoad : { x, z, heading: yaw };
  sinking = 0;
  arriveAt({ ...back, label: 'the road' });
}

const pilotMode = new URLSearchParams(location.search).get('autopilot');
const clefPilot = pilotMode === 'traffic' ? (window.clefPilot = createClefPilot()) : null;
const playerPilot = pilotMode === 'clef' ? (window.clefPilot = createClefPilot()) : null;
let automatic = Boolean(playerPilot);
const egoPilot = { kind: 'car', rolling: 0 };
const pilotButton = document.createElement('button');
if (playerPilot) {
  pilotButton.style.cssText = 'position:fixed;top:12%;left:50%;transform:translateX(-50%);z-index:50;background:#102128ed;color:#aaffda;border:1px solid #77dfb9;border-radius:20px;padding:9px 16px;cursor:pointer';
  pilotButton.textContent = 'Clef-2 · Starting · G';
  pilotButton.onclick = () => setPilot(!automatic);
  document.body.append(pilotButton);
}
function setPilot(on) {
  automatic = on;
  playerPilot.reset();
  pilotButton.textContent = on ? 'Clef-2 · Starting · G' : 'Manual · G to resume';
}

function driveAutomatic(dt, ready) {
  if (!automatic) return;
  if (carInput.throttle || carInput.steer || carInput.handbrake || ridingBike) return setPilot(false);
  if (!ready || loading.isActive()) return;
  startIgnition();
  const guide = playerGuidance(car, roadSegmentsNear(car.x, car.z), combinedObstacles);
  egoPilot.rolling = Math.max(0, car.speed);
  const action = guide && playerPilot.action(egoPilot, guide.cruise, guide.gap, guide.leaderSpeed);
  carInput.steer = guide?.steer ?? 0;
  carInput.throttle = playerPedal(car.speed, guide, action);
  const label = !guide ? 'Road ends' : carInput.throttle < 0 ? 'Braking' : action ?? 'Waiting';
  const title = 'Clef-2 · ' + label + ' · G to disengage';
  if (pilotButton.textContent !== title) pilotButton.textContent = title;
}

const carInput = { throttle: 0, steer: 0, handbrake: false, offRoad: false };
let lastPlayerAlongX = Infinity;
let lastPlayerAlongZ = Infinity;
let cachedPlayerAlong = 0;

function matchLookToTime() {
  if (nodes) {
    pipeline.look.uMist.value = state.mapView ? 0 : groundMist;
    pipeline.look.uMistFloor.value = car.ground;
  }
  if (scene.fog) scene.fog.density = state.mapView ? 0 : visibleFogDensity();
  pipeline.bloom.strength = state.mapView ? 0 : curTime.bloom * autoVisualQuality;
  const { look } = pipeline;
  look.uSunColor.value.setHex(curTime.sunColor);
  look.uBalance.value.fromArray(curTime.balance);
  look.uHazeColor.value.setHex(curTime.fog);
  look.uHazeStrength.value = state.mapView ? 0.0 : curTime.hazeStrength * autoVisualQuality;
  look.uContrast.value = state.mapView ? 1.0 : THREE.MathUtils.lerp(1, curTime.contrast, autoVisualQuality);
  const sunWorld = tmpPt.copy(sunDirVec).multiplyScalar(500).add(camera.position).project(camera);
  if (Number.isFinite(sunWorld.x) && Number.isFinite(sunWorld.y)) {
    look.uSunScreen.value.set(
      THREE.MathUtils.clamp(sunWorld.x * 0.5 + 0.5, -2, 3),
      THREE.MathUtils.clamp(sunWorld.y * 0.5 + 0.5, -2, 3)
    );
  }
  const facingSun = Math.max(0, camera.getWorldDirection(tmpAhead).dot(sunDirVec));
  look.uSunStrength.value = curTime.halo * facingSun * autoVisualQuality;
  const volBase = curTime.shafts;
  look.uVolumetric.value = state.mapView ? 0.0 : volBase * facingSun * autoVisualQuality;
}

function visibleFogDensity() {
  return curTime.fogDensity * view.haze * haze;
}

function renderGarage(time, dt) {
  gamepad.read();
  frameGarageCamera(dt);
  matchLookToTime();
  pipeline.look.uBalance.value.setScalar(1);
  pipeline.look.uHazeStrength.value = 0;
  pipeline.look.uVolumetric.value = 0;
  pipeline.look.uSunStrength.value = 0;
  sky.position.copy(camera.position);
  atmosphere.update(time, camera, false, sunDirVec);
  pipeline.render();
}

const TRAFFIC_VISIBLE_SQ = TRAFFIC_VISIBLE * TRAFFIC_VISIBLE;
function holds(v, x, z) {
  const box = v.box;
  const dx = x - v.mesh.position.x;
  const dz = z - v.mesh.position.z;
  const maxR = box.hw + box.hd + 0.5;
  if (dx > maxR || dx < -maxR || dz > maxR || dz < -maxR) return false;
  const r = box.r ?? 0;
  const sin = Math.sin(r);
  const cos = Math.cos(r);
  return Math.abs(dx * cos - dz * sin) < box.hw + 0.3 && Math.abs(dx * sin + dz * cos) < box.hd + 0.5;
}
function coversCamera(v) {
  const { x, z } = camera.position;
  return holds(v, x, z) || holds(v, (x + state.x) * 0.5, (z + state.z) * 0.5);
}

function stepTraffic(dt) {
  const metroList = animatables.metroTrains;
  for (let m = 0; m < metroList.length; m++) {
    const metro = metroList[m];
    driveTrain(metro, metroLine, dt);
    placeTrain(metro.train, metroCurve, metroLen, metro.t * metroLen, state);
  }

  const railList = animatables.railTrains;
  for (let r = 0; r < railList.length; r++) {
    const rail = railList[r];
    driveTrain(rail, railLine, dt);
    placeTrain(rail.train, railCurve, railLen, rail.t * railLen, state);
  }

  const dxAlong = state.x - lastPlayerAlongX;
  const dzAlong = state.z - lastPlayerAlongZ;
  if (dxAlong * dxAlong + dzAlong * dzAlong > 25) {
    lastPlayerAlongX = state.x;
    lastPlayerAlongZ = state.z;
    cachedPlayerAlong = closestOnLine(state.x, state.z, HIGHWAY.centre).fraction;
  }
  const playerAlong = cachedPlayerAlong;

  const cullBehind = !state.mapView && !glide && !view.behind;
  let camFx = 0;
  let camFz = 0;
  const camX = camera.position.x;
  const camZ = camera.position.z;
  if (cullBehind) {
    camera.getWorldDirection(tmpAhead);
    const hLen = Math.hypot(tmpAhead.x, tmpAhead.z);
    if (hLen > 1e-4) {
      camFx = tmpAhead.x / hLen;
      camFz = tmpAhead.z / hLen;
    }
  }

  const trafficList = animatables.traffic;
  const playerObs = playerObstacle(car);
  streetTraffic.update(car, !state.mapView && !inOriginal(car.x, car.z) && !onTracks(car.x, car.z), dt);
  lookAhead(trafficLanes, lanePeriod);
  for (let i = 0; i < trafficList.length; i++) {
    const v = trafficList[i];
    if (!v.curve) continue;
    const vx = v.mesh.position.x;
    const vz = v.mesh.position.z;
    const vdx = vx - state.x;
    const vdz = vz - state.z;
    let visible = state.mapView;
    if (!visible && vdx * vdx + vdz * vdz < TRAFFIC_VISIBLE_SQ && !(glide && blocksGarageView(v)) && !coversCamera(v)) {
      if (cullBehind && (camFx !== 0 || camFz !== 0)) {
        const margin = Math.max(25, (v.box?.hd ?? 4) + 15);
        visible = (vx - camX) * camFx + (vz - camZ) * camFz >= -margin;
      } else {
        visible = true;
      }
    }
    v.mesh.visible = visible;
    const len = v.curveLen;
    v.curve.getTangentAt(THREE.MathUtils.clamp(v.t, 0, 1), tmpTan);
    tmpTan.y = 0;
    if (tmpTan.lengthSq() > 1e-8) tmpTan.normalize();
    else tmpTan.set(0, 0, 1);

    if (v.hornYield > 0) v.hornYield = Math.max(0, v.hornYield - dt);
    const cruise = v.hornYield > 0 ? v.speed * 0.35 : v.speed;
    let curSpeed = 0;
    let reversing = false;
    if (v.placed && !v.street && v.box) {
      if (!v.avoid) v.avoid = createAvoidance();
      const vx = v.mesh.position.x;
      const vz = v.mesh.position.z;
      const obstacles = [];
      if (Math.abs(car.x - vx) <= TRAFFIC_SIGHT && Math.abs(car.z - vz) <= TRAFFIC_SIGHT) {
        obstacles.push(playerObs);
      }
      for (let j = 0; j < trafficList.length; j++) {
        const other = trafficList[j];
        if (other === v || !other.placed || !other.box) continue;
        if (Math.abs(other.box.x - vx) <= TRAFFIC_SIGHT && Math.abs(other.box.z - vz) <= TRAFFIC_SIGHT) {
          obstacles.push({ ...other.box, isStatic: false });
        }
      }
      const nearCols = colliders.near(vx, vz);
      for (let j = 0; j < nearCols.length; j++) {
        const col = nearCols[j];
        obstacles.push({ x: col.x, z: col.z, hw: col.hw, hd: col.hd, r: col.r ?? 0, vx: 0, vz: 0, isStatic: true });
      }
      const fwdX = tmpTan.x * v.dir;
      const fwdZ = tmpTan.z * v.dir;
      const laneOff = v.laneOffset || 0;
      const bounds = v.roams
        ? (() => {
            const cwCentre = HIGHWAY.carriagewayOffset + laneOff * v.dir;
            return {
              minOffset: cwCentre - HIGHWAY.carriagewayWidth / 2 + v.box.hw + 0.2,
              maxOffset: cwCentre + HIGHWAY.carriagewayWidth / 2 - v.box.hw - 0.2,
            };
          })()
        : (() => {
            const roadHalf = Math.max(3.6, Math.abs(laneOff) + v.box.hw + 1.2);
            const roadCentre = laneOff * v.dir;
            return {
              minOffset: roadCentre - roadHalf + v.box.hw + 0.2,
              maxOffset: roadCentre + roadHalf - v.box.hw - 0.2,
            };
          })();
      const avoidOffNow = v.avoid.offset;
      const ego = { x: vx - fwdZ * avoidOffNow, z: vz + fwdX * avoidOffNow, hw: v.box.hw, hd: v.box.hd, speed: v.rolling, cruise };
      const avoid = stepAvoidance(v.avoid, ego, obstacles, fwdX, fwdZ, bounds, dt, { sight: TRAFFIC_SIGHT, sideRoom: SIDE_ROOM });
      if (avoid.reverseSpeed < 0) {
        reversing = true;
        v.rolling = 0;
        v.t = THREE.MathUtils.clamp(v.t + (v.dir * avoid.reverseSpeed * dt) / len, 0, 1);
      } else {
        const useAvoidGap = avoid.bypassing || avoid.yielding || avoid.gap <= v.gap;
        const effectiveGap = useAvoidGap ? avoid.gap : v.gap;
        const effectiveLeader = useAvoidGap ? avoid.leaderSpeed : v.leaderSpeed;
        const limit = Math.min(cruise, avoid.maxSpeed);
        curSpeed = (visible ? clefPilot?.step(v, limit, effectiveGap, effectiveLeader, dt) : undefined)
          ?? followSpeed(v.rolling, limit, effectiveGap, effectiveLeader, dt, calmOf(v));
        v.rolling = curSpeed;
      }
    } else {
      curSpeed = followSpeed(v.rolling, cruise, v.gap, v.leaderSpeed, dt, calmOf(v));
      v.rolling = curSpeed;
    }
    if (!v.street) v.blocked = curSpeed < 0.5 && !reversing;
    if (!reversing && curSpeed === 0 && v.placed && !v.street && !v.avoid?.active) {
      if (v.box) {
        v.box.vx = 0;
        v.box.vz = 0;
      }
      continue;
    }
    if (!reversing) {
      v.t += (v.dir * curSpeed * dt) / len;
      if (v.roams) v.t = keepAround(v.t, playerAlong, TRAFFIC_REACH / len);
      else if (turnAtEnd(v)) {
        v.avoid = createAvoidance();
        trafficLanes = createLanes(trafficList);
      }
    }
    if (v.street) continue;

    v.curve.getPointAt(v.t, tmpPt);
    v.curve.getTangentAt(v.t, tmpTan);
    const climb = Math.asin(THREE.MathUtils.clamp(tmpTan.y * v.dir, -1, 1));
    tmpTan.y = 0;
    if (tmpTan.lengthSq() > 1e-8) tmpTan.normalize();
    else tmpTan.set(0, 0, 1);

    const rightX = -tmpTan.z;
    const rightZ = tmpTan.x;
    const off = v.laneOffset || 0;
    const avoidOff = v.avoid?.offset ?? 0;
    const leftX = tmpTan.z * v.dir;
    const leftZ = -tmpTan.x * v.dir;
    const wx = tmpPt.x + rightX * off + leftX * avoidOff;
    const wz = tmpPt.z + rightZ * off + leftZ * avoidOff;

    const yaw = Math.atan2(tmpTan.x * v.dir, tmpTan.z * v.dir);
    const { y, pitch } = visible ? standOn(heightAt, wx, wz, yaw, v.axles) : { y: heightAt(wx, wz), pitch: 0 };
    if (visible) rollWheels(v, wx, wz);
    v.mesh.position.set(wx, y + tmpPt.y, wz);
    v.mesh.rotation.set(pitch - climb, yaw, 0, 'YXZ');
    v.placed = true;
    if (v.box) {
      v.box.r = yaw;
      v.box.x = wx;
      v.box.z = wz;
      v.box.vx = tmpTan.x * v.dir * curSpeed;
      v.box.vz = tmpTan.z * v.dir * curSpeed;
    }
  }
  shadeUnderTraffic();
}

const padHints = createPadHints(document.body, showToast);
const pressIfShown = (id) => {
  const button = document.getElementById(id);
  if (!button.hidden) button.click();
};
const gamepad = createGamepad({
  pads: () => navigator.getGamepads?.() ?? [],
  press: (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, cancelable: true })),
  release: (code) => window.dispatchEvent(new KeyboardEvent('keyup', { code, cancelable: true })),
  actions: {
    choose: () => document.activeElement?.click(),
    setWaypoint: () => waypoint.pick(window.innerWidth / 2, window.innerHeight / 2),
    fastTravel: () => pressIfShown('fast-travel'),
    clearWaypoint: () => pressIfShown('clear-waypoint'),
  },
  mode: () => (pauseMenu.open ? 'menu' : state.mapView ? 'map' : 'drive'),
  onUse: padHints.use,
});

const STICK_LOOK = { across: 480, up: 340 }; // pixels of mouse drag each second at full tilt
const STICK_PAN = 900;
const TRIGGER_ZOOM = 1.8;
let stickLooking = false;
function followSticks({ moveX, moveY, lookX, lookY, throttle }, dt) {
  stickLooking = !state.mapView && Boolean(lookX || lookY);
  if (stickLooking) lookAround(lookX * STICK_LOOK.across * dt, lookY * STICK_LOOK.up * dt);
  if (!state.mapView) return;
  if (moveX || moveY) panMap(moveX * STICK_PAN * dt, moveY * STICK_PAN * dt);
  if (throttle) zoomMap(Math.exp(-throttle * TRIGGER_ZOOM * dt));
}

async function takePhoto() {
  if (state.mapView || loading.isActive()) return;
  pipeline.render();
  const saved = await savePhoto(canvas, placeName(state.x, state.z));
  showToast(saved ? 'Photo saved to your downloads' : 'Could not save the photo');
}

function stepDrive(dt) {
  const pad = gamepad.read();
  followSticks(pad, dt);
  const pedals = state.mapView ? 0 : pad.throttle;
  const throttle = ((keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0)) || pedals;
  if (pedals) startIgnition();

  if (!state.mapView) {
    carInput.throttle = throttle;
    carInput.steer = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0) || pad.steer;
    carInput.handbrake = Boolean(keys.Space);
    carInput.offRoad = isOffRoad(car.x, car.z);
    const wasRunning = car.engineOn;
    combinedObstacles.length = 0;
    const nearColliders = colliders.near(car.x, car.z);
    for (let i = 0; i < nearColliders.length; i++) combinedObstacles.push(nearColliders[i]);
    for (let i = 0; i < movingObstacles.length; i++) combinedObstacles.push(movingObstacles[i]);
    const canDrive = stream.canDrive(car.x, car.z);
    if (!carInput.offRoad) lastOnRoad = { x: car.x, z: car.z, heading: car.heading };
    const splashed = carInput.offRoad && mountains.inDeepWater(car.x, car.z) && car.y < mountains.waterOver(car.x, car.z);
    const offroad = canDrive && !ridingBike && !splashed && inMountains(car.x, car.z, mountainDrive.isActive() ? LEAVING_MOUNTAINS : 0);
    driveAutomatic(dt, canDrive && !offroad && !splashed);
    if (offroad) mountainDrive.step(car, carInput, combinedObstacles, dt);
    else {
      mountainDrive.leave();
      if (canDrive) updateCar(car, carInput, combinedObstacles, dt);
    }
    hearCrash(dt);
    if (!offroad) sinkInWater(dt);
    if (wasRunning && !car.engineOn && !sinking) showToast(`Engine stalled. Press ${padHints.isShown() ? 'X' : 'E or W'} to restart`);
    state.x = car.x;
    state.z = car.z;
    haze = damp(haze, hazeAt(car.x, car.z), 0.4, dt);
    if (flipBtn.hidden === mountainDrive.tipped()) flipBtn.hidden = !flipBtn.hidden;
    if (offroad) poseInMountains();
    else poseCar(carInput.handbrake, dt);
    leaveTyreMarks(offroad);
    placeCarCamera(dt);
  }
  runEngine(throttle, dt);
}

const ahead = new THREE.Vector3();
const MISSING_NOTICE_SECONDS = 6;
let sinceMissingNotice = Infinity;
function noticeMissingScenery(dt) {
  sinceMissingNotice += dt;
  if (sinceMissingNotice < MISSING_NOTICE_SECONDS || !stream.isMissing(ARRIVAL_RANGE)) return;
  sinceMissingNotice = 0;
  showToast('Trees and buildings are not loading. Check your connection. Trying again…');
}

const landmarkLight = { night: 0, sunElevation: 0, monsoon: 0, lampGlow: 0, signGlow: 0 };

function presentWorld(dt, t) {
  view.behind = Boolean(rearMirror) && mirrorWanted && state.driverView && !state.mapView && !ridingBike;
  const arrivalReady = !loading.isActive() && stream.isReady(ARRIVAL_RANGE);
  if (arrivalReady && !nightPrepared) prepareNight();
  if (!musicWorldReady && arrivalReady) {
    musicWorldReady = true;
    syncBackgroundMusic();
  }
  if (!state.mapView) {
    const engineText = carStatus();
    if (engineText !== lastEngineText) {
      lastEngineText = engineText;
      engineBtn.textContent = engineText;
    }
  } else {
    camera.up.set(0, 0, -1);
    camera.position.set(state.mapPanX, state.mapZoom, state.mapPanZ);
    camera.lookAt(state.mapPanX, 0, state.mapPanZ);
  }

  if (!loading.isActive()) {
    weather.advance(dt, state.x, state.z);
    lightingElapsed += dt;
    if (lightingElapsed >= 0.1) {
      applyTime();
      lightingElapsed = 0;
    }
  }
  hemiLight.intensity = curTime.hemiIntensity + weather.flash * 3;
  renderer.toneMappingExposure = curTime.exposure * (1 + weather.flash * 0.65);
  if (!state.mapView) {
    const far = Math.min(view.far, Math.ceil(3 / visibleFogDensity() / 25) * 25);
    if (camera.far !== far) {
      camera.far = far;
      camera.updateProjectionMatrix();
    }
  }
  updateDrivingHud(car, engine, { mapView: state.mapView, starting: starterTime > 0, handbrake: carInput.handbrake });

  if (!state.mapView) {
    camera.getWorldDirection(ahead).setY(0).normalize().multiplyScalar(SHADOW_AHEAD);
    const snapX = Math.round((state.x + ahead.x) / SHADOW_TEXEL_WORLD) * SHADOW_TEXEL_WORLD;
    const snapZ = Math.round((state.z + ahead.z) / SHADOW_TEXEL_WORLD) * SHADOW_TEXEL_WORLD;
    const snapY = Math.round(heightAt(state.x, state.z) / SHADOW_HEIGHT_STEP) * SHADOW_HEIGHT_STEP;
    sunLight.target.position.set(snapX, snapY, snapZ);
    sunLight.position.set(
      snapX + sunDirVec.x * SUN_DISTANCE,
      snapY + sunDirVec.y * SUN_DISTANCE,
      snapZ + sunDirVec.z * SUN_DISTANCE
    );
  }

  life.update(car, dt, t);
  updateSignals?.(t);
  updateBoats?.(t);
  weatherEffects.update(t, camera, state.mapView, weather.wind, weather.rain);
  atmosphere.update(t, camera, state.mapView, sunDirVec);
  hearSurroundings(dt);
  const uniforms = animatables.shaderUniforms;
  for (let i = 0; i < uniforms.length; i++) uniforms[i].uTime.value = t;
  const { grass } = animatables;
  sky.position.set(camera.position.x, state.mapView ? 0 : camera.position.y, camera.position.z);
  grass.uniforms.uTime.value = t;
  grass.mesh.visible = !state.mapView;
  if (!state.mapView) {
    camera.getWorldDirection(tmpAhead);
    const hLen = Math.hypot(tmpAhead.x, tmpAhead.z);
    if (hLen > 1e-4 && !view.behind) culler.update(state.x, state.z, false, tmpAhead.x / hLen, tmpAhead.z / hLen);
    else culler.update(state.x, state.z, false);
  } else {
    culler.update(state.x, state.z, false);
  }
  stream.update(state.x, state.z, false, buildBudget(arrivalReady), camera, car.vx, car.vz);
  landmarkLight.night = curDaylight?.night ?? 0;
  landmarkLight.sunElevation = THREE.MathUtils.degToRad(curDaylight?.elevation ?? 45);
  landmarkLight.monsoon = weather.rain;
  landmarkLight.lampGlow = curTime.lampGlow;
  landmarkLight.signGlow = curTime.signGlow;
  stream.tickAirport?.(state.x, state.z, t, dt, landmarkLight);
  stream.tickStadium?.(state.x, state.z, t, dt, landmarkLight);
  stream.tickFortKochi?.(state.x, state.z, t, dt, landmarkLight);
  grass.update(camera, car);
  if (loading.isActive()) {
    loadedShares.surroundings = stream.loadedShare(VISIBLE_RANGE);
    if (!loading.show(Object.values(loadedShares))) return;
  }
  noticeMissingScenery(dt);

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
  waypoint.frame();
  if (t - lastMinimapTime >= 0.06) {
    drawMinimap();
    showNeighbourhood();
    lastMinimapTime = t;
  }
  if (roadExploration && t - lastRoadExplorationTime >= 0.2) {
    roadExploration.update(state.x, state.z);
    const progress = `Roads explored · ${roadExploration.percent().toFixed(4)}%`;
    if (progress !== shownRoadExploration) roadExplorationEl.textContent = shownRoadExploration = progress;
    lastRoadExplorationTime = t;
  }
  if (t - lastSaveTime >= 0.4) {
    saveCarPose();
    lastSaveTime = t;
  }

  if (curTime.areaLightScale > 0) {
    const adx = state.x - lastAreaX;
    const adz = state.z - lastAreaZ;
    if (adx * adx + adz * adz > 400) updateAreaLights(state.x, state.z, curTime.areaLightScale);
  }
  matchLookToTime();
  const { look } = pipeline;
  look.uStrength.value = damp(look.uStrength.value, state.mapView ? 0.0 : autoVisualQuality, 8, dt);
  const speedBlur = THREE.MathUtils.clamp((Math.abs(car.speed) - 10) / 22, 0, 1) * (state.driverView ? 0.35 : 1);
  look.uMotionBlur.value = (state.mapView || state.paused) ? 0.0 : damp(look.uMotionBlur.value, speedBlur * autoVisualQuality, 6, dt);
  look.uTime.value = t;

  if (state.mapView) {
    fullMap.draw(state.mapPanX, state.mapPanZ, mapMetresPerPixel());
  } else {
    rearMirror?.update(view.behind);
    pipeline.render();
  }
}

const CAR_POSE_KEY = 'kerala3d_car_pose_true_scale';
let lastSaveTime = 0;
let lastSavedMinute = -1;
let lastSavedX = NaN;
let lastSavedZ = NaN;
let lastSavedHeading = NaN;

function saveCarPose(event) {
  const minute = Math.floor(weather.hour * 60);
  if (
    !event && minute === lastSavedMinute &&
    Math.abs(car.x - lastSavedX) < 0.05 &&
    Math.abs(car.z - lastSavedZ) < 0.05 &&
    Math.abs(car.heading - lastSavedHeading) < 0.005
  ) return;
  lastSavedMinute = minute;
  lastSavedX = car.x;
  lastSavedZ = car.z;
  lastSavedHeading = car.heading;
  try {
    localStorage.setItem(CAR_POSE_KEY, JSON.stringify({
      weather: weather.snapshot(),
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
const startPose = savedPose ?? SPAWN;
if (savedPose?.weather) weather.restore(savedPose.weather);
weather.advance(0, startPose.x, startPose.z);
putCar(startPose.x, startPose.z, startPose.heading);
poseCar(false, 0.016);
switchOff();
state.x = car.x;
state.z = car.z;
applyTime(true);
applyDriverView();
placeCarCamera(CAMERA_SETTLE_SECONDS);
const waypoint = createWaypoint(scene, camera, state, showToast, fastTravel);
if (!loading.isActive()) showToast(welcome());
startDriveRuntime({
  paused: () => state.paused,
  drive: profiler?.wrapPhase('Drive', stepDrive) ?? stepDrive,
  traffic: profiler?.wrapPhase('Traffic', stepTraffic) ?? stepTraffic,
  present: profiler?.wrapPhase('Scene / UI', presentWorld) ?? presentWorld,
  garage: profiler?.wrapPhase('Scene / UI', renderGarage) ?? renderGarage,
}, {
  frameLimiter,
  wrapFrame: profiler?.wrapFrame,
  onFrameInterval: (interval) => {
    if (!state.paused && !loading.isActive()) adaptiveResolution.sample(interval);
  },
});

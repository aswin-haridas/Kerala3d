import * as THREE from 'three';
import { createDistanceCuller, settle } from '../render/batch.js';
import { createColliders, overlapsBox } from '../geometry/grid.js';
import { geo, HIGHWAY, HOME_ROAD } from './mapData.js';
import { createTileStream } from './streaming.js';
import { expandWorld } from './kerala.js';
import { createLife } from './life.js';
import { createRoadPaths } from './roadPaths.js';
import { buildAluva } from '../zones/aluva.js';
import { buildAluvaDetails } from '../zones/aluvaDetails.js';
import { buildGround } from '../zones/ground.js';
import { buildJunction } from '../zones/junction.js';
import { createMaterials } from '../zones/materials.js';
import { buildMetro } from '../zones/metro.js';
import { createSpecies } from '../zones/plants.js';
import { buildPylons } from '../zones/pylons.js';
import { buildRoadside } from '../zones/roadside.js';
import { buildRoads, HIGHWAY_SURFACE, LANE_SURFACE, LANES } from '../zones/roads.js';
import { buildTraffic } from '../zones/vehicles.js';

function groundCurve(points, surface = LANE_SURFACE) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z, y = 0]) => new THREE.Vector3(x, y + surface, z)));
  curve.arcLengthDivisions = points.length * 2;
  return curve;
}

function polylineLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return len;
}

function longestRoadCurve(name) {
  let best = null;
  let bestLen = 0;
  for (const r of geo.roads) {
    if (r.name !== name || !r.points || r.points.length < 3) continue;
    const len = polylineLength(r.points);
    if (len > bestLen) {
      best = r;
      bestLen = len;
    }
  }
  return best ? groundCurve(best.points) : null;
}

function buildTownRoutes() {
  const specs = [
    { name: 'Aluva-Perumbavoor Road', laneOffset: 1.5, kinds: ['auto', 'bike', 'car', 'bus'], count: 6 },
    { name: 'Aluva - Munnar Road', laneOffset: 1.9, kinds: ['car', 'auto', 'bus', 'bike'], count: 4 },
    { name: 'Aluva Bypass Road', laneOffset: 1.9, kinds: ['auto', 'car', 'bike'], count: 3 },
    { name: 'Railway Station Road', laneOffset: 1.6, kinds: ['auto', 'bike', 'auto'], count: 3 },
  ];
  return specs
    .map((spec) => {
      const curve = longestRoadCurve(spec.name);
      if (!curve) return null;
      return { curve, laneOffset: spec.laneOffset, kinds: spec.kinds, count: spec.count };
    })
    .filter(Boolean);
}

export function buildAmbattukavuWorld(scene) {
  const materials = createMaterials();
  const uTime = { value: 0 };
  const animatables = {
    metroTrains: [], railTrains: [], grass: null, traffic: [], lamps: [{ material: materials.lampGlow }], signMats: new Set(), signGlow: 0.25, shaderUniforms: [{ uTime }],
  };
  const fixed = createColliders();
  const context = { animatables, colliders: fixed, culler: createDistanceCuller(), materials, species: createSpecies(uTime) };

  const before = new Set(scene.children);
  buildGround(scene, context);
  buildRoads(scene, context);
  buildPylons(scene, context);
  buildJunction(scene, context);
  buildRoadside(scene, context);
  const curves = buildMetro(scene, context);
  buildAluva(scene, context);
  const aluvaDetails = buildAluvaDetails(scene, context);
  const moving = new Set([animatables.grass.mesh, ...[...animatables.metroTrains, ...animatables.railTrains].map(({ train }) => train)]);
  settle(scene.children.filter((child) => !before.has(child) && !moving.has(child) && !child.userData.moves), context.culler);
  buildTraffic(scene, animatables.traffic, {
    ...HIGHWAY,
    highway: groundCurve(HIGHWAY.centre, HIGHWAY_SURFACE),
    homeRoad: groundCurve(HOME_ROAD.points),
    townRoutes: buildTownRoutes(),
  });

  const paths = createRoadPaths([
    ...LANES.map(({ points, width }) => ({ points, half: width / 2 })),
    { points: HIGHWAY.centre, half: HIGHWAY.halfWidth },
  ]);
  const onRoadsChanged = (roads) => {
    animatables.grass.setStreamedRoads(roads);
    paths.setRoads(roads);
  };
  const stream = expandWorld(scene, createTileStream(scene, context, geo.tiles), onRoadsChanged, { species: context.species, uTime });
  const hiddenForReflection = [];
  animatables.forReflection = (draw) => {
    hiddenForReflection.length = 0;
    if (animatables.grass.mesh.visible) {
      animatables.grass.mesh.visible = false;
      hiddenForReflection.push(animatables.grass.mesh);
    }
    const traffic = animatables.traffic;
    for (let i = 0; i < traffic.length; i++) {
      const mesh = traffic[i].mesh;
      if (mesh.visible) {
        mesh.visible = false;
        hiddenForReflection.push(mesh);
      }
    }
    context.culler.beginReflection();
    try {
      stream.forReflection(draw);
    } finally {
      context.culler.endReflection();
    }
    for (let i = 0; i < hiddenForReflection.length; i++) hiddenForReflection[i].visible = true;
    hiddenForReflection.length = 0;
  };
  const nearResults = [];
  const near = (x, z) => {
    nearResults.length = 0;
    const fixedNear = fixed.near(x, z);
    for (let i = 0; i < fixedNear.length; i++) nearResults.push(fixedNear[i]);
    const streamNear = stream.near(x, z);
    for (let i = 0; i < streamNear.length; i++) nearResults.push(streamNear[i]);
    return nearResults;
  };
  const colliders = { near, blocks: (x, z, radius) => near(x, z).some((box) => overlapsBox(x, z, radius, box)) };
  const life = createLife(scene, paths, fixed);
  return { ...context, ...curves, ...aluvaDetails, colliders, stream, life, paths };
}

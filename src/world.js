import * as THREE from 'three';
import { createDistanceCuller } from './batch.js';
import { createColliders, overlapsBox } from './grid.js';
import { geo, HIGHWAY, HOME_ROAD } from './mapData.js';
import { createTileStream } from './streaming.js';
import { TILE, tileCentre, tileNeighbours } from './tiles.js';
import { buildAluva } from './zones/aluva.js';
import { buildGround } from './zones/ground.js';
import { buildJunction } from './zones/junction.js';
import { createMaterials } from './zones/materials.js';
import { buildMetro } from './zones/metro.js';
import { createSpecies } from './zones/plants.js';
import { buildPylons } from './zones/pylons.js';
import { buildRoadside } from './zones/roadside.js';
import { buildRoads } from './zones/roads.js';
import { buildTraffic } from './zones/vehicles.js';

function groundCurve(points) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z, y = 0]) => new THREE.Vector3(x, y + 0.08, z)));
  curve.arcLengthDivisions = points.length * 2;
  return curve;
}

function closeOffEdges(colliders) {
  const playable = new Set(geo.playable);
  const outside = new Set(geo.playable.flatMap(tileNeighbours).filter((key) => !playable.has(key)));
  outside.forEach((key) => {
    const [x, z] = tileCentre(key);
    colliders.add({ x, z, hw: TILE / 2, hd: TILE / 2 });
  });
}

export function buildAmbattukavuWorld(scene) {
  const materials = createMaterials();
  const uTime = { value: 0 };
  const animatables = {
    metroTrains: [], railTrains: [], grass: null, traffic: [], lamps: [{ material: materials.lampGlow }], signMats: new Set(), signGlow: 0.25, shaderUniforms: [{ uTime }],
  };
  const fixed = createColliders();
  const context = { animatables, colliders: fixed, culler: createDistanceCuller(), materials, species: createSpecies(uTime) };

  buildGround(scene, context);
  buildRoads(scene, context);
  buildPylons(scene, context);
  buildJunction(scene, context);
  buildRoadside(scene, context);
  const curves = buildMetro(scene, context);
  buildAluva(scene, context);
  buildTraffic(scene, animatables.traffic, {
    ...HIGHWAY,
    highway: groundCurve(HIGHWAY.centre),
    homeRoad: groundCurve(HOME_ROAD.points),
  });
  closeOffEdges(fixed);

  const stream = createTileStream(scene, context, geo.tiles);
  const near = (x, z) => [...fixed.near(x, z), ...stream.near(x, z)];
  const colliders = { near, blocks: (x, z, radius) => near(x, z).some((box) => overlapsBox(x, z, radius, box)) };
  return { ...context, ...curves, colliders, stream };
}

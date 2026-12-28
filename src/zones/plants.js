import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { geo, heightAt, HOME, inPocket } from '../mapData.js';
import { localFrame } from '../batch.js';
import { closestOnLine, frames, insidePolygon, resample } from '../polyline.js';
import { createRandom, hash } from '../shapes.js';
import { SPECIES, TILE, tileKey } from '../tiles.js';
import { createTexture } from './materials.js';
import { lanesInTile, roadClearance } from './roads.js';

const CHUNK = TILE / 3;
const NEAR = 150;
const FAR = 1050;

const leafTexture = () => createTexture(512, 512, (ctx, random) => {
  for (let i = 0; i < 4600; i++) {
    const angle = random() * Math.PI * 2;
    const reach = Math.pow(random(), 0.62) * 244;
    const tone = 0.62 + random() * 0.6;
    ctx.save();
    ctx.translate(256 + Math.cos(angle) * reach, 256 + Math.sin(angle) * reach);
    ctx.rotate(random() * Math.PI * 2);
    ctx.fillStyle = `rgb(${172 * tone},${186 * tone},${104 * tone})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 9.5, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
});

const frondTexture = () => createTexture(128, 512, (ctx, random) => {
  ctx.strokeStyle = '#b9b46a';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(64, 512);
  ctx.lineTo(64, 6);
  ctx.stroke();
  for (let y = 8; y < 480; y += 7) {
    const span = 62 * Math.sin(Math.min(1, (y + 40) / 200) * Math.PI / 2) * (y > 400 ? (490 - y) / 90 : 1);
    [-1, 1].forEach((side) => {
      const tone = 0.7 + random() * 0.45;
      ctx.strokeStyle = `rgb(${150 * tone},${178 * tone},${84 * tone})`;
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(64, y);
      ctx.lineTo(64 + side * span, y + 26 + random() * 8);
      ctx.stroke();
    });
  }
});

function paintVertices(geometry, color) {
  const tint = new THREE.Color(color);
  const count = geometry.attributes.position.count;
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, (_, i) => tint.toArray()[i % 3]), 3));
  return geometry;
}

const SHADE_LOBES = [[0, 7.6, 0, 2.9], [1.9, 6.6, 0.7, 2.2], [-1.7, 6.9, 1, 2.3], [0.3, 6.4, -1.9, 2.2], [-0.6, 5.6, 1.9, 1.7]];
const JACKFRUIT_LOBES = [[0, 9.6, 0, 1.7], [0.5, 8, 0.4, 2.1], [-0.6, 6.6, -0.3, 2.3], [0.5, 5.2, 0.6, 2.1], [-0.3, 4.3, -0.7, 1.7]];
const SHRUB_LOBES = [[0, 1.5, 0, 1.05], [0.75, 0.9, 0.3, 0.85], [-0.7, 0.85, -0.3, 0.9]];
const MANGO_LOBES = [[0, 5.6, 0, 2.8], [2.4, 4.7, 0.6, 2.2], [-2.3, 4.8, 0.9, 2.2], [0.5, 4.6, -2.4, 2.2], [-0.4, 4.4, 2.5, 2.1]];

function canopyGeometry(lobes, cardsPerLobe) {
  const random = createRandom(991);
  const middle = lobes.reduce((sum, lobe) => sum + lobe[1], 0) / lobes.length;
  const cards = lobes.flatMap(([x, y, z, radius]) => Array.from({ length: cardsPerLobe }, () => {
    const up = random() * 1.5 - 0.5;
    const angle = random() * Math.PI * 2;
    const flat = Math.sqrt(Math.max(0, 1 - up * up));
    const outward = new THREE.Vector3(Math.cos(angle) * flat, up, Math.sin(angle) * flat);
    const card = new THREE.PlaneGeometry(radius * 1.5, radius * 1.5).rotateZ(random() * 6);
    card.lookAt(outward.clone().add(new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(1.9)));
    card.translate(x + outward.x * radius * (0.45 + random() * 0.6), y + outward.y * radius * (0.4 + random() * 0.5), z + outward.z * radius * (0.45 + random() * 0.6));
    const { normal, position } = card.attributes;
    const shades = [];
    for (let i = 0; i < position.count; i++) {
      const spread = new THREE.Vector3(position.getX(i), (position.getY(i) - middle + 0.8) * 1.4, position.getZ(i)).normalize();
      normal.setXYZ(i, spread.x, spread.y, spread.z);
      const shade = THREE.MathUtils.clamp(0.58 + (position.getY(i) - middle + 2.6) * 0.11, 0.5, 1.1);
      shades.push(shade, shade, shade);
    }
    card.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
    return card;
  }));
  return mergeGeometries(cards);
}

const limb = (points, radius, sides = 6) => new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 6, radius, sides, false,
);

const treeTrunk = () => mergeGeometries([
  limb([[0, -0.2, 0], [0.12, 2.4, 0.05], [0.05, 5, 0], [0, 7, 0]], 0.24, 7),
  limb([[0.08, 3.4, 0], [1, 5, 0.4], [1.9, 6.4, 0.7]], 0.12, 5),
  limb([[0.08, 3.8, 0], [-0.9, 5.2, 0.5], [-1.7, 6.6, 1]], 0.11, 5),
]);

const fruit = (x, y, z, radius, length, color) => paintVertices(
  new THREE.SphereGeometry(radius, 7, 5).scale(1, length / radius, 1).translate(x, y, z), color,
);

const JACKFRUITS = [[0.4, 1.7, 0.1], [-0.35, 2.3, 0.2], [0.1, 2.9, 0.42], [-0.1, 1.3, -0.4], [0.38, 3.2, -0.2]];
const jackfruitTrunk = () => mergeGeometries([
  paintVertices(limb([[0, -0.2, 0], [0.05, 2.5, 0.04], [0, 5, 0], [0, 8.6, 0]], 0.25, 7), 0x6a5a4a),
  ...JACKFRUITS.map(([x, y, z]) => fruit(x, y, z, 0.2, 0.33, 0x8f9440)),
]);

const MANGOES = [[2.9, 3.1, 1.3], [-2.8, 3.2, 1.7], [1.2, 2.9, -3], [-0.8, 2.8, 3.2], [3.3, 3.4, -0.4], [-3.2, 3.4, -0.4], [0.9, 2.9, 3.1], [-1.4, 3.1, -2.8]];
const mangoTrunk = () => mergeGeometries([
  ...[
    limb([[0, -0.2, 0], [0.06, 1.2, 0], [0, 2.6, 0], [0, 4.6, 0]], 0.33, 7),
    limb([[0, 1.9, 0], [1, 3.1, 0.3], [2.3, 4.4, 0.6]], 0.17, 5),
    limb([[0, 2, 0], [-1, 3.2, 0.4], [-2.2, 4.5, 0.9]], 0.16, 5),
    limb([[0, 2.2, 0], [0.2, 3.2, -1], [0.5, 4.3, -2.3]], 0.15, 5),
  ].map((part) => paintVertices(part, 0x54483d)),
  ...MANGOES.map(([x, y, z]) => fruit(x, y, z, 0.075, 0.11, 0xc9a03a)),
]);

const PALM_TOP = [1.1, 11.5, 0.25];
const palmTrunk = () => mergeGeometries([
  paintVertices(limb([[0, -0.2, 0], [0.18, 3.8, 0.05], [0.65, 7.8, 0.15], PALM_TOP], 0.17, 7), 0x8d8172),
  ...[0, 1, 2, 3, 4, 5].map((i) => fruit(
    PALM_TOP[0] + Math.cos(i * 1.05) * 0.34, PALM_TOP[1] - 0.32 - (i % 2) * 0.18, PALM_TOP[2] + Math.sin(i * 1.05) * 0.34, 0.15, 0.18, i % 3 ? 0x7d8f38 : 0xb08a3c,
  )),
]);

function palmCrown() {
  const fronds = Array.from({ length: 13 }, (_, i) => {
    const frond = new THREE.PlaneGeometry(1.25, 4.6, 1, 4).translate(0, 2.3, 0);
    const { position } = frond.attributes;
    const lift = i % 3 === 0 ? 1.15 : i % 3 === 1 ? 0.6 : 0.05;
    for (let v = 0; v < position.count; v++) {
      const t = position.getY(v) / 4.6;
      const x = position.getX(v);
      const angle = lift - t * 1.35;
      position.setXYZ(v, x, Math.sin((lift + angle) / 2) * t * 4.6 - Math.abs(x) * 0.45, Math.cos((lift + angle) / 2) * t * 4.6);
    }
    frond.computeVertexNormals();
    const { normal } = frond.attributes;
    for (let v = 0; v < normal.count; v++) normal.setY(v, Math.abs(normal.getY(v)) + 0.4);
    frond.rotateY((i * 2.4) % (Math.PI * 2)).translate(...PALM_TOP);
    return paintVertices(frond, i % 3 === 2 ? 0x9a9560 : 0xffffff);
  });
  return mergeGeometries(fronds);
}

function bananaLeaves() {
  const leaves = Array.from({ length: 6 }, (_, i) => {
    const leaf = new THREE.PlaneGeometry(0.62, 2.5, 1, 3).translate(0, 1.25, 0);
    const { position } = leaf.attributes;
    for (let v = 0; v < position.count; v++) {
      const t = position.getY(v) / 2.5;
      const taper = Math.sin(Math.min(1, t * 1.15 + 0.12) * Math.PI) * 0.75 + 0.25;
      const x = position.getX(v) * taper;
      position.setXYZ(v, x, 1.7 + t * 1.9 - t * t * (0.9 + (i % 3) * 0.6) + Math.abs(x) * 0.35, t * 1.7);
    }
    leaf.computeVertexNormals();
    return leaf.rotateY(i * 2.4);
  });
  return mergeGeometries(leaves);
}

function swaying(material, amount, uTime) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float phase = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.19;
        transformed.x += sin(uTime * 1.3 + phase + position.y * 0.4) * ${amount.toFixed(3)} * position.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;');
  };
  material.customProgramCacheKey = () => `sway${amount}`;
  return material;
}

export function createSpecies(uTime) {
  const leaf = { alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.85, vertexColors: true };
  const bark = new THREE.MeshStandardMaterial({ color: 0x5d5043, roughness: 0.95 });
  const canopy = swaying(new THREE.MeshStandardMaterial({ map: leafTexture(), ...leaf }), 0.006, uTime);
  const solid = new THREE.MeshStandardMaterial({ roughness: 1 });
  const farCanopy = mergeGeometries([[0, 6.9, 0, 3], [1.8, 6.1, 0.8, 2.1], [-1.6, 6.3, -0.8, 2.2]]
    .map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r, 0).scale(1, 0.78, 1).translate(x, y, z)));
  const farPalm = mergeGeometries([
    ...[0, 1, 2, 3, 4].map((i) => new THREE.ConeGeometry(0.5, 4, 3).rotateX(2.05).translate(0, -0.7, 1.6).rotateY(i * 1.257)
      .translate(...PALM_TOP)),
    new THREE.CylinderGeometry(0.13, 0.2, PALM_TOP[1], 4).rotateZ(-0.09).translate(PALM_TOP[0] / 2, PALM_TOP[1] / 2, 0),
  ]);
  const frond = swaying(new THREE.MeshStandardMaterial({ map: frondTexture(), ...leaf }), 0.007, uTime);
  const paintedBark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const banana = swaying(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide }), 0.02, uTime);
  const bananaStem = new THREE.CylinderGeometry(0.11, 0.17, 2, 7).translate(0, 1, 0);
  const bananaStemMat = new THREE.MeshStandardMaterial({ color: 0x7f8a4a, roughness: 0.9 });
  [bark, canopy, solid, frond, paintedBark, banana, bananaStemMat].forEach((m) => { m.userData.shared = true; });
  return {
    tree: {
      near: [[canopyGeometry(SHADE_LOBES, 10), canopy, true], [treeTrunk(), bark, false]],
      far: [[farCanopy, solid, true]],
      tints: [0xa3ad62, 0x8b9c54, 0xb4b768, 0x7d8f50, 0xa8a55a, 0x72834a],
      farTint: 0.5,
      farSpread: [1, 1],
    },
    jackfruit: {
      near: [[canopyGeometry(JACKFRUIT_LOBES, 9), canopy, true], [jackfruitTrunk(), paintedBark, false]],
      far: [],
      tints: [0x6f8a45, 0x64803e, 0x7b934b],
      farForm: 'tree',
      farTint: 0.46,
      farSpread: [0.72, 1.06],
    },
    mango: {
      near: [[canopyGeometry(MANGO_LOBES, 9), canopy, true], [mangoTrunk(), paintedBark, false]],
      far: [],
      tints: [0x5d7a3c, 0x6b8542, 0x567038, 0x8f8a4c],
      farForm: 'tree',
      farTint: 0.46,
      farSpread: [1.28, 0.72],
    },
    palm: {
      near: [[palmCrown(), frond, true], [palmTrunk(), paintedBark, false]],
      far: [[farPalm, solid, true]],
      tints: [0x9dba5c, 0x8cab52, 0xaec168],
      farTint: 0.5,
      farSpread: [1, 1],
    },
    shrub: {
      near: [[canopyGeometry(SHRUB_LOBES, 6), canopy, true]],
      far: [],
      tints: [0x7f9a4a, 0x6c8a3e, 0x92a654, 0x5f7c38, 0x88934a],
      farTint: 1,
    },
    banana: {
      near: [[bananaLeaves(), banana, true], [bananaStem, bananaStemMat, false]],
      far: [],
      tints: [0x5c7f2e, 0x6b8c38, 0x4f7229],
      farTint: 1,
    },
  };
}

function groupByChunk(plants, formOf) {
  const chunks = new Map();
  plants.forEach((plant) => {
    const cx = Math.floor(plant.x / CHUNK);
    const cz = Math.floor(plant.z / CHUNK);
    const form = formOf(plant.species);
    const key = `${form},${cx},${cz}`;
    if (!chunks.has(key)) chunks.set(key, { form, x: (cx + 0.5) * CHUNK, z: (cz + 0.5) * CHUNK, plants: [] });
    chunks.get(key).plants.push(plant);
  });
  return [...chunks.values()];
}

const PLAIN = [1, 1];

function buildChunk(scene, culler, species, chunk, level) {
  const isFar = level === 'far';
  const dummy = new THREE.Object3D();
  const matrices = chunk.plants.map((plant) => {
    const { x, z, scale } = plant;
    const [wide, tall] = isFar ? species[plant.species].farSpread : PLAIN;
    dummy.position.set(x, heightAt(x, z), z);
    dummy.rotation.y = hash(x, z) * Math.PI * 2;
    dummy.scale.set(scale * wide, scale * tall * (0.82 + hash(z, x) * 0.42), scale * wide);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  });
  const color = new THREE.Color();
  const tintOf = (plant) => {
    const { tints, farTint } = species[plant.species];
    return color.set(tints[Math.floor(hash(plant.z, plant.x + 7) * tints.length)]).multiplyScalar(isFar ? farTint : 1);
  };
  species[chunk.form][level].forEach(([geometry, material, tinted]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((matrix, i) => {
      mesh.setMatrixAt(i, matrix);
      if (tinted) mesh.setColorAt(i, tintOf(chunk.plants[i]));
    });
    mesh.castShadow = !isFar && chunk.form !== 'shrub' && chunk.form !== 'banana';
    mesh.receiveShadow = !isFar && !tinted;
    mesh.computeBoundingSphere();
    scene.add(mesh);
    culler.add(mesh, chunk.x, chunk.z, isFar ? NEAR : 0, isFar ? FAR : NEAR);
  });
}

const TRUNK_ROOM = { palm: 0.9, tree: 1.7, jackfruit: 1.5, mango: 2.1 };
const GROWTH = { palm: 0.95, tree: 0.88, jackfruit: 0.9, mango: 0.95 };
const toPlant = ([x, z, size, kind]) => ({ x, z, scale: size * GROWTH[SPECIES[kind]], species: SPECIES[kind] });
const clearOfRoads = ({ x, z, species }) => roadClearance(x, z) > TRUNK_ROOM[species];

function bananaClumps(buildings, colliders) {
  return buildings.filter((house) => house.seed > 0.4).flatMap((house) => {
    const at = localFrame(house.x, house.z, house.yaw);
    const side = house.seed > 0.7 ? 1 : -1;
    return [0, 1, 2, 3].map((i) => {
      const [x, z] = at(side * (house.width / 2 + 1.6 + (i % 2) * 1.2), (hash(house.x, i) - 0.5) * house.depth);
      return { x, z, scale: 0.9 + hash(house.z, i) * 0.6, species: 'banana' };
    });
  }).filter(({ x, z }) => roadClearance(x, z) > 0.8 && !colliders.blocks(x, z, 0.4));
}

const isOvergrown = (x, z) => inPocket(x, z) || closestOnLine(x, z, geo.yardWall).distance < 14;
const HEDGE_STEP = 2.2;
const HEDGE_OFFSET = 2.4;
function laneHedges(key, colliders) {
  return lanesInTile(key).filter(({ lane }) => lane.width < 5.7).flatMap(({ lane, points }) => (
    frames(resample(points, HEDGE_STEP)).flatMap(({ x, z, rx, rz }) => [-1, 1].map((side) => {
      const reach = side * (lane.width / 2 + HEDGE_OFFSET + hash(z, x + side) * 0.7);
      return { x: x + rx * reach, z: z + rz * reach, scale: 0.6 + hash(x, z + side) * 0.5, species: 'shrub' };
    }))
  )).filter(({ x, z }) => isOvergrown(x, z) && !insidePolygon(x, z, geo.roadside.forecourt) && hash(x + 3, z) > 0.22 && Math.hypot(x - HOME.x, z - HOME.z) > 8.5
    && roadClearance(x, z) > 1.9 && !colliders.blocks(x, z, 0.5));
}

function homeGarden() {
  const at = localFrame(HOME.x, HOME.z, HOME.yaw);
  return [[6.9, -7], [7.4, -9], [6.8, -11.5], [7.6, -13.5]].map(([across, along], i) => {
    const [x, z] = at(across, along);
    return { x, z, scale: 0.85 + i * 0.12, species: 'banana' };
  });
}

function* buildLevel(scene, { culler, species }, plants, level) {
  const formOf = (name) => (level === 'far' && species[name].farForm) || name;
  for (const chunk of groupByChunk(plants, formOf)) {
    buildChunk(scene, culler, species, chunk, level);
    yield;
  }
}

export const buildDistantTrees = (scene, context, trees) => buildLevel(scene, context, trees.map(toPlant).filter(clearOfRoads), 'far');

export function* buildNearPlants(scene, context, { key, trees, buildings }) {
  const { colliders } = context;
  const rooted = trees.map(toPlant).filter((plant) => clearOfRoads(plant) && !colliders.blocks(plant.x, plant.z, TRUNK_ROOM[plant.species]));
  const garden = tileKey(HOME.x, HOME.z) === key ? homeGarden() : [];
  yield;
  yield* buildLevel(scene, context, [...rooted, ...bananaClumps(buildings, colliders), ...laneHedges(key, colliders), ...garden], 'near');
  rooted.forEach(({ x, z }) => colliders.add({ x, z, hw: 0.22, hd: 0.22 }));
}

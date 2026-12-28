import * as THREE from 'three';
import { BOUNDS, geo, terrain } from '../mapData.js';
import { resample } from '../polyline.js';
import { addMerged, createRandom, drape, drapeArea, polygonGeometry, strip, sweep } from '../shapes.js';
import { CELL } from '../terrain.js';
import { GROUND_RELIEF, LAND_LOOKUP, LAND_UNIFORMS, photoBumps, photoDepth, shadeByWorld, SOIL } from './materials.js';

const GRASS_TILE = 72;
const GRASS_COUNT = 14000;

function downscaleImage(img, maxW, maxH) {
  const scale = Math.min(1, maxW / img.width, maxH / img.height);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  return canvas;
}

function loadLandcover() {
  const placeholder = document.createElement('canvas');
  placeholder.width = 1;
  placeholder.height = 1;
  const ctx = placeholder.getContext('2d');
  ctx.fillStyle = '#6e6a60';
  ctx.fillRect(0, 0, 1, 1);
  const texture = new THREE.CanvasTexture(placeholder);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 2;
  new THREE.ImageLoader().load('textures/landcover.webp', (img) => {
    texture.dispose();
    texture.image = downscaleImage(img, 1600, 1700);
    texture.needsUpdate = true;
    img.close?.();
  });
  return texture;
}

const [WORLD_W, WORLD_D] = [BOUNDS.x1 - BOUNDS.x0, BOUNDS.z1 - BOUNDS.z0];

const COVER_LOOKUP = `
  uniform sampler2D uCover;
  vec3 coverAt(vec2 spot) {
    return texture2D(uCover, vec2((spot.x - ${BOUNDS.x0.toFixed(1)}) / ${WORLD_W.toFixed(1)}, (${BOUNDS.z1.toFixed(1)} - spot.y) / ${WORLD_D.toFixed(1)})).rgb;
  }
`;

const GROUND_COLOR = `
  vec2 spot = vWorld.xz;
  vec2 wobble = vec2(worldNoise(spot * 0.45), worldNoise(spot * 0.45 + 31.0)) - 0.5;
  vec3 cover = coverAt(spot + wobble * 4.0);
  float brightest = max(cover.r, max(cover.g, cover.b));
  float green = smoothstep(1.12, 1.35, cover.g / max(cover.r, 0.001));
  float grey = (1.0 - green) * (1.0 - smoothstep(0.12, 0.3, (brightest - cover.b) / max(brightest, 0.001)));
  cover = mix(cover * vec3(1.2, 1.1, 0.9), soilAt(spot), grey);
  diffuseColor.rgb = cover * clumpsAt(spot) * (0.82 + worldNoise(spot * 52.0) * 0.36);
`;

const PATCH = 120;
function landPatch(firstColumn, firstRow) {
  const { heights, columns, rows } = terrain;
  const across = Math.min(PATCH, columns - 1 - firstColumn) + 1;
  const down = Math.min(PATCH, rows - 1 - firstRow) + 1;
  const heightOf = (column, row) => heights[Math.max(0, Math.min(rows - 1, row)) * columns + Math.max(0, Math.min(columns - 1, column))];
  const normal = new THREE.Vector3();
  const [positions, normals, uvs, indices] = [[], [], [], []];
  for (let j = 0; j < down; j++) {
    for (let i = 0; i < across; i++) {
      const [column, row] = [firstColumn + i, firstRow + j];
      positions.push(BOUNDS.x0 + column * CELL, heightOf(column, row), BOUNDS.z0 + row * CELL);
      normal.set(heightOf(column - 1, row) - heightOf(column + 1, row), CELL * 2, heightOf(column, row - 1) - heightOf(column, row + 1)).normalize();
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(column / columns, row / rows);
      if (i === 0 || j === 0) continue;
      const corner = j * across + i;
      const [above, left, aboveLeft] = [corner - across, corner - 1, corner - across - 1];
      indices.push(aboveLeft, left, above, left, corner, above);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

function buildSurface(scene, cover) {
  const material = shadeByWorld(
    new THREE.MeshStandardMaterial({ roughness: 1 }),
    GROUND_COLOR,
    { uniforms: { uCover: { value: cover } }, declarations: SOIL + COVER_LOOKUP, relief: GROUND_RELIEF, photo: 'laterite', bump: 0.8 },
  );
  for (let row = 0; row < terrain.rows - 1; row += PATCH) {
    for (let column = 0; column < terrain.columns - 1; column += PATCH) {
      const patch = new THREE.Mesh(landPatch(column, row), material);
      patch.receiveShadow = true;
      scene.add(patch);
    }
  }

  const beyond = new THREE.Mesh(
    new THREE.CircleGeometry(Math.max(14000, Math.hypot(WORLD_W, WORLD_D) * 1.4), 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x4a5a30, roughness: 1 }),
  );
  beyond.position.set((BOUNDS.x0 + BOUNDS.x1) / 2, -0.6, (BOUNDS.z0 + BOUNDS.z1) / 2);
  scene.add(beyond);
}

function buildWater(scene, animatables) {
  const uTime = animatables.shaderUniforms?.[0]?.uTime ?? { value: 0 };
  const material = new THREE.MeshStandardMaterial({
    color: 0x265458,
    roughness: 0.14,
    metalness: 0.3,
    envMapIntensity: 1.5,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vWaterWorld;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float waveA = sin(vWaterWorld.x * 0.085 + vWaterWorld.z * 0.04 + uTime * 1.25);
        float waveB = sin(vWaterWorld.z * 0.11 - vWaterWorld.x * 0.055 + uTime * 0.9);
        float ripple = (waveA + waveB) * 0.5;
        diffuseColor.rgb = mix(diffuseColor.rgb * 0.88, vec3(0.22, 0.44, 0.46), ripple * 0.5 + 0.5);`);
  };
  material.customProgramCacheKey = () => 'periyar-water';
  const bodies = geo.water.map((polygon) => polygonGeometry(polygon, 0.08, 28));
  const streams = geo.streams.map((points) => sweep(resample(points, 5), strip(6, 0.06), { planar: 20 }));
  addMerged(scene, [...bodies, ...streams].map(drape), material);
}

function buildSandbanks(scene) {
  if (!geo.sandbanks?.length) return;
  const sandNormal = photoBumps('sand');
  const sandDepth = photoDepth('sand');
  sandNormal.repeat.set(1, 1);
  sandDepth.repeat.set(1, 1);
  const material = shadeByWorld(
    new THREE.MeshStandardMaterial({
      color: 0xcfb27c,
      normalMap: sandNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      bumpMap: sandDepth,
      bumpScale: 0.035,
      roughness: 0.96,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    }),
    `
      float grain = worldNoise(vWorld.xz * 2.8) * 0.12 + worldNoise(vWorld.xz * 12.0) * 0.08;
      float damp = smoothstep(0.35, 0.85, worldNoise(vWorld.xz * 0.18 + 11.0));
      diffuseColor.rgb = mix(vec3(0.84, 0.72, 0.48), vec3(0.68, 0.56, 0.36), damp * 0.45) * (0.9 + grain);
    `,
    { relief: 'float relief = worldNoise(vWorld.xz * 6.0) * 0.02;' },
  );
  const banks = geo.sandbanks.filter((poly) => poly.length >= 3).map((polygon) => drapeArea(polygonGeometry(polygon, 0.09, 14)));
  addMerged(scene, banks, material);
}

export function bladeTuft() {
  const positions = [];
  const heights = [];
  const random = createRandom(77);
  for (let blade = 0; blade < 7; blade++) {
    const angle = random() * Math.PI * 2;
    const x = (random() - 0.5) * 0.5;
    const z = (random() - 0.5) * 0.5;
    const height = 0.55 + random() * 0.45;
    const lean = 0.12 + random() * 0.2;
    const dx = Math.cos(angle) * 0.035;
    const dz = Math.sin(angle) * 0.035;
    positions.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x - dz * lean * 28, height, z + dx * lean * 28);
    heights.push(0, 0, 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('tip', new THREE.Float32BufferAttribute(heights, 1));
  return geometry;
}

const GRASS_PLACEMENT = `
  vec4 root = instanceMatrix[3];
  vec2 wrapped = mod(root.xz - uCentre, ${GRASS_TILE.toFixed(1)}) - ${(GRASS_TILE / 2).toFixed(1)} + uCentre;
  vec3 cover = coverAt(wrapped);
  float green = smoothstep(1.15, 1.45, cover.g / max(cover.r, 0.001));
  green *= 1.0 - smoothstep(0.85, 1.1, cover.b / max(cover.r, 0.001));
  float lush = smoothstep(0.16, 0.24, cover.g);
  float fade = 1.0 - smoothstep(${(GRASS_TILE * 0.36).toFixed(1)}, ${(GRASS_TILE * 0.49).toFixed(1)}, distance(wrapped, uCentre));
  float size = green * fade * mix(0.42, 0.85, lush) * (0.6 + 0.8 * fract(root.x * 7.31));
  transformed = mat3(instanceMatrix) * position * vec3(1.0 + lush, 1.0, 1.0 + lush) * size;
  float sway = sin(uTime * 1.7 + wrapped.x * 0.35 + wrapped.y * 0.22) * 0.1 * tip * size;
  transformed.y += landAt(wrapped);
  transformed.xz += wrapped + vec2(sway, sway * 0.6);
  vGrass = cover * mix(0.6, 1.5, tip) * mix(vec3(1.05, 1.1, 0.6), vec3(1.2, 1.1, 0.5), fract(root.z * 3.7));
`;

function buildGrass(scene, cover, animatables) {
  const uniforms = { uTime: { value: 0 }, uCentre: { value: new THREE.Vector2() }, uCover: { value: cover }, ...LAND_UNIFORMS };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float tip;\nvarying vec3 vGrass;\nuniform float uTime;\nuniform vec2 uCentre;\n${COVER_LOOKUP}\n${LAND_LOOKUP}`)
      .replace('#include <begin_vertex>', `vec3 transformed = position;\n${GRASS_PLACEMENT}`)
      .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(transformed, 1.0);\ngl_Position = projectionMatrix * mvPosition;')
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(transformed, 1.0);')
      .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalMatrix * vec3(0.0, 1.0, 0.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrass;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vGrass;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  const grass = new THREE.InstancedMesh(bladeTuft(), material, GRASS_COUNT);
  const random = createRandom(4207);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < GRASS_COUNT; i++) {
    dummy.position.set(random() * GRASS_TILE, 0, random() * GRASS_TILE);
    dummy.rotation.y = random() * Math.PI * 2;
    dummy.updateMatrix();
    grass.setMatrixAt(i, dummy.matrix);
  }
  grass.frustumCulled = false;
  grass.receiveShadow = false;
  scene.add(grass);
  animatables.grass = { mesh: grass, uniforms };
}

export function buildGround(scene, { animatables }) {
  const cover = loadLandcover();
  buildSurface(scene, cover);
  buildWater(scene, animatables);
  buildSandbanks(scene);
  buildGrass(scene, cover, animatables);
}

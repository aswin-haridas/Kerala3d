import * as airport from '../airport/layout.js';
import * as fortKochi from '../fortkochi/layout.js';
import * as stadium from '../stadium/layout.js';
import * as THREE from 'three';
import { handlingFor } from '../drive/car.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { UNREFLECTED_LAYER } from '../render/batch.js';
import { BOUNDS, geo, heightAt, terrain } from '../world/mapData.js';
import { resample } from '../geometry/polyline.js';
import { addMerged, createRandom, polygonGeometry, strip, sweep } from '../geometry/shapes.js';
import { drape, drapeArea } from '../world/onGround.js';
import { CELL } from '../world/terrain.js';
import { heightsReady, sample, SEA_LEVEL } from '../offroad/mountains.js';
import { CAMP, onHills } from '../offroad/region.js';
import { createSatelliteMap } from '../world/satellite.js';
import { createWaterMaterial } from './water.js';
import { WILD_COVER } from './wildGround.js';
import { AGES, createField, createTracks, farTuft, DISSOLVE, FOLD, GRASS_TILE, NEAR, NEAR_BLEND, REACH, THIN_FROM } from './grass.js';
import { nodes } from '../render/nodes.js';
import { GROUND_RELIEF, LAND_LOOKUP, LAND_MAP, LAND_UNIFORMS, NOISE, photoBumps, photoDepth, shadeByWorld, SOIL } from './materials.js';
import { roadSegmentsNear } from './roads.js';

const GRASS_COUNT = nodes ? 15000 : 18000;
const FLOWER_COUNT = 1800;
const ROAD_MASK_SIZE = 256;
const ROAD_MASK_SPAN = 128;
const ROAD_MASK_HALF = ROAD_MASK_SPAN / 2;
const ROAD_MASK_SCALE = ROAD_MASK_SIZE / ROAD_MASK_SPAN;
const ROAD_MASK_MARGIN = 0.75;
const ROAD_MASK_REFRESH_DIST_SQ = 24 * 24;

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
  texture.anisotropy = 6;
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

// The ground and the far blades share this, so the field ends in the colour it stands on.
const TURF = `
  vec3 turfAt(vec2 spot, float height, vec3 cover, out float lowWet) {
    float macroPatch = worldNoise(spot * 0.075 + 5.0) * 0.6 + worldNoise(spot * 0.21 + 19.0) * 0.4;
    lowWet = (1.0 - smoothstep(0.5, 2.4, height)) * smoothstep(0.28, 0.72, worldNoise(spot * 0.16 + 43.0));
    vec3 lushBase = cover * vec3(1.16, 1.12, 0.86);
    vec3 warmMeadow = cover * vec3(1.30, 1.16, 0.74);
    vec3 mossyShade = mix(cover * vec3(0.68, 0.88, 0.56), vec3(0.09, 0.13, 0.055), 0.38);
    return mix(mix(lushBase, warmMeadow, smoothstep(0.54, 0.86, macroPatch) * 0.42), mossyShade, lowWet * 0.52);
  }
  float bareSoil(vec3 cover) {
    float brightest = max(cover.r, max(cover.g, cover.b));
    float green = smoothstep(1.12, 1.35, cover.g / max(cover.r, 0.001));
    return (1.0 - green) * (1.0 - smoothstep(0.12, 0.3, (brightest - cover.b) / max(brightest, 0.001)));
  }
`;

const GROUND_COLOR = `
  vec2 spot = vWorld.xz;
  vec2 wobble = vec2(worldNoise(spot * 0.45), worldNoise(spot * 0.45 + 31.0)) - 0.5;
  vec3 cover = coverAt(spot + wobble * 4.0);
  float grey = bareSoil(cover);
  float turfDetail = worldNoise(spot * 1.45) * 0.55 + worldNoise(spot * 6.5) * 0.45;
  float lowWet;
  vec3 richGreen = turfAt(spot, vWorld.y, cover, lowWet) * (0.86 + turfDetail * 0.28);
  float dampEarth = lowWet * smoothstep(0.45, 0.82, worldNoise(spot * 0.9 + 12.0));
  vec3 groundSoil = mix(soilAt(spot), vec3(0.11, 0.09, 0.055), dampEarth * 0.55);
  cover = mix(richGreen, groundSoil, grey);
  diffuseColor.rgb = cover * clumpsAt(spot) * (0.82 + worldNoise(spot * 52.0) * 0.36);
`;

const PATCH = 120;
const LAND_STEPS = [1, 2, 4]; // using every 2nd or 4th height moves the land by about 5 or 20 cm at most
const LAND_STEP_FROM = [0, 250, 900];
const landBox = new THREE.Box3();

// All levels share the same points, so only a different part of the index is drawn.
function drawCoarserFarAway(patch, ranges) {
  patch.onBeforeRender = (renderer, scene, camera) => {
    const distance = landBox.copy(patch.geometry.boundingBox).distanceToPoint(camera.position);
    const mirrored = !camera.layers.isEnabled(UNREFLECTED_LAYER);
    const level = mirrored ? ranges.length - 1 : LAND_STEP_FROM.findLastIndex((from) => distance >= from);
    patch.geometry.setDrawRange(...ranges[level]);
  };
}

function landPatch(firstColumn, firstRow) {
  const { heights, columns, rows } = terrain;
  const across = Math.min(PATCH, columns - 1 - firstColumn) + 1;
  const down = Math.min(PATCH, rows - 1 - firstRow) + 1;
  const heightOf = (column, row) => heights[Math.max(0, Math.min(rows - 1, row)) * columns + Math.max(0, Math.min(columns - 1, column))];
  const normal = new THREE.Vector3();
  const [positions, normals, uvs, indices, ranges] = [[], [], [], [], []];
  for (let j = 0; j < down; j++) {
    for (let i = 0; i < across; i++) {
      const [column, row] = [firstColumn + i, firstRow + j];
      positions.push(BOUNDS.x0 + column * CELL, heightOf(column, row), BOUNDS.z0 + row * CELL);
      normal.set(heightOf(column - 1, row) - heightOf(column + 1, row), CELL * 2, heightOf(column, row - 1) - heightOf(column, row + 1)).normalize();
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(column / columns, row / rows);
    }
  }
  LAND_STEPS.forEach((step) => {
    const first = indices.length;
    for (let j = 0; j < down - 1; j += step) {
      for (let i = 0; i < across - 1; i += step) {
        const [right, below] = [Math.min(i + step, across - 1), Math.min(j + step, down - 1)];
        const [aboveLeft, above, left, corner] = [j * across + i, j * across + right, below * across + i, below * across + right];
        indices.push(aboveLeft, left, above, left, corner, above);
      }
    }
    ranges.push([first, indices.length - first]);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  return { geometry, ranges };
}

function buildSurface(scene, cover) {
  const material = shadeByWorld(
    new THREE.MeshStandardMaterial({ roughness: 1 }),
    GROUND_COLOR,
    { look: ['ground'], cover: { map: cover, bounds: BOUNDS }, uniforms: { uCover: { value: cover } }, declarations: SOIL + COVER_LOOKUP + TURF, relief: GROUND_RELIEF, photo: 'laterite', bump: 0.8 },
  );
  for (let row = 0; row < terrain.rows - 1; row += PATCH) {
    for (let column = 0; column < terrain.columns - 1; column += PATCH) {
      const { geometry, ranges } = landPatch(column, row);
      const patch = new THREE.Mesh(geometry, material);
      drawCoarserFarAway(patch, ranges);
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

const REFLECT_RANGE = 900;
const REFLECT_MAP_VIEW_Y = 120;

const PERIYAR_REFLECTOR_SHADER = {
  name: 'PeriyarReflectorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */`
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorldPos;

    #include <common>
    #include <logdepthbuf_pars_vertex>

    void main() {
      vec4 worldPos = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPos.xyz;
      vUv = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * viewMatrix * worldPos;
      #include <logdepthbuf_vertex>
    }
  `,
  fragmentShader: /* glsl */`
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    varying vec4 vUv;
    varying vec3 vWorldPos;

    #include <logdepthbuf_pars_fragment>

    void main() {
      #include <logdepthbuf_fragment>
      if (cameraPosition.y > ${REFLECT_MAP_VIEW_Y.toFixed(1)} || cameraPosition.y < vWorldPos.y + 0.05) discard;
      float camDist = length(vWorldPos.xz - cameraPosition.xz);
      float distFade = 1.0 - smoothstep(460.0, ${REFLECT_RANGE.toFixed(1)}, camDist);
      if (distFade <= 0.001) discard;
      float heightFade = smoothstep(${REFLECT_MAP_VIEW_Y.toFixed(1)}, 92.0, cameraPosition.y);

      vec2 p = vWorldPos.xz;
      float waveA = sin(p.x * 0.085 + p.y * 0.04 + uTime * 1.25);
      float waveB = sin(p.y * 0.11 - p.x * 0.055 + uTime * 0.9);
      float waveC = cos(p.x * 0.21 + p.y * 0.17 - uTime * 1.45);
      vec2 ripple = vec2(waveA + waveC * 0.45, waveB - waveC * 0.45);

      float invW = 1.0 / max(vUv.w, 0.0001);
      float rippleScale = 0.0045 * mix(1.0, 0.35, smoothstep(60.0, 350.0, camDist));
      vec2 projUv = clamp(vUv.xy * invW + ripple * rippleScale, vec2(0.002), vec2(0.998));
      vec3 raw = clamp(max(texture2D(tDiffuse, projUv).rgb, vec3(0.0)), vec3(0.0), vec3(2.2));
      vec3 tint = color / max(max(color.r, color.g), max(color.b, 0.001));
      vec3 refl = mix(raw, raw * tint, 0.35);

      vec3 toCam = cameraPosition - vWorldPos;
      vec3 viewDir = toCam / max(length(toCam), 0.001);
      vec3 n = normalize(vec3(ripple.x * 0.045, 1.0, ripple.y * 0.045));
      float ndotv = clamp(dot(n, viewDir), 0.0, 1.0);
      float fresnel = 0.08 + 0.92 * pow(max(1.0 - ndotv, 0.0), 4.0);
      float alpha = clamp((0.14 + fresnel * 0.62) * distFade * heightFade, 0.0, 0.78);
      gl_FragColor = vec4(refl, alpha);
    }
  `,
};

function polygonArea(polygon) {
  let area = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    area += polygon[j][0] * polygon[i][1] - polygon[i][0] * polygon[j][1];
  }
  return Math.abs(area) * 0.5;
}

function distanceSqToPolygonEdge(px, pz, poly) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0];
    const az = poly[j][1];
    const abx = poly[i][0] - ax;
    const abz = poly[i][1] - az;
    const lenSq = abx * abx + abz * abz;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq)) : 0;
    const dx = px - (ax + abx * t);
    const dz = pz - (az + abz * t);
    const dSq = dx * dx + dz * dz;
    if (dSq < best) best = dSq;
  }
  return best;
}

function createSightTest() {
  let query = null;
  let counting = false;
  let waiting = false;
  let seen = true;
  return {
    wasSeen(renderer) {
      const gl = renderer.getContext();
      if (waiting && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        seen = gl.getQueryParameter(query, gl.QUERY_RESULT) > 0;
        waiting = false;
      }
      return seen;
    },
    begin(renderer) {
      if (waiting) return;
      const gl = renderer.getContext();
      query ??= gl.createQuery();
      gl.beginQuery(gl.ANY_SAMPLES_PASSED, query);
      counting = true;
    },
    end(renderer) {
      if (!counting) return;
      const gl = renderer.getContext();
      gl.endQuery(gl.ANY_SAMPLES_PASSED);
      counting = false;
      waiting = true;
    },
  };
}

function placeMirror(mirror, waterY) {
  mirror.name = 'periyar-reflector';
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = waterY;
  mirror.castShadow = false;
  mirror.receiveShadow = false;
  return mirror;
}

function buildRiverReflector(scene, animatables, uTime) {
  if (!geo.water?.length) return;
  let mainRiver = null;
  let maxArea = 0;
  for (const poly of geo.water) {
    if (poly.length < 3) continue;
    const area = polygonArea(poly);
    if (area > maxArea) {
      maxArea = area;
      mainRiver = poly;
    }
  }
  if (!mainRiver) return;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const heights = mainRiver.map(([x, z]) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    return heightAt(x, z);
  }).sort((a, b) => a - b);
  const mid = heights.length >> 1;
  const medianY = heights.length % 2 === 1 ? heights[mid] : (heights[mid - 1] + heights[mid]) * 0.5;
  const waterY = medianY + 0.12;

  const shape = new THREE.Shape(mainRiver.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geometry = new THREE.ShapeGeometry(shape);
  const cameraWorldPos = new THREE.Vector3();
  const rangeSq = REFLECT_RANGE * REFLECT_RANGE;
  const banks = mainRiver.flatMap(([x, z], i) => {
    const [nx, nz] = mainRiver[(i + 1) % mainRiver.length];
    const steps = Math.ceil(Math.hypot(nx - x, nz - z) / 60);
    return Array.from({ length: steps }, (_, s) => new THREE.Vector3(x + ((nx - x) * s) / steps, waterY, z + ((nz - z) * s) / steps));
  });
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const reach = new THREE.Sphere(new THREE.Vector3(), 60);
  const inSight = (camera) => {
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return banks.some((point) => {
      if (point.distanceToSquared(cameraWorldPos) > rangeSq) return false;
      reach.center.copy(point);
      return frustum.intersectsSphere(reach);
    });
  };

  const isInReach = (camera) => {
    cameraWorldPos.setFromMatrixPosition(camera.matrixWorld);
    const { x, y, z } = cameraWorldPos;
    if (y > REFLECT_MAP_VIEW_Y || y < waterY + 0.05) return false;
    if (x < minX - REFLECT_RANGE || x > maxX + REFLECT_RANGE || z < minZ - REFLECT_RANGE || z > maxZ + REFLECT_RANGE) return false;
    return distanceSqToPolygonEdge(x, z, mainRiver) <= rangeSq && inSight(camera);
  };

  if (nodes) {
    scene.add(placeMirror(nodes.riverMirror(geometry, {
      time: uTime, range: REFLECT_RANGE, highest: REFLECT_MAP_VIEW_Y, isInReach, hiddenLayer: UNREFLECTED_LAYER, whileReflecting: (draw) => animatables.forReflection(draw),
    }), waterY));
    return;
  }

  const reflector = new Reflector(geometry, {
    textureWidth: 512,
    textureHeight: 256,
    clipBias: 0.003,
    color: 0x7ea6a8,
    multisample: 0,
    shader: PERIYAR_REFLECTOR_SHADER,
  });
  placeMirror(reflector, waterY);
  reflector.material.transparent = true;
  reflector.material.depthWrite = false;
  reflector.material.polygonOffset = true;
  reflector.material.polygonOffsetFactor = -1;
  reflector.material.polygonOffsetUnits = -2;
  reflector.material.fog = false;
  reflector.material.uniforms.uTime = uTime;

  const origOnBeforeRender = reflector.onBeforeRender;
  const sight = createSightTest();
  const mirrorCameraFor = reflector.getReflectionCamera;
  reflector.getReflectionCamera = function (camera) {
    const mirrorCamera = mirrorCameraFor.call(this, camera);
    mirrorCamera.layers.disable(UNREFLECTED_LAYER);
    return mirrorCamera;
  };
  let renderingReflection = false;
  reflector.onBeforeRender = function (renderer, sceneArg, camera, geom, material, group) {
    if (renderingReflection || camera?.isPerspectiveCamera !== true || !isInReach(camera)) return;
    if (!sight.wasSeen(renderer)) {
      sight.begin(renderer);
      return;
    }

    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderingReflection = true;
    try {
      animatables.forReflection(() => origOnBeforeRender.call(this, renderer, sceneArg, camera, geom, material, group));
    } finally {
      renderingReflection = false;
      reflector.visible = true;
      if (renderer.shadowMap.autoUpdate !== prevShadowAuto) renderer.shadowMap.autoUpdate = prevShadowAuto;
      if (renderer.getRenderTarget() !== prevTarget) renderer.setRenderTarget(prevTarget);
    }
    sight.begin(renderer);
  };
  reflector.onAfterRender = (renderer) => sight.end(renderer);

  scene.add(reflector);
}

function buildWater(scene, animatables) {
  const uTime = animatables.shaderUniforms?.[0]?.uTime ?? { value: 0 };
  const material = createWaterMaterial(uTime);
  const bodies = geo.water.map((polygon) => polygonGeometry(polygon, 0.08, 28));
  const streams = geo.streams.map((points) => sweep(resample(points, 5), strip(6, 0.06), { planar: 20 }));
  addMerged(scene, [...bodies, ...streams].map(drape), material);
  buildRiverReflector(scene, animatables, uTime);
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
    { look: ['sand'], relief: 'float relief = worldNoise(vWorld.xz * 6.0) * 0.02;' },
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
    const x = (random() - 0.5) * 0.52;
    const z = (random() - 0.5) * 0.52;
    const height = 0.52 + random() * 0.5;
    const lean = 0.14 + random() * 0.22;
    const halfW = 0.032 + random() * 0.014;
    const dx = Math.cos(angle) * halfW;
    const dz = Math.sin(angle) * halfW;
    positions.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x - dz * lean * 24, height, z + dx * lean * 24);
    heights.push(0, 0, 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('tip', new THREE.Float32BufferAttribute(heights, 1));
  return geometry;
}

function lushGrassTuft() {
  const positions = [];
  const heights = [];
  const random = createRandom(313);
  const addBlade = (x, z, angle, height, halfW, lean, arched) => {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const px = -sin;
    const pz = cos;
    const lx = cos * lean;
    const lz = sin * lean;
    if (arched) {
      const midW = halfW * 0.62;
      const midH = height * 0.56;
      const midL = 0.36;
      const bx0 = x - px * halfW; const bz0 = z - pz * halfW;
      const bx1 = x + px * halfW; const bz1 = z + pz * halfW;
      const mx0 = x + lx * midL - px * midW; const mz0 = z + lz * midL - pz * midW;
      const mx1 = x + lx * midL + px * midW; const mz1 = z + lz * midL + pz * midW;
      const tx = x + lx; const tz = z + lz;
      positions.push(
        bx0, 0, bz0, bx1, 0, bz1, mx0, midH, mz0,
        bx1, 0, bz1, mx1, midH, mz1, mx0, midH, mz0,
        mx0, midH, mz0, mx1, midH, mz1, tx, height, tz,
      );
      heights.push(0, 0, 0.55, 0, 0.55, 0.55, 0.55, 0.55, 1);
    } else {
      positions.push(
        x - px * halfW, 0, z - pz * halfW,
        x + px * halfW, 0, z + pz * halfW,
        x + lx, height, z + lz,
      );
      heights.push(0, 0, 1);
    }
  };
  for (let i = 0; i < 5; i++) {
    const ring = (i / 5) * Math.PI * 2 + (random() - 0.5) * 0.7;
    const rad = 0.06 + random() * 0.22;
    addBlade(
      Math.cos(ring) * rad,
      Math.sin(ring) * rad,
      ring + (random() - 0.5) * 0.55,
      0.52 + random() * 0.48,
      0.042 + random() * 0.018,
      0.18 + random() * 0.22,
      true,
    );
  }
  for (let i = 0; i < 2; i++) {
    const a = random() * Math.PI * 2;
    addBlade(
      (random() - 0.5) * 0.24,
      (random() - 0.5) * 0.24,
      a,
      0.78 + random() * 0.44,
      0.026 + random() * 0.01,
      0.14 + random() * 0.16,
      false,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('tip', new THREE.Float32BufferAttribute(heights, 1));
  return geometry;
}

function wildflowerTuft() {
  const positions = [];
  const heights = [];
  const random = createRandom(919);
  for (let f = 0; f < 3; f++) {
    const fx = (random() - 0.5) * 0.42;
    const fz = (random() - 0.5) * 0.42;
    const fh = 0.44 + random() * 0.34;
    const r = 0.048 + random() * 0.028;
    const rot = random() * Math.PI;
    for (let p = 0; p < 2; p++) {
      const a = rot + p * (Math.PI * 0.5);
      const dx = Math.cos(a) * r;
      const dz = Math.sin(a) * r;
      const sx = -dz * 0.48;
      const sz = dx * 0.48;
      positions.push(
        fx - dx, fh - 0.012, fz - dz,
        fx + dx, fh + 0.012, fz + dz,
        fx + sx, fh + 0.024, fz + sz,
      );
      heights.push(1, 1, 0.45);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('tip', new THREE.Float32BufferAttribute(heights, 1));
  return geometry;
}

const WIND_BREEZE = `
  float gustA = sin(uTime * 1.45 + wrapped.x * 0.14 + wrapped.y * 0.10);
  float gustB = sin(uTime * 2.15 - wrapped.x * 0.09 + wrapped.y * 0.17) * 0.45;
  float flutter = sin(uTime * 3.1 + wrapped.x * 0.85 + wrapped.y * 0.65) * 0.032;
  float bend = (gustA * 0.09 + gustB * 0.065 + flutter + 0.035);
`;

const GRASS_PLACEMENT = `
  vec3 root = vec3(spot.x, 0.0, spot.y);
  vec3 turned = vec3(cos(spot.z) * position.x + sin(spot.z) * position.z, position.y, cos(spot.z) * position.z - sin(spot.z) * position.x);
  vec2 fromCentre = mod(root.xz - uCentreInTile, ${GRASS_TILE.toFixed(1)}) - ${(GRASS_TILE / 2).toFixed(1)};
  vec2 wrapped = fromCentre + uCentre;
  vec3 cover = coverHere(wrapped);
  float green = smoothstep(0.80, 1.10, cover.g / max(cover.r, 0.001)); // dry, pale land still grows short grass
  green *= 1.0 - smoothstep(0.85, 1.1, cover.b / max(cover.r, 0.001));
  green = mix(green, wildGrowth(wrapped, cover), uWild);
  green *= step(${CAMP.radius.toFixed(1)}, distance(wrapped, vec2(${CAMP.x.toFixed(1)}, ${CAMP.z.toFixed(1)})));
  vec2 maskUv = (wrapped - uMaskCentre) / ${ROAD_MASK_SPAN.toFixed(1)} + 0.5;
  vec3 mask = (maskUv.x >= 0.0 && maskUv.x <= 1.0 && maskUv.y >= 0.0 && maskUv.y <= 1.0)
    ? texture2D(uRoadMask, vec2(maskUv.x, 1.0 - maskUv.y)).rgb
    : vec3(0.0);
  float paved = mask.r;
  float wetEdge = mask.g;
  float vergeEdge = mask.b;
  float hSeedA = fract(root.x * 7.31 + root.z * 1.17);
  float hSeedB = fract(root.z * 3.73 + root.x * 2.09);
  float patchA = sin(wrapped.x * 0.11 + wrapped.y * 0.07) * 0.5 + 0.5;
  float patchB = sin(wrapped.x * 0.23 - wrapped.y * 0.19 + 1.7) * 0.5 + 0.5;
  float clump = smoothstep(0.30, 0.86, patchA * 0.62 + patchB * 0.38);
  float lush = max(smoothstep(0.15, 0.24, cover.g), uWild * 0.6);
  float tallBoost = 1.0 + wetEdge * 0.52 + vergeEdge * 0.24 + clump * 0.34;
  size = green * (1.0 - smoothstep(0.06, 0.40, paved)) * mix(0.46, 0.90, lush) * (0.62 + 0.72 * hSeedA);
  float young = float(spot.w < 0.5);
  float old = float(spot.w > 1.5);
  bool isNear = length(fromCentre) < ${NEAR.toFixed(1)} + hSeedB * ${NEAR_BLEND.toFixed(1)};
  #ifdef FAR_GRASS
    if (isNear) size = 0.0;
    size *= 1.0 - young * 0.3;
    float away = smoothstep(${THIN_FROM.toFixed(1)}, ${REACH.toFixed(1)}, length(fromCentre));
    vKeep = dissolve(away, fract(foot.x * 91.7 + foot.y * 37.3 + hSeedB));
    if (vKeep <= 0.0) size = 0.0;
  #else
    if (!isNear) size = 0.0;
  #endif
  if (size > 0.001) {
    float blade = min(tip, 1.0);
    float seeds = tip - blade;
    float widthScale = (1.0 + lush * 0.8 + clump * 0.22);
    vec3 stretch = vec3(widthScale, tallBoost, widthScale) * size;
    vec2 standing = vec2(cos(spot.z) * foot.x + sin(spot.z) * foot.y, cos(spot.z) * foot.y - sin(spot.z) * foot.x) * stretch.xz + wrapped;
    transformed = turned * stretch;
    vec4 fold = foldHere(standing);
    float walkedOn = vergeEdge * step(0.72, fract(hSeedA * 7.0)) * 0.6; // people flatten the edge of the road
    if (walkedOn > fold.z) fold.xyz = vec3(cos(spot.z * 3.0), sin(spot.z * 3.0), walkedOn);
    transformed.xz += fold.xy * transformed.y * fold.z;
    transformed.y *= 1.0 - fold.z * 0.82;
    transformed *= 1.0 - smoothstep(0.3, 0.8, fold.w); // none under the body, or it would poke through the floor
    transformed.y *= 1.0 - smoothstep(0.3, 0.8, underBody(wrapped + transformed.xz)); // and blades beside it do not lean in
    ${WIND_BREEZE}
    float sway = bend * (blade * blade) * tallBoost * size * (1.0 - fold.z);
    transformed.y += landHere(wrapped) - 0.02;
    transformed.xz += fromCentre + vec2(sway * 0.88, sway * 0.52);
    float tipT = pow(max(blade, 1e-4), 1.15);
    vec3 rootAO = vec3(0.28, 0.34, 0.18);
    vec3 lushTip = mix(vec3(1.10, 1.24, 0.58), vec3(1.36, 1.24, 0.54), hSeedB);
    lushTip = mix(lushTip, vec3(1.12, 1.42, 0.50), young * 0.7);
    vec3 dryTip = vec3(1.32, 1.16, 0.62);
    vec3 wetTip = vec3(0.88, 1.18, 0.54);
    float drought = smoothstep(0.62, 0.92, patchA) * (1.0 - wetEdge);
    vec3 tipColor = mix(lushTip, dryTip, drought * 0.48);
    tipColor = mix(tipColor, wetTip, wetEdge * 0.55);
    float straw = max(step(fract(hSeedB * 5.0), drought * 0.45), old * 0.35);
    tipColor = mix(tipColor, vec3(1.55, 1.3, 0.72), max(straw * 0.7, seeds));
    vGrass = cover * mix(rootAO, tipColor, tipT); // satellite greens are bluish, so warm them
    vGrass *= mix(vec3(1.0), vec3(1.35, 1.2, 0.62), uWild) * (1.0 - fold.z * 0.28);
    #ifdef FAR_GRASS
      float unusedWet;
      vec3 ground = mix(turfAt(wrapped, landHere(wrapped), cover, unusedWet), vec3(0.23, 0.165, 0.08), bareSoil(cover));
      vGrass = mix(vGrass, mix(ground, cover * vec3(1.03, 1.03, 0.81), uWild), smoothstep(0.0, 0.8, away));
    #endif
  } else {
    vGrass = vec3(0.0);
  }
`;

const FLOWER_PLACEMENT = `
  vec3 root = vec3(spot.x, 0.0, spot.y);
  vec3 turned = vec3(cos(spot.z) * position.x + sin(spot.z) * position.z, position.y, cos(spot.z) * position.z - sin(spot.z) * position.x);
  vec2 fromCentre = mod(root.xz - uCentreInTile, ${GRASS_TILE.toFixed(1)}) - ${(GRASS_TILE / 2).toFixed(1)};
  vec2 wrapped = fromCentre + uCentre;
  vec3 cover = coverHere(wrapped);
  float green = smoothstep(1.16, 1.46, cover.g / max(cover.r, 0.001));
  green *= 1.0 - smoothstep(0.85, 1.1, cover.b / max(cover.r, 0.001));
  green = mix(green, wildGrowth(wrapped, cover), uWild);
  green *= step(${CAMP.radius.toFixed(1)}, distance(wrapped, vec2(${CAMP.x.toFixed(1)}, ${CAMP.z.toFixed(1)})));
  vec2 maskUv = (wrapped - uMaskCentre) / ${ROAD_MASK_SPAN.toFixed(1)} + 0.5;
  vec3 mask = (maskUv.x >= 0.0 && maskUv.x <= 1.0 && maskUv.y >= 0.0 && maskUv.y <= 1.0)
    ? texture2D(uRoadMask, vec2(maskUv.x, 1.0 - maskUv.y)).rgb
    : vec3(0.0);
  float hSeed = fract(root.x * 11.73 + root.z * 5.31);
  float driftA = sin(wrapped.x * 0.13 - wrapped.y * 0.09 + 0.6) * 0.5 + 0.5;
  float driftB = sin(wrapped.x * 0.27 + wrapped.y * 0.21 + 2.4) * 0.5 + 0.5;
  float cluster = smoothstep(0.56, 0.84, driftA * 0.6 + driftB * 0.4 + mask.g * 0.22 + mask.b * 0.18);
  float fade = 1.0 - smoothstep(${(GRASS_TILE * 0.32).toFixed(1)}, ${(GRASS_TILE * 0.46).toFixed(1)}, length(fromCentre));
  size = green * (1.0 - smoothstep(0.05, 0.35, mask.r)) * cluster * fade * (0.72 + 0.58 * hSeed);
  size *= 1.0 - underBody(wrapped);
  if (size > 0.001) {
    float tallBoost = 1.0 + mask.g * 0.35 + mask.b * 0.18;
    transformed = turned * vec3(1.0, tallBoost, 1.0) * size;
    ${WIND_BREEZE}
    float sway = bend * 0.92 * tallBoost * size;
    transformed.y += landHere(wrapped);
    transformed.xz += fromCentre + vec2(sway * 0.88, sway * 0.52);
    vec3 petal = hSeed < 0.36 ? vec3(0.95, 0.92, 0.80)
      : (hSeed < 0.68 ? vec3(0.94, 0.78, 0.24)
      : (hSeed < 0.88 ? vec3(0.88, 0.52, 0.60)
      : vec3(0.76, 0.64, 0.88)));
    vGrass = mix(vec3(0.44, 0.36, 0.14), petal, smoothstep(0.45, 0.92, tip));
  } else {
    vGrass = vec3(0.0);
  }
`;

function boundsOfPoly(poly) {
  let x0 = Infinity; let x1 = -Infinity; let z0 = Infinity; let z1 = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const px = poly[i][0];
    const pz = poly[i][1];
    if (px < x0) x0 = px;
    if (px > x1) x1 = px;
    if (pz < z0) z0 = pz;
    if (pz > z1) z1 = pz;
  }
  return { poly, x0, x1, z0, z1 };
}

export function landmarkGrounds() {
  return [airport, stadium, fortKochi].flatMap(({ CLEARANCE_ZONES, toWorld }) => (
    CLEARANCE_ZONES.map(({ x0, x1, z0, z1 }) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => {
      const corner = toWorld(x, z);
      return [corner.x, corner.z];
    }))
  ));
}

function collectMaskPolygons() {
  const paved = [
    geo.yard,
    geo.junction?.apron,
    geo.junction?.pavers,
    geo.roadside?.yardMouth,
    geo.roadside?.shopPaving,
    geo.roadside?.forecourt,
    ...(geo.sandbanks ?? []),
    ...landmarkGrounds(),
  ].filter((poly) => Array.isArray(poly) && poly.length >= 3).map(boundsOfPoly);
  const waterPolys = (geo.water ?? []).filter((poly) => Array.isArray(poly) && poly.length >= 3).map(boundsOfPoly);
  const streams = (geo.streams ?? []).filter((line) => Array.isArray(line) && line.length >= 2).map(boundsOfPoly);
  return { paved, waterPolys, streams };
}

function tracePoly(ctx, poly, x0, z0) {
  ctx.beginPath();
  ctx.moveTo((poly[0][0] - x0) * ROAD_MASK_SCALE, (poly[0][1] - z0) * ROAD_MASK_SCALE);
  for (let j = 1; j < poly.length; j++) {
    ctx.lineTo((poly[j][0] - x0) * ROAD_MASK_SCALE, (poly[j][1] - z0) * ROAD_MASK_SCALE);
  }
}

function createRoadMask() {
  const canvas = document.createElement('canvas');
  canvas.width = ROAD_MASK_SIZE;
  canvas.height = ROAD_MASK_SIZE;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  const { paved, waterPolys, streams } = collectMaskPolygons();
  const seen = new Set();
  const centre = new THREE.Vector2(Infinity, Infinity);

  let streamedRoads = [];

  function paintRoad(a, b, halfWidth, x0, z0) {
    const ax = (a[0] - x0) * ROAD_MASK_SCALE;
    const az = (a[1] - z0) * ROAD_MASK_SCALE;
    const bx = (b[0] - x0) * ROAD_MASK_SCALE;
    const bz = (b[1] - z0) * ROAD_MASK_SCALE;
    ctx.strokeStyle = '#0000ff';
    ctx.lineWidth = (halfWidth + ROAD_MASK_MARGIN + 2.8) * 2 * ROAD_MASK_SCALE;
    ctx.beginPath();
    ctx.moveTo(ax, az);
    ctx.lineTo(bx, bz);
    ctx.stroke();
    ctx.strokeStyle = '#ff0000';
    ctx.lineWidth = (halfWidth + ROAD_MASK_MARGIN) * 2 * ROAD_MASK_SCALE;
    ctx.beginPath();
    ctx.moveTo(ax, az);
    ctx.lineTo(bx, bz);
    ctx.stroke();
  }

  function setStreamedRoads(roads) {
    streamedRoads = roads;
    centre.set(Infinity, Infinity);
  }

  function update(cx, cz) {
    const dx = cx - centre.x;
    const dz = cz - centre.y;
    if (dx * dx + dz * dz < ROAD_MASK_REFRESH_DIST_SQ) return;
    centre.set(cx, cz);

    const x0 = cx - ROAD_MASK_HALF;
    const x1 = cx + ROAD_MASK_HALF;
    const z0 = cz - ROAD_MASK_HALF;
    const z1 = cz + ROAD_MASK_HALF;

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, ROAD_MASK_SIZE, ROAD_MASK_SIZE);

    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Green channel: wet bank margin around water bodies & streams for taller lush grass
    ctx.strokeStyle = '#00ff00';
    ctx.lineWidth = 9 * ROAD_MASK_SCALE;
    for (let i = 0; i < waterPolys.length; i++) {
      const item = waterPolys[i];
      if (item.x1 < x0 - 9 || item.x0 > x1 + 9 || item.z1 < z0 - 9 || item.z0 > z1 + 9) continue;
      tracePoly(ctx, item.poly, x0, z0);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.lineWidth = 11 * ROAD_MASK_SCALE;
    for (let i = 0; i < streams.length; i++) {
      const item = streams[i];
      if (item.x1 < x0 - 11 || item.x0 > x1 + 11 || item.z1 < z0 - 11 || item.z0 > z1 + 11) continue;
      tracePoly(ctx, item.poly, x0, z0);
      ctx.stroke();
    }

    // Red channel: hard no-grass mask (paved areas, yard, sandbanks, water, streams, roads)
    ctx.fillStyle = '#ff0000';
    for (let i = 0; i < paved.length; i++) {
      const item = paved[i];
      if (item.x1 < x0 || item.x0 > x1 || item.z1 < z0 || item.z0 > z1) continue;
      tracePoly(ctx, item.poly, x0, z0);
      ctx.closePath();
      ctx.fill();
    }
    for (let i = 0; i < waterPolys.length; i++) {
      const item = waterPolys[i];
      if (item.x1 < x0 || item.x0 > x1 || item.z1 < z0 || item.z0 > z1) continue;
      tracePoly(ctx, item.poly, x0, z0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#ff0000';
    ctx.lineWidth = 3.4 * 2 * ROAD_MASK_SCALE;
    for (let i = 0; i < streams.length; i++) {
      const item = streams[i];
      if (item.x1 < x0 - 7 || item.x0 > x1 + 7 || item.z1 < z0 - 7 || item.z0 > z1 + 7) continue;
      tracePoly(ctx, item.poly, x0, z0);
      ctx.stroke();
    }

    seen.clear();
    for (let gx = Math.floor(x0 / 30) * 30; gx <= x1 + 30; gx += 30) {
      for (let gz = Math.floor(z0 / 30) * 30; gz <= z1 + 30; gz += 30) {
        const list = roadSegmentsNear(gx, gz);
        for (let i = 0; i < list.length; i++) {
          const seg = list[i];
          if (seen.has(seg)) continue;
          seen.add(seg);
          paintRoad(seg.a, seg.b, seg.halfWidth, x0, z0);
        }
      }
    }

    for (const roads of streamedRoads) {
      for (const [ax, az, bx, bz, width] of roads) {
        const reach = width / 2 + ROAD_MASK_MARGIN + 2.8;
        if (Math.max(ax, bx) < x0 - reach || Math.min(ax, bx) > x1 + reach) continue;
        if (Math.max(az, bz) < z0 - reach || Math.min(az, bz) > z1 + reach) continue;
        paintRoad([ax, az], [bx, bz], width / 2, x0, z0);
      }
    }

    ctx.globalCompositeOperation = 'source-over';
    texture.needsUpdate = true;
  }

  return { texture, centre, update, setStreamedRoads };
}

const WILD_LAND = 96; // metres of mountain ground kept around the camera, one sample a metre
const WILD_COVER_PIXELS = 160;
const WILD_COVER_METRES = 1600;

// Outside Kochi, grass takes its colour from the satellite picture and its height from the mountains.
const WILD_LOOKUP = `
  uniform vec2 uCentreInTile;
  attribute vec4 spot;
  attribute vec2 foot;
  uniform float uWild;
  uniform float uHilly;
  uniform sampler2D uWildCover;
  uniform vec2 uWildCorner;
  uniform highp sampler2D uWildLand;
  ${WILD_COVER}
  vec3 coverHere(vec2 spot) {
    return uWild < 0.5 ? coverAt(spot) : wildCover(texture2D(uWildCover, (spot - uWildCorner) / ${WILD_COVER_METRES.toFixed(1)}).rgb);
  }
  vec2 wildLand(vec2 cell) {
    return texelFetch(uWildLand, ivec2(mod(cell, ${WILD_LAND.toFixed(1)})), 0).rg;
  }
  float landHere(vec2 spot) {
    vec2 cell = floor(spot);
    vec2 part = spot - cell;
    return uHilly < 0.5 ? landAt(spot) : mix(
      mix(wildLand(cell).r, wildLand(cell + vec2(1.0, 0.0)).r, part.x),
      mix(wildLand(cell + vec2(0.0, 1.0)).r, wildLand(cell + vec2(1.0, 1.0)).r, part.x), part.y);
  }
  float wildGrowth(vec2 spot, vec3 cover) {
    float growth = mix(0.35, 1.0, smoothstep(0.88, 1.12, cover.g / max(cover.r, 0.001)));
    if (uHilly < 0.5) return growth;
    vec2 cell = floor(spot);
    vec2 here = wildLand(cell);
    vec2 slope = vec2(wildLand(cell + vec2(2.0, 0.0)).r, wildLand(cell + vec2(0.0, 2.0)).r) - here.r;
    float up = 1.0 / sqrt(1.0 + dot(slope, slope) * 0.25);
    return growth * (1.0 - smoothstep(0.05, 0.4, here.g)) * smoothstep(0.7, 0.8, up);
  }
`;

function createWildLand() {
  const data = new Float32Array(WILD_LAND * WILD_LAND * 2);
  const texture = new THREE.DataTexture(data, WILD_LAND, WILD_LAND, THREE.RGFormat, THREE.FloatType);
  const half = WILD_LAND / 2;
  const here = {};
  let left = Infinity;
  let top = Infinity;
  const fill = (x, z) => {
    sample(x, z, here);
    const slot = (THREE.MathUtils.euclideanModulo(z, WILD_LAND) * WILD_LAND + THREE.MathUtils.euclideanModulo(x, WILD_LAND)) * 2;
    data[slot] = here.height;
    data[slot + 1] = here.height < SEA_LEVEL ? 1 : Math.max(here.asphalt, here.trail, here.mud, here.sand);
  };
  return {
    texture,
    forget() { left = Infinity; },
    update(x, z) {
      const [newLeft, newTop] = [Math.floor(x) - half, Math.floor(z) - half];
      if (newLeft === left && newTop === top) return;
      for (let j = newTop; j < newTop + WILD_LAND; j++) {
        const rowKept = j >= top && j < top + WILD_LAND;
        for (let i = newLeft; i < newLeft + WILD_LAND; i++) {
          if (!(rowKept && i >= left && i < left + WILD_LAND)) fill(i, j);
        }
      }
      [left, top] = [newLeft, newTop];
      texture.needsUpdate = true;
    },
  };
}

function createWildCover() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = WILD_COVER_PIXELS;
  const context = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const corner = new THREE.Vector2(Infinity, Infinity);
  let stale = false;
  const draw = createSatelliteMap(() => { stale = true; });
  return {
    texture,
    corner,
    update(x, z) {
      const half = WILD_COVER_METRES / 2;
      const moved = !(Math.hypot(x - half - corner.x, z - half - corner.y) < half / 2);
      if (!moved && !stale) return;
      stale = false;
      if (moved) corner.set(x - half, z - half);
      context.fillStyle = '#4d6236';
      context.fillRect(0, 0, WILD_COVER_PIXELS, WILD_COVER_PIXELS);
      const [x0, z0] = [corner.x, corner.y];
      draw(context, { x0, x1: x0 + WILD_COVER_METRES, z0, z1: z0 + WILD_COVER_METRES, metresPerPixel: WILD_COVER_METRES / WILD_COVER_PIXELS });
      texture.needsUpdate = true;
    },
  };
}

const inKochi = (x, z) => x > BOUNDS.x0 && x < BOUNDS.x1 && z > BOUNDS.z0 && z < BOUNDS.z1;

// Blades beside, behind or too far from the camera skip the costly placement work.
const BLADE_IN_VIEW = `
  vec2 fromCamera = mod(spot.xy - uCentreInTile, ${GRASS_TILE.toFixed(1)}) - ${(GRASS_TILE / 2).toFixed(1)};
  bool inView = length(fromCamera) < ${(GRASS_TILE * 0.49).toFixed(1)};
  vec2 facing = -vec2(viewMatrix[0][2], viewMatrix[2][2]);
  if (length(facing) > 0.3) inView = inView && dot(fromCamera, normalize(facing)) > length(fromCamera) * 0.45 - 4.0;
`;

const FIELD_SETTINGS = {
  tile: GRASS_TILE, maskSpan: ROAD_MASK_SPAN, camp: { x: CAMP.x, z: CAMP.z, radius: CAMP.radius }, wildSizes: { landSize: WILD_LAND, coverMetres: WILD_COVER_METRES },
};

function makeFieldMaterial(uniforms, placement, cacheKey, defines = {}) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
  if (nodes) {
    const kind = placement === GRASS_PLACEMENT ? 'grass' : 'flowers';
    return nodes.fieldMaterial(material, kind, { uniforms, land: LAND_MAP, cover: { map: uniforms.uCover.value, bounds: BOUNDS }, ...FIELD_SETTINGS });
  }
  Object.assign(material.defines, defines);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float tip;\nvarying vec3 vGrass;\nuniform float uTime;\nuniform vec2 uCentre;\nuniform sampler2D uRoadMask;\nuniform vec2 uMaskCentre;\n${COVER_LOOKUP}\n${LAND_LOOKUP}\n${WILD_LOOKUP}\n${FOLD}\n#ifdef FAR_GRASS\n${NOISE}\n${TURF}\n${DISSOLVE}\n#endif`)
      .replace('#include <begin_vertex>', `vec3 transformed = position;\nfloat size = 0.0;\nvGrass = vec3(0.0);\n${BLADE_IN_VIEW}\nif (inView) {\n${placement}\n}`)
      .replace('#include <project_vertex>', 'vec4 mvPosition = vec4(mat3(viewMatrix) * (transformed - vec3(cameraPosition.x - uCentre.x, cameraPosition.y, cameraPosition.z - uCentre.y)), 1.0);\ngl_Position = size > 0.001 ? projectionMatrix * mvPosition : vec4(2.0, 2.0, 2.0, 1.0);')
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(transformed + vec3(uCentre.x, 0.0, uCentre.y), 1.0);')
      .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalMatrix * vec3(0.0, 1.0, 0.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vGrass;\n#ifdef FAR_GRASS\n${DISSOLVE}\n#endif`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n#ifdef FAR_GRASS\nif (dots(gl_FragCoord.xy) >= vKeep) discard;\n#endif')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vGrass;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  material.customProgramCacheKey = () => cacheKey;
  return material;
}

function scatterWrapped(tuft, material, count, seed) {
  const geometry = mergeVertices(tuft);
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const random = createRandom(seed);
  const dummy = new THREE.Object3D();
  const roots = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
  geometry.setAttribute('root', roots);
  for (let i = 0; i < count; i++) {
    dummy.position.set(random() * GRASS_TILE, 0, random() * GRASS_TILE);
    roots.setXY(i, dummy.position.x, dummy.position.z);
    dummy.rotation.y = random() * Math.PI * 2;
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

function buildGrass(scene, cover, animatables) {
  const roadMask = createRoadMask();
  const wildLand = createWildLand();
  const wildCover = createWildCover();
  const tracks = createTracks();
  const ahead = new THREE.Vector3();
  const uniforms = {
    uCentreInTile: { value: new THREE.Vector2() },
    uCar: { value: new THREE.Vector4(1e6, 1e6, 0, 1) },
    uCarSize: { value: new THREE.Vector2() },
    uTracks: { value: tracks.texture },
    uWild: { value: 0 },
    uHilly: { value: 0 },
    uWildCover: { value: wildCover.texture },
    uWildCorner: { value: wildCover.corner },
    uWildLand: { value: wildLand.texture },
    uTime: { value: 0 },
    uCentre: { value: new THREE.Vector2() },
    uCover: { value: cover },
    uRoadMask: { value: roadMask.texture },
    uMaskCentre: { value: roadMask.centre },
    ...LAND_UNIFORMS,
  };
  const grassMaterial = makeFieldMaterial(uniforms, GRASS_PLACEMENT, 'kerala-lush-grass');
  const flowerMaterial = makeFieldMaterial(uniforms, FLOWER_PLACEMENT, 'kerala-wildflowers');
  const fields = nodes ? [] : [
    createField({
      count: GRASS_COUNT, seed: 4207, ages: AGES, nearMaterial: grassMaterial, farShape: farTuft(),
      farMaterial: makeFieldMaterial(uniforms, GRASS_PLACEMENT, 'kerala-far-grass', { FAR_GRASS: '' }),
    }),
    createField({ count: FLOWER_COUNT, seed: 8821, ages: [{ share: 1, shape: () => mergeVertices(wildflowerTuft()) }], nearMaterial: flowerMaterial }),
  ];
  const meshes = nodes
    ? [scatterWrapped(lushGrassTuft(), grassMaterial, GRASS_COUNT, 4207), scatterWrapped(wildflowerTuft(), flowerMaterial, FLOWER_COUNT, 8821)]
    : fields.flatMap((field) => field.meshes);
  const group = new THREE.Group();
  group.add(...meshes);
  scene.add(group);
  animatables.grass = {
    mesh: group,
    uniforms,
    setStreamedRoads(roads) {
      roadMask.setStreamedRoads(roads);
      wildLand.forget();
    },
    update(camera, car) {
      const { x, z } = camera.position;
      const { halfWidth, halfLength, wheelbase } = handlingFor(car);
      uniforms.uCar.value.set(car.x, car.z, Math.sin(car.heading), Math.cos(car.heading));
      uniforms.uCarSize.value.set(halfWidth, halfLength);
      const sides = halfWidth < 0.5 ? [0] : [-halfWidth * 0.86, halfWidth * 0.86];
      tracks.roll(car, sides.flatMap((side) => [[side, wheelbase / 2], [side, -wheelbase / 2]]), uniforms.uTime.value);
      camera.getWorldDirection(ahead);
      const level = Math.hypot(ahead.x, ahead.z);
      for (const field of fields) field.update(x, z, level > 0.3 ? { x: ahead.x / level, z: ahead.z / level } : null);
      uniforms.uCentre.value.set(x, z);
      uniforms.uCentreInTile.value.set(THREE.MathUtils.euclideanModulo(x, GRASS_TILE), THREE.MathUtils.euclideanModulo(z, GRASS_TILE));
      const wild = !inKochi(x, z);
      const hilly = onHills(x, z) && heightsReady(x, z, WILD_LAND);
      uniforms.uWild.value = Number(wild);
      uniforms.uHilly.value = Number(hilly);
      if (wild) wildCover.update(x, z);
      if (hilly) wildLand.update(x, z);
      roadMask.update(x, z);
    },
  };
}

export function buildGround(scene, { animatables }) {
  const cover = loadLandcover();
  buildSurface(scene, cover);
  buildWater(scene, animatables);
  buildSandbanks(scene);
  buildGrass(scene, cover, animatables);
}

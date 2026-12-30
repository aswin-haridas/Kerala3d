import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { BOUNDS, geo, heightAt, terrain } from '../mapData.js';
import { resample } from '../polyline.js';
import { addMerged, createRandom, drape, drapeArea, polygonGeometry, strip, sweep } from '../shapes.js';
import { CELL } from '../terrain.js';
import { GROUND_RELIEF, LAND_LOOKUP, LAND_UNIFORMS, photoBumps, photoDepth, shadeByWorld, SOIL } from './materials.js';
import { roadSegmentsNear } from './roads.js';

const GRASS_TILE = 72;
const GRASS_COUNT = 14000;
const ROAD_MASK_SIZE = 256;
const ROAD_MASK_SPAN = 128;
const ROAD_MASK_HALF = ROAD_MASK_SPAN / 2;
const ROAD_MASK_SCALE = ROAD_MASK_SIZE / ROAD_MASK_SPAN;
const ROAD_MASK_MARGIN = 0.7;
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

function buildRiverReflector(scene, uTime) {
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
  const reflector = new Reflector(geometry, {
    textureWidth: 512,
    textureHeight: 256,
    clipBias: 0.003,
    color: 0x7ea6a8,
    multisample: 0,
    shader: PERIYAR_REFLECTOR_SHADER,
  });
  reflector.name = 'periyar-reflector';
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = waterY;
  reflector.castShadow = false;
  reflector.receiveShadow = false;
  reflector.material.transparent = true;
  reflector.material.depthWrite = false;
  reflector.material.polygonOffset = true;
  reflector.material.polygonOffsetFactor = -1;
  reflector.material.polygonOffsetUnits = -2;
  reflector.material.fog = false;
  reflector.material.uniforms.uTime = uTime;

  const origOnBeforeRender = reflector.onBeforeRender;
  const cameraWorldPos = new THREE.Vector3();
  const rangeSq = REFLECT_RANGE * REFLECT_RANGE;
  let renderingReflection = false;

  reflector.onBeforeRender = function (renderer, sceneArg, camera, geom, material, group) {
    if (renderingReflection || camera?.isPerspectiveCamera !== true) return;
    cameraWorldPos.setFromMatrixPosition(camera.matrixWorld);
    if (cameraWorldPos.y > REFLECT_MAP_VIEW_Y || cameraWorldPos.y < waterY + 0.05) return;
    const cx = cameraWorldPos.x;
    const cz = cameraWorldPos.z;
    if (
      cx < minX - REFLECT_RANGE || cx > maxX + REFLECT_RANGE ||
      cz < minZ - REFLECT_RANGE || cz > maxZ + REFLECT_RANGE
    ) return;
    if (distanceSqToPolygonEdge(cx, cz, mainRiver) > rangeSq) return;

    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderingReflection = true;
    try {
      origOnBeforeRender.call(this, renderer, sceneArg, camera, geom, material, group);
    } finally {
      renderingReflection = false;
      reflector.visible = true;
      if (renderer.shadowMap.autoUpdate !== prevShadowAuto) renderer.shadowMap.autoUpdate = prevShadowAuto;
      if (renderer.getRenderTarget() !== prevTarget) renderer.setRenderTarget(prevTarget);
    }
  };

  scene.add(reflector);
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
  buildRiverReflector(scene, uTime);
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
  vec2 maskUv = (wrapped - uMaskCentre) / ${ROAD_MASK_SPAN.toFixed(1)} + 0.5;
  float paved = (maskUv.x >= 0.0 && maskUv.x <= 1.0 && maskUv.y >= 0.0 && maskUv.y <= 1.0)
    ? texture2D(uRoadMask, vec2(maskUv.x, 1.0 - maskUv.y)).r
    : 0.0;
  float lush = smoothstep(0.16, 0.24, cover.g);
  float fade = 1.0 - smoothstep(${(GRASS_TILE * 0.36).toFixed(1)}, ${(GRASS_TILE * 0.49).toFixed(1)}, distance(wrapped, uCentre));
  float size = green * (1.0 - smoothstep(0.08, 0.45, paved)) * fade * mix(0.42, 0.85, lush) * (0.6 + 0.8 * fract(root.x * 7.31));
  if (size > 0.001) {
    transformed = mat3(instanceMatrix) * position * vec3(1.0 + lush, 1.0, 1.0 + lush) * size;
    float sway = sin(uTime * 1.7 + wrapped.x * 0.35 + wrapped.y * 0.22) * 0.1 * tip * size;
    transformed.y += landAt(wrapped);
    transformed.xz += wrapped + vec2(sway, sway * 0.6);
    vGrass = cover * mix(0.6, 1.5, tip) * mix(vec3(1.05, 1.1, 0.6), vec3(1.2, 1.1, 0.5), fract(root.z * 3.7));
  } else {
    vGrass = vec3(0.0);
  }
`;

function collectMaskPolygons() {
  const raw = [
    geo.yard,
    geo.junction?.apron,
    geo.junction?.pavers,
    geo.roadside?.yardMouth,
    geo.roadside?.shopPaving,
    geo.roadside?.forecourt,
    ...(geo.water ?? []),
    ...(geo.sandbanks ?? []),
  ];
  return raw.filter((poly) => Array.isArray(poly) && poly.length >= 3).map((poly) => {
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
  });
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

  const polygons = collectMaskPolygons();
  const seen = new Set();
  const centre = new THREE.Vector2(Infinity, Infinity);

  function update(cx, cz) {
    const dx = cx - centre.x;
    const dz = cz - centre.y;
    if (dx * dx + dz * dz < ROAD_MASK_REFRESH_DIST_SQ) return;
    centre.set(cx, cz);

    const x0 = cx - ROAD_MASK_HALF;
    const x1 = cx + ROAD_MASK_HALF;
    const z0 = cz - ROAD_MASK_HALF;
    const z1 = cz + ROAD_MASK_HALF;

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, ROAD_MASK_SIZE, ROAD_MASK_SIZE);

    ctx.fillStyle = '#fff';
    for (let i = 0; i < polygons.length; i++) {
      const item = polygons[i];
      if (item.x1 < x0 || item.x0 > x1 || item.z1 < z0 || item.z0 > z1) continue;
      const poly = item.poly;
      ctx.beginPath();
      ctx.moveTo((poly[0][0] - x0) * ROAD_MASK_SCALE, (poly[0][1] - z0) * ROAD_MASK_SCALE);
      for (let j = 1; j < poly.length; j++) {
        ctx.lineTo((poly[j][0] - x0) * ROAD_MASK_SCALE, (poly[j][1] - z0) * ROAD_MASK_SCALE);
      }
      ctx.closePath();
      ctx.fill();
    }

    seen.clear();
    ctx.strokeStyle = '#fff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let gx = Math.floor(x0 / 30) * 30; gx <= x1 + 30; gx += 30) {
      for (let gz = Math.floor(z0 / 30) * 30; gz <= z1 + 30; gz += 30) {
        const list = roadSegmentsNear(gx, gz);
        for (let i = 0; i < list.length; i++) {
          const seg = list[i];
          if (seen.has(seg)) continue;
          seen.add(seg);
          const ax = (seg.a[0] - x0) * ROAD_MASK_SCALE;
          const az = (seg.a[1] - z0) * ROAD_MASK_SCALE;
          const bx = (seg.b[0] - x0) * ROAD_MASK_SCALE;
          const bz = (seg.b[1] - z0) * ROAD_MASK_SCALE;
          ctx.lineWidth = (seg.halfWidth + ROAD_MASK_MARGIN) * 2 * ROAD_MASK_SCALE;
          ctx.beginPath();
          ctx.moveTo(ax, az);
          ctx.lineTo(bx, bz);
          ctx.stroke();
        }
      }
    }

    texture.needsUpdate = true;
  }

  return { texture, centre, update };
}

function buildGrass(scene, cover, animatables) {
  const roadMask = createRoadMask();
  const uniforms = {
    uTime: { value: 0 },
    uCentre: { value: new THREE.Vector2() },
    uCover: { value: cover },
    uRoadMask: { value: roadMask.texture },
    uMaskCentre: { value: roadMask.centre },
    ...LAND_UNIFORMS,
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float tip;\nvarying vec3 vGrass;\nuniform float uTime;\nuniform vec2 uCentre;\nuniform sampler2D uRoadMask;\nuniform vec2 uMaskCentre;\n${COVER_LOOKUP}\n${LAND_LOOKUP}`)
      .replace('#include <begin_vertex>', `vec3 transformed = position;\n${GRASS_PLACEMENT}`)
      .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(transformed, 1.0);\ngl_Position = size > 0.001 ? projectionMatrix * mvPosition : vec4(2.0, 2.0, 2.0, 1.0);')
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
  animatables.grass = {
    mesh: grass,
    uniforms,
    update(x, z) {
      uniforms.uCentre.value.set(x, z);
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

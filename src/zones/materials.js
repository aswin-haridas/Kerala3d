import * as THREE from 'three';
import { terrain, BOUNDS } from '../world/mapData.js';
import { createRandom } from '../geometry/shapes.js';
import { CELL } from '../world/terrain.js';
import { KEEP_SHARE_BELOW } from '../render/sunShare.js';
import { nodes } from '../render/nodes.js';

export const NOISE = `
  float worldHash(vec2 p) {
    vec3 q = fract(vec3(mod(p, 1024.0).xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float worldNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(worldHash(i), worldHash(i + vec2(1.0, 0.0)), f.x),
      mix(worldHash(i + vec2(0.0, 1.0)), worldHash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
`;

export const RELIEF_NORMAL = `
  vec3 reliefNormal(vec3 base, vec3 spot, float height) {
    vec3 across = dFdx(spot);
    vec3 upward = dFdy(spot);
    vec3 first = cross(upward, base);
    vec3 second = cross(base, across);
    float area = dot(across, first);
    vec3 slope = sign(area) * (dFdx(height) * first + dFdy(height) * second);
    return normalize(abs(area) * base - slope);
  }
`;

const PHOTO_LOOKUP = `
  uniform sampler2D uPhoto;
  uniform sampler2D uPhotoNormal;
  uniform sampler2D uPhotoDepth;
  uniform vec3 uPhotoMean;
  vec2 photoSpot;
  float photoBlend;
  float photoHeight;
  vec3 photoAt(vec2 spot) {
    float farFade = 1.0 - smoothstep(28.0, 48.0, length(vViewPosition));
    photoSpot = spot;
    photoHeight = 0.5;
    if (farFade > 0.01) {
      vec2 viewXZ = normalize(cameraPosition - vWorld).xz;
      float d0 = texture2D(uPhotoDepth, spot).r;
      photoSpot = spot + viewXZ * (d0 - 0.5) * 0.018 * farFade;
      photoHeight = texture2D(uPhotoDepth, photoSpot).r;
    }
    vec2 gx = dFdx(photoSpot);
    vec2 gy = dFdy(photoSpot);
    vec3 near = textureGrad(uPhoto, photoSpot, gx, gy).rgb;
    photoBlend = farFade > 0.01 ? smoothstep(0.42, 0.58, worldNoise(photoSpot * 0.55 + 17.0)) * farFade : 0.0;
    if (photoBlend > 0.02) {
      vec3 shifted = textureGrad(uPhoto, photoSpot.yx * 0.73 + 0.37, gx.yx * 0.73, gy.yx * 0.73).rgb;
      near = mix(near, shifted, photoBlend);
    }
    return near / uPhotoMean;
  }
  vec3 photoNormal(vec3 base, vec3 across, vec3 upward, vec2 stepX, vec2 stepY, float strength) {
    vec3 bump = textureGrad(uPhotoNormal, photoSpot, stepX, stepY).xyz * 2.0 - 1.0;
    bump.xy *= strength * (1.0 - photoBlend * 0.75);
    vec3 first = cross(upward, base);
    vec3 second = cross(base, across);
    vec3 tangent = first * stepX.x + second * stepY.x;
    vec3 bitangent = first * stepX.y + second * stepY.y;
    float size = max(dot(tangent, tangent), dot(bitangent, bitangent));
    float scale = size == 0.0 ? 0.0 : inversesqrt(size);
    return normalize(tangent * scale * bump.x + bitangent * scale * bump.y + base * bump.z);
  }
`;

export const PHOTO_MEANS = {
  asphalt: [0.243, 0.227, 0.215],
  plaster: [0.408, 0.367, 0.352],
  stained: [0.633, 0.498, 0.357],
  rooftile: [0.258, 0.191, 0.134],
  laterite: [0.133, 0.050, 0.028],
};

const EXTRA_SURFACE_MAPS = ['sand-normal', 'sand-depth', 'gravel-normal', 'gravel-depth'];

const loader = new THREE.TextureLoader();
const loaded = new Map();
const photoMeanVectors = new Map();
const weatheredCache = new Map();

function loadPhoto(file, colorSpace) {
  if (!loaded.has(file)) {
    const texture = loader.load(`textures/surfaces/${file}-small.webp`);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = colorSpace;
    texture.anisotropy = colorSpace === THREE.SRGBColorSpace ? 8 : 4;
    loaded.set(file, texture);
  }
  return loaded.get(file);
}

export const photoColor = (name) => loadPhoto(`${name}-color`, THREE.SRGBColorSpace);
export const photoBumps = (name) => loadPhoto(`${name}-normal`, THREE.NoColorSpace);
export const photoDepth = (name) => loadPhoto(`${name}-depth`, THREE.NoColorSpace);

function downscaleImage(image, maxSize) {
  const w = image.width;
  const h = image.height;
  if (!w || !h || Math.max(w, h) <= maxSize) return image;
  const scale = maxSize / Math.max(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function sharpenPhotos() {
  const files = [
    ...Object.keys(PHOTO_MEANS).flatMap((name) => [`${name}-color`, `${name}-normal`, `${name}-depth`]),
    ...EXTRA_SURFACE_MAPS,
  ];
  for (const file of files) {
    const texture = loaded.get(file);
    const sharp = texture && await loader.loadAsync(`textures/surfaces/${file}.webp`).catch(() => null);
    if (!sharp) continue;
    const maxSize = file.endsWith('-color') ? 768 : file.endsWith('-depth') ? 256 : 512;
    const resized = downscaleImage(sharp.image, maxSize);
    if (resized !== sharp.image && typeof sharp.image?.close === 'function') {
      sharp.image.close();
    }
    sharp.dispose();
    texture.image = resized;
    texture.needsUpdate = true;
  }
}

export const photoUniforms = (name) => {
  if (!photoMeanVectors.has(name)) {
    photoMeanVectors.set(name, new THREE.Vector3(...PHOTO_MEANS[name]));
  }
  return {
    uPhoto: { value: photoColor(name) },
    uPhotoNormal: { value: photoBumps(name) },
    uPhotoDepth: { value: photoDepth(name) },
    uPhotoMean: { value: photoMeanVectors.get(name) },
  };
};

function heightTexture() {
  const texels = Uint16Array.from(terrain.heights, THREE.DataUtils.toHalfFloat);
  const texture = new THREE.DataTexture(texels, terrain.columns, terrain.rows, THREE.RedFormat, THREE.HalfFloatType);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
export const LAND_UNIFORMS = { uLand: { value: heightTexture() } };
export const LAND_LOOKUP = `
  uniform sampler2D uLand;
  float landAt(vec2 spot) {
    vec2 cell = (spot - vec2(${BOUNDS.x0.toFixed(1)}, ${BOUNDS.z0.toFixed(1)})) / ${CELL.toFixed(1)};
    return texture2D(uLand, (cell + 0.5) / vec2(${terrain.columns.toFixed(1)}, ${terrain.rows.toFixed(1)})).r;
  }
`;
export const LAND_MAP = { map: LAND_UNIFORMS.uLand.value, bounds: BOUNDS, cell: CELL, columns: terrain.columns, rows: terrain.rows };
const ON_WALLS = { uniforms: LAND_UNIFORMS, declarations: LAND_LOOKUP };

const FLAT = 'float relief = 0.0;';

export const roadWetness = { value: 0 };
const WET_SURFACE = `
  float puddle = smoothstep(0.5, 0.66, worldNoise(vWorld.xz * 0.24 + 31.0) * 0.72 + worldNoise(vWorld.xz * 1.4) * 0.28);
  float gloss = mix(0.5, 0.97, puddle) * uRoadWetness;
  normal = normalize(mix(normal, nonPerturbedNormal, gloss * mix(0.7, 1.0, puddle)));
  roughnessFactor = mix(roughnessFactor, mix(0.4, 0.08, puddle), uRoadWetness);
  diffuseColor.rgb *= 1.0 - gloss * 0.62;
`;
const SOAKED = `
  float faceUp = smoothstep(0.3, 0.8, normalize(vFacing).y);
  diffuseColor.rgb *= 1.0 - uRoadWetness * mix(0.2, 0.42, faceUp);
  roughnessFactor = mix(roughnessFactor, 0.62, uRoadWetness * 0.7);
`;
const WET_ALPHA = 'gl_FragColor.a = 1.0 - gloss;';

const cavityMap = (name) => (nodes ? { aoMap: photoDepth(name), aoMapIntensity: 0.6 } : {});
const reflectiveGlass = (material) => (nodes ? nodes.glassMaterial(material) : material);
const photoMaps = (name) => ({ color: photoColor(name), normal: photoBumps(name), depth: photoDepth(name), mean: PHOTO_MEANS[name] });

export function shadeByWorld(material, colorCode, { look, cover, uniforms = {}, declarations = '', relief = FLAT, photo = null, bump = 1, useNormal = true, wettable = false } = {}) {
  if (nodes) {
    return nodes.worldMaterial(material, { look, photo: photo && photoMaps(photo), land: LAND_MAP, cover, bump, useNormal, wettable, wetness: roadWetness });
  }
  const allUniforms = {
    ...uniforms,
    ...(photo ? photoUniforms(photo) : {}),
    uRoadWetness: roadWetness,
  };
  const photoRelief = photo && useNormal ? `
    vec3 pAcross = dFdx(-vViewPosition);
    vec3 pUpward = dFdy(-vViewPosition);
    vec2 pStepX = dFdx(photoSpot);
    vec2 pStepY = dFdy(photoSpot);
    if (reliefFade > 0.0) normal = photoNormal(normal, pAcross, pUpward, pStepX, pStepY, ${bump.toFixed(2)} * reliefFade);` : '';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, allUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vFacing;\nvarying vec2 vSpan;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 worldSpot = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          worldSpot = instanceMatrix * worldSpot;
          vFacing = mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal;
        #else
          vFacing = mat3(modelMatrix) * objectNormal;
        #endif
        vSpan = uv;
        vWorld = (modelMatrix * worldSpot).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\nvarying vec3 vFacing;\nvarying vec2 vSpan;\n${NOISE}\n${RELIEF_NORMAL}\n${photo ? PHOTO_LOOKUP : ''}\nuniform float uRoadWetness;\n${declarations}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${colorCode}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${relief}
        float reliefFade = 1.0 - smoothstep(14.0, 50.0, length(vViewPosition));
        normal = reliefNormal(normal, -vViewPosition, relief * reliefFade);
        ${photoRelief}
        ${wettable ? WET_SURFACE : SOAKED}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${wettable ? WET_ALPHA : ''}`);
  };
  material.customProgramCacheKey = () => colorCode + relief + photoRelief + wettable;
  return material;
}

export const SOIL = `
  vec3 soilAt(vec2 spot) {
    vec3 soil = mix(vec3(0.30, 0.175, 0.095), vec3(0.22, 0.155, 0.09), worldNoise(spot * 0.25));
    return mix(soil, vec3(0.13, 0.165, 0.045), smoothstep(0.42, 0.72, worldNoise(spot * 0.6 + 9.0)) * 0.55) * photoAt(spot / 2.0);
  }
  float clumpsAt(vec2 spot) {
    return 0.62 + worldNoise(spot * 1.7) * 0.36 + worldNoise(spot * 7.0) * 0.24 + worldNoise(spot * 23.0) * 0.2;
  }
`;

export const GROUND_RELIEF = `
  float relief = worldNoise(vWorld.xz * 5.0) * 0.03 + worldNoise(vWorld.xz * 19.0) * 0.012 + worldNoise(vWorld.xz * 52.0) * 0.005;
`;

const weathering = (amount, soilHeight, metres) => `
  vec3 facing = abs(normalize(vFacing));
  float across = facing.x > facing.z ? vWorld.z : vWorld.x;
  vec2 skin = facing.y > 0.7 ? vWorld.xz : vec2(across, vWorld.y);
  float streaks = worldNoise(vec2(across * 2.2, vWorld.y * 0.28));
  float blotches = worldNoise(vec2(across * 0.6, vWorld.y * 0.9 + 7.0));
  float grain = worldNoise(skin * 14.0);
  float peel = smoothstep(0.70, 0.74, worldNoise(skin * 1.1 + 40.0) * 0.8 + worldNoise(skin * 6.0) * 0.2) * ${amount.toFixed(2)};
  float hairline = smoothstep(0.018, 0.0, abs(worldNoise(skin * 0.9 + grain * 0.08) - 0.5)) * smoothstep(0.62, 0.7, blotches);
  float damp = smoothstep(${soilHeight.toFixed(1)}, 0.0, vWorld.y - landAt(vWorld.xz) + blotches * 0.5);
  float grime = clamp(smoothstep(0.52, 0.95, streaks * 0.6 + blotches * 0.5) + damp * 0.7, 0.0, 1.0) * ${amount.toFixed(2)};
  diffuseColor.rgb *= 0.86;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.36, 0.37, 0.30), grime);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.285, 0.26), peel * 0.2);
  diffuseColor.rgb *= photoAt(skin / ${metres.toFixed(1)}) * (1.0 - hairline * 0.15);
`;

const ROUGHCAST = `
  float relief = worldNoise(skin * 2.2) * 0.006 - peel * 0.004 - hairline * 0.003;
`;

export const weatheredPaint = (color, amount = 0.3) => {
  const key = `${color}:${amount}`;
  if (!weatheredCache.has(key)) {
    weatheredCache.set(key, shadeByWorld(
      new THREE.MeshStandardMaterial({ color, roughness: 0.88 }), weathering(amount, 0.6, 2), { look: ['weathered', amount, 0.6, 2], ...ON_WALLS, relief: ROUGHCAST, photo: 'plaster' },
    ));
  }
  return weatheredCache.get(key);
};

export function createTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), createRandom(width * 7 + height));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = Math.max(width, height) <= 128 ? 2 : 4;
  return texture;
}

export function normalMapFromCanvas(source, strength = 2.5) {
  const { width, height } = source;
  const pixels = source.getContext('2d').getImageData(0, 0, width, height).data;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const out = ctx.createImageData(width, height);
  const lum = (x, y) => {
    const i = (((y + height) % height) * width + ((x + width) % width)) * 4;
    return (pixels[i] * 0.3 + pixels[i + 1] * 0.59 + pixels[i + 2] * 0.11) / 255;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (lum(x + 1, y) - lum(x - 1, y)) * strength;
      const dy = (lum(x, y + 1) - lum(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * width + x) * 4;
      out.data[o] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      out.data[o + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      out.data[o + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      out.data[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 2;
  return texture;
}

const paverTexture = () => createTexture(256, 256, (ctx, random) => {
  ctx.fillStyle = '#6d665f';
  ctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 16; row++) {
    for (let column = -1; column < 8; column++) {
      const tone = 138 + random() * 34;
      ctx.fillStyle = `rgb(${tone},${tone - 9},${tone - 18})`;
      ctx.fillRect(column * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14);
    }
  }
});

const sheetTexture = () => createTexture(256, 64, (ctx) => {
  for (let i = 0; i < 16; i++) {
    const x = i * 16;
    const shade = ctx.createLinearGradient(x, 0, x + 16, 0);
    shade.addColorStop(0, '#b9bcbe');
    shade.addColorStop(0.45, '#ffffff');
    shade.addColorStop(1, '#8f9498');
    ctx.fillStyle = shade;
    ctx.fillRect(x, 0, 16, 64);
  }
});

export function createMaterials() {
  const weatheredPlaster = shadeByWorld(new THREE.MeshStandardMaterial({ roughness: 0.92 }), weathering(0.55, 0.9, 2), { look: ['weathered', 0.55, 0.9, 2], ...ON_WALLS, relief: ROUGHCAST, photo: 'plaster' });
  const oldWall = shadeByWorld(new THREE.MeshStandardMaterial({ roughness: 0.96 }), weathering(0.6, 1.1, 3), { look: ['weathered', 0.6, 1.1, 3], ...ON_WALLS, relief: ROUGHCAST, photo: 'stained' });
  const concrete = shadeByWorld(new THREE.MeshStandardMaterial({ color: 0xa9a7a0, roughness: 0.94 }), weathering(0.6, 0.6, 2.6), { look: ['weathered', 0.6, 0.6, 2.6], ...ON_WALLS, relief: ROUGHCAST, photo: 'plaster', bump: 1.4 });
  const worn = (across) => `
    float across = ${across};
    float patches = worldNoise(vWorld.xz * 0.35);
    float fine = worldNoise(vWorld.xz * 2.3);
    float jagged = worldNoise(vWorld.xz * 11.0) - 0.5;
    float crack = smoothstep(0.62, 0.78, patches) * (1.0 - smoothstep(10.0, 32.0, length(vViewPosition)));
    if (crack > 0.0) crack *= smoothstep(0.012, 0.0, abs(worldNoise(vWorld.xz * 1.9 + jagged * 0.35 + fine * 0.6) - 0.5));
    diffuseColor.rgb *= 0.86 + patches * 0.24 + fine * 0.06;
    float repair = smoothstep(0.78, 0.8, worldNoise(vWorld.xz * vec2(0.16, 0.21) + 60.0) + fine * 0.04);
    diffuseColor.rgb *= vec3(1.02, 1.0, 0.97) * mix(1.0, 0.78, repair);
    float lane = abs(fract(across * 2.0) - 0.5);
    float wheels = 1.0 - smoothstep(0.02, 0.13, abs(lane - 0.24) + (fine - 0.5) * 0.05);
    float oil = 1.0 - smoothstep(0.0, 0.1, lane + (fine - 0.5) * 0.06);
    diffuseColor.rgb *= 1.0 - (wheels * 0.13 + oil * 0.2) * step(0.0, across);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.066, 0.06), crack * 0.55 * (1.0 - repair));
    diffuseColor.rgb *= photoAt(vWorld.xz / 4.0);
    float dust = smoothstep(0.88, 1.06, abs(across - 0.5) * 2.0 + (fine - 0.5) * 0.12 + jagged * 0.1) * step(0.0, across);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.21, 0.155, 0.1) * (0.75 + fine * 0.5), dust * 0.8);
  `;
  const aggregate = `
    float relief = patches * 0.01 + (photoHeight - 0.5) * 0.014 - crack * (1.0 - repair) * 0.006 + repair * 0.006;
    roughnessFactor = mix(0.93, 0.74, repair * 0.6 + smoothstep(0.55, 0.9, fine) * 0.3);
  `;
  const verge = `
    float edge = abs(vSpan.x - 0.5) * 2.0;
    float drift = worldNoise(vWorld.xz * 1.6) * 0.6 + worldNoise(vWorld.xz * 7.0) * 0.4;
    float dust = smoothstep(0.62, 1.0, edge + (drift - 0.5) * 0.42);
    float tracks = (1.0 - smoothstep(0.0, 0.17, abs(edge - 0.42))) * 0.16;
    vec3 soilTint = soilAt(vWorld.xz) * (0.8 + drift * 0.6);
    diffuseColor = vec4(mix(vec3(0.05), soilTint, step(0.02, dust)), max(dust * 0.92, tracks));
  `;
  const ragged = `
    float fray = abs(vSpan.x - 0.5) * 2.0 + (worldNoise(vWorld.xz * 0.9) - 0.5) * 0.1
      + (worldNoise(vWorld.xz * 6.0) - 0.5) * 0.08 + (worldHash(floor(vWorld.xz * 45.0)) - 0.5) * 0.14;
    if (fray > 0.95) discard;
    diffuseColor.rgb = soilAt(vWorld.xz) * clumpsAt(vWorld.xz);
  `;
  const paintedWindows = `
    vec3 facing = normalize(vFacing);
    float along = dot(vWorld.xz, normalize(vec2(-facing.z, facing.x) + 1e-5));
    float rise = vWorld.y - landAt(vWorld.xz);
    vec2 cell = vec2(along / 3.2, rise / 3.2);
    vec2 inside = abs(fract(cell) - vec2(0.5, 0.55));
    float soft = clamp(fwidth(along) * 0.4, 0.01, 0.3);
    float opening = (1.0 - smoothstep(0.24 - soft, 0.24 + soft, inside.x)) * (1.0 - smoothstep(0.2 - soft, 0.2 + soft, inside.y))
      * (1.0 - smoothstep(0.3, 0.7, abs(facing.y))) * step(0.22, worldHash(floor(cell)));
    float stain = worldNoise(vec2(along * 1.4, vWorld.y * 0.2));
    float damp = 1.0 - smoothstep(0.0, 1.2, rise);
    diffuseColor.rgb *= (0.68 + stain * 0.22) * (1.0 - damp * 0.45);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.065, 0.075) * (0.7 + worldHash(floor(cell) + 9.0)), opening);
  `;
  const faded = 'diffuseColor.rgb *= mix(0.32, 1.0, smoothstep(0.3, 0.52, worldNoise(vWorld.xz * 3.1) * 0.55 + worldNoise(vWorld.xz * 17.0) * 0.45));';
  const layered = (step) => ({ polygonOffset: true, polygonOffsetFactor: -step, polygonOffsetUnits: -step * 4 });
  const [sheet, pavers] = [sheetTexture(), paverTexture()];
  const [sheetNormal, paverNormal] = [normalMapFromCanvas(sheet.image, 4.0), normalMapFromCanvas(pavers.image, 5.0)];
  const materials = {
    facade: shadeByWorld(new THREE.MeshStandardMaterial({ roughness: 0.85 }), paintedWindows, { look: ['windows'], ...ON_WALLS, relief: 'float relief = 0.0; roughnessFactor = mix(roughnessFactor, 0.1, opening);' }),
    plaster: weatheredPlaster,
    oldWall,
    concrete,
    glass: reflectiveGlass(new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0, envMapIntensity: 2.2 })),
    paint: new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1 }),
    metal: new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.55 }),
    tile: new THREE.MeshStandardMaterial({
      map: photoColor('rooftile'),
      normalMap: photoBumps('rooftile'),
      normalScale: new THREE.Vector2(1.25, 1.25),
      bumpMap: photoDepth('rooftile'),
      ...cavityMap('rooftile'),
      bumpScale: 0.04,
      color: new THREE.Color(2.3, 3, 4),
      roughness: 0.86,
      side: THREE.DoubleSide,
    }),
    sheet: new THREE.MeshStandardMaterial({
      map: sheet,
      normalMap: sheetNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      bumpMap: sheet,
      bumpScale: 0.03,
      roughness: 0.5,
      metalness: 0.25,
      side: THREE.DoubleSide,
    }),
    asphalt: shadeByWorld(new THREE.MeshStandardMaterial({ color: 0x86847f, roughness: 0.95, ...layered(2) }), worn('-1.0'), { look: ['worn', false], relief: aggregate, photo: 'asphalt', bump: 1.6, wettable: true }),
    freshAsphalt: shadeByWorld(new THREE.MeshStandardMaterial({ color: 0x6b6a67, roughness: 0.95, ...layered(4) }), worn('-1.0'), { look: ['worn', false], relief: aggregate, photo: 'asphalt', bump: 1.6, wettable: true }),
    paver: shadeByWorld(new THREE.MeshStandardMaterial({
      map: pavers,
      normalMap: paverNormal,
      normalScale: new THREE.Vector2(1.3, 1.3),
      bumpMap: pavers,
      bumpScale: 0.035,
      roughness: 0.92,
      ...layered(2),
    }), `diffuseColor.rgb *= 0.8 + worldNoise(vWorld.xz * 0.5) * 0.35;`, { look: ['paver'] }),
    lane: shadeByWorld(new THREE.MeshStandardMaterial({ color: 0x86847f, roughness: 0.95, ...layered(2) }), worn('vSpan.x'), { look: ['worn', true], relief: aggregate, photo: 'asphalt', bump: 1.6, wettable: true }),
    shoulder: shadeByWorld(new THREE.MeshStandardMaterial({ roughness: 1, ...layered(1) }), ragged, { look: ['ragged'], declarations: SOIL, relief: GROUND_RELIEF, photo: 'laterite', bump: 1.35 }),
    dirt: shadeByWorld(new THREE.MeshStandardMaterial({ roughness: 1, ...layered(1) }), 'diffuseColor.rgb = soilAt(vWorld.xz) * clumpsAt(vWorld.xz);', { look: ['dirt'], declarations: SOIL, relief: GROUND_RELIEF, photo: 'laterite', bump: 1.35 }),
    verge: shadeByWorld(new THREE.MeshStandardMaterial({ roughness: 1, transparent: true, depthWrite: false, ...KEEP_SHARE_BELOW, ...layered(3) }), verge, { look: ['verge'], declarations: SOIL, photo: 'laterite', useNormal: false }),
    gravel: shadeByWorld(new THREE.MeshStandardMaterial({
      color: 0x8b8279,
      normalMap: photoBumps('gravel'),
      normalScale: new THREE.Vector2(1.35, 1.35),
      bumpMap: photoDepth('gravel'),
      ...cavityMap('gravel'),
      bumpScale: 0.04,
      roughness: 1,
      ...layered(1),
    }), `
      diffuseColor.rgb *= 0.4 + worldNoise(vWorld.xz * 26.0) * 0.6 + worldNoise(vWorld.xz * 11.0) * 0.3 + worldNoise(vWorld.xz * 0.4) * 0.2;`, { look: ['gravel'] }),
    lampGlow: new THREE.MeshBasicMaterial({ color: 0xe5e7eb }),
    rail: new THREE.MeshStandardMaterial({ color: 0x7a6455, roughness: 0.5, metalness: 0.6 }),
    marking: shadeByWorld(new THREE.MeshStandardMaterial({ color: 0xd8d5ca, roughness: 0.8, ...layered(4) }), faded, { look: ['faded'], wettable: true }),
  };
  materials.roofs = Object.fromEntries(['tile', 'sheet'].map((kind) => {
    const roof = materials[kind].clone();
    roof.vertexColors = true;
    return [kind, roof];
  }));
  return materials;
}

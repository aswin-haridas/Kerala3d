import * as THREE from 'three';
import { createSatelliteMap } from '../satellite.js';
import { heightsReady, landHeight, sample } from './mountains.js';
import { inMountains, REGION } from './region.js';

const CHUNK = 32;
const VIEW = 8; // chunks each way
const NEAR_CELLS = 128; // 25 cm, fine enough to show ruts
const FAR_CELLS = 16;
const NEAR_IN = 56;
const NEAR_OUT = 72;
const SKIRT = 1.2; // hides cracks between fine and coarse chunks
const HILL_PATCH = 60;
const HILL_VIEW = 9000;
const PHOTO_METRES = 16; // satellite metres per pixel
const PHOTO_REFRESH_MS = 700;

function gridIndex(cells) {
  const row = cells + 3;
  const index = [];
  for (let j = 0; j < row - 1; j++) {
    for (let i = 0; i < row - 1; i++) {
      const a = j * row + i;
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  return new THREE.BufferAttribute(new Uint16Array(index), 1);
}

function grainTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  const image = context.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const shade = 175 + Math.random() * 80;
    image.data.set([shade, shade, shade, 255], i * 4);
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

const VERTEX = `
  vWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
  vZone = zone;
  #ifdef DISTANT_HILLS
    // Detailed ground covers the area around the car, so the coarse hills duck under it.
    if (distance(vWorldXZ, uDetailCentre) < ${(CHUNK * (VIEW - 1.6)).toFixed(1)}) transformed.y -= 60.0;
  #endif`;
const COLOUR = `
  vec2 photoUv = (vWorldXZ - uPhotoBox.xy) / uPhotoBox.zw;
  vec3 hill = texture2D(uPhoto, photoUv).rgb * vec3(1.5, 1.6, 1.25);
  float grain = texture2D(uGrain, vUv).r * texture2D(uGrain, vUv * 0.125).r * 1.4;
  hill = mix(hill, vec3(0.30, 0.135, 0.055), vZone.y);
  hill = mix(hill, vec3(0.045, 0.022, 0.011), vZone.z);
  hill = mix(hill, vec3(0.055, 0.057, 0.06), vZone.x);
  diffuseColor.rgb *= hill * grain;`;

export function createMountainGround(scene) {
  const grain = grainTexture();
  const { x0, z0, step, columns, rows } = REGION;
  const width = (columns - 1) * step;
  const depth = (rows - 1) * step;
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width / PHOTO_METRES);
  canvas.height = Math.round(depth / PHOTO_METRES);
  const context = canvas.getContext('2d');
  context.fillStyle = '#4d6236'; // until, or in case, the satellite pictures do not arrive
  context.fillRect(0, 0, canvas.width, canvas.height);
  const photo = new THREE.CanvasTexture(canvas);
  photo.colorSpace = THREE.SRGBColorSpace;
  photo.flipY = false;
  photo.anisotropy = 4;
  let photoStale = true;
  let photoDue = 0;
  const drawPhoto = createSatelliteMap(() => { photoStale = true; });
  function refreshPhoto() {
    if (!photoStale || performance.now() < photoDue) return;
    photoStale = false;
    photoDue = performance.now() + PHOTO_REFRESH_MS;
    drawPhoto(context, { x0, x1: x0 + width, z0, z1: z0 + depth, metresPerPixel: PHOTO_METRES });
    photo.needsUpdate = true;
  }

  const uniforms = {
    uPhoto: { value: photo },
    uGrain: { value: grain },
    uPhotoBox: { value: new THREE.Vector4(x0, z0, width, depth) },
    uDetailCentre: { value: new THREE.Vector2(Infinity, Infinity) },
  };
  function groundMaterial(options = {}) {
    const material = new THREE.MeshStandardMaterial({ roughness: 1, ...options });
    material.defines = { ...material.defines, USE_UV: '' };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 zone;\nvarying vec3 vZone;\nvarying vec2 vWorldXZ;\nuniform vec2 uDetailCentre;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vZone;\nvarying vec2 vWorldXZ;\nuniform sampler2D uPhoto;\nuniform sampler2D uGrain;\nuniform vec4 uPhotoBox;')
        .replace('#include <color_fragment>', `#include <color_fragment>\n${COLOUR}`)
        // Mud is wet, so it is shinier than the rest.
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.95, 0.45, vZone.z);');
    };
    return material;
  }
  const material = groundMaterial({ bumpMap: grain, bumpScale: 0.6 });
  const distantMaterial = groundMaterial();
  distantMaterial.defines.DISTANT_HILLS = '';

  const hills = [];
  function buildHills() {
    const normal = new THREE.Vector3();
    for (let row = 0; row < rows - 1; row += HILL_PATCH) {
      for (let column = 0; column < columns - 1; column += HILL_PATCH) {
        const across = Math.min(HILL_PATCH, columns - 1 - column) + 1;
        const down = Math.min(HILL_PATCH, rows - 1 - row) + 1;
        const [left, top] = [x0 + column * step, z0 + row * step];
        const [positions, normals, uvs, index] = [[], [], [], []];
        for (let j = 0; j < down; j++) {
          for (let i = 0; i < across; i++) {
            const [x, z] = [left + i * step, top + j * step];
            positions.push(i * step, landHeight(x, z), j * step);
            normal.set(landHeight(x - step, z) - landHeight(x + step, z), 2 * step, landHeight(x, z - step) - landHeight(x, z + step)).normalize();
            normals.push(normal.x, normal.y, normal.z);
            uvs.push((i * step) / 4, (j * step) / 4);
            if (!i || !j) continue;
            const corner = j * across + i;
            index.push(corner - across - 1, corner - 1, corner - across, corner - 1, corner, corner - across);
          }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setIndex(index);
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setAttribute('zone', new THREE.BufferAttribute(new Float32Array(positions.length), 3));
        const mesh = new THREE.Mesh(geometry, distantMaterial);
        mesh.position.set(left, 0, top);
        group.add(mesh);
        hills.push(mesh);
      }
    }
  }

  const indices = { [NEAR_CELLS]: gridIndex(NEAR_CELLS), [FAR_CELLS]: gridIndex(FAR_CELLS) };
  const chunks = new Map();
  const here = {};

  function build(cx, cz, cells) {
    const row = cells + 3;
    const cell = CHUNK / cells;
    const heights = new Float32Array(row * row);
    const positions = new Float32Array(row * row * 3);
    const normals = new Float32Array(row * row * 3);
    const zones = new Float32Array(row * row * 3);
    const uvs = new Float32Array(row * row * 2);

    for (let j = 0, k = 0; j < row; j++) {
      for (let i = 0; i < row; i++, k++) {
        sample(cx * CHUNK + (i - 1) * cell, cz * CHUNK + (j - 1) * cell, here);
        heights[k] = here.height;
        zones.set([here.asphalt, here.trail, here.mud], k * 3);
      }
    }

    const normal = new THREE.Vector3();
    for (let j = 0, k = 0; j < row; j++) {
      for (let i = 0; i < row; i++, k++) {
        // The outer ring is folded under the edge as a skirt.
        const gi = Math.min(cells + 1, Math.max(1, i));
        const gj = Math.min(cells + 1, Math.max(1, j));
        const g = gj * row + gi;
        const x = (gi - 1) * cell;
        const z = (gj - 1) * cell;
        positions.set([x, heights[g] - (g === k ? 0 : SKIRT), z], k * 3);
        normal.set(heights[g - 1] - heights[g + 1], 2 * cell, heights[g - row] - heights[g + row]).normalize().toArray(normals, k * 3);
        uvs.set([x / 4, z / 4], k * 2);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(indices[cells]);
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('zone', new THREE.BufferAttribute(zones, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(cx * CHUNK, 0, cz * CHUNK);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function drop(mesh) {
    group.remove(mesh);
    mesh.geometry.dispose();
  }

  function clear() {
    for (const chunk of chunks.values()) {
      drop(chunk.far);
      if (chunk.near) drop(chunk.near);
    }
    chunks.clear();
    uniforms.uDetailCentre.value.set(Infinity, Infinity);
  }

  function showDetail(x, z) {
    const px = Math.floor(x / CHUNK);
    const pz = Math.floor(z / CHUNK);
    for (const [key, chunk] of chunks) {
      if (Math.max(Math.abs(chunk.cx - px), Math.abs(chunk.cz - pz)) <= VIEW + 1) continue;
      drop(chunk.far);
      if (chunk.near) drop(chunk.near);
      chunks.delete(key);
    }

    const wanted = [];
    for (let cz = pz - VIEW; cz <= pz + VIEW; cz++) {
      for (let cx = px - VIEW; cx <= px + VIEW; cx++) {
        const key = `${cx},${cz}`;
        if (!chunks.has(key)) chunks.set(key, { cx, cz, far: build(cx, cz, FAR_CELLS), near: null });
        const chunk = chunks.get(key);
        const distance = Math.hypot((cx + 0.5) * CHUNK - x, (cz + 0.5) * CHUNK - z);
        if (chunk.near && distance > NEAR_OUT) {
          drop(chunk.near);
          chunk.near = null;
          chunk.far.visible = true;
        } else if (!chunk.near && distance < NEAR_IN) wanted.push({ chunk, distance });
      }
    }
    const next = wanted.sort((a, b) => a.distance - b.distance)[0]?.chunk; // one a frame keeps driving smooth
    if (next) {
      next.near = build(next.cx, next.cz, NEAR_CELLS);
      next.far.visible = false;
    }
    uniforms.uDetailCentre.value.set(x, z);
  }

  return (x, z) => {
    group.visible = heightsReady() && inMountains(x, z, HILL_VIEW);
    if (!group.visible) {
      if (chunks.size) clear();
      return;
    }
    if (!hills.length) buildHills();
    refreshPhoto();
    if (inMountains(x, z)) showDetail(x, z);
    else if (chunks.size) clear();
  };
}

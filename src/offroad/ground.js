import * as THREE from 'three';
import { createSatelliteMap } from '../world/satellite.js';
import { view } from '../render/viewDistance.js';
import { wildSurface } from '../zones/wildGround.js';
import { heightsReady, landHeight, roadPieces, roadsChanged, sample } from './mountains.js';
import { createMountainPlants } from './plants.js';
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
const ROAD_MAP_PIXELS = 2048;
const ROAD_MAP_METRES = 5120; // roads drawn on hillsides beyond the detailed ground
const ROAD_MAP_MOVE = 700;

const LOOKUPS = `
  uniform sampler2D uPhoto;
  uniform vec4 uPhotoBox;
  uniform vec2 uDetailCentre;
  uniform sampler2D uRoads;
  uniform vec3 uRoadBox;
`;
const DETAIL_RADIUS = CHUNK * (VIEW - 1.6);
const DUCK = `
  #ifdef DISTANT_HILLS
    // Detailed ground covers the area around the car, so the coarse hills duck under it.
    if (distance(vWildXZ, uDetailCentre) < ${DETAIL_RADIUS.toFixed(1)}) transformed.y -= 60.0;
  #endif`;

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

export function createMountainGround(scene, species, surroundings) {
  const { x0, z0, step, columns, rows } = REGION;
  const width = (columns - 1) * step;
  const depth = (rows - 1) * step;
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);
  const plants = createMountainPlants(group, species, surroundings);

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

  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = roadCanvas.height = ROAD_MAP_PIXELS;
  const roadContext = roadCanvas.getContext('2d');
  const roadMap = new THREE.CanvasTexture(roadCanvas);
  roadMap.flipY = false;
  roadMap.anisotropy = 4;
  const roadBox = new THREE.Vector3(Infinity, Infinity, ROAD_MAP_METRES);
  let roadsDrawn = -1;
  let roadsDue = 0;
  function refreshRoads(x, z) {
    const half = ROAD_MAP_METRES / 2;
    const moved = !(Math.hypot(x - half - roadBox.x, z - half - roadBox.y) < ROAD_MAP_MOVE);
    if ((!moved && roadsDrawn === roadsChanged()) || performance.now() < roadsDue) return;
    roadsDrawn = roadsChanged();
    roadsDue = performance.now() + PHOTO_REFRESH_MS;
    roadBox.set(x - half, z - half, ROAD_MAP_METRES);
    const scale = ROAD_MAP_PIXELS / ROAD_MAP_METRES;
    roadContext.setTransform(1, 0, 0, 1, 0, 0);
    roadContext.fillStyle = '#000';
    roadContext.fillRect(0, 0, ROAD_MAP_PIXELS, ROAD_MAP_PIXELS);
    roadContext.setTransform(scale, 0, 0, scale, -roadBox.x * scale, -roadBox.y * scale);
    roadContext.lineCap = 'round';
    for (const { ax, az, dx, dz, half: halfWidth, unpaved } of roadPieces()) {
      roadContext.strokeStyle = unpaved ? '#0f0' : '#f00';
      roadContext.lineWidth = halfWidth * 2 + 1;
      roadContext.beginPath();
      roadContext.moveTo(ax, az);
      roadContext.lineTo(ax + dx, az + dz);
      roadContext.stroke();
    }
    roadMap.needsUpdate = true;
  }

  const uniforms = {
    uPhoto: { value: photo },
    uPhotoBox: { value: new THREE.Vector4(x0, z0, width, depth) },
    uDetailCentre: { value: new THREE.Vector2(Infinity, Infinity) },
    uRoads: { value: roadMap },
    uRoadBox: { value: roadBox },
  };
  const surface = {
    photo: 'texture2D(uPhoto, (vWildXZ - uPhotoBox.xy) / uPhotoBox.zw).rgb', uniforms, declarations: LOOKUPS, vertex: DUCK, zones: true, maps: { photo: { map: photo, box: uniforms.uPhotoBox } },
  };
  const distantSurface = {
    ...surface,
    maps: { ...surface.maps, roads: { map: roadMap, box: uniforms.uRoadBox }, detail: { centre: uniforms.uDetailCentre, radius: DETAIL_RADIUS } },
  };
  const material = wildSurface(new THREE.MeshStandardMaterial(), surface);
  const distantMaterial = wildSurface(new THREE.MeshStandardMaterial(), distantSurface);
  if (distantMaterial.defines) distantMaterial.defines.DISTANT_HILLS = '';

  const hills = [];
  function buildHills() {
    const normal = new THREE.Vector3();
    for (let row = 0; row < rows - 1; row += HILL_PATCH) {
      for (let column = 0; column < columns - 1; column += HILL_PATCH) {
        const across = Math.min(HILL_PATCH, columns - 1 - column) + 1;
        const down = Math.min(HILL_PATCH, rows - 1 - row) + 1;
        const [left, top] = [x0 + column * step, z0 + row * step];
        const [positions, normals, index] = [[], [], []];
        for (let j = 0; j < down; j++) {
          for (let i = 0; i < across; i++) {
            const [x, z] = [left + i * step, top + j * step];
            positions.push(i * step, landHeight(x, z), j * step);
            normal.set(landHeight(x - step, z) - landHeight(x + step, z), 2 * step, landHeight(x, z - step) - landHeight(x, z + step)).normalize();
            normals.push(normal.x, normal.y, normal.z);
            if (!i || !j) continue;
            const corner = j * across + i;
            index.push(corner - across - 1, corner - 1, corner - across, corner - 1, corner, corner - across);
          }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setIndex(index);
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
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
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(indices[cells]);
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('zone', new THREE.BufferAttribute(zones, 3));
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

  const CHUNK_BEHIND_MARGIN = 60;
  function showDetail(x, z, camera = null) {
    const px = Math.floor(x / CHUNK);
    const pz = Math.floor(z / CHUNK);
    for (const [key, chunk] of chunks) {
      if (Math.max(Math.abs(chunk.cx - px), Math.abs(chunk.cz - pz)) <= VIEW + 1) continue;
      drop(chunk.far);
      if (chunk.near) drop(chunk.near);
      chunks.delete(key);
    }

    let cullBehind = false;
    let camX = 0;
    let camZ = 0;
    let fx = 0;
    let fz = 0;
    if (camera) {
      const e = camera.matrixWorld.elements;
      const rx = -e[8];
      const rz = -e[10];
      const len = Math.sqrt(rx * rx + rz * rz);
      if (len >= 0.25) {
        cullBehind = true;
        camX = camera.position.x;
        camZ = camera.position.z;
        fx = rx / len;
        fz = rz / len;
      }
    }

    let next = null;
    let bestDist = Infinity;
    for (let cz = pz - VIEW; cz <= pz + VIEW; cz++) {
      for (let cx = px - VIEW; cx <= px + VIEW; cx++) {
        const key = `${cx},${cz}`;
        let chunk = chunks.get(key);
        if (!chunk) {
          chunk = { cx, cz, far: build(cx, cz, FAR_CELLS), near: null };
          chunks.set(key, chunk);
        }
        const midX = (cx + 0.5) * CHUNK;
        const midZ = (cz + 0.5) * CHUNK;
        const dx = midX - x;
        const dz = midZ - z;
        const distance = Math.sqrt(dx * dx + dz * dz);
        if (chunk.near && distance > NEAR_OUT) {
          drop(chunk.near);
          chunk.near = null;
        } else if (!chunk.near && distance < NEAR_IN && distance < bestDist) {
          bestDist = distance;
          next = chunk;
        }
        const inView = !cullBehind || (midX - camX) * fx + (midZ - camZ) * fz > -CHUNK_BEHIND_MARGIN;
        chunk.far.visible = inView && !chunk.near;
        if (chunk.near) chunk.near.visible = inView;
      }
    }
    if (next) {
      next.near = build(next.cx, next.cz, NEAR_CELLS);
      next.far.visible = false;
      if (cullBehind) {
        const midX = (next.cx + 0.5) * CHUNK;
        const midZ = (next.cz + 0.5) * CHUNK;
        next.near.visible = (midX - camX) * fx + (midZ - camZ) * fz > -CHUNK_BEHIND_MARGIN;
      }
    }
    uniforms.uDetailCentre.value.set(x, z);
  }

  function update(x, z, camera = null) {
    group.visible = heightsReady() && inMountains(x, z, Math.max(HILL_VIEW, view.far));
    if (!group.visible) {
      if (chunks.size) clear();
      plants.clear();
      return;
    }
    if (!hills.length) buildHills();
    refreshPhoto();
    refreshRoads(x, z);
    plants.update(x, z, camera);
    if (inMountains(x, z)) showDetail(x, z, camera);
    else if (chunks.size) clear();
  }
  return { update, near: plants.near };
}

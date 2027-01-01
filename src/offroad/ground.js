import * as THREE from 'three';
import { createSatelliteMap } from '../world/satellite.js';
import { view } from '../render/viewDistance.js';
import { wildSurface } from '../zones/wildGround.js';
import { hasTrack, heightsReady, landHeight, loadedRoads, roadsChanged, sample, sandAt } from './mountains.js';
import { createMountainPlants } from './plants.js';
import { inFlats, onHills, squareAt, hasHeights } from './region.js';
import { createSea } from './sea.js';

const CHUNK = 32;
const VIEW = 8; // chunks each way
const NEAR_CELLS = 128; // 25 cm, fine enough to show ruts
const PLAIN_CELLS = 32; // where there are no ruts
const FAR_CELLS = 16;
const NEAR_IN = 56;
const NEAR_OUT = 72;
const JUMPED = 200; // metres in one frame, so everything around is new
const SKIRT = 1.2; // hides cracks between fine and coarse chunks
const UNDER_TARMAC = 0.25; // the ground is drawn this much lower beneath a road, so it never shows through
const BUILD_MS = 2; // a frame, for ground that comes into reach while driving
const HILL_STEP = 50;
const HILL_CELLS = 64;
const HILL_PATCH = HILL_STEP * HILL_CELLS;
const PHOTO_PIXELS = 2048;
const PHOTO_SPARE = 3500; // metres of satellite picture kept beyond the view
const SHARPEST_PHOTO = 8; // metres per pixel
const PHOTO_REFRESH_MS = 700;
const ROADS_REFRESH_MS = 1500;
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
/** Around the car the ground is exact. Beyond it the hills are coarse, with roads painted on. */
export const DETAIL = { centre: { value: new THREE.Vector2(Infinity, Infinity) }, radius: DETAIL_RADIUS };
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
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);
  const plants = createMountainPlants(group, species, surroundings);
  const sea = createSea(group, surroundings.uTime);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PHOTO_PIXELS;
  const context = canvas.getContext('2d');
  const photo = new THREE.CanvasTexture(canvas);
  photo.colorSpace = THREE.SRGBColorSpace;
  photo.flipY = false;
  photo.anisotropy = 4;
  const photoBox = new THREE.Vector4(Infinity, Infinity, 1, 1);
  let photoStale = true;
  let photoDue = 0;
  const drawPhoto = createSatelliteMap(() => { photoStale = true; });
  function refreshPhoto(x, z) {
    const metresPerPixel = Math.max(SHARPEST_PHOTO, ((view.far + PHOTO_SPARE) * 2) / PHOTO_PIXELS);
    const span = PHOTO_PIXELS * metresPerPixel;
    const moved = photoBox.z !== span || Math.max(Math.abs(x - photoBox.x - span / 2), Math.abs(z - photoBox.y - span / 2)) > PHOTO_SPARE * 0.8;
    if (!moved && (!photoStale || performance.now() < photoDue)) return;
    photoStale = false;
    photoDue = performance.now() + PHOTO_REFRESH_MS;
    if (moved) {
      photoBox.set(x - span / 2, z - span / 2, span, span);
      context.fillStyle = '#4d6236'; // until, or in case, the satellite pictures do not arrive
      context.fillRect(0, 0, PHOTO_PIXELS, PHOTO_PIXELS);
    }
    drawPhoto(context, { x0: photoBox.x, x1: photoBox.x + span, z0: photoBox.y, z1: photoBox.y + span, metresPerPixel });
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
    if (!moved && (roadsDrawn === roadsChanged() || performance.now() < roadsDue)) return;
    roadsDrawn = roadsChanged();
    roadsDue = performance.now() + ROADS_REFRESH_MS;
    roadBox.set(x - half, z - half, ROAD_MAP_METRES);
    const scale = ROAD_MAP_PIXELS / ROAD_MAP_METRES;
    roadContext.setTransform(1, 0, 0, 1, 0, 0);
    roadContext.fillStyle = '#000';
    roadContext.fillRect(0, 0, ROAD_MAP_PIXELS, ROAD_MAP_PIXELS);
    roadContext.setTransform(scale, 0, 0, scale, -roadBox.x * scale, -roadBox.y * scale);
    roadContext.lineCap = 'round';
    for (const road of loadedRoads()) {
      const [{ ax, az, half: halfWidth, unpaved }, end] = [road[0], road.at(-1)];
      roadContext.strokeStyle = unpaved ? '#0f0' : '#f00';
      roadContext.lineWidth = halfWidth * 2 + 1;
      roadContext.beginPath();
      roadContext.moveTo(ax, az);
      roadContext.lineTo(end.ax + end.dx, end.az + end.dz);
      roadContext.stroke();
    }
    roadMap.needsUpdate = true;
  }

  const uniforms = {
    uPhoto: { value: photo },
    uPhotoBox: { value: photoBox },
    uDetailCentre: DETAIL.centre,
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

  const hills = new Map();
  function buildHill(column, row) {
    const [left, top] = [column * HILL_PATCH, row * HILL_PATCH];
    const across = HILL_CELLS + 1;
    const wide = across + 2;
    // One height more on every side, to light the edges like the neighbouring patch.
    const heights = Array.from({ length: wide * wide }, (_, k) => landHeight(left + ((k % wide) - 1) * HILL_STEP, top + (Math.floor(k / wide) - 1) * HILL_STEP));
    const normal = new THREE.Vector3();
    const [positions, normals, zones, index] = [[], [], [], []];
    for (let j = 0; j < across; j++) {
      for (let i = 0; i < across; i++) {
        const k = (j + 1) * wide + i + 1;
        const [x, z] = [left + i * HILL_STEP, top + j * HILL_STEP];
        positions.push(i * HILL_STEP, heights[k], j * HILL_STEP);
        normal.set(heights[k - 1] - heights[k + 1], 2 * HILL_STEP, heights[k - wide] - heights[k + wide]).normalize();
        normals.push(normal.x, normal.y, normal.z);
        zones.push(0, 0, 0, sandAt(x, z));
        if (!i || !j || inFlats(x - HILL_STEP / 2, z - HILL_STEP / 2)) continue;
        const corner = j * across + i;
        index.push(corner - across - 1, corner - 1, corner - across, corner - 1, corner, corner - across);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(index);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('zone', new THREE.Float32BufferAttribute(zones, 4));
    const mesh = new THREE.Mesh(geometry, distantMaterial);
    mesh.position.set(left, 0, top);
    group.add(mesh);
    return mesh;
  }

  function showHills(x, z) {
    const reach = view.far + HILL_PATCH / 2;
    const distanceTo = (column, row) => Math.hypot((column + 0.5) * HILL_PATCH - x, (row + 0.5) * HILL_PATCH - z);
    for (const [key, { mesh, column, row }] of hills) {
      if (distanceTo(column, row) < reach + HILL_PATCH) continue;
      if (mesh) drop(mesh);
      hills.delete(key);
    }
    const missing = [];
    for (let column = Math.floor((x - reach) / HILL_PATCH); column <= (x + reach) / HILL_PATCH; column++) {
      for (let row = Math.floor((z - reach) / HILL_PATCH); row <= (z + reach) / HILL_PATCH; row++) {
        const distance = distanceTo(column, row);
        if (distance > reach || hills.has(`${column},${row}`)) continue;
        const middle = [(column + 0.5) * HILL_PATCH, (row + 0.5) * HILL_PATCH];
        // The neighbours' heights are needed too, for the edges.
        if (heightsReady(...middle, HILL_PATCH / 2 + HILL_STEP)) missing.push({ column, row, distance, there: hasHeights(squareAt(...middle)) });
      }
    }
    missing.sort((a, b) => a.distance - b.distance);
    const deadline = performance.now() + BUILD_MS;
    for (const { column, row, there } of missing) {
      hills.set(`${column},${row}`, { column, row, mesh: there && buildHill(column, row) });
      if (performance.now() > deadline) break;
    }
  }

  const indices = Object.fromEntries([NEAR_CELLS, PLAIN_CELLS, FAR_CELLS].map((cells) => [cells, gridIndex(cells)]));
  const chunks = new Map();
  let [lastX, lastZ] = [Infinity, Infinity];
  const here = {};

  function build(cx, cz, cells) {
    const row = cells + 3;
    const cell = CHUNK / cells;
    const heights = new Float32Array(row * row);
    const positions = new Float32Array(row * row * 3);
    const normals = new Float32Array(row * row * 3);
    const zones = new Float32Array(row * row * 4);

    for (let j = 0, k = 0; j < row; j++) {
      for (let i = 0; i < row; i++, k++) {
        sample(cx * CHUNK + (i - 1) * cell, cz * CHUNK + (j - 1) * cell, here);
        heights[k] = here.height - UNDER_TARMAC * here.asphalt;
        zones[k * 4] = here.asphalt;
        zones[k * 4 + 1] = here.trail;
        zones[k * 4 + 2] = here.mud;
        zones[k * 4 + 3] = here.sand;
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
    geometry.setAttribute('zone', new THREE.BufferAttribute(zones, 4));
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

  function dropChunk({ far, near }) {
    if (far) drop(far);
    if (near) drop(near);
  }

  function clear() {
    for (const chunk of chunks.values()) {
      dropChunk(chunk);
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
      dropChunk(chunk);
      chunks.delete(key);
    }

    let cullBehind = false;
    let camX = 0;
    let camZ = 0;
    let fx = 0;
    let fz = 0;
    if (camera && !view.behind) {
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

    const arriving = !chunks.size;
    const missing = [];
    const wanted = [];
    for (let cz = pz - VIEW; cz <= pz + VIEW; cz++) {
      for (let cx = px - VIEW; cx <= px + VIEW; cx++) {
        const chunk = chunks.get(`${cx},${cz}`);
        const distance = Math.hypot((cx + 0.5) * CHUNK - x, (cz + 0.5) * CHUNK - z);
        if (!chunk) missing.push({ cx, cz, distance });
        else if (chunk.near && distance > NEAR_OUT) {
          drop(chunk.near);
          chunk.near = null;
        } else if (chunk.far && !chunk.near && distance < NEAR_IN) wanted.push({ chunk, distance });
        if (!chunk?.far) continue;
        const inView = !cullBehind || ((cx + 0.5) * CHUNK - camX) * fx + ((cz + 0.5) * CHUNK - camZ) * fz > -CHUNK_BEHIND_MARGIN;
        chunk.far.visible = inView && !chunk.near;
        if (chunk.near) chunk.near.visible = inView;
      }
    }
    missing.sort((a, b) => a.distance - b.distance);
    const deadline = performance.now() + BUILD_MS;
    for (const { cx, cz } of missing) {
      const there = [0, 1].some((dx) => [0, 1].some((dz) => onHills((cx + dx) * CHUNK, (cz + dz) * CHUNK)));
      chunks.set(`${cx},${cz}`, { cx, cz, far: there && build(cx, cz, FAR_CELLS), near: null });
      if (!arriving && performance.now() > deadline) break;
    }
    const next = wanted.sort((a, b) => a.distance - b.distance)[0]?.chunk; // one a frame keeps driving smooth
    if (next) {
      next.near = build(next.cx, next.cz, hasTrack(next.cx * CHUNK, next.cz * CHUNK, CHUNK) ? NEAR_CELLS : PLAIN_CELLS);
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
    if (Math.hypot(x - lastX, z - lastZ) > JUMPED) clear();
    [lastX, lastZ] = [x, z];
    group.visible = heightsReady(x, z, CHUNK * (VIEW + 1));
    if (!group.visible) {
      clear();
      return;
    }
    refreshPhoto(x, z);
    refreshRoads(x, z);
    showHills(x, z);
    sea.update(x, z);
    plants.update(x, z, camera);
    showDetail(x, z, camera);
  }
  return { update, near: plants.near };
}

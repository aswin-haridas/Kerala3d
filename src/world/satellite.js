import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLATS } from '../offroad/region.js';
import { view } from '../render/viewDistance.js';
import { createTileStore, tileUrl } from './tileStore.js';
import { wildSurface } from '../zones/wildGround.js';

const SHARPEST = 14;
const COARSEST = 5;
const ORIGIN = { lat: 10.0795, lon: 76.342, x: 176.77, z: -49.49 };
const METRES_PER_LAT = 110600;
const METRES_PER_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const GROUND_LEVEL = -0.06;
const UNDERLAP = 60; // the hills are level this far around a hand-built place

export const longitudeAt = (x) => ORIGIN.lon + (x - ORIGIN.x) / METRES_PER_LON;
export const latitudeAt = (z) => ORIGIN.lat - (z - ORIGIN.z) / METRES_PER_LAT;

export function tileAt(x, z, zoom) {
  const count = 2 ** zoom;
  const latitude = (latitudeAt(z) * Math.PI) / 180;
  return [
    Math.floor(((longitudeAt(x) + 180) / 360) * count),
    Math.floor(((1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2) * count),
  ];
}

export function tileBounds(column, row, zoom) {
  const count = 2 ** zoom;
  const worldX = (c) => ORIGIN.x + ((c / count) * 360 - 180 - ORIGIN.lon) * METRES_PER_LON;
  const worldZ = (r) => {
    const latitude = (Math.atan(Math.sinh(Math.PI * (1 - (2 * r) / count))) * 180) / Math.PI;
    return ORIGIN.z + (ORIGIN.lat - latitude) * METRES_PER_LAT;
  };
  return { x0: worldX(column), x1: worldX(column + 1), z0: worldZ(row), z1: worldZ(row + 1) };
}

export const mercatorZoom = (metresPerPixel) => Math.log2((360 * METRES_PER_LON) / 256 / metresPerPixel);

export const zoomFor = (metresPerPixel) => (
  Math.min(SHARPEST, Math.max(COARSEST, Math.round(mercatorZoom(metresPerPixel))))
);

const store = createTileStore();

function tilesIn(view, zoom) {
  const [firstColumn, firstRow] = tileAt(view.x0, view.z0, zoom);
  const [lastColumn, lastRow] = tileAt(view.x1, view.z1, zoom);
  const [middleColumn, middleRow] = [(firstColumn + lastColumn) / 2, (firstRow + lastRow) / 2];
  const tiles = [];
  for (let column = firstColumn; column <= lastColumn; column++) for (let row = firstRow; row <= lastRow; row++) tiles.push([column, row, zoom]);
  return tiles.sort((a, b) => Math.hypot(a[0] - middleColumn, a[1] - middleRow) - Math.hypot(b[0] - middleColumn, b[1] - middleRow));
}

/** The sharpest loaded picture that covers a tile, and which part of it does. */
export function bestPicture(get, column, row, zoom) {
  for (let up = 0; zoom - up >= COARSEST; up++) {
    const picture = get(column >> up, row >> up, zoom - up);
    if (picture) return { picture, share: 1 / 2 ** up, left: (column % 2 ** up) / 2 ** up, top: (row % 2 ** up) / 2 ** up };
  }
  return null;
}

export function createSatelliteMap(onChange) {
  let lastWanted = '';
  return (ctx, view) => {
    const zoom = zoomFor(view.metresPerPixel);
    const tiles = tilesIn(view, zoom);
    let loaded = 0;
    let pending = 0;
    for (const [column, row] of tiles) {
      const best = bestPicture(store.get, column, row, zoom);
      if (best?.share !== 1 && !store.hasFailed(column, row, zoom)) pending++;
      if (!best) continue;
      loaded++;
      const { picture, share, left, top } = best;
      const { x0, x1, z0, z1 } = tileBounds(column, row, zoom);
      const [x, y] = [Math.floor((x0 - view.x0) / view.metresPerPixel), Math.floor((z0 - view.z0) / view.metresPerPixel)];
      const [right, bottom] = [Math.ceil((x1 - view.x0) / view.metresPerPixel), Math.ceil((z1 - view.z0) / view.metresPerPixel)];
      const { width, height } = picture;
      ctx.drawImage(picture, left * width, top * height, share * width, share * height, x, y, right - x, bottom - y);
    }
    const wanted = [zoom, ...tiles[0], tiles.length].join();
    if (wanted !== lastWanted) {
      lastWanted = wanted;
      // A few wide pictures first, so that the whole view fills at once and then sharpens.
      const wide = Math.max(COARSEST, zoom - 3);
      store.want(onChange, wide < zoom ? [...tilesIn(view, wide), ...tiles] : tiles);
    }
    return { loaded, pending };
  };
}

/** The parts of a satellite tile that lie under the hand-built places, as boxes. */
export function flatParts(tile) {
  return FLATS.map((flat) => ({
    x0: Math.max(tile.x0, flat.x0 - UNDERLAP), x1: Math.min(tile.x1, flat.x1 + UNDERLAP), z0: Math.max(tile.z0, flat.z0 - UNDERLAP), z1: Math.min(tile.z1, flat.z1 + UNDERLAP),
  })).filter((part) => part.x0 < part.x1 && part.z0 < part.z1);
}

function flatGeometry(tile, parts) {
  const geometry = mergeGeometries(parts.map(({ x0, x1, z0, z1 }) => (
    new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2 - tile.x0, 0, (z0 + z1) / 2 - tile.z0)
  )));
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / (tile.x1 - tile.x0), 1 - position.getZ(i) / (tile.z1 - tile.z0));
  return geometry;
}

export function createSatelliteGround(scene) {
  const loader = new THREE.TextureLoader().setCrossOrigin('anonymous');
  const shown = new Map();
  let lastCol = NaN;
  let lastRow = NaN;
  let lastReach = -1;

  function add(key, column, row) {
    const tile = tileBounds(column, row, SHARPEST);
    const parts = flatParts(tile);
    if (!parts.length) return;
    const geometry = flatGeometry(tile, parts);
    const material = wildSurface(new THREE.MeshStandardMaterial(), { photo: 'diffuseColor.rgb' });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(tile.x0, GROUND_LEVEL, tile.z0);
    mesh.userData.cx = (tile.x0 + tile.x1) / 2;
    mesh.userData.cz = (tile.z0 + tile.z1) / 2;
    mesh.userData.radius = Math.hypot(tile.x1 - tile.x0, tile.z1 - tile.z0) / 2 + 80;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.receiveShadow = true;
    shown.set(key, mesh);
    loader.load(tileUrl(column, row, SHARPEST), (texture) => {
      if (shown.get(key) !== mesh) {
        texture.dispose();
        return;
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      material.map = texture;
      scene.add(mesh);
    }, undefined, () => {
      if (shown.get(key) === mesh) remove(key, mesh);
    });
  }

  function remove(key, mesh) {
    scene.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.map?.dispose();
    mesh.material.dispose();
    shown.delete(key);
  }

  return (x, z, camera = null) => {
    const [column, row] = tileAt(x, z, SHARPEST);
    const reach = view.cells > 1 ? 2 : 1;
    if (column !== lastCol || row !== lastRow || reach !== lastReach) {
      lastCol = column;
      lastRow = row;
      lastReach = reach;
      const wanted = new Set();
      for (let dc = -reach; dc <= reach; dc++) {
        for (let dr = -reach; dr <= reach; dr++) {
          const key = `${column + dc}_${row + dr}`;
          wanted.add(key);
          if (!shown.has(key)) add(key, column + dc, row + dr);
        }
      }
      for (const [key, mesh] of shown) if (!wanted.has(key)) remove(key, mesh);
    }
    if (!camera || shown.size === 0) return;
    const e = camera.matrixWorld.elements;
    const rx = -e[8];
    const rz = -e[10];
    const len = Math.sqrt(rx * rx + rz * rz);
    if (len < 0.25) {
      for (const mesh of shown.values()) mesh.visible = true;
      return;
    }
    const fx = rx / len;
    const fz = rz / len;
    const camX = camera.position.x;
    const camZ = camera.position.z;
    for (const mesh of shown.values()) {
      const { cx, cz, radius } = mesh.userData;
      mesh.visible = (cx - camX) * fx + (cz - camZ) * fz > -radius;
    }
  };
}

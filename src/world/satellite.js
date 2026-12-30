import * as THREE from 'three';
import { view } from '../render/viewDistance.js';
import { wildSurface } from '../zones/wildGround.js';

const TILES = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g';
const SHARPEST = 14;
const COARSEST = 5;
const KEEP_IMAGES = 600;
const RETRY_MS = 15000;
const ORIGIN = { lat: 10.0795, lon: 76.342, x: 176.77, z: -49.49 };
const METRES_PER_LAT = 110600;
const METRES_PER_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const GROUND_LEVEL = -0.06;

const longitudeAt = (x) => ORIGIN.lon + (x - ORIGIN.x) / METRES_PER_LON;
const latitudeAt = (z) => ORIGIN.lat - (z - ORIGIN.z) / METRES_PER_LAT;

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

export function zoomFor(metresPerPixel, maxZoom = SHARPEST) {
  const { x0, x1 } = tileBounds(...tileAt(ORIGIN.x, ORIGIN.z, 0), 0);
  const zoom = Math.round(Math.log2((x1 - x0) / 256 / metresPerPixel));
  return Math.min(maxZoom, Math.max(COARSEST, zoom));
}

const tileUrl = (column, row, zoom) => `${TILES}/${zoom}/${row}/${column}.jpg`;

function createImageStore(onChange) {
  const images = new Map();

  function request(url) {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = onChange;
    image.onerror = () => {
      image.retryAt = performance.now() + RETRY_MS;
      onChange();
    };
    image.src = url;
    return image;
  }

  return (url) => {
    let image = images.get(url);
    images.delete(url);
    if (!image || image.retryAt < performance.now()) image = request(url);
    images.set(url, image);
    if (images.size > KEEP_IMAGES) images.delete(images.keys().next().value);
    return image;
  };
}

export function createSatelliteMap(onChange, { url = tileUrl, maxZoom = SHARPEST, coarse = true } = {}) {
  const imageFor = createImageStore(onChange);

  function drawLevel(ctx, view, zoom) {
    let loaded = 0;
    let pending = 0;
    const [firstColumn, firstRow] = tileAt(view.x0, view.z0, zoom);
    const [lastColumn, lastRow] = tileAt(view.x1, view.z1, zoom);
    for (let column = firstColumn; column <= lastColumn; column++) {
      for (let row = firstRow; row <= lastRow; row++) {
        const image = imageFor(url(column, row, zoom));
        if (!image.naturalWidth) {
          if (!image.retryAt) pending++;
          continue;
        }
        loaded++;
        const { x0, x1, z0, z1 } = tileBounds(column, row, zoom);
        const left = Math.floor((x0 - view.x0) / view.metresPerPixel);
        const top = Math.floor((z0 - view.z0) / view.metresPerPixel);
        const right = Math.ceil((x1 - view.x0) / view.metresPerPixel);
        const bottom = Math.ceil((z1 - view.z0) / view.metresPerPixel);
        ctx.drawImage(image, left, top, right - left, bottom - top);
      }
    }
    return { loaded, pending };
  }

  return (ctx, view) => {
    const zoom = zoomFor(view.metresPerPixel, maxZoom);
    if (coarse && zoom - 3 >= COARSEST) drawLevel(ctx, view, zoom - 3);
    return drawLevel(ctx, view, zoom);
  };
}

export function createSatelliteGround(scene) {
  const loader = new THREE.TextureLoader().setCrossOrigin('anonymous');
  const shown = new Map();
  let centreKey = '';

  function add(key, column, row) {
    const { x0, x1, z0, z1 } = tileBounds(column, row, SHARPEST);
    const geometry = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2);
    const material = wildSurface(new THREE.MeshStandardMaterial(), { photo: 'diffuseColor.rgb' });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set((x0 + x1) / 2, GROUND_LEVEL, (z0 + z1) / 2);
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

  return (x, z) => {
    const [column, row] = tileAt(x, z, SHARPEST);
    const reach = view.cells > 1 ? 2 : 1;
    if (centreKey === `${column}_${row}_${reach}`) return;
    centreKey = `${column}_${row}_${reach}`;
    const wanted = new Set();
    for (let dc = -reach; dc <= reach; dc++) {
      for (let dr = -reach; dr <= reach; dr++) {
        const key = `${column + dc}_${row + dr}`;
        wanted.add(key);
        if (!shown.has(key)) add(key, column + dc, row + dr);
      }
    }
    for (const [key, mesh] of shown) if (!wanted.has(key)) remove(key, mesh);
  };
}

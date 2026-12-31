import { mapBounds, packRoads } from '../world/kerala.js';
import { drawShapes, RAILWAYS } from './minimap.js';
import { createSatelliteMap } from '../world/satellite.js';

const MINOR_ROADS_BELOW = 5;
const MAJOR_ROADS_BELOW = 14;
const ROAD_COLOR = 'rgba(255, 255, 255, 0.85)';
const SEA = '#0b1f2b';
const SHARPEST_SCREEN = 2;

export const clampToKerala = (x, z) => [
  Math.min(mapBounds.x1, Math.max(mapBounds.x0, x)),
  Math.min(mapBounds.z1, Math.max(mapBounds.z0, z)),
];

export function createFullMap(canvas) {
  const ctx = canvas.getContext('2d');
  let changed = true;
  let drawn = '';
  const markChanged = () => { changed = true; };
  const status = document.getElementById('map-status');
  const credit = document.getElementById('mapbox-credit');
  const token = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN?.trim();
  const drawSatellite = token && createSatelliteMap(markChanged, {
    maxZoom: 22,
    coarse: false,
    url: (x, y, z) => `https://api.mapbox.com/v4/mapbox.satellite/${z}/${x}/${y}.jpg90?access_token=${encodeURIComponent(token)}`,
  });
  const roadsIn = packRoads(markChanged);

  function strokeRoads(view, name, narrowest) {
    for (const { origin: [x, z], [name]: path } of roadsIn(view)) {
      const scale = 1 / view.metresPerPixel;
      ctx.setTransform(scale, 0, 0, scale, (x - view.x0) * scale, (z - view.z0) * scale);
      ctx.lineWidth = Math.max(narrowest * view.metresPerPixel, name === 'major' ? 7 : 4);
      ctx.strokeStyle = ROAD_COLOR;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(path);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  return {
    hide() {
      canvas.hidden = true;
      status.hidden = true;
      credit.hidden = true;
      changed = true;
    },
    draw(x, z, metresPerCssPixel) {
      canvas.hidden = false;
      const ratio = Math.min(SHARPEST_SCREEN, devicePixelRatio);
      const width = Math.round(innerWidth * ratio);
      const height = Math.round(innerHeight * ratio);
      const key = [x, z, metresPerCssPixel, width, height].join();
      if (!changed && key === drawn) return;
      changed = false;
      drawn = key;
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      const metresPerPixel = metresPerCssPixel / ratio;
      const view = {
        metresPerPixel,
        x0: x - (width / 2) * metresPerPixel,
        x1: x + (width / 2) * metresPerPixel,
        z0: z - (height / 2) * metresPerPixel,
        z1: z + (height / 2) * metresPerPixel,
      };
      ctx.fillStyle = SEA;
      ctx.fillRect(0, 0, width, height);
      const tiles = drawSatellite && drawSatellite(ctx, view);
      const message = !tiles ? 'Set a Mapbox access token to load satellite imagery.'
        : tiles.loaded ? '' : tiles.pending ? 'Loading satellite imagery…' : 'Mapbox satellite imagery is unavailable.';
      status.textContent = message;
      status.hidden = !message;
      credit.hidden = !tiles?.loaded;
      if (metresPerCssPixel < MINOR_ROADS_BELOW) strokeRoads(view, 'minor', ratio);
      if (metresPerCssPixel < MAJOR_ROADS_BELOW) strokeRoads(view, 'major', 2 * ratio);
      const toX = (px) => (px - view.x0) / metresPerPixel;
      const toY = (pz) => (pz - view.z0) / metresPerPixel;
      if (metresPerCssPixel < MAJOR_ROADS_BELOW) drawShapes(ctx, RAILWAYS, toX, toY, 1 / metresPerPixel);
    },
  };
}

import { mapBounds, packRoads } from '../world/kerala.js';
import { drawAirportMap } from '../airport/index.js';
import { drawStadiumMap } from '../stadium/index.js';
import { drawFortKochiMap } from '../fortkochi/index.js';
import { createGoogleMap } from './googleMap.js';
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
  let lastX = NaN;
  let lastZ = NaN;
  let lastMpp = NaN;
  let lastW = -1;
  let lastH = -1;
  let lastMessage = null;
  let lastHidden = null;
  const markChanged = () => { changed = true; };
  const status = document.getElementById('map-status');
  const google = createGoogleMap(document.getElementById('google-map'), markChanged);
  const drawSentinel = createSatelliteMap(markChanged);
  const roadsIn = packRoads(markChanged);

  function strokeRoads(view, name, narrowest) {
    const scale = 1 / view.metresPerPixel;
    const minWidth = name === 'major' ? 7 : 4;
    const width = Math.max(narrowest * view.metresPerPixel, minWidth);
    const list = roadsIn(view);
    if (!list.length) return;
    ctx.lineWidth = width;
    ctx.strokeStyle = ROAD_COLOR;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < list.length; i++) {
      const { origin, [name]: path } = list[i];
      ctx.setTransform(scale, 0, 0, scale, (origin[0] - view.x0) * scale, (origin[1] - view.z0) * scale);
      ctx.stroke(path);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  function drawFallback(view, width, height) {
    ctx.fillStyle = SEA;
    ctx.fillRect(0, 0, width, height);
    const { loaded, pending } = drawSentinel(ctx, view);
    if (loaded) return '';
    return pending ? 'Loading satellite imagery…' : 'Satellite imagery is unavailable.';
  }

  return {
    hide() {
      if (lastHidden !== true) {
        canvas.hidden = true;
        status.hidden = true;
        lastHidden = true;
      }
      google.hide();
      changed = true;
    },
    draw(x, z, metresPerCssPixel) {
      if (lastHidden !== false) {
        canvas.hidden = false;
        lastHidden = false;
      }
      const ratio = Math.min(SHARPEST_SCREEN, devicePixelRatio);
      const width = Math.round(innerWidth * ratio);
      const height = Math.round(innerHeight * ratio);
      if (!changed && x === lastX && z === lastZ && metresPerCssPixel === lastMpp && width === lastW && height === lastH) return;
      changed = false;
      lastX = x;
      lastZ = z;
      lastMpp = metresPerCssPixel;
      lastW = width;
      lastH = height;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const metresPerPixel = metresPerCssPixel / ratio;
      const view = {
        metresPerPixel,
        x0: x - (width / 2) * metresPerPixel,
        x1: x + (width / 2) * metresPerPixel,
        z0: z - (height / 2) * metresPerPixel,
        z1: z + (height / 2) * metresPerPixel,
      };
      ctx.clearRect(0, 0, width, height);
      const message = google.show(x, z, metresPerCssPixel) ? '' : drawFallback(view, width, height);
      if (message !== lastMessage) {
        lastMessage = message;
        status.textContent = message;
        status.hidden = !message;
      }
      if (metresPerCssPixel < MINOR_ROADS_BELOW) strokeRoads(view, 'minor', ratio);
      if (metresPerCssPixel < MAJOR_ROADS_BELOW) strokeRoads(view, 'major', 2 * ratio);
      const toX = (px) => (px - view.x0) / metresPerPixel;
      const toY = (pz) => (pz - view.z0) / metresPerPixel;
      if (metresPerCssPixel < MAJOR_ROADS_BELOW) drawShapes(ctx, RAILWAYS, toX, toY, 1 / metresPerPixel);
      if (metresPerCssPixel < MAJOR_ROADS_BELOW) drawAirportMap(ctx, toX, toY, 1 / metresPerPixel);
      if (metresPerCssPixel < MAJOR_ROADS_BELOW) drawStadiumMap(ctx, toX, toY, 1 / metresPerPixel);
      if (metresPerCssPixel < MAJOR_ROADS_BELOW) drawFortKochiMap(ctx, toX, toY, 1 / metresPerPixel);
    },
  };
}

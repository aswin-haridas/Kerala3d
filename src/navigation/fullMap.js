import { mapBounds } from '../world/kerala.js';
import { drawAirportMap } from '../airport/index.js';
import { drawStadiumMap } from '../stadium/index.js';
import { drawFortKochiMap } from '../fortkochi/index.js';
import { createGoogleMap } from './googleMap.js';
import { drawShapes, RAILWAYS } from './minimap.js';
import { DAMS } from '../dams/dams.js';
import { SIGHTS } from '../sights/sights.js';
import { createNames } from './names.js';
import { createSatelliteMap } from '../world/satellite.js';

const DETAIL_BELOW = 14;
const SEA = '#0b1f2b';
const SHARPEST_SCREEN = 2;
const SPARE = 0.25; // roads are drawn this much past each side of the screen, so that dragging always has some ready

export const clampToKerala = (x, z) => [
  Math.min(mapBounds.x1, Math.max(mapBounds.x0, x)),
  Math.min(mapBounds.z1, Math.max(mapBounds.z0, z)),
];

/** Roads and borders, drawn by a worker so that the map keeps moving while it works. */
function createRoadLayer(onChange) {
  const worker = new Worker(new URL('./roadPainter.worker.js', import.meta.url), { type: 'module' });
  const folder = new URL('kerala/', document.baseURI).href;
  worker.postMessage({ folder });
  worker.onerror = (event) => console.error('Map roads:', event.message);
  let layer = null;
  let asked = null;
  worker.onmessage = ({ data }) => {
    layer?.picture.close();
    layer = data;
    onChange();
  };
  return (ctx, view, width, height, ratio) => {
    const covers = asked && asked.metresPerPixel === view.metresPerPixel && asked.x0 <= view.x0 && asked.x1 >= view.x1 && asked.z0 <= view.z0 && asked.z1 >= view.z1;
    if (!covers) {
      const [spareX, spareZ] = [Math.round(width * SPARE), Math.round(height * SPARE)];
      const { metresPerPixel } = view;
      asked = { metresPerPixel, x0: view.x0 - spareX * metresPerPixel, x1: view.x1 + spareX * metresPerPixel, z0: view.z0 - spareZ * metresPerPixel, z1: view.z1 + spareZ * metresPerPixel };
      worker.postMessage({ folder, view: asked, width: width + spareX * 2, height: height + spareZ * 2, ratio });
    }
    if (!layer) return;
    const scale = layer.view.metresPerPixel / view.metresPerPixel;
    ctx.drawImage(layer.picture, (layer.view.x0 - view.x0) / view.metresPerPixel, (layer.view.z0 - view.z0) / view.metresPerPixel, layer.picture.width * scale, layer.picture.height * scale);
  };
}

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
  const drawNames = createNames([...SIGHTS, ...DAMS.map(({ name, crest }) => ({ name, x: crest[0][0], z: crest[0][1] }))], markChanged);
  const drawRoads = createRoadLayer(markChanged);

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
      drawRoads(ctx, view, width, height, ratio);
      if (metresPerCssPixel < DETAIL_BELOW) {
        const toX = (px) => (px - view.x0) / metresPerPixel;
        const toY = (pz) => (pz - view.z0) / metresPerPixel;
        drawShapes(ctx, RAILWAYS, toX, toY, 1 / metresPerPixel);
        drawAirportMap(ctx, toX, toY, 1 / metresPerPixel);
        drawStadiumMap(ctx, toX, toY, 1 / metresPerPixel);
        drawFortKochiMap(ctx, toX, toY, 1 / metresPerPixel);
      }
      drawNames(ctx, view, ratio);
    },
  };
}

import { geo, HIGHWAY, METRO_LINE } from '../world/mapData.js';

const WATER = '#14536b';
const ROAD = '#bcc7bd';
const HIGHWAY_ROAD = '#f0c65a';
const RAIL = '#8a7f96';
const METRO = '#00a79d';

const RING_INSET = 26;

export function keepInRing(x, y, size) {
  const middle = size / 2;
  const reach = Math.hypot(x - middle, y - middle);
  const pull = Math.min(1, (middle - RING_INSET) / (reach || 1));
  return [middle + (x - middle) * pull, middle + (y - middle) * pull];
}

const withBounds = (points, color, width, filled = false) => {
  const bounds = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const [x, z] of points) {
    bounds.x0 = Math.min(bounds.x0, x);
    bounds.x1 = Math.max(bounds.x1, x);
    bounds.z0 = Math.min(bounds.z0, z);
    bounds.z1 = Math.max(bounds.z1, z);
  }
  return { points, color, width, filled, ...bounds };
};

const sideOfHighway = (points) => withBounds(points, HIGHWAY_ROAD, HIGHWAY.carriagewayWidth);

export const RAILWAYS = [
  ...geo.railTracks.map((points) => withBounds(points, RAIL, 1.6)),
  withBounds(METRO_LINE, METRO, 3),
  withBounds(geo.metroBranch, METRO, 3),
];

const shapes = [
  ...geo.water.map((points) => withBounds(points, WATER, 0, true)),
  ...geo.streams.map((points) => withBounds(points, WATER, 6)),
  ...[...geo.railSidings, ...geo.yardTracks].map((points) => withBounds(points, RAIL, 1.6)),
  ...geo.roads.map(({ points, width }) => withBounds(points, ROAD, width)),
  sideOfHighway(geo.highwayWest),
  sideOfHighway(geo.highwayEast),
  ...RAILWAYS,
];

export const shapesNear = (x, z, reach) => shapes.filter((shape) => (
  shape.x1 + shape.width > x - reach && shape.x0 - shape.width < x + reach
  && shape.z1 + shape.width > z - reach && shape.z0 - shape.width < z + reach
));

const visibleBuffer = [];
const SCAN_MARGIN = 25;
let lastScanX = NaN;
let lastScanZ = NaN;
let lastScanReach = NaN;

function fillShapesNear(x, z, reach, out) {
  if (
    reach === lastScanReach
    && Math.abs(x - lastScanX) <= SCAN_MARGIN
    && Math.abs(z - lastScanZ) <= SCAN_MARGIN
  ) {
    return out;
  }
  lastScanX = x;
  lastScanZ = z;
  lastScanReach = reach;
  const query = reach + SCAN_MARGIN;
  out.length = 0;
  for (let i = 0; i < shapes.length; i++) {
    const shape = shapes[i];
    if (
      shape.x1 + shape.width > x - query && shape.x0 - shape.width < x + query
      && shape.z1 + shape.width > z - query && shape.z0 - shape.width < z + query
    ) {
      out.push(shape);
    }
  }
  return out;
}

export function drawShapes(ctx, visible, toMapX, toMapY, scale) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let lastFill = null;
  let lastStroke = null;
  let lastWidth = -1;
  for (let i = 0; i < visible.length; i++) {
    const { points, color, width, filled } = visible[i];
    const len = points.length;
    if (filled ? len < 3 : len < 2) continue;
    ctx.beginPath();
    for (let j = 0; j < len; j++) {
      const p = points[j];
      ctx.lineTo(toMapX(p[0]), toMapY(p[1]));
    }
    if (filled) {
      if (lastFill !== color) {
        ctx.fillStyle = color;
        lastFill = color;
      }
      ctx.fill();
    } else {
      if (lastStroke !== color) {
        ctx.strokeStyle = color;
        lastStroke = color;
      }
      const lineWidth = Math.max(2, width * scale);
      if (lastWidth !== lineWidth) {
        ctx.lineWidth = lineWidth;
        lastWidth = lineWidth;
      }
      ctx.stroke();
    }
  }
}

export function drawMapBase(ctx, x, z, reach, toMapX, toMapY, scale) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  drawShapes(ctx, fillShapesNear(x, z, reach, visibleBuffer), toMapX, toMapY, scale);
}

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

export function drawShapes(ctx, visible, toMapX, toMapY, scale) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const { points, color, width, filled } of visible) {
    ctx.beginPath();
    for (const [px, pz] of points) ctx.lineTo(toMapX(px), toMapY(pz));
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, width * scale);
    if (filled) ctx.fill();
    else ctx.stroke();
  }
}

export function drawMapBase(ctx, x, z, reach, toMapX, toMapY, scale) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  drawShapes(ctx, shapesNear(x, z, reach), toMapX, toMapY, scale);
}

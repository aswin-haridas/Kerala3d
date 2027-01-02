import * as THREE from 'three';
import { geo, heightAt, HIGHWAY, HOME, inPocket } from '../world/mapData.js';
import { localFrame } from '../render/batch.js';
import { createBatch } from '../world/onGround.js';
import { createGrid, cutClear } from '../geometry/grid.js';
import { closestOnLine, frames, insidePolygon, resample } from '../geometry/polyline.js';
import { addMerged, hash } from '../geometry/shapes.js';
import { createSignTexture } from '../render/textures.js';
import { buildHeroHouse } from './heroHouse.js';
import shopfronts from '../world/shopfronts.json' with { type: 'json' };
import { dressShop } from '../world/shopfront.js';
import { TILE, tileKey } from '../world/tiles.js';
import { lanesInTile, roadClearance, roadSpots } from './roads.js';

const FLOOR = 3.1;
const DETAIL_RANGE = 340;
const WALL_PAINTS = [0xf1ead8, 0xf5f3ec, 0xefe0b4, 0xe9d3bd, 0xd9e4d2, 0xe8c9c0, 0xcfdde6, 0xf0e7cf, 0xe3dccb, 0xdfe6c4, 0xf3d9a4, 0xd8cfe0];
const TRIMS = [0xffffff, 0xa8583a, 0x6f8a5a, 0xc98f4a, 0x8a5a4a, 0xf2efe6, 0x5f7f95];
const COMPOUND_WALLS = [0xe9e5da, 0x9a968a, 0xb5a48c, 0xefe9dc, 0x8f8d80, 0xd9b9ae, 0xc8c3b4, 0xa97f63];
const WOOD = 0x5b3a24;
const PANES = [0x11181b, 0x1b2529, 0x0d1214, 0x8d8370, 0x6d7f7c, 0x141c1f];
const SHOP_WORDS = [
  ['BAKERY', '& COOL BAR'], ['MEDICALS', ''], ['VEGETABLES', '& FRUITS'], ['TYRE WORKS', 'PUNCTURE · ALIGNMENT'],
  ['TEA SHOP', 'ചായക്കട'], ['ELECTRICALS', '& PLUMBING'], ['MOBILES', 'SALES · SERVICE'], ['TEXTILES', ''],
  ['FURNITURE', ''], ['AUTO SPARES', ''], ['HOTEL', 'ഹോട്ടൽ · MEALS READY'], ['STATIONERY', '& PHOTOSTAT'],
];
const SIGN_COLORS = [['#0f4c81', '#ffd34d'], ['#b91c1c', '#ffe08a'], ['#14532d', '#fde047'], ['#f5c518', '#b91c1c'], ['#1f2937', '#5eead4'], ['#ffffff', '#1d4ed8']];

const pick = (list, value) => list[Math.floor(value * list.length) % list.length];

const DEEPEST_BURIAL = 1;
function standOnLand(building) {
  const at = localFrame(building.x, building.z, building.yaw);
  const [w, d] = [building.width / 2, building.depth / 2];
  const corners = [[-w, -d], [w, -d], [w, d], [-w, d]].map((corner) => heightAt(...at(...corner)));
  const base = Math.max(heightAt(...at(0, d)), Math.max(...corners) - DEEPEST_BURIAL);
  return { ...building, base, foundation: base - Math.min(...corners) + 0.2 };
}

function facingRoad(building) {
  const turn = Math.round((building.f - building.r) / (Math.PI / 2));
  const sideways = Math.abs(turn) % 2 === 1;
  return {
    ...building,
    yaw: building.r + turn * (Math.PI / 2),
    width: sideways ? building.d : building.w,
    depth: sideways ? building.w : building.d,
  };
}

const heroCentre = localFrame(HOME.x, HOME.z, HOME.yaw)(0, -(HOME.roadWidth / 2 + 6));
const daycareSpot = localFrame(HOME.x, HOME.z, HOME.yaw)(32, -12);

const WALL_MARGIN = 0.6;
const PLOT_MARGIN = 0.1;
const WALL_FITTINGS = 0.35; // the wall margin always leaves this much, even diagonally at a corner
const SIDE_REACH = 1.5;
const FRONT_REACH = 5.3;

/**
 * The road-free rectangle around a building's walls, in the building's own axes.
 * Everything a building puts outside its walls has to fit in here.
 */
function plotAround(walls, spots) {
  const grown = (sides, front) => ({ x0: walls.x0 - sides, x1: walls.x1 + sides, z0: walls.z0 - sides, z1: walls.z1 + front });
  const least = grown(WALL_FITTINGS, WALL_FITTINGS);
  const plot = grown(SIDE_REACH, FRONT_REACH);
  const cut = (edge, middle, side, half) => {
    const to = middle - side * half;
    const clears = side * (to - least[edge]) >= 0;
    return { edge, clears, to: clears ? to : least[edge], loss: side * (plot[edge] - to) };
  };
  spots.forEach(({ x, z, reach }) => {
    for (let tries = 0; tries < 2; tries++) { // a corner can need both edges
      const dx = x - Math.max(plot.x0, Math.min(plot.x1, x));
      const dz = z - Math.max(plot.z0, Math.min(plot.z1, z));
      if (Math.hypot(dx, dz) >= reach - 1e-6) return;
      const [sideX, sideZ] = [x < (walls.x0 + walls.x1) / 2 ? -1 : 1, z < (walls.z0 + walls.z1) / 2 ? -1 : 1];
      const across = cut(sideX < 0 ? 'x0' : 'x1', x, sideX, Math.sqrt(reach ** 2 - dz ** 2));
      const along = cut(sideZ < 0 ? 'z0' : 'z1', z, sideZ, Math.sqrt(reach ** 2 - dx ** 2));
      const best = along.clears && (!across.clears || along.loss < across.loss) ? along : across;
      plot[best.edge] = best.to;
    }
  });
  return plot;
}

// Mapped footprints are stored as rectangles, so an L-shaped block can cover the road it wraps around.
function offTheRoad(building) {
  const { x, z, yaw, width, depth } = building;
  const spots = roadSpots({ x, z, yaw, width: width + SIDE_REACH * 2, depth: depth + FRONT_REACH * 2 }, PLOT_MARGIN);
  const walls = cutClear(width, depth, spots.map((spot) => ({ ...spot, reach: spot.reach + WALL_MARGIN - PLOT_MARGIN })));
  if (!walls) return [];
  const plot = plotAround(walls, spots);
  const [across, along] = [(walls.x0 + walls.x1) / 2, (walls.z0 + walls.z1) / 2];
  const [cx, cz] = localFrame(x, z, yaw)(across, along);
  return [{
    ...building,
    x: cx,
    z: cz,
    width: walls.x1 - walls.x0,
    depth: walls.z1 - walls.z0,
    seed: hash(cx, cz),
    plot: { x0: plot.x0 - across, x1: plot.x1 - across, z0: plot.z0 - along, z1: plot.z1 - along },
  }];
}

export function selectBuildings(mapped) {
  const list = mapped
    .filter((b) => Math.hypot(b.x - heroCentre[0], b.z - heroCentre[1]) > 13 || b.name)
    .filter((b) => Math.hypot(b.x + 273.9, b.z - 473.9) > 6)
    .filter((b) => closestOnLine(b.x, b.z, HIGHWAY.centre).distance > HIGHWAY.halfWidth + Math.min(b.w, b.d) / 2)
    .filter((b) => b.w * b.d > 180 || roadClearance(b.x, b.z) > Math.min(b.w, b.d) / 2 - 0.6)
    .map(facingRoad)
    .flatMap(offTheRoad)
    .map(standOnLand);
  const daycare = list.find((b) => Math.hypot(b.x - daycareSpot[0], b.z - daycareSpot[1]) < 9);
  if (daycare) daycare.name = 'ABC Daycare & Play School';
  return list;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);
unitBox.userData.shared = true;
const unitCylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
unitCylinder.userData.shared = true;

const WHOLE_SQUARE = Object.freeze({ chunk: Infinity, far: 1200 });
const WHOLE_SQUARE_NEARBY = Object.freeze({ chunk: Infinity, far: DETAIL_RANGE + 95 });

function createKit(scene, { culler, materials }) {
  const walls = createBatch(unitBox, materials.plaster, { castShadow: true, ...WHOLE_SQUARE });
  const batches = {
    walls,
    slabs: walls,
    trim: createBatch(unitBox, materials.paint, { castShadow: true, ...WHOLE_SQUARE_NEARBY }),
    details: createBatch(unitBox, materials.paint, { far: 170 }),
    glass: createBatch(unitBox, materials.glass, WHOLE_SQUARE_NEARBY),
    steel: createBatch(unitBox, materials.metal, { castShadow: true, ...WHOLE_SQUARE_NEARBY }),
    tanks: createBatch(unitCylinder, materials.paint, { castShadow: true, ...WHOLE_SQUARE }),
    columns: createBatch(unitCylinder, materials.plaster, { castShadow: true, ...WHOLE_SQUARE_NEARBY }),
    pipes: createBatch(unitCylinder, materials.paint, { castShadow: true, far: 200 }),
    grills: createBatch(unitBox, materials.metal, { far: 130 }),
    lamps: createBatch(unitBox, materials.lampGlow, { far: 185 }),
    compound: createBatch(unitBox, materials.oldWall, { castShadow: true, ...WHOLE_SQUARE }),
  };
  return {
    batches,
    roofs: { tile: [], sheet: [] },
    * build() {
      for (const batch of new Set(Object.values(batches))) yield* batch.steps(scene, culler);
      for (const kind of ['tile', 'sheet']) {
        addMerged(scene, this.roofs[kind], materials.roofs[kind], { castShadow: true })?.geometry.computeBoundingSphere();
        yield;
      }
    },
  };
}

const ROUND = new Set(['tanks', 'columns', 'pipes']);
/** The part of a box that fits on the plot, or null when there is no room for it. */
function fitToPlot({ x0, x1, z0, z1 }, batch, across, along, w, d) {
  const [left, right] = [Math.max(x0, across - w / 2), Math.min(x1, across + w / 2)];
  const [back, front] = [Math.max(z0, along - d / 2), Math.min(z1, along + d / 2)];
  const [width, depth] = [right - left, front - back];
  if (width > w - 1e-6 && depth > d - 1e-6) return [across, along, w, d];
  if (ROUND.has(batch) || width < 0.02 || depth < 0.02) return null;
  return [(left + right) / 2, (back + front) / 2, width, depth];
}

function placer(batches, { x, z, yaw, plot, base = heightAt(x, z) }) {
  const at = localFrame(x, z, yaw);
  return (batch, across, y, along, w, h, d, color, tilt = 0, turn = 0) => {
    const fitted = plot && !turn ? fitToPlot(plot, batch, across, along, w, d) : [across, along, w, d];
    if (!fitted) return;
    const [px, pz] = at(fitted[0], fitted[1]);
    batches[batch].place(px, base + y + (along - fitted[1]) * Math.tan(tilt), pz, fitted[2], h, fitted[3], yaw + turn, color, tilt);
  };
}

/** Shrinks a roof evenly until its eaves stay on the plot. */
const roofSize = ({ x0, x1, z0, z1 }, width, depth) => [Math.min(width, -x0 * 2, x1 * 2), Math.min(depth, -z0 * 2, z1 * 2)];

function pitchedRoof({ x, z, yaw, base, plot }, fullWidth, fullDepth, eaves, rise, hipped, color) {
  const [width, depth] = roofSize(plot, fullWidth, fullDepth);
  const w = width / 2;
  const d = depth / 2;
  const alongWidth = width >= depth;
  const inset = hipped ? Math.min(w, d) * 0.95 : 0;
  const ridge = alongWidth ? [[-w + inset, 0], [w - inset, 0]] : [[0, -d + inset], [0, d - inset]];
  const corner = { a: [-w, 0, -d], b: [w, 0, -d], c: [w, 0, d], e: [-w, 0, d] };
  const [p, q] = ridge.map(([rx, rz]) => [rx, rise, rz]);
  const faces = alongWidth
    ? [[corner.e, corner.c, q, p], [corner.b, corner.a, p, q], [corner.a, corner.e, p], [corner.c, corner.b, q]]
    : [[corner.a, corner.e, q, p], [corner.c, corner.b, p, q], [corner.b, corner.a, p], [corner.e, corner.c, q]];
  const scale = hipped ? 3.2 : 1.6;
  const positions = [];
  const uvs = [];
  faces.forEach((face) => {
    const [origin, end] = face;
    const length = Math.hypot(end[0] - origin[0], end[2] - origin[2]);
    const ux = (end[0] - origin[0]) / length;
    const uz = (end[2] - origin[2]) / length;
    const triangles = face.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2];
    triangles.forEach((i) => {
      const [px, py, pz] = face[i];
      const run = (px - origin[0]) * ux + (pz - origin[2]) * uz;
      const outward = Math.hypot(px - origin[0] - ux * run, pz - origin[2] - uz * run);
      positions.push(px, py, pz);
      uvs.push(run / scale, Math.hypot(outward, py) / scale);
    });
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const tint = new THREE.Color(color);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(positions.map((_, i) => tint.toArray()[i % 3]), 3));
  geometry.rotateY(yaw).translate(x, base + eaves, z);
  geometry.computeVertexNormals();
  return geometry;
}

const SHUTTER_PAINTS = [WOOD, 0x3b605b, 0x4b6a7a, 0x5c3c28, 0x2d5044, 0x6b4a34];

function addWindow(put, side, offset, y, span, { width, depth, seed = 0, roof = '' }, trim, shutterColor = null) {
  const front = side === 'front' || side === 'back';
  const sign = side === 'front' || side === 'right' ? 1 : -1;
  const reach = sign * ((front ? depth : width) / 2);
  const place = (batch, out, dy, w, h, thick, color) => (front
    ? put(batch, offset, y + dy, reach + sign * out, w, h, thick, color)
    : put(batch, reach + sign * out, y + dy, offset, thick, h, w, color));
  const placeSide = (batch, alongShift, out, dy, w, h, thick, color) => (front
    ? put(batch, offset + alongShift, y + dy, reach + sign * out, w, h, thick, color)
    : put(batch, reach + sign * out, y + dy, offset + alongShift, thick, h, w, color));
  const chajjaColor = roof === 'tile' ? 0xe7dfd0 : 0xe9e6dd;
  place('trim', 0.02, 0, span + 0.18, 1.38, 0.13, trim);
  place('glass', 0.05, 0, span, 1.2, 0.11, pick(PANES, hash(offset + reach, y)));
  // Sill with subtle rain drip overhang
  place('details', 0.09, -0.7, span + 0.28, 0.08, 0.22, chajjaColor);
  // Security grille bars (horizontal & center vertical)
  [-0.28, 0.0, 0.28].forEach((rise) => place('grills', 0.12, rise, span, 0.024, 0.024, 0x3b3f42));
  // Mullions
  for (let bar = -1; bar <= 1; bar++) placeSide('details', (bar * span) / 3, 0.09, 0, 0.045, 1.2, 0.075, trim);
  // Optional open Kerala wooden shutters on front/side windows
  if (shutterColor !== null && (front || seed > 0.35)) {
    const sw = Math.min(0.42, span * 0.34);
    [-1, 1].forEach((s) => {
      const sx = s * (span / 2 + sw / 2 + 0.07);
      placeSide('details', sx, 0.07, 0, sw, 1.26, 0.045, shutterColor);
      // Recessed slat accent strip
      placeSide('details', sx, 0.1, 0, sw * 0.72, 0.9, 0.02, 0x2b1d14);
    });
  }
  // Chajja (sunshade) slab with drip fascia and side cheeks
  place('trim', 0.28, 0.82, span + 0.54, 0.085, 0.62, chajjaColor);
  place('details', 0.57, 0.77, span + 0.54, 0.075, 0.06, 0xd8d3c8);
  [-1, 1].forEach((s) => {
    placeSide('details', s * (span / 2 + 0.24), 0.26, 0.67, 0.07, 0.28, 0.56, chajjaColor);
  });
  // Louvered ventilator strip above front windows on traditional homes
  if (front && roof === 'tile') {
    place('details', 0.04, 0.95, span * 0.76, 0.22, 0.08, trim);
    place('grills', 0.09, 0.95, span * 0.68, 0.04, 0.02, 0x2d241e);
  }
}

function addWindows(put, house, floors, trim) {
  const frontCount = Math.max(2, Math.floor(house.width / 3.4));
  const sideCount = Math.max(1, Math.floor(house.depth / 4));
  const shutterColor = house.roof === 'tile' || house.seed > 0.55
    ? pick(SHUTTER_PAINTS, hash(house.z, house.seed))
    : null;
  for (let floor = 0; floor < floors; floor++) {
    const y = 0.45 + floor * FLOOR + 1.75;
    for (let i = 0; i < frontCount; i++) {
      const offset = ((i + 0.5) / frontCount - 0.5) * house.width;
      if (floor > 0 || i !== house.doorSlot) addWindow(put, 'front', offset, y, 1.5, house, trim, shutterColor);
      if (i % 2 === 0) addWindow(put, 'back', offset, y, 1.2, house, trim, null);
    }
    for (let i = 0; i < sideCount; i++) {
      const offset = ((i + 0.5) / sideCount - 0.5) * house.depth;
      addWindow(put, 'left', offset, y, 1.1, house, trim, shutterColor);
      addWindow(put, 'right', offset, y, 1.1, house, trim, shutterColor);
    }
  }
}

const PORCH_REACH = 2.85;
function addPorch(put, house, floors, trim, doorAcross) {
  const front = house.depth / 2;
  const span = Math.min(house.width * 0.55, 4.6);
  // Front door frame, recessed panels, handle, and transom fanlight
  put('trim', doorAcross, 1.5, front + 0.04, 1.22, 2.18, 0.12, WOOD);
  [-0.28, 0.28].forEach((side) => [0.95, 2.02].forEach((y) => put('details', doorAcross + side, y, front + 0.11, 0.42, 0.84, 0.04, 0x422818)));
  put('details', doorAcross + 0.08, 1.38, front + 0.13, 0.03, 0.22, 0.04, 0xc9a84c);
  put('glass', doorAcross, 2.74, front + 0.05, 1.12, 0.28, 0.08, 0x1e2c33);
  put('details', doorAcross, 2.74, front + 0.1, 1.16, 0.04, 0.05, WOOD);
  if (house.plot.z1 < front + PORCH_REACH) return;
  // Sit-out plinth with dark damp skirting and two entry steps
  const stepColor = hash(house.x, house.z + 1) > 0.45 ? 0xa56a52 : 0x8d867c;
  put('slabs', doorAcross, 0.24, front + 1.1, span, 0.42, 2.2, stepColor);
  put('details', doorAcross, 0.08, front + 1.1, span + 0.06, 0.16, 2.26, 0x625a52);
  put('slabs', doorAcross, 0.2, front + 2.34, span * 0.62, 0.22, 0.42, stepColor);
  put('slabs', doorAcross, 0.07, front + 2.66, span * 0.56, 0.14, 0.34, stepColor);
  const porch = shopfronts[tileKey(house.x, house.z)];
  // Porch roof slab + crisp drip band
  put('slabs', doorAcross, FLOOR + 0.35, front + 1.15, span + 0.46, 0.2, 2.56, porch ? parseInt(porch.canopy.slice(1), 16) : 0xf3f0e8);
  put('details', doorAcross, FLOOR + 0.46, front + 2.41, span + 0.5, 0.07, 0.1, porch ? parseInt(porch.trim.slice(1), 16) : trim);
  if (porch && span >= 2.7) {
    const shade = parseInt(porch.canopy.slice(1), 16);
    const x = doorAcross + porch.side * (span / 2 - 0.5);
    if (porch.prop === 'barrel') {
      put('tanks', x, 0.88, front + 1.25, 0.5, 0.86, 0.5, 0x546675);
      put('tanks', x, 1.3, front + 1.25, 0.52, 0.05, 0.52, 0x34414d);
    } else if (porch.prop === 'bench') {
      put('details', x, 0.88, front + 1.16, 0.4, 0.08, 1.16, 0x78432d);
      for (const dz of [0.72, 1.6]) put('details', x, 0.65, front + dz, 0.32, 0.4, 0.07, shade);
    } else {
      put('tanks', x, 0.63, front + 1.25, 0.4, 0.36, 0.4, shade);
      put('tanks', x, 0.8, front + 1.25, 0.45, 0.06, 0.45, 0x9f5838);
      put('tanks', x, 0.94, front + 1.25, 0.35, 0.25, 0.35, 0x4f7138);
    }
  }
  // Warm porch ceiling lantern (auto-illuminates at evening/night/monsoon)
  put('details', doorAcross, FLOOR + 0.21, front + 1.28, 0.22, 0.08, 0.22, 0x3a3530);
  put('lamps', doorAcross, FLOOR + 0.11, front + 1.28, 0.16, 0.14, 0.16, 0xffe4a0);
  // Columns with base plinths and top capitals
  [-1, 1].forEach((side) => {
    const cx = doorAcross + side * (span / 2 - 0.2);
    put('columns', cx, 1.85, front + 2, 0.3, 2.9, 0.3, 0xf6f4ee);
    put('details', cx, 0.62, front + 2, 0.4, 0.34, 0.4, trim);
    put('details', cx, 3.28, front + 2, 0.38, 0.14, 0.38, 0xe8e4d8);
    // Low side parapet wall flanking sit-out
    put('details', cx, 0.85, front + 1.0, 0.16, 0.78, 1.9, 0xe8e3d6);
    put('details', cx, 1.27, front + 1.0, 0.22, 0.07, 1.96, trim);
  });
  if (floors < 2) return;
  // Upper-floor balcony railing with concrete bottom curb, steel rails & balusters
  put('details', doorAcross, FLOOR + 0.58, front + 2.26, span + 0.28, 0.26, 0.16, 0xedeae1);
  put('steel', doorAcross, FLOOR + 1.38, front + 2.26, span + 0.26, 0.06, 0.06, 0xc9ced1);
  put('details', doorAcross, FLOOR + 1.04, front + 2.26, span + 0.2, 0.035, 0.035, 0xc9ced1);
  for (let i = 0; i <= 10; i++) {
    put('details', doorAcross + (i / 10 - 0.5) * (span + 0.1), FLOOR + 0.98, front + 2.26, 0.04, 0.78, 0.04, 0xb8bec2);
  }
  [-1, 1].forEach((side) => put('steel', doorAcross + side * (span / 2 + 0.08), FLOOR + 1.38, front + 1.15, 0.06, 0.06, 2.26, 0xc9ced1));
}

function addFittings(put, { width, depth, seed }, top, trim) {
  const front = depth / 2 + 0.07;
  const side = seed > 0.5 ? 1 : -1;
  // Rainwater downpipes with wall clamp rings
  put('pipes', side * (width / 2 - 0.25), top / 2, front, 0.1, top, 0.1, 0xb9b4a8);
  put('pipes', -side * (width / 2 + 0.07), top / 2, -depth * 0.3, 0.1, top, 0.1, 0xb9b4a8);
  for (let y = 1.2; y < top - 0.4; y += 2.2) {
    put('grills', side * (width / 2 - 0.25), y, front - 0.02, 0.15, 0.045, 0.13, 0x52565a);
  }
  // Electric meter box and service conduit
  put('trim', side * (width / 2 - 0.7), 1.75, front, 0.34, 0.46, 0.14, 0x6f7478);
  put('details', side * (width / 2 - 0.7), 1.82, front + 0.08, 0.18, 0.12, 0.02, 0x26292c);
  put('pipes', side * (width / 2 - 0.7), (top + 1.9) / 2, front, 0.035, top - 1.9, 0.035, 0x2c2e30);
  // Wall plinth skirting & damp-course molding
  put('details', 0, 0.12, 0, width + 0.22, 0.24, depth + 0.22, 0x665f56);
  put('slabs', 0, 0.62, 0, width + 0.05, 0.36, depth + 0.05, trim);
  // Subtle front corner pilasters on mid-detail houses
  if (seed > 0.35) {
    [-1, 1].forEach((s) => {
      put('details', s * (width / 2 - 0.12), top / 2, depth / 2 + 0.02, 0.28, top, 0.08, trim);
    });
  }
  if (seed < 0.35) return;
  // AC outdoor unit with fan grille & L-brackets
  put('trim', side * (width / 2 + 0.24), top - 1.1, depth * 0.12, 0.36, 0.6, 0.86, 0xdedfda);
  put('grills', side * (width / 2 + 0.43), top - 1.1, depth * 0.12, 0.03, 0.46, 0.46, 0x2b2e30);
  [-0.3, 0.3].forEach((dz) => put('grills', side * (width / 2 + 0.22), top - 1.44, depth * 0.12 + dz, 0.42, 0.04, 0.05, 0x45494d));
}

function addEaves(put, { width, depth, plot }, base, rise, hipped, color, tiled = false) {
  const [w, d] = roofSize(plot, width + 1.7, depth + 1.7);
  // Fascia boards around all four eaves
  [-1, 1].forEach((side) => {
    put('trim', 0, base - 0.06, side * (d / 2), w, 0.2, 0.07, color);
    put('trim', side * (w / 2), base - 0.06, 0, 0.07, 0.2, d, color);
    if (tiled) {
      // Rain gutter along front and back eaves
      put('details', 0, base - 0.14, side * (d / 2 + 0.07), w + 0.06, 0.07, 0.1, 0x5c5752);
    }
  });
  // Exposed timber eaves rafters on tiled Kerala roofs
  if (tiled) {
    const count = Math.max(4, Math.floor(w / 1.0));
    [-1, 1].forEach((side) => {
      for (let i = 0; i <= count; i++) {
        const across = (i / count - 0.5) * (w - 0.4);
        put('details', across, base - 0.16, side * (depth / 2 + 0.4), 0.065, 0.09, 0.85, 0x4e2d1b);
      }
    });
  }
  const ridge = Math.max(0.5, Math.abs(w - d) + (hipped ? Math.min(w, d) * 0.05 : Math.min(w, d)));
  const ridgeColor = tiled ? 0x7c3824 : color;
  if (w >= d) {
    put('trim', 0, base + rise, 0, ridge, 0.18, 0.32, ridgeColor);
    if (tiled) [-1, 1].forEach((s) => put('details', s * (ridge / 2), base + rise + 0.1, 0, 0.26, 0.2, 0.36, 0x6b2f1d));
  } else {
    put('trim', 0, base + rise, 0, 0.32, 0.18, ridge, ridgeColor);
    if (tiled) [-1, 1].forEach((s) => put('details', 0, base + rise + 0.1, s * (ridge / 2), 0.36, 0.2, 0.26, 0x6b2f1d));
  }
}

function addFlatRoof(put, house, top, trim, roofs, seed) {
  const { width, depth } = house;
  put('slabs', 0, top + 0.08, 0, width + 0.9, 0.16, depth + 0.9, 0xa9a598);
  [[0, depth / 2, width, 0.14], [0, -depth / 2, width, 0.14], [width / 2, 0, 0.14, depth], [-width / 2, 0, 0.14, depth]]
    .forEach(([across, along, w, d]) => put('slabs', across, top + 0.55, along, w + 0.1, 0.8, d + 0.1, trim));
  [-1, 1].forEach((side) => {
    put('slabs', 0, top + 0.98, side * (depth / 2), width + 0.34, 0.07, 0.3, 0xd2cec2);
    put('slabs', side * (width / 2), top + 0.98, 0, 0.3, 0.07, depth + 0.34, 0xd2cec2);
    // Corner parapet pillars with cap blocks
    [-1, 1].forEach((other) => {
      put('details', side * (width / 2), top + 0.62, other * (depth / 2), 0.34, 0.96, 0.34, trim);
      put('details', side * (width / 2), top + 1.12, other * (depth / 2), 0.44, 0.07, 0.44, 0xe8e4d8);
    });
  });
  // Rooftop stair-headroom box with door & vent
  put('walls', -width * 0.22, top + 1.3, -depth * 0.24, 2.6, 2.4, 3, 0xe9e4d6);
  put('slabs', -width * 0.22, top + 2.55, -depth * 0.24, 3, 0.12, 3.4, 0xa9a598);
  put('details', -width * 0.22, top + 1.15, -depth * 0.24 + 1.52, 0.9, 1.95, 0.06, WOOD);
  put('details', -width * 0.22, top + 2.28, -depth * 0.24 + 1.52, 0.72, 0.24, 0.06, 0x565a5e);
  if (house.canopy || (seed > 0.55 && Math.min(width, depth) > 6)) {
    const color = house.canopy ?? pick([0x7f9db8, 0xa24b3c, 0x9aa3a6, 0x4f7a68, 0xb0b5b8], hash(seed, 2));
    [-1, 1].forEach((a) => [-1, 0, 1].forEach((b) => put('steel', a * (width / 2 - 0.1), top + 1.6, b * (depth / 2 - 0.1), 0.1, 3, 0.1, 0x8d9498)));
    roofs.sheet.push(pitchedRoof(house, width + 1.6, depth + 1.6, top + 3, Math.min(width, depth) * 0.16, false, color));
    return;
  }
  // Overhead Sintex water tank on 4-legged metal stand
  const tx = width * 0.28;
  const tz = -depth * 0.28;
  [-0.45, 0.45].forEach((lx) => [-0.45, 0.45].forEach((lz) => put('grills', tx + lx, top + 0.5, tz + lz, 0.06, 0.92, 0.06, 0x474c50)));
  put('details', tx, top + 0.98, tz, 1.38, 0.07, 1.38, 0x5a6065);
  put('tanks', tx, top + 1.72, tz, 1.22, 1.44, 1.22, seed > 0.25 ? 0x1b1c1e : 0xe8e8e4);
  put('details', tx, top + 2.47, tz, 0.45, 0.08, 0.45, seed > 0.25 ? 0x2f3134 : 0xd0d0cc);
  // Kerala rooftop solar water heater (tilted panel + horizontal drum)
  if (seed > 0.48 && Math.min(width, depth) > 5.5) {
    const sx = -width * 0.18;
    const sz = depth * 0.22;
    [-0.55, 0.55].forEach((lx) => {
      put('grills', sx + lx, top + 0.45, sz - 0.35, 0.05, 0.9, 0.05, 0x6f757a);
      put('grills', sx + lx, top + 0.25, sz + 0.42, 0.05, 0.5, 0.05, 0x6f757a);
    });
    put('details', sx, top + 0.61, sz + 0.08, 1.56, 0.05, 1.18, 0xc9ced1, 0.48);
    put('details', sx, top + 0.64, sz + 0.08, 1.48, 0.04, 1.1, 0x1b2b42, 0.48);
    put('tanks', sx, top + 1.08, sz - 0.42, 0.46, 1.6, 0.46, 0xd8dce0, Math.PI / 2, Math.PI / 2);
  }
  // DTH satellite dish near parapet corner
  if (seed > 0.3) {
    const dx = -width * 0.36;
    const dz = depth * 0.36;
    put('pipes', dx, top + 1.25, dz, 0.045, 0.65, 0.045, 0x62676c);
    put('tanks', dx, top + 1.6, dz + 0.05, 0.68, 0.05, 0.68, 0xd5d8dc, -0.78);
  }
}

function houseFloors({ use, levels, roof, seed, width, depth }) {
  if (levels) return levels;
  if (use === 'apartments') return 9;
  if (roof === 'tile') return seed > 0.7 ? 2 : 1;
  return (width * depth > 70 && seed > 0.35) || seed > 0.8 ? 2 : 1;
}

const shopFloors = ({ levels, roof, seed }) => levels ?? (roof === 'flat' ? 1 + Math.floor(seed * 2.99) : 1);
const blockFloors = ({ levels, seed }) => levels ?? 2 + Math.floor(seed * 2.4);

function addHouse(house, kit) {
  const put = placer(kit.batches, house);
  const { seed, width, depth } = house;
  const floors = houseFloors(house);
  const paint = house.paint ?? pick(WALL_PAINTS, hash(house.x, seed));
  const style = shopfronts[tileKey(house.x, house.z)];
  const trim = style && seed < 0.45 ? parseInt(style.trim.slice(1), 16) : pick(TRIMS, hash(seed, house.z));
  const top = 0.45 + floors * FLOOR;
  const slots = Math.max(2, Math.floor(width / 3.4));
  house.doorSlot = Math.floor(seed * 97) % slots;
  const doorAcross = ((house.doorSlot + 0.5) / slots - 0.5) * width;

  put('walls', 0, top / 2, 0, width, top, depth, paint);
  put('slabs', 0, 0.22, 0, width + 0.16, 0.46, depth + 0.16, 0x8f857a);
  for (let floor = 1; floor < floors; floor++) put('slabs', 0, 0.45 + floor * FLOOR, 0, width + 0.24, 0.24, depth + 0.24, trim);
  addWindows(put, house, floors, seed > 0.5 ? WOOD : 0xf2f0ea);
  addPorch(put, house, floors, trim, doorAcross);
  addFittings(put, house, top, trim);
  if (house.roof === 'flat') addFlatRoof(put, house, top, trim, kit.roofs, hash(house.z, 3));
  else {
    const tiled = house.roof === 'tile';
    const color = tiled ? pick([0xb5563a, 0xa04a34, 0x8f4a38, 0xc26a48], seed) : pick([0x4f7fae, 0x9aa3a6, 0xa24b3c, 0x7d8d92], seed);
    const rise = Math.min(width, depth) * (tiled ? 0.34 : 0.2);
    kit.roofs[tiled ? 'tile' : 'sheet'].push(pitchedRoof(house, width + 1.7, depth + 1.7, top - 0.12, rise, tiled, color));
    addEaves(put, house, top - 0.12, rise, tiled, tiled ? 0x6e3a28 : 0x7f868a, tiled);
  }
}

const signPlane = new THREE.PlaneGeometry(1, 1);
signPlane.userData.shared = true;

const sharedSigns = new Map();
const isStockSign = (title) => SHOP_WORDS.some(([word]) => word === title);

function createSigns(scene, { animatables, culler }) {
  const ownSigns = new Map();
  const materialFor = (title, sub, [bg, accent]) => {
    const cache = isStockSign(title) ? sharedSigns : ownSigns;
    if (!cache.has(title)) {
      const map = createSignTexture({ bg, fg: bg === '#ffffff' ? '#111827' : '#ffffff', accent, title, sub, w: Math.max(640, title.length * 50), h: 192 });
      const material = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: animatables.signGlow, roughness: 0.5 });
      material.userData.shared = cache === sharedSigns;
      animatables.signMats.add(material);
      cache.set(title, material);
    }
    return cache.get(title);
  };
  return (title, sub, colors, [x, z], y, yaw, width, height) => {
    const sign = new THREE.Mesh(signPlane, materialFor(title, sub, colors));
    sign.position.set(x, y, z);
    sign.rotation.y = yaw;
    sign.scale.set(width, height, 1);
    scene.add(sign);
    culler.add(sign, x, z, 0, 420);
  };
}

const SIDE_BAY = 4.4;
function addShopSides(put, shop, floors) {
  const { width, depth, seed } = shop;
  const bays = Math.max(1, Math.floor(depth / SIDE_BAY));
  for (let floor = 0; floor < floors; floor++) {
    const y = floor === 0 ? 2.1 : 4 + (floor - 1) * 3.4 + 1.7;
    for (let i = 0; i < bays; i++) {
      const offset = ((i + 0.5) / bays - 0.5) * depth;
      ['left', 'right'].forEach((side, s) => {
        if (hash(i + s * 7, seed + floor) > 0.25) addWindow(put, side, offset, y, 1.3, { width, depth, seed }, 0x8d8a80);
      });
    }
  }
  const backBays = Math.max(1, Math.floor(width / SIDE_BAY));
  for (let i = 0; i < backBays * floors; i++) {
    const floor = Math.floor(i / backBays);
    const y = floor === 0 ? 2.1 : 4 + (floor - 1) * 3.4 + 1.7;
    addWindow(put, 'back', (((i % backBays) + 0.5) / backBays - 0.5) * width, y, 1.3, { width, depth, seed }, 0x8d8a80);
  }
  const top = 4 + (floors - 1) * 3.4;
  [-1, 1].forEach((side) => {
    put('details', side * (width / 2 + 0.06), top / 2, -depth * 0.34, 0.11, top, 0.11, 0x8f8b82);
    put('details', side * (width / 2 + 0.02), 0.5, 0, 0.06, 1, depth, 0x7d776c);
  });
}

function addShop(shop, kit, sign) {
  const put = placer(kit.batches, shop);
  const at = localFrame(shop.x, shop.z, shop.yaw);
  const { width, depth, seed } = shop;
  const floors = shopFloors(shop);
  const top = 4 + (floors - 1) * 3.4;
  const front = depth / 2;
  const paint = pick([0xe9e4d8, 0x9aa0a5, 0xd9d3c4, 0xc9d3da, 0xefe9dc, 0xb7bcc0], hash(seed, 5));
  const showroom = Boolean(shop.name) && width > 9;
  put('walls', 0, top / 2, 0, width, top, depth, paint);
  put('slabs', 0, 0.12, front + 1.3, width + 0.4, 0.24, 2.6, 0x9d978b);
  addShopSides(put, shop, floors);

  const units = Math.max(1, Math.round(width / 3.6));
  const unit = width / units;
  const style = width >= 5 && shop.use === 'shop' && shopfronts[tileKey(shop.x, shop.z)];
  if (style) dressShop(put, width, front, style);
  const awningColor = style ? parseInt(style.canopy.slice(1), 16) : pick([0x2d6a8e, 0xb5442f, 0x9aa3a6, 0x3f7a58], hash(seed, 8));
  for (let i = 0; i < units; i++) {
    const across = (i + 0.5) * unit - width / 2;
    if (showroom) {
      put('glass', across, 1.75, front + 0.05, unit - 0.25, 3, 0.14, 0x3d5866);
      put('details', across, 0.35, front + 0.13, unit - 0.22, 0.3, 0.05, 0x363b40);
      put('details', across, 1.75, front + 0.13, 0.05, 3.0, 0.05, 0xb8bec2);
    } else {
      const shutterTint = shop.shutters ? shop.shutters[i % 2] : hash(across, seed) > 0.4 ? 0x7f8a92 : 0x3a5f85;
      put('steel', across, 1.5, front + 0.05, unit - 0.5, 2.6, 0.14, shutterTint);
      // Shutter drum box housing, guide channels, bottom lock bar, and slats
      put('details', across, 2.9, front + 0.14, unit - 0.36, 0.24, 0.24, 0x4b5156);
      put('details', across, 0.26, front + 0.13, unit - 0.46, 0.08, 0.08, 0x2f3438);
      [-1, 1].forEach((s) => put('grills', across + s * (unit / 2 - 0.24), 1.5, front + 0.12, 0.07, 2.68, 0.08, 0x3d4247));
      for (let slat = 0; slat < 6; slat++) {
        put('details', across, 0.6 + slat * 0.38, front + 0.125, unit - 0.52, 0.035, 0.03, 0x2d3236);
      }
    }
    // Under-awning warm tube light (auto-lit in evening/night/monsoon)
    put('lamps', across, 3.22, front + 0.9, Math.min(1.4, unit * 0.45), 0.06, 0.08, 0xfff0c2);
    for (let floor = 1; floor < floors; floor++) {
      const fy = 4 + (floor - 1) * 3.4;
      put('glass', across, fy + 1.7, front + 0.04, unit - 0.7, 1.7, 0.12, 0x32505f);
      put('details', across, fy + 0.84, front + 0.12, unit - 0.52, 0.07, 0.2, 0xe2dfd6);
      put('trim', across, fy + 2.7, front + 0.35, unit - 0.4, 0.09, 0.7, 0xe9e6dd);
      [-1, 1].forEach((s) => put('details', across + s * (unit / 2 - 0.24), fy + 2.52, front + 0.32, 0.07, 0.32, 0.64, 0xe2dfd6));
    }
  }
  // Sloped corrugated awning with front fascia valance & slim support brackets
  put('trim', 0, 3.32, front + 1.08, width + 0.12, 0.09, 2.25, awningColor, 0.14);
  put('details', 0, 3.12, front + 2.18, width + 0.14, 0.18, 0.05, awningColor);
  [-1, 1].forEach((s) => {
    put('grills', s * (width / 2 - 0.15), 1.65, front + 2.08, 0.06, 3.0, 0.06, 0x4b5156);
  });
  // Curb edge strip along shopfront sidewalk
  put('details', 0, 0.24, front + 2.58, width + 0.42, 0.08, 0.08, 0x6f6a62);
  // Rainwater downpipe on corner
  put('pipes', width / 2 - 0.12, top / 2, front + 0.08, 0.09, top, 0.09, 0xb5b0a4);

  const [word, detail] = pick(SHOP_WORDS, hash(shop.z, seed));
  const colors = pick(SIGN_COLORS, hash(seed, 11));
  const boards = shop.name || width < 9 ? 1 : 2;
  for (let i = 0; i < boards; i++) {
    const boardWidth = Math.min(width / boards - 0.4, shop.name ? 14 : 6);
    const across = (i + 0.5) * (width / boards) - width / 2;
    const [title, sub] = shop.name ? [shop.name.toUpperCase(), ''] : i === 0 ? [word, detail] : pick(SHOP_WORDS, hash(seed, 21));
    put('trim', across, 4.25, front + 0.16, boardWidth + 0.16, Math.min(1.7, boardWidth / 3) + 0.16, 0.2, 0x3a3f44);
    sign(title, sub, colors, at(across, front + 0.28), shop.base + 4.25, shop.yaw, boardWidth, Math.min(1.7, boardWidth / 3));
  }
  if (shop.roof === 'flat') addFlatRoof(put, shop, top, 0xdedacf, kit.roofs, hash(shop.z, 3));
  else kit.roofs.sheet.push(pitchedRoof(shop, width + 1.4, depth + 1.4, top - 0.1, Math.min(width, depth) * 0.16, false, pick([0x4f7fae, 0x9aa3a6, 0xa24b3c], seed)));
}

function addTemple(temple, kit) {
  const put = placer(kit.batches, temple);
  const { width, depth } = temple;
  put('walls', 0, 1.7, 0, width, 3.4, depth, 0xe8d9b8);
  put('slabs', 0, 0.3, 0, width + 1.2, 0.6, depth + 1.2, 0x8c8478);
  put('slabs', 0, 0.14, depth / 2 + 0.9, 2.6, 0.26, 0.8, 0x9a9285);
  put('trim', 0, 1.6, depth / 2 + 0.05, 1.5, 2.4, 0.15, WOOD);
  put('details', 0, 2.86, depth / 2 + 0.22, 2.1, 0.12, 0.48, 0x8c4630);
  [-1, 1].forEach((s) => {
    put('pipes', s * 1.15, 1.15, depth / 2 + 0.85, 0.16, 1.5, 0.16, 0xc9a23a);
    put('lamps', s * 1.15, 1.98, depth / 2 + 0.85, 0.14, 0.14, 0.14, 0xffd570);
  });
  kit.roofs.tile.push(pitchedRoof(temple, width + 2.6, depth + 2.6, 3.2, Math.min(width, depth) * 0.36, true, 0xa04a34));
  addEaves(put, { ...temple, width: width + 0.9, depth: depth + 0.9 }, 3.2, Math.min(width, depth) * 0.36, true, 0x6b3220, true);
  const upper = Math.min(width, depth) * 0.45;
  put('walls', 0, 5.6, 0, upper, 2.4, upper, 0xb5563a);
  kit.roofs.tile.push(pitchedRoof(temple, upper + 1.8, upper + 1.8, 6.6, upper * 0.55, true, 0x8f4a38));
  const flagpole = Math.min(depth / 2 + 5, temple.plot.z1 - 0.25);
  if (flagpole < depth / 2 + 1.7) return; // it would stand in the eaves
  put('columns', 0, 5, flagpole, 0.28, 10, 0.28, 0xc9a23a);
  put('details', 0, 10.12, flagpole, 0.5, 0.24, 0.5, 0xd8b246);
}

let mosqueDomeMat = null;
function addMosque(mosque, kit, scene, materials) {
  const put = placer(kit.batches, mosque);
  const { width, depth, x, z } = mosque;
  put('walls', 0, 3.7, 0, width, 7.4, depth, 0xf4f3ec);
  put('slabs', 0, 7.5, 0, width + 0.8, 0.3, depth + 0.8, 0x5fa777);
  addWindows(put, mosque, 2, 0x5fa777);
  if (!mosqueDomeMat) {
    mosqueDomeMat = materials.paint.clone();
    mosqueDomeMat.color.set(0x4f9a6c);
    mosqueDomeMat.userData.shared = true;
  }
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mosqueDomeMat);
  dome.scale.setScalar(Math.min(width, depth) * 0.24);
  dome.position.set(x, mosque.base + 7.6, z);
  scene.add(dome);
  [-1, 1].forEach((side) => {
    const [across, along] = [side * (width / 2 - 0.6), depth / 2 - 0.6];
    put('columns', across, 7, along, 1.3, 14, 1.3, 0xf4f3ec);
    put('tanks', across, 14.4, along, 1.7, 0.9, 1.7, 0x4f9a6c);
  });
}

function addWarehouse(shed, kit) {
  const put = placer(kit.batches, shed);
  const { width, depth, seed } = shed;
  put('walls', 0, 2.6, 0, width, 5.2, depth, 0xc9c3b4);
  put('steel', 0, 1.9, depth / 2 + 0.05, Math.min(4.5, width * 0.5), 3.8, 0.15, 0x5b6a75);
  put('details', 0, 0.45, 0, width + 0.1, 0.9, depth + 0.1, 0x7d776c);
  const bays = Math.max(2, Math.round(depth / 5));
  for (let i = 0; i <= bays; i++) put('slabs', 0, 2.6, (i / bays - 0.5) * depth, width + 0.3, 5.2, 0.35, 0xb3ada0);
  for (let i = 0; i < bays; i++) put('glass', 0, 4.1, ((i + 0.5) / bays - 0.5) * depth, width + 0.08, 0.8, 2.4, 0x2a3438);
  kit.roofs.sheet.push(pitchedRoof(shed, width + 1.2, depth + 1.2, 5.1, Math.min(width, depth) * 0.15, false, pick([0xa24b3c, 0x9aa3a6, 0x4f7fae], seed)));
}

function addTinShop(shop, kit) {
  const put = placer(kit.batches, shop);
  const { width, depth } = shop;
  const [lower, upper, rust] = [shop.paint ?? 0x2c4a78, shop.paint ? 0x8d2f28 : 0x9db0c4, 0xa8452f];
  put('steel', 0, 1.5, 0, width, 3, depth, lower);
  put('steel', 0, 4.3, 0, width - 0.6, 2.6, depth - 0.6, upper);
  const posts = Math.round(width / 1.2);
  for (let i = 0; i <= posts; i++) put('steel', (i / posts - 0.5) * width, 1.5, depth / 2 + 0.03, 0.06, 3, 0.06, 0x223a5e);
  [0.4, 1.1].forEach((out, i) => put('steel', 0, 3.2 - i * 0.28, depth / 2 + out, width + 0.8, 0.07, 0.86, rust));
  [-1, 1].forEach((s) => put('grills', s * (width / 2 + 0.32), 1.45, depth / 2 + 1.42, 0.05, 2.9, 0.05, 0x45494d));
  put('lamps', 0, 2.98, depth / 2 + 0.72, Math.min(1.1, width * 0.35), 0.07, 0.09, 0xffe9b0);
  put('compound', -width * 0.3, 0.9, depth / 2 + 1.4, width * 0.3, 1.8, 0.2, 0xe9e5da);
  kit.roofs.sheet.push(pitchedRoof(shop, width + 1.6, depth + 1.6, 5.5, 1.5, false, 0x7a5a48));
}

const BLOCK_PAINTS = [0xefe6cf, 0xe9d9b6, 0xf1efe8, 0xd9dfe2, 0xe6c9b0, 0xd5dccb];
const STOREY = 3.5;

const BLOCK_PORCH_REACH = 3.5;
const hasBlockPorch = ({ plot, depth }) => plot.z1 >= depth / 2 + BLOCK_PORCH_REACH;

function addBlock(block, kit) {
  const put = placer(kit.batches, block);
  const { width, depth, seed } = block;
  const floors = blockFloors(block);
  const top = 0.5 + floors * STOREY;
  const paint = pick(BLOCK_PAINTS, hash(block.x, seed));
  const trim = pick(TRIMS, hash(seed, block.z));
  put('walls', 0, top / 2, 0, width, top, depth, paint);
  put('slabs', 0, 0.25, 0, width + 0.2, 0.5, depth + 0.2, 0x8f857a);
  const faces = [[width, depth / 2, (across, out) => [across, out]], [width, -depth / 2, (across, out) => [across, out]],
    [depth, width / 2, (across, out) => [out, across]], [depth, -width / 2, (across, out) => [out, across]]];
  faces.forEach(([length, reach, spot], face) => {
    const bays = Math.max(1, Math.round(length / 4.2));
    const bay = length / bays;
    const out = Math.sign(reach);
    const panel = (batch, across, y, away, w, h, thick, color) => {
      const [px, pz] = spot(across, reach + out * away);
      put(batch, px, y, pz, face < 2 ? w : thick, h, face < 2 ? thick : w, color);
    };
    for (let floor = 0; floor < floors; floor++) {
      const y = 0.5 + floor * STOREY;
      panel('slabs', 0, y + STOREY - 0.18, 0.3, length + 0.8, 0.14, 0.8, trim);
      for (let i = 0; i < bays; i++) {
        const bx = (i + 0.5) * bay - length / 2;
        panel('glass', bx, y + 1.85, 0.04, bay - 1.3, 1.6, 0.12, pick(PANES, hash(i + reach, y)));
        panel('details', bx, y + 1.04, 0.14, bay - 1.1, 0.07, 0.22, 0xe8e4da);
        panel('details', bx, y + 2.7, 0.28, bay - 0.9, 0.07, 0.52, 0xe8e4da);
        if (floor > 0 && face === 0) {
          panel('details', bx, y + 0.9, 0.42, bay - 0.8, 0.05, 0.05, 0xbec3c7);
        }
      }
    }
    for (let i = 0; i <= bays; i++) panel('slabs', (i / bays - 0.5) * length, top / 2, 0.12, 0.4, top, 0.3, trim);
  });
  put('trim', 0, 1.65, depth / 2 + 0.1, 2.6, 2.4, 0.16, WOOD);
  addFlatRoof(put, block, top, trim, kit.roofs, 0.3);
  if (!hasBlockPorch(block)) return;
  put('slabs', 0, 3.3, depth / 2 + 1.7, 6, 0.24, 3.4, 0xf3f0e8);
  put('lamps', 0, 3.12, depth / 2 + 1.9, 0.4, 0.08, 0.2, 0xffe4a0);
  [-2.6, 2.6].forEach((across) => {
    put('columns', across, 1.6, depth / 2 + 3, 0.36, 3.2, 0.36, 0xf6f4ee);
    put('details', across, 0.24, depth / 2 + 3, 0.5, 0.42, 0.5, trim);
  });
}

function addChurch(church, kit) {
  const put = placer(kit.batches, church);
  const { width, depth } = church;
  const height = Math.min(11, 5 + Math.min(width, depth) * 0.3);
  const front = depth / 2;
  put('walls', 0, height / 2, 0, width, height, depth, 0xf5f2e9);
  kit.roofs.tile.push(pitchedRoof(church, width + 1, depth + 1, height, Math.min(width, depth) * 0.4, false, 0xa04a34));
  const tower = Math.min(5, width * 0.3);
  const towerAt = Math.min(front + 0.6, church.plot.z1 - tower / 2 - 0.35);
  put('walls', 0, height * 0.85, towerAt, tower, height * 1.7, tower, 0xfaf8f1);
  put('slabs', 0, height * 1.7, towerAt, tower + 0.7, 0.35, tower + 0.7, 0xc9a86a);
  put('walls', 0, height * 1.7 + 1, towerAt, tower * 0.6, 2, tower * 0.6, 0xfaf8f1);
  put('steel', 0, height * 1.7 + 3.4, towerAt, 0.22, 3, 0.22, 0xe8e4d6);
  put('steel', 0, height * 1.7 + 3.9, towerAt, 1.5, 0.22, 0.22, 0xe8e4d6);
  put('trim', 0, 1.7, towerAt + 0.05 + tower / 2, 1.9, 3, 0.14, WOOD);
  const bays = Math.max(2, Math.floor(depth / 4));
  for (let i = 0; i < bays; i++) [-1, 1].forEach((side) => (
    put('glass', side * (width / 2 + 0.02), height * 0.5, ((i + 0.5) / bays - 0.5) * depth, 0.12, height * 0.45, 1.1, 0x3d5866)));
}

export const isShop = (building) => building.use === 'shop'
  || /Hotel|Restaurant|Food|Thattukada/.test(building.name ?? '')
  || closestOnLine(building.x, building.z, HIGHWAY.centre).distance < HIGHWAY.halfWidth + 32;

function addFoundation(building, kit) {
  const { width, depth, foundation } = building;
  placer(kit.batches, building)('compound', 0, -foundation / 2, 0, width + 0.2, foundation, depth + 0.2, 0x9a8f80);
}

function addBuilding(building, kit, sign, scene, materials) {
  addFoundation(building, kit);
  if (building.use === 'worship') {
    if (/Masjid|Juma/.test(building.name)) addMosque(building, kit, scene, materials);
    else addTemple(building, kit);
  } else if (building.use === 'church') addChurch(building, kit);
  else if (building.use === 'block') {
    addBlock(building, kit);
    if (building.name) sign(building.name.toUpperCase(), '', SIGN_COLORS[0], localFrame(building.x, building.z, building.yaw)(0, building.depth / 2 + (hasBlockPorch(building) ? BLOCK_PORCH_REACH : 0.3)), building.base + 3.9, building.yaw, Math.min(building.width, 11), 1.2);
  } else if (building.use === 'industrial') {
    addWarehouse(building, kit);
    if (building.name) sign(building.name.toUpperCase(), '', SIGN_COLORS[4], localFrame(building.x, building.z, building.yaw)(0, building.depth / 2 + 0.2), building.base + 4.5, building.yaw, Math.min(building.width, 10), 1.2);
  } else if (building.use === 'tinshop') addTinShop(building, kit);
  else if (isShop(building)) addShop(building, kit, sign);
  else if (building.width * building.depth > 260 && building.roof !== 'flat') addWarehouse(building, kit);
  else {
    addHouse(building, kit);
    if (building.name) {
      const at = localFrame(building.x, building.z, building.yaw);
      sign(building.name.toUpperCase(), '', SIGN_COLORS[2], at(0, building.depth / 2 + 0.35), building.base + 3.3, building.yaw, Math.min(building.width, 6), 1.1);
    }
  }
}

function addGate(put, across, along, seed) {
  [-1, 1].forEach((side) => {
    put('compound', across, 1, along + side * 1.85, 0.5, 2, 0.5, 0xe6e1d4);
    put('details', across, 0.16, along + side * 1.85, 0.56, 0.32, 0.56, 0x70695f);
    put('compound', across, 2.06, along + side * 1.85, 0.64, 0.14, 0.64, 0xf4f1e8);
    // Warm entrance pillar lantern
    put('details', across, 2.18, along + side * 1.85, 0.26, 0.08, 0.26, 0x35393d);
    put('lamps', across, 2.34, along + side * 1.85, 0.18, 0.22, 0.18, 0xffe4a0);
    put('details', across, 2.48, along + side * 1.85, 0.24, 0.06, 0.24, 0x35393d);
  });
  const color = pick([0x2b2f33, 0xaab2b7, 0x7a3b2a, 0x2f5d50, 0xd6d9da], seed);
  [0.25, 0.95, 1.65].forEach((y) => put('steel', across, y, along, 0.06, 0.08, 3.2, color));
  for (let i = -7; i <= 7; i++) put('steel', across, 0.95, along + i * 0.22, 0.04, 1.5, 0.05, color);
  // Subtle center latch plate
  put('details', across, 0.95, along, 0.09, 0.22, 0.18, 0x26292c);
}

const WALL_FOOTING = 0.5;
const OPEN_STRETCH = 14;
const WALLED_SHARE = 0.55;
function openPlot(x, z) {
  const [px, pz] = [Math.floor(x / OPEN_STRETCH), Math.floor(z / OPEN_STRETCH)];
  return inPocket(x, z) && hash(px, pz) < WALLED_SHARE ? { x: px, z: pz, seed: 0 } : undefined;
}
const crowdsRoad = (x, z, yaw, lane) => [-2, 0, 2].some((along) => {
  const [px, pz] = localFrame(x, z, yaw)(0, along);
  return roadClearance(px, pz, lane) < 1.2 || closestOnLine(px, pz, lane.points).distance < lane.width / 2 + 0.5;
});

function* buildCompoundWalls(houses, kit, colliders, key) {
  const nearby = createGrid(26);
  houses.forEach((house) => nearby.add(house, house.x, house.z, 34));
  const gated = new Set();
  const houseBehind = (x, z, outX, outZ) => nearby.near(x, z).reduce((best, house) => {
    const dx = house.x - x;
    const dz = house.z - z;
    const behind = dx * outX + dz * outZ;
    const aside = Math.abs(dx * outZ - dz * outX);
    const distance = Math.hypot(dx, dz);
    const fronts = behind > 0 && behind < 24 && aside < house.width / 2 + 5;
    return fronts && distance < best.distance ? { house, distance } : best;
  }, { distance: Infinity }).house;
  const facesGate = (house, x, z) => {
    const away = localFrame(house.x, house.z, house.yaw);
    const reach = Math.hypot(house.x - x, house.z - z);
    const [gx, gz] = away(0, reach);
    return Math.hypot(gx - x, gz - z) < 3;
  };

  const wallsBeside = ({ lane, points }) => frames(resample(points, 4.2)).forEach(({ x, z, y, rx, rz, yaw }) => {
    if (y > 0.2) return;
    [-1, 1].forEach((side) => {
      const offset = side * (lane.width / 2 + 0.95);
      const px = x + rx * offset;
      const pz = z + rz * offset;
      if (Math.hypot(px - HOME.x, pz - HOME.z) < 8.5 || crowdsRoad(px, pz, yaw, lane) || insidePolygon(px, pz, geo.roadside.forecourt) || colliders.blocks(px, pz, 0.6)) return;
      const owner = houseBehind(px, pz, rx * side, rz * side);
      const house = owner ?? openPlot(px, pz);
      if (!house || (isShop(house) && Math.hypot(house.x - px, house.z - pz) < 14)) return;
      const put = placer(kit.batches, { x: px, z: pz, yaw });
      if (owner && !gated.has(house) && facesGate(house, px, pz)) {
        gated.add(house);
        addGate(put, 0, 0, house.seed);
        colliders.add({ x: px, z: pz, hw: 0.2, hd: 2.1, r: yaw });
        return;
      }
      if (house.seed > 0.93) return;
      const height = 1.25 + hash(house.x, 4) * 0.6;
      put('compound', 0, (height - WALL_FOOTING) / 2, 0, 0.18, height + WALL_FOOTING, 4.3, pick(COMPOUND_WALLS, hash(house.z, 6)));
      put('details', 0, 0.1, 0, 0.24, 0.22, 4.3, 0x6f685f);
      put('compound', 0, height + 0.04, 0, 0.28, 0.09, 4.3, 0xb9b4a6);
      put('compound', 0, (height + 0.12) / 2, 2.1, 0.3, height + 0.12, 0.3, 0xc9c4b6);
      put('details', 0, height + 0.09, 2.1, 0.34, 0.06, 0.34, 0xe2ddd0);
      put('compound', 0, height + 0.15, 2.1, 0.38, 0.07, 0.38, 0xb9b4a6);
      colliders.add({ x: px, z: pz, hw: 0.12, hd: 2.15, r: yaw });
    });
  });
  for (const piece of lanesInTile(key).filter(({ lane }) => lane.width < 5.7)) {
    wallsBeside(piece);
    yield;
  }
}

function addHome(scene, colliders, materials) {
  const house = buildHeroHouse(materials);
  const at = localFrame(HOME.x, HOME.z, HOME.yaw);
  const [x, z] = at(0, -(HOME.roadWidth / 2 + 7.2));
  house.position.set(x, heightAt(x, z), z);
  house.rotation.y = HOME.yaw;
  scene.add(house);
  const [cx, cz] = at(0, -(HOME.roadWidth / 2 + 7.2));
  colliders.add({ x: cx, z: cz, hw: 6.1, hd: 6, r: HOME.yaw });
}

function outlineOf(building) {
  const { use, width, depth } = building;
  if (use === 'worship' || use === 'church') return 6;
  if (use === 'block') return 0.5 + blockFloors(building) * STOREY;
  if (use === 'industrial' || use === 'tinshop') return 5.6;
  if (isShop(building)) return 4 + (shopFloors(building) - 1) * 3.4;
  if (width * depth > 260 && building.roof !== 'flat') return 5.6;
  return 0.45 + houseFloors(building) * FLOOR;
}

const DISTANT_ROOFS = { tile: 0x9c5540, sheet: 0x7f8f9c, flat: 0xa9a598 };

export function buildDistantBuildings(scene, { culler, materials }, mapped) {
  const walls = createBatch(unitBox, materials.facade, { far: 1300, chunk: TILE });
  const roofs = createBatch(unitBox, materials.paint, { far: 1300, chunk: TILE });
  selectBuildings(mapped).forEach((building) => {
    const { x, z, yaw, width, depth, roof, base, foundation } = building;
    const height = outlineOf(building);
    walls.place(x, base + (height - foundation) / 2, z, width, height + foundation, depth, yaw, pick(WALL_PAINTS, hash(x, building.seed)));
    roofs.place(x, base + height + 0.5, z, width + 1.2, 1, depth + 1.2, yaw, DISTANT_ROOFS[roof]);
  });
  [walls, roofs].forEach((batch) => batch.build(scene, culler));
}

export function* buildBuildings(scene, context, key, mapped) {
  const { colliders, materials } = context;
  const buildings = selectBuildings(mapped);
  const kit = createKit(scene, context);
  const sign = createSigns(scene, context);
  if (tileKey(HOME.x, HOME.z) === key) addHome(scene, colliders, materials);
  for (const building of buildings) {
    addBuilding(building, kit, sign, scene, materials);
    colliders.add({ x: building.x, z: building.z, hw: building.width / 2, hd: building.depth / 2, r: building.yaw, tall: true });
    yield;
  }
  yield* buildCompoundWalls(buildings, kit, colliders, key);
  yield* kit.build();
  return buildings;
}

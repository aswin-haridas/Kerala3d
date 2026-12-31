import * as THREE from 'three';
import index from './kerala.json' with { type: 'json' };
import { geo, heightAt } from './mapData.js';
import { closestOnSegment } from '../geometry/polyline.js';
import { tileKey } from './tiles.js';
import { createColliders } from '../geometry/grid.js';
import { createSatelliteGround } from './satellite.js';
import { PART, townMaterial } from './keralaLook.js';
import { addFacade, buildTrees, clearOutline, clearRuns, createKeralaTrees, createPalette, DEFAULT_STYLE, placeTrees, ringsOf, roadsNear } from './keralaDetail.js';
import { infillBuildings } from './infill.js';
import { createMountainGround } from '../offroad/ground.js';
import { addRoads, cutRoad, heightsReady, loadHeights, removeRoads, ROAD_SURFACE } from '../offroad/mountains.js';
import { inCamp, MOUNTAIN_STARTS, onHills, FLATS } from '../offroad/region.js';
import { AIRPORT_STARTS, createAirport, inAirport, onAirportBuildingClearance, onAirportClearance } from '../airport/index.js';
import { STADIUM_STARTS, createStadium, inStadium, onStadiumBuildingClearance, onStadiumClearance } from '../stadium/index.js';
import { FORTKOCHI_STARTS, createFortKochi, inFortKochi, onFortKochiBuildingClearance, onFortKochiClearance } from '../fortkochi/index.js';
import { view } from '../render/viewDistance.js';
import { ATTRACTION_STARTS, createAttractions, isCleared } from '../attractions/attractions.js';

export const starts = { ...index.starts, ...MOUNTAIN_STARTS, ...ATTRACTION_STARTS, ...AIRPORT_STARTS, ...STADIUM_STARTS, ...FORTKOCHI_STARTS };
function standsOnLandmark(ring) {
  for (let i = 0; i + 1 < ring.length; i += 2) {
    const [x, z] = [ring[i] / 10, ring[i + 1] / 10];
    if (onAirportBuildingClearance(x, z) || onStadiumBuildingClearance(x, z) || onFortKochiBuildingClearance(x, z)) return true;
  }
  return false;
}
const size = index.cellSize;
const packs = new Set(index.groups);
const original = new Set(geo.tiles);
export const packKey = (i, j) => Math.floor(i / 4) + '_' + Math.floor(j / 4);
const PACK_SPAN = size * 4;
const packCorners = index.groups.map((name) => name.split('_').map(Number));
const extent = (axis, pick) => packCorners.reduce((best, corner) => pick(best, corner[axis]), packCorners[0][axis]);
export const mapBounds = {
  x0: extent(0, Math.min) * PACK_SPAN,
  x1: (extent(0, Math.max) + 1) * PACK_SPAN,
  z0: extent(1, Math.min) * PACK_SPAN,
  z1: (extent(1, Math.max) + 1) * PACK_SPAN,
};
export const inOriginal = (x, z) => original.has(tileKey(x, z));

export function locationLabel(x, z) {
  let best = Infinity,
    label = 'Kerala';
  for (const [name, [u, v]] of Object.entries(starts)) {
    const distance = Math.hypot(x - u, z - v);
    if (distance < best) {
      best = distance;
      label = distance < 3000 ? name : Math.round(distance / 1000) + ' km from ' + name;
    }
  }
  return label;
}

const material = townMaterial();
// Pushed back a little, or walls catch stripes of their own shadow.
const shadowLook = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3 });
const [TARMAC, TRACK, ROAD_LINE] = [0x434649, 0x64625b, 0xf1dfac].map((hex) => new THREE.Color(hex));

const SHARPEST_MITRE = 1.6;
/** How far the road turns from one piece to the next, or null when they are not the same road. */
function joined(a, b) {
  if (!a || !b || a[5] !== b[5] || a[2] !== b[0] || a[3] !== b[1]) return null;
  const [ax, az, bx, bz] = [a[2] - a[0], a[3] - a[1], b[2] - b[0], b[3] - b[1]];
  return THREE.MathUtils.clamp(Math.atan2(ax * bz - az * bx, ax * bx + az * bz), -SHARPEST_MITRE, SHARPEST_MITRE);
}

export function buildCell(records, options) {
  const steps = cellSteps(records, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

const EVEN = 0.015; // metres a road may stray from a straight slope before it is drawn in more pieces
/** Distances and heights along a road where its slope changes, from its pieces. */
export function roadProfile(pieces, length) {
  const step = length / pieces.length;
  const heights = [pieces[0].from, ...pieces.map(({ to }) => to)];
  const profile = [[0, heights[0]]];
  let start = 0;
  for (let end = 2; end < heights.length; end++) {
    const slope = (heights[end] - heights[start]) / (end - start);
    let even = true;
    for (let i = start + 1; i < end && even; i++) even = Math.abs(heights[start] + slope * (i - start) - heights[i]) < EVEN;
    if (even) continue;
    start = end - 1;
    profile.push([start * step, heights[start]]);
  }
  profile.push([length, heights.at(-1)]);
  return profile;
}

/** A cell's mapped roads and buildings, then the houses invented for its empty plots. */
export const cellRecords = (mapped, key) => [...mapped, ...infillBuildings(mapped, key)];

/** The road pieces a cell draws, as [x, z, u, v, width, place] in metres. */
export function cellRoads(records) {
  const roads = [];
  for (const [place, record] of records.entries()) {
    if (record[0] <= 0) continue;
    for (let i = 1; i + 3 < record.length; i += 2) {
      const [x, z, u, v] = record.slice(i, i + 4).map((n) => n / 10);
      if ((x === u && z === v) || inOriginal((x + u) / 2, (z + v) / 2)) continue;
      if (onAirportClearance((x + u) / 2, (z + v) / 2) || onStadiumClearance((x + u) / 2, (z + v) / 2)) continue;
      roads.push([x, z, u, v, record[0] / 10, place]);
    }
  }
  return roads;
}

const ROADS_AT_ONCE = 30;
const BUILDINGS_AT_ONCE = 15;
const STEEPEST_PLOT = 3; // metres of fall across an invented house
const PALM_LINE = 900;
/** Builds a cell a little at a time, so that a big town does not hold up a frame. */
function* cellSteps(records, { style = DEFAULT_STYLE, remove = [], trees: treeLooks = {}, mappedCount = records.length } = {}) {
  const palette = createPalette(style);
  const corners = [];
  const positions = [],
    shades = [],
    parts = [];
  const roads = cellRoads(records);
  const colliders = createColliders();
  const [originX, originZ] = (records[0][0] > 0 ? records[0].slice(1, 3) : records[0][1]).map((n) => Math.round(n / 10));
  let wall = null;
  let ground = 0;
  let onHillside = false;
  const cuts = [];
  const partOf = (color) => {
    if (color === palette.window) return PART.window;
    if (palette.roofs.includes(color)) return PART.roof;
    return color === palette.trim || palette.walls.includes(color) ? PART.wall : PART.road;
  };
  function triangle(a, b, c, color) {
    const part = onHillside ? PART.hillRoad : partOf(color);
    const low = Math.min(a[1], b[1], c[1]);
    const high = Math.max(a[1], b[1], c[1]);
    for (const [x, y, z] of [a, b, c]) {
      positions.push(x - originX, y, z - originZ);
      parts.push(part, part === PART.window ? (y - low) / (high - low) : y - ground);
    }
    const { r, g, b: blue } = part === PART.window ? wall : color;
    for (let i = 0; i < 3; i++) shades.push(r, g, blue);
  }
  /** A band along the current road, between two distances along it and offset to one side. */
  function strip({ x, z, dx, dz, profile }, from, to, offset, width, y, color) {
    const across = (d, height, side) => [x + dx * d - dz * (offset + side), height + y, z + dz * d + dx * (offset + side)];
    const last = profile.length - 1;
    for (let i = 0; i < last; i++) {
      const [[start, low], [end, high]] = [profile[i], profile[i + 1]];
      const [near, far] = [i ? Math.max(from, start) : from, i < last - 1 ? Math.min(to, end) : to];
      if (near >= far) continue;
      const heightOf = (d) => low + ((high - low) * (d - start)) / (end - start);
      const a = across(near, heightOf(near), width / 2),
        b = across(near, heightOf(near), -width / 2),
        c = across(far, heightOf(far), -width / 2),
        d = across(far, heightOf(far), width / 2);
      triangle(a, b, c, color);
      triangle(a, c, d, color);
    }
  }
  /** A round joint. Given the rise per metre of each road that ends here, it lies along the lowest of them. */
  function disc(x, z, radius, y, color, rises = []) {
    const at = (i) => {
      const [dx, dz] = [Math.cos((i * Math.PI) / 4) * radius, Math.sin((i * Math.PI) / 4) * radius];
      const rise = rises.length ? Math.min(...rises.map(([east, south]) => east * dx + south * dz)) : 0;
      return [x + dx, heightAt(x, z) + y + rise, z + dz];
    };
    for (let i = 1; i < 7; i++) triangle(at(0), at(i + 1), at(i), color);
  }
  const removed = new Set(remove);
  const near = roadsNear(roads);
  const cutAt = [];
  const cutOf = (n) => {
    const [x, z, u, v] = roads[n];
    return cutAt[n] ??= onHills((x + u) / 2, (z + v) / 2) && cutRoad(roads[n]);
  };
  const riseOf = ({ from, to, dx, dz }) => [dx, dz].map((along) => ((to - from) * along) / (dx * dx + dz * dz));
  for (const [n, [x, z, u, v, width, place]] of roads.entries()) {
    if (n % ROADS_AT_ONCE === 0) yield;
    const length = Math.hypot(u - x, v - z);
    const [dx, dz] = [(u - x) / length, (v - z) / length];
    const cut = cutOf(n);
    onHillside = Boolean(cut);
    if (cut) cuts.push(cut);
    if (cut && cut[0].unpaved) continue; // worn into the ground instead
    const road = { x, z, dx, dz, profile: cut ? roadProfile(cut, length) : [[0, heightAt(x, z)], [length, heightAt(u, v)]] };
    const isTrack = width < 3.5;
    const [level, color] = isTrack ? [0.035, TRACK] : [ROAD_SURFACE, TARMAC];
    const before = joined(roads[n - 1], roads[n]);
    const after = joined(roads[n], roads[n + 1]);
    // On a slope, a side road would stick out above the wider road it meets, so it stops at the edge.
    const open = cut ? clearRuns([x, z], [dx, dz], length, place, (a, b) => near(a, b).filter((other) => other[4] > width)) : [[0, length]];
    for (const [from, to] of open) strip(road, from, to, 0, width, level, color);
    if (before === null && open[0]?.[0] === 0) disc(x, z, width / 2, level, color, cut ? [riseOf(cut[0])] : []);
    if (open.at(-1)?.[1] === length) {
      const next = after !== null && cutOf(n + 1);
      disc(u, v, width / 2, level, color, cut ? [cut.at(-1), ...(next ? [next[0]] : [])].map(riseOf) : []);
    }
    if (width < 6) continue;
    const paint = (offset, thickness, height, pieces) => {
      // Lines on the inside of a bend stop short and lines on the outside run on, so they meet at the corner.
      const [skip, trim] = [before, after].map((turn) => offset * Math.tan((turn ?? 0) / 2));
      const [px, pz] = [x - dz * offset + dx * skip, z + dx * offset + dz * skip];
      for (const [from, to] of pieces([px, pz], length - skip - trim)) strip(road, skip + from, skip + to, offset, thickness, height, ROAD_LINE);
    };
    const clear = (start, reach) => (reach > 0 ? clearRuns(start, [dx, dz], reach, place, near) : []);
    paint(0, 0.12, 0.065, (start, reach) => clear(start, reach).flatMap(([from, to]) => {
      const dashes = [];
      for (let d = from + 1; d + 2 < to; d += 8) dashes.push([d, d + 2]);
      return dashes;
    }));
    for (const side of [-1, 1]) paint(side * (width / 2 - 0.4), 0.15, 0.07, clear);
  }
  onHillside = false;
  for (const [place, record] of records.entries()) {
    if (removed.has(place) || record[0] > 0) continue;
    if (place % BUILDINGS_AT_ONCE === 0) yield;
    const value = record[0] / 10;
    if (inOriginal(record[1][0] / 10, record[1][1] / 10) || isCleared(record[1][0] / 10, record[1][1] / 10)) continue;
    if (standsOnLandmark(record[1])) continue;
    const mapped = ringsOf(record);
    const outline = clearOutline(mapped, near);
    if (!outline.length) continue;
    const rings = outline.map((ring) => ring.map(([x, z]) => new THREE.Vector2(x, z)));
    const levels = rings[0].map(({ x, y }) => heightAt(x, y));
    const base = Math.min(...levels);
    const floor = Math.max(...levels);
    if (place >= mappedCount && floor - base > STEEPEST_PLOT) continue;
    const foot = base - (onHills(rings[0][0].x, rings[0][0].y) ? 1.5 : 0.2); // the ground between corners can dip
    const top = floor - value;
    const shade = Math.abs(record[1][0]) % 4;
    wall = palette.walls[shade];
    ground = floor;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const { x, y: z } = ring[i],
          { x: u, y: v } = ring[(i + 1) % ring.length];
        const a = [x, foot, z],
          b = [u, foot, v],
          c = [u, top, v],
          d = [x, top, z];
        triangle(a, b, c, palette.walls[shade]);
        triangle(a, c, d, palette.walls[shade]);
        colliders.add({
          x: (x + u) / 2,
          z: (z + v) / 2,
          hw: Math.hypot(u - x, v - z) / 2,
          hd: 0.1,
          tall: true,
          r: Math.atan2(z - v, u - x),
        });
      }
    }
    addFacade(rings[0], floor, top - floor, palette, triangle);
    corners.push([rings[0][0].x, rings[0][0].y]);
    const faces = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
    const points = rings.flat().map((p) => [p.x, top, p.y]);
    for (const [a, b, c] of faces) triangle(points[a], points[c], points[b], palette.roofs[shade % 2]);
  }
  yield;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  geometry.setAttribute('part', new THREE.Float32BufferAttribute(parts, 2));
  yield;
  geometry.computeVertexNormals();
  yield;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.customDepthMaterial = shadowLook;
  mesh.position.set(originX, 0, originZ);
  mesh.receiveShadow = true;
  const palms = heightAt(originX, originZ) > PALM_LINE ? 0 : style.trees; // coconuts do not grow that high
  const spots = placeTrees(roads, corners, colliders, palms).filter(
    ([tx, tz]) => !onAirportClearance(tx, tz) && !onStadiumClearance(tx, tz) && !onFortKochiClearance(tx, tz),
  );
  yield;
  const trees = buildTrees(spots, treeLooks, heightAt, originX, originZ);
  trees.forEach((group) => mesh.add(group));
  return { mesh, roads, cuts, colliders, trees, spots };
}

async function download(name, signal) {
  const response = await fetch('kerala/' + name + '.bin', { signal });
  if (!response.ok) throw Error('Kerala pack ' + name + ' HTTP ' + response.status);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
}

export function nearestRoad(records, x, z) {
  let best = { distance: Infinity };
  for (const record of records) {
    if (record[0] < 0) continue;
    for (let i = 1; i + 3 < record.length; i += 2) {
      const [ax, az, bx, bz] = record.slice(i, i + 4).map((n) => n / 10);
      if (inOriginal((ax + bx) / 2, (az + bz) / 2)) continue;
      const hit = closestOnSegment(x, z, [ax, az], [bx, bz]);
      if (hit.distance < best.distance) best = hit;
    }
  }
  return best;
}

const ROAD_SEARCH = 1000;
export async function findRoad(x, z) {
  const names = new Set([-ROAD_SEARCH, ROAD_SEARCH].flatMap((dx) => [-ROAD_SEARCH, ROAD_SEARCH]
    .map((dz) => packKey(Math.floor((x + dx) / size), Math.floor((z + dz) / size)))));
  const found = await Promise.all([...names].filter((name) => packs.has(name))
    .map(async (name) => nearestRoad(Object.values(await download(name)).flat(), x, z)));
  return found.reduce((best, hit) => (hit.distance < best.distance ? hit : best), { distance: Infinity });
}

const KEEP_ROAD_PACKS = 120;
const ROAD_PACKS_AT_ONCE = 6;
const MAJOR_ROAD_WIDTH = 55;

function roadPaths(records, originX, originZ) {
  const major = new Path2D();
  const minor = new Path2D();
  for (const record of records) {
    if (record[0] < 0) continue;
    const path = record[0] >= MAJOR_ROAD_WIDTH ? major : minor;
    path.moveTo(record[1] / 10 - originX, record[2] / 10 - originZ);
    for (let i = 3; i < record.length; i += 2) path.lineTo(record[i] / 10 - originX, record[i + 1] / 10 - originZ);
  }
  return { origin: [originX, originZ], major, minor };
}

export function packRoads(onLoad) {
  const loaded = new Map();
  let loading = 0;

  async function load(name) {
    loading++;
    loaded.set(name, {});
    try {
      const cells = Object.entries(await download(name)).map(([key, records]) => {
        const [i, j] = key.split('_').map(Number);
        return roadPaths(records, i * size, j * size);
      });
      loaded.set(name, { cells });
    } catch (error) {
      console.error(error);
      loaded.set(name, { retryAt: performance.now() + 15000 });
    } finally {
      loading--;
      onLoad();
    }
  }

  return ({ x0, x1, z0, z1 }) => {
    const visible = [];
    for (let i = Math.floor(x0 / PACK_SPAN); i <= Math.floor(x1 / PACK_SPAN); i++) {
      for (let j = Math.floor(z0 / PACK_SPAN); j <= Math.floor(z1 / PACK_SPAN); j++) {
        const name = `${i}_${j}`;
        if (!packs.has(name)) continue;
        const entry = loaded.get(name);
        if ((!entry || entry.retryAt < performance.now()) && loading < ROAD_PACKS_AT_ONCE) load(name);
        if (!entry?.cells) continue;
        loaded.delete(name);
        loaded.set(name, entry);
        visible.push(...entry.cells.filter(({ origin: [x, z] }) => x < x1 && x + size > x0 && z < z1 && z + size > z0));
      }
    }
    while (loaded.size > KEEP_ROAD_PACKS) loaded.delete(loaded.keys().next().value);
    return visible;
  };
}

async function readDetail(name, fallback) {
  try {
    const response = await fetch(`kerala/${name}.json`);
    if (!response.ok) throw new Error(`Kerala ${name}: ${response.status}`);
    return await response.json();
  } catch (error) {
    console.error(error);
    return fallback;
  }
}

async function loadDetails() {
  const [styles, fixes] = await Promise.all([readDetail('styles', {}), readDetail('fixes', {})]);
  const current = fixes.source === index.sourceSHA256;
  return (pack, cell) => ({
    style: styles[pack],
    remove: current ? fixes.remove[cell] : undefined,
  });
}
const MOUNTAIN_REACH = 300;
const HEIGHTS_BEYOND_VIEW = 2000;

export function expandWorld(scene, stream, onRoadsChanged, { species, uTime }) {
  const active = new Map(),
    cache = new Map();
  const plain = new THREE.MeshLambertMaterial({ color: 0x819765 });
  for (const { x0, x1, z0, z1 } of FLATS) {
    const land = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), plain);
    land.position.set((x0 + x1) / 2, -0.4, (z0 + z1) / 2);
    land.receiveShadow = true;
    scene.add(land);
  }
  const showSatelliteAround = createSatelliteGround(scene);
  const trees = createKeralaTrees(scene, species, uTime);
  const attractions = createAttractions(scene);
  let pending = false;
  let missing = false;
  let job = null;
  let detailFor = null;
  const details = loadDetails().then((lookUp) => { detailFor = lookUp; });
  const cellReady = (i, j) => {
    const name = packKey(i, j);
    const data = cache.get(name)?.data;
    return !packs.has(name) || active.has(i + '_' + j) || (data && !data[i + '_' + j]);
  };
  // Mountain roads are cut into the ground, so the ground waits for every road that could reach it.
  const mountainsReady = (x, z) => heightsReady(x, z, MOUNTAIN_REACH) && [-MOUNTAIN_REACH, MOUNTAIN_REACH].every((dx) => (
    [-MOUNTAIN_REACH, MOUNTAIN_REACH].every((dz) => cellReady(Math.floor((x + dx) / size), Math.floor((z + dz) / size)))
  ));
  const mountains = createMountainGround(scene, species, {
    uTime,
    isReady: (x, z, span) => heightsReady(x + span / 2, z + span / 2, span / 2) && [0, span].every((dx) => [0, span].every((dz) => cellReady(Math.floor((x + dx) / size), Math.floor((z + dz) / size)))),
    isBlocked: (x, z) => inCamp(x, z, 8) || !!active.get(Math.floor(x / size) + '_' + Math.floor(z / size))?.colliders.blocks(x, z, 2.5),
  });
  const airport = createAirport(scene);
  const stadium = createStadium(scene);
  const fortKochi = createFortKochi(scene);
  const keep = new Set();
  const used = new Set();
  const cellCentres = new Map();
  let cachedReach = -1;
  let cachedSteps = [];
  function stepsFor(reach) {
    if (reach === cachedReach) return cachedSteps;
    cachedReach = reach;
    cachedSteps = Array.from({ length: reach * 2 + 1 }, (_, n) => n - reach).sort((a, b) => Math.abs(a) - Math.abs(b));
    return cachedSteps;
  }
  function pushAll(target, source) {
    for (let k = 0; k < source.length; k++) target.push(source[k]);
  }
  function work(budget) {
    const deadline = performance.now() + budget;
    let step;
    do step = job.steps.next(); while (!step.done && performance.now() < deadline);
    if (!step.done) return false;
    active.set(job.key, step.value);
    const sep = job.key.indexOf('_');
    const ci = Number(job.key.slice(0, sep));
    const cj = Number(job.key.slice(sep + 1));
    cellCentres.set(job.key, [(ci + 0.5) * size, (cj + 0.5) * size]);
    addRoads(job.key, step.value.cuts);
    scene.add(step.value.mesh);
    job = null;
    return true;
  }
  const cellBehindMargin = size * 0.78;
  function update(x, z, showAll, budget = 0, ...args) {
    stream.update(x, z, showAll, budget, ...args);
    airport.update(x, z);
    stadium.update(x, z);
    fortKochi.update(x, z);
    const viewCam = !showAll ? args[0] ?? null : null;
    showSatelliteAround(x, z, viewCam);
    attractions.update(x, z, viewCam);
    const i = Math.floor(x / size),
      j = Math.floor(z / size);
    keep.clear();
    used.clear();
    pending = false;
    missing = false;
    loadHeights(x, z, view.far + HEIGHTS_BEYOND_VIEW);
    if (!heightsReady(x, z)) pending = true;
    let built = false;
    let dropped = false;
    const steps = stepsFor(view.cells);
    for (let si = 0; si < steps.length; si++) {
      const di = steps[si];
      for (let sj = 0; sj < steps.length; sj++) {
        const dj = steps[sj];
        const a = i + di,
          b = j + dj,
          key = a + '_' + b,
          name = packKey(a, b);
        if (!packs.has(name)) continue;
        keep.add(key);
        used.add(name);
        let entry = cache.get(name);
        if (!entry || entry.retryAt < Date.now()) {
          const controller = new AbortController();
          entry = { controller, failed: !!entry };
          cache.set(name, entry);
          Promise.all([download(name, controller.signal), details])
            .then(([data]) => {
              entry.data = data;
              entry.failed = false;
            })
            .catch((err) => {
              if (controller.signal.aborted) return;
              console.error(err);
              entry.failed = true;
              entry.retryAt = Date.now() + 15000;
            });
        }
        if (!di && !dj && entry.failed) missing = true;
        if (active.has(key)) continue;
        if (!entry.data) {
          if (!di && !dj && !entry.retryAt) pending = true;
          continue;
        }
        if (!entry.data[key]) continue;
        if (!di && !dj) pending = true;
        if (job || !heightsReady((a + 0.5) * size, (b + 0.5) * size, size)) continue;
        job = { key, steps: cellSteps(cellRecords(entry.data[key], key), { ...detailFor(name, key), trees: trees.looks, mappedCount: entry.data[key].length }) };
      }
    }
    if (job) built = work(budget);
    let cullBehind = false;
    let camX = 0;
    let camZ = 0;
    let fx = 0;
    let fz = 0;
    if (viewCam) {
      const e = viewCam.matrixWorld.elements;
      const rx = -e[8];
      const rz = -e[10];
      const len = Math.sqrt(rx * rx + rz * rz);
      if (len >= 0.25) {
        cullBehind = true;
        camX = viewCam.position.x;
        camZ = viewCam.position.z;
        fx = rx / len;
        fz = rz / len;
      }
    }
    for (const [key, cell] of active) {
      if (!keep.has(key)) {
        scene.remove(cell.mesh);
        cell.mesh.geometry.dispose();
        cell.trees.forEach((mesh) => mesh.dispose());
        active.delete(key);
        cellCentres.delete(key);
        removeRoads(key);
        dropped = true;
        continue;
      }
      let visible = true;
      if (cullBehind) {
        const centre = cellCentres.get(key);
        if (centre) {
          const dot = (centre[0] - camX) * fx + (centre[1] - camZ) * fz;
          visible = dot > -cellBehindMargin;
        }
      }
      cell.mesh.visible = visible;
      const cellTrees = cell.trees;
      for (let t = 0; t < cellTrees.length; t++) cellTrees[t].visible = visible;
    }
    if (onHills(x, z) && !mountainsReady(x, z)) pending = true;
    else mountains.update(x, z, viewCam);
    trees.update(x, z, active, built || dropped, viewCam);
    if (built || dropped) onRoadsChanged([...active.values()].map((cell) => cell.roads));
    for (const [name, entry] of cache)
      if (!used.has(name)) {
        entry.controller.abort();
        cache.delete(name);
      }
  }
  const nearMargin = size * 0.75;
  return {
    ...stream,
    update,
    tickAirport: (x, z, t, dt, lightState) => airport.update(x, z, t, dt, lightState),
    tickStadium: (x, z, t, dt, lightState) => stadium.update(x, z, t, dt, lightState),
    tickFortKochi: (x, z, t, dt, lightState) => fortKochi.update(x, z, t, dt, lightState),
    canDrive(x, z) {
      if (inOriginal(x, z) || inAirport(x, z) || inStadium(x, z) || inFortKochi(x, z)) return true;
      if (onHills(x, z)) return mountainsReady(x, z);
      const i = Math.floor(x / size),
        j = Math.floor(z / size);
      return !packs.has(packKey(i, j)) || !!cache.get(packKey(i, j))?.data;
    },
    loadedShare: (range) => (pending ? 0 : stream.loadedShare(range)),
    isReady: (range) => !pending && stream.isReady(range),
    isMissing: (range) => missing || stream.isMissing(range),
    near(x, z) {
      const results = stream.near(x, z);
      for (const [key, cell] of active) {
        const centre = cellCentres.get(key);
        if (centre && (Math.abs(x - centre[0]) > nearMargin || Math.abs(z - centre[1]) > nearMargin)) continue;
        pushAll(results, cell.colliders.near(x, z));
      }
      pushAll(results, mountains.near(x, z));
      pushAll(results, attractions.near(x, z));
      pushAll(results, airport.near(x, z));
      pushAll(results, stadium.near(x, z));
      pushAll(results, fortKochi.near(x, z));
      return results;
    },
    drawRoads(ctx, mapX, mapZ, scale) {
      ctx.strokeStyle = '#bcc7bd';
      ctx.lineCap = 'round';
      for (const cell of active.values())
        for (const [x, z, u, v, w] of cell.roads) {
          const a = mapX(x),
            b = mapZ(z),
            c = mapX(u),
            d = mapZ(v);
          if (
            Math.max(a, c) < 0 ||
            Math.max(b, d) < 0 ||
            Math.min(a, c) > ctx.canvas.width ||
            Math.min(b, d) > ctx.canvas.height
          )
            continue;
          ctx.lineWidth = Math.max(2, w * scale);
          ctx.beginPath();
          ctx.moveTo(a, b);
          ctx.lineTo(c, d);
          ctx.stroke();
        }
      airport.drawMap(ctx, mapX, mapZ, scale);
      stadium.drawMap(ctx, mapX, mapZ, scale);
      fortKochi.drawMap(ctx, mapX, mapZ, scale);
    },
  };
}

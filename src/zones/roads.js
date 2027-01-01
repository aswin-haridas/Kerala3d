import * as THREE from 'three';
import { geo, heightAt, HIGHWAY, MEDIAN, U_TURNS } from '../world/mapData.js';
import { KEEP_SHARE_BELOW } from '../render/sunShare.js';
import { localFrame } from '../render/batch.js';
import { createGrid, overlapsBox } from '../geometry/grid.js';
import { tileKey } from '../world/tiles.js';
import { closestOnLine, closestOnSegment, frames, insidePolygon, lineLength, offsetLine, resample, roadHeight, smooth } from '../geometry/polyline.js';
import { beam, hash, strip, sweep, sweepInPieces } from '../geometry/shapes.js';
import { addSpread, createBatch } from '../world/onGround.js';
import { createTexture, normalMapFromCanvas } from './materials.js';
import { createSignTexture } from '../render/textures.js';

const LANE_STEP = 3;

function runsWhere(points, keep) {
  const runs = [[]];
  points.forEach((p) => {
    if (keep(p)) runs.at(-1).push(p);
    else if (runs.at(-1).length) runs.push([]);
  });
  return runs.filter((run) => run.length > 1);
}

const largeFootprints = createGrid(30);
[...geo.sheds.filter((shed) => !shed.open), ...geo.largeFootprints].forEach(({ x, z, w, d, r }) => (
  largeFootprints.add({ x, z, hw: w / 2, hd: d / 2, r }, x, z, Math.hypot(w, d) / 2 + 2)
));

const isOpenGround = ([x, z]) => !largeFootprints.near(x, z).some((box) => overlapsBox(x, z, 1.4, box));

export const LANES = geo.roads.flatMap((road) => (
  runsWhere(smooth(resample(road.points, LANE_STEP), 3), isOpenGround).map((points) => ({ ...road, points }))
)).filter((lane) => lineLength(lane.points) > 6);

const segments = createGrid(30);
const indexLine = (points, halfWidth, owner) => {
  const reach = Math.max(halfWidth + 12, 16);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const halfSeg = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
    segments.add({ a, b, halfWidth, owner }, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, reach + halfSeg);
  }
};
LANES.forEach((lane) => indexLine(lane.points, lane.width / 2, lane));
indexLine(HIGHWAY.centre, HIGHWAY.halfWidth, HIGHWAY);

export const roadSegmentsNear = (x, z) => segments.near(x, z);

export function roadClearance(x, z, ignored) {
  return segments.near(x, z)
    .filter(({ owner }) => owner !== ignored)
    .reduce((least, { a, b, halfWidth }) => Math.min(least, closestOnSegment(x, z, a, b).distance - halfWidth), Infinity);
}

const LOOK_STEP = 14;
/** Road points near a footprint, as circles in the footprint's own axes. */
export function roadSpots({ x, z, yaw, width, depth }, margin) {
  const at = localFrame(x, z, yaw);
  const found = new Set();
  const [across, along] = [width, depth].map((size) => Math.ceil(size / LOOK_STEP));
  for (let i = 0; i <= across; i++) {
    for (let j = 0; j <= along; j++) segments.near(...at((i / across - 0.5) * width, (j / along - 0.5) * depth)).forEach((segment) => found.add(segment));
  }
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  return [...found].flatMap(({ a, b, halfWidth }) => {
    const quarter = Math.hypot(b[0] - a[0], b[1] - a[1]) / 4;
    const reach = Math.hypot(halfWidth + margin, quarter); // the circles still cover the road where they meet
    return [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b].map((p) => {
      const [dx, dz] = [p[0] - x, p[1] - z];
      return { x: dx * cos - dz * sin, z: dx * sin + dz * cos, reach };
    }).filter((spot) => Math.abs(spot.x) < width / 2 + reach && Math.abs(spot.z) < depth / 2 + reach);
  });
}

/** Whether a footprint keeps `margin` metres away from every road. */
export const clearsRoads = (footprint, margin) => roadSpots(footprint, margin).every(({ x, z, reach }) => (
  Math.hypot(Math.max(0, Math.abs(x) - footprint.width / 2), Math.max(0, Math.abs(z) - footprint.depth / 2)) >= reach
));

const HIGHEST_STEP = 0.7;
export function groundHeight(x, z, from) {
  const land = heightAt(x, z);
  return land + roadHeight(x, z, segments.near(x, z), from - land + HIGHEST_STEP);
}

export const HIGHWAY_SURFACE = 0.08;
export const LANE_SURFACE = 0.06;
const onPavedCorner = (x, z) => [geo.junction.apron, geo.junction.pavers].some((polygon) => insidePolygon(x, z, polygon));
export function surfaceHeight(x, z) {
  return segments.near(x, z)
    .filter(({ a, b, halfWidth }) => closestOnSegment(x, z, a, b).distance < halfWidth)
    .reduce((height, { owner }) => Math.max(height, owner === HIGHWAY ? HIGHWAY_SURFACE : LANE_SURFACE), onPavedCorner(x, z) ? LANE_SURFACE : 0);
}

const BRIDGE_ZONES = (geo.bridges ?? []).filter((bridge) => bridge.pts?.length >= 2).map((bridge) => {
  const [xs, zs] = [0, 1].map((axis) => bridge.pts.map((p) => p[axis]));
  const pad = Math.max(12, (bridge.width ?? 8) + 6);
  return {
    name: bridge.name ?? '',
    kind: bridge.kind ?? 'road',
    isMajorRiver: /marthanda varma|mangalapuzha/i.test(bridge.name ?? ''),
    pts: bridge.pts,
    pad,
    x0: Math.min(...xs) - pad,
    x1: Math.max(...xs) + pad,
    z0: Math.min(...zs) - pad,
    z1: Math.max(...zs) + pad,
  };
});
const nearBridge = (x, z, onlyMajor = false) => BRIDGE_ZONES.some((zone) => (
  (!onlyMajor || zone.isMajorRiver)
  && x >= zone.x0 && x <= zone.x1 && z >= zone.z0 && z <= zone.z1
  && closestOnLine(x, z, zone.pts).distance < zone.pad
));
const onMajorRiverBridge = (x, z) => nearBridge(x, z, true);
const onAnyBridge = (x, z) => nearBridge(x, z, false);

const RAISED = 0.35;
const DECK_THICKNESS = 0.9;
const RAIL_CLEARANCE = 6;
const nearRailway = ([x, z], reach) => geo.railTracks.some((track) => closestOnLine(x, z, track).distance < reach);

function ribbon(edge, bottomOf) {
  const positions = [];
  const indices = [];
  edge.forEach((p, i) => {
    positions.push(p[0], p[2], p[1], p[0], bottomOf(p), p[1]);
    if (i > 0) indices.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((positions.length / 3) * 2).fill(0), 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function buildFlyovers(scene, { materials, colliders }) {
  const solid = materials.concrete.clone();
  solid.side = THREE.DoubleSide;
  const raised = [{ points: HIGHWAY.centre, halfWidth: HIGHWAY.halfWidth + 0.6, owner: HIGHWAY }, ...LANES.map((lane) => ({ points: lane.points, halfWidth: lane.width / 2 + 0.3, owner: lane }))]
    .flatMap(({ points, ...road }) => runsWhere(points, (p) => p[2] > RAISED).map((run) => ({ run, ...road })));
  const pieces = raised.flatMap(({ run, halfWidth, owner }) => {
    const spans = (p) => p[2] > DECK_THICKNESS && (nearRailway(p, halfWidth + RAIL_CLEARANCE) || onMajorRiverBridge(p[0], p[1]));
    const deck = sweep(run, [[halfWidth, -DECK_THICKNESS], [-halfWidth, -DECK_THICKNESS]]);
    const sides = [-1, 1].flatMap((side) => {
      const edge = offsetLine(run, side * halfWidth);
      const free = (p) => roadClearance(p[0], p[1], owner) > 0.4 && !onMajorRiverBridge(p[0], p[1]);
      const barriers = runsWhere(edge, free);
      barriers.forEach((barrier) => frames(barrier).slice(1).forEach(({ x, z, yaw }, i) => {
        const before = barrier[i];
        colliders.add({ x: (x + before[0]) / 2, z: (z + before[1]) / 2, hw: 0.15, hd: Math.hypot(x - before[0], z - before[1]) / 2, r: yaw });
      }));
      return [
        ribbon(edge, (p) => (spans(p) ? p[2] - DECK_THICKNESS : 0)),
        ...barriers.map((barrier) => sweep(barrier, beam(0.24, -0.1, 0.95))),
      ];
    });
    return [deck, ...sides];
  });
  addSpread(scene, pieces, solid, { castShadow: true });
}

export function buildTileRoads(scene, materials, key) {
  const pieces = lanesInTile(key);
  const surfaces = (pavers) => pieces
    .filter(({ lane }) => lane.pavers === pavers)
    .map(({ lane, points }) => sweep(points, strip(lane.width, 0.06), lane.pavers ? { planar: 4 } : {}));
  addSpread(scene, surfaces(false), materials.lane);
  addSpread(scene, surfaces(true), materials.paver);
  const shoulders = pieces.flatMap(({ lane, points }) => (
    runsWhere(points, (p) => !p[2] || roadClearance(p[0], p[1], lane) > 0.5).map((run) => sweep(run, strip(lane.width + 1.5, 0.035)))
  ));
  const edging = new THREE.Group(); // too thin to see from far away
  scene.add(edging);
  scene.userData.edging = edging;
  addSpread(edging, shoulders, materials.shoulder);

  const verges = pieces.flatMap(({ lane, points }) => (
    runsWhere(points, ([x, z]) => roadClearance(x, z, lane) > 0.3)
      .map((run) => sweep(run, strip(lane.width + 0.5, 0.068)))
  ));
  addSpread(edging, verges, materials.verge);

  const lines = pieces.filter(({ lane }) => lane.width > 5 && !lane.pavers && !lane.unmarked).flatMap(({ lane, points }) => [-1, 1].flatMap((side) => {
    const edge = offsetLine(points, side * (lane.width / 2 - 0.22));
    return runsWhere(edge, ([x, z]) => roadClearance(x, z, lane) > 0.3).map((run) => sweep(run, strip(0.1, 0.075)));
  }));
  addSpread(edging, lines, materials.marking);
}

const kerbTexture = () => createTexture(256, 512, (ctx, random) => {
  ctx.fillStyle = '#3a3934';
  ctx.fillRect(0, 0, 256, 512);
  ctx.fillStyle = '#b99a45';
  ctx.fillRect(0, 0, 256, 256);
  const stains = ['rgba(112,106,94,0.35)', 'rgba(54,48,40,0.28)', 'rgba(132,96,62,0.3)'];
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = stains[i % 3];
    const size = 1 + random() ** 3 * 22;
    ctx.fillRect(random() * 256, random() * 512, size, size * (0.4 + random()));
  }
});

function dashes(points, length, gap) {
  const fine = resample(points, 1);
  const result = [];
  for (let i = 0; i + length < fine.length; i += length + gap) result.push(fine.slice(i, i + length + 1));
  return result;
}

function buildHighway(scene, materials) {
  const { centre, carriagewayWidth, carriagewayOffset, medianWidth, halfWidth } = HIGHWAY;
  addSpread(scene, sweepInPieces(centre, strip(halfWidth * 2 + 3.4, 0.045)), materials.shoulder);
  addSpread(scene, [-1, 1].flatMap((side) => sweepInPieces(centre, strip(carriagewayWidth, 0.08, side * carriagewayOffset))), materials.lane);

  addSpread(scene, MEDIAN.gaps.flatMap((gap) => sweepInPieces(gap, strip(medianWidth + 0.15, HIGHWAY_SURFACE + 0.002), { planar: 4 })), materials.asphalt);

  const edgeLines = [-1, 1].flatMap((side) => [-1, 1].flatMap((edge) => (
    (side === edge ? [centre] : MEDIAN.solids).flatMap((run) => (
      sweepInPieces(run, strip(0.14, 0.095, side * carriagewayOffset + edge * (carriagewayWidth / 2 - 0.45)))
    ))
  )));
  const laneLines = [-1, 1].flatMap((side) => dashes(offsetLine(centre, side * carriagewayOffset), 3, 6))
    .map((dash) => sweep(dash, strip(0.14, 0.095)));
  addSpread(scene, [...edgeLines, ...laneLines], materials.marking);

  const half = medianWidth / 2;
  const kerbMap = kerbTexture();
  const kerbNormal = normalMapFromCanvas(kerbMap.image, 3.0);
  const kerbMaterial = new THREE.MeshStandardMaterial({
    map: kerbMap,
    normalMap: kerbNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    bumpMap: kerbMap,
    bumpScale: 0.025,
    roughness: 0.85,
  });
  const kerbs = [
    [[-half, 0.05], [-half, 0.38], [-half + 0.25, 0.38]],
    [[half - 0.25, 0.38], [half, 0.38], [half, 0.05]],
  ];
  addSpread(scene, MEDIAN.solids.flatMap((run) => kerbs.flatMap((profile) => sweepInPieces(run, profile, { vScale: 2 }))), kerbMaterial);
  addSpread(scene, MEDIAN.solids.flatMap((run) => sweepInPieces(run, [[-half + 0.25, 0.36], [0, 0.52], [half - 0.25, 0.36]], { planar: 4 })), materials.dirt);
}

function uTurnArrowTexture() {
  return createTexture(128, 256, (ctx) => {
    ctx.clearRect(0, 0, 128, 256);
    ctx.strokeStyle = 'rgba(235, 232, 222, 0.92)';
    ctx.fillStyle = 'rgba(235, 232, 222, 0.92)';
    ctx.lineWidth = 18;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(86, 236);
    ctx.lineTo(86, 92);
    ctx.arc(60, 92, 26, 0, Math.PI, true);
    ctx.lineTo(34, 152);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(34, 186);
    ctx.lineTo(10, 138);
    ctx.lineTo(58, 138);
    ctx.closePath();
    ctx.fill();
  });
}

function buildUTurns(scene, { animatables, culler, materials, colliders }) {
  if (!U_TURNS.length) return;
  const half = HIGHWAY.medianWidth / 2;
  const bullnose = createBatch(new THREE.CylinderGeometry(half, half, 0.36, 16), materials.concrete, { castShadow: true, far: 420 });
  const posts = createBatch(new THREE.CylinderGeometry(0.06, 0.06, 2.8, 8), materials.metal, { far: 360 });
  const arrowMap = uTurnArrowTexture();
  const arrowMat = new THREE.MeshStandardMaterial({
    map: arrowMap,
    transparent: true,
    ...KEEP_SHARE_BELOW,
    depthWrite: false,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -20,
  });
  const arrowGeo = new THREE.PlaneGeometry(2.8, 5.6).rotateX(-Math.PI / 2);

  const signMap = createSignTexture({ bg: '#0f4c81', fg: '#ffffff', accent: '#ffd34d', title: 'U-TURN', sub: 'യു-ടേൺ', w: 512, h: 256 });
  const signMat = new THREE.MeshStandardMaterial({
    map: signMap,
    emissive: 0xffffff,
    emissiveMap: signMap,
    emissiveIntensity: animatables.signGlow ?? 0.25,
    roughness: 0.45,
  });
  animatables.signMats.add(signMat);
  const signGeo = new THREE.PlaneGeometry(1.5, 0.75);

  U_TURNS.forEach((turn) => {
    const at = localFrame(turn.x, turn.z, turn.yaw);
    [-1, 1].forEach((end) => {
      const [bx, bz] = at(0, end * (turn.halfLength + 0.2));
      bullnose.add(bx, turn.y + 0.2, bz, 1, 1, 1, turn.yaw, 0xd9b43a);
      colliders.add({ x: bx, z: bz, hw: half * 0.9, hd: 0.9, r: turn.yaw });

      const [sx, sz] = at(0, end * (turn.halfLength + 1.8));
      posts.add(sx, turn.y + 1.4, sz, 1, 1, 1, turn.yaw, 0x9aa2a8);
      const board = new THREE.Mesh(signGeo, signMat);
      board.position.set(sx, heightAt(sx, sz) + turn.y + 2.75, sz);
      board.rotation.y = turn.yaw + (end > 0 ? 0 : Math.PI);
      scene.add(board);
      culler.add(board, sx, sz, 0, 340);

      const [ax, az] = at(end * (HIGHWAY.medianWidth / 2 + 2.4), -end * (turn.halfLength + 14));
      const arrow = new THREE.Mesh(arrowGeo, arrowMat);
      arrow.position.set(ax, heightAt(ax, az) + turn.y + 0.11, az);
      arrow.rotation.y = turn.yaw + (end > 0 ? 0 : Math.PI);
      scene.add(arrow);
      culler.add(arrow, ax, az, 0, 320);
    });
  });

  [bullnose, posts].forEach((batch) => batch.build(scene, culler));
}

function addMedianColliders(colliders) {
  MEDIAN.solids.forEach((run) => resample(run, 7).slice(1).forEach((b, i, ends) => {
    const a = i === 0 ? run[0] : ends[i - 1];
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    colliders.add({
      x: mx,
      z: mz,
      hw: HIGHWAY.medianWidth / 2,
      hd: Math.hypot(b[0] - a[0], b[1] - a[1]) / 2,
      r: Math.atan2(b[0] - a[0], b[1] - a[1]),
    });
  }));
}

function buildStreetLamps(scene, culler, materials, colliders) {
  const steel = createBatch(new THREE.CylinderGeometry(0.5, 0.75, 1, 8), materials.metal, { castShadow: true, far: 420 });
  const arms = createBatch(new THREE.BoxGeometry(1, 1, 1), materials.metal, { far: 420 });
  const heads = createBatch(new THREE.BoxGeometry(1, 1, 1), materials.lampGlow, { far: 420 });
  frames(resample(HIGHWAY.centre, 32)).forEach(({ x, z, y, rx, rz, yaw }, i) => [-1, 1].forEach((side) => {
    if (i % 2 === (side + 1) / 2 || onMajorRiverBridge(x, z)) return;
    const px = x + rx * side * (HIGHWAY.halfWidth + 1.1);
    const pz = z + rz * side * (HIGHWAY.halfWidth + 1.1);
    if (roadClearance(px, pz) < 0.4) return; // a side road joins here
    steel.add(px, y + 4.6, pz, 0.2, 9.2, 0.2, 0, 0x3f7a58);
    [-1, 1].forEach((reach) => {
      const at = localFrame(px, pz, yaw);
      arms.add(...withHeight(at(reach * 0.9, 0), y + 9.15), 1.8, 0.08, 0.08, yaw, 0x3f7a58);
      heads.add(...withHeight(at(reach * 1.75, 0), y + 9.1), 0.6, 0.1, 0.24, yaw);
    });
    colliders.add({ x: px, z: pz, hw: 0.14, hd: 0.14 });
  }));
  [steel, arms, heads].forEach((batch) => batch.build(scene, culler));
}

const withHeight = ([x, z], y) => [x, y, z];

const LANE_POLES = LANES.filter((lane) => lane.width >= 3.8 && lane.width < 7 && lineLength(lane.points) > 60).map((lane) => {
  const side = hash(lane.points[0][0], lane.points[0][1]) > 0.5 ? 1 : -1;
  return frames(resample(lane.points, 28)).map(({ x, z, y, rx, rz, yaw }) => ({
    x: x + rx * side * (lane.width / 2 + 0.55), z: z + rz * side * (lane.width / 2 + 0.55), y, yaw, side,
  })).filter(({ x, z, y }) => y < RAISED && roadClearance(x, z, lane) > 0.4 && roadClearance(x, z) > 0.3);
});

const sortIntoTiles = (entries) => entries.reduce((byTile, entry) => {
  const key = tileKey(entry.x, entry.z);
  return byTile.set(key, [...(byTile.get(key) ?? []), entry]);
}, new Map());

export const ROAD_POLES = geo.roadPoles.map(({ at: [x, z], ...pole }) => ({ x, z, ...pole }));
const REPLACED_REACH = 28;
const LONGEST_SPAN = 45;
const LONGEST_LINK = 75;
const spanBetween = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const nearestRoadPole = (pole) => ROAD_POLES.reduce((a, b) => (spanBetween(b, pole) < spanBetween(a, pole) ? b : a));
const isReplaced = (pole) => pole && spanBetween(pole, nearestRoadPole(pole)) < REPLACED_REACH;
export const ROAD_POLE_LINKS = LANE_POLES.flatMap((poles) => (
  poles.filter((pole, i) => !isReplaced(pole) && (isReplaced(poles[i - 1]) || isReplaced(poles[i + 1])))
)).map((to) => ({ from: nearestRoadPole(to), to })).filter(({ from, to }) => spanBetween(from, to) < LONGEST_LINK);

const POLES_BY_TILE = sortIntoTiles(LANE_POLES.flatMap((poles) => (
  poles.map((pole, i) => ({ ...pole, i, next: isReplaced(poles[i + 1]) ? null : poles[i + 1] })).filter((pole) => !isReplaced(pole))
)));

const LANES_BY_TILE = sortIntoTiles(LANES.flatMap((lane) => {
  const pieces = [];
  lane.points.forEach((p, i) => {
    const key = tileKey(p[0], p[1]);
    if (pieces.at(-1)?.key !== key) pieces.push({ key, x: p[0], z: p[1], lane, points: i > 0 ? [lane.points[i - 1]] : [] });
    pieces.at(-1).points.push(p);
  });
  return pieces.filter(({ points }) => points.length > 1);
}));
export const lanesInTile = (key) => LANES_BY_TILE.get(key) ?? [];

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const wireMaterial = new THREE.LineBasicMaterial({ color: 0x15171a, transparent: true, opacity: 0.75 });

export function buildPowerLines(scene, { culler, materials, colliders }, key) {
  const posts = createBatch(unitBox, materials.concrete, { castShadow: true, far: 380 });
  const fittings = createBatch(unitBox, materials.paint, { far: 220 });
  const lamps = createBatch(unitBox, materials.lampGlow, { far: 260 });
  const wires = [];
  (POLES_BY_TILE.get(key) ?? []).forEach(({ x, z, yaw, side, i, next }) => {
    posts.add(x, 4.1, z, 0.2, 8.2, 0.26, yaw, 0xcfcac0);
    fittings.add(x, 1.5, z, 0.22, 0.35, 0.28, yaw, 0xd2642c);
    fittings.add(x, 1.85, z, 0.22, 0.35, 0.28, yaw, 0xeeeae2);
    fittings.add(x, 7.75, z, 1.5, 0.08, 0.08, yaw, 0x55585a);
    fittings.add(x, 7.0, z, 0.9, 0.08, 0.08, yaw, 0x55585a);
    if (i % 2 === 0) {
      const at = localFrame(x, z, yaw);
      fittings.add(...withHeight(at(-side * 0.7, 0), 6.1), 1.4, 0.05, 0.05, yaw, 0x8a8d90);
      lamps.add(...withHeight(at(-side * 1.4, 0), 6.05), 0.5, 0.08, 0.2, yaw);
    }
    colliders.add({ x, z, hw: 0.14, hd: 0.16, r: yaw });
    if (next && spanBetween(next, { x, z }) < LONGEST_SPAN) wires.push(...spanWires({ x, z, yaw }, next));
  });
  [posts, fittings, lamps].forEach((batch) => batch.build(scene, culler));
  if (wires.length > 0) scene.add(wireMesh(wires));
}

export function wireMesh(wires) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  return new THREE.LineSegments(geometry, wireMaterial);
}

const WIRES = [[-0.7, 7.85, 0.5], [-0.25, 7.85, 0.55], [0.25, 7.85, 0.5], [0.7, 7.85, 0.55], [-0.4, 7.05, 0.8], [0.4, 7.05, 0.7], [0, 6.3, 0.95], [0.1, 6.0, 1.15]];

export function spanWires(from, to) {
  const [start, end] = [from, to].map(({ x, z }) => heightAt(x, z));
  return WIRES.flatMap(([across, height, sag]) => {
    const [ax, az] = localFrame(from.x, from.z, from.yaw)(across, 0);
    const [bx, bz] = localFrame(to.x, to.z, to.yaw)(across, 0);
    const point = (t) => [ax + (bx - ax) * t, start + (end - start) * t + height - Math.sin(t * Math.PI) * sag, az + (bz - az) * t];
    return Array.from({ length: 8 }, (_, i) => [...point(i / 8), ...point((i + 1) / 8)]).flat();
  });
}

const WATERWAYS = [...geo.streams, ...geo.water].map((points, i) => {
  const [xs, zs] = [0, 1].map((axis) => points.map((p) => p[axis]));
  return { points, isLake: i >= geo.streams.length, x0: Math.min(...xs) - 3, x1: Math.max(...xs) + 3, z0: Math.min(...zs) - 3, z1: Math.max(...zs) + 3 };
});
const crossesWater = (x, z, yaw) => WATERWAYS.some(({ points, isLake, x0, x1, z0, z1 }) => {
  if (x < x0 || x > x1 || z < z0 || z > z1) return false;
  if (isLake && insidePolygon(x, z, points)) return true;
  const bank = closestOnLine(x, z, points);
  return bank.distance < 3 && Math.abs(Math.sin(bank.yaw - yaw)) > 0.6;
});

export function buildCulverts(scene, { culler, materials, colliders }, key) {
  const parapets = createBatch(unitBox, materials.concrete, { castShadow: true });
  lanesInTile(key).filter(({ lane }) => lane.width >= 3.8).forEach(({ lane, points }) => {
    let lastPlaced = -Infinity;
    frames(points).forEach(({ x, z, y, rx, rz, yaw, along }) => {
      if (y > RAISED || along - lastPlaced < 12 || onAnyBridge(x, z) || !crossesWater(x, z, yaw)) return;
      lastPlaced = along;
      [-1, 1].forEach((side) => {
        const px = x + rx * side * (lane.width / 2 + 0.4);
        const pz = z + rz * side * (lane.width / 2 + 0.4);
        const ends = [-5.5, -2.75, 0, 2.75, 5.5].map((reach) => localFrame(px, pz, yaw)(0, reach));
        if (ends.some((end) => roadClearance(...end, lane) < 0.3 || roadClearance(...end) < 0.1) || onAnyBridge(px, pz)) return;
        parapets.add(px, -0.05, pz, 0.28, 1.9, 11, yaw, 0xd8d4c8);
        colliders.add({ x: px, z: pz, hw: 0.14, hd: 5.5, r: yaw });
      });
    });
  });
  parapets.build(scene, culler);
}

export function buildRoads(scene, context) {
  const { colliders, culler, materials } = context;
  buildHighway(scene, materials);
  buildUTurns(scene, context);
  buildFlyovers(scene, context);
  addMedianColliders(colliders);
  buildStreetLamps(scene, culler, materials, colliders);
}

import * as THREE from 'three';
import { geo, heightAt, HIGHWAY, inUTurn, isMedianOpening, landmark, METRO_LINE } from '../mapData.js';
import { createBatch, localFrame } from '../batch.js';
import { branchPath } from '../branch.js';
import { pierFeet } from '../piers.js';
import { closestOnLine, frames, insidePolygon, offsetLine, resample, smooth } from '../polyline.js';
import { addMerged, addSpread, beam, drape, drapeArea, hash, polygonGeometry, strip, sweep, sweepInPieces } from '../shapes.js';
import { createSignTexture } from '../textures.js';
import { createTexture } from './materials.js';
import { roadClearance } from './roads.js';
import { createMetroTrain, createRailTrain, placeTrain } from './trains.js';

const GIRDER_BOTTOM = 9.6;
const DECK_TOP = 11.6;
const RAIL_TOP = DECK_TOP + 0.35;
const PIER_SPACING = 27;
const TRACK_OFFSET = 2.15;
const STATION = { length: 118, width: 24, concourseFloor: 5.9, platform: DECK_TOP + 1.1, ridge: 21 };

const STATIONS = [
  { id: 'ambattukavu-metro', title: 'AMBATTUKAVU', local: 'അമ്പാട്ടുകാവ്' },
  { id: 'muttom-metro', title: 'MUTTOM', local: 'മുട്ടം' },
  { id: 'kalamassery-metro', title: 'KALAMASSERY', local: 'കളമശ്ശേരി' },
  { id: 'companypadi-metro', title: 'COMPANYPADY', local: 'കമ്പനിപ്പടി' },
  { id: 'pulinchodu-metro', title: 'PULINCHODU', local: 'പുളിഞ്ചോട്' },
  { id: 'aluva-metro', title: 'ALUVA', local: 'ആലുവ' },
].filter(({ id }) => Boolean(landmark(id)));

const WATER_BOXES = geo.water.map((polygon) => {
  const [xs, zs] = [0, 1].map((axis) => polygon.map((p) => p[axis]));
  return { polygon, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
});
const inWater = (x, z) => WATER_BOXES.some(({ polygon, x0, x1, z0, z1 }) => (
  x >= x0 && x <= x1 && z >= z0 && z <= z1 && insidePolygon(x, z, polygon)
));

const curveThrough = (points) => {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z, y = 0]) => new THREE.Vector3(x, heightAt(x, z) + y, z)), false, 'centripetal');
  curve.arcLengthDivisions = 2400;
  return curve;
};

const boxGeometry = new THREE.BoxGeometry(1, 1, 1);

const railProfile = (offset, top) => [beam(0.09, top - 0.16, top, offset - 0.72), beam(0.09, top - 0.16, top, offset + 0.72)];

function pierBandTexture() {
  return createTexture(512, 128, (ctx) => {
    ctx.fillStyle = '#18a3a0';
    ctx.fillRect(0, 0, 512, 128);
    [['#f0c330', 0], ['#22508f', 40]].forEach(([color, drop]) => {
      ctx.fillStyle = color;
      for (let x = 0; x < 512; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 20 + drop);
        ctx.lineTo(x + 32, 56 + drop);
        ctx.lineTo(x + 64, 20 + drop);
        ctx.lineTo(x + 64, 44 + drop);
        ctx.lineTo(x + 32, 80 + drop);
        ctx.lineTo(x, 44 + drop);
        ctx.fill();
      }
    });
  });
}

function capGeometry() {
  const outline = new THREE.Shape([[-1.1, 0], [-4.1, 1.15], [-4.1, 1.75], [4.1, 1.75], [4.1, 1.15], [1.1, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(outline, { depth: 2.2, bevelEnabled: false }).translate(0, 0, -1.1);
}

function buildPiers(scene, { colliders, culler, materials }) {
  const round = new THREE.CylinderGeometry(1, 1, 1, 12);
  const columns = createBatch(round, materials.concrete, { castShadow: true });
  const plinths = createBatch(round, materials.oldWall, { far: 500 });
  const bands = createBatch(round, new THREE.MeshStandardMaterial({ map: pierBandTexture(), roughness: 0.8 }), { far: 500 });
  const caps = createBatch(capGeometry(), materials.concrete, { castShadow: true });
  frames(resample(METRO_LINE, PIER_SPACING)).forEach(({ x, z, y, yaw }) => {
    if (isMedianOpening(x, z, 1.2)) return;
    const inMedian = closestOnLine(x, z, HIGHWAY.centre).distance < 0.8;
    const base = inMedian ? y : 0;
    if (STATIONS.some(({ id }) => Math.hypot(x - landmark(id).x, z - landmark(id).z) < STATION.length / 2)) return;
    if (inWater(x, z) || inUTurn(x, z, 4)) return;
    if (geo.railTracks.some((track) => closestOnLine(x, z, track).distance < 5) || (!inMedian && roadClearance(x, z) < 1.3)) return;
    columns.add(x, (base + y + 7.9) / 2, z, 0.95, y + 7.9 - base, 0.95, yaw, 0xffffff);
    plinths.add(x, base + 0.75, z, 1.12, 1.1, 1.12, yaw, 0xd6ae35);
    bands.add(x, base + 2.35, z, 0.97, 1.7, 0.97, yaw, 0xffffff);
    caps.add(x, y + 7.85, z, 1, 1, 1, yaw, 0xffffff);
    colliders.add({ x, z, hw: 1, hd: 1 });
  });
  [columns, plinths, bands, caps].forEach((batch) => batch.build(scene, culler));
}

function buildViaduct(scene, materials) {
  const girders = [-1, 1].flatMap((side) => [
    [[side * 2.35 - 1.1, GIRDER_BOTTOM], [side * 2.35 - 1.5, DECK_TOP - 0.45], [side * 2.35 - 1.5, DECK_TOP - 0.3]],
    [[side * 2.35 + 1.5, DECK_TOP - 0.3], [side * 2.35 + 1.5, DECK_TOP - 0.45], [side * 2.35 + 1.1, GIRDER_BOTTOM], [side * 2.35 - 1.1, GIRDER_BOTTOM]],
  ]);
  const deck = beam(9.2, DECK_TOP - 0.3, DECK_TOP);
  const parapets = [beam(0.22, DECK_TOP - 0.35, DECK_TOP + 1.05, -4.55), beam(0.22, DECK_TOP - 0.35, DECK_TOP + 1.05, 4.55)];
  addSpread(scene, [...girders, deck, ...parapets].flatMap((profile) => sweepInPieces(METRO_LINE, profile)), materials.concrete, { castShadow: true });
  const rails = [-TRACK_OFFSET, TRACK_OFFSET].flatMap((offset) => railProfile(offset, RAIL_TOP));
  addSpread(scene, rails.flatMap((profile) => sweepInPieces(METRO_LINE, profile)), materials.rail);
}

const ABUTMENT_FOOTING = 1;
const MEDIAN_ROOM = 1;
const COLUMN_ROOM = 1.3;
const SHARED_VIADUCT_REACH = 3;
const TRACK_ROOM = 3.4;
const isOffTracks = (x, z) => geo.railTracks.every((track) => closestOnLine(x, z, track).distance > TRACK_ROOM);
const isOffRoads = (x, z) => closestOnLine(x, z, HIGHWAY.centre).distance < MEDIAN_ROOM || roadClearance(x, z) > COLUMN_ROOM;
const isClearOfTraffic = (x, z) => isOffRoads(x, z) && isOffTracks(x, z);

function buildBranch(scene, { colliders, culler, materials }) {
  const path = branchPath(geo.metroBranch, HIGHWAY.centre);
  const raised = path.filter(([, , y]) => y > 0.7);
  addMerged(scene, [
    drape(sweep(raised, [[-2.6, -1.9], [-4.4, -0.5], [-4.4, 0.75], [-4.2, 0.75], [-4.2, -0.35], [4.2, -0.35], [4.2, 0.75], [4.4, 0.75], [4.4, -0.5], [2.6, -1.9], [-2.6, -1.9]])),
  ], materials.concrete, { castShadow: true });
  addMerged(scene, [-2, 2].flatMap((offset) => railProfile(offset, 0)).map((profile) => drape(sweep(path, profile))), materials.rail);

  const columns = createBatch(new THREE.CylinderGeometry(1, 1, 1, 12), materials.concrete, { castShadow: true });
  const crossbeams = createBatch(boxGeometry, materials.concrete, { castShadow: true });
  const abutment = createBatch(boxGeometry, materials.concrete, { castShadow: true });
  frames(resample(raised, 22)).slice(1).forEach((frame) => {
    const { x, z, y, yaw } = frame;
    if (closestOnLine(x, z, METRO_LINE).distance < SHARED_VIADUCT_REACH) return;
    const crossesLane = roadClearance(x, z) < 11 && y > 1.8;
    if (y < 3.4 && !crossesLane) {
      abutment.add(x, (y - 0.5 - ABUTMENT_FOOTING) / 2, z, 8.2, Math.max(0.2, y - 0.5) + ABUTMENT_FOOTING, 22, yaw);
      colliders.add({ x, z, hw: 4.3, hd: 11, r: yaw });
      return;
    }
    const feet = pierFeet(frame, isClearOfTraffic);
    feet.forEach((foot) => {
      const bottom = heightAt(foot.x, foot.z);
      const top = heightAt(x, z) + y - 1.6;
      columns.place(foot.x, (top + bottom) / 2, foot.z, 0.85, top - bottom, 0.85);
      colliders.add({ x: foot.x, z: foot.z, hw: 0.9, hd: 0.9 });
    });
    if (feet.length < 2) return;
    const [a, b] = feet;
    crossbeams.place((a.x + b.x) / 2, heightAt(x, z) + y - 2.3, (a.z + b.z) / 2, a.reach + b.reach + 2, 1.4, 1.9, yaw);
  });
  [columns, crossbeams, abutment].forEach((batch) => batch.build(scene, culler));
}

function vaultGeometry(width, rise, length) {
  const steps = 14;
  const profile = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return [(t - 0.5) * width, Math.sin(t * Math.PI) * rise];
  });
  return sweep([[0, -length / 2], [0, length / 2]], profile);
}

function buildStation(scene, { animatables, colliders, culler, materials }, station) {
  const place = landmark(station.id);
  const spot = closestOnLine(place.x, place.z, METRO_LINE);
  const { x, z, yaw } = spot;
  const at = localFrame(x, z, yaw);
  const { length, width, concourseFloor, platform, ridge } = STATION;
  const solid = createBatch(boxGeometry, materials.plaster, { castShadow: true });
  const glass = createBatch(boxGeometry, materials.glass);
  const painted = createBatch(boxGeometry, materials.paint, { castShadow: true });
  const put = (batch, across, y, along, w, h, d, color) => {
    const [px, pz] = at(across, along);
    batch.add(px, y, pz, w, h, d, yaw, color);
  };

  put(painted, 0, concourseFloor + 0.15, 0, width, 0.5, length * 0.72, 0x3d8f90);
  [-1, 1].forEach((side) => {
    const edge = side * (width / 2);
    put(solid, edge, concourseFloor + 0.9, 0, 0.35, 1.2, length * 0.72, 0xc9ced2);
    put(glass, edge, concourseFloor + 2.35, 0, 0.2, 1.8, length * 0.72, 0x6f9bb4);
    put(painted, edge, concourseFloor + 3.75, 0, 0.4, 1.1, length * 0.72, 0x2a6f9e);
    put(solid, side * 8.3, platform - 0.5, 0, 7, 1, length, 0xbfc3c4);
    put(solid, side * 11.9, platform + 1.1, 0, 0.22, 2.2, length, 0xd5dadd);
    put(painted, side * 11.95, platform + 2.5, 0, 0.3, 0.6, length, 0x18a3a0);
    for (let along = -length / 2 + 5; along < length / 2; along += 12) {
      put(solid, side * 11.4, platform + 2.6, along, 0.35, 5.2, 0.35, 0xe3e7e8);
      put(painted, side * 5.4, platform + 0.06, along, 0.35, 0.1, 11.4, 0xe0b92f);
    }
  });
  for (let along = -length / 2 + 10; along < length / 2; along += 24) {
    [-HIGHWAY.halfWidth - 1.2, 0, HIGHWAY.halfWidth + 1.2].forEach((across) => {
      const tall = across === 0 ? GIRDER_BOTTOM : platform - 1;
      put(solid, across, tall / 2, along, 1.5, tall, 1.5, 0xb9bab5);
      const [px, pz] = at(across, along);
      colliders.add({ x: px, z: pz, hw: 0.8, hd: 0.8, r: yaw });
    });
    put(solid, 0, platform - 1.6, along, width, 1, 1.4, 0xb9bab5);
  }
  [-1, 1].forEach((side) => {
    const across = side * (HIGHWAY.halfWidth + 9);
    const along = side * 8;
    put(solid, across, 5.5, along, 10, 11, 20, 0xd9dcdc);
    put(glass, across + side * 5.03, 5.4, along, 0.1, 7, 14, 0x6f9bb4);
    put(glass, across - side * 5.03, 2.1, along, 0.1, 3.2, 8, 0x32485a);
    put(painted, across, 10.6, along, 10.3, 0.8, 20.3, 0x2a6f9e);
    put(painted, side * (HIGHWAY.halfWidth + 3), concourseFloor + 1.8, along, 9, 3.4, 5, 0xc9ced2);
    const [px, pz] = at(across, along);
    colliders.add({ x: px, z: pz, hw: 5, hd: 10, r: yaw });
    addStationSign(scene, animatables, station, at(across - side * 5.15, along), yaw - side * Math.PI / 2, 5.3, 8);
  });
  [solid, glass, painted].forEach((batch) => batch.build(scene, culler));

  const roof = new THREE.Mesh(vaultGeometry(width + 2.5, ridge - platform - 5, length + 6), materials.sheet.clone());
  roof.material.color.set(0xd8dee2);
  roof.position.set(x, heightAt(x, z) + platform + 5, z);
  roof.rotation.y = yaw;
  roof.castShadow = true;
  scene.add(roof);
  [-1, 1].forEach((end) => addStationSign(scene, animatables, station, at(0, end * (length * 0.36 + 0.2)), yaw + (end > 0 ? 0 : Math.PI), concourseFloor + 2.4, 15));
}

const stationSignMats = new Map();
function addStationSign(scene, animatables, { title, local }, [x, z], yaw, y, width) {
  const key = `${title}|${local}`;
  if (!stationSignMats.has(key)) {
    const map = createSignTexture({ bg: '#0f7f80', fg: '#ffffff', accent: '#bff3ee', title, sub: `${local} · KOCHI METRO`, w: 1024, h: 256 });
    const material = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.25, roughness: 0.5 });
    animatables.signMats.add(material);
    stationSignMats.set(key, material);
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 4), stationSignMats.get(key));
  sign.position.set(x, heightAt(x, z) + y, z);
  sign.rotation.y = yaw;
  scene.add(sign);
}

function buildRailway(scene, { culler, materials, colliders }) {
  const tracks = geo.railTracks.map((points) => smooth(resample(points, 8), 4));
  addSpread(scene, tracks.flatMap((points) => sweepInPieces(points, [[-3.4, 0.02], [-1.9, 0.62], [1.9, 0.62], [3.4, 0.02]], { planar: 4 })), materials.gravel);
  addSpread(scene, tracks.flatMap((points) => railProfile(0, 0.92).flatMap((profile) => sweepInPieces(points, profile))), materials.rail);
  const sleepers = createBatch(boxGeometry, materials.concrete, { far: 160 });
  const masts = createBatch(boxGeometry, materials.metal, { far: 500 });
  tracks.forEach((points) => frames(resample(points, 0.7)).forEach(({ x, z, yaw }) => sleepers.add(x, 0.68, z, 2.6, 0.2, 0.26, yaw, 0xd0ccc2)));
  const contact = [];
  const above = ({ x, z }, y) => [x, heightAt(x, z) + y, z];
  const aluvaRail = landmark('aluva-railway');
  tracks.forEach((points, t) => frames(resample(points, 45)).forEach(({ x, z, rx, rz, yaw }) => {
    if (aluvaRail && Math.hypot(x - aluvaRail.x, z - aluvaRail.z) < 120) return;
    const side = t === 0 ? -1 : 1;
    const px = x + rx * side * 3.1;
    const pz = z + rz * side * 3.1;
    masts.add(px, 3.9, pz, 0.22, 7.8, 0.22, yaw, 0x9aa1a5);
    masts.add(px - rx * side * 1.5, 6.9, pz - rz * side * 1.5, 3.2, 0.09, 0.09, yaw, 0x9aa1a5);
    colliders.add({ x: px, z: pz, hw: 0.2, hd: 0.2 });
  }));
  tracks.forEach((points) => frames(points).forEach(({ x, z }, i, all) => {
    if (i > 0) [6.1, 7.1].forEach((y) => contact.push(...above(all[i - 1], y), ...above({ x, z }, y)));
  }));
  [sleepers, masts].forEach((batch) => batch.build(scene, culler));
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(contact, 3));
  scene.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x202326 })));
  return tracks;
}

function buildSidings(scene, materials) {
  const tracks = geo.railSidings.map((points) => resample(points, 8)).filter((points) => points.length > 2);
  addSpread(scene, tracks.map((points) => sweep(points, strip(4.4, 0.3), { planar: 4 })), materials.gravel);
  addSpread(scene, tracks.flatMap((points) => railProfile(0, 0.5).map((profile) => sweep(points, profile))), materials.rail);
}

const PLATFORM = { length: 260, width: 7, height: 1.15 };

function buildRailwayStation(scene, { animatables, colliders, culler, materials }) {
  const place = landmark('kalamassery-railway');
  const slabs = createBatch(boxGeometry, materials.concrete, { castShadow: true });
  const frame = createBatch(boxGeometry, materials.metal, { castShadow: true });
  const roofs = createBatch(boxGeometry, materials.sheetWall, { castShadow: true });
  const signMap = createSignTexture({ bg: '#f6c915', fg: '#16181a', accent: '#16181a', title: 'KALAMASSERY', sub: 'കളമശ്ശേരി · कलमश्शेरी', w: 1024, h: 384 });
  const signMat = new THREE.MeshStandardMaterial({ map: signMap, emissive: 0xffffff, emissiveMap: signMap, emissiveIntensity: 0.1, roughness: 0.6 });
  animatables.signMats.add(signMat);
  const [first, second] = geo.railTracks.map((track) => closestOnLine(place.x, place.z, track));
  const apart = Math.hypot(first.x - second.x, first.z - second.z) || 1;
  [[first, second], [second, first]].forEach(([track, other]) => {
    const out = [(track.x - other.x) / apart, (track.z - other.z) / apart];
    const [x, z] = [track.x + out[0] * (PLATFORM.width / 2 + 1.8), track.z + out[1] * (PLATFORM.width / 2 + 1.8)];
    const at = localFrame(x, z, track.yaw);
    slabs.add(x, PLATFORM.height / 2, z, PLATFORM.width, PLATFORM.height, PLATFORM.length, track.yaw, 0xc9c4b6);
    colliders.add({ x, z, hw: PLATFORM.width / 2, hd: PLATFORM.length / 2, r: track.yaw });
    for (let along = -48; along <= 48; along += 12) {
      const [px, pz] = at(0, along);
      frame.add(px, 3, pz, 0.25, 3.8, 0.25, track.yaw, 0x3f6f93);
      roofs.add(px, 4.95, pz, 6.4, 0.16, 12, track.yaw, 0xb9c6cf);
    }
    [-1, 1].forEach((end) => {
      const spot = at(0, end * (PLATFORM.length / 2 - 12));
      [0, Math.PI].forEach((turn) => {
        const board = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.9), signMat);
        board.position.set(spot[0], heightAt(...spot) + 3.4, spot[1]);
        board.rotation.y = track.yaw + turn;
        scene.add(board);
      });
      [-2.2, 2.2].forEach((across) => {
        const [px, pz] = localFrame(...spot, track.yaw)(across, 0.08);
        frame.add(px, 2, pz, 0.14, 2.8, 0.14, track.yaw, 0x33383c);
      });
    });
  });
  [slabs, frame, roofs].forEach((batch) => batch.build(scene, culler));
}

const yardTrackTexture = () => createTexture(128, 64, (ctx) => {
  ctx.fillStyle = '#857d74';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#b5b0a6';
  ctx.fillRect(8, 8, 112, 20);
  ctx.fillStyle = '#5d4a3c';
  ctx.fillRect(24, 0, 5, 64);
  ctx.fillRect(99, 0, 5, 64);
});

function buildYard(scene, context) {
  const { culler, materials, colliders } = context;
  addMerged(scene, [drapeArea(polygonGeometry(geo.yard, 0.03, 4))], materials.gravel);
  const trackMaterial = new THREE.MeshStandardMaterial({ map: yardTrackTexture(), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 });
  const tracks = geo.yardTracks.map((points) => resample(points, 6)).filter((points) => points.length > 1);
  addMerged(scene, tracks.map((points) => drape(sweep(points, strip(2.7, 0.12), { vScale: 0.65 }))), trackMaterial);
  addMerged(scene, tracks.flatMap((points) => railProfile(0, 0.26).map((profile) => drape(sweep(points, profile)))), materials.rail);

  const panels = createBatch(boxGeometry, materials.sheetWall, { castShadow: true });
  const structure = createBatch(boxGeometry, materials.paint, { castShadow: true });
  const roofs = [];
  geo.sheds.forEach((shed) => buildShed(shed, { panels, structure, roofs, colliders }));
  [panels, structure].forEach((batch) => batch.build(scene, culler));
  const roofMaterial = materials.sheet.clone();
  roofMaterial.color.set(0x8d9aa6);
  addMerged(scene, roofs, roofMaterial, { castShadow: true });
  buildFence(scene, context);
  parkTrains(scene, tracks);
  addYardLights(scene, culler, materials);
}

function buildShed({ x, z, w, d, r, height, open }, { panels, structure, roofs, colliders }) {
  const at = localFrame(x, z, r);
  const alongDepth = d >= w;
  const [span, run] = alongDepth ? [w, d] : [d, w];
  const turned = alongDepth ? r : r + Math.PI / 2;
  const bays = Math.max(1, Math.round(span / 28));
  for (let bay = 0; bay < bays; bay++) {
    const across = ((bay + 0.5) / bays - 0.5) * span;
    const [bx, bz] = localFrame(x, z, turned)(across, 0);
    const bayWidth = span / bays;
    const profile = [[-bayWidth / 2, 0], [0, bayWidth * 0.1], [bayWidth / 2, 0]];
    roofs.push(sweep([[0, -run / 2 - 0.6], [0, run / 2 + 0.6]], profile, { vScale: 6 })
      .rotateY(turned).translate(bx, heightAt(x, z) + height, bz));
  }
  if (open) {
    for (let along = -d / 2 + 1; along <= d / 2; along += 8) [-1, 1].forEach((side) => {
      const [px, pz] = at(side * (w / 2 - 0.4), along);
      structure.add(px, height / 2, pz, 0.35, height, 0.35, r, 0x9aa3a8);
      colliders.add({ x: px, z: pz, hw: 0.2, hd: 0.2 });
    });
    return;
  }
  [[0, -d / 2, w, 0.3], [0, d / 2, w, 0.3], [-w / 2, 0, 0.3, d], [w / 2, 0, 0.3, d]].forEach(([across, along, sx, sz]) => {
    const [px, pz] = at(across, along);
    panels.add(px, height / 2, pz, sx, height, sz, r, 0xcfd6d9);
    structure.add(px, height - 0.7, pz, sx + 0.15, 1.2, sz + 0.15, r, 0x2f7f96);
    structure.add(px, 0.6, pz, sx + 0.12, 1.2, sz + 0.12, r, 0x9b9a92);
  });
  const doors = Math.floor(span / 6);
  for (let i = 0; i < doors; i++) [-1, 1].forEach((end) => {
    const [px, pz] = localFrame(x, z, turned)((i + 0.5) * (span / doors) - span / 2, end * (run / 2 + 0.05));
    structure.add(px, 2.6, pz, 4, 5.2, 0.3, turned, 0x3b444b);
  });
  colliders.add({ x, z, hw: w / 2, hd: d / 2, r });
}

function addPanelWall(panels, colliders) {
  const PANEL = 2.4;
  frames(resample(geo.yardWall, PANEL)).forEach(({ x, z, yaw }) => {
    if (roadClearance(x, z) < 0.4) return;
    panels.add(x, 1.3, z, 0.12, 2.6, PANEL, yaw, 0xb9bdba);
    panels.add(x, 1.4, z, 0.26, 2.8, 0.26, yaw, 0xd3d5d0);
    colliders.add({ x, z, hw: 0.15, hd: PANEL / 2, r: yaw });
  });
}

function buildFence(scene, { culler, materials, colliders }) {
  const posts = createBatch(boxGeometry, materials.oldWall, { castShadow: true, far: 300 });
  const panels = createBatch(boxGeometry, materials.concrete, { castShadow: true });
  addPanelWall(panels, colliders);
  panels.build(scene, culler);
  const followsPanels = (x, z) => closestOnLine(x, z, geo.yardWall).distance < 1.5;
  frames(resample([...geo.yard, geo.yard[0]], 6)).forEach(({ x, z, yaw }, i, all) => {
    if (i === 0) return;
    const before = all[i - 1];
    const [px, pz] = [(x + before.x) / 2, (z + before.z) / 2];
    if (followsPanels(px, pz) || roadClearance(px, pz) < 2) return;
    posts.add(px, 1, pz, 0.16, 2, 6.05, Math.atan2(x - before.x, z - before.z) || yaw, 0xb8b2a2);
  });
  posts.build(scene, culler);
}

function parkTrains(scene, tracks) {
  tracks.filter((points) => points.length > 16 && hash(...points[0]) > 0.45).slice(0, 7).forEach((points) => {
    const curve = curveThrough(points.map(([x, z]) => [x, z, 0.2]));
    const train = createMetroTrain();
    scene.add(train);
    placeTrain(train, curve, curve.getLength(), curve.getLength() * 0.6);
  });
}

function addYardLights(scene, culler, materials) {
  const masts = createBatch(boxGeometry, materials.metal, { castShadow: true });
  const lamps = createBatch(boxGeometry, materials.lampGlow);
  for (let i = 0; i < geo.yard.length; i += 3) {
    const [x, z] = geo.yard[i];
    if (roadClearance(x, z) < 1) continue;
    masts.add(x, 8, z, 0.3, 16, 0.3, 0, 0xb7bcc0);
    lamps.add(x, 16, z, 1.8, 0.5, 0.5, i);
  }
  [masts, lamps].forEach((batch) => batch.build(scene, culler));
}

const solarTexture = () => createTexture(256, 128, (ctx) => {
  ctx.fillStyle = '#12244a';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#8fa0b3';
  for (let x = 0; x <= 256; x += 64) ctx.fillRect(x - 2, 0, 4, 128);
  for (let y = 0; y <= 128; y += 64) ctx.fillRect(0, y - 2, 256, 4);
  ctx.fillStyle = 'rgba(150,180,215,0.35)';
  for (let x = 0; x <= 256; x += 16) ctx.fillRect(x, 0, 1, 128);
});

function buildSolarFarm(scene, { culler, materials }) {
  const material = new THREE.MeshStandardMaterial({ map: solarTexture(), roughness: 0.18, metalness: 0.5, envMapIntensity: 1.3 });
  const panels = createBatch(boxGeometry, material, { castShadow: false });
  const legs = createBatch(boxGeometry, materials.metal, { far: 180 });
  geo.solarFarms.forEach((polygon) => {
    const xs = polygon.map(([x]) => x);
    const zs = polygon.map(([, z]) => z);
    for (let z = Math.min(...zs) + 3; z < Math.max(...zs); z += 5.4) {
      for (let x = Math.min(...xs) + 4; x < Math.max(...xs); x += 8.2) {
        if (![[-4, -2], [4, -2], [-4, 2], [4, 2]].every(([dx, dz]) => insidePolygon(x + dx, z + dz, polygon))) continue;
        panels.add(x, 1.45, z, 8, 0.08, 3.6, 0, 0xffffff, 0.2);
        [-2.6, 2.6].forEach((dx) => legs.add(x + dx, 0.7, z, 0.1, 1.4, 0.1, 0, 0xaab0b4));
      }
    }
  });
  [panels, legs].forEach((batch) => batch.build(scene, culler));
}

export function buildMetro(scene, context) {
  const { sheet } = context.materials;
  context.materials.sheetWall = sheet.clone();
  context.materials.sheetWall.map = sheet.map.clone();
  context.materials.sheetWall.map.repeat.set(9, 1);
  buildViaduct(scene, context.materials);
  buildPiers(scene, context);
  STATIONS.forEach((station) => buildStation(scene, context, station));
  buildSidings(scene, context.materials);
  buildRailwayStation(scene, context);
  buildBranch(scene, context);
  buildYard(scene, context);
  buildSolarFarm(scene, context);
  const railTracks = buildRailway(scene, context);

  context.animatables.metroTrains = [0.02, 0.22, 0.42, 0.62, 0.82].map((t) => ({ train: createMetroTrain(), t, wait: 0 }));
  context.animatables.railTrains = [0.05, 0.38, 0.72].map((t) => ({ train: createRailTrain(), t }));
  [...context.animatables.metroTrains, ...context.animatables.railTrains].forEach(({ train }) => scene.add(train));
  return {
    metroCurve: curveThrough(offsetLine(METRO_LINE, -TRACK_OFFSET).map(([x, z, y]) => [x, z, y + RAIL_TOP])),
    railCurve: curveThrough(railTracks[0].map(([x, z]) => [x, z, 0.92])),
  };
}

import * as THREE from 'three';
import { geo, heightAt, HIGHWAY, inUTurn, inWater, isMedianOpening, landmark, METRO_LINE } from '../world/mapData.js';
import { localFrame } from '../render/batch.js';
import { branchPath } from '../world/branch.js';
import { pierFeet } from '../world/piers.js';
import { closestOnLine, frames, insidePolygon, offsetLine, resample, smooth } from '../geometry/polyline.js';
import { addMerged, beam, flatten, hash, polygonGeometry, strip, sweep, sweepInPieces } from '../geometry/shapes.js';
import { addSpread, createBatch, drape, drapeArea } from '../world/onGround.js';
import { createSignTexture } from '../render/textures.js';
import { createTexture } from './materials.js';
import { clearsRoads, roadClearance } from './roads.js';
import { createMetroTrain, createRailTrain, placeTrain } from './trains.js';
import { frontGateModel, securityCabinModel } from './yardProps.js';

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

const curveThrough = (points) => {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z, y = 0]) => new THREE.Vector3(x, heightAt(x, z) + y, z)), false, 'centripetal');
  curve.arcLengthDivisions = 2400;
  return curve;
};

const boxGeometry = new THREE.BoxGeometry(1, 1, 1);

const railProfile = (offset, top) => [beam(0.09, top - 0.16, top, offset - 0.72), beam(0.09, top - 0.16, top, offset + 0.72)];

function pierBandTexture() {
  return createTexture(512, 512, (ctx, random) => {
    ctx.fillStyle = '#4f9d9b';
    [0, 256].forEach((x) => {
      ctx.beginPath();
      ctx.moveTo(x + 24, 512);
      ctx.lineTo(x + 128, 6);
      ctx.lineTo(x + 232, 512);
      ctx.fill();
    });
    ctx.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(60,58,50,${0.05 + random() * 0.12})`;
      ctx.fillRect(random() * 512, random() * 512, 2 + random() * 7, 30 + random() * 160);
    }
  });
}

function capGeometry() {
  const outline = new THREE.Shape([[-1.1, 0], [-4.1, 1.15], [-4.1, 1.75], [4.1, 1.75], [4.1, 1.15], [1.1, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(outline, { depth: 2.2, bevelEnabled: false }).translate(0, 0, -1.1);
}

const PIER_CHUNK = 390;
const PIERS_VISIBLE = 1400;
function buildPiers(scene, { colliders, culler, materials }) {
  const round = new THREE.CylinderGeometry(1, 1, 1, 12);
  const columns = createBatch(round, materials.concrete, { castShadow: true, chunk: PIER_CHUNK, far: PIERS_VISIBLE });
  const plinths = createBatch(round, materials.oldWall, { far: 500 });
  const bands = createBatch(round, new THREE.MeshStandardMaterial({ map: pierBandTexture(), alphaTest: 0.5, roughness: 0.85 }), { far: 500 });
  const caps = createBatch(capGeometry(), materials.concrete, { castShadow: true, chunk: PIER_CHUNK, far: PIERS_VISIBLE });
  frames(resample(METRO_LINE, PIER_SPACING)).forEach(({ x, z, y, yaw }) => {
    if (isMedianOpening(x, z, 1.2)) return;
    const inMedian = closestOnLine(x, z, HIGHWAY.centre).distance < 0.8;
    const base = inMedian ? y : 0;
    if (STATIONS.some(({ id }) => Math.hypot(x - landmark(id).x, z - landmark(id).z) < STATION.length / 2)) return;
    if (inWater(x, z) || inUTurn(x, z, 4)) return;
    if (geo.railTracks.some((track) => closestOnLine(x, z, track).distance < 5) || (!inMedian && roadClearance(x, z) < 1.3)) return;
    columns.add(x, (base + y + 7.9) / 2, z, 0.95, y + 7.9 - base, 0.95, yaw, 0xffffff);
    plinths.add(x, base + 0.75, z, 1.12, 1.1, 1.12, yaw, 0xb4b0a4);
    bands.add(x, base + 3.8, z, 0.965, 5, 0.965, yaw, 0xffffff);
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
      const [px, pz] = at(across, along);
      if (!isOffRoads(px, pz)) return;
      put(solid, across, tall / 2, along, 1.5, tall, 1.5, 0xb9bab5);
      colliders.add({ x: px, z: pz, hw: 0.8, hd: 0.8, r: yaw });
    });
    put(solid, 0, platform - 1.6, along, width, 1, 1.4, 0xb9bab5);
  }
  [-1, 1].forEach((side) => {
    const along = side * 8;
    // Where the highway bends away from the platforms, the entrance moves out to stay beside it.
    const nearest = HIGHWAY.halfWidth + 9;
    const isClear = (reach) => {
      const [bx, bz] = at(side * reach, along);
      return clearsRoads({ x: bx, z: bz, yaw, width: 10, depth: 20 }, 0.6);
    };
    const reach = Array.from({ length: 25 }, (_, i) => nearest + i).find(isClear);
    if (!reach) return;
    const across = side * reach;
    const link = reach - nearest;
    put(solid, across, 5.5, along, 10, 11, 20, 0xd9dcdc);
    put(glass, across + side * 5.03, 5.4, along, 0.1, 7, 14, 0x6f9bb4);
    put(glass, across - side * 5.03, 2.1, along, 0.1, 3.2, 8, 0x32485a);
    put(painted, across, 10.6, along, 10.3, 0.8, 20.3, 0x2a6f9e);
    for (let y = 1.6; y < 10; y += 1.6) put(painted, across, y, along, 10.03, 0.04, 20.03, 0x8b9293);
    for (let step = -7.5; step <= 7.5; step += 2.5) put(painted, across, 5.5, along + step, 10.03, 11, 0.04, 0x8b9293);
    for (let step = -2.5; step <= 2.5; step += 2.5) put(painted, across + step, 5.5, along, 0.04, 11, 20.03, 0x8b9293);
    put(painted, side * (HIGHWAY.halfWidth + 3 + link / 2), concourseFloor + 1.8, along, 9 + link, 3.4, 5, 0xc9ced2);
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
  [-1, 1].forEach((end) => addStationSign(scene, animatables, station, at(0, end * (length / 2 + 0.3)), yaw + (end > 0 ? 0 : Math.PI), concourseFloor + 2.4, 15));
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
    if (roadClearance(px, pz) < 0.6) return;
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

const FRONT_GATE = { at: [-344.6, 454.1], occ: [-273.9, 473.9], occR: 0.742 };
const FRONT_GATE_YAW = Math.atan2(FRONT_GATE.at[0] - FRONT_GATE.occ[0], FRONT_GATE.at[1] - FRONT_GATE.occ[1]);
const SECOND_GATE = geo.roadside?.yardGate?.at ?? [371.6, -189.8];

const yardTrackTexture = () => createTexture(128, 64, (ctx) => {
  ctx.fillStyle = '#857d74';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#b5b0a6';
  ctx.fillRect(8, 8, 112, 20);
  ctx.fillStyle = '#5d4a3c';
  ctx.fillRect(24, 0, 5, 64);
  ctx.fillRect(99, 0, 5, 64);
});

const kmrlLogoTexture = () => createTexture(256, 128, (ctx) => {
  ctx.fillStyle = '#1f5fa4';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#92d14f';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(64, 88);
  ctx.lineTo(96, 30);
  ctx.lineTo(128, 84);
  ctx.lineTo(160, 30);
  ctx.lineTo(192, 88);
  ctx.stroke();
  ctx.strokeStyle = '#29b3a6';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(82, 88);
  ctx.lineTo(128, 44);
  ctx.lineTo(174, 88);
  ctx.stroke();
  ctx.fillStyle = '#e8f4fa';
  ctx.textAlign = 'center';
  ctx.font = '800 22px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('METRO', 128, 114);
});

const occSignTexture = () => createTexture(512, 160, (ctx) => {
  ctx.fillStyle = '#a44334';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#92d14f';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(192, 68);
  ctx.lineTo(224, 22);
  ctx.lineTo(256, 66);
  ctx.lineTo(288, 22);
  ctx.lineTo(320, 68);
  ctx.stroke();
  ctx.strokeStyle = '#29b3a6';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(208, 68);
  ctx.lineTo(256, 34);
  ctx.lineTo(304, 68);
  ctx.stroke();
  ctx.fillStyle = '#f6f2eb';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 32px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('OPERATION CONTROL CENTRE', 256, 118, 480);
});

const stopApronTexture = () => createTexture(256, 128, (ctx) => {
  ctx.fillStyle = '#8b8378';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#d9b53e';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 120);
  ctx.fillStyle = '#d9b53e';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 54px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('STOP', 128, 66);
});

const diversionSignTexture = () => createTexture(128, 128, (ctx) => {
  ctx.fillStyle = '#e89d22';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#181a1c';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 116, 116);
  ctx.fillStyle = '#181a1c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 22px -apple-system, BlinkMacSystemFont, sans-serif';
  ['ROAD', 'DIVERSION', 'AHEAD'].forEach((line, i) => ctx.fillText(line, 64, 34 + i * 30, 100));
});

function createYardSolarMaterial() {
  return new THREE.MeshStandardMaterial({ map: solarTexture(), roughness: 0.18, metalness: 0.5, envMapIntensity: 1.3 });
}

function buildYard(scene, context) {
  const { culler, materials, colliders } = context;
  const solarMat = createYardSolarMaterial();
  addMerged(scene, [drapeArea(polygonGeometry(geo.yard, 0.03, 4))], materials.gravel);
  const trackMaterial = new THREE.MeshStandardMaterial({ map: yardTrackTexture(), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 });
  const tracks = geo.yardTracks.map((points) => resample(points, 6)).filter((points) => points.length > 1);
  addMerged(scene, tracks.map((points) => drape(sweep(points, strip(2.7, 0.12), { vScale: 0.65 }))), trackMaterial);
  addMerged(scene, tracks.flatMap((points) => railProfile(0, 0.26).map((profile) => drape(sweep(points, profile)))), materials.rail);
  addBufferStops(scene, culler, materials, tracks);

  const panels = createBatch(boxGeometry, materials.sheetWall, { castShadow: true });
  const plaster = createBatch(boxGeometry, materials.plaster, { castShadow: true });
  const structure = createBatch(boxGeometry, materials.paint, { castShadow: true });
  const glass = createBatch(boxGeometry, materials.glass);
  const tanks = createBatch(new THREE.CylinderGeometry(0.95, 0.95, 2.2, 12), materials.paint, { castShadow: true, far: 450 });
  const solarPanels = createBatch(boxGeometry, solarMat, { castShadow: false });
  const skylights = createBatch(boxGeometry, new THREE.MeshStandardMaterial({ color: 0xe2eef5, roughness: 0.28, metalness: 0.1, transparent: true, opacity: 0.72 }), { castShadow: false });
  const roofs = [];
  const logoMat = new THREE.MeshStandardMaterial({ map: kmrlLogoTexture(), roughness: 0.55 });
  geo.sheds.forEach((shed) => buildShed(shed, scene, { panels, plaster, structure, skylights, solarPanels, tanks, roofs, colliders, logoMat }));
  [panels, plaster, structure, glass, tanks, solarPanels, skylights].forEach((batch) => batch.build(scene, culler));
  const roofMaterial = materials.sheet.clone();
  roofMaterial.color.set(0x8d9aa6);
  addMerged(scene, roofs, roofMaterial, { castShadow: true });

  buildOCC(scene, context, solarMat);
  buildYardEntrances(scene, context);
  buildFence(scene, context);
  buildMetroYardRoadFrontage(scene, context);
  parkTrains(scene, context.culler, tracks);
  addYardLights(scene, culler, materials);
}

function addBufferStops(scene, culler, materials, tracks) {
  const stops = createBatch(boxGeometry, materials.paint, { castShadow: true, far: 300 });
  tracks.forEach((points) => {
    const end = points.at(-1);
    const prev = points.at(-2);
    if (!end || !prev) return;
    const yaw = Math.atan2(end[0] - prev[0], end[1] - prev[1]);
    stops.add(end[0], 0.65, end[1], 1.7, 0.95, 0.45, yaw, 0xb83024);
    stops.add(end[0], 1.0, end[1], 1.9, 0.22, 0.5, yaw, 0xe0b92f);
  });
  stops.build(scene, culler);
}

function buildShed(shed, scene, { panels, plaster, structure, skylights, solarPanels, tanks, roofs, colliders, logoMat }) {
  const { id, x, z, w, d, r, height, open } = shed;
  const at = localFrame(x, z, r);
  const alongDepth = d >= w;
  const [span, run] = alongDepth ? [w, d] : [d, w];
  const turned = alongDepth ? r : r + Math.PI / 2;
  const ground = heightAt(x, z);
  const isUtility = id === 'store' || id === 'plant';
  const isWorkshop = id === 'workshop';
  const hasSolarRoof = id === 'stabling' || id === 'inspection';
  const hasSkylights = id === 'inspection' || id === 'workshop';

  // Flat-roofed ice-blue/grey concrete utility buildings with dark charcoal parapet fascia + black rooftop water tanks
  if (isUtility) {
    plaster.add(x, height / 2, z, w, height, d, r, 0xd4dee2);
    structure.add(x, height + 0.5, z, w + 0.35, 1.35, d + 0.35, r, 0x2f363a);
    structure.add(x, 0.6, z, w + 0.2, 1.2, d + 0.2, r, 0x8f928b);
    const shutters = Math.max(1, Math.floor(run / 20));
    for (let i = 0; i < shutters; i++) {
      const [px, pz] = localFrame(x, z, turned)(span / 2 + 0.08, ((i + 0.5) / shutters - 0.5) * run);
      structure.add(px, 2.3, pz, 0.25, 4.4, 3.8, turned, 0x4b5257);
    }
    const [tx, tz] = localFrame(x, z, turned)(0, -run * 0.28);
    tanks.add(tx, height + 2.25, tz, 1, 1, 1, 0, 0x1e2226);
    if (run > 45) {
      const [tx2, tz2] = localFrame(x, z, turned)(0, run * 0.24);
      tanks.add(tx2, height + 2.25, tz2, 1.1, 1.1, 1.1, 0, 0x1e2226);
    }
    colliders.add({ x, z, hw: w / 2, hd: d / 2, r });
    return;
  }

  // Pitched multi-bay corrugated steel roof
  const bays = Math.max(1, Math.round(span / 28));
  const bayWidth = span / bays;
  const rise = bayWidth * 0.1;
  const slopeAngle = Math.atan2(rise, bayWidth / 2);
  const slopeLen = Math.hypot(bayWidth / 2, rise);
  for (let bay = 0; bay < bays; bay++) {
    const across = ((bay + 0.5) / bays - 0.5) * span;
    const [bx, bz] = localFrame(x, z, turned)(across, 0);
    const profile = [[-bayWidth / 2, 0], [0, rise], [bayWidth / 2, 0]];
    roofs.push(sweep([[0, -run / 2 - 0.6], [0, run / 2 + 0.6]], profile, { vScale: 6 })
      .rotateY(turned).translate(bx, ground + height, bz));

    // Rooftop PV solar panels on stabling & SE bays of inspection (matching satellite views)
    if (hasSolarRoof) {
      const slopes = id === 'stabling' ? [-1, 1] : [1];
      for (const side of slopes) {
        const panelWidth = slopeLen * 0.78;
        const off = side * bayWidth * 0.25;
        const stripCount = Math.max(2, Math.floor((run - 4) / 11));
        for (let s = 0; s < stripCount; s++) {
          const along = ((s + 0.5) / stripCount - 0.5) * (run - 6);
          const [sx, sz] = localFrame(bx, bz, turned)(off, along);
          solarPanels.add(sx, height + rise * 0.52 + 0.18, sz, panelWidth, 0.08, 9.2, turned, 0xffffff, -side * slopeAngle);
        }
      }
    }
    // Translucent roof skylight strips on inspection NW slope & workshop
    if (hasSkylights) {
      const slopes = id === 'inspection' ? [-1] : [-1, 1];
      for (const side of slopes) {
        const off = side * bayWidth * 0.26;
        const [sx, sz] = localFrame(bx, bz, turned)(off, 0);
        skylights.add(sx, height + rise * 0.48 + 0.1, sz, 2.6, 0.06, run * 0.88, turned, 0xffffff, -side * slopeAngle);
      }
    }
  }

  if (open) {
    // Open-sided washing plant / canopy with royal-blue eaves fascia & yellow gantry crane hint
    [-1, 1].forEach((side) => {
      const [fx, fz] = at(side * (w / 2 - 0.15), 0);
      structure.add(fx, height - 0.35, fz, 0.28, 0.75, d + 0.6, r, 0x1f5fa4);
    });
    for (let along = -d / 2 + 1; along <= d / 2; along += 8) [-1, 1].forEach((side) => {
      const [px, pz] = at(side * (w / 2 - 0.4), along);
      structure.add(px, height / 2, pz, 0.38, height, 0.38, r, 0x8d979e);
      colliders.add({ x: px, z: pz, hw: 0.2, hd: 0.2 });
    });
    if (id === 'washing') {
      structure.add(x, height - 1.3, z, w - 1.2, 0.55, 0.65, r, 0xd9a721);
    }
    return;
  }

  // Main shed cladding: royal blue for metro train sheds, warm beige upper + blue lower for workshop
  const wallColor = isWorkshop ? 0xd9cab0 : 0x1f5fa4;
  const trimColor = isWorkshop ? 0x1f5fa4 : 0x26a69a;
  [[0, -d / 2, w, 0.32], [0, d / 2, w, 0.32], [-w / 2, 0, 0.32, d], [w / 2, 0, 0.32, d]].forEach(([across, along, sx, sz]) => {
    const [px, pz] = at(across, along);
    panels.add(px, height / 2, pz, sx, height, sz, r, wallColor);
    structure.add(px, height - 0.48, pz, sx + 0.16, 0.75, sz + 0.16, r, trimColor);
    structure.add(px, 0.65, pz, sx + 0.14, 1.3, sz + 0.14, r, isWorkshop ? 0x1f5fa4 : 0x7f8589);
  });

  // Tall dark rolling-shutter bay doors + yellow overhead crane hint inside inspection/workshop
  const doors = Math.floor(span / 6);
  for (let i = 0; i < doors; i++) [-1, 1].forEach((end) => {
    const [px, pz] = localFrame(x, z, turned)((i + 0.5) * (span / doors) - span / 2, end * (run / 2 + 0.08));
    structure.add(px, 2.8, pz, 4.1, 5.6, 0.32, turned, 0x2c343a);
  });
  if (id === 'inspection' || id === 'stabling') {
    [-1, 1].forEach((end) => {
      const [lx, lz] = localFrame(x, z, turned)(0, end * (run / 2 + 0.24));
      const logo = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 3.6), logoMat);
      logo.position.set(lx, ground + height - 2.3, lz);
      logo.rotation.y = turned + (end > 0 ? 0 : Math.PI);
      scene.add(logo);
    });
  }
  colliders.add({ x, z, hw: w / 2, hd: d / 2, r });
}

function buildOCC(scene, { culler, materials, colliders }, solarMat) {
  const [ox, oz] = FRONT_GATE.occ;
  const r = FRONT_GATE.occR;
  const at = localFrame(ox, oz, r);
  const ground = heightAt(ox, oz);
  const plaster = createBatch(boxGeometry, materials.plaster, { castShadow: true });
  const paintBatch = createBatch(boxGeometry, materials.paint, { castShadow: true });
  const glass = createBatch(boxGeometry, materials.glass);
  const solar = createBatch(boxGeometry, solarMat, { castShadow: false });
  const put = (batch, across, y, along, w, h, d, color) => {
    const [px, pz] = at(across, along);
    batch.add(px, y, pz, w, h, d, r, color);
  };

  // Main 3-story institutional block (pale mint/ice-blue concrete with charcoal horizontal bands)
  const [bw, bh, bd] = [34, 13.5, 52];
  put(plaster, 0, bh / 2, 0, bw, bh, bd, 0xdce7e8);
  for (const by of [4.2, 8.6, 13.2]) put(paintBatch, 0, by, 0, bw + 0.5, 1.35, bd + 0.5, 0x3b4448);
  put(paintBatch, 0, 14.0, 0, bw + 0.7, 0.55, bd + 0.7, 0x4c565a);
  // Corner pilasters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) put(paintBatch, sx * (bw / 2 + 0.1), bh / 2, sz * (bd / 2 + 0.1), 1.4, bh, 1.4, 0x4b5458);
  }
  // Recessed dark horizontal windows + sunshades on both long sides and entrance face
  for (const side of [-1, 1]) {
    for (let along = -18; along <= 18; along += 9) {
      for (const wy of [2.4, 6.4, 10.6]) {
        put(glass, side * (bw / 2 + 0.12), wy, along, 0.2, 1.8, 3.6, 0x1c2f3b);
        put(plaster, side * (bw / 2 + 0.45), wy + 1.0, along, 0.75, 0.18, 4.0, 0xdce7e8);
      }
    }
  }
  // Blue-tinted glass curtain wall on the gate-facing (-X) side beside the stair tower
  put(glass, -bw / 2 - 0.16, 6.8, 2, 0.22, 8.2, 16, 0x4a7ea3);
  for (let m = -4; m <= 8; m += 4) put(paintBatch, -bw / 2 - 0.28, 6.8, m, 0.12, 8.3, 0.16, 0xcad6dc);

  // Terracotta / brick-red feature stair tower with KMRL "OPERATION CONTROL CENTRE" signage
  put(paintBatch, -bw / 2 + 2.5, 8.2, -bd / 2 + 5.5, 11.5, 16.4, 13.5, 0xa44334);
  put(paintBatch, -bw / 2 + 2.5, 16.6, -bd / 2 + 5.5, 12.1, 0.6, 14.1, 0x853528);
  const [sx, sz] = at(-bw / 2 - 3.35, -bd / 2 + 5.5);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 3.3), new THREE.MeshStandardMaterial({ map: occSignTexture(), roughness: 0.55 }));
  sign.position.set(sx, ground + 12.2, sz);
  sign.rotation.y = r - Math.PI / 2;
  scene.add(sign);

  // Rooftop solar panel arrays (visible in satellite view step_8_shot_2)
  for (const ax of [-9, -1, 7]) {
    for (let az = -19; az <= 19; az += 6.2) {
      put(solar, ax, bh + 0.95, az, 6.4, 0.1, 4.2, 0xffffff);
    }
  }
  // Turquoise-and-white painted entry kerbs lining the driveway from Front Gate to OCC
  for (let i = 0; i < 16; i++) {
    const t = (i + 0.5) / 16;
    const kx = FRONT_GATE.at[0] + (ox - FRONT_GATE.at[0]) * t;
    const kz = FRONT_GATE.at[1] + (oz - FRONT_GATE.at[1]) * t;
    const across = localFrame(kx, kz, FRONT_GATE_YAW);
    for (const side of [-1, 1]) {
      const [cx, cz] = across(side * 5.2, 0);
      paintBatch.add(cx, 0.18, cz, 0.35, 0.34, 2.2, FRONT_GATE_YAW, i % 2 ? 0xedf2f0 : 0x2aa198);
    }
  }

  [plaster, paintBatch, glass, solar].forEach((batch) => batch.build(scene, culler));
  colliders.add({ x: ox, z: oz, hw: bw / 2, hd: bd / 2, r });
}

function buildYardEntrances(scene, { colliders }) {
  const gate = flatten(frontGateModel());
  const [fx, fz] = FRONT_GATE.at;
  gate.position.set(fx, heightAt(fx, fz), fz);
  gate.rotation.y = FRONT_GATE_YAW;
  scene.add(gate);
  // Colliders for front gate pillars & security booth
  const atGate = localFrame(fx, fz, FRONT_GATE_YAW);
  [[-5.8, 0, 0.7, 0.7], [5.2, 0, 0.7, 0.7], [9.4, -0.5, 4.1, 3.8]].forEach(([ax, az, w, d]) => {
    const [px, pz] = atGate(ax, az);
    colliders.add({ x: px, z: pz, hw: w / 2, hd: d / 2, r: FRONT_GATE_YAW });
  });

  // Yellow STOP apron painted on herringbone concrete pavers outside Front Gate
  const [apx, apz] = atGate(0.2, 4.2);
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(11.6, 5.8),
    new THREE.MeshStandardMaterial({ map: stopApronTexture(), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16 }),
  );
  apron.rotation.x = -Math.PI / 2;
  apron.rotation.z = -FRONT_GATE_YAW;
  apron.position.set(apx, heightAt(apx, apz) + 0.08, apz);
  scene.add(apron);

  // Compact inner security cabin inside 2nd Gate (matching step_60_shot_1)
  const g2 = geo.roadside?.yardGate;
  if (g2) {
    const cabin = flatten(securityCabinModel());
    const [cx, cz] = localFrame(...g2.at, g2.yaw)(-5.5, -5.2);
    cabin.position.set(cx, heightAt(cx, cz), cz);
    cabin.rotation.y = g2.yaw;
    scene.add(cabin);
    colliders.add({ x: cx, z: cz, hw: 3.7, hd: 2.3, r: g2.yaw });
  }
}

function addSecurityWallSegment(batches, x, z, yaw, length) {
  // Real Muttom Depot perimeter wall: weathered base, mid-band, slate-grey upper, white pilasters, pickets, razor wire
  batches.base.add(x, 0.52, z, 0.18, 1.05, length, yaw, 0x807e74);
  batches.band.add(x, 1.12, z, 0.25, 0.16, length + 0.06, yaw, 0xc7c9c2);
  batches.upper.add(x, 1.88, z, 0.16, 1.38, length, yaw, 0x555d60);
  batches.cap.add(x, 2.6, z, 0.28, 0.12, length + 0.12, yaw, 0xd4d6d0);
  batches.pilaster.add(x, 1.38, z, 0.3, 2.76, 0.3, yaw, 0xd8dad4);
  // Top dark-grey steel picket fence rails + vertical pickets + coiled concertina razor wire
  batches.picket.add(x, 3.22, z, 0.05, 0.05, length, yaw, 0x353c40);
  batches.picket.add(x, 2.78, z, 0.05, 0.05, length, yaw, 0x353c40);
  const at = localFrame(x, z, yaw);
  const bars = Math.max(4, Math.round(length / 0.55));
  for (let i = 0; i < bars; i++) {
    const [bx, bz] = at(0, ((i + 0.5) / bars - 0.5) * length);
    batches.picket.add(bx, 2.95, bz, 0.035, 0.64, 0.035, yaw, 0x3a4246);
  }
  const coilCount = Math.max(1, Math.round(length / 1.35));
  for (let i = 0; i < coilCount; i++) {
    const [wx, wz] = at(0, ((i + 0.5) / coilCount - 0.5) * length);
    batches.wire.add(wx, 3.48, wz, 1, 1, 1, yaw + 0.45, 0x9aa3a8);
  }
}

const nearGate = (x, z) => Math.hypot(x - FRONT_GATE.at[0], z - FRONT_GATE.at[1]) < 9.5 || Math.hypot(x - SECOND_GATE[0], z - SECOND_GATE[1]) < 7.5;

function createWallBatches(materials) {
  return {
    base: createBatch(boxGeometry, materials.oldWall, { far: 380 }),
    band: createBatch(boxGeometry, materials.concrete, { far: 360 }),
    upper: createBatch(boxGeometry, materials.plaster, { castShadow: true, far: 480 }),
    cap: createBatch(boxGeometry, materials.concrete, { far: 360 }),
    pilaster: createBatch(boxGeometry, materials.concrete, { castShadow: true, far: 480 }),
    picket: createBatch(boxGeometry, materials.metal, { far: 150 }),
    wire: createBatch(new THREE.TorusGeometry(0.28, 0.018, 4, 7), materials.metal, { far: 120 }),
  };
}

function buildFence(scene, { culler, materials, colliders }) {
  const batches = createWallBatches(materials);
  const PANEL = 3.0;
  frames(resample(geo.yardWall, PANEL)).forEach(({ x, z, yaw }) => {
    if (nearGate(x, z) || roadClearance(x, z) < 0.4) return;
    addSecurityWallSegment(batches, x, z, yaw, PANEL);
    colliders.add({ x, z, hw: 0.16, hd: PANEL / 2, r: yaw });
  });
  const followsPanels = (x, z) => closestOnLine(x, z, geo.yardWall).distance < 1.8;
  const yardRing = [...geo.yard, geo.yard[0]];
  frames(resample(yardRing, 3.6)).forEach(({ x, z, yaw }, i, all) => {
    if (i === 0) return;
    const before = all[i - 1];
    const [mx, mz] = [(x + before.x) / 2, (z + before.z) / 2];
    const segYaw = Math.atan2(x - before.x, z - before.z) || yaw;
    if (followsPanels(mx, mz) || nearGate(mx, mz)) return;
    // Along Metro Yard Rd (SE side), push wall 2.4m inward (NW, +across) into the yard so it borders the road cleanly
    const onMetroYardRd = mx > -315 && mx < 160 && mz > 180 && mz < 610;
    const [px, pz] = onMetroYardRd ? localFrame(mx, mz, segYaw)(2.4, 0) : [mx, mz];
    if (roadClearance(px, pz) < (onMetroYardRd ? 0.4 : 2)) return;
    addSecurityWallSegment(batches, px, pz, segYaw, 3.65);
    colliders.add({ x: px, z: pz, hw: 0.18, hd: 1.82, r: segYaw });
  });
  Object.values(batches).forEach((batch) => batch.build(scene, culler));
}

function buildMetroYardRoadFrontage(scene, { culler, materials }) {
  // Opposite the Metro Yard Rd compound wall (step_18_shot_1): yellow/black kerb, turquoise canal railing, green streetlamps
  const kerb = createBatch(boxGeometry, materials.concrete, { far: 200 });
  const rail = createBatch(boxGeometry, materials.paint, { far: 190 });
  const lamp = createBatch(boxGeometry, materials.metal, { castShadow: true, far: 320 });
  const bulb = createBatch(boxGeometry, materials.lampGlow, { far: 320 });
  const yardRdEdge = geo.yard.slice(2, 7);
  const pts = frames(resample(yardRdEdge, 2.5));
  pts.forEach(({ x, z, yaw }, i) => {
    // Along geo.yard[2..6] (heading NE), -across points SE toward Metro Yard Rd & the canal
    const [cx, cz] = localFrame(x, z, yaw)(-4.2, 0);
    if (roadClearance(cx, cz) < 0.8) return;
    kerb.add(cx, 0.15, cz, 0.3, 0.3, 2.52, yaw, i % 2 ? 0x202224 : 0xe3be34);
    const [rx, rz] = localFrame(cx, cz, yaw)(-0.85, 0);
    rail.add(rx, 0.55, rz, 0.06, 0.9, 0.06, yaw, 0x2ca9b0);
    if (i % 2 === 0) rail.add(rx, 0.98, rz, 0.08, 0.08, 5.05, yaw, 0x4b3b52);
    if (i % 12 === 2) {
      const atKerb = localFrame(cx, cz, yaw);
      const [px, pz] = atKerb(-0.1, 0);
      lamp.add(px, 3.6, pz, 0.13, 7.2, 0.13, yaw, 0x3b7a62);
      const [ax, az] = atKerb(0.7, 0);
      lamp.add(ax, 7.0, az, 1.6, 0.09, 0.09, yaw, 0x3b7a62);
      const [bx, bz] = atKerb(1.35, 0);
      bulb.add(bx, 6.95, bz, 0.55, 0.12, 0.25, yaw);
    }
  });
  [kerb, rail, lamp, bulb].forEach((batch) => batch.build(scene, culler));

  // Yellow diamond "ROAD DIVERSION AHEAD" sign beside wall (step_31_shot_3)
  const midPt = pts[Math.floor(pts.length * 0.28)];
  const [sx, sz] = localFrame(midPt.x, midPt.z, midPt.yaw)(1.1, 0);
  const post = new THREE.Mesh(boxGeometry, materials.metal);
  post.scale.set(0.06, 2.3, 0.06);
  post.position.set(sx, heightAt(sx, sz) + 1.15, sz);
  scene.add(post);
  const diamond = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.72), new THREE.MeshStandardMaterial({ map: diversionSignTexture(), roughness: 0.6, side: THREE.DoubleSide }));
  diamond.position.set(sx, heightAt(sx, sz) + 2.25, sz);
  diamond.rotation.y = midPt.yaw - Math.PI / 2;
  diamond.rotation.z = Math.PI / 4;
  scene.add(diamond);
}

const PARKED_VISIBLE = 1500;
function parkTrains(scene, culler, tracks) {
  const parked = new THREE.Group();
  tracks.filter((points) => points.length > 16 && hash(...points[0]) > 0.45).slice(0, 7).forEach((points) => {
    const curve = curveThrough(points.map(([x, z]) => [x, z, 0.2]));
    const train = createMetroTrain();
    placeTrain(train, curve, curve.getLength(), curve.getLength() * 0.6);
    parked.add(...train.children.filter((car) => car.visible));
  });
  const trains = flatten(parked);
  const { center, radius } = new THREE.Box3().setFromObject(trains).getBoundingSphere(new THREE.Sphere());
  scene.add(trains);
  culler.add(trains, center.x, center.z, 0, PARKED_VISIBLE + radius, radius);
}

function addYardLights(scene, culler, materials) {
  const masts = createBatch(new THREE.CylinderGeometry(0.11, 0.22, 1, 8), materials.metal, { castShadow: true });
  const bars = createBatch(boxGeometry, materials.metal, { far: 450 });
  const lamps = createBatch(boxGeometry, materials.lampGlow);
  for (let i = 0; i < geo.yard.length; i += 3) {
    const [x, z] = geo.yard[i];
    if (roadClearance(x, z) < 1) continue;
    masts.add(x, 8.5, z, 1, 17, 1, 0, 0xb7bcc0);
    bars.add(x, 17.1, z, 2.6, 0.16, 0.16, i * 0.5, 0x767d82);
    lamps.add(x, 17.0, z, 2.2, 0.36, 0.55, i * 0.5);
  }
  [masts, bars, lamps].forEach((batch) => batch.build(scene, culler));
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

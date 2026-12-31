import * as THREE from 'three';
import { createColliders } from '../geometry/grid.js';
import {
  BOWL,
  inStadium,
  onStadiumClearance,
  PITCH,
  PLAZA,
  STADIUM_ANGLE,
  STADIUM_BOUNDS,
  STADIUM_GROUP_ROTATION_Y,
  STADIUM_HEIGHT,
  STADIUM_ORIGIN,
  STADIUM_PRELOAD_RADIUS,
  STADIUM_STARTS,
  toLocal,
  toWorld,
} from './layout.js';
import { createStadiumMaterials, createLightRegistry } from './materials.js';
import { buildField } from './field.js';
import { buildBowl } from './bowl.js';
import { buildPlaza } from './plaza.js';
import { buildStadiumLife } from './life.js';
import { buildStadiumOsmTwin } from './osmTwin.js';

export { STADIUM_BOUNDS, STADIUM_HEIGHT, STADIUM_STARTS, inStadium, onStadiumClearance };

// Exact local bounding box of src/stadium/osmData.json buildings (with pad)
// so generic grey OSM boxes from public/kerala/-2_2.bin don't Z-fight with osmTwin polygons.
const TWIN_LOCAL_BOUNDS = { x0: -820, x1: 880, z0: -790, z1: 640 };

export function onStadiumBuildingClearance(x, z, margin = 0) {
  if (onStadiumClearance(x, z, margin)) return true;
  const { lx, lz } = toLocal(x, z);
  return (
    lx >= TWIN_LOCAL_BOUNDS.x0 - margin
    && lx <= TWIN_LOCAL_BOUNDS.x1 + margin
    && lz >= TWIN_LOCAL_BOUNDS.z0 - margin
    && lz <= TWIN_LOCAL_BOUNDS.z1 + margin
  );
}

const EMPTY = [];
const LIGHT_FALLBACK = { night: 0, monsoon: 0, lampGlow: 0, signGlow: 0.25, sunElevation: 0.6 };

function rectPath(ctx, r, mapX, mapZ) {
  const p0 = toWorld(r.x0, r.z0);
  const p1 = toWorld(r.x1, r.z0);
  const p2 = toWorld(r.x1, r.z1);
  const p3 = toWorld(r.x0, r.z1);
  ctx.beginPath();
  ctx.moveTo(mapX(p0.x), mapZ(p0.z));
  ctx.lineTo(mapX(p1.x), mapZ(p1.z));
  ctx.lineTo(mapX(p2.x), mapZ(p2.z));
  ctx.lineTo(mapX(p3.x), mapZ(p3.z));
  ctx.closePath();
}

function ellipsePath(ctx, rx, rz, mapX, mapZ, steps = 48) {
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const p = toWorld(Math.cos(a) * rx, Math.sin(a) * rz);
    if (i === 0) ctx.moveTo(mapX(p.x), mapZ(p.z));
    else ctx.lineTo(mapX(p.x), mapZ(p.z));
  }
  ctx.closePath();
}

function lineSeg(ctx, a, b, mapX, mapZ) {
  const p0 = toWorld(a[0], a[1]);
  const p1 = toWorld(b[0], b[1]);
  ctx.beginPath();
  ctx.moveTo(mapX(p0.x), mapZ(p0.z));
  ctx.lineTo(mapX(p1.x), mapZ(p1.z));
  ctx.stroke();
}

/**
 * Draw Jawaharlal Nehru International Stadium (ring road, parking, plaza, elliptical bowl,
 * green FIFA pitch, and 4 floodlight pylons) onto any 2D map canvas (minimap or full map).
 */
export function drawStadiumMap(ctx, mapX, mapZ, scale) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const x0 = mapX(STADIUM_BOUNDS.x0);
  const x1 = mapX(STADIUM_BOUNDS.x1);
  const z0 = mapZ(STADIUM_BOUNDS.z0);
  const z1 = mapZ(STADIUM_BOUNDS.z1);
  if (Math.max(x0, x1) < 0 || Math.max(z0, z1) < 0 || Math.min(x0, x1) > w || Math.min(z0, z1) > h) {
    return;
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Parking lots & VIP plaza
  ctx.fillStyle = '#525b66';
  for (const lot of Object.values(PLAZA.parkingLots)) {
    rectPath(ctx, lot, mapX, mapZ);
    ctx.fill();
  }
  ctx.fillStyle = '#94a3b8';
  rectPath(ctx, PLAZA.mainPlaza, mapX, mapZ);
  ctx.fill();

  // Approach roads & circular outer ring road
  ctx.strokeStyle = '#cbd5e1';
  for (const road of Object.values(PLAZA.approachRoads)) {
    ctx.lineWidth = Math.max(1.5, road.width * scale);
    lineSeg(ctx, road.from, road.to, mapX, mapZ);
  }
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = Math.max(2, PLAZA.ringRoad.width * scale);
  ellipsePath(ctx, PLAZA.ringRoad.centerRx, PLAZA.ringRoad.centerRz, mapX, mapZ);
  ctx.stroke();

  // Outer stadium bowl (white tensile roof rim + yellow/blue Manjappada accents)
  ctx.fillStyle = '#f1f5f9';
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = Math.max(1.5, 3.5 * scale);
  ellipsePath(ctx, BOWL.roof.outerRx, BOWL.roof.outerRz, mapX, mapZ);
  ctx.fill();
  ctx.stroke();

  // Inner blue bowl ring
  ctx.fillStyle = '#1d4ed8';
  ellipsePath(ctx, BOWL.tiers[1].outerRx, BOWL.tiers[1].outerRz, mapX, mapZ);
  ctx.fill();

  // Green runoff & FIFA pitch
  ctx.fillStyle = '#15803d';
  ellipsePath(ctx, BOWL.innerRx, BOWL.innerRz, mapX, mapZ);
  ctx.fill();
  ctx.fillStyle = '#16a34a';
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = Math.max(0.75, 1.2 * scale);
  rectPath(ctx, PITCH, mapX, mapZ);
  ctx.fill();
  ctx.stroke();
  lineSeg(ctx, [PITCH.x0, 0], [PITCH.x1, 0], mapX, mapZ);
  ellipsePath(ctx, PITCH.centerCircleRadius, PITCH.centerCircleRadius, mapX, mapZ, 24);
  ctx.stroke();

  // 4 signature floodlight towers
  ctx.fillStyle = '#facc15';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = Math.max(0.75, 1.2 * scale);
  const dotR = Math.max(2, 4.5 * scale);
  for (const tower of BOWL.floodlights) {
    const p = toWorld(tower.lx, tower.lz);
    ctx.beginPath();
    ctx.arc(mapX(p.x), mapZ(p.z), dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Create the lazily-built Jawaharlal Nehru International Stadium (Kaloor, Kochi) module.
 * Zero GPU/CPU work is done until the player enters STADIUM_PRELOAD_RADIUS.
 */
export function createStadium(scene) {
  let built = false;
  let group = null;
  let colliders = null;
  let lights = null;
  let parts = EMPTY;
  const currentLight = { ...LIGHT_FALLBACK };

  function build() {
    built = true;
    group = new THREE.Group();
    group.name = 'jln-stadium-kochi';
    group.position.set(STADIUM_ORIGIN.x, STADIUM_HEIGHT, STADIUM_ORIGIN.z);
    group.rotation.y = STADIUM_GROUP_ROTATION_Y;
    scene.add(group);

    const materials = createStadiumMaterials();
    lights = createLightRegistry();
    colliders = createColliders();
    const opts = {
      group,
      addCollider: (box) => colliders.add(box),
      materials,
      lights,
      toWorld,
      localAngle: STADIUM_ANGLE,
    };

    parts = [
      buildField(opts),
      buildBowl(opts),
      buildPlaza(opts),
      buildStadiumLife(opts),
      buildStadiumOsmTwin(opts),
    ];
    lights.setNight(0, 0);
    for (let i = 0; i < parts.length; i++) {
      parts[i]?.update?.(0, 0, currentLight);
    }
  }

  function update(x, z, t = 0, dt = 0, lightState = null) {
    const inside = Math.hypot(x - STADIUM_ORIGIN.x, z - STADIUM_ORIGIN.z) <= STADIUM_PRELOAD_RADIUS;
    if (!inside) {
      if (group) group.visible = false;
      return;
    }
    if (!built) build();
    group.visible = true;

    if (lightState) {
      currentLight.night = lightState.night ?? 0;
      currentLight.monsoon = lightState.monsoon ?? 0;
      currentLight.lampGlow = lightState.lampGlow ?? 0;
      currentLight.signGlow = lightState.signGlow ?? 0.25;
      currentLight.sunElevation = lightState.sunElevation ?? 0.6;
      lights.setNight(currentLight.night, currentLight.monsoon * 0.75);
    }

    if (dt > 0 || lightState) {
      for (let i = 0; i < parts.length; i++) {
        parts[i]?.update?.(t, dt, currentLight);
      }
    }
  }

  function near(x, z) {
    if (!colliders || !onStadiumBuildingClearance(x, z, 120)) return EMPTY;
    return colliders.near(x, z);
  }

  return {
    update,
    tick: update,
    near,
    drawMap: drawStadiumMap,
    isBuilt: () => built,
  };
}

import * as THREE from 'three';
import { createColliders } from '../geometry/grid.js';
import {
  COASTLINE_POLY,
  FORTKOCHI_ANGLE,
  FORTKOCHI_BOUNDS,
  FORTKOCHI_GROUP_ROTATION_Y,
  FORTKOCHI_HEIGHT,
  FORTKOCHI_ORIGIN,
  FORTKOCHI_PRELOAD_RADIUS,
  FORTKOCHI_STARTS,
  inFortKochi,
  inWater,
  LANDMARKS,
  onFortKochiClearance,
  toWorld,
  WATER_BOUNDS,
} from './layout.js';
import { createFortKochiMaterials, createLightRegistry } from './materials.js';
import { buildWaterfront } from './waterfront.js';
import { buildFortKochiOsmTwin } from './osmTwin.js';
import { buildFortKochiLife } from './life.js';

export { FORTKOCHI_BOUNDS, FORTKOCHI_HEIGHT, FORTKOCHI_STARTS, inFortKochi, inWater, onFortKochiClearance };

// Exact local bounding box of src/fortkochi/osmData.json buildings (with small pad)
// so generic grey OSM boxes from public/kerala/*.bin don't Z-fight with osmTwin polygons.
const TWIN_LOCAL_BOUNDS = { x0: -810, x1: 2290, z0: -810, z1: 1490 };

export function onFortKochiBuildingClearance(x, z, margin = 0) {
  if (onFortKochiClearance(x, z, margin)) return true;
  const lx = x - FORTKOCHI_ORIGIN.x;
  const lz = z - FORTKOCHI_ORIGIN.z;
  return (
    lx >= TWIN_LOCAL_BOUNDS.x0 - margin
    && lx <= TWIN_LOCAL_BOUNDS.x1 + margin
    && lz >= TWIN_LOCAL_BOUNDS.z0 - margin
    && lz <= TWIN_LOCAL_BOUNDS.z1 + margin
  );
}

const EMPTY = [];
const LIGHT_FALLBACK = { night: 0, monsoon: 0, lampGlow: 0, signGlow: 0.25, sunElevation: 0.6 };

function polyPath(ctx, pts, mapX, mapZ, close = true) {
  ctx.beginPath();
  pts.forEach(([lx, lz], i) => {
    const p = toWorld(lx, lz);
    if (i === 0) ctx.moveTo(mapX(p.x), mapZ(p.z));
    else ctx.lineTo(mapX(p.x), mapZ(p.z));
  });
  if (close) ctx.closePath();
}

function boxPath(ctx, { x, z, w, d }, mapX, mapZ) {
  const hw = w / 2;
  const hd = d / 2;
  const p0 = toWorld(x - hw, z - hd);
  const p1 = toWorld(x + hw, z - hd);
  const p2 = toWorld(x + hw, z + hd);
  const p3 = toWorld(x - hw, z + hd);
  ctx.beginPath();
  ctx.moveTo(mapX(p0.x), mapZ(p0.z));
  ctx.lineTo(mapX(p1.x), mapZ(p1.z));
  ctx.lineTo(mapX(p2.x), mapZ(p2.z));
  ctx.lineTo(mapX(p3.x), mapZ(p3.z));
  ctx.closePath();
}

function rectBoundsPath(ctx, { x0, x1, z0, z1 }, mapX, mapZ) {
  const p0 = toWorld(x0, z0);
  const p1 = toWorld(x1, z0);
  const p2 = toWorld(x1, z1);
  const p3 = toWorld(x0, z1);
  ctx.beginPath();
  ctx.moveTo(mapX(p0.x), mapZ(p0.z));
  ctx.lineTo(mapX(p1.x), mapZ(p1.z));
  ctx.lineTo(mapX(p2.x), mapZ(p2.z));
  ctx.lineTo(mapX(p3.x), mapZ(p3.z));
  ctx.closePath();
}

/**
 * Draw Fort Kochi peninsula coastline, harbour water, Parade Ground, heritage streets,
 * monuments, ferry jetty, and Chinese fishing net markers onto any 2D map canvas.
 */
export function drawFortKochiMap(ctx, mapX, mapZ, scale) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const x0 = mapX(FORTKOCHI_BOUNDS.x0);
  const x1 = mapX(FORTKOCHI_BOUNDS.x1);
  const z0 = mapZ(FORTKOCHI_BOUNDS.z0);
  const z1 = mapZ(FORTKOCHI_BOUNDS.z1);
  if (Math.max(x0, x1) < 0 || Math.max(z0, z1) < 0 || Math.min(x0, x1) > w || Math.min(z0, z1) > h) {
    return;
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Arabian Sea & Kochi Harbour water
  ctx.fillStyle = 'rgba(12, 68, 96, 0.85)';
  polyPath(ctx, WATER_BOUNDS.arabianSea, mapX, mapZ, true);
  ctx.fill();
  polyPath(ctx, WATER_BOUNDS.harbourChannel, mapX, mapZ, true);
  ctx.fill();

  // Golden Fort Kochi Beach strip
  ctx.fillStyle = '#d9b97e';
  rectBoundsPath(ctx, LANDMARKS.fortKochiBeach, mapX, mapZ);
  ctx.fill();

  // Coastline edge
  ctx.strokeStyle = '#e5cf9c';
  ctx.lineWidth = Math.max(1.5, 3 * scale);
  polyPath(ctx, COASTLINE_POLY, mapX, mapZ, false);
  ctx.stroke();

  // Ferry route & shipping channel markers
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.7)';
  ctx.lineWidth = Math.max(1, 2 * scale);
  ctx.setLineDash([Math.max(3, 18 * scale), Math.max(3, 14 * scale)]);
  polyPath(ctx, [WATER_BOUNDS.ferryRoute.from, WATER_BOUNDS.ferryRoute.to], mapX, mapZ, false);
  ctx.stroke();
  ctx.setLineDash([]);

  // Parade Ground turf
  ctx.fillStyle = '#1f7a43';
  boxPath(ctx, LANDMARKS.paradeGround, mapX, mapZ);
  ctx.fill();

  // Heritage streets (Princess St, Jew Town, Bazaar Rd)
  ctx.strokeStyle = '#e2e8f0';
  for (const street of [LANDMARKS.princessStreet, LANDMARKS.jewTown, LANDMARKS.bazaarRoad]) {
    ctx.lineWidth = Math.max(1.5, street.width * scale * 0.85);
    polyPath(ctx, street.points, mapX, mapZ, false);
    ctx.stroke();
  }

  // Hero monuments
  const monuments = [
    [LANDMARKS.fortEmmanuel, '#9a5b3c'],
    [LANDMARKS.bastionBungalow, '#b86a3a'],
    [LANDMARKS.stFrancisChurch, '#f8fafc'],
    [LANDMARKS.santaCruzBasilica, '#f8fafc'],
    [LANDMARKS.dutchCemetery, '#64748b'],
    [LANDMARKS.aspinwallHouse, '#d97706'],
    [LANDMARKS.mattancherryPalace, '#fef3c7'],
    [LANDMARKS.paradesiSynagogue, '#e0f2fe'],
    [LANDMARKS.ferryJetty, '#0d9488'],
  ];
  for (const [m, fill] of monuments) {
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(0.75, 1.2 * scale);
    boxPath(ctx, m, mapX, mapZ);
    ctx.fill();
    ctx.stroke();
  }

  // 13 Chinese Fishing Nets markers
  ctx.fillStyle = '#f59e0b';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = Math.max(0.5, 1 * scale);
  const netR = Math.max(1.8, 3.6 * scale);
  for (const net of LANDMARKS.chineseNets) {
    const p = toWorld(net.x, net.z);
    ctx.beginPath();
    ctx.arc(mapX(p.x), mapZ(p.z), netR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Create the lazily-built Fort Kochi FULL module (waterfront, 8 monuments, colonial
 * streets, Jew Town & living harbour). Zero GPU/CPU work outside FORTKOCHI_PRELOAD_RADIUS.
 */
export function createFortKochi(scene) {
  let built = false;
  let group = null;
  let colliders = null;
  let lights = null;
  let parts = EMPTY;
  const currentLight = { ...LIGHT_FALLBACK };

  function build() {
    built = true;
    group = new THREE.Group();
    group.name = 'fort-kochi-full';
    group.position.set(FORTKOCHI_ORIGIN.x, FORTKOCHI_HEIGHT, FORTKOCHI_ORIGIN.z);
    group.rotation.y = FORTKOCHI_GROUP_ROTATION_Y;
    scene.add(group);

    const materials = createFortKochiMaterials();
    lights = createLightRegistry();
    colliders = createColliders();
    const opts = {
      group,
      addCollider: (box) => colliders.add(box),
      materials,
      lights,
      toWorld,
      localAngle: FORTKOCHI_ANGLE,
    };

    parts = [
      buildWaterfront(opts),
      buildFortKochiOsmTwin(opts),
      buildFortKochiLife(opts),
    ];
    lights.setNight(0, 0);
    for (let i = 0; i < parts.length; i++) {
      parts[i]?.update?.(0, 0, currentLight);
    }
  }

  function update(x, z, t = 0, dt = 0, lightState = null) {
    const inside = Math.hypot(x - FORTKOCHI_ORIGIN.x, z - FORTKOCHI_ORIGIN.z) <= FORTKOCHI_PRELOAD_RADIUS;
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
    if (!colliders || !onFortKochiBuildingClearance(x, z, 120)) return EMPTY;
    return colliders.near(x, z);
  }

  return {
    update,
    tick: update,
    near,
    drawMap: drawFortKochiMap,
    isBuilt: () => built,
  };
}

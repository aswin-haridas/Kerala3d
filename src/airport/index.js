import * as THREE from 'three';
import { createColliders } from '../geometry/grid.js';
import {
  AIRPORT_ANGLE,
  AIRPORT_BOUNDS,
  AIRPORT_GROUP_ROTATION_Y,
  AIRPORT_HEIGHT,
  AIRPORT_ORIGIN,
  AIRPORT_PRELOAD_RADIUS,
  AIRPORT_STARTS,
  inAirport,
  onAirportClearance,
  toLocal,
  toWorld,
} from './layout.js';
import { createAirportMaterials, createLightRegistry } from './materials.js';
import { buildAirportOsmTwin } from './osmTwin.js';
import osmData from './osmData.json' with { type: 'json' };

export { AIRPORT_BOUNDS, AIRPORT_HEIGHT, AIRPORT_STARTS, inAirport, onAirportClearance };

// Exact local bounding box of src/airport/osmData.json (covers full real RWY 09/27, solar & 320 buildings).
const TWIN_LOCAL_BOUNDS = { x0: -2370, x1: 3705, z0: -1590, z1: 905 };

export function onAirportBuildingClearance(x, z, margin = 0) {
  if (onAirportClearance(x, z, margin)) return true;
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

function polyPath(ctx, ring, mapX, mapZ, close = true) {
  if (!ring?.length) return;
  ctx.beginPath();
  for (let i = 0; i < ring.length; i++) {
    const p = toWorld(ring[i][0], ring[i][1]);
    if (i === 0) ctx.moveTo(mapX(p.x), mapZ(p.z));
    else ctx.lineTo(mapX(p.x), mapZ(p.z));
  }
  if (close) ctx.closePath();
}

const TWIN_WORLD_BOUNDS = (() => {
  const cs = [
    toWorld(TWIN_LOCAL_BOUNDS.x0, TWIN_LOCAL_BOUNDS.z0),
    toWorld(TWIN_LOCAL_BOUNDS.x1, TWIN_LOCAL_BOUNDS.z0),
    toWorld(TWIN_LOCAL_BOUNDS.x1, TWIN_LOCAL_BOUNDS.z1),
    toWorld(TWIN_LOCAL_BOUNDS.x0, TWIN_LOCAL_BOUNDS.z1),
  ];
  return {
    x0: Math.min(...cs.map((c) => c.x)),
    x1: Math.max(...cs.map((c) => c.x)),
    z0: Math.min(...cs.map((c) => c.z)),
    z1: Math.max(...cs.map((c) => c.z)),
  };
})();

/**
 * Draw real 1:1 OSM Nedumbassery Airport (runway, 52 taxiways, 7 aprons,
 * 139 solar arrays, terminals/hangars/ATC) onto any 2D map canvas.
 */
export function drawAirportMap(ctx, mapX, mapZ, scale) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const x0 = mapX(TWIN_WORLD_BOUNDS.x0);
  const x1 = mapX(TWIN_WORLD_BOUNDS.x1);
  const z0 = mapZ(TWIN_WORLD_BOUNDS.z0);
  const z1 = mapZ(TWIN_WORLD_BOUNDS.z1);
  if (Math.max(x0, x1) < 0 || Math.max(z0, z1) < 0 || Math.min(x0, x1) > w || Math.min(z0, z1) > h) {
    return;
  }

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Aprons
  ctx.fillStyle = '#6f767c';
  for (const a of osmData.aeroways?.aprons || []) {
    polyPath(ctx, a.ring, mapX, mapZ, true);
    ctx.fill();
  }

  // Real solar farm polygons
  ctx.fillStyle = '#1b3f6e';
  for (const s of osmData.solar || []) {
    polyPath(ctx, s.ring, mapX, mapZ, true);
    ctx.fill();
  }

  // Real taxiways
  ctx.strokeStyle = '#8b949c';
  for (const t of osmData.aeroways?.taxiways || []) {
    ctx.lineWidth = Math.max(1.5, (t.width || 23) * scale);
    polyPath(ctx, t.pts, mapX, mapZ, false);
    ctx.stroke();
  }

  // Real Runway 09/27
  for (const r of osmData.aeroways?.runways || []) {
    ctx.strokeStyle = '#33383e';
    ctx.lineCap = 'butt';
    ctx.lineWidth = Math.max(3, (r.width || 45) * scale);
    polyPath(ctx, r.pts, mapX, mapZ, false);
    ctx.stroke();
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = Math.max(1, 2.2 * scale);
    ctx.setLineDash([Math.max(4, 30 * scale), Math.max(4, 24 * scale)]);
    polyPath(ctx, r.pts, mapX, mapZ, false);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Real terminals, hangars & towers
  for (const b of osmData.buildings || []) {
    const aero = b.tags?.aeroway;
    if (!aero) continue;
    ctx.fillStyle = aero === 'terminal' ? '#b8532a' : aero === 'tower' ? '#0d3666' : '#475569';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(0.75, 1.3 * scale);
    polyPath(ctx, b.ring, mapX, mapZ, true);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Create the lazily-built Nedumbassery Airport (CIAL / COK) world module.
 * Zero GPU/CPU work is done until the player enters AIRPORT_PRELOAD_RADIUS.
 */
export function createAirport(scene) {
  let built = false;
  let group = null;
  let colliders = null;
  let lights = null;
  let parts = EMPTY;
  const currentLight = { ...LIGHT_FALLBACK };

  function build() {
    built = true;
    group = new THREE.Group();
    group.name = 'nedumbassery-airport';
    group.position.set(AIRPORT_ORIGIN.x, AIRPORT_HEIGHT, AIRPORT_ORIGIN.z);
    group.rotation.y = AIRPORT_GROUP_ROTATION_Y;
    scene.add(group);

    const materials = createAirportMaterials();
    lights = createLightRegistry();
    colliders = createColliders();
    const opts = {
      group,
      addCollider: (box) => colliders.add(box),
      materials,
      lights,
      toWorld,
      localAngle: AIRPORT_ANGLE,
    };

    parts = [
      buildAirportOsmTwin(opts),
    ];
    lights.setNight(0, 0);
    for (let i = 0; i < parts.length; i++) {
      parts[i]?.update?.(0, 0, currentLight);
    }
  }

  function update(x, z, t = 0, dt = 0, lightState = null) {
    const inside = Math.hypot(x - AIRPORT_ORIGIN.x, z - AIRPORT_ORIGIN.z) <= AIRPORT_PRELOAD_RADIUS;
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
    if (!colliders || !onAirportBuildingClearance(x, z, 120)) return EMPTY;
    return colliders.near(x, z);
  }

  return {
    update,
    tick: update,
    near,
    drawMap: drawAirportMap,
    isBuilt: () => built,
  };
}

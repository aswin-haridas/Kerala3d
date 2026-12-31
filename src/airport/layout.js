/**
 * Shared coordinate foundation & real-world OSM-aligned layout for
 * Cochin International Airport (CIAL / COK), Nedumbassery.
 *
 * Pure ES module (no Three.js or DOM dependency) so Node tests and all
 * airport builders import from a single source of truth.
 *
 * Coordinate convention:
 * - Kerala3d world: Y-up, meters, East = +x, North = -z, South = +z.
 * - Airport local frame:
 *     origin = AIRPORT_ORIGIN ({ x: 5588.4, z: -8055.9 }) — Runway 09/27 center
 *     angle  = AIRPORT_ANGLE (-0.0076535 rad ≈ -0.4385°, heading 089.56° true)
 *     Local +X = west → east along Runway 09 → 27  (cos A, sin A)
 *     Local +Z = south (away from terminals)        (-sin A, cos A)
 *     Local -Z = north (toward taxiway, apron, T3, T1, ATC, cargo, solar, road)
 * - Three.js Group alignment:
 *     group.position.set(AIRPORT_ORIGIN.x, AIRPORT_HEIGHT, AIRPORT_ORIGIN.z);
 *     group.rotation.y = AIRPORT_GROUP_ROTATION_Y; // === -AIRPORT_ANGLE
 *     (Verified: rotating (lx, 0, lz) by rotation.y = -A maps to
 *       wx = lx*cos(A) - lz*sin(A), wz = lx*sin(A) + lz*cos(A) — exact match.)
 * - Heading convention (matches src/drive/car.js where forward = (sin h, cos h)):
 *     facing East (+X / RWY 09→27): Math.PI / 2 - AIRPORT_ANGLE
 *     facing West (-X / RWY 27→09): -Math.PI / 2 - AIRPORT_ANGLE
 *     facing South (+Z):            -AIRPORT_ANGLE
 *     facing North (-Z):            Math.PI - AIRPORT_ANGLE
 * - Aircraft local yaw (Three.js rotation.y, model nose along local -Z):
 *     yaw = 0         → nose North (-Z, parked nose-in at terminal)
 *     yaw = -Math.PI/2 → nose East (+X, Runway 09 takeoff)
 *     yaw = +Math.PI/2 → nose West (-X, Runway 27 takeoff)
 *
 * Collider shape expected by src/geometry/grid.js:
 *   { x, z, hw, hd, r } where (x, z) is world center, hw/hd are half-extents,
 *   and r = -AIRPORT_ANGLE + localRotationY (matching Three.js rotation.y) aligns overlapsBox():
 *     across = dx*cos(r) - dz*sin(r) === lx (when r = -AIRPORT_ANGLE)
 *     along  = dx*sin(r) + dz*cos(r) === lz (when r = -AIRPORT_ANGLE)
 */

import { closestOnLine, insidePolygon } from '../geometry/polyline.js';
import osmData from './osmData.json' with { type: 'json' };

// Least-squares fit from 24 real aluvaLandmarks in src/world/geo.json (max err < 0.06 m)
const GEO_FIT = {
  refLat: 10.112107125,
  refLon: 76.35170254166667,
  refX: 1240.1833333333334,
  refZ: -3655.85,
  dxPerLon: 109602.97681168608,
  dzPerLat: -110600.38702338982,
};

export function latLonToWorld(lat, lon) {
  return {
    x: GEO_FIT.refX + (lon - GEO_FIT.refLon) * GEO_FIT.dxPerLon,
    z: GEO_FIT.refZ + (lat - GEO_FIT.refLat) * GEO_FIT.dzPerLat,
  };
}

// Real COK Runway 09/27 thresholds in lat/lon (matching blank runway corridor in public/kerala/1_-2.bin & 2_-2.bin)
const RWY09_WORLD_OSM = latLonToWorld(10.15177, 76.37558); // ≈ (3857.2, -8042.6)
const RWY27_WORLD_OSM = latLonToWorld(10.15201, 76.40717); // ≈ (7319.6, -8069.1)

/** Airport world origin at the midpoint of Runway 09/27. */
export const AIRPORT_ORIGIN = {
  x: (RWY09_WORLD_OSM.x + RWY27_WORLD_OSM.x) / 2, // 5588.4
  z: (RWY09_WORLD_OSM.z + RWY27_WORLD_OSM.z) / 2, // -8055.9
};

/**
 * Ground reference elevation at Nedumbassery.
 * terrain.heightAt(x, z) is 0.0325 m everywhere east of x=4940 (rising softly to ~0.18 m near x=4400
 * due to edge-blur along geo.bounds.z0=-7540); satellite ground sits at y = -0.06.
 */
export const AIRPORT_HEIGHT = 0.04;

/** Runway 09→27 heading angle in world XZ (radians, negative = slightly north of due east). */
export const AIRPORT_ANGLE = Math.atan2(
  RWY27_WORLD_OSM.z - RWY09_WORLD_OSM.z,
  RWY27_WORLD_OSM.x - RWY09_WORLD_OSM.x,
);

/** Use directly as Three.js group.rotation.y so local (lx, 0, lz) matches toWorld(lx, lz). */
export const AIRPORT_GROUP_ROTATION_Y = -AIRPORT_ANGLE;

const COS_A = Math.cos(AIRPORT_ANGLE);
const SIN_A = Math.sin(AIRPORT_ANGLE);

/** Convert world (x, z) → airport local (lx, lz). Exact inverse of toWorld. */
export function toLocal(x, z) {
  const dx = x - AIRPORT_ORIGIN.x;
  const dz = z - AIRPORT_ORIGIN.z;
  return {
    lx: dx * COS_A + dz * SIN_A,
    lz: -dx * SIN_A + dz * COS_A,
  };
}

/** Convert airport local (lx, lz) → world (x, z). Exact inverse of toLocal. */
export function toWorld(lx, lz) {
  return {
    x: AIRPORT_ORIGIN.x + lx * COS_A - lz * SIN_A,
    z: AIRPORT_ORIGIN.z + lx * SIN_A + lz * COS_A,
  };
}

export const worldToLocal = toLocal;
export const localToWorld = toWorld;

/** Convert a local axis-aligned box { x0, x1, z0, z1 } to a world collider for grid.js. */
export function localBoxToCollider({ x0, x1, z0, z1 }, extraRot = 0) {
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const w = toWorld(cx, cz);
  return {
    x: w.x,
    z: w.z,
    hw: (x1 - x0) / 2,
    hd: (z1 - z0) / 2,
    // overlapsBox computes across = dx*cos(r) - dz*sin(r), along = dx*sin(r) + dz*cos(r)
    // which matches toLocal (and Three.js rotation.y) when r = -AIRPORT_ANGLE + extraRot!
    r: -AIRPORT_ANGLE + extraRot,
  };
}

/** World heading for driving vehicles (src/drive/car.js convention: forward = [sin h, cos h]). */
export const AIRPORT_HEADINGS = {
  east: Math.PI / 2 - AIRPORT_ANGLE,
  west: -Math.PI / 2 - AIRPORT_ANGLE,
  south: -AIRPORT_ANGLE,
  north: Math.PI - AIRPORT_ANGLE,
};

/** Radius (m) around AIRPORT_ORIGIN used to preload the airport chunk cleanly. */
export const AIRPORT_PRELOAD_RADIUS = 4500;

/** Local extents covering the entireNedumbassery Airport footprint. */
export const AIRPORT_LOCAL_BOUNDS = {
  x0: -1860,
  x1: 2800,
  z0: -920,
  z1: 220,
};

function computeWorldBounds(local) {
  const corners = [
    toWorld(local.x0, local.z0),
    toWorld(local.x1, local.z0),
    toWorld(local.x1, local.z1),
    toWorld(local.x0, local.z1),
  ];
  return {
    x0: Math.min(...corners.map((c) => c.x)),
    x1: Math.max(...corners.map((c) => c.x)),
    z0: Math.min(...corners.map((c) => c.z)),
    z1: Math.max(...corners.map((c) => c.z)),
  };
}

/** Padded world bounding box covering runway, apron, terminals, forecourt, solar farm, cargo, approach. */
export const AIRPORT_BOUNDS = computeWorldBounds(AIRPORT_LOCAL_BOUNDS);

/** Runway 09/27 — CIAL real dimensions: 3400 m × 45 m with 7.5 m shoulders and 60 m blast pads. */
export const RUNWAY = {
  name: '09/27',
  length: 3400,
  width: 45,
  shoulderWidth: 7.5,
  totalWidth: 60,
  blastPadLength: 60,
  x0: -1700,
  x1: 1700,
  z: 0,
  z0: -22.5,
  z1: 22.5,
  shoulderZ0: -30,
  shoulderZ1: 30,
  blastPad09: { x0: -1760, x1: -1700, z0: -30, z1: 30 },
  blastPad27: { x0: 1700, x1: 1760, z0: -30, z1: 30 },
  displacedThreshold09: 0,
  displacedThreshold27: 0,
  threshold09: toWorld(-1700, 0),
  threshold27: toWorld(1700, 0),
  threshold09Local: { lx: -1700, lz: 0 },
  threshold27Local: { lx: 1700, lz: 0 },
  safetyStrip: { x0: -1820, x1: 1820, z0: -95, z1: 95 },
};

/** Parallel taxiway A, apron taxilane, runway exit connectors, and apron entries. */
export const TAXIWAYS = {
  parallel: {
    id: 'A',
    x0: -1700,
    x1: 1700,
    z: -140,
    width: 23,
    shoulderWidth: 7.5,
    z0: -151.5,
    z1: -128.5,
  },
  apronTaxilane: {
    id: 'L',
    x0: -720,
    x1: 980,
    z: -220,
    width: 23,
    z0: -231.5,
    z1: -208.5,
  },
  runwayConnectors: [
    { id: 'A1', from: [-1650, -140], to: [-1650, 0], width: 25, rapid: false },
    { id: 'A2', from: [-1150, -140], to: [-1150, 0], width: 23, rapid: false },
    { id: 'A3', from: [-530, -140], to: [-650, 0], width: 23, rapid: true },
    { id: 'A4', from: [-100, -140], to: [-100, 0], width: 23, rapid: false },
    { id: 'A5', from: [540, -140], to: [420, 0], width: 23, rapid: true },
    { id: 'A6', from: [920, -140], to: [920, 0], width: 23, rapid: false },
    { id: 'A7', from: [1280, -140], to: [1280, 0], width: 23, rapid: false },
    { id: 'A8', from: [1650, -140], to: [1650, 0], width: 25, rapid: false },
  ],
  apronConnectors: [
    { id: 'B1', from: [-680, -220], to: [-680, -140], width: 23 },
    { id: 'B2', from: [-265, -220], to: [-265, -140], width: 23 },
    { id: 'B3', from: [245, -220], to: [245, -140], width: 23 },
    { id: 'B4', from: [580, -220], to: [580, -140], width: 23 },
    { id: 'B5', from: [940, -220], to: [940, -140], width: 23 },
  ],
};

/** Main concrete apron facing T1, T3, ATC tower, cargo, and hangar access. */
export const APRON = {
  x0: -720,
  x1: 980,
  z0: -375,
  z1: -200,
  width: 1700,
  depth: 175,
  hangarPad: { x0: 960, x1: 1140, z0: -360, z1: -200 },
  serviceRoadZ: -364,
};

/**
 * Aircraft parking stands.
 * - (lx, lz): geometric fuselage center (nose faces North -Z, yaw = 0 in Three.js -Z forward convention).
 * - (noseX, noseZ): nose tip position for jet bridge alignment.
 * - maxSpan / maxLength: ICAO envelope (Code E widebody 65×74 m, Code C narrowbody 36×38 m).
 */
function makeStand(id, terminal, lx, lz, sizeClass, jetBridge = false) {
  const isWide = sizeClass === 'E';
  const maxSpan = isWide ? 65 : 36;
  const maxLength = isWide ? 74 : 38;
  const noseX = lx;
  const noseZ = lz - maxLength / 2;
  const world = toWorld(lx, lz);
  return {
    id,
    terminal,
    size: isWide ? 'wide' : 'narrow',
    class: sizeClass,
    lx,
    lz,
    x: world.x,
    z: world.z,
    yaw: 0, // local -Z nose faces terminals
    heading: AIRPORT_HEADINGS.north,
    maxSpan,
    maxLength,
    noseX,
    noseZ,
    jetBridge,
  };
}

export const STANDS = [
  // Terminal 3 International contact stands (Code E widebody, 80 m pitch → 15 m wingtip gap)
  makeStand('T3-1', 'T3', -215, -316, 'E', true),
  makeStand('T3-2', 'T3', -135, -316, 'E', true),
  makeStand('T3-3', 'T3', -55, -316, 'E', true),
  makeStand('T3-4', 'T3', 25, -316, 'E', true),
  makeStand('T3-5', 'T3', 105, -316, 'E', true),
  makeStand('T3-6', 'T3', 185, -316, 'E', true),

  // Terminal 1 Domestic contact stands (Code C narrowbody, 52 m pitch → 16 m wingtip gap)
  makeStand('T1-1', 'T1', -590, -335, 'C', true),
  makeStand('T1-2', 'T1', -538, -335, 'C', true),
  makeStand('T1-3', 'T1', -486, -335, 'C', true),
  makeStand('T1-4', 'T1', -434, -335, 'C', true),
  makeStand('T1-5', 'T1', -382, -335, 'C', true),
  makeStand('T1-6', 'T1', -330, -335, 'C', true),

  // East remote & cargo stands (clear of ATC Tower & T3-6)
  makeStand('R-1', 'REMOTE', 290, -312, 'C', false),
  makeStand('R-2', 'REMOTE', 350, -312, 'C', false),
  makeStand('R-3', 'REMOTE', 410, -312, 'C', false),
  makeStand('R-4', 'CARGO', 670, -312, 'E', false),
  makeStand('R-5', 'CARGO', 760, -312, 'E', false),
  makeStand('R-6', 'CARGO', 850, -312, 'C', false),
];

/** Terminal 3 — International Terminal (Kerala Mangalore-tiled pitched roofs + sweeping glass concourse). */
export const TERMINAL_3 = {
  id: 'T3',
  name: 'Terminal 3 (International)',
  ml: 'ടെർമിനൽ 3 (അന്താരാഷ്ട്രം)',
  x0: -260,
  x1: 240,
  z0: -475,
  z1: -375,
  width: 500,
  depth: 100,
  height: 22,
  ridgeHeight: 27,
  airsideZ: -375,
  landsideZ: -475,
  canopy: { x0: -220, x1: 200, z0: -498, z1: -475, height: 10.5 },
  center: { lx: -10, lz: -425 },
};

/** Terminal 1 — Domestic Terminal (flanking west of T3). */
export const TERMINAL_1 = {
  id: 'T1',
  name: 'Terminal 1 (Domestic)',
  ml: 'ടെർമിനൽ 1 (ആഭ്യന്തരം)',
  x0: -620,
  x1: -300,
  z0: -465,
  z1: -375,
  width: 320,
  depth: 90,
  height: 17,
  ridgeHeight: 21,
  airsideZ: -375,
  landsideZ: -465,
  canopy: { x0: -580, x1: -340, z0: -488, z1: -465, height: 9 },
  center: { lx: -460, lz: -420 },
};

/** Air Traffic Control Tower (east of T3, panoramic view of RWY 09/27 & apron). */
export const ATC_TOWER = {
  id: 'ATC',
  name: 'COK ATC Tower',
  x0: 496,
  x1: 524,
  z0: -410,
  z1: -382,
  center: { lx: 510, lz: -396 },
  baseRadius: 12,
  cabHeight: 46,
  height: 56,
};

/** Cargo & Logistics Complex (east side, adjacent to cargo stands R-4..R-6). */
export const CARGO = {
  id: 'CARGO',
  name: 'CIAL Cargo Complex',
  x0: 600,
  x1: 920,
  z0: -525,
  z1: -385,
  width: 320,
  depth: 140,
  height: 14,
  center: { lx: 760, lz: -455 },
};

/** Aircraft Maintenance Hangar (far east, facing hangarPad apron extension). */
export const HANGAR = {
  id: 'HANGAR',
  name: 'MRO Hangar',
  x0: 960,
  x1: 1140,
  z0: -470,
  z1: -360,
  width: 180,
  depth: 110,
  height: 22,
  doorFace: 'south', // +Z onto APRON.hangarPad
  center: { lx: 1050, lz: -415 },
};

/** ARFF Crash/Fire Station (west mid-airfield with rapid access to RWY 09/27 & Taxiway A). */
export const FIRE_STATION = {
  id: 'ARFF',
  name: 'ARFF Fire Station',
  x0: -920,
  x1: -840,
  z0: -265,
  z1: -205,
  width: 80,
  depth: 60,
  height: 10,
  center: { lx: -880, lz: -235 },
};

/** CIAL Solar Farms — world's first fully solar-powered airport. */
export const SOLAR_FARM = {
  northeast: {
    x0: 300,
    x1: 880,
    z0: -810,
    z1: -580,
    blocks: [
      { x0: 305, x1: 485, z0: -802, z1: -702 },
      { x0: 500, x1: 680, z0: -802, z1: -702 },
      { x0: 695, x1: 875, z0: -802, z1: -702 },
      { x0: 305, x1: 485, z0: -686, z1: -588 },
      { x0: 500, x1: 680, z0: -686, z1: -588 },
      { x0: 695, x1: 875, z0: -686, z1: -588 },
    ],
  },
  west: {
    x0: -1120,
    x1: -720,
    z0: -660,
    z1: -380,
    blocks: [
      { x0: -1112, x1: -932, z0: -652, z1: -530 },
      { x0: -912, x1: -728, z0: -652, z1: -530 },
      { x0: -1112, x1: -932, z0: -510, z1: -388 },
      { x0: -912, x1: -728, z0: -510, z1: -388 },
    ],
  },
};

/** Landside pickup/drop-off forecourt & plazas. */
export const FORECOURT = {
  t3Curb: { x0: -260, x1: 240, z0: -528, z1: -475 },
  t1Curb: { x0: -620, x1: -300, z0: -518, z1: -465 },
  plaza: { x0: -260, x1: 240, z0: -560, z1: -528 },
  connectorWalk: { x0: -300, x1: -260, z0: -465, z1: -375 },
  roundabout: { lx: -10, lz: -575, outerRadius: 34, innerRadius: 19, roadWidth: 15 },
  t1Roundabout: { lx: -460, lz: -575, outerRadius: 24, innerRadius: 12, roadWidth: 12 },
};

/** Public surface parking lots with solar carports, split around the central T3 axial boulevard. */
export const PARKING_LOT = {
  west: { x0: -580, x1: -110, z0: -760, z1: -620 },
  east: { x0: 85, x1: 240, z0: -760, z1: -620 },
};

/** Divided palm-lined approach boulevard aligned with real OSM Airport Road roundabouts. */
export const APPROACH_ROAD = {
  // West edge joins real OSM Airport Road at world ≈ (4564, -8831) → local (-1018, -783)
  osmJoinLocal: { lx: -1020, lz: -783 },
  osmJoinWorld: toWorld(-1020, -783),
  carriagewayWidth: 8.5,
  medianWidth: 4.0,
  totalWidth: 21.0,
  spine: [
    [-1020, -783],
    [-860, -802],
    [-720, -812],
    [-442, -833], // Real OSM Roundabout T1
    [-198, -845], // Real OSM Roundabout T3
    [20, -855],   // Real OSM Roundabout East
    [560, -855],  // East Cargo Turnoff
  ],
  gateArch: { lx: -720, lz: -812, width: 34, depth: 8, clearanceHeight: 11, totalHeight: 16 },
  centralBoulevard: { from: [-10, -855], to: [-10, -575], width: 22 },
  t1Connector: { from: [-460, -833], to: [-460, -575], width: 16 },
  cargoRoad: { from: [560, -855], to: [560, -525], width: 14 },
  osmRoundabouts: [
    { id: 'RB-T1', lx: -442, lz: -833, radius: 16 },
    { id: 'RB-T3', lx: -198, lz: -845, radius: 18 },
    { id: 'RB-E', lx: 20, lz: -855, radius: 14 },
  ],
};

/** Runway and taxiways as mapped (local frame), with nothing but airfield between them. */
export const AIRSIDE_LOCAL_BOUNDS = { x0: -1010, x1: 2790, z0: -145, z1: 200 };

const boxed = (ring) => {
  const [xs, zs] = [0, 1].map((axis) => ring.map((p) => p[axis]));
  return { ring, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
};
const { runways, taxiways, aprons } = osmData.aeroways;
const APRONS = aprons.map(({ ring }) => boxed(ring));
const GROUNDS = [
  ...APRONS,
  ...osmData.solar.map(({ ring }) => boxed(ring)),
  ...osmData.buildings.filter(({ tags }) => tags?.aeroway).map(({ ring }) => boxed(ring)),
];
/** Rectangles around all of it, where no tall grass grows. */
export const CLEARANCE_ZONES = [AIRSIDE_LOCAL_BOUNDS, ...GROUNDS];

const RUNWAY_SHOULDERS = 15;
const STRIPS = [
  ...runways.map(({ pts, width }) => ({ ...boxed(pts), half: (width + RUNWAY_SHOULDERS) / 2 })),
  ...taxiways.map(({ pts, width }) => ({ ...boxed(pts), half: (width || 23) / 2 })),
];

const inRect = (lx, lz, r, margin = 0) => (
  lx >= r.x0 - margin && lx <= r.x1 + margin && lz >= r.z0 - margin && lz <= r.z1 + margin
);

/** True if world (x, z) lies within the padded AIRPORT_BOUNDS box. */
export function inAirport(x, z, margin = 0) {
  return (
    x >= AIRPORT_BOUNDS.x0 - margin &&
    x <= AIRPORT_BOUNDS.x1 + margin &&
    z >= AIRPORT_BOUNDS.z0 - margin &&
    z <= AIRPORT_BOUNDS.z1 + margin
  );
}

/** True if world (x, z) lies inside the secure airside area (runway, taxiways, apron, ARFF). */
export function inAirside(x, z, margin = 0) {
  const { lx, lz } = toLocal(x, z);
  return inRect(lx, lz, AIRSIDE_LOCAL_BOUNDS, margin);
}

/**
 * True if world (x, z) is on the airfield, an apron, a solar field or an airport building,
 * where mapped roads, houses and trees must give way.
 */
export function onAirportClearance(x, z, margin = 0) {
  const { lx, lz } = toLocal(x, z);
  if (!inRect(lx, lz, AIRPORT_LOCAL_BOUNDS, margin)) return false;
  return inRect(lx, lz, AIRSIDE_LOCAL_BOUNDS, margin)
    || GROUNDS.some((area) => inRect(lx, lz, area, margin) && (margin > 0 || insidePolygon(lx, lz, area.ring)));
}

/** True on the runway, a taxiway or an apron. */
export function onAirportPavement(x, z) {
  const { lx, lz } = toLocal(x, z);
  if (!inRect(lx, lz, AIRPORT_LOCAL_BOUNDS)) return false;
  return APRONS.some((area) => inRect(lx, lz, area) && insidePolygon(lx, lz, area.ring))
    || STRIPS.some((strip) => inRect(lx, lz, strip, strip.half) && closestOnLine(lx, lz, strip.ring).distance < strip.half);
}

/** Convenience list of main structural building bounding boxes (local frame) for colliders & tests. */
export const BUILDING_FOOTPRINTS = [
  { id: TERMINAL_3.id, x0: TERMINAL_3.x0, x1: TERMINAL_3.x1, z0: TERMINAL_3.z0, z1: TERMINAL_3.z1 },
  { id: TERMINAL_1.id, x0: TERMINAL_1.x0, x1: TERMINAL_1.x1, z0: TERMINAL_1.z0, z1: TERMINAL_1.z1 },
  { id: ATC_TOWER.id, x0: ATC_TOWER.x0, x1: ATC_TOWER.x1, z0: ATC_TOWER.z0, z1: ATC_TOWER.z1 },
  { id: CARGO.id, x0: CARGO.x0, x1: CARGO.x1, z0: CARGO.z0, z1: CARGO.z1 },
  { id: HANGAR.id, x0: HANGAR.x0, x1: HANGAR.x1, z0: HANGAR.z0, z1: HANGAR.z1 },
  { id: FIRE_STATION.id, x0: FIRE_STATION.x0, x1: FIRE_STATION.x1, z0: FIRE_STATION.z0, z1: FIRE_STATION.z1 },
];

const DRIVABLE = /^(primary|secondary|tertiary|unclassified|residential|service)$/;
/** The nearest point of a mapped line to local (lx, lz), facing `towards` (a world heading) as closely as the line allows. */
function startOn(lines, lx, lz, towards) {
  const hit = lines.map((points) => closestOnLine(lx, lz, points)).reduce((a, b) => (b.distance < a.distance ? b : a));
  const { x, z } = toWorld(hit.x, hit.z);
  const yaw = hit.yaw - AIRPORT_ANGLE;
  const heading = Math.cos(yaw - towards) >= 0 ? yaw : yaw + Math.PI;
  return [Number(x.toFixed(1)), Number(z.toFixed(1)), heading];
}
const roadLines = osmData.highways.filter(({ kind }) => DRIVABLE.test(kind)).map(({ pts }) => pts);

/** Fast-travel jump points: [worldX, worldZ, heading], on the mapped runway and roads. */
export const AIRPORT_STARTS = {
  'Nedumbassery Airport': startOn(roadLines, -400, -855, AIRPORT_HEADINGS.east),
  'COK Terminal 3': startOn(roadLines, 183, -697, AIRPORT_HEADINGS.south),
  'COK Terminal 1': startOn(roadLines, -240, -560, AIRPORT_HEADINGS.south),
  'COK Runway 09': startOn(runways.map(({ pts }) => pts), -640, 141, AIRPORT_HEADINGS.east),
};

/** Helper: return world-space colliders for all major airport buildings. */
export function buildAirportBuildingColliders() {
  return BUILDING_FOOTPRINTS.map((fp) => localBoxToCollider(fp));
}

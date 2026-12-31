/**
 * Shared coordinate foundation & real-world OSM-aligned layout for
 * Jawaharlal Nehru International Stadium, Kaloor, Kochi (JLN / Kaloor Stadium).
 * Home of Kerala Blasters FC ("Manjappada").
 *
 * Pure ES module (no Three.js or DOM dependency) so Node tests and all
 * stadium builders import from a single source of truth.
 *
 * Coordinate convention:
 * - Kerala3d world: Y-up, meters, East = +x, North = -z, South = +z.
 * - Stadium local frame:
 *     origin = STADIUM_ORIGIN ({ x: -4335.0, z: 9048.0 }) — real OSM JLN center
 *     angle  = STADIUM_ANGLE (-0.4208 rad ≈ -24.1°, rotated to match real OSM ellipse)
 *     Local +X = pitch width (west → east, ~68 m minor axis)  (cos A, sin A)
 *     Local +Z = pitch length (north → south, ~105 m major axis) (-sin A, cos A)
 *     Local -Z = north-northwest toward JLN Stadium Metro & Main Gate 1
 * - Three.js Group alignment:
 *     group.position.set(STADIUM_ORIGIN.x, STADIUM_HEIGHT, STADIUM_ORIGIN.z);
 *     group.rotation.y = STADIUM_GROUP_ROTATION_Y; // === -STADIUM_ANGLE
 *     (Verified: rotating (lx, 0, lz) by rotation.y = -A maps to
 *       wx = lx*cos(A) - lz*sin(A), wz = lx*sin(A) + lz*cos(A) — exact match.)
 * - Heading convention (matches src/drive/car.js where forward = (sin h, cos h)):
 *     facing East  (+X): Math.PI / 2 - STADIUM_ANGLE
 *     facing West  (-X): -Math.PI / 2 - STADIUM_ANGLE
 *     facing South (+Z): -STADIUM_ANGLE
 *     facing North (-Z): Math.PI - STADIUM_ANGLE
 * - Collider shape expected by src/geometry/grid.js:
 *     { x, z, hw, hd, r } with r = -STADIUM_ANGLE + extraRot (matches Three.js rotation.y
 *     and overlapsBox() so across === lx, along === lz when extraRot === 0).
 * - Circular/roundabout colliders: use inscribed octagons (h = radius * 0.7 at 0 & π/4)
 *     via inscribedOctagonColliders() so corners never exceed 0.99 * radius!
 */

// Least-squares fit from real aluvaLandmarks in src/world/geo.json (max err < 0.06 m)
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

/** Real OSM center of JLN International Stadium, Kaloor (from public/kerala/-2_2.bin). */
export const STADIUM_ORIGIN = {
  x: -4335.0,
  z: 9048.0,
};

/** Ground reference elevation at Kaloor (terrain.heightAt is uniformly 0.0462 m). */
export const STADIUM_HEIGHT = 0.05;

/** Real OSM stadium minor-axis rotation in world XZ (pitch major axis runs NNW–SSE ≈ 65.9°). */
export const STADIUM_ANGLE = 1.15 - Math.PI / 2; // -0.4207963 rad ≈ -24.11°

/** Use directly as Three.js group.rotation.y so local (lx, 0, lz) matches toWorld(lx, lz). */
export const STADIUM_GROUP_ROTATION_Y = -STADIUM_ANGLE;

const COS_A = Math.cos(STADIUM_ANGLE);
const SIN_A = Math.sin(STADIUM_ANGLE);

/** Convert world (x, z) → stadium local (lx, lz). Exact inverse of toWorld. */
export function toLocal(x, z) {
  const dx = x - STADIUM_ORIGIN.x;
  const dz = z - STADIUM_ORIGIN.z;
  return {
    lx: dx * COS_A + dz * SIN_A,
    lz: -dx * SIN_A + dz * COS_A,
  };
}

/** Convert stadium local (lx, lz) → world (x, z). Exact inverse of toLocal. */
export function toWorld(lx, lz) {
  return {
    x: STADIUM_ORIGIN.x + lx * COS_A - lz * SIN_A,
    z: STADIUM_ORIGIN.z + lx * SIN_A + lz * COS_A,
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
    // Matches overlapsBox() and Three.js rotation.y convention!
    r: -STADIUM_ANGLE + extraRot,
  };
}

/** Inscribed octagon colliders for circular monuments/islands (max corner reach ≤ 0.99 * radius). */
export function inscribedOctagonColliders(lx, lz, radius) {
  const h = radius * 0.7;
  const box = { x0: lx - h, x1: lx + h, z0: lz - h, z1: lz + h };
  return [
    localBoxToCollider(box, 0),
    localBoxToCollider(box, Math.PI / 4),
  ];
}

/** World heading for driving vehicles (src/drive/car.js convention: forward = [sin h, cos h]). */
export const STADIUM_HEADINGS = {
  east: Math.PI / 2 - STADIUM_ANGLE,
  west: -Math.PI / 2 - STADIUM_ANGLE,
  south: -STADIUM_ANGLE,
  north: Math.PI - STADIUM_ANGLE,
};

/** Preload radius (m) around STADIUM_ORIGIN for lazy construction/visibility. */
export const STADIUM_PRELOAD_RADIUS = 3500;

/** Local extents covering bowl, ring road, VIP plaza, welcome monument, parking & approach stubs. */
export const STADIUM_LOCAL_BOUNDS = {
  x0: -280,
  x1: 280,
  z0: -290,
  z1: 280,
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

/** Padded world bounding box covering JLN Stadium grounds. */
export const STADIUM_BOUNDS = computeWorldBounds(STADIUM_LOCAL_BOUNDS);

/** FIFA regulation 105 × 68 m pitch (goals at north lz=-52.5 & south lz=+52.5) plus runoff apron. */
export const PITCH = {
  length: 105,
  width: 68,
  x0: -34,
  x1: 34,
  z0: -52.5,
  z1: 52.5,
  runoffX: 12,
  runoffZ: 14,
  turfX0: -46,
  turfX1: 46,
  turfZ0: -66.5,
  turfZ1: 66.5,
  apronRx: 56,
  apronRz: 76,
  goalWidth: 7.32,
  goalHeight: 2.44,
  goalDepth: 2.2,
  penaltyAreaWidth: 40.32,
  penaltyAreaDepth: 16.5,
  goalAreaWidth: 18.32,
  goalAreaDepth: 5.5,
  penaltySpotDist: 11,
  centerCircleRadius: 9.15,
  dugouts: [
    { id: 'home', lx: -39.5, lz: -14, length: 9, depth: 2.6, label: 'KERALA BLASTERS' },
    { id: 'away', lx: -39.5, lz: 14, length: 9, depth: 2.6, label: 'AWAY BENCH' },
  ],
  tunnel: { x0: -5.5, x1: 5.5, z0: -130, z1: -66, clearanceHeight: 6.0 },
};

/** Elliptical parametric point (angle 0 = +X east, +π/2 = +Z south, -π/2 = -Z north, π = -X west). */
function ellipsePoint(rx, rz, angle) {
  return {
    lx: Number((rx * Math.cos(angle)).toFixed(2)),
    lz: Number((rz * Math.sin(angle)).toFixed(2)),
    angle,
  };
}

/**
 * Iconic JLN International Stadium 3-tier elliptical bowl, cantilevered white tensile roof,
 * 4 leaning floodlight pylons, 2 giant LED video scoreboards, and 4 main gate portals.
 */
export const BOWL = {
  innerRx: 56,
  innerRz: 76,
  outerRx: 110,
  outerRz: 128,
  colonnadeRx: 110,
  colonnadeRz: 128,
  facadeHeight: 33.5,
  tiers: [
    { id: 1, name: 'Lower Tier', innerRx: 56, innerRz: 76, outerRx: 74, outerRz: 94, y0: 1.4, y1: 11.2, rows: 14, primary: 'yellow' },
    { id: 2, name: 'Club / VIP Tier', innerRx: 75, innerRz: 95, outerRx: 91, outerRz: 110, y0: 14.2, y1: 22.0, rows: 10, primary: 'blue' },
    { id: 3, name: 'Upper Manjappada Tier', innerRx: 92, innerRz: 111, outerRx: 108, outerRz: 126, y0: 22.8, y1: 31.8, rows: 13, primary: 'yellow' },
  ],
  vipBand: { innerRx: 73, innerRz: 93, y0: 11.4, y1: 14.0 },
  roof: {
    innerRx: 52,
    innerRz: 72,
    outerRx: 115,
    outerRz: 133,
    minY: 34.5,
    maxY: 40.0,
    ribCount: 48,
  },
  // 4 signature inclined cantilevered concrete floodlight towers (outside bowl, inside ring road kerb)
  floodlights: [
    { id: 'FL-NE', ...ellipsePoint(121, 138, -Math.PI / 4), height: 64, baseRadius: 4.2, bankWidth: 16, bankHeight: 8.5 },
    { id: 'FL-SE', ...ellipsePoint(121, 138, Math.PI / 4), height: 64, baseRadius: 4.2, bankWidth: 16, bankHeight: 8.5 },
    { id: 'FL-SW', ...ellipsePoint(121, 138, (3 * Math.PI) / 4), height: 64, baseRadius: 4.2, bankWidth: 16, bankHeight: 8.5 },
    { id: 'FL-NW', ...ellipsePoint(121, 138, (-3 * Math.PI) / 4), height: 64, baseRadius: 4.2, bankWidth: 16, bankHeight: 8.5 },
  ],
  // 2 giant LED video scoreboards perched at North & South upper rims facing the pitch
  scoreboards: [
    { id: 'SB-N', lx: 0, lz: -119, y: 31.0, width: 24, height: 10, yaw: Math.PI }, // faces +Z south
    { id: 'SB-S', lx: 0, lz: 119, y: 31.0, width: 24, height: 10, yaw: 0 },        // faces -Z north
  ],
  // 4 cardinal entrance portals (Gate 1 North is wide drivable VIP / Pitch Tunnel access)
  gates: [
    { id: 'GATE-1', name: 'Main VIP Gate', ml: 'പ്രധാന പ്രവേശന കവാടം', ...ellipsePoint(110, 128, -Math.PI / 2), width: 16, height: 9.0, drivable: true },
    { id: 'GATE-2', name: 'East Gate', ml: 'കിഴക്കൻ കവാടം', ...ellipsePoint(110, 128, 0), width: 12, height: 7.5, drivable: false },
    { id: 'GATE-3', name: 'South Manjappada Gate', ml: 'മഞ്ഞപ്പട ഗേറ്റ്', ...ellipsePoint(110, 128, Math.PI / 2), width: 14, height: 8.0, drivable: false },
    { id: 'GATE-4', name: 'West Press Gate', ml: 'പടിഞ്ഞാറൻ കവാടം', ...ellipsePoint(110, 128, Math.PI), width: 12, height: 7.5, drivable: false },
  ],
};

/** Outer circular/elliptical ring road, concourse promenade, VIP plaza, monument, parking & metro link. */
export const PLAZA = {
  concourse: { innerRx: 110, innerRz: 128, outerRx: 136, outerRz: 152 },
  ringRoad: {
    innerRx: 136,
    innerRz: 152,
    centerRx: 143,
    centerRz: 159,
    outerRx: 150,
    outerRz: 166,
    width: 14,
  },
  sidewalk: { innerRx: 150, innerRz: 166, outerRx: 158, outerRz: 174 },
  mainPlaza: { x0: -70, x1: 70, z0: -235, z1: -164 },
  // Offset west of x=0 so straight approach lane from north into Gate 1 stays completely open
  welcomeMonument: { lx: -32, lz: -196, radius: 6.5, height: 7.5 },
  parkingLots: {
    west: { x0: -245, x1: -170, z0: -95, z1: 95 },
    east: { x0: 170, x1: 245, z0: -95, z1: 95 },
    south: { x0: -95, x1: 95, z0: 185, z1: 245 },
  },
  metroWalkway: { from: [-98, -280], to: [-30, -230], width: 10 },
  approachRoads: {
    north: { from: [0, -278], to: [0, -158], width: 14 },
    south: { from: [0, 265], to: [0, 158], width: 12 },
    east: { from: [265, 0], to: [142, 0], width: 12 },
    west: { from: [-265, 0], to: [-142, 0], width: 12 },
  },
};

/** Tight local clearance rectangles suppressing overlapping OSM stadium polygons/buildings/trees/roads. */
export const CLEARANCE_ZONES = [
  { x0: -255, x1: 255, z0: -178, z1: 178 },  // Bowl, ring road, concourse, east/west parking
  { x0: -85, x1: 85, z0: -248, z1: -172 },   // North VIP plaza & welcome monument
  { x0: -110, x1: 110, z0: 172, z1: 258 },   // South parking lot
];

const inRect = (lx, lz, r, margin = 0) => (
  lx >= r.x0 - margin && lx <= r.x1 + margin && lz >= r.z0 - margin && lz <= r.z1 + margin
);

/** True if world (x, z) lies inside the padded STADIUM_BOUNDS box. */
export function inStadium(x, z, margin = 0) {
  return (
    x >= STADIUM_BOUNDS.x0 - margin &&
    x <= STADIUM_BOUNDS.x1 + margin &&
    z >= STADIUM_BOUNDS.z0 - margin &&
    z <= STADIUM_BOUNDS.z1 + margin
  );
}

/** True if world (x, z) lies inside the tight clearance footprint for OSM suppression. */
export function onStadiumClearance(x, z, margin = 0) {
  const { lx, lz } = toLocal(x, z);
  return CLEARANCE_ZONES.some((zone) => inRect(lx, lz, zone, margin));
}

/** True on the roads, plaza and parking around the bowl, but not on the grass of the pitch. */
export function onStadiumPavement(x, z) {
  if (!onStadiumClearance(x, z)) return false;
  const { lx, lz } = toLocal(x, z);
  return !inRect(lx, lz, { x0: PITCH.turfX0, x1: PITCH.turfX1, z0: PITCH.turfZ0, z1: PITCH.turfZ1 });
}

/** Fast-travel jump points: [worldX, worldZ, heading]. All on open drivable ground. */
function makeStart(lx, lz, heading) {
  const w = toWorld(lx, lz);
  return [Number(w.x.toFixed(1)), Number(w.z.toFixed(1)), heading];
}

export const STADIUM_STARTS = {
  'JLN Stadium Kochi': makeStart(0, -159, STADIUM_HEADINGS.east),
  'JLN Main Gate': makeStart(0, -182, STADIUM_HEADINGS.south),
  'JLN Pitch': makeStart(0, -36, STADIUM_HEADINGS.south),
};

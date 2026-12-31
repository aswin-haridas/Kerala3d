/**
 * Shared coordinate foundation & real-world OSM-aligned layout for
 * Fort Kochi FULL (heritage peninsula, waterfront, Chinese fishing nets,
 * churches, colonial streets, Aspinwall, Mattancherry Palace, Jew Town &
 * living Kochi Harbour).
 *
 * Pure ES module (no Three.js or DOM dependency).
 *
 * Coordinate convention:
 * - World-aligned (FORTKOCHI_ANGLE = 0) so real OSM street curves line up seamlessly.
 * - Origin: FORTKOCHI_ORIGIN = { x: -10600, z: 12500 }.
 * - Local +X = East, Local -Z = North (harbour mouth / Vypeen), Local +Z = South.
 * - Group transform:
 *     group.position.set(FORTKOCHI_ORIGIN.x, FORTKOCHI_HEIGHT, FORTKOCHI_ORIGIN.z);
 *     group.rotation.y = FORTKOCHI_GROUP_ROTATION_Y; // === 0
 * - Heading convention (src/drive/car.js: forward = [sin h, cos h]):
 *     east = Math.PI / 2, west = -Math.PI / 2, south = 0, north = Math.PI
 * - Colliders: localBoxToCollider({ x0, x1, z0, z1 }, extraRot) with
 *     r = -FORTKOCHI_ANGLE + extraRot (exact match with overlapsBox & Three.js rotation.y).
 * - Circular colliders: inscribedOctagonColliders(lx, lz, radius) (reach <= 0.99 * radius).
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

export const FORTKOCHI_ORIGIN = { x: -10600, z: 12500 };
export const FORTKOCHI_HEIGHT = 0.05; // terrain.heightAt is uniformly 0.0462 here
export const WATER_LEVEL = -0.22;     // strictly below land/roads so water never floods streets
export const FORTKOCHI_ANGLE = 0;
export const FORTKOCHI_GROUP_ROTATION_Y = 0; // === -FORTKOCHI_ANGLE without -0
export const FORTKOCHI_PRELOAD_RADIUS = 5000;

export const FORTKOCHI_HEADINGS = {
  east: Math.PI / 2,
  west: -Math.PI / 2,
  south: 0,
  north: Math.PI,
};

export function toLocal(x, z) {
  return { lx: x - FORTKOCHI_ORIGIN.x, lz: z - FORTKOCHI_ORIGIN.z };
}

export function toWorld(lx, lz) {
  return { x: FORTKOCHI_ORIGIN.x + lx, z: FORTKOCHI_ORIGIN.z + lz };
}

export const worldToLocal = toLocal;
export const localToWorld = toWorld;

export function localBoxToCollider({ x0, x1, z0, z1 }, extraRot = 0) {
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const w = toWorld(cx, cz);
  return {
    x: w.x,
    z: w.z,
    hw: (x1 - x0) / 2,
    hd: (z1 - z0) / 2,
    r: -FORTKOCHI_ANGLE + extraRot,
  };
}

export function inscribedOctagonColliders(lx, lz, radius) {
  const h = radius * 0.7;
  const box = { x0: lx - h, x1: lx + h, z0: lz - h, z1: lz + h };
  return [
    localBoxToCollider(box, 0),
    localBoxToCollider(box, Math.PI / 4),
  ];
}

export const FORTKOCHI_LOCAL_BOUNDS = {
  x0: -1200,
  x1: 2150,
  z0: -780,
  z1: 1200,
};

export const FORTKOCHI_BOUNDS = {
  x0: FORTKOCHI_ORIGIN.x + FORTKOCHI_LOCAL_BOUNDS.x0,
  x1: FORTKOCHI_ORIGIN.x + FORTKOCHI_LOCAL_BOUNDS.x1,
  z0: FORTKOCHI_ORIGIN.z + FORTKOCHI_LOCAL_BOUNDS.z0,
  z1: FORTKOCHI_ORIGIN.z + FORTKOCHI_LOCAL_BOUNDS.z1,
};

/**
 * Exact seaward coastline polyline (local coords) traced strictly outside real OSM
 * roads & buildings in public/kerala/-3_2.bin & -3_3.bin.
 */
export const COASTLINE_POLY = [
  [-740, 1020],
  [-730, 450],
  [-655, 160],
  [-455, -75],
  [-320, -210],
  [-120, -305],
  [60, -330],
  [210, -370],
  [380, -390],
  [670, -395],
  [925, -365],
  [965, -210],
  [1100, -175],
  [1240, 50],
  [1465, 130],
  [1720, 345],
  [1740, 505],
  [1790, 630],
  [1940, 660],
  [1960, 1080],
];

/**
 * Sea & Kochi Harbour water polygons (local frame) keeping Vypeen Island (z < -700,
 * x: -500..300) and all real Fort Kochi / Mattancherry peninsula roads completely dry.
 */
export const WATER_BOUNDS = {
  arabianSea: [
    [-1200, -780],
    [-460, -780],
    [-460, -340],
    [-320, -210],
    [-455, -75],
    [-655, 160],
    [-730, 450],
    [-740, 1020],
    [-1200, 1020],
  ],
  harbourChannel: [
    [-460, -700],
    [350, -700],
    [680, -680],
    [960, -560],
    [1380, -240],
    [1950, 220],
    [2150, 220],
    [2150, 1080],
    [1960, 1080],
    [1940, 660],
    [1790, 630],
    [1740, 505],
    [1720, 345],
    [1465, 130],
    [1240, 50],
    [1100, -175],
    [965, -210],
    [925, -365],
    [670, -395],
    [380, -390],
    [210, -370],
    [60, -330],
    [-120, -305],
    [-320, -210],
    [-460, -340],
  ],
  shippingChannel: {
    z: -560,
    x0: -1050,
    x1: 1200,
    width: 90,
  },
  ferryRoute: {
    from: [145, -425], // Fort Kochi Ferry Jetty end
    to: [145, -675],   // Vypeen south shore approach
  },
};

function pointInPoly(px, pz, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    const intersect = ((zi > pz) !== (zj > pz))
      && (px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function inWaterLocal(lx, lz) {
  return pointInPoly(lx, lz, WATER_BOUNDS.arabianSea)
    || pointInPoly(lx, lz, WATER_BOUNDS.harbourChannel);
}

export function inWater(x, z) {
  const { lx, lz } = toLocal(x, z);
  return inWaterLocal(lx, lz);
}

/** Exact local heritage landmarks, waterfront zones, and colonial street spines. */
export const LANDMARKS = {
  chineseNets: [
    // 13 iconic Cheena Vala cantilevered seaward along the NW Fort Kochi seawall
    { id: 'CN-1', x: -215, z: -268, yaw: 2.38 },
    { id: 'CN-2', x: -186, z: -282, yaw: 2.55 },
    { id: 'CN-3', x: -158, z: -294, yaw: 2.75 },
    { id: 'CN-4', x: -130, z: -302, yaw: 2.95 },
    { id: 'CN-5', x: -100, z: -308, yaw: 3.05 },
    { id: 'CN-6', x: -70, z: -313, yaw: 3.08 },
    { id: 'CN-7', x: -40, z: -318, yaw: 3.09 },
    { id: 'CN-8', x: -10, z: -322, yaw: 3.10 },
    { id: 'CN-9', x: 20, z: -326, yaw: 3.10 },
    { id: 'CN-10', x: 50, z: -331, yaw: 3.11 },
    { id: 'CN-11', x: 80, z: -338, yaw: 3.12 },
    { id: 'CN-12', x: 108, z: -346, yaw: 3.14 },
    { id: 'CN-13', x: 225, z: -374, yaw: 3.14 },
  ],
  beachWalkway: [
    [-465, 95],
    [-390, -45],
    [-315, -185],
    [-195, -262],
    [-105, -288],
    [15, -308],
    [115, -334],
    [205, -354],
  ],
  fortKochiBeach: { x0: -495, x1: -275, z0: -225, z1: 140 },
  vascoSquare: { x: -65, z: -252, w: 96, d: 44 },
  fortEmmanuel: { x: -245, z: -200, w: 66, d: 48, h: 6.5 },
  ferryJetty: { x: 145, z: -380, w: 42, d: 78, landZ: -338, pierEndZ: -440 },
  bastionBungalow: { x: -85, z: -175, w: 38, d: 28, h: 10 },
  paradeGround: { x: -185, z: 25, w: 112, d: 118 },
  stFrancisChurch: { x: -75, z: 48, w: 48, d: 26, h: 15 },
  santaCruzBasilica: { x: -128, z: 148, w: 54, d: 34, h: 28 },
  dutchCemetery: { x: -305, z: 270, w: 58, d: 50, h: 4.5 },
  aspinwallHouse: { x: 345, z: -252, w: 68, d: 62, h: 11 },
  mattancherryPalace: { x: 1725, z: 835, w: 56, d: 52, h: 12 },
  paradesiSynagogue: { x: 1746, z: 956, w: 48, d: 32, h: 19 },
  princessStreet: {
    width: 8,
    points: [
      [-195, -95],
      [-80, -88],
      [65, -80],
      [195, -88],
    ],
  },
  jewTown: {
    width: 7,
    points: [
      [1798, 760],
      [1798, 1020],
    ],
  },
  bazaarRoad: {
    width: 8,
    points: [
      [640, -135],
      [1150, 110],
      [1460, 325],
      [1750, 725],
    ],
  },
};

/** Helper rects for hero buildings (local frame) used for non-overlap tests & clearance. */
export const HERO_FOOTPRINTS = [
  { id: 'vascoSquare', x0: -113, x1: -17, z0: -274, z1: -230 },
  { id: 'fortEmmanuel', x0: -278, x1: -212, z0: -224, z1: -176 },
  { id: 'bastionBungalow', x0: -104, x1: -66, z0: -189, z1: -161 },
  { id: 'paradeGround', x0: -241, x1: -129, z0: -34, z1: 84 },
  { id: 'stFrancisChurch', x0: -99, x1: -51, z0: 35, z1: 61 },
  { id: 'santaCruzBasilica', x0: -155, x1: -101, z0: 131, z1: 165 },
  { id: 'dutchCemetery', x0: -334, x1: -276, z0: 245, z1: 295 },
  { id: 'aspinwallHouse', x0: 311, x1: 379, z0: -283, z1: -221 },
  { id: 'mattancherryPalace', x0: 1697, x1: 1753, z0: 809, z1: 861 },
  { id: 'paradesiSynagogue', x0: 1722, x1: 1770, z0: 940, z1: 972 },
];

/**
 * Tight clearance boxes suppressing auto-generated OSM buildings/trees inside
 * hero landmarks, Parade Ground, Vasco Square, beach & Jew Town frontage —
 * while keeping real OSM streets & outer heritage neighbourhoods intact.
 */
export const CLEARANCE_ZONES = [
  { x0: -340, x1: 130, z0: -340, z1: -155 },   // Beach north, Fort Emmanuel, Vasco Sq, nets, Bastion Bungalow
  { x0: 120, x1: 245, z0: -395, z1: -315 },    // Ferry Jetty approach
  { x0: -250, x1: -42, z0: -40, z1: 178 },     // Parade Ground, St. Francis, Santa Cruz
  { x0: -345, x1: -268, z0: 238, z1: 302 },    // Dutch Cemetery
  { x0: 300, x1: 392, z0: -292, z1: -212 },    // Aspinwall House
  { x0: 1688, x1: 1776, z0: 798, z1: 982 },    // Mattancherry Palace & Paradesi Synagogue
];

const inRect = (lx, lz, r, margin = 0) => (
  lx >= r.x0 - margin && lx <= r.x1 + margin && lz >= r.z0 - margin && lz <= r.z1 + margin
);

export function inFortKochi(x, z, margin = 0) {
  return (
    x >= FORTKOCHI_BOUNDS.x0 - margin &&
    x <= FORTKOCHI_BOUNDS.x1 + margin &&
    z >= FORTKOCHI_BOUNDS.z0 - margin &&
    z <= FORTKOCHI_BOUNDS.z1 + margin
  );
}

export function onFortKochiClearance(x, z, margin = 0) {
  const { lx, lz } = toLocal(x, z);
  return CLEARANCE_ZONES.some((zone) => inRect(lx, lz, zone, margin));
}

const PAVED = [
  { x0: -113, x1: 5, z0: -285, z1: -230 },   // Vasco da Gama Square
  { x0: 120, x1: 245, z0: -395, z1: -315 },  // Ferry jetty and its approach
];
export function onFortKochiPavement(x, z) {
  const { lx, lz } = toLocal(x, z);
  return PAVED.some((area) => inRect(lx, lz, area));
}

function makeStart(lx, lz, heading) {
  const w = toWorld(lx, lz);
  return [Number(w.x.toFixed(1)), Number(w.z.toFixed(1)), heading];
}

/** 6 fast-travel jump points: the beach and Princess Street ones lie on their mapped roads. */
export const FORTKOCHI_STARTS = {
  'Fort Kochi Beach': makeStart(-243.3, -139.1, 2.68 - Math.PI),
  'Chinese Fishing Nets': makeStart(-55, -268, FORTKOCHI_HEADINGS.north),
  'Princess Street': makeStart(-116, -66.7, -0.56),
  'Santa Cruz Basilica': makeStart(-128, 114, FORTKOCHI_HEADINGS.south),
  'Vypeen Ferry Jetty': makeStart(145, -320, FORTKOCHI_HEADINGS.north),
  'Jew Town Mattancherry': makeStart(1798, 865, FORTKOCHI_HEADINGS.south),
};

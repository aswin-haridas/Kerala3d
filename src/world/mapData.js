import survey from './elevation.json' with { type: 'json' };
import geo from './geo.json' with { type: 'json' };
import { flyoverHeight } from './elevation.js';
import { closestOnLine, insidePolygon, resample, smooth } from '../geometry/polyline.js';
import { splitMedian } from './median.js';
import { createTerrain } from './terrain.js';
import { landHeight } from '../offroad/mountains.js';
import { inMountains } from '../offroad/region.js';

// The mapped points sit on side streets. These two buildings stand clear of them.
geo.aluvaLandmarks['aluva-ksrtc'].z += 23;
geo.aluvaLandmarks['thrikkunnathu-seminary'].z -= 9;

export { geo };
export const BOUNDS = geo.bounds;

export const uvToWorld = (u, v) => ({ x: (u - 0.5) * geo.width, z: (v - 0.5) * geo.depth });

const HIGHWAY_STEP = 6;

function middleOf(line, other) {
  return resample(line, HIGHWAY_STEP).map(([x, z]) => {
    const across = closestOnLine(x, z, other);
    return [(x + across.x) / 2, (z + across.z) / 2];
  });
}

function bridgeDeckHeight(x, z, bridges = []) {
  return bridges.reduce((highest, bridge) => {
    if (!/marthanda varma|mangalapuzha/i.test(bridge.name ?? '') || !bridge.pts?.length) return highest;
    const target = /mangalapuzha/i.test(bridge.name) ? 5.8 : 5.4;
    const a = bridge.pts[0];
    const b = bridge.pts.at(-1);
    const cx = (a[0] + b[0]) / 2;
    const cz = (a[1] + b[1]) / 2;
    const halfLen = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
    const ramp = 115;
    const away = Math.hypot(x - cx, z - cz);
    const climb = Math.max(0, Math.min(1, (halfLen + 8 + ramp - away) / ramp));
    return Math.max(highest, target * climb * climb * (3 - 2 * climb));
  }, 0);
}

export const HIGHWAY = {
  centre: resample(smooth(middleOf(geo.highwayWest, geo.highwayEast), 14), HIGHWAY_STEP).map(([x, z]) => [
    x,
    z,
    Math.max(flyoverHeight(x, z, geo.crossings), bridgeDeckHeight(x, z, geo.bridges)),
  ]),
  laneWidth: 3.75,
  carriagewayWidth: 8.6,
  medianWidth: 4.2,
};
HIGHWAY.carriagewayOffset = (HIGHWAY.medianWidth + HIGHWAY.carriagewayWidth) / 2;
HIGHWAY.halfWidth = HIGHWAY.medianWidth / 2 + HIGHWAY.carriagewayWidth;

const MEDIAN_REACH = [6, 14];
function followMedian([x, z]) {
  const road = closestOnLine(x, z, HIGHWAY.centre);
  const apart = Math.max(0, Math.min(1, (road.distance - MEDIAN_REACH[0]) / (MEDIAN_REACH[1] - MEDIAN_REACH[0])));
  return [road.x + (x - road.x) * apart, road.z + (z - road.z) * apart, road.y];
}
export const METRO_LINE = smooth(resample(geo.metroMain, HIGHWAY_STEP).map(followMedian), 8);

const placeAt = (id, name, ml, x, z) => ({ id, name, ml, x, z });
const makeLandmark = (id, name, ml, u, v) => ({ id, name, ml, ...uvToWorld(u, v) });
const fromAluva = (id, name, ml) => {
  const item = geo.aluvaLandmarks?.[id];
  return item && Number.isFinite(item.x) && Number.isFinite(item.z)
    ? { id, name: name ?? item.name, ml: ml ?? item.ml, x: item.x, z: item.z }
    : null;
};

export const LANDMARKS = [
  makeLandmark('ambattukavu-metro', 'Ambattukavu Metro Station', 'അമ്പാട്ടുകാവ്', 0.393, 0.480),
  makeLandmark('home-pocket', 'Tee Kay Stores, Ambattukavu-Kunnathery Rd', 'ടീ കേ സ്റ്റോഴ്സ്', 0.577, 0.305),
  makeLandmark('muttom-yard', 'Kochi Metro Muttom Yard', 'മുട്ടം മെട്രോ യാർഡ്', 0.726, 0.432),
  makeLandmark('solar-farm', 'Muttom Solar Array', 'മുട്ടം സോളാർ പ്ലാന്റ്', 0.520, 0.530),
  makeLandmark('onroad-bodyshop', 'Onroad Bodyshop Kochi', 'ഓൺറോഡ് ബോഡിഷോപ്പ് കൊച്ചി', 0.508, 0.099),
  makeLandmark('cutting-edge', 'Cutting Edge Gents Beautyparlour', 'കട്ടിംഗ് എഡ്ജ് ജെന്റ്സ്', 0.386, 0.406),
  makeLandmark('hotel-hanata', 'Hotel Hanata Kochi', 'ഹോട്ടൽ ഹനാറ്റ കൊച്ചി', 0.236, 0.620),
  makeLandmark('cocoamellow', 'Cocoamellow', 'കൊക്കാമെല്ലോ', 0.373, 0.685),
  makeLandmark('ar-hardware', 'AR Hardware & Power Tools', 'എ.ആർ ഹാർഡ്‌വെയർ & പവർ ടൂൾസ്', 0.143, 0.880),
  makeLandmark('alikunjikkante', 'Alikunjikkante Thattukada', 'അലിക്കുഞ്ഞിക്കാന്റെ തട്ടുകട', 0.832, 0.840),
  placeAt('muttom-metro', 'Muttom Metro Station', 'മുട്ടം', -731, 700),
  placeAt('kalamassery-metro', 'Kalamassery Metro Station', 'കളമശ്ശേരി', -1997, 2269),
  placeAt('kalamassery-railway', 'Kalamassery Railway Station', 'കളമശ്ശേരി റെയിൽവേ സ്റ്റേഷൻ', -1444, 1846),
  ...(geo.region ? [placeAt('ombrulla', 'Ombrulla Building', 'ഓംബ്രുള്ള', geo.region.x, geo.region.z)] : []),
  ...(geo.corridorLandmarks ? [
    placeAt('bmc-college', 'Bharata Mata College, Thrikkakara', 'ഭാരത മാതാ കോളേജ്', ...geo.corridorLandmarks[0]),
    placeAt('kunnatheri', 'Kunnatheri Junction', 'കുന്നത്തേരി ജംഗ്ഷൻ', ...geo.corridorLandmarks[1]),
  ] : []),
  placeAt('bismi', 'Bismi Hypermarket', 'ബിസ്മി ഹൈപ്പർമാർക്കറ്റ്', -2360, 3105),
  fromAluva('companypadi-metro', 'Companypadi Metro Station', 'കമ്പനിപ്പടി'),
  fromAluva('pulinchodu-metro', 'Pulinchodu Metro Station', 'പുളിഞ്ചോട്'),
  fromAluva('aluva-metro', 'Aluva Metro Station', 'ആലുവ മെട്രോ'),
  fromAluva('aluva-railway', 'Aluva Railway Station', 'ആലുവ റെയിൽവേ സ്റ്റേഷൻ'),
  fromAluva('aluva-ksrtc', 'Aluva KSRTC Bus Stand', 'ആലുവ കെ.എസ്.ആർ.ടി.സി'),
  fromAluva('bank-junction', 'Bank Junction', 'ബാങ്ക് ജംഗ്ഷൻ'),
  fromAluva('federal-bank-hq', 'Federal Bank HQ', 'ഫെഡറൽ ബാങ്ക് ആസ്ഥാനം'),
  fromAluva('aluva-town-hall', 'Aluva Town Hall', 'ആലുവ ടൗൺ ഹാൾ'),
  placeAt('pump-junction', 'Pump Junction', 'പമ്പ് ജംഗ്ഷൻ', 2118.7, -3186.3),
  fromAluva('subash-maidan', 'Subash Maidan', 'സുഭാഷ് മൈതാനം'),
  fromAluva('aluva-sreekrishna-temple', 'Aluva Sreekrishna Swamy Temple', 'ആലുവ ശ്രീകൃഷ്ണ ക്ഷേത്രം'),
  fromAluva('aluva-palace', 'Aluva Palace', 'ആലുവ കൊട്ടാരം'),
  fromAluva('advaita-ashram', 'Advaita Ashram', 'അദ്വൈതാശ്രമം'),
  fromAluva('manappuram-footbridge', 'Manappuram Foot Overbridge', 'മണപ്പുറം നടപ്പാലം'),
  fromAluva('aluva-mahadeva-temple', 'Aluva Mahadeva Temple', 'ആലുവ മഹാദേവ ക്ഷേത്രം'),
  fromAluva('aluva-manappuram', 'Aluva Manappuram', 'ആലുവ മണപ്പുറം'),
  fromAluva('marthanda-varma-bridge', 'Marthanda Varma Bridge', 'മാർത്താണ്ഡവർമ പാലം'),
  fromAluva('aluva-railway-bridge', 'Aluva Railway Bridge', 'ആലുവ റെയിൽവേ പാലം'),
  fromAluva('mangalapuzha-bridge', 'Mangalapuzha Bridge', 'മംഗലപ്പുഴ പാലം'),
  fromAluva('st-joseph-seminary', "St. Joseph's Pontifical Seminary", 'സെന്റ് ജോസഫ് സെമിനാരി'),
  fromAluva('thrikkunnathu-seminary', 'Thrikkunnathu Seminary', 'തൃക്കുന്നത്തു സെമിനാരി'),
  fromAluva('aluva-juma-masjid', 'Aluva Juma Masjid', 'ആലുവ ജുമാ മസ്ജിദ്'),
].filter(Boolean);

const aluvaAt = (id, name, fallbackX, fallbackZ) => {
  const item = geo.aluvaLandmarks?.[id];
  return { name, x: item?.x ?? fallbackX, z: item?.z ?? fallbackZ };
};

const NEIGHBOURHOODS = [
  { name: 'Kakkanad', x: 1100, z: 7100 },
  { name: 'Edappally', x: -3000, z: 5900 },
  { name: 'CUSAT', x: -1100, z: 3960 },
  { name: 'Thrikkakara', x: -450, z: 5100 },
  { name: 'Kunnatheri', x: 850, z: -230 },
  { name: 'North Pipeline Road', x: 350, z: 1200 },
  { name: 'Ambattukavu', x: -180, z: -30 },
  { name: 'Muttom', x: -731, z: 700 },
  { name: 'Kalamassery', x: -1750, z: 1850 },
  { name: 'Kalamassery', x: -2245, z: 2973 },
  aluvaAt('companypadi-metro', 'Companypadi', 239, -913),
  aluvaAt('pulinchodu-metro', 'Pulinchodu', 701, -1769),
  aluvaAt('aluva-town-hall', 'Aluva Town', 2099, -3589),
  aluvaAt('aluva-railway', 'Aluva Town', 1788, -3230),
  aluvaAt('aluva-manappuram', 'Aluva Manappuram', 1555, -4180),
  aluvaAt('aluva-palace', 'Periyar Nagar', 1664, -3866),
  aluvaAt('bank-junction', 'Bank Junction', 1415, -3736),
  { name: 'Thottakkattukara', x: 580, z: -3100 },
  aluvaAt('mangalapuzha-bridge', 'Mangalapuzha', 80, -5221),
];
export const neighbourhoodAt = (x, z) => NEIGHBOURHOODS
  .reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a)).name;

export const landmark = (id) => LANDMARKS.find((place) => place.id === id);

const homeRoad = geo.roads.find((road) => road.name === 'Ambattukavu-Kunnathery Road');
const homeGate = closestOnLine(landmark('home-pocket').x, landmark('home-pocket').z, homeRoad.points);
export const HOME = { x: homeGate.x, z: homeGate.z, yaw: homeGate.yaw + Math.PI / 2, roadWidth: homeRoad.width };
export const HOME_ROAD = homeRoad;
export const inPocket = (x, z) => insidePolygon(x, z, geo.pocket);

export const SPAWN = { x: homeGate.x + 9, z: homeGate.z + 0.6, heading: Math.PI * 1.5 };

const levelAround = (id, radius, blend = 260) => {
  const spot = landmark(id);
  return spot ? { x: spot.x, z: spot.z, radius, blend } : null;
};
export const terrain = createTerrain({
  bounds: BOUNDS,
  survey,
  railways: geo.railTracks,
  roads: [HIGHWAY.centre],
  lakes: geo.water,
  level: [geo.yard],
  flatSpots: [
    levelAround('ambattukavu-metro', 110),
    levelAround('muttom-metro', 110),
    levelAround('kalamassery-metro', 110),
    levelAround('kalamassery-railway', 170),
    levelAround('companypadi-metro', 110),
    levelAround('pulinchodu-metro', 110),
    levelAround('aluva-metro', 120),
    levelAround('aluva-railway', 180),
    levelAround('aluva-palace', 95, 180),
    { x: HOME.x, z: HOME.z, radius: 45, blend: 90 },
  ].filter(Boolean),
});
export const heightAt = (x, z) => (inMountains(x, z) ? landHeight(x, z) : terrain.heightAt(x, z));

const U_TURN_HALF_LENGTH = 9.5;
const U_TURN_MIN_SPACING = 620;
const U_TURN_STATION_CLEAR = 95;
const U_TURN_BRIDGE_CLEAR = 45;

function buildUTurns() {
  const pts = HIGHWAY.centre;
  const stationIds = ['ambattukavu-metro', 'muttom-metro', 'kalamassery-metro', 'companypadi-metro', 'pulinchodu-metro', 'aluva-metro'];
  const stations = stationIds.map(landmark).filter(Boolean);
  const riverBridges = (geo.bridges ?? []).filter((b) => /marthanda varma|mangalapuzha/i.test(b.name ?? '') && b.pts?.length);
  const result = [];
  let along = 0;
  let lastPlaced = -U_TURN_MIN_SPACING;

  for (let i = 1; i < pts.length - 1; i++) {
    const [x, z, y = 0] = pts[i];
    along += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
    if (along < 260 || along - lastPlaced < U_TURN_MIN_SPACING || y > 0.25) continue;
    const prev = pts[Math.max(0, i - 3)];
    const next = pts[Math.min(pts.length - 1, i + 3)];
    if ((prev[2] ?? 0) > 0.35 || (next[2] ?? 0) > 0.35) continue;
    if (stations.some((s) => Math.hypot(x - s.x, z - s.z) < U_TURN_STATION_CLEAR)) continue;
    if (riverBridges.some((b) => closestOnLine(x, z, b.pts).distance < U_TURN_BRIDGE_CLEAR)) continue;
    if (geo.railTracks.some((track) => closestOnLine(x, z, track).distance < 35)) continue;
    const yaw = Math.atan2(next[0] - prev[0], next[1] - prev[1]);
    result.push({ x, z, y, yaw, halfLength: U_TURN_HALF_LENGTH, along });
    lastPlaced = along;
  }
  return result;
}

export const U_TURNS = buildUTurns();

export function inUTurn(x, z, pad = 0) {
  return U_TURNS.some((u) => {
    const dx = x - u.x;
    const dz = z - u.z;
    const reach = u.halfLength + pad;
    if (Math.abs(dx) > reach + 8 || Math.abs(dz) > reach + 8) return false;
    const along = Math.abs(dx * Math.sin(u.yaw) + dz * Math.cos(u.yaw));
    const across = Math.abs(dx * Math.cos(u.yaw) - dz * Math.sin(u.yaw));
    return along < reach && across < HIGHWAY.halfWidth + 2;
  });
}

export const TURN_POINTS = [...(geo.medianOpenings ?? []), ...U_TURNS.map(({ x, z }) => [x, z])];
export const MEDIAN = splitMedian(HIGHWAY.centre, TURN_POINTS);
export const isMedianOpening = (x, z, padding = 0) => MEDIAN.gaps.some((gap) => (
  closestOnLine(x, z, gap).distance < HIGHWAY.medianWidth / 2 + padding
));

const boxed = (polygon) => {
  const [xs, zs] = [0, 1].map((axis) => polygon.map((p) => p[axis]));
  return { polygon, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
};
const [WATER, SANDBANKS] = [geo.water, geo.sandbanks ?? []].map((polygons) => polygons.map(boxed));
const insideAny = (areas, x, z) => areas.some(({ polygon, x0, x1, z0, z1 }) => x >= x0 && x <= x1 && z >= z0 && z <= z1 && insidePolygon(x, z, polygon));
export const inWater = (x, z) => insideAny(WATER, x, z) && !insideAny(SANDBANKS, x, z);

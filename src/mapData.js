import survey from './elevation.json' with { type: 'json' };
import geo from './geo.json' with { type: 'json' };
import { flyoverHeight } from './elevation.js';
import { closestOnLine, insidePolygon, resample, smooth } from './polyline.js';
import { createTerrain } from './terrain.js';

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

export const HIGHWAY = {
  centre: resample(smooth(middleOf(geo.highwayWest, geo.highwayEast), 14), HIGHWAY_STEP).map(([x, z]) => [x, z, flyoverHeight(x, z, geo.crossings)]),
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

const DRIVABLE_LINES = [...geo.roads.map((road) => road.points), HIGHWAY.centre];

function snapToRoad({ x, z }) {
  return DRIVABLE_LINES
    .map((points) => closestOnLine(x, z, points))
    .reduce((best, hit) => (hit.distance < best.distance ? hit : best));
}

const placeAt = (id, name, ml, x, z) => ({ id, name, ml, x, z });
const makeLandmark = (id, name, ml, u, v) => ({ id, name, ml, ...uvToWorld(u, v) });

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
  placeAt('bismi', 'Bismi Hypermarket', 'ബിസ്മി ഹൈപ്പർമാർക്കറ്റ്', -2360, 3105),
];

const NEIGHBOURHOODS = [
  { name: 'Ambattukavu', x: -180, z: -30 },
  { name: 'Muttom', x: -731, z: 700 },
  { name: 'Kalamassery', x: -1750, z: 1850 },
  { name: 'Kalamassery', x: -2245, z: 2973 },
];
export const neighbourhoodAt = (x, z) => NEIGHBOURHOODS
  .reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a)).name;

export const landmark = (id) => LANDMARKS.find((place) => place.id === id);

const homeRoad = geo.roads.find((road) => road.name === 'Ambattukavu-Kunnathery Road');
const homeGate = closestOnLine(landmark('home-pocket').x, landmark('home-pocket').z, homeRoad.points);
export const HOME = { x: homeGate.x, z: homeGate.z, yaw: homeGate.yaw + Math.PI / 2, roadWidth: homeRoad.width };
export const HOME_ROAD = homeRoad;
export const inPocket = (x, z) => insidePolygon(x, z, geo.pocket);

export const SPAWN = { x: homeGate.x + 9, z: homeGate.z + 0.6, yaw: Math.PI / 2 };

const NODE_UVS = [
  [0.478, 0.306], [0.528, 0.311], [0.577, 0.314], [0.642, 0.315], [0.718, 0.311], [0.808, 0.308], [0.905, 0.291],
  [0.780, 0.195], [0.742, 0.088], [0.440, 0.322], [0.402, 0.422], [0.390, 0.480], [0.336, 0.625], [0.300, 0.695],
  [0.156, 0.858], [0.768, 0.382], [0.405, 0.855], [0.460, 0.950], [0.790, 0.945], [0.842, 0.832], [0.900, 0.704],
  [0.236, 0.145], [0.268, 0.285],
];
export const STREETVIEW_NODES = NODE_UVS.map(([u, v]) => snapToRoad(uvToWorld(u, v)));

const levelAround = (id, radius) => ({ ...landmark(id), radius, blend: 260 });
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
    { x: HOME.x, z: HOME.z, radius: 45, blend: 90 },
  ],
});
export const { heightAt } = terrain;

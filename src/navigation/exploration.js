import { geo } from '../world/mapData.js';

const STORAGE_KEY = 'kerala3d.explored-roads.v1';
const BUCKET_SIZE = 64;
const ROAD_REACH = 12;

const bucketKey = (x, z) => `${x},${z}`;

function nearestOnSegment(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

/** Track distance explored on the statewide, four-metre road overview. */
export function createRoadExploration(lines, storage = globalThis.localStorage, localRoads = []) {
  const segments = [];
  const buckets = new Map();
  let totalLength = 0;
  let exploredLength = 0;
  let dirty = 0;
  let lastSave = 0;
  let visited = new Set();

  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '[]');
    if (Array.isArray(saved)) visited = new Set(saved.filter(Number.isInteger));
  } catch {
    visited = new Set();
  }

  const addToBucket = (id, x, z) => {
    const key = bucketKey(Math.floor(x / BUCKET_SIZE), Math.floor(z / BUCKET_SIZE));
    const list = buckets.get(key);
    if (list) list.push(id);
    else buckets.set(key, [id]);
  };

  const addLine = (points) => {
    let previous = null;
    for (const [x, z] of points) {
      if (previous) {
        const [ax, az] = previous;
        const length = Math.hypot(x - ax, z - az);
        if (length > 0) {
          const id = segments.length;
          segments.push([ax, az, x, z, length]);
          totalLength += length;
          const x0 = Math.floor((Math.min(ax, x) - ROAD_REACH) / BUCKET_SIZE);
          const x1 = Math.floor((Math.max(ax, x) + ROAD_REACH) / BUCKET_SIZE);
          const z0 = Math.floor((Math.min(az, z) - ROAD_REACH) / BUCKET_SIZE);
          const z1 = Math.floor((Math.max(az, z) + ROAD_REACH) / BUCKET_SIZE);
          for (let bx = x0; bx <= x1; bx++) for (let bz = z0; bz <= z1; bz++) addToBucket(id, bx * BUCKET_SIZE, bz * BUCKET_SIZE);
          if (visited.has(id)) exploredLength += length;
        }
      }
      previous = [x, z];
    }
  };

  for (const [, ...steps] of lines) {
    let x = 0;
    let z = 0;
    const points = [];
    for (let i = 0; i < steps.length; i += 2) {
      x += steps[i] * 4;
      z += (steps[i + 1] ?? 0) * 4;
      points.push([x, z]);
    }
    addLine(points);
  }
  for (const points of localRoads) addLine(points);

  return {
    update(x, z, now = Date.now()) {
      const bx = Math.floor(x / BUCKET_SIZE);
      const bz = Math.floor(z / BUCKET_SIZE);
      const candidates = new Set();
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (const id of buckets.get(bucketKey(bx + dx, bz + dz)) ?? []) candidates.add(id);
      }
      let changed = false;
      for (const id of candidates) {
        if (visited.has(id)) continue;
        const [ax, az, px, pz, length] = segments[id];
        if (nearestOnSegment(x, z, ax, az, px, pz) > ROAD_REACH) continue;
        visited.add(id);
        exploredLength += length;
        dirty++;
        changed = true;
      }
      if (dirty >= 32 || (dirty > 0 && now - lastSave > 5000)) {
        try {
          storage?.setItem(STORAGE_KEY, JSON.stringify([...visited]));
          dirty = 0;
          lastSave = now;
        } catch {
          // Keep this session's progress when storage is unavailable or full.
        }
      }
      return changed;
    },
    percent() {
      return totalLength ? Math.min(100, (exploredLength / totalLength) * 100) : 0;
    },
    get exploredMetres() {
      return exploredLength;
    },
    get totalMetres() {
      return totalLength;
    },
  };
}

export async function loadRoadExploration(url = '/kerala/roads.bin', storage = globalThis.localStorage) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const body = response.body.pipeThrough(new DecompressionStream('gzip'));
  const roads = await new Response(body).json();
  return createRoadExploration(roads, storage, [
    ...geo.roads.map(({ points }) => points),
    geo.highwayWest,
    geo.highwayEast,
  ]);
}

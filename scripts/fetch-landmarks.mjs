/**
 * Fetch genuine 1:1 OpenStreetMap polygons & POIs for:
 *   1. Fort Kochi + Mattancherry / Jew Town
 *   2. Cochin International Airport (CIAL / COK), Nedumbassery
 *   3. Jawaharlal Nehru International Stadium, Kaloor, Kochi
 *
 * Strategy: Overpass API with mirror fallback (overpass-api.de, overpass.kumi.systems,
 * lz4.overpass-api.de), falling back to tiled api.openstreetmap.org/api/0.6/map.json
 * (same strategy as scripts/fetch-aluva.mjs) if Overpass mirrors rate-limit/fail.
 *
 * Saves raw JSON to references/osm-{fortkochi,cok,jln}.json and emits lean,
 * local-coordinate datasets to src/{fortkochi,airport,stadium}/osmData.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toLocal as fkToLocal, FORTKOCHI_ORIGIN, FORTKOCHI_ANGLE } from '../src/fortkochi/layout.js';
import { toLocal as cokToLocal, AIRPORT_ORIGIN, AIRPORT_ANGLE } from '../src/airport/layout.js';
import { toLocal as jlnToLocal, STADIUM_ORIGIN, STADIUM_ANGLE } from '../src/stadium/layout.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (n) => Math.round(n * 10) / 10;
const r6 = (n) => Math.round(n * 1e6) / 1e6;

// Verify repo lat/lon -> world fit against geo.json aluvaLandmarks
const geo = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/world/geo.json'), 'utf8'));
const lms = Object.entries(geo.aluvaLandmarks || {}).filter(([, v]) => v.lat && v.lon && v.x && v.z);
const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
const mLon = mean(lms.map((e) => e[1].lon));
const mX = mean(lms.map((e) => e[1].x));
const mLat = mean(lms.map((e) => e[1].lat));
const mZ = mean(lms.map((e) => e[1].z));
const dxPerLon = lms.reduce((s, e) => s + (e[1].lon - mLon) * (e[1].x - mX), 0)
  / lms.reduce((s, e) => s + (e[1].lon - mLon) ** 2, 0);
const dzPerLat = lms.reduce((s, e) => s + (e[1].lat - mLat) * (e[1].z - mZ), 0)
  / lms.reduce((s, e) => s + (e[1].lat - mLat) ** 2, 0);

function llToWorld(lat, lon) {
  return {
    x: mX + (lon - mLon) * dxPerLon,
    z: mZ + (lat - mLat) * dzPerLat,
  };
}

const maxErr = Math.max(...lms.map(([, v]) => {
  const w = llToWorld(v.lat, v.lon);
  return Math.hypot(w.x - v.x, w.z - v.z);
}));
if (maxErr >= 0.5) throw new Error(`Projection error too high: ${maxErr} m`);
console.log(`Projection verified against ${lms.length} aluvaLandmarks (max err ${maxErr.toFixed(4)} m)`);

const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
];

const TARGETS = {
  fortkochi: {
    name: 'Fort Kochi & Mattancherry',
    bbox: { south: 9.953, west: 76.236, north: 9.973, east: 76.264 },
    rawFile: path.join(ROOT, 'references/osm-fortkochi.json'),
    outFile: path.join(ROOT, 'src/fortkochi/osmData.json'),
    toLocal: fkToLocal,
    origin: FORTKOCHI_ORIGIN,
    angle: FORTKOCHI_ANGLE,
    grid: [3, 3],
    overpassBody: (b) => `
      way["building"](${b});
      relation["building"](${b});
      way["natural"~"coastline|water|beach"](${b});
      relation["natural"~"water|beach"](${b});
      way["man_made"~"pier|jetty"](${b});
      node["amenity"~"ferry_terminal|cafe|restaurant|place_of_worship"](${b});
      way["amenity"~"ferry_terminal|cafe|restaurant|place_of_worship"](${b});
      node["historic"](${b});
      way["historic"](${b});
      node["tourism"](${b});
      way["tourism"](${b});
      way["leisure"~"park|pitch|garden"](${b});
      way["landuse"="cemetery"](${b});
      way["highway"](${b});
      way["barrier"="wall"](${b});
      node["name"](${b});
    `,
  },
  cok: {
    name: 'Cochin International Airport (CIAL / COK)',
    // Widened west from 76.379 -> 76.370 so the entire Runway 09 threshold & west solar area fit
    bbox: { south: 10.144, west: 76.370, north: 10.166, east: 76.425 },
    rawFile: path.join(ROOT, 'references/osm-cok.json'),
    outFile: path.join(ROOT, 'src/airport/osmData.json'),
    toLocal: cokToLocal,
    origin: AIRPORT_ORIGIN,
    angle: AIRPORT_ANGLE,
    grid: [4, 6],
    overpassBody: (b) => `
      nwr["aeroway"](${b});
      way["building"](${b});
      relation["building"](${b});
      nwr["power"="plant"](${b});
      nwr["generator:source"="solar"](${b});
      way["highway"](${b});
      way["landuse"](${b});
      node["name"]["amenity"](${b});
      node["name"]["aeroway"](${b});
    `,
  },
  jln: {
    name: 'Jawaharlal Nehru International Stadium, Kaloor',
    bbox: { south: 9.992, west: 76.295, north: 10.003, east: 76.307 },
    rawFile: path.join(ROOT, 'references/osm-jln.json'),
    outFile: path.join(ROOT, 'src/stadium/osmData.json'),
    toLocal: jlnToLocal,
    origin: STADIUM_ORIGIN,
    angle: STADIUM_ANGLE,
    grid: [2, 2],
    overpassBody: (b) => `
      nwr["leisure"~"stadium|pitch|track|park"](${b});
      way["building"](${b});
      relation["building"](${b});
      nwr["railway"="station"](${b});
      way["highway"](${b});
      nwr["amenity"="parking"](${b});
      node["name"](${b});
    `,
  },
};

async function fetchOverpass(target) {
  const { south, west, north, east } = target.bbox;
  const b = `${south},${west},${north},${east}`;
  const query = `[out:json][timeout:45];\n(\n${target.overpassBody(b)}\n);\nout body;\n>;\nout skel qt;`;
  const errs = [];
  for (const mirror of OVERPASS_MIRRORS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 50000);
      const res = await fetch(mirror, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'Kerala3d/1.0 (https://github.com/kerala3d)',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        const txt = (await res.text().catch(() => '')).slice(0, 140);
        throw new Error(`HTTP ${res.status}: ${txt}`);
      }
      const data = await res.json();
      if (!Array.isArray(data.elements) || data.elements.length === 0) {
        throw new Error('empty elements');
      }
      console.log(`[${target.name}] Overpass ${mirror} -> ${data.elements.length} raw elements`);
      return { source: mirror, elements: data.elements };
    } catch (err) {
      console.warn(`[${target.name}] Overpass ${mirror} failed: ${err.message}`);
      errs.push(`${mirror}: ${err.message}`);
      await sleep(800);
    }
  }
  console.warn(`[${target.name}] All Overpass mirrors failed, falling back to OSM 0.6 map API tiles`);
  return fetchOsmApiTiled(target, errs);
}

async function fetchTile(tile, label, depth = 0) {
  const { west, south, east, north } = tile;
  const url = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${west.toFixed(6)},${south.toFixed(6)},${east.toFixed(6)},${north.toFixed(6)}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Kerala3d/1.0' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if ((res.status === 400 || res.status === 509) && depth < 2) {
        const midLat = (south + north) / 2;
        const midLon = (west + east) / 2;
        const parts = [
          { south, north: midLat, west, east: midLon },
          { south, north: midLat, west: midLon, east },
          { south: midLat, north, west, east: midLon },
          { south: midLat, north, west: midLon, east },
        ];
        const out = [];
        for (let i = 0; i < parts.length; i++) {
          out.push(...(await fetchTile(parts[i], `${label}.${i}`, depth + 1)));
          await sleep(150);
        }
        return out;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      console.log(`  [${label}] -> ${(json.elements || []).length} raw elems`);
      return json.elements || [];
    } catch (err) {
      clearTimeout(timer);
      console.warn(`  [${label}] attempt ${attempt + 1} failed: ${err.message}`);
      await sleep(1000 * (attempt + 1));
    }
  }
  throw new Error(`Tile ${label} failed after retries`);
}

async function fetchOsmApiTiled(target) {
  const [rows, cols] = target.grid;
  const { south, west, north, east } = target.bbox;
  const dLat = (north - south) / rows;
  const dLon = (east - west) / cols;
  const PAD = 0.0002;
  const tiles = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      tiles.push({
        south: south + r * dLat - PAD,
        north: south + (r + 1) * dLat + PAD,
        west: west + c * dLon - PAD,
        east: west + (c + 1) * dLon + PAD,
      });
    }
  }
  const byKey = new Map();
  for (let i = 0; i < tiles.length; i++) {
    const elems = await fetchTile(tiles[i], `${target.name.split(' ')[0]} ${i + 1}/${tiles.length}`);
    for (const el of elems) {
      const k = `${el.type}:${el.id}`;
      const prev = byKey.get(k);
      if (!prev || (el.nodes?.length || 0) > (prev.nodes?.length || 0) || (!prev.tags && el.tags)) {
        byKey.set(k, el);
      }
    }
    await sleep(200);
  }
  const elements = [...byKey.values()];
  console.log(`[${target.name}] OSM API tiled -> ${elements.length} deduped elements`);
  return { source: 'https://api.openstreetmap.org/api/0.6/map.json', elements };
}

function buildElementIndex(elements) {
  const nodes = new Map();
  const ways = new Map();
  const relations = new Map();
  for (const el of elements) {
    if (el.type === 'node') nodes.set(el.id, el);
    else if (el.type === 'way') ways.set(el.id, el);
    else if (el.type === 'relation') relations.set(el.id, el);
  }
  return { nodes, ways, relations };
}

function projPt(node, toLocalFn) {
  const w = llToWorld(node.lat, node.lon);
  const { lx, lz } = toLocalFn(w.x, w.z);
  return [r1(lx), r1(lz)];
}

function wayPts(way, nodes, toLocalFn) {
  if (!way.nodes?.length) return [];
  const pts = [];
  for (const nid of way.nodes) {
    const n = nodes.get(nid);
    if (n) pts.push(projPt(n, toLocalFn));
  }
  return pts;
}

function closeTrimRing(pts) {
  if (pts.length < 3) return null;
  const out = pts.slice();
  const first = out[0];
  const last = out[out.length - 1];
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.2) out.pop();
  return out.length >= 3 ? out : null;
}

function stitchWayRings(memberWays) {
  // Stitch open ways into closed rings when multipolygons split an outer/inner ring
  const segments = memberWays.map((w) => w.slice()).filter((s) => s.length >= 2);
  const rings = [];
  while (segments.length) {
    let cur = segments.shift();
    let changed = true;
    while (changed) {
      changed = false;
      const start = cur[0];
      const end = cur[cur.length - 1];
      if (cur.length >= 4 && Math.hypot(start[0] - end[0], start[1] - end[1]) < 0.6) break;
      for (let i = 0; i < segments.length; i++) {
        const s = segments[i];
        if (Math.hypot(end[0] - s[0][0], end[1] - s[0][1]) < 0.6) {
          cur = cur.concat(s.slice(1));
          segments.splice(i, 1);
          changed = true;
          break;
        }
        if (Math.hypot(end[0] - s[s.length - 1][0], end[1] - s[s.length - 1][1]) < 0.6) {
          cur = cur.concat(s.slice(0, -1).reverse());
          segments.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    const ring = closeTrimRing(cur);
    if (ring) rings.push(ring);
  }
  return rings;
}

function compactTags(t = {}, keys) {
  const out = {};
  for (const k of keys) {
    if (t[k] !== undefined && t[k] !== '') out[k] = t[k];
  }
  return out;
}

function parseHeight(tags = {}) {
  const raw = tags.height || tags['building:height'];
  if (raw) {
    const m = String(raw).match(/[\d.]+/);
    if (m) {
      const h = parseFloat(m[0]);
      if (Number.isFinite(h) && h > 1.5 && h < 120) return r1(h);
    }
  }
  if (tags.aeroway === 'terminal') return Math.max(18, raw ? parseFloat(String(raw).match(/[\d.]+/)?.[0] || 18) : 18);
  if (tags.aeroway === 'hangar') return 18;
  if (tags.aeroway === 'tower') return 42;
  if (tags.building === 'stadium' || tags.leisure === 'stadium') return 32;
  const lv = parseFloat(tags['building:levels']);
  if (Number.isFinite(lv) && lv >= 1 && lv <= 30) return r1(lv * 3.4 + 0.6);
  if (tags.building === 'church' || tags.building === 'cathedral' || tags.historic === 'church') return 15;
  if (tags.building === 'synagogue') return 12;
  if (tags.building === 'palace') return 11;
  if (tags.building === 'warehouse' || tags.building === 'industrial') return 8;
  if (tags.building === 'commercial' || tags.building === 'hotel') return 9.5;
  if (tags.building === 'roof') return 5;
  return 5.4;
}

function parseWidth(tags = {}, fallback = 6) {
  const raw = tags.width;
  if (raw) {
    const m = String(raw).match(/[\d.]+/);
    if (m) {
      const w = parseFloat(m[0]);
      if (Number.isFinite(w) && w >= 1 && w <= 120) return r1(w);
    }
  }
  if (tags.aeroway === 'runway') return 45;
  if (tags.aeroway === 'taxiway') return 23;
  const hw = tags.highway;
  if (hw === 'trunk' || hw === 'primary') return 9;
  if (hw === 'secondary') return 7.5;
  if (hw === 'tertiary') return 6.5;
  if (hw === 'residential' || hw === 'unclassified') return 5.5;
  if (hw === 'service') return 4.2;
  if (hw === 'footway' || hw === 'path' || hw === 'pedestrian') return 2.6;
  return fallback;
}

function ringCentroid(ring) {
  let sx = 0; let sz = 0;
  for (const [x, z] of ring) { sx += x; sz += z; }
  return [r1(sx / ring.length), r1(sz / ring.length)];
}

const BLDG_TAG_KEYS = [
  'building', 'aeroway', 'amenity', 'historic', 'tourism', 'shop', 'religion',
  'denomination', 'heritage', 'roof:shape', 'roof:colour', 'building:colour',
  'building:material', 'building:levels', 'layer',
];

function extractCommon(elements, toLocalFn, bboxFilter) {
  const { nodes, ways, relations } = buildElementIndex(elements);
  const inBox = ([x, z]) => !bboxFilter || (
    x >= bboxFilter.x0 && x <= bboxFilter.x1 && z >= bboxFilter.z0 && z <= bboxFilter.z1
  );

  const buildings = [];
  const usedRelWays = new Set();

  // Multipolygon building relations
  for (const rel of relations.values()) {
    const t = rel.tags || {};
    if (!t.building && t.aeroway !== 'terminal' && t.aeroway !== 'hangar') continue;
    const outers = [];
    const inners = [];
    for (const m of rel.members || []) {
      if (m.type !== 'way') continue;
      const w = ways.get(m.ref);
      if (!w) continue;
      usedRelWays.add(w.id);
      const pts = wayPts(w, nodes, toLocalFn);
      if (pts.length < 2) continue;
      if (m.role === 'inner') inners.push(pts);
      else outers.push(pts);
    }
    const outerRings = stitchWayRings(outers);
    const innerRings = stitchWayRings(inners);
    for (const ring of outerRings) {
      if (!inBox(ringCentroid(ring))) continue;
      const item = {
        id: `r${rel.id}`,
        ring,
        h: parseHeight(t),
        tags: compactTags(t, BLDG_TAG_KEYS),
      };
      if (t['building:levels']) item.levels = parseFloat(t['building:levels']) || undefined;
      if (t.name) item.name = t.name;
      if (t['name:ml']) item.ml = t['name:ml'];
      if (innerRings.length) item.holes = innerRings;
      buildings.push(item);
    }
  }

  // Standalone building ways
  for (const w of ways.values()) {
    const t = w.tags || {};
    if (usedRelWays.has(w.id)) continue;
    if (!t.building && t.aeroway !== 'terminal' && t.aeroway !== 'hangar' && t.aeroway !== 'tower') continue;
    const ring = closeTrimRing(wayPts(w, nodes, toLocalFn));
    if (!ring || !inBox(ringCentroid(ring))) continue;
    const item = {
      id: `w${w.id}`,
      ring,
      h: parseHeight(t),
      tags: compactTags(t, BLDG_TAG_KEYS),
    };
    if (t['building:levels']) item.levels = parseFloat(t['building:levels']) || undefined;
    if (t.name) item.name = t.name;
    if (t['name:ml']) item.ml = t['name:ml'];
    buildings.push(item);
  }

  // Highways
  const highways = [];
  for (const w of ways.values()) {
    const t = w.tags || {};
    if (!t.highway) continue;
    const pts = wayPts(w, nodes, toLocalFn);
    if (pts.length < 2) continue;
    if (!pts.some(inBox)) continue;
    const item = { id: `w${w.id}`, kind: t.highway, width: parseWidth(t), pts };
    if (t.name) item.name = t.name;
    if (t.surface) item.surface = t.surface;
    if (t.oneway === 'yes') item.oneway = true;
    highways.push(item);
  }

  // Named POIs (nodes + named heritage/amenity/tourism/shop way centroids)
  const pois = [];
  const seenPoi = new Set();
  for (const n of nodes.values()) {
    const t = n.tags || {};
    const kind = t.amenity || t.historic || t.tourism || t.shop || t.railway || t.aeroway || t.leisure;
    if (!kind) continue;
    if (!t.name && !/^(ferry_terminal|place_of_worship|station|gate|helipad)$/.test(kind)) continue;
    const [x, z] = projPt(n, toLocalFn);
    if (!inBox([x, z])) continue;
    const p = { id: `n${n.id}`, x, z, kind };
    if (t.name) p.name = t.name;
    if (t['name:ml']) p.ml = t['name:ml'];
    const extra = compactTags(t, ['amenity', 'historic', 'tourism', 'shop', 'religion', 'cuisine', 'ref', 'railway', 'aeroway']);
    if (Object.keys(extra).length) p.tags = extra;
    pois.push(p);
    seenPoi.add(`${t.name || ''}:${Math.round(x / 5)}:${Math.round(z / 5)}`);
  }
  for (const w of ways.values()) {
    const t = w.tags || {};
    if (!t.name) continue;
    const kind = t.historic || t.amenity || t.tourism || t.shop || t.leisure || t.railway;
    if (!kind) continue;
    const pts = wayPts(w, nodes, toLocalFn);
    if (!pts.length) continue;
    const [x, z] = ringCentroid(pts);
    if (!inBox([x, z])) continue;
    const key = `${t.name}:${Math.round(x / 5)}:${Math.round(z / 5)}`;
    if (seenPoi.has(key)) continue;
    seenPoi.add(key);
    const p = { id: `w${w.id}`, x, z, kind, name: t.name };
    if (t['name:ml']) p.ml = t['name:ml'];
    p.tags = compactTags(t, ['building', 'amenity', 'historic', 'tourism', 'shop', 'religion', 'leisure', 'railway']);
    pois.push(p);
  }

  return { nodes, ways, relations, buildings, highways, pois };
}

function projectDataset(key, raw) {
  const target = TARGETS[key];
  const common = extractCommon(raw.elements, target.toLocal);
  const { nodes, ways, relations, buildings, highways, pois } = common;
  const base = {
    meta: {
      key,
      name: target.name,
      source: raw.source,
      fetchedAt: raw.fetchedAt,
      bbox: target.bbox,
      origin: target.origin,
      angle: target.angle,
      rawElements: raw.elements.length,
    },
    buildings,
    highways,
    pois,
  };

  if (key === 'fortkochi') {
    const coastline = [];
    const water = [];
    const beaches = [];
    const piers = [];
    const parks = [];
    const walls = [];
    for (const w of ways.values()) {
      const t = w.tags || {};
      const pts = wayPts(w, nodes, target.toLocal);
      if (pts.length < 2) continue;
      if (t.natural === 'coastline') coastline.push(pts);
      if (t.natural === 'water') {
        const ring = closeTrimRing(pts);
        if (ring) water.push({ id: `w${w.id}`, ...(t.name ? { name: t.name } : {}), ring });
      }
      if (t.natural === 'beach' || t.natural === 'sand') {
        const ring = closeTrimRing(pts);
        if (ring) beaches.push({ id: `w${w.id}`, ...(t.name ? { name: t.name } : {}), ring });
      }
      if (t.man_made === 'pier' || t.man_made === 'jetty') {
        const ring = t.area === 'yes' ? closeTrimRing(pts) : null;
        piers.push({ id: `w${w.id}`, ...(t.name ? { name: t.name } : {}), isArea: Boolean(ring), pts: ring || pts });
      }
      if (/^(park|pitch|garden)$/.test(t.leisure || '') || t.landuse === 'cemetery') {
        const ring = closeTrimRing(pts);
        if (ring) parks.push({ id: `w${w.id}`, kind: t.leisure || t.landuse, ...(t.name ? { name: t.name } : {}), ring });
      }
      if (t.barrier === 'wall' || t.historic === 'citywalls' || t.historic === 'fort') {
        walls.push({ id: `w${w.id}`, kind: t.historic || t.barrier, ...(t.name ? { name: t.name } : {}), pts });
      }
    }
    base.coastline = coastline;
    base.water = water;
    base.beaches = beaches;
    base.piers = piers;
    base.parks = parks;
    base.walls = walls;
    base.meta.counts = {
      buildings: buildings.length,
      highways: highways.length,
      pois: pois.length,
      coastline: coastline.length,
      water: water.length,
      beaches: beaches.length,
      piers: piers.length,
      parks: parks.length,
      walls: walls.length,
    };
  } else if (key === 'cok') {
    const aeroways = {
      runways: [],
      taxiways: [],
      aprons: [],
      parkingPositions: [],
      gates: [],
      helipads: [],
      holdingPositions: [],
    };
    const solar = [];
    const landuse = [];
    for (const n of nodes.values()) {
      const t = n.tags || {};
      if (!t.aeroway) continue;
      const [x, z] = projPt(n, target.toLocal);
      const item = { id: `n${n.id}`, x, z, kind: t.aeroway, ...(t.ref ? { ref: t.ref } : {}), ...(t.name ? { name: t.name } : {}) };
      if (t.aeroway === 'parking_position') aeroways.parkingPositions.push(item);
      else if (t.aeroway === 'gate') aeroways.gates.push(item);
      else if (t.aeroway === 'helipad') aeroways.helipads.push(item);
      else if (t.aeroway === 'holding_position') aeroways.holdingPositions.push(item);
    }
    for (const w of ways.values()) {
      const t = w.tags || {};
      const pts = wayPts(w, nodes, target.toLocal);
      if (pts.length < 2) continue;
      if (t.aeroway === 'runway') {
        aeroways.runways.push({ id: `w${w.id}`, ...(t.ref ? { ref: t.ref } : {}), width: parseWidth(t), ...(t.surface ? { surface: t.surface } : {}), pts });
      } else if (t.aeroway === 'taxiway') {
        aeroways.taxiways.push({ id: `w${w.id}`, ...(t.ref ? { ref: t.ref } : {}), width: parseWidth(t), ...(t.surface ? { surface: t.surface } : {}), pts });
      } else if (t.aeroway === 'apron') {
        const ring = closeTrimRing(pts);
        if (ring) aeroways.aprons.push({ id: `w${w.id}`, ...(t.ref ? { ref: t.ref } : {}), ...(t.name ? { name: t.name } : {}), ring });
      } else if (t.aeroway === 'parking_position') {
        const [x, z] = ringCentroid(pts);
        aeroways.parkingPositions.push({ id: `w${w.id}`, x, z, kind: 'parking_position', ...(t.ref ? { ref: t.ref } : {}), pts });
      } else if (t.aeroway === 'helipad') {
        const ring = closeTrimRing(pts);
        if (ring) {
          const [x, z] = ringCentroid(ring);
          aeroways.helipads.push({ id: `w${w.id}`, x, z, kind: 'helipad', ...(t.ref ? { ref: t.ref } : {}), ring });
        }
      }
      if (t.power === 'plant' || t['generator:source'] === 'solar' || /solar/i.test(t.name || '')) {
        const ring = closeTrimRing(pts);
        if (ring) solar.push({ id: `w${w.id}`, ...(t.name ? { name: t.name } : {}), ...(t['plant:output:electricity'] ? { output: t['plant:output:electricity'] } : {}), ring });
      }
      if (t.landuse) {
        const ring = closeTrimRing(pts);
        if (ring) landuse.push({ id: `w${w.id}`, kind: t.landuse, ...(t.name ? { name: t.name } : {}), ring });
      }
    }
    for (const rel of relations.values()) {
      const t = rel.tags || {};
      if (t.power !== 'plant' && t['generator:source'] !== 'solar' && t.aeroway !== 'apron') continue;
      const outers = [];
      for (const m of rel.members || []) {
        if (m.type !== 'way' || m.role === 'inner') continue;
        const w = ways.get(m.ref);
        if (w) outers.push(wayPts(w, nodes, target.toLocal));
      }
      for (const ring of stitchWayRings(outers)) {
        if (t.aeroway === 'apron') aeroways.aprons.push({ id: `r${rel.id}`, ...(t.name ? { name: t.name } : {}), ring });
        else solar.push({ id: `r${rel.id}`, ...(t.name ? { name: t.name } : {}), ring });
      }
    }
    base.aeroways = aeroways;
    base.solar = solar;
    base.landuse = landuse;
    base.meta.counts = {
      buildings: buildings.length,
      highways: highways.length,
      pois: pois.length,
      runways: aeroways.runways.length,
      taxiways: aeroways.taxiways.length,
      aprons: aeroways.aprons.length,
      parkingPositions: aeroways.parkingPositions.length,
      gates: aeroways.gates.length,
      helipads: aeroways.helipads.length,
      solar: solar.length,
      landuse: landuse.length,
    };
  } else if (key === 'jln') {
    const stadiums = [];
    const pitches = [];
    const parking = [];
    const stations = [];
    const usedStadiumWays = new Set();
    for (const rel of relations.values()) {
      const t = rel.tags || {};
      if (t.leisure !== 'stadium' && t.building !== 'stadium') continue;
      const outers = [];
      const inners = [];
      for (const m of rel.members || []) {
        if (m.type !== 'way') continue;
        const w = ways.get(m.ref);
        if (!w) continue;
        usedStadiumWays.add(w.id);
        const pts = wayPts(w, nodes, target.toLocal);
        if (m.role === 'inner') inners.push(pts);
        else outers.push(pts);
      }
      const outerRings = stitchWayRings(outers);
      const innerRings = stitchWayRings(inners);
      for (const ring of outerRings) {
        stadiums.push({
          id: `r${rel.id}`,
          ...(t.name ? { name: t.name } : {}),
          ...(t['name:ml'] ? { ml: t['name:ml'] } : {}),
          ...(t.capacity ? { capacity: parseInt(t.capacity, 10) || undefined } : {}),
          ring,
          ...(innerRings.length ? { holes: innerRings } : {}),
        });
      }
    }
    for (const w of ways.values()) {
      const t = w.tags || {};
      const pts = wayPts(w, nodes, target.toLocal);
      if (pts.length < 2) continue;
      if (t.leisure === 'stadium' || t.building === 'stadium') {
        const ring = closeTrimRing(pts);
        if (ring && !stadiums.some((s) => s.id === `w${w.id}`)) {
          stadiums.push({
            id: `w${w.id}`,
            ...(t.name ? { name: t.name } : {}),
            ...(t['name:ml'] ? { ml: t['name:ml'] } : {}),
            ...(t.capacity ? { capacity: parseInt(t.capacity, 10) || undefined } : {}),
            ring,
          });
        }
      }
      if (/^(pitch|track|park)$/.test(t.leisure || '')) {
        const ring = closeTrimRing(pts);
        if (ring) pitches.push({ id: `w${w.id}`, kind: t.leisure, ...(t.sport ? { sport: t.sport } : {}), ...(t.name ? { name: t.name } : {}), ring });
      }
      if (t.amenity === 'parking') {
        const ring = closeTrimRing(pts);
        if (ring) parking.push({ id: `w${w.id}`, ...(t.name ? { name: t.name } : {}), ...(t.capacity ? { capacity: parseInt(t.capacity, 10) || undefined } : {}), ring });
      }
      if (t.railway === 'station' || t.station === 'subway') {
        const ring = closeTrimRing(pts);
        stations.push({ id: `w${w.id}`, kind: t.station || t.railway, ...(t.name ? { name: t.name } : {}), ...(ring ? { ring } : { pts }) });
      }
    }
    for (const n of nodes.values()) {
      const t = n.tags || {};
      if (t.railway === 'station') {
        const [x, z] = projPt(n, target.toLocal);
        stations.push({ id: `n${n.id}`, kind: t.station || 'station', ...(t.name ? { name: t.name } : {}), ...(t['name:ml'] ? { ml: t['name:ml'] } : {}), x, z });
      }
    }
    base.stadiums = stadiums;
    base.pitches = pitches;
    base.parking = parking;
    base.stations = stations;
    base.meta.counts = {
      buildings: buildings.length,
      highways: highways.length,
      pois: pois.length,
      stadiums: stadiums.length,
      pitches: pitches.length,
      parking: parking.length,
      stations: stations.length,
    };
  }

  return base;
}

async function main() {
  const args = process.argv.slice(2);
  const fromRaw = args.includes('--from-raw');
  const onlyArg = args.find((a) => a.startsWith('--only='));
  const keys = onlyArg ? onlyArg.slice(7).split(',') : Object.keys(TARGETS);

  for (const key of keys) {
    const target = TARGETS[key];
    if (!target) throw new Error(`Unknown target: ${key}`);
    let raw;
    if (fromRaw && fs.existsSync(target.rawFile)) {
      raw = JSON.parse(fs.readFileSync(target.rawFile, 'utf8'));
    } else {
      const fetched = await fetchOverpass(target);
      raw = {
        name: target.name,
        source: fetched.source,
        fetchedAt: new Date().toISOString(),
        bbox: target.bbox,
        elements: fetched.elements,
      };
      fs.mkdirSync(path.dirname(target.rawFile), { recursive: true });
      fs.writeFileSync(target.rawFile, JSON.stringify(raw));
      console.log(`Saved ${path.relative(ROOT, target.rawFile)} (${(fs.statSync(target.rawFile).size / 1024).toFixed(1)} KB)`);
    }

    const projected = projectDataset(key, raw);
    fs.mkdirSync(path.dirname(target.outFile), { recursive: true });
    fs.writeFileSync(target.outFile, JSON.stringify(projected));
    console.log(
      `Saved ${path.relative(ROOT, target.outFile)} (${(fs.statSync(target.outFile).size / 1024).toFixed(1)} KB)`,
      projected.meta.counts,
    );
    await sleep(600);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT_FILE = path.join(ROOT, 'references/osm-aluva.json');

// Full 3 km radius around Aluva Mahadeva Temple (10.116722, 76.354639)
// plus connecting south corridor overlapping existing map (north edge 10.0885).
const BBOX = {
  south: 10.082,
  north: 10.147,
  west: 76.322,
  east: 76.386,
};

const ROWS = 6;
const COLS = 6;
const API_BASE = 'https://api.openstreetmap.org/api/0.6/map.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round6 = (n) => Math.round(n * 1e6) / 1e6;

function keepNodeTags(t) {
  if (!t) return false;
  if (t.highway === 'bus_stop') return true;
  if (/^(station|halt|subway_entrance)$/.test(t.railway || '')) return true;
  if (/^(place_of_worship|bus_station|townhall|hospital|college|university|school|bank|police|fire_station|marketplace|ferry_terminal)$/.test(t.amenity || '')) return true;
  if (t.historic || t.tourism) return true;
  if (t.name && (t.shop || t.amenity || t.tourism || t.historic || t.railway || t.public_transport || t.office || t.leisure || t.place || t.healthcare || t.building)) return true;
  return false;
}

function keepWayTags(t) {
  if (!t) return false;
  return Boolean(
    t.highway ||
    t.railway ||
    t.waterway ||
    t.building ||
    t.landuse ||
    t.bridge ||
    t.power === 'line' ||
    /^(water|sand|beach|wood|scrub|grassland|wetland)$/.test(t.natural || '') ||
    /^(park|pitch|recreation_ground|playground|garden|stadium|common)$/.test(t.leisure || '') ||
    /^(place_of_worship|bus_station|townhall|hospital|college|university|school|bank|marketplace|ferry_terminal)$/.test(t.amenity || '') ||
    t.historic ||
    t.tourism
  );
}

function keepRelationTags(t) {
  if (!t) return false;
  return Boolean(
    t.natural === 'water' ||
    t.waterway === 'riverbank' ||
    t.water === 'river' ||
    t.building ||
    t.landuse ||
    t.natural === 'sand' ||
    t.natural === 'beach'
  );
}

async function fetchBbox(tile, label, depth = 0) {
  const { west, south, east, north } = tile;
  const url = `${API_BASE}?bbox=${west.toFixed(5)},${south.toFixed(5)},${east.toFixed(5)},${north.toFixed(5)}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 35000);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Kerala3D-Aluva-MapBuilder/1.0 (OpenStreetMap expansion)' },
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.status === 400 && depth < 2) {
        // Too many nodes in bbox -> subdivide into 4 quadrants
        console.log(`[${label}] HTTP 400 node limit, subdividing (depth ${depth + 1})`);
        const midLat = (south + north) / 2;
        const midLon = (west + east) / 2;
        const parts = [
          { south, north: midLat, west, east: midLon },
          { south, north: midLat, west: midLon, east },
          { south: midLat, north, west, east: midLon },
          { south: midLat, north, west: midLon, east },
        ];
        const results = [];
        for (let i = 0; i < parts.length; i++) {
          results.push(...(await fetchBbox(parts[i], `${label}.${i}`, depth + 1)));
          await sleep(150);
        }
        return results;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
      }
      const json = await res.json();
      const elems = json.elements || [];
      console.log(`[${label}] ${south.toFixed(3)},${west.toFixed(3)} -> ${elems.length} raw elems`);
      return elems;
    } catch (err) {
      clearTimeout(timer);
      console.warn(`[${label}] attempt ${attempt + 1} failed: ${err.message}`);
      await sleep(1200 * (attempt + 1));
    }
  }
  throw new Error(`Tile ${label} failed after retries`);
}

async function main() {
  const tiles = [];
  const dLat = (BBOX.north - BBOX.south) / ROWS;
  const dLon = (BBOX.east - BBOX.west) / COLS;
  const PAD = 0.0002;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      tiles.push({
        south: BBOX.south + r * dLat - PAD,
        north: BBOX.south + (r + 1) * dLat + PAD,
        west: BBOX.west + c * dLon - PAD,
        east: BBOX.west + (c + 1) * dLon + PAD,
      });
    }
  }

  const nodes = new Map();       // id -> [lat, lon]
  const poiNodes = new Map();    // id -> { type, id, tags, geometry }
  const allWays = new Map();     // id -> { id, tags, nodes: [nodeId...] }
  const relations = new Map();   // id -> { id, tags, members: [...] }

  let next = 0;
  const CONCURRENCY = 2;

  async function worker() {
    while (next < tiles.length) {
      const idx = next++;
      const elems = await fetchBbox(tiles[idx], `${idx + 1}/${tiles.length}`);
      for (const el of elems) {
        if (el.type === 'node') {
          const coord = [round6(el.lat), round6(el.lon)];
          nodes.set(el.id, coord);
          if (keepNodeTags(el.tags)) {
            poiNodes.set(el.id, { type: 'node', id: el.id, tags: el.tags, geometry: [coord] });
          }
        } else if (el.type === 'way') {
          const prev = allWays.get(el.id);
          if (!prev || (el.nodes?.length || 0) > (prev.nodes?.length || 0)) {
            allWays.set(el.id, { id: el.id, tags: el.tags || {}, nodes: el.nodes || [] });
          }
        } else if (el.type === 'relation' && keepRelationTags(el.tags)) {
          relations.set(el.id, { id: el.id, tags: el.tags || {}, members: el.members || [] });
        }
      }
      await sleep(250);
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const out = [];

  for (const node of poiNodes.values()) {
    out.push(node);
  }

  for (const w of allWays.values()) {
    if (!keepWayTags(w.tags)) continue;
    const geometry = w.nodes.map((nid) => nodes.get(nid)).filter(Boolean);
    if (geometry.length < 2) continue;
    out.push({ type: 'way', id: w.id, tags: w.tags, geometry });
  }

  for (const rel of relations.values()) {
    const members = [];
    for (const m of rel.members) {
      if (m.type !== 'way') continue;
      const w = allWays.get(m.ref);
      if (!w) continue;
      const geometry = w.nodes.map((nid) => nodes.get(nid)).filter(Boolean);
      if (geometry.length < 2) continue;
      members.push({ role: m.role || 'outer', ref: m.ref, geometry });
    }
    if (!members.length) continue;
    out.push({ type: 'relation', id: rel.id, tags: rel.tags, members });
  }

  const stats = {
    rawNodes: nodes.size,
    rawWays: allWays.size,
    totalSaved: out.length,
    poiNodes: out.filter((e) => e.type === 'node').length,
    ways: out.filter((e) => e.type === 'way').length,
    relations: out.filter((e) => e.type === 'relation').length,
    buildings: out.filter((e) => e.tags?.building).length,
    highways: out.filter((e) => e.tags?.highway && e.type === 'way').length,
    railways: out.filter((e) => e.tags?.railway && e.type === 'way').length,
    water: out.filter((e) => e.tags?.waterway || e.tags?.natural === 'water' || e.tags?.water === 'river').length,
    sand: out.filter((e) => e.tags?.natural === 'sand' || e.tags?.natural === 'beach').length,
    bridges: out.filter((e) => e.tags?.bridge && e.type === 'way').length,
    landuse: out.filter((e) => e.tags?.landuse || e.tags?.leisure).length,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(out));
  const sizeMb = (fs.statSync(OUT_FILE).size / 1048576).toFixed(2);
  console.log('Saved references/osm-aluva.json:', sizeMb, 'MB', stats);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import * as THREE from 'three';
import index from './kerala.json' with { type: 'json' };
import { geo, heightAt } from './mapData.js';
import { tileKey } from './tiles.js';
import { createColliders } from './grid.js';

export const starts = index.starts;
const size = index.cellSize;
const packs = new Set(index.groups);
const original = new Set(geo.tiles);
export const packKey = (i, j) => Math.floor(i / 4) + '_' + Math.floor(j / 4);
export const inOriginal = (x, z) => original.has(tileKey(x, z));

export function locationLabel(x, z) {
  let best = Infinity,
    label = 'Kerala';
  for (const [name, [u, v]] of Object.entries(starts)) {
    const distance = Math.hypot(x - u, z - v);
    if (distance < best) {
      best = distance;
      label = distance < 3000 ? name : Math.round(distance / 1000) + ' km from ' + name;
    }
  }
  return label;
}

const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const colors = [0x434649, 0x64625b, 0xf1e8d2, 0xe7cfae, 0xc9d8ce, 0xe2dbd4, 0xb07759, 0x998b79, 0xf1dfac].map(
  (hex) => new THREE.Color(hex),
);

export function buildCell(records) {
  const positions = [],
    shades = [],
    roads = [];
  const colliders = createColliders();
  const [originX, originZ] = (records[0][0] > 0 ? records[0].slice(1, 3) : records[0][1]).map((n) => Math.round(n / 10));
  function triangle(a, b, c, color) {
    for (const [x, y, z] of [a, b, c]) positions.push(x - originX, y, z - originZ);
    const { r, g, b: blue } = colors[color];
    for (let i = 0; i < 3; i++) shades.push(r, g, blue);
  }
  function strip(x, z, u, v, width, y, color) {
    const factor = width / (2 * Math.hypot(u - x, v - z));
    const dx = (v - z) * factor,
      dz = (x - u) * factor;
    const pt = (x, z) => [x, heightAt(x, z) + y, z];
    const a = pt(x - dx, z - dz),
      b = pt(x + dx, z + dz),
      c = pt(u + dx, v + dz),
      d = pt(u - dx, v - dz);
    triangle(a, b, c, color);
    triangle(a, c, d, color);
  }
  for (const record of records) {
    const value = record[0] / 10;
    if (value > 0) {
      for (let i = 1; i + 3 < record.length; i += 2) {
        const x = record[i] / 10,
          z = record[i + 1] / 10,
          u = record[i + 2] / 10,
          v = record[i + 3] / 10;
        if (inOriginal((x + u) / 2, (z + v) / 2)) continue;
        const length = Math.hypot(u - x, v - z);
        if (!length) continue;
        roads.push([x, z, u, v, value]);
        const dx = (u - x) / length,
          dz = (v - z) / length;
        const pad = Math.min(1, value / 4);
        strip(x - dx * pad, z - dz * pad, u + dx * pad, v + dz * pad, value, 0.045, value < 3.5 ? 1 : 0);
        if (value >= 6) {
          for (let d = 1; d + 2 < length; d += 8)
            strip(x + dx * d, z + dz * d, x + dx * (d + 2), z + dz * (d + 2), 0.12, 0.065, 8);
        }
      }
      continue;
    }
    if (inOriginal(record[1][0] / 10, record[1][1] / 10)) continue;
    const rings = record.slice(1).map((flat) => {
      const ring = [];
      for (let i = 0; i < flat.length; i += 2) ring.push(new THREE.Vector2(flat[i] / 10, flat[i + 1] / 10));
      return ring;
    });
    const base = heightAt(rings[0][0].x, rings[0][0].y);
    const top = base - value;
    const shade = Math.abs(record[1][0]) % 4;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const { x, y: z } = ring[i],
          { x: u, y: v } = ring[(i + 1) % ring.length];
        const a = [x, base - 0.2, z],
          b = [u, base - 0.2, v],
          c = [u, top, v],
          d = [x, top, z];
        triangle(a, b, c, 2 + shade);
        triangle(a, c, d, 2 + shade);
        colliders.add({
          x: (x + u) / 2,
          z: (z + v) / 2,
          hw: Math.hypot(u - x, v - z) / 2,
          hd: 0.1,
          r: Math.atan2(z - v, u - x),
        });
      }
    }
    const faces = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
    const points = rings.flat().map((p) => [p.x, top, p.y]);
    for (const [a, b, c] of faces) triangle(points[a], points[c], points[b], 6 + (shade % 2));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(originX, 0, originZ);
  mesh.receiveShadow = true;
  return { mesh, roads, colliders };
}

async function download(name, signal) {
  const response = await fetch('kerala/' + name + '.bin', { signal });
  if (!response.ok) throw Error('Kerala pack ' + name + ' HTTP ' + response.status);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
}

export function expandWorld(scene, stream, onRoadsChanged) {
  const active = new Map(),
    cache = new Map();
  const land = new THREE.Mesh(
    new THREE.PlaneGeometry(6000, 6000),
    new THREE.MeshLambertMaterial({ color: 0x819765 }),
  );
  land.rotation.x = -Math.PI / 2;
  land.receiveShadow = true;
  scene.add(land);
  let pending = false;
  function update(x, z, ...args) {
    stream.update(x, z, ...args);
    land.position.set(x, -0.06, z);
    const i = Math.floor(x / size),
      j = Math.floor(z / size);
    const keep = new Set(),
      used = new Set();
    pending = false;
    let built = false;
    let dropped = false;
    for (const di of [0, -1, 1])
      for (const dj of [0, -1, 1]) {
        const a = i + di,
          b = j + dj,
          key = a + '_' + b,
          name = packKey(a, b);
        if (!packs.has(name)) continue;
        keep.add(key);
        used.add(name);
        let entry = cache.get(name);
        if (!entry || entry.retryAt < Date.now()) {
          const controller = new AbortController();
          entry = { controller };
          cache.set(name, entry);
          download(name, controller.signal)
            .then((data) => {
              entry.data = data;
            })
            .catch((err) => {
              if (controller.signal.aborted) return;
              console.error(err);
              entry.retryAt = Date.now() + 15000;
            });
        }
        if (active.has(key)) continue;
        if (!entry.data) {
          if (!di && !dj && !entry.retryAt) pending = true;
          continue;
        }
        if (!entry.data[key]) continue;
        if (built) continue;
        const cell = buildCell(entry.data[key]);
        active.set(key, cell);
        scene.add(cell.mesh);
        built = true;
      }
    for (const [key, cell] of active)
      if (!keep.has(key)) {
        scene.remove(cell.mesh);
        cell.mesh.geometry.dispose();
        active.delete(key);
        dropped = true;
      }
    if (built || dropped) onRoadsChanged([...active.values()].map((cell) => cell.roads));
    for (const [name, entry] of cache)
      if (!used.has(name)) {
        entry.controller.abort();
        cache.delete(name);
      }
  }
  return {
    ...stream,
    update,
    canDrive(x, z) {
      if (inOriginal(x, z)) return true;
      const i = Math.floor(x / size),
        j = Math.floor(z / size);
      return !packs.has(packKey(i, j)) || !!cache.get(packKey(i, j))?.data;
    },
    loadedShare: (range) => (pending ? 0 : stream.loadedShare(range)),
    isReady: (range) => !pending && stream.isReady(range),
    near(x, z) {
      const results = stream.near(x, z);
      for (const cell of active.values()) results.push(...cell.colliders.near(x, z));
      return results;
    },
    drawRoads(ctx, mapX, mapZ, scale) {
      ctx.strokeStyle = '#bcc7bd';
      ctx.lineCap = 'round';
      for (const cell of active.values())
        for (const [x, z, u, v, w] of cell.roads) {
          const a = mapX(x),
            b = mapZ(z),
            c = mapX(u),
            d = mapZ(v);
          if (
            Math.max(a, c) < 0 ||
            Math.max(b, d) < 0 ||
            Math.min(a, c) > ctx.canvas.width ||
            Math.min(b, d) > ctx.canvas.height
          )
            continue;
          ctx.lineWidth = Math.max(2, w * scale);
          ctx.beginPath();
          ctx.moveTo(a, b);
          ctx.lineTo(c, d);
          ctx.stroke();
        }
    },
  };
}

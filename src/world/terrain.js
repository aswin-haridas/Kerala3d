import { insidePolygon, resample } from '../geometry/polyline.js';

export const CELL = 10;
const EDGE_FADE = 420;
const STAMP_STEP = 10;
const BLUR_REACH = 2;
const BLUR_ROUNDS = 6;
const GENTLE_BLUR_ROUNDS = 40;
const WATERLINE_SHARE = 0.2;
const LEVEL_BLEND = 300;
const LAKE_BLEND = 150;

const ease = (from, to, value) => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

function blur(heights, columns, rows, rounds = BLUR_ROUNDS) {
  const invWidth = 1 / (BLUR_REACH * 2 + 1);
  let src = heights;
  let dst = new Float32Array(heights.length);
  const maxCol = columns - 1;
  const maxRow = rows - 1;
  for (let round = 0; round < rounds; round++) {
    // Row-major horizontal pass with unrolled interior 5-tap sum
    for (let row = 0; row < rows; row++) {
      const base = row * columns;
      dst[base] = (src[base] * 3 + src[base + 1] + src[base + 2]) * invWidth;
      dst[base + 1] = (src[base] * 2 + src[base + 1] + src[base + 2] + src[base + 3]) * invWidth;
      for (let c = 2; c < maxCol - 1; c++) {
        dst[base + c] = (src[base + c - 2] + src[base + c - 1] + src[base + c] + src[base + c + 1] + src[base + c + 2]) * invWidth;
      }
      dst[base + maxCol - 1] = (src[base + maxCol - 3] + src[base + maxCol - 2] + src[base + maxCol - 1] + src[base + maxCol] * 2) * invWidth;
      dst[base + maxCol] = (src[base + maxCol - 2] + src[base + maxCol - 1] + src[base + maxCol] * 3) * invWidth;
    }
    // Row-major vertical pass for contiguous L1/L2 cache access
    for (let row = 0; row < rows; row++) {
      const r0 = Math.max(0, row - 2) * columns;
      const r1 = Math.max(0, row - 1) * columns;
      const r2 = row * columns;
      const r3 = Math.min(maxRow, row + 1) * columns;
      const r4 = Math.min(maxRow, row + 2) * columns;
      for (let c = 0; c < columns; c++) {
        src[r2 + c] = (dst[r0 + c] + dst[r1 + c] + dst[r2 + c] + dst[r3 + c] + dst[r4 + c]) * invWidth;
      }
    }
  }
  return src;
}

const areClose = (a, b, reach) => a.some(([ax, az]) => b.some(([bx, bz]) => Math.hypot(ax - bx, az - bz) < reach));

function joinNeighbours(polygons, reach) {
  return polygons.reduce((groups, polygon) => {
    const touching = groups.filter((group) => group.some((other) => areClose(polygon, other, reach)));
    return [...groups.filter((group) => !touching.includes(group)), [...touching.flat(), polygon]];
  }, []);
}

function surveyReader({ step, columns, rows, heights }, bounds) {
  return (x, z) => {
    const across = Math.min(columns - 1.001, (x - bounds.x0) / step);
    const down = Math.min(rows - 1.001, (z - bounds.z0) / step);
    const [column, row] = [Math.floor(across), Math.floor(down)];
    const [u, v] = [across - column, down - row];
    const edge = (i) => heights[i] * (1 - u) + heights[i + 1] * u;
    return edge(row * columns + column) * (1 - v) + edge((row + 1) * columns + column) * v;
  };
}

export function createTerrain({ bounds, survey, railways, roads, lakes, level, flatSpots }) {
  const columns = Math.round((bounds.x1 - bounds.x0) / CELL) + 1;
  const rows = Math.round((bounds.z1 - bounds.z0) / CELL) + 1;
  const xOf = (column) => bounds.x0 + column * CELL;
  const zOf = (row) => bounds.z0 + row * CELL;

  function forNodes([x0, x1, z0, z1], visit) {
    const first = (value, origin) => Math.max(0, Math.ceil((value - origin) / CELL));
    const last = (value, origin, count) => Math.min(count - 1, Math.floor((value - origin) / CELL));
    for (let row = first(z0, bounds.z0); row <= last(z1, bounds.z0, rows); row++) {
      for (let column = first(x0, bounds.x0); column <= last(x1, bounds.x0, columns); column++) {
        visit(row * columns + column, xOf(column), zOf(row));
      }
    }
  }
  const everywhere = [bounds.x0, bounds.x1, bounds.z0, bounds.z1];

  const nearestScratch = new Float32Array(columns * rows);

  function lineBox(lines, reach) {
    let x0 = Infinity; let x1 = -Infinity; let z0 = Infinity; let z1 = -Infinity;
    for (const line of lines) {
      for (const [px, pz] of line) {
        if (px < x0) x0 = px;
        if (px > x1) x1 = px;
        if (pz < z0) z0 = pz;
        if (pz > z1) z1 = pz;
      }
    }
    return [x0 - reach, x1 + reach, z0 - reach, z1 + reach];
  }

  function distanceTo(lines, reach, box = lineBox(lines, reach)) {
    const reachSq = reach * reach;
    forNodes(box, (i) => { nearestScratch[i] = reachSq; });
    lines.flatMap((line) => resample(line, STAMP_STEP)).forEach(([px, pz]) => (
      forNodes([px - reach, px + reach, pz - reach, pz + reach], (i, x, z) => {
        const squared = (x - px) * (x - px) + (z - pz) * (z - pz);
        if (squared < nearestScratch[i]) nearestScratch[i] = squared;
      })
    ));
    forNodes(box, (i) => { nearestScratch[i] = Math.sqrt(nearestScratch[i]); });
    return { values: nearestScratch, box };
  }

  function distanceToAreas(polygons, reach) {
    const box = lineBox(polygons, reach);
    const distances = distanceTo(polygons.map((polygon) => [...polygon, polygon[0]]), reach, box);
    polygons.forEach((polygon) => {
      const [xs, zs] = [0, 1].map((axis) => polygon.map((p) => p[axis]));
      forNodes([Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)], (i, x, z) => {
        if (insidePolygon(x, z, polygon)) distances.values[i] = 0;
      });
    });
    return distances;
  }

  let heights = new Float32Array(columns * rows);
  const settle = ({ values, box }, inner, outer, height) => forNodes(box, (i) => {
    const distance = values[i];
    if (distance < outer) heights[i] += (height - heights[i]) * (1 - ease(inner, outer, distance));
  });
  const heightsWithin = ({ values, box }, reach) => {
    const out = [];
    forNodes(box, (i) => { if (values[i] <= reach) out.push(heights[i]); });
    return out;
  };
  const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const lowest = (values) => values.reduce((least, value) => Math.min(least, value), Infinity);

  const toRailway = new Float32Array(distanceTo(railways, 180, everywhere).values);
  const toRoad = distanceTo(roads, 160, everywhere).values;
  const surveyedAt = surveyReader(survey, bounds);
  forNodes(everywhere, (i, x, z) => { heights[i] = surveyedAt(x, z); });
  const gentle = blur(new Float32Array(heights), columns, rows, GENTLE_BLUR_ROUNDS);
  for (let i = 0; i < heights.length; i++) {
    const natural = Math.min(ease(30, 180, toRailway[i]), 0.35 + 0.65 * ease(25, 160, toRoad[i]));
    heights[i] = gentle[i] + (heights[i] - gentle[i]) * natural;
  }
  level.forEach((area) => {
    const distances = distanceToAreas([area], LEVEL_BLEND);
    settle(distances, 35, LEVEL_BLEND, average(heightsWithin(distances, CELL)));
  });
  flatSpots.forEach(({ x, z, radius, blend }) => {
    const distances = distanceTo([[[x, z], [x, z]]], radius + blend);
    settle(distances, radius, radius + blend, average(heightsWithin(distances, CELL * 2)));
  });

  const base = lowest(heights);
  forNodes(everywhere, (i, x, z) => {
    const inland = Math.min(x - bounds.x0, bounds.x1 - x, z - bounds.z0, bounds.z1 - z);
    heights[i] = (heights[i] - base) * ease(0, EDGE_FADE, inland);
  });
  joinNeighbours(lakes, LAKE_BLEND).forEach((group) => {
    const distances = distanceToAreas(group, LAKE_BLEND);
    const shore = heightsWithin(distances, CELL);
    if (shore.length > 0) settle(distances, 30, LAKE_BLEND, shore.sort((a, b) => a - b)[Math.floor(shore.length * WATERLINE_SHARE)]);
  });
  heights = blur(heights, columns, rows);

  function heightAt(x, z) {
    const maxC = columns - 1.001;
    const maxR = rows - 1.001;
    let across = (x - bounds.x0) / CELL;
    let down = (z - bounds.z0) / CELL;
    across = across < 0 ? 0 : across > maxC ? maxC : across;
    down = down < 0 ? 0 : down > maxR ? maxR : down;
    const column = Math.floor(across);
    const row = Math.floor(down);
    const u = across - column;
    const v = down - row;
    const i = row * columns + column;
    const right = heights[i + 1];
    const below = heights[i + columns];
    if (u + v <= 1) return heights[i] * (1 - u - v) + right * u + below * v;
    return heights[i + columns + 1] * (u + v - 1) + below * (1 - u) + right * (1 - v);
  }

  return { heights, columns, rows, heightAt };
}

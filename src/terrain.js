import { insidePolygon, resample } from './polyline.js';

export const CELL = 10;
const EDGE_FADE = 420;
const STAMP_STEP = 10;
const BLUR_REACH = 2;
const BLUR_ROUNDS = 3;
const STREAM_DEPTH = 4;
const LAKE_DEPTH = 1.5;
const LAKE_BLEND = 150;

const ease = (from, to, value) => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

const broadRise = (x, z) => 5 * Math.sin(x * 0.0034 + z * 0.0011 + 1) + 4 * Math.sin(z * 0.0039 - x * 0.0016 + 2);
const rollingHills = (x, z) => 4 * (Math.sin(x / 75 + 1.3 * Math.sin(z / 190)) + Math.sin(z / 85 + 1.1 * Math.sin(x / 170)));

function blur(heights, columns, rows) {
  const width = BLUR_REACH * 2 + 1;
  const pass = (source, step, count, lines, lineStep) => {
    const result = new Float32Array(source.length);
    for (let line = 0; line < lines; line++) {
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let k = -BLUR_REACH; k <= BLUR_REACH; k++) sum += source[line * lineStep + Math.max(0, Math.min(count - 1, i + k)) * step];
        result[line * lineStep + i * step] = sum / width;
      }
    }
    return result;
  };
  let result = heights;
  for (let round = 0; round < BLUR_ROUNDS; round++) {
    result = pass(pass(result, 1, columns, rows, columns), columns, rows, columns, 1);
  }
  return result;
}

const areClose = (a, b, reach) => a.some(([ax, az]) => b.some(([bx, bz]) => Math.hypot(ax - bx, az - bz) < reach));

function joinNeighbours(polygons, reach) {
  return polygons.reduce((groups, polygon) => {
    const touching = groups.filter((group) => group.some((other) => areClose(polygon, other, reach)));
    return [...groups.filter((group) => !touching.includes(group)), [...touching.flat(), polygon]];
  }, []);
}

export function createTerrain({ bounds, railways, roads, streams, lakes, level, flatSpots }) {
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

  function distanceTo(lines, reach) {
    const nearest = new Float32Array(columns * rows).fill(reach * reach);
    lines.flatMap((line) => resample(line, STAMP_STEP)).forEach(([px, pz]) => (
      forNodes([px - reach, px + reach, pz - reach, pz + reach], (i, x, z) => {
        const squared = (x - px) * (x - px) + (z - pz) * (z - pz);
        if (squared < nearest[i]) nearest[i] = squared;
      })
    ));
    return nearest.map(Math.sqrt);
  }

  function distanceToAreas(polygons, reach) {
    const distances = distanceTo(polygons.map((polygon) => [...polygon, polygon[0]]), reach);
    polygons.forEach((polygon) => {
      const [xs, zs] = [0, 1].map((axis) => polygon.map((p) => p[axis]));
      forNodes([Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)], (i, x, z) => {
        if (insidePolygon(x, z, polygon)) distances[i] = 0;
      });
    });
    return distances;
  }

  let heights = new Float32Array(columns * rows);
  const settle = (distances, inner, outer, height) => distances.forEach((distance, i) => {
    if (distance < outer) heights[i] += (height - heights[i]) * (1 - ease(inner, outer, distance));
  });
  const heightsWithin = (distances, reach) => heights.filter((_, i) => distances[i] <= reach);
  const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const lowest = (values) => values.reduce((least, value) => Math.min(least, value), Infinity);

  const toRailway = distanceTo(railways, 180);
  const toRoad = distanceTo(roads, 160);
  const toStream = distanceTo(streams, 110);
  forNodes(everywhere, (i, x, z) => {
    const steepness = Math.min(0.15 + 0.85 * ease(30, 180, toRailway[i]), 0.5 + 0.5 * ease(25, 160, toRoad[i]));
    const valley = STREAM_DEPTH * (1 - ease(5, 110, toStream[i]));
    heights[i] = broadRise(x, z) + steepness * (rollingHills(x, z) - valley);
  });
  level.forEach((area) => {
    const distances = distanceToAreas([area], 190);
    settle(distances, 35, 190, average(heightsWithin(distances, CELL)));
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
    if (shore.length > 0) settle(distances, 30, LAKE_BLEND, average(shore) - LAKE_DEPTH);
  });
  heights = blur(heights, columns, rows);

  function heightAt(x, z) {
    const across = Math.max(0, Math.min(columns - 1.001, (x - bounds.x0) / CELL));
    const down = Math.max(0, Math.min(rows - 1.001, (z - bounds.z0) / CELL));
    const [column, row] = [Math.floor(across), Math.floor(down)];
    const [u, v] = [across - column, down - row];
    const i = row * columns + column;
    const right = heights[i + 1];
    const below = heights[i + columns];
    if (u + v <= 1) return heights[i] * (1 - u - v) + right * u + below * v;
    return heights[i + columns + 1] * (u + v - 1) + below * (1 - u) + right * (1 - v);
  }

  return { heights, columns, rows, heightAt };
}

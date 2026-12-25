export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function closestOnSegment(x, z, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  const px = a[0] + dx * t;
  const pz = a[1] + dz * t;
  const y = (a[2] ?? 0) * (1 - t) + (b[2] ?? 0) * t;
  return { x: px, z: pz, y, t, distance: Math.hypot(x - px, z - pz), yaw: Math.atan2(dx, dz) };
}

const EDGE_GRIP = 0.5;
export function roadHeight(x, z, segments, ceiling = Infinity) {
  const nearestOfRoad = new Map();
  segments.forEach(({ a, b, halfWidth, owner }) => {
    const { distance: away, y } = closestOnSegment(x, z, a, b);
    if (away < halfWidth + EDGE_GRIP && away < (nearestOfRoad.get(owner)?.away ?? Infinity)) nearestOfRoad.set(owner, { away, y });
  });
  return [...nearestOfRoad.values()].reduce((height, { y }) => (y > height && y < ceiling ? y : height), 0);
}

export function closestOnLine(x, z, points) {
  let best = { distance: Infinity };
  for (let i = 1; i < points.length; i++) {
    const hit = closestOnSegment(x, z, points[i - 1], points[i]);
    if (hit.distance < best.distance) best = { ...hit, fraction: (i - 1 + hit.t) / (points.length - 1) };
  }
  return best;
}

export function lineLength(points) {
  return points.slice(1).reduce((sum, p, i) => sum + distance(p, points[i]), 0);
}

export function resample(points, step) {
  const total = lineLength(points);
  const count = Math.max(1, Math.round(total / step));
  const result = [points[0]];
  let segment = 1;
  let passed = 0;
  for (let i = 1; i < count; i++) {
    const target = (i / count) * total;
    while (passed + distance(points[segment - 1], points[segment]) < target) {
      passed += distance(points[segment - 1], points[segment]);
      segment++;
    }
    const a = points[segment - 1];
    const b = points[segment];
    const t = (target - passed) / distance(a, b);
    result.push(a.map((value, k) => value + (b[k] - value) * t));
  }
  result.push(points.at(-1));
  return result;
}

export function smooth(points, rounds = 1) {
  if (rounds === 0 || points.length < 3) return points;
  const averaged = points.map((p, i) => (i === 0 || i === points.length - 1
    ? p
    : p.map((value, k) => (points[i - 1][k] + 2 * value + points[i + 1][k]) / 4)));
  return smooth(averaged, rounds - 1);
}

export function frames(points) {
  let along = 0;
  return points.map((p, i) => {
    const before = points[Math.max(0, i - 1)];
    const after = points[Math.min(points.length - 1, i + 1)];
    const length = distance(before, after) || 1;
    const dx = (after[0] - before[0]) / length;
    const dz = (after[1] - before[1]) / length;
    if (i > 0) along += distance(points[i - 1], p);
    return { x: p[0], z: p[1], y: p[2] ?? 0, dx, dz, rx: -dz, rz: dx, yaw: Math.atan2(dx, dz), along };
  });
}

export const offsetLine = (points, offset) => frames(points)
  .map(({ x, z, rx, rz }, i) => [x + rx * offset, z + rz * offset, ...points[i].slice(2)]);

export function insidePolygon(x, z, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[i];
    const [bx, bz] = polygon[j];
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

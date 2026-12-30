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
  const len = points.length;
  if (len < 2) return { distance: Infinity };
  let bestSq = Infinity;
  let bestI = 0;
  let bestT = 0;
  let bestPx = 0;
  let bestPz = 0;
  let ax = points[0][0];
  let az = points[0][1];
  for (let i = 1; i < len; i++) {
    const bx = points[i][0];
    const bz = points[i][1];
    const dx = bx - ax;
    const dz = bz - az;
    const d2 = dx * dx + dz * dz || 1;
    let t = ((x - ax) * dx + (z - az) * dz) / d2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const ex = x - px;
    const ez = z - pz;
    const distSq = ex * ex + ez * ez;
    if (distSq < bestSq) {
      bestSq = distSq;
      bestI = i;
      bestT = t;
      bestPx = px;
      bestPz = pz;
    }
    ax = bx;
    az = bz;
  }
  const a = points[bestI - 1];
  const b = points[bestI];
  return {
    x: bestPx,
    z: bestPz,
    y: (a[2] ?? 0) * (1 - bestT) + (b[2] ?? 0) * bestT,
    t: bestT,
    distance: Math.sqrt(bestSq),
    yaw: Math.atan2(b[0] - a[0], b[1] - a[1]),
    fraction: (bestI - 1 + bestT) / (len - 1),
  };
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

export const W = 1620;
export const H = 1406;
export const METERS_PER_PX = 0.9568;
export const ORIGIN = { lat: 10.0795, lon: 76.342, east: -176.77, south: 49.49 };
export const M_PER_LAT = 110600;
export const M_PER_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

export const round = (v, digits = 1) => Number(v.toFixed(digits));
export const toWorld = ([lat, lon]) => [
  (lon - ORIGIN.lon) * M_PER_LON - ORIGIN.east,
  -(lat - ORIGIN.lat) * M_PER_LAT - ORIGIN.south,
];
export const pxToWorld = ([px, py]) => [(px - W / 2) * METERS_PER_PX, (py - H / 2) * METERS_PER_PX];
export const worldToPx = ([x, z]) => [x / METERS_PER_PX + W / 2, z / METERS_PER_PX + H / 2];

export function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

export function segmentDistance([x, z], [ax, az], [bx, bz]) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return { d: Math.hypot(x - ax - t * dx, z - az - t * dz), angle: Math.atan2(dx, dz) };
}

export function simplify(pts, tolerance) {
  if (pts.length < 3) return pts;
  let far = 0;
  let index = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const { d } = segmentDistance(pts[i], pts[0], pts[pts.length - 1]);
    if (d > far) [far, index] = [d, i];
  }
  if (far <= tolerance) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(pts.slice(index), tolerance)];
}

export function insidePolygon([x, z], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function midline(a, b) {
  const other = densify(b, 2);
  return densify(a, 10).map((p) => {
    const q = other.reduce((best, c) =>
      Math.hypot(c[0] - p[0], c[1] - p[1]) < Math.hypot(best[0] - p[0], best[1] - p[1]) ? c : best
    );
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  });
}

export const joinLines = (...lines) => lines.reduce((all, line) => {
  if (!all.length) return [...line];
  const end = all[all.length - 1];
  const gap = (p) => Math.hypot(p[0] - end[0], p[1] - end[1]);
  const next = gap(line[0]) <= gap(line[line.length - 1]) ? line : [...line].reverse();
  return [...all, ...next.slice(1)];
}, []);

export const longest = (runs) => runs.reduce((a, b) => (b.length > a.length ? b : a));

export function orientedBox(poly) {
  let best = null;
  for (let i = 0; i < poly.length - 1; i++) {
    const angle = Math.atan2(poly[i + 1][0] - poly[i][0], poly[i + 1][1] - poly[i][1]);
    const s = Math.sin(angle);
    const c = Math.cos(angle);
    const along = poly.map(([x, z]) => x * s + z * c);
    const across = poly.map(([x, z]) => x * c - z * s);
    const [a0, a1, b0, b1] = [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)];
    const area = (a1 - a0) * (b1 - b0);
    if (best && area >= best.area) continue;
    const a = (a0 + a1) / 2;
    const b = (b0 + b1) / 2;
    best = { area, x: a * s + b * c, z: a * c - b * s, w: b1 - b0, d: a1 - a0, r: angle };
  }
  return best;
}

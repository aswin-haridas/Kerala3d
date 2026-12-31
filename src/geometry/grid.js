export function createGrid(cellSize) {
  const cells = new Map();
  const index = (value) => Math.floor(value / cellSize);
  const key = (cx, cz) => cx * 65536 + cz;

  return {
    add(item, x, z, reach) {
      for (let cx = index(x - reach); cx <= index(x + reach); cx++) {
        for (let cz = index(z - reach); cz <= index(z + reach); cz++) {
          const k = key(cx, cz);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(item);
        }
      }
    },
    near(x, z) {
      return cells.get(key(index(x), index(z))) ?? [];
    },
  };
}

export function createColliders() {
  const grid = createGrid(12);
  const margin = 4;
  return {
    near: grid.near,
    add(box) {
      grid.add(box, box.x, box.z, Math.hypot(box.hw, box.hd) + margin);
    },
    blocks(x, z, radius) {
      return grid.near(x, z).some((box) => overlapsBox(x, z, radius, box));
    },
  };
}

/**
 * Cuts a width by depth rectangle back until it clears every spot, giving up as little of it as possible.
 * Spots are circles in the rectangle's own axes. Returns the remaining edges, or null when nothing useful is left.
 */
export function cutClear(width, depth, spots, smallest = 3.5) {
  const edges = { x0: -width / 2, x1: width / 2, z0: -depth / 2, z1: depth / 2 };
  const cheapestCut = ({ x, z, reach }) => {
    const dx = x - Math.max(edges.x0, Math.min(edges.x1, x));
    const dz = z - Math.max(edges.z0, Math.min(edges.z1, z));
    if (Math.hypot(dx, dz) >= reach - 1e-6) return null;
    const [across, along] = [edges.x1 - edges.x0, edges.z1 - edges.z0];
    return [
      { edge: 'x0', to: x + reach, loss: (x + reach - edges.x0) / across }, { edge: 'x1', to: x - reach, loss: (edges.x1 - x + reach) / across },
      { edge: 'z0', to: z + reach, loss: (z + reach - edges.z0) / along }, { edge: 'z1', to: z - reach, loss: (edges.z1 - z + reach) / along },
    ].reduce((best, cut) => (cut.loss < best.loss ? cut : best));
  };
  // The deepest intrusion decides first, because its cut often clears the shallow ones too.
  for (;;) {
    const cuts = spots.map(cheapestCut).filter(Boolean);
    if (!cuts.length) return edges;
    const { edge, to } = cuts.reduce((worst, cut) => (cut.loss > worst.loss ? cut : worst));
    edges[edge] = to;
    if (edges.x1 - edges.x0 < smallest || edges.z1 - edges.z0 < smallest) return null;
  }
}

const WALLED = 2.5;
/** Buildings hide what is behind them. Kerbs, poles and garden walls are too low or thin to. */
export const hidesView = (box) => box.tall || Math.min(box.hw, box.hd) > WALLED;

/** How far along a ray a box, grown by `room`, begins. Infinity when the ray misses it. */
function reachBox(x, z, dirX, dirZ, room, { x: bx, z: bz, hw, hd, r = 0 }) {
  const [cos, sin] = [Math.cos(r), Math.sin(r)];
  const [dx, dz] = [x - bx, z - bz];
  let [enter, leave] = [0, Infinity];
  for (const [from, speed, half] of [
    [dx * cos - dz * sin, dirX * cos - dirZ * sin, hw + room],
    [dx * sin + dz * cos, dirX * sin + dirZ * cos, hd + room],
  ]) {
    if (Math.abs(speed) < 1e-9) {
      if (Math.abs(from) >= half) return Infinity;
      continue;
    }
    const [a, b] = [(-half - from) / speed, (half - from) / speed];
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter < leave ? enter : Infinity;
}

/** How far a camera can back away from a point along (dirX, dirZ), up to `most`, before a building is in the way. */
export function clearView(near, x, z, dirX, dirZ, most, room = 0.35, step = 2) {
  let clear = most;
  for (let reach = 0; reach < clear + step; reach += step) {
    const at = Math.min(reach, most);
    for (const box of near(x + dirX * at, z + dirZ * at)) {
      if (hidesView(box)) clear = Math.min(clear, reachBox(x, z, dirX, dirZ, room, box));
    }
  }
  return clear;
}

export function overlapsBox(x, z, radius, { x: bx, z: bz, hw, hd, r = 0 }) {
  const dx = x - bx;
  const dz = z - bz;
  const across = dx * Math.cos(r) - dz * Math.sin(r);
  const along = dx * Math.sin(r) + dz * Math.cos(r);
  return Math.abs(across) < hw + radius && Math.abs(along) < hd + radius;
}

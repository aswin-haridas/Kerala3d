import { closestOnSegment } from '../geometry/polyline.js';

const JOIN = 1; // metres between two road ends that count as meeting

/** Join a cell's loose road pieces [x, z, u, v, width] back into lines that can be followed. */
export function joinRoads(pieces) {
  const paths = [];
  let last = null;
  for (const [x, z, u, v, width] of pieces) {
    const end = last?.points.at(-1);
    if (end && end[0] === x && end[1] === z && last.half === width / 2) last.points.push([u, v]);
    else paths.push(last = { points: [[x, z], [u, v]], half: width / 2 });
  }
  return paths;
}

function boxed(paths) {
  const box = { paths, x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const { points } of paths) {
    for (const [x, z] of points) {
      box.x0 = Math.min(box.x0, x);
      box.x1 = Math.max(box.x1, x);
      box.z0 = Math.min(box.z0, z);
      box.z1 = Math.max(box.z1, z);
    }
  }
  return box;
}

const LOOK_AGAIN = 25; // metres moved before the list of roads around you is made afresh

export function createRoadPaths(fixedPaths, random = Math.random) {
  const fixed = boxed(fixedPaths);
  const known = new WeakMap();
  let areas = [fixed];
  let around = null;
  const near = (x, z, reach) => areas.filter((area) => x > area.x0 - reach && x < area.x1 + reach && z > area.z0 - reach && z < area.z1 + reach);

  return {
    /** Metres from a point to the nearest road's edge, negative on the road. */
    clearance(x, z) {
      let least = Infinity;
      for (const { paths } of near(x, z, 10)) {
        for (const { points, half } of paths) {
          for (let i = 1; i < points.length; i++) least = Math.min(least, closestOnSegment(x, z, points[i - 1], points[i]).distance - half);
        }
      }
      return least;
    },
    setRoads(cells) {
      around = null;
      areas = [fixed, ...cells.map((pieces) => {
        if (!known.has(pieces)) known.set(pieces, boxed(joinRoads(pieces)));
        return known.get(pieces);
      })];
    },
    /** A stretch of road within reach that `suits`, or null if there is none. */
    pick(x, z, reach, suits = () => true) {
      if (!around || around.reach !== reach || Math.hypot(around.x - x, around.z - z) > LOOK_AGAIN) {
        around = { x, z, reach, stretches: [] };
        for (const { paths } of near(x, z, reach)) {
          for (const path of paths) {
            for (let i = 0; i < path.points.length - 1; i++) {
              const [[ax, az], [bx, bz]] = [path.points[i], path.points[i + 1]];
              const [dx, dz] = [bx - ax, bz - az];
              const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
              if (Math.hypot(ax + dx * t - x, az + dz * t - z) < reach) around.stretches.push({ path, i, length: Math.hypot(dx, dz) });
            }
          }
        }
      }
      const found = around.stretches[Math.floor(random() * around.stretches.length)];
      return found && suits(found.path) ? { path: found.path, i: found.i, along: random() * found.length } : null;
    },
    /** Another road that starts or stops where this one ran out, and which way to follow it. */
    onward([x, z], from, suits = () => true) {
      const found = [];
      for (const { paths } of near(x, z, JOIN)) {
        for (const path of paths) {
          if (path === from || !suits(path)) continue;
          const [first, last] = [path.points[0], path.points.at(-1)];
          if (Math.hypot(first[0] - x, first[1] - z) < JOIN) found.push({ path, i: 0, dir: 1 });
          else if (Math.hypot(last[0] - x, last[1] - z) < JOIN) found.push({ path, i: path.points.length - 2, dir: -1 });
        }
      }
      return found.length ? found[Math.floor(random() * found.length)] : null;
    },
  };
}

/** Move `metres` along; returns the point and direction, turning onto a joining road or back at a dead end. */
export function follow(traveller, metres, paths, suits) {
  traveller.along += metres;
  for (let guard = 0; guard < 20; guard++) {
    const { points } = traveller.path;
    const [from, to] = traveller.dir > 0 ? [points[traveller.i], points[traveller.i + 1]] : [points[traveller.i + 1], points[traveller.i]];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (traveller.along < length) {
      const [dx, dz] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
      return { x: from[0] + dx * traveller.along, z: from[1] + dz * traveller.along, dx, dz };
    }
    traveller.along -= length;
    const next = traveller.i + traveller.dir;
    if (next >= 0 && next < points.length - 1) traveller.i = next;
    else Object.assign(traveller, paths.onward(to, traveller.path, suits) ?? { dir: -traveller.dir });
  }
  traveller.along = 0;
  return null;
}

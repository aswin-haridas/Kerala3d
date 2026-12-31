import DAMS from './dams.json' with { type: 'json' };
import lakes from './lakes.json' with { type: 'json' };
import { closestOnLine } from '../geometry/polyline.js';

export { DAMS };

const boxOf = (points, margin) => {
  const [xs, zs] = [0, 1].map((axis) => points.map((point) => point[axis]));
  return [Math.min(...xs) - margin, Math.max(...xs) + margin, Math.min(...zs) - margin, Math.max(...zs) + margin];
};
const inBox = (x, z, [x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1;
const pairs = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]);

/** Every lake behind a dam: its water level, its shores first and then its islands, and the box around it. */
export const LAKES = lakes.map(({ level, shores, rings }) => {
  const outlines = rings.map(pairs);
  return { level, shores: outlines.slice(0, shores), islands: outlines.slice(shores), rings, box: boxOf(outlines.flat(), 0) };
});

const holds = ({ rings }, x, z) => {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      if ((ring[i + 1] > z) !== (ring[j + 1] > z) && x < ((ring[j] - ring[i]) * (z - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) inside = !inside;
    }
  }
  return inside;
};
export const lakeAt = (x, z) => LAKES.find((lake) => inBox(x, z, lake.box) && holds(lake, x, z));

export const CREST_WIDTH = { arch: 7.6, gravity: 7.4, masonry: 6.4, earth: 8.4, barrage: 7.4 };
const CLEARING = 60;
const boxes = DAMS.map(({ crest }) => boxOf(crest, CLEARING));

/** The height of a dam's crest where one stands, or null. */
export function crestAt(x, z) {
  for (let i = 0; i < DAMS.length; i++) {
    if (!inBox(x, z, boxes[i])) continue;
    const { crest, kind, top } = DAMS[i];
    if (closestOnLine(x, z, crest).distance < CREST_WIDTH[kind] / 2 + 0.4) return top;
  }
  return null;
}

/** Whether nothing should grow or be built here, on a lake or against a dam. */
export const isDammed = (x, z) => Boolean(lakeAt(x, z))
  || DAMS.some(({ crest }, i) => inBox(x, z, boxes[i]) && closestOnLine(x, z, crest).distance < CLEARING);

export const DAM_STARTS = Object.fromEntries(DAMS.filter(({ start }) => start).map(({ name, start }) => [name, start]));

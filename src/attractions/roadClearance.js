import { clearOutline, footprintArea, isOnRoad, roadsAround, roadsNear } from '../world/keralaDetail.js';

const NOT_DRAWN = /^(footway|path|pedestrian|steps|cycleway)$/;
const SHOULDERS = 1; // mapped widths run past the drawn tarmac
const PAVEMENT = 0.4;
const SMALLEST = 9;

/** The drivable pieces of mapped highways as [x, z, u, v, width], leaving out the ones that `hidden(x, z)` covers. */
export function roadPieces(highways, hidden = () => false) {
  return highways.filter(({ kind }) => !NOT_DRAWN.test(kind))
    .flatMap(({ pts, width }) => pts.slice(1).map((to, i) => [...pts[i], ...to, width - SHOULDERS]))
    .filter(([x, z, u, v]) => (x !== u || z !== v) && !hidden((x + u) / 2, (z + v) / 2));
}

/** Keeps the hand-built places off their roads. Roads and outlines share one frame. */
export function createRoadClearance(roads) {
  const near = roadsNear(roads);
  return {
    blocked: (ring) => roadsAround([ring], near).some((road) => isOnRoad([ring], road, PAVEMENT)),
    /** The outline cut back to the roadside, with its courtyards, or null when hardly anything of it is left. */
    trim(ring, holes = []) {
      const rings = clearOutline([ring, ...holes], near);
      return rings.length && footprintArea(rings) >= SMALLEST ? rings : null;
    },
  };
}

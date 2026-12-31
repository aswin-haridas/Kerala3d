import flats from './flats.json' with { type: 'json' };
import squares from './hills.json' with { type: 'json' };

/** Real heights are kept in squares this many metres wide. */
export const SQUARE = 12800;
const HIGH_CELL = 800;
const CELLS = SQUARE / HIGH_CELL;

export const squareAt = (x, z) => `${Math.floor(x / SQUARE)}_${Math.floor(z / SQUARE)}`;
export const hasHeights = (name) => Object.hasOwn(squares, name);

/** The hand-built places, such as Kochi and the airport, which stand on ground of their own. */
export const FLATS = flats;
export const inFlats = (x, z, margin = 0) => FLATS.some(({ x0, x1, z0, z1 }) => (
  x > x0 - margin && x < x1 + margin && z > z0 - margin && z < z1 + margin
));

/** Whether the ground here follows the surveyed heights. */
export const onHills = (x, z) => !inFlats(x, z) && hasHeights(squareAt(x, z));

function isHigh(x, z) {
  const bits = squares[squareAt(x, z)];
  if (!bits) return false;
  const [column, row] = [x, z].map((n) => Math.floor((n - Math.floor(n / SQUARE) * SQUARE) / HIGH_CELL));
  const bit = row * CELLS + column;
  return Boolean((parseInt(bits[bits.length - 1 - (bit >> 2)], 16) >> (bit & 3)) & 1);
}

/** Steep or high country, where the car drives on its suspension and forest grows. */
export const inMountains = (x, z, margin = 0) => !inFlats(x, z) && (isHigh(x, z)
  || (margin > 0 && [-margin, margin].some((dx) => [-margin, margin].some((dz) => isHigh(x + dx, z + dz)))));

/** The high ranges around Munnar, where no houses or palms are invented. */
export const inHighRanges = (x, z, margin = 0) => x > 75000 - margin && x < 102000 + margin && z > -12500 - margin && z < 8500 + margin;

/** Around the Kolukkumalai tea estate even the mapped lanes are unpaved jeep tracks. */
export const TRACKS = { x: 96473, z: 481, radius: 5000 };

export const onTracks = (x, z) => Math.hypot(x - TRACKS.x, z - TRACKS.z) < TRACKS.radius;

/** Trekkers' basecamp, on the most level ground close to the Kolukkumalai jump point. */
export const CAMP = { x: 96574, z: 1064, radius: 19 };
export const inCamp = (x, z, margin = 0) => Math.hypot(x - CAMP.x, z - CAMP.z) < CAMP.radius + margin;

/** Jump points: x, z, heading. */
export const MOUNTAIN_STARTS = {
  Kolukkumalai: [96626, 1035.9, -0.78996],
  'Munnar Basecamp': [96595.1, 1052.6, -0.17],
  Munnar: [78820.5, -1079.4, 2.83923],
};

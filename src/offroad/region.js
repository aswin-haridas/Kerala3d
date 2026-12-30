/** The Munnar high ranges: the part of the statewide map that has real mountain heights. */
export const REGION = { x0: 75000, z0: -12500, step: 50, columns: 541, rows: 421, edge: 3500 };
const X1 = REGION.x0 + (REGION.columns - 1) * REGION.step;
const Z1 = REGION.z0 + (REGION.rows - 1) * REGION.step;

export const inMountains = (x, z, margin = 0) => (
  x > REGION.x0 - margin && x < X1 + margin && z > REGION.z0 - margin && z < Z1 + margin
);

/** Around the Kolukkumalai tea estate even the mapped lanes are unpaved jeep tracks. */
export const TRACKS = { x: 96473, z: 481, radius: 5000 };

export const onTracks = (x, z) => inMountains(x, z) && Math.hypot(x - TRACKS.x, z - TRACKS.z) < TRACKS.radius;

/** Trekkers' basecamp, on the most level ground close to the Kolukkumalai jump point. */
export const CAMP = { x: 96574, z: 1064, radius: 19 };
export const inCamp = (x, z, margin = 0) => Math.hypot(x - CAMP.x, z - CAMP.z) < CAMP.radius + margin;

/** Jump points: x, z, heading. */
export const MOUNTAIN_STARTS = {
  Kolukkumalai: [96626, 1035.9, -0.78996],
  'Munnar Basecamp': [96595.1, 1052.6, -1.07556],
  Munnar: [78820.5, -1079.4, 2.83923],
};

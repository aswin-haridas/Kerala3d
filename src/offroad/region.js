/** The Munnar high ranges: the part of the statewide map that has real mountain heights. */
export const REGION = { x0: 75000, z0: -12500, step: 50, columns: 541, rows: 421, edge: 3500 };
const X1 = REGION.x0 + (REGION.columns - 1) * REGION.step;
const Z1 = REGION.z0 + (REGION.rows - 1) * REGION.step;

export const inMountains = (x, z, margin = 0) => (
  x > REGION.x0 - margin && x < X1 + margin && z > REGION.z0 - margin && z < Z1 + margin
);

/** Around the Kolukkumalai tea estate even the mapped lanes are unpaved jeep tracks. */
export const TRACKS = { x: 96473, z: 481, radius: 5000 };

/** Jump points: x, z, heading. Both sit on mapped roads. */
export const MOUNTAIN_STARTS = {
  Kolukkumalai: [96626, 1035.9, 2.35163],
  Munnar: [78820.5, -1079.4, 2.83923],
};

const OUTLINES = [{"kind":"hall","building":"yes","points":[[6.1,-71.5],[89.0,-73.0],[90.8,-16.1],[83.7,-16.0],[83.7,-13.8],[81.4,-13.8],[81.4,-39.2],[75.4,-39.0],[74.8,-62.1],[2.8,-61.0],[2.7,-65.2],[6.2,-65.2],[6.1,-71.5]]},{"kind":"hall","building":"wall","points":[[-7.4,77.8],[-73.2,78.6],[-74.0,12.9],[-71.7,76.8],[-7.4,76.0],[-7.4,77.8]]},{"kind":"hall","building":"wall","points":[[5.3,77.7],[89.6,76.7],[89.5,74.8],[5.3,75.9],[5.3,77.7]]},{"kind":"hall","building":"yes","points":[[-4.9,-64.2],[-73.4,-63.4],[-73.5,-70.3],[-6.7,-71.1],[-4.9,-64.2]]},{"kind":"hall","building":"wall","points":[[-72.7,-5.4],[-73.5,-70.3],[-75.0,-70.2],[-72.7,-5.4]]},{"kind":"hall","building":"yes","historic":"castle","name":"Sree Padmam Palace","points":[[-42.4,-85.9],[-10.3,-86.3],[-11.0,-133.3],[-43.0,-132.9],[-42.8,-117.2],[-28.2,-117.4],[-28.0,-100.6],[-42.6,-100.4],[-42.4,-85.9]]},{"kind":"hall","building":"yes","points":[[87.1,18.5],[88.5,74.0],[95.0,74.5],[93.8,18.4],[87.1,18.5]]},{"kind":"hall","building":"yes","points":[[-14.4,76.1],[-14.5,66.6],[-66.4,67.2],[-66.3,76.7],[-14.4,76.1]]},{"kind":"hall","building":"yes","points":[[48.1,-49.8],[4.7,-49.3],[4.6,-60.1],[48.0,-60.7],[48.1,-49.8]]},{"kind":"hall","building":"roof","points":[[97.8,-7.5],[134.8,-7.9],[135.0,13.8],[98.0,14.2],[97.8,-7.5]]},{"kind":"hall","building":"yes","name":"East Gopuram","points":[[97.6,-16.2],[83.7,-16.0],[83.7,-13.8],[78.1,-13.7],[78.6,18.7],[98.2,18.4],[97.6,-16.2]]},{"kind":"hall","building":"roof","points":[[65.3,8.4],[51.1,8.5],[51.3,43.9],[65.7,43.7],[65.3,8.4]]},{"kind":"hall","building":"yes","points":[[75.1,-104.2],[38.1,-104.4],[38.2,-95.9],[75.2,-96.4],[75.1,-104.2]]},{"kind":"hall","building":"roof","points":[[-15.5,-24.0],[11.8,-24.2],[10.9,-32.3],[5.0,-32.2],[5.0,-35.4],[14.9,-38.1],[16.3,-18.3],[12.4,-18.3],[12.1,-21.0],[-15.5,-20.8],[-15.5,-24.0]]},{"kind":"hall","building":"temple","points":[[36.3,36.1],[2.2,36.5],[2.1,28.1],[36.2,27.7],[36.3,36.1]]},{"kind":"hall","building":"yes","name":"Thiruvambadi Sree Krishna Swami Temple","points":[[-36.5,-7.4],[-36.3,-18.8],[-26.5,-18.7],[-26.4,-27.4],[-35.3,-27.5],[-35.2,-35.8],[-45.6,-35.9],[-46.0,-7.6],[-36.5,-7.4]]},{"kind":"hall","building":"yes","points":[[-102.0,-60.6],[-101.8,-36.7],[-90.0,-36.8],[-90.0,-33.3],[-81.9,-33.3],[-82.7,-51.7],[-94.6,-51.7],[-94.7,-60.6],[-102.0,-60.6]]},{"kind":"hall","building":"yes","points":[[-8.7,104.3],[-9.1,84.3],[-25.8,84.6],[-25.4,111.3],[-9.5,111.0],[-8.7,104.3]]}];

const STONE = '#6b5244';
const CAPPING = '#7d6350';
const PLASTER = '#e6ddc6';
const TILED_ROOF = '#7a4632';
const PILLAR = '#8f7a63';
const BRASS = '#b8912f';

function middle(points) {
  const xs = points.map(([x]) => x);
  const zs = points.map(([, z]) => z);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return { x: (left + right) / 2, z: (top + bottom) / 2, radius: (right - left + bottom - top) / 4 };
}

function rampart(kit, points) {
  kit.wall({ points, height: 7, thickness: 4, color: STONE });
  kit.wall({ points, y: 7, height: 1.2, thickness: 1.2, color: CAPPING });
}

function tower(kit, points) {
  const { x, z, radius } = middle(points);
  kit.cylinder({ x, z, radius: radius * 1.15, topRadius: radius * 0.9, height: 11, sides: 8, color: STONE });
  kit.cylinder({ x, z, y: 11, radius: radius * 0.95, height: 1.2, sides: 8, color: CAPPING });
}

function bounds(points) {
  const xs = points.map(([x]) => x);
  const zs = points.map(([, z]) => z);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return { x: (left + right) / 2, z: (top + bottom) / 2, width: right - left, depth: bottom - top };
}

function tiledHip(kit, points, y, color = TILED_ROOF) {
  const { x, z, width, depth } = bounds(points);
  kit.hipRoof({ x, z, y, width: width + 1.5, height: 2.8, depth: depth + 1.5, color });
}

function temple(kit, points) {
  kit.wall({ points, height: 6.5, thickness: 0.8, color: PLASTER });
  tiledHip(kit, points, 6.5);
}

function coveredColonnade(kit, points) {
  const height = 4.5;
  for (let i = 0; i < points.length - 1; i++) {
    const [fromX, fromZ] = points[i];
    const [toX, toZ] = points[i + 1];
    const steps = Math.max(1, Math.round(Math.hypot(toX - fromX, toZ - fromZ) / 4));
    for (let step = 0; step <= steps; step++) {
      const x = fromX + ((toX - fromX) * step) / steps;
      const z = fromZ + ((toZ - fromZ) * step) / steps;
      kit.cylinder({ x, z, radius: 0.35, height, sides: 8, color: PILLAR });
    }
  }
  tiledHip(kit, points, height);
}

function gopuram(kit, points) {
  const { x, z, width, depth } = bounds(points);
  let w = width;
  let d = depth;
  let y = 0;
  for (let tier = 0; tier < 7; tier++) {
    kit.box({ x, y, z, width: w, height: 3.6, depth: d, color: tier % 2 ? STONE : CAPPING });
    y += 3.6;
    w *= 0.86;
    d *= 0.86;
  }
  kit.dome({ x, y, z, radius: Math.min(w, d) * 0.7, height: 2.4, sides: 8, color: BRASS });
}

function hall(kit, { points, building, name }) {
  if (building === 'temple') return temple(kit, points);
  if (building === 'roof') return coveredColonnade(kit, points);
  if (name === 'East Gopuram') return gopuram(kit, points);
  const height = name ? 8 : 4;
  kit.wall({ points, height, thickness: 0.5, color: STONE });
  kit.flat({ points, y: height, color: CAPPING });
}

function ruin(kit, points) {
  kit.wall({ points, height: 1.5, thickness: 0.8, color: STONE });
}

function water(kit, points) {
  kit.wall({ points, height: 1, thickness: 0.6, color: STONE });
  if (points.length > 3) kit.flat({ points, y: 0.1, color: '#31606a' });
}

function garden(kit, points) {
  if (points.length > 3) kit.flat({ points, y: 0.04, color: '#5f7a3a' });
}

const PARTS = { rampart, tower, hall, ruin, water, garden };

export function build(kit) {
  OUTLINES.forEach((item) => PARTS[item.kind](kit, item));
}

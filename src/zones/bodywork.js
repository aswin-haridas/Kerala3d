import * as THREE from 'three';

const ROWS = 40;
const RING = 32;

const bend = (value, squareness) => Math.sign(value) * Math.abs(value) ** (2 / squareness);

export function moulded(stations, { squareness = 4, lean = 0 } = {}) {
  const shape = new THREE.CubicInterpolant(stations.map(([z]) => z), stations.flatMap(([, ...rest]) => rest), 3);
  const [first, last] = [stations[0][0], stations.at(-1)[0]];
  const positions = [];
  const ring = (z, spread) => {
    const [bottom, top, halfWidth] = shape.evaluate(z);
    for (let i = 0; i < RING; i++) {
      const angle = ((i + 0.5) / RING) * Math.PI * 2;
      const up = bend(Math.sin(angle), squareness) * spread;
      positions.push(
        bend(Math.cos(angle), squareness) * halfWidth * spread * (1 - (lean * (up + 1)) / 2),
        (bottom + top) / 2 + ((top - bottom) / 2) * up,
        z,
      );
    }
  };
  ring(first, 0.001);
  for (let row = 0; row <= ROWS; row++) ring(first + ((last - first) * row) / ROWS, 1);
  ring(last, 0.001);
  const faces = Array.from({ length: (ROWS + 2) * RING }, (_, i) => {
    const next = i % RING === RING - 1 ? i + 1 - RING : i + 1;
    return [i, next, i + RING, next, next + RING, i + RING];
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  geometry.setIndex(faces.flat());
  geometry.computeVertexNormals();
  return geometry;
}

export function splitFaces(geometry, belongs) {
  const { position } = geometry.attributes;
  const index = [...geometry.index.array];
  const [inside, outside] = [[], []];
  for (let i = 0; i < index.length; i += 6) {
    const face = index.slice(i, i + 6);
    const corners = [face[0], face[1], face[2], face[4]];
    const middle = ['getX', 'getY', 'getZ'].map((axis) => corners.reduce((sum, corner) => sum + position[axis](corner) / 4, 0));
    (belongs(...middle) ? inside : outside).push(...face);
  }
  return [inside, outside].map((faces) => geometry.clone().setIndex(faces));
}

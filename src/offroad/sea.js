import * as THREE from 'three';
import { view } from '../render/viewDistance.js';
import { createWaterMaterial } from '../zones/water.js';
import { heightsReady, landHeight, SEA_LEVEL } from './mountains.js';
import { hasHeights, inFlats, SQUARE } from './region.js';

const STEP = 50;
const CELLS = SQUARE / STEP;
const SEABED = -11.9; // the survey is cut off just below this
const TIDE = 0.05; // metres the waves run up and down the sand

/** Runs of sea along each row of a square: fine near the shore, where the water needs its depth, and long beyond. */
export function seaRuns(depthAt, isSea, cells = CELLS) {
  const runs = [];
  for (let row = 0; row < cells; row++) {
    let open = null;
    for (let column = 0; column <= cells; column++) {
      const depths = column < cells && isSea(column, row) ? [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => depthAt(column + i, row + j)) : [0];
      const deep = Math.min(...depths) >= -SEABED;
      if (open && !deep) {
        runs.push({ row, from: open.from, to: column, depths: open.depths });
        open = null;
      }
      if (deep) open ??= { from: column, depths };
      else if (Math.max(...depths) > 0) runs.push({ row, from: column, to: column + 1, depths });
    }
  }
  return runs;
}

/** The sea off the surveyed coast, meeting the sand where the beach dips under it. */
export function createSea(group, uTime) {
  const material = createWaterMaterial(uTime, { shore: true });
  const shown = new Map();
  const isOpenSea = (column, row) => {
    for (let east = 1; east < 5; east++) if (hasHeights(`${column + east}_${row}`)) return true;
    return false;
  };

  function build(column, row) {
    const surveyed = hasHeights(`${column}_${row}`);
    if (!surveyed && !isOpenSea(column, row)) return null;
    const [x0, z0] = [column * SQUARE, row * SQUARE];
    const runs = surveyed
      ? seaRuns((i, j) => SEA_LEVEL - landHeight(x0 + Math.min(i, CELLS - 0.001) * STEP, z0 + Math.min(j, CELLS - 0.001) * STEP), (i, j) => !inFlats(x0 + (i + 0.5) * STEP, z0 + (j + 0.5) * STEP))
      : [{ row: 0, from: 0, to: CELLS, tall: CELLS, depths: [-SEABED, -SEABED, -SEABED, -SEABED] }];
    if (!runs.length) return null;
    const [positions, depth, index] = [[], [], []];
    for (const { row: j, from, to, tall = 1, depths } of runs) {
      const first = positions.length / 3;
      for (const z of [j, j + tall]) for (const x of [from, to]) positions.push(x * STEP, 0, z * STEP);
      depth.push(...depths);
      index.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(index);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => Number(i % 3 === 1)), 3));
    geometry.setAttribute('depth', new THREE.Float32BufferAttribute(depth, 1));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x0, SEA_LEVEL, z0);
    group.add(mesh);
    return mesh;
  }

  return {
    update(x, z) {
      const wanted = new Set();
      for (let column = Math.floor((x - view.far) / SQUARE); column <= (x + view.far) / SQUARE; column++) {
        for (let row = Math.floor((z - view.far) / SQUARE); row <= (z + view.far) / SQUARE; row++) {
          const key = `${column}_${row}`;
          wanted.add(key);
          if (!shown.has(key) && heightsReady((column + 0.5) * SQUARE, (row + 0.5) * SQUARE)) shown.set(key, build(column, row));
        }
      }
      for (const [key, mesh] of shown) {
        if (mesh) mesh.position.y = SEA_LEVEL + TIDE * Math.sin(uTime.value * 0.7);
        if (wanted.has(key)) continue;
        if (mesh) {
          group.remove(mesh);
          mesh.geometry.dispose();
        }
        shown.delete(key);
      }
    },
  };
}

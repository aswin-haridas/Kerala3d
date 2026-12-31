import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { barkShade, canopyGeometry, fruit, taperedLimb } from './geometry.js';

const MANGO_LOBES = [
  [0, 5.8, 0, 2.9], [2.5, 4.8, 0.65, 2.3], [-2.35, 4.9, 0.95, 2.3],
  [0.55, 4.7, -2.45, 2.3], [-0.45, 4.5, 2.55, 2.2], [1.6, 5.5, -1.4, 1.95],
];

const MANGOES = [
  [2.9, 3.25, 1.3], [-2.8, 3.35, 1.7], [1.2, 3.05, -3.05], [-0.8, 2.95, 3.2],
  [3.3, 3.55, -0.35], [-3.2, 3.5, -0.4], [0.95, 3.05, 3.1], [-1.45, 3.25, -2.8],
  [2.45, 3.1, 1.85], [-2.15, 3.15, 2.25], [1.8, 3.35, -2.45], [-0.3, 3.15, 3.55],
];
const mangoTrunk = () => mergeGeometries([
  taperedLimb([[0, -0.25, 0], [0.08, 1.1, 0.02], [-0.02, 2.5, 0], [0, 4.8, 0]], (t) => 0.44 - t * 0.25, 8, 8, { buttress: 0.55, colorAt: barkShade(0x594c3f) }),
  taperedLimb([[0, 1.85, 0], [1.1, 3.1, 0.32], [2.45, 4.6, 0.65]], (t) => 0.22 - t * 0.14, 6, 5, { colorAt: barkShade(0x54473b) }),
  taperedLimb([[0, 2.0, 0], [-1.05, 3.25, 0.42], [-2.3, 4.7, 0.92]], (t) => 0.21 - t * 0.13, 6, 5, { colorAt: barkShade(0x54473b) }),
  taperedLimb([[0, 2.15, 0], [0.22, 3.25, -1.05], [0.55, 4.5, -2.35]], (t) => 0.19 - t * 0.12, 6, 5, { colorAt: barkShade(0x504338) }),
  taperedLimb([[0, 2.35, 0], [-0.25, 3.3, 1.15], [-0.45, 4.35, 2.35]], (t) => 0.17 - t * 0.11, 5, 5, { colorAt: barkShade(0x504338) }),
  taperedLimb([[1.1, 3.1, 0.32], [1.45, 4.2, -0.65], [1.65, 5.1, -1.4]], (t) => 0.12 - t * 0.08, 4, 4, { colorAt: barkShade(0x4c4036) }),
  ...MANGOES.map(([x, y, z], i) => fruit(x, y, z, 0.075, 0.115, i % 3 === 0 ? 0xd2a43a : i % 3 === 1 ? 0xb5a638 : 0xc97b32, 5, 3)),
]);

export function mangoTree(canopy, paintedBark) {
  return {
    near: [[canopyGeometry(MANGO_LOBES, 11, { flushChance: 0.16, core: 0.26, top: 1.16, seed: 503 }), canopy, true], [mangoTrunk(), paintedBark, false]],
    far: [],
    tints: [0x587a38, 0x68863e, 0x506f34, 0x7d8a42, 0x8e8344],
    farForm: 'tree',
    farTint: 0.34,
    farSpread: [1.3, 0.74],
  };
}

import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { barkShade, canopyGeometry, fruit, taperedLimb } from './geometry.js';

const JACKFRUIT_LOBES = [
  [0, 9.9, 0, 1.85], [0.55, 8.3, 0.45, 2.2], [-0.65, 6.9, -0.35, 2.35],
  [0.55, 5.4, 0.65, 2.2], [-0.4, 4.4, -0.7, 1.8], [0.1, 7.4, 0.9, 1.8],
];

const JACKFRUITS = [
  [0.4, 1.65, 0.1, 0.21, 0.36, 0x8b9438],
  [-0.36, 2.25, 0.22, 0.19, 0.33, 0x9aa042],
  [0.12, 2.88, 0.42, 0.22, 0.37, 0x7e8a34],
  [-0.12, 1.28, -0.38, 0.18, 0.3, 0x8f9440],
  [0.36, 3.25, -0.22, 0.19, 0.32, 0x989a3e],
  [-0.28, 3.9, 0.24, 0.16, 0.28, 0x86903a],
  [0.24, 4.45, 0.35, 0.15, 0.26, 0x7b8836],
  [-0.34, 4.85, -0.24, 0.17, 0.29, 0x93983e],
];
const jackfruitTrunk = () => mergeGeometries([
  taperedLimb([[0, -0.25, 0], [0.05, 2.5, 0.04], [-0.02, 5.2, 0.02], [0, 8.9, 0]], (t) => 0.33 - t * 0.2, 10, 7, { buttress: 0.42, colorAt: barkShade(0x6d5c4a) }),
  taperedLimb([[0, 4.6, 0], [0.55, 6.2, 0.42], [0.65, 7.6, 0.55]], (t) => 0.14 - t * 0.09, 5, 5, { colorAt: barkShade(0x655544) }),
  taperedLimb([[0, 4.1, 0], [-0.45, 5.5, -0.32], [-0.6, 6.8, -0.38]], (t) => 0.13 - t * 0.08, 5, 5, { colorAt: barkShade(0x655544) }),
  taperedLimb([[0, 3.4, 0], [0.22, 4.4, 0.48], [0.4, 5.1, 0.72]], (t) => 0.1 - t * 0.06, 4, 4, { colorAt: barkShade(0x5f5040) }),
  ...JACKFRUITS.map(([x, y, z, r, l, c]) => fruit(x, y, z, r, l, c)),
]);

export function jackfruitTree(canopy, paintedBark) {
  return {
    near: [[canopyGeometry(JACKFRUIT_LOBES, 10, { core: 0.25, top: 1.14, seed: 713 }), canopy, true], [jackfruitTrunk(), paintedBark, false]],
    far: [],
    tints: [0x658740, 0x5c7d39, 0x739148, 0x587634],
    farForm: 'tree',
    farTint: 0.34,
    farSpread: [0.74, 1.08],
  };
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { barkShade, canopyGeometry, paintVertices, paintVerticalAO, taperedLimb } from './geometry.js';

const SHADE_LOBES = [
  [0, 7.9, 0, 3.0], [2.1, 6.8, 0.8, 2.3], [-1.9, 7.1, 1.1, 2.4],
  [0.4, 6.6, -2.0, 2.3], [-0.8, 5.7, 2.0, 1.9], [1.2, 7.7, -1.3, 2.0], [-1.3, 6.2, -1.2, 1.9],
];

const treeTrunk = () => mergeGeometries([
  taperedLimb([[0, -0.25, 0], [0.1, 2.2, 0.04], [0.05, 4.9, 0], [0, 7.2, 0]], (t) => 0.34 - t * 0.2, 9, 8, { buttress: 0.48, colorAt: barkShade(0xd8cfc4) }),
  taperedLimb([[0.06, 3.3, 0], [1.05, 4.9, 0.42], [2.1, 6.5, 0.78]], (t) => 0.17 - t * 0.11, 6, 5, { colorAt: barkShade(0xd2c8bc) }),
  taperedLimb([[0.06, 3.7, 0], [-0.95, 5.2, 0.55], [-1.9, 6.8, 1.05]], (t) => 0.16 - t * 0.1, 6, 5, { colorAt: barkShade(0xd2c8bc) }),
  taperedLimb([[0.04, 4.0, -0.04], [0.25, 5.4, -1.05], [0.45, 6.5, -1.95]], (t) => 0.14 - t * 0.09, 5, 5, { colorAt: barkShade(0xc8beb2) }),
  taperedLimb([[0.02, 4.6, 0.05], [-0.45, 5.3, 1.0], [-0.85, 5.8, 1.85]], (t) => 0.11 - t * 0.07, 4, 4, { colorAt: barkShade(0xc8beb2) }),
  taperedLimb([[1.05, 4.9, 0.42], [1.2, 6.3, -0.5], [1.25, 7.4, -1.25]], (t) => 0.09 - t * 0.06, 4, 4, { colorAt: barkShade(0xc4bab0) }),
]);

const farCanopy = () => mergeGeometries([
  paintVerticalAO(new THREE.IcosahedronGeometry(3.15, 1).scale(1.06, 0.76, 1.06).translate(0, 7.1, 0), 4.8, 9.6, 0x768268, 0xffffff),
  paintVerticalAO(new THREE.IcosahedronGeometry(2.25, 0).scale(1, 0.78, 1).translate(2.0, 6.2, 0.85), 4.2, 8.2, 0x6e7b62, 0xf2f4e8),
  paintVerticalAO(new THREE.IcosahedronGeometry(2.3, 0).scale(1, 0.8, 1).translate(-1.8, 6.4, -0.8), 4.2, 8.4, 0x6e7b62, 0xf2f4e8),
  paintVerticalAO(new THREE.IcosahedronGeometry(1.9, 0).scale(1, 0.74, 1).translate(0.1, 6.1, 1.9), 4.4, 7.8, 0x6c7a60, 0xeaece0),
  paintVertices(new THREE.CylinderGeometry(0.16, 0.3, 6, 5, 1, true).translate(0, 3, 0).toNonIndexed(), 0x8a6a52),
]);

export function shadeTree(canopy, bark, solid) {
  return {
    near: [[canopyGeometry(SHADE_LOBES, 11, { core: 0.26, top: 1.16 }), canopy, true], [treeTrunk(), bark, false]],
    far: [[farCanopy(), solid, true]],
    tints: [0xa3b360, 0x869e50, 0xb2b964, 0x76904c, 0x9ea856, 0x698246, 0x8fa356],
    farTint: 0.36,
    farSpread: [1, 1],
  };
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from '../../geometry/shapes.js';
import { fruit, paintVertices, paintVerticalAO, taperedLimb } from './geometry.js';

export const PALM_TOP = [1.15, 11.6, 0.28];

const palmBarkShade = () => {
  const ridge = new THREE.Color(0x9b8e7d);
  const groove = new THREE.Color(0x6e6253);
  const moss = new THREE.Color(0x555c40);
  return (out, t, _angle, i) => {
    const band = (i % 2 === 0) ? 0.94 : 1.07;
    out.copy(i % 2 === 0 ? groove : ridge).multiplyScalar(band);
    if (t < 0.16) out.lerp(moss, (1 - t / 0.16) * 0.55);
  };
};

const palmTrunk = () => mergeGeometries([
  // Curved, flared, ringed coconut palm bole.
  taperedLimb(
    [[0, -0.25, 0], [0.16, 3.6, 0.04], [0.68, 7.8, 0.16], PALM_TOP],
    (t) => {
      const bole = Math.pow(Math.max(0, 1 - t / 0.14), 2.0) * 0.14;
      const ring = Math.sin(t * Math.PI * 30) * 0.008;
      return 0.2 - t * 0.075 + bole + ring;
    },
    16, 7, { colorAt: palmBarkShade() },
  ),
  // Smooth greenish-olive crownshaft wrapping the heart of the palm.
  taperedLimb(
    [[PALM_TOP[0] - 0.04, PALM_TOP[1] - 0.55, PALM_TOP[2] - 0.01], [PALM_TOP[0], PALM_TOP[1] + 0.18, PALM_TOP[2]]],
    (t) => 0.145 + (1 - t) * 0.035,
    3, 7, { colorAt: (out, t) => out.set(t < 0.35 ? 0x625a3c : 0x6f843a) },
  ),
  // Hanging cluster of green, olive, and golden king coconuts.
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => {
    const a = i * 0.63 + (i > 5 ? 0.3 : 0);
    const r = 0.26 + (i % 3) * 0.065;
    const dy = -0.28 - (i % 3) * 0.16;
    const color = i % 4 === 0 ? 0xc89a38 : i % 4 === 1 ? 0x6d8e36 : i % 4 === 2 ? 0x899a3c : 0x9ea03e;
    return fruit(PALM_TOP[0] + Math.cos(a) * r, PALM_TOP[1] + dy, PALM_TOP[2] + Math.sin(a) * r, 0.145, 0.19, color, 5, 3);
  }),
]);

function buildFrond({ width, length, lift, droop, roll, yaw, color }) {
  const frond = new THREE.PlaneGeometry(width, length, 2, 5).translate(0, length / 2, 0);
  const { position } = frond.attributes;
  for (let v = 0; v < position.count; v++) {
    const t = position.getY(v) / length;
    const x = position.getX(v);
    const angle = lift - t * droop;
    const arcY = Math.sin((lift + angle) * 0.5) * t * length;
    const arcZ = Math.cos((lift + angle) * 0.5) * t * length;
    // Authentic V-channel fold along the central midrib.
    const fold = Math.abs(x) * (0.42 + t * 0.18);
    position.setXYZ(v, x, arcY - fold, arcZ);
  }
  frond.rotateZ(roll);
  frond.computeVertexNormals();
  const { normal } = frond.attributes;
  for (let v = 0; v < normal.count; v++) normal.setY(v, Math.abs(normal.getY(v)) + 0.45);
  frond.rotateY(yaw).translate(...PALM_TOP);
  const tint = new THREE.Color(color);
  const shades = new Float32Array(position.count * 3);
  for (let v = 0; v < position.count; v++) {
    const dist = Math.hypot(position.getX(v) - PALM_TOP[0], position.getZ(v) - PALM_TOP[2]) / length;
    const shade = 0.85 + Math.sin(Math.min(1, dist) * Math.PI * 0.8) * 0.25;
    shades[v * 3] = tint.r * shade;
    shades[v * 3 + 1] = tint.g * shade;
    shades[v * 3 + 2] = tint.b * shade;
  }
  frond.setAttribute('color', new THREE.BufferAttribute(shades, 3));
  return frond;
}

function palmCrown() {
  const random = createRandom(419);
  const fronds = [];
  // 15 lush green fronds across 3 natural phyllotaxis tiers.
  for (let i = 0; i < 15; i++) {
    const tier = i < 4 ? 0 : i < 10 ? 1 : 2;
    const lift = tier === 0 ? 1.28 + random() * 0.15 : tier === 1 ? 0.68 + random() * 0.16 : 0.14 + random() * 0.14;
    const droop = tier === 0 ? 1.05 : tier === 1 ? 1.48 : 1.72;
    const length = tier === 0 ? 4.2 + random() * 0.3 : tier === 1 ? 5.1 + random() * 0.35 : 4.8 + random() * 0.3;
    const color = tier === 0 ? 0xffffff : tier === 1 ? 0xf4f6e2 : 0xdce0a0;
    fronds.push(buildFrond({
      width: 1.38 + (tier === 1 ? 0.16 : 0),
      length,
      lift,
      droop,
      roll: (random() - 0.5) * 0.22,
      yaw: (i * 2.39996 + random() * 0.18) % (Math.PI * 2),
      color,
    }));
  }
  // 4 dry golden-brown hanging skirt fronds beneath the green crown.
  for (let i = 0; i < 4; i++) {
    fronds.push(buildFrond({
      width: 1.12,
      length: 3.4 + random() * 0.4,
      lift: -0.62 - random() * 0.18,
      droop: 0.72,
      roll: (random() - 0.5) * 0.25,
      yaw: i * 1.57 + 0.35 + (random() - 0.5) * 0.35,
      color: i % 2 === 0 ? 0xab8c52 : 0x967948,
    }));
  }
  return mergeGeometries(fronds);
}

const farPalm = () => mergeGeometries([
  ...[0, 1, 2, 3, 4, 5].map((i) => paintVertices(
    new THREE.ConeGeometry(0.56, 4.3, 3).scale(1, 1, 0.55).rotateX(2.02).translate(0, -0.78, 1.85).rotateY(i * 1.0472).translate(...PALM_TOP),
    i % 2 === 0 ? 0xffffff : 0xdfe4c8,
  )),
  paintVerticalAO(
    new THREE.CylinderGeometry(0.12, 0.24, PALM_TOP[1], 5).rotateZ(-0.095).translate(PALM_TOP[0] / 2, PALM_TOP[1] / 2, 0),
    0, PALM_TOP[1], 0x6e6858, 0x9c9278,
  ),
]);

export function coconutPalm(frond, paintedBark, solid) {
  return {
    near: [[palmCrown(), frond, true], [palmTrunk(), paintedBark, false]],
    far: [[farPalm(), solid, true]],
    tints: [0x9aba56, 0x89ab4d, 0xaec262, 0x92b052],
    farTint: 0.36,
    farSpread: [1, 1],
  };
}

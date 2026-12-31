import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { geo, heightAt, HOME, inPocket } from '../world/mapData.js';
import { localFrame } from '../render/batch.js';
import { closestOnLine, frames, insidePolygon, resample } from '../geometry/polyline.js';
import { createRandom, hash } from '../geometry/shapes.js';
import { SPECIES, TILE, tileKey } from '../world/tiles.js';
import { createTexture, normalMapFromCanvas } from './materials.js';
import { lanesInTile, roadClearance } from './roads.js';

const CHUNK = TILE / 3;
const NEAR = 150;
const FAR = 1050;
const WHOLE_FROM = NEAR + CHUNK * Math.SQRT2; // from here on no part of a square is NEAR, so its trees draw in one go
const PALM_TOP = [1.15, 11.6, 0.28];
const BANANA_TOP = 1.92;

function drawLeaf(ctx, x, y, len, wid, angle, r, g, b, veinTone) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
  ctx.beginPath();
  ctx.moveTo(-len * 0.9, 0);
  ctx.quadraticCurveTo(0, -wid * 1.15, len, 0);
  ctx.quadraticCurveTo(0, wid * 1.15, -len * 0.9, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = `rgba(${(r * veinTone) | 0},${(g * veinTone) | 0},${(b * veinTone) | 0},0.45)`;
  ctx.lineWidth = Math.max(0.7, wid * 0.14);
  ctx.beginPath();
  ctx.moveTo(-len * 0.72, 0);
  ctx.lineTo(len * 0.78, 0);
  ctx.stroke();
  ctx.restore();
}

const leafTexture = () => createTexture(512, 512, (ctx, random) => {
  // Subtle branching twigs inside the spray for dimensional depth.
  ctx.lineCap = 'round';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + (random() - 0.5) * 0.2;
    const len = 95 + random() * 115;
    ctx.strokeStyle = `rgba(68,54,36,${0.65 + random() * 0.25})`;
    ctx.lineWidth = 4.5 - random() * 1.8;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * 18, 256 + Math.sin(a) * 18);
    ctx.quadraticCurveTo(
      256 + Math.cos(a + 0.18) * len * 0.55,
      256 + Math.sin(a + 0.18) * len * 0.55,
      256 + Math.cos(a) * len,
      256 + Math.sin(a) * len,
    );
    ctx.stroke();
  }
  // Layered foliage: shadowed core -> mid canopy -> sunlit outer tips.
  const passes = [
    { count: 1600, maxR: 205, pow: 0.72, len: [10, 15], wid: [4.2, 6.2], base: [92, 118, 54], span: 0.36, vein: 0.74 },
    { count: 2400, maxR: 236, pow: 0.62, len: [8.5, 13.5], wid: [3.4, 5.2], base: [134, 162, 74], span: 0.44, vein: 0.8 },
    { count: 1450, maxR: 248, pow: 0.52, len: [6.5, 11], wid: [2.6, 4.4], base: [176, 200, 92], span: 0.42, vein: 1.16 },
  ];
  passes.forEach(({ count, maxR, pow, len, wid, base, span, vein }) => {
    for (let i = 0; i < count; i++) {
      const cluster = (Math.floor(random() * 11) / 11) * Math.PI * 2;
      const angle = cluster + (random() - 0.5) * 0.9;
      const reach = Math.pow(random(), pow) * (maxR - (Math.sin(cluster * 5) * 12));
      const tone = 1 - span * 0.45 + random() * span;
      const warm = (random() - 0.45) * 18;
      drawLeaf(
        ctx,
        256 + Math.cos(angle) * reach,
        256 + Math.sin(angle) * reach,
        len[0] + random() * (len[1] - len[0]),
        wid[0] + random() * (wid[1] - wid[0]),
        angle + (random() - 0.5) * 1.6,
        Math.min(255, Math.max(20, base[0] * tone + warm)),
        Math.min(255, Math.max(28, base[1] * tone + warm * 0.5)),
        Math.min(255, Math.max(16, base[2] * tone - warm * 0.2)),
        vein,
      );
    }
  });
});

const frondTexture = () => createTexture(256, 512, (ctx, random) => {
  // Central tapering rachis (petiole -> golden-green midrib -> slender tip).
  const spine = ctx.createLinearGradient(0, 512, 0, 8);
  spine.addColorStop(0, '#96874a');
  spine.addColorStop(0.28, '#b5b25f');
  spine.addColorStop(0.85, '#c4c26f');
  spine.addColorStop(1, '#a9aa58');
  ctx.fillStyle = spine;
  ctx.beginPath();
  ctx.moveTo(121, 512);
  ctx.lineTo(135, 512);
  ctx.lineTo(130, 12);
  ctx.lineTo(126, 12);
  ctx.closePath();
  ctx.fill();

  // Feathered curved pinnae (leaflets) with airy sunlight gaps.
  for (let y = 14; y < 482; y += 6.5) {
    const t = (y - 14) / 468;
    const tipFade = Math.sin(Math.min(1, t / 0.16) * Math.PI * 0.5);
    const baseFade = t > 0.8 ? Math.max(0.18, (1 - t) / 0.2) : 1;
    const span = 122 * tipFade * baseFade * (0.94 + random() * 0.1);
    [-1, 1].forEach((side) => {
      const tone = 0.68 + random() * 0.44 + (1 - t) * 0.1;
      const dryEdge = random() > 0.9;
      const r = Math.min(255, (dryEdge ? 174 : 138) * tone);
      const g = Math.min(255, (dryEdge ? 168 : 178) * tone);
      const b = Math.min(255, (dryEdge ? 76 : 74) * tone);
      const drop = 34 + (1 - Math.abs(t - 0.45)) * 18 + random() * 14;
      const bendX = 128 + side * span * 0.58;
      const bendY = y + drop * 0.34;
      const tipX = 128 + side * span;
      const tipY = y + drop;
      const halfW = 3.2 * (0.7 + baseFade * 0.3);
      ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
      ctx.beginPath();
      ctx.moveTo(128 + side * 2, y - halfW * 0.8);
      ctx.quadraticCurveTo(bendX, bendY - halfW, tipX, tipY);
      ctx.quadraticCurveTo(bendX, bendY + halfW * 0.9, 128 + side * 2, y + halfW * 0.8);
      ctx.closePath();
      ctx.fill();
      // Faint pale leaflet mid-vein highlight.
      ctx.strokeStyle = `rgba(218,224,132,${0.25 + random() * 0.2})`;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(128 + side * 3, y);
      ctx.quadraticCurveTo(bendX, bendY, tipX * 0.9 + (128 * 0.1), tipY * 0.92 + y * 0.08);
      ctx.stroke();
    });
  }
});

const bananaTexture = () => createTexture(256, 512, (ctx, random) => {
  const blade = ctx.createLinearGradient(0, 0, 256, 0);
  blade.addColorStop(0, '#729934');
  blade.addColorStop(0.24, '#8db544');
  blade.addColorStop(0.47, '#9ec352');
  blade.addColorStop(0.5, '#d5de8a');
  blade.addColorStop(0.53, '#9ec352');
  blade.addColorStop(0.76, '#84ab3c');
  blade.addColorStop(1, '#6d912f');
  ctx.fillStyle = blade;
  ctx.beginPath();
  ctx.moveTo(128, 6);
  ctx.bezierCurveTo(234, 48, 254, 180, 248, 390);
  ctx.quadraticCurveTo(240, 466, 144, 506);
  ctx.lineTo(112, 506);
  ctx.quadraticCurveTo(16, 466, 8, 390);
  ctx.bezierCurveTo(2, 180, 22, 48, 128, 6);
  ctx.closePath();
  ctx.fill();

  // Parallel lateral veins across the broad blade.
  for (let y = 24; y < 486; y += 7) {
    const shade = random() > 0.5 ? 'rgba(218,236,154,0.22)' : 'rgba(54,84,22,0.18)';
    ctx.strokeStyle = shade;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(128, y);
    ctx.quadraticCurveTo(72, y + 6, 8, y + 18);
    ctx.moveTo(128, y);
    ctx.quadraticCurveTo(184, y + 6, 248, y + 18);
    ctx.stroke();
  }

  // Prominent pale yellow-green central midrib.
  const rib = ctx.createLinearGradient(118, 0, 138, 0);
  rib.addColorStop(0, '#96b34d');
  rib.addColorStop(0.5, '#e2e99c');
  rib.addColorStop(1, '#8ca943');
  ctx.fillStyle = rib;
  ctx.beginPath();
  ctx.moveTo(126, 8);
  ctx.lineTo(130, 8);
  ctx.lineTo(138, 512);
  ctx.lineTo(118, 512);
  ctx.closePath();
  ctx.fill();

  // Characteristic tropical wind-torn splits along the leaf margins.
  const splits = Array.from({ length: 11 }, (_, i) => {
    const side = i % 2 === 0 ? -1 : 1;
    const y = 70 + i * 35 + random() * 14;
    const reach = 26 + random() * 76;
    const w = 3.5 + random() * 6.5;
    const tipY = y + 11 + random() * 6;
    return { side, y, reach, w, tipY };
  });
  ctx.strokeStyle = 'rgba(132,114,48,0.52)';
  ctx.lineWidth = 4.2;
  splits.forEach(({ side, y, reach, w, tipY }) => {
    ctx.beginPath();
    ctx.moveTo(128 + side * 128, y - w);
    ctx.lineTo(128 + side * (128 - reach), tipY);
    ctx.lineTo(128 + side * 128, y + w + 2);
    ctx.stroke();
  });
  ctx.globalCompositeOperation = 'destination-out';
  splits.forEach(({ side, y, reach, w, tipY }) => {
    ctx.beginPath();
    ctx.moveTo(128 + side * 128, y - w);
    ctx.lineTo(128 + side * (128 - reach), tipY);
    ctx.lineTo(128 + side * 128, y + w + 2);
    ctx.closePath();
    ctx.fill();
  });
  ctx.globalCompositeOperation = 'source-over';
});

const barkTexture = () => createTexture(256, 256, (ctx, random) => {
  ctx.fillStyle = '#6f6152';
  ctx.fillRect(0, 0, 256, 256);
  // Deep vertical furrows & lighter corky ridges.
  for (let i = 0; i < 190; i++) {
    const x = random() * 256;
    const y = random() * 256;
    const w = 2 + random() * 7;
    const h = 24 + random() * 70;
    const dark = random() > 0.45;
    const tone = dark ? 0.52 + random() * 0.28 : 1.05 + random() * 0.28;
    ctx.fillStyle = `rgb(${(112 * tone) | 0},${(98 * tone) | 0},${(82 * tone) | 0})`;
    ctx.fillRect(x, y, w, h);
    if (y + h > 256) ctx.fillRect(x, y - 256, w, h);
  }
  // Subtle Kerala moss & pale lichen flecks.
  for (let i = 0; i < 55; i++) {
    const x = random() * 256;
    const y = random() * 256;
    const moss = random() > 0.42;
    ctx.fillStyle = moss ? `rgba(74,98,52,${0.2 + random() * 0.22})` : `rgba(164,166,142,${0.18 + random() * 0.2})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 4 + random() * 10, 6 + random() * 16, random() * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
});

function paintVertices(geometry, color) {
  const tint = new THREE.Color(color);
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = tint.r;
    colors[i * 3 + 1] = tint.g;
    colors[i * 3 + 2] = tint.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function paintVerticalAO(geometry, minY, maxY, low, high) {
  const { position } = geometry.attributes;
  const colors = new Float32Array(position.count * 3);
  const c = new THREE.Color();
  const cLow = new THREE.Color(low);
  const cHigh = new THREE.Color(high);
  for (let i = 0; i < position.count; i++) {
    const t = THREE.MathUtils.clamp((position.getY(i) - minY) / Math.max(0.001, maxY - minY), 0, 1);
    c.copy(cLow).lerp(cHigh, t);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

// Parallel-transported tapered tube with optional buttress flare and per-ring vertex shading.
function taperedLimb(points, radiusAt, segments = 8, sides = 6, { buttress = 0, colorAt = null, vScale = 1 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const count = segments + 1;
  const verts = count * (sides + 1);
  const positions = new Float32Array(verts * 3);
  const normals = new Float32Array(verts * 3);
  const uvs = new Float32Array(verts * 2);
  const colors = new Float32Array(verts * 3);
  const indices = [];

  const tangent = new THREE.Vector3();
  const prevTangent = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const center = new THREE.Vector3();
  const radial = new THREE.Vector3();
  const rot = new THREE.Quaternion();
  const tint = new THREE.Color();
  const length = curve.getLength();

  for (let i = 0; i < count; i++) {
    const t = i / segments;
    curve.getPointAt(t, center);
    curve.getTangentAt(t, tangent).normalize();
    if (i === 0) {
      const ref = Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      normal.crossVectors(tangent, ref).normalize();
    } else {
      rot.setFromUnitVectors(prevTangent, tangent);
      normal.applyQuaternion(rot).normalize();
    }
    binormal.crossVectors(tangent, normal).normalize();
    prevTangent.copy(tangent);

    const baseR = radiusAt(t);
    const flare = buttress > 0 ? Math.pow(Math.max(0, 1 - t / 0.24), 2.1) * buttress : 0;

    for (let j = 0; j <= sides; j++) {
      const u = j / sides;
      const angle = u * Math.PI * 2;
      const lobe = flare > 0 ? 1 + flare * (0.55 + 0.45 * Math.cos(angle * 4 + 0.4)) : 1;
      const r = baseR * lobe;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      radial.set(normal.x * ca + binormal.x * sa, normal.y * ca + binormal.y * sa, normal.z * ca + binormal.z * sa);
      const idx = i * (sides + 1) + j;
      positions[idx * 3] = center.x + radial.x * r;
      positions[idx * 3 + 1] = center.y + radial.y * r;
      positions[idx * 3 + 2] = center.z + radial.z * r;
      normals[idx * 3] = radial.x;
      normals[idx * 3 + 1] = radial.y;
      normals[idx * 3 + 2] = radial.z;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = t * length * vScale * 0.45;
      if (colorAt) colorAt(tint, t, angle, i);
      else tint.setRGB(1, 1, 1);
      colors[idx * 3] = tint.r;
      colors[idx * 3 + 1] = tint.g;
      colors[idx * 3 + 2] = tint.b;
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      const b = a + sides + 1;
      const c = a + 1;
      const d = b + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return geometry;
}

const SHADE_LOBES = [
  [0, 7.9, 0, 3.0], [2.1, 6.8, 0.8, 2.3], [-1.9, 7.1, 1.1, 2.4],
  [0.4, 6.6, -2.0, 2.3], [-0.8, 5.7, 2.0, 1.9], [1.2, 7.7, -1.3, 2.0], [-1.3, 6.2, -1.2, 1.9],
];
const JACKFRUIT_LOBES = [
  [0, 9.9, 0, 1.85], [0.55, 8.3, 0.45, 2.2], [-0.65, 6.9, -0.35, 2.35],
  [0.55, 5.4, 0.65, 2.2], [-0.4, 4.4, -0.7, 1.8], [0.1, 7.4, 0.9, 1.8],
];
const SHRUB_LOBES = [
  [0, 1.45, 0, 1.12], [0.78, 0.88, 0.34, 0.92], [-0.72, 0.86, -0.32, 0.94], [0.05, 0.72, 0.68, 0.76],
];
const MANGO_LOBES = [
  [0, 5.8, 0, 2.9], [2.5, 4.8, 0.65, 2.3], [-2.35, 4.9, 0.95, 2.3],
  [0.55, 4.7, -2.45, 2.3], [-0.45, 4.5, 2.55, 2.2], [1.6, 5.5, -1.4, 1.95],
];

function canopyGeometry(lobes, cardsPerLobe, { flushChance = 0, core = 0.4, top = 1.14, seed = 991 } = {}) {
  const random = createRandom(seed);
  const middle = lobes.reduce((sum, l) => sum + l[1], 0) / lobes.length;
  const maxY = Math.max(...lobes.map((l) => l[1] + l[3]));
  const minY = Math.min(...lobes.map((l) => l[1] - l[3]));
  const spanY = Math.max(0.5, maxY - minY);
  const cards = lobes.flatMap(([x, y, z, radius]) => Array.from({ length: cardsPerLobe }, (_, idx) => {
    const isOuter = idx >= Math.floor(cardsPerLobe * 0.32);
    const up = random() * 1.55 - 0.52;
    const angle = random() * Math.PI * 2;
    const flat = Math.sqrt(Math.max(0, 1 - up * up));
    const outward = new THREE.Vector3(Math.cos(angle) * flat, up, Math.sin(angle) * flat);
    const size = radius * (isOuter ? 1.48 : 1.32) * (0.9 + random() * 0.22);
    const card = new THREE.PlaneGeometry(size, size).rotateZ(random() * Math.PI * 2);
    card.lookAt(outward.clone().add(new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(1.65)));
    const dist = radius * (isOuter ? (0.48 + random() * 0.55) : (0.14 + random() * 0.36));
    card.translate(x + outward.x * dist, y + outward.y * dist * 0.85, z + outward.z * dist);
    const flush = isOuter && up > 0.2 && random() < flushChance;
    const { normal, position } = card.attributes;
    const shades = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const px = position.getX(i);
      const py = position.getY(i);
      const pz = position.getZ(i);
      const spread = new THREE.Vector3(px, (py - middle + 1.0) * 1.35, pz).normalize();
      normal.setXYZ(i, spread.x, spread.y, spread.z);
      const h = THREE.MathUtils.clamp((py - minY) / spanY, 0, 1);
      const rCrown = Math.hypot(px - x, py - y, pz - z) / Math.max(0.1, radius * 1.25);
      const ao = THREE.MathUtils.clamp(core + (top - core) * (h * 0.62 + Math.min(1, rCrown) * 0.42), core, top);
      if (flush) {
        shades[i * 3] = ao * 1.22;
        shades[i * 3 + 1] = ao * 0.96;
        shades[i * 3 + 2] = ao * 0.62;
      } else {
        // Slightly cooler deep emerald shadows inside, warmer sunlit lime tips above.
        shades[i * 3] = ao * (0.92 + h * 0.14);
        shades[i * 3 + 1] = ao * (0.98 + h * 0.06);
        shades[i * 3 + 2] = ao * (1.04 - h * 0.16);
      }
    }
    card.setAttribute('color', new THREE.BufferAttribute(shades, 3));
    return card;
  }));
  return mergeGeometries(cards);
}

const barkShade = (base) => {
  const cBase = new THREE.Color(base);
  return (out, t) => {
    const ao = 0.62 + Math.min(1, t * 2.4) * 0.38;
    out.copy(cBase).multiplyScalar(ao);
  };
};

const treeTrunk = () => mergeGeometries([
  taperedLimb([[0, -0.25, 0], [0.1, 2.2, 0.04], [0.05, 4.9, 0], [0, 7.2, 0]], (t) => 0.34 - t * 0.2, 9, 8, { buttress: 0.48, colorAt: barkShade(0xd8cfc4) }),
  taperedLimb([[0.06, 3.3, 0], [1.05, 4.9, 0.42], [2.1, 6.5, 0.78]], (t) => 0.17 - t * 0.11, 6, 5, { colorAt: barkShade(0xd2c8bc) }),
  taperedLimb([[0.06, 3.7, 0], [-0.95, 5.2, 0.55], [-1.9, 6.8, 1.05]], (t) => 0.16 - t * 0.1, 6, 5, { colorAt: barkShade(0xd2c8bc) }),
  taperedLimb([[0.04, 4.0, -0.04], [0.25, 5.4, -1.05], [0.45, 6.5, -1.95]], (t) => 0.14 - t * 0.09, 5, 5, { colorAt: barkShade(0xc8beb2) }),
  taperedLimb([[0.02, 4.6, 0.05], [-0.45, 5.3, 1.0], [-0.85, 5.8, 1.85]], (t) => 0.11 - t * 0.07, 4, 4, { colorAt: barkShade(0xc8beb2) }),
  taperedLimb([[1.05, 4.9, 0.42], [1.2, 6.3, -0.5], [1.25, 7.4, -1.25]], (t) => 0.09 - t * 0.06, 4, 4, { colorAt: barkShade(0xc4bab0) }),
]);

const fruit = (x, y, z, radius, length, color, segW = 5, segH = 3) => paintVertices(
  new THREE.SphereGeometry(radius, segW, segH).scale(1, length / radius, 1).translate(x, y, z), color,
);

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

function bananaStem() {
  const stem = taperedLimb(
    [[0, -0.15, 0], [0.02, 0.85, 0.01], [0, BANANA_TOP, 0]],
    (t) => 0.165 - t * 0.055 + Math.pow(Math.max(0, 1 - t / 0.18), 2) * 0.06,
    6, 7,
    {
      colorAt: (out, t) => {
        if (t < 0.22) out.set(0x7c6a42);
        else if (t < 0.6) out.set(0x7e9448);
        else out.set(0x93a84f);
      },
    },
  );
  // Curved fruiting stalk + green-yellow banana hands + purple-maroon vazhakoombu flower bud.
  const stalk = taperedLimb(
    [[0, BANANA_TOP - 0.05, 0.04], [0, BANANA_TOP + 0.18, 0.32], [0, BANANA_TOP - 0.35, 0.48], [0, BANANA_TOP - 0.85, 0.44]],
    (t) => 0.032 - t * 0.01,
    5, 4, { colorAt: (out) => out.set(0x6e8534) },
  );
  const bunch = [
    fruit(0, BANANA_TOP - 0.28, 0.46, 0.11, 0.09, 0x98ad3c, 5, 3),
    fruit(0, BANANA_TOP - 0.46, 0.48, 0.10, 0.085, 0xb8bd42, 5, 3),
    fruit(0, BANANA_TOP - 0.62, 0.46, 0.085, 0.08, 0xc9be46, 5, 3),
    // Iconic maroon-purple banana flower bud hanging at the tip.
    fruit(0, BANANA_TOP - 0.9, 0.44, 0.068, 0.145, 0x6b283c, 5, 3),
  ];
  return mergeGeometries([stem, stalk, ...bunch]);
}

function bananaLeaves() {
  const specs = [
    // Two fresh upright unfurled inner leaves.
    { len: 2.05, w: 0.56, lift: 1.08, droop: 0.55, yaw: 0.2, tint: 0xd9ec82 },
    { len: 2.2, w: 0.64, lift: 0.92, droop: 0.82, yaw: 2.6, tint: 0xcbe26e },
    // Four wide spreading mid-tier blades.
    { len: 2.7, w: 0.84, lift: 0.52, droop: 1.15, yaw: 1.15, tint: 0xffffff },
    { len: 2.6, w: 0.82, lift: 0.44, droop: 1.24, yaw: 3.7, tint: 0xf4f8df },
    { len: 2.8, w: 0.86, lift: 0.36, droop: 1.32, yaw: 4.95, tint: 0xecf3d4 },
    { len: 2.55, w: 0.8, lift: 0.3, droop: 1.38, yaw: 5.95, tint: 0xf0f4da },
    // Two slightly drooping older outer blades.
    { len: 2.4, w: 0.78, lift: 0.08, droop: 1.48, yaw: 1.9, tint: 0xcfd17e },
    { len: 2.35, w: 0.76, lift: -0.02, droop: 1.52, yaw: 4.3, tint: 0xc2c872 },
  ];
  const leaves = specs.map(({ len, w, lift, droop, yaw, tint }) => {
    const leaf = new THREE.PlaneGeometry(w, len, 2, 4).translate(0, len / 2, 0);
    const { position } = leaf.attributes;
    for (let v = 0; v < position.count; v++) {
      const t = position.getY(v) / len;
      const taper = Math.sin(Math.min(1, t * 1.12 + 0.08) * Math.PI) * 0.72 + 0.28;
      const x = position.getX(v) * taper;
      const angle = lift - t * droop;
      const y = BANANA_TOP + Math.sin((lift + angle) * 0.5) * t * len - Math.abs(x) * 0.28;
      const z = 0.08 + Math.cos((lift + angle) * 0.5) * t * len;
      position.setXYZ(v, x, y, z);
    }
    leaf.computeVertexNormals();
    return paintVertices(leaf.rotateY(yaw), tint);
  });
  return mergeGeometries(leaves);
}

export const foliageWind = { value: 1 };

const HIDE_EDGE_ON_CARDS = `
  vec3 cardFacing = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  diffuseColor.a *= smoothstep(0.12, 0.42, abs(dot(cardFacing, normalize(vViewPosition))));
  #include <alphatest_fragment>`;
const MATTE_LEAVES = 'reflectedLight.directSpecular = reflectedLight.indirectSpecular = vec3(0.0);';

function swaying(material, amount, uTime, { mode = 'height', pivot = [0, 0, 0], sss = 0.34 } = {}) {
  const [px, py, pz] = pivot;
  const isCards = mode === 'height';
  const weightExpr = mode === 'radial'
    ? `length(position.xz - vec2(${px.toFixed(2)}, ${pz.toFixed(2)}))`
    : `clamp(position.y - ${py.toFixed(2)}, 0.0, 12.0)`;
  const phaseY = mode === 'radial' ? `length(position.xz - vec2(${px.toFixed(2)}, ${pz.toFixed(2)})) * 0.65` : 'position.y * 0.38';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uWind = foliageWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;\nvarying float vLeafExposure;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float swayDist = ${weightExpr};
        #ifdef USE_INSTANCING
          vec4 root = instanceMatrix[3];
        #else
          vec4 root = modelMatrix[3];
        #endif
        float phase = root.x * 0.13 + root.z * 0.19;
        float gust = sin(uTime * 1.25 + phase + ${phaseY});
        float flutter = sin(uTime * 3.1 + phase * 1.7 + position.x * 1.4 + position.z * 1.1) * 0.22;
        float amp = (gust + flutter) * ${amount.toFixed(4)} * swayDist * uWind;
        transformed.x += amp;
        transformed.z += amp * 0.45;
        transformed.y += sin(uTime * 1.9 + phase + position.x * 0.8) * ${(amount * 0.28).toFixed(4)} * swayDist * uWind;
        vLeafExposure = clamp(swayDist * 0.28, 0.25, 1.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLeafExposure;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if ( NUM_DIR_LIGHTS > 0 )
          float backLit = pow(max(dot(geometryViewDir, -directionalLights[0].direction), 1e-4), 2.5);
          float underside = gl_FrontFacing ? 0.0 : 0.16;
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * (vec3(1.1, 1.12, 0.4) * backLit * vLeafExposure * ${sss.toFixed(2)} + vec3(0.95, 1.08, 0.62) * underside);
        #endif
        ${isCards ? MATTE_LEAVES : ''}`);
    if (isCards) shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', HIDE_EDGE_ON_CARDS);
  };
  material.customProgramCacheKey = () => `sway:${mode}:${amount}:${py}:${sss}`;
  return material;
}

function groundedBarkMaterial(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vBarkY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBarkY = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBarkY;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float rootAO = smoothstep(0.0, 1.25, vBarkY);
        diffuseColor.rgb *= mix(vec3(0.58, 0.64, 0.48), vec3(1.0), rootAO);`);
  };
  material.customProgramCacheKey = () => 'groundedBarkAO';
  return material;
}

export function createSpecies(uTime) {
  const leaf = { alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.82, vertexColors: true };
  const barkMap = barkTexture();
  const barkNormal = normalMapFromCanvas(barkMap.image, 2.2);
  const bark = groundedBarkMaterial(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: barkMap,
    normalMap: barkNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.94,
    vertexColors: true,
  }));
  const canopy = swaying(new THREE.MeshStandardMaterial({ map: leafTexture(), color: new THREE.Color(0.76, 0.72, 0.62), ...leaf }), 0.008, uTime, { mode: 'height', sss: 0.36 });
  const solid = new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true });

  const farCanopy = mergeGeometries([
    paintVerticalAO(new THREE.IcosahedronGeometry(3.15, 1).scale(1.06, 0.76, 1.06).translate(0, 7.1, 0), 4.8, 9.6, 0x768268, 0xffffff),
    paintVerticalAO(new THREE.IcosahedronGeometry(2.25, 0).scale(1, 0.78, 1).translate(2.0, 6.2, 0.85), 4.2, 8.2, 0x6e7b62, 0xf2f4e8),
    paintVerticalAO(new THREE.IcosahedronGeometry(2.3, 0).scale(1, 0.8, 1).translate(-1.8, 6.4, -0.8), 4.2, 8.4, 0x6e7b62, 0xf2f4e8),
    paintVerticalAO(new THREE.IcosahedronGeometry(1.9, 0).scale(1, 0.74, 1).translate(0.1, 6.1, 1.9), 4.4, 7.8, 0x6c7a60, 0xeaece0),
    paintVertices(new THREE.CylinderGeometry(0.16, 0.3, 6, 5, 1, true).translate(0, 3, 0).toNonIndexed(), 0x8a6a52),
  ]);
  const farPalm = mergeGeometries([
    ...[0, 1, 2, 3, 4, 5].map((i) => paintVertices(
      new THREE.ConeGeometry(0.56, 4.3, 3).scale(1, 1, 0.55).rotateX(2.02).translate(0, -0.78, 1.85).rotateY(i * 1.0472).translate(...PALM_TOP),
      i % 2 === 0 ? 0xffffff : 0xdfe4c8,
    )),
    paintVerticalAO(
      new THREE.CylinderGeometry(0.12, 0.24, PALM_TOP[1], 5).rotateZ(-0.095).translate(PALM_TOP[0] / 2, PALM_TOP[1] / 2, 0),
      0, PALM_TOP[1], 0x6e6858, 0x9c9278,
    ),
  ]);

  const frond = swaying(new THREE.MeshStandardMaterial({ map: frondTexture(), color: new THREE.Color(0.76, 0.72, 0.72), ...leaf }), 0.016, uTime, { mode: 'radial', pivot: PALM_TOP, sss: 0.42 });
  const paintedBark = groundedBarkMaterial(new THREE.MeshStandardMaterial({
    map: barkMap, color: new THREE.Color(5.6, 7.2, 9.8), normalMap: barkNormal, vertexColors: true, roughness: 0.92,
  }));
  const banana = swaying(new THREE.MeshStandardMaterial({
    map: bananaTexture(), alphaTest: 0.42, vertexColors: true, roughness: 0.46, side: THREE.DoubleSide,
  }), 0.032, uTime, { mode: 'radial', pivot: [0, BANANA_TOP, 0], sss: 0.52 });
  const bananaStemMat = groundedBarkMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }));

  [bark, canopy, solid, frond, paintedBark, banana, bananaStemMat].forEach((m) => { m.userData.shared = true; });
  return {
    tree: {
      near: [[canopyGeometry(SHADE_LOBES, 11, { core: 0.26, top: 1.16 }), canopy, true], [treeTrunk(), bark, false]],
      far: [[farCanopy, solid, true]],
      tints: [0xa3b360, 0x869e50, 0xb2b964, 0x76904c, 0x9ea856, 0x698246, 0x8fa356],
      farTint: 0.36,
      farSpread: [1, 1],
    },
    jackfruit: {
      near: [[canopyGeometry(JACKFRUIT_LOBES, 10, { core: 0.25, top: 1.14, seed: 713 }), canopy, true], [jackfruitTrunk(), paintedBark, false]],
      far: [],
      tints: [0x658740, 0x5c7d39, 0x739148, 0x587634],
      farForm: 'tree',
      farTint: 0.34,
      farSpread: [0.74, 1.08],
    },
    mango: {
      near: [[canopyGeometry(MANGO_LOBES, 11, { flushChance: 0.16, core: 0.26, top: 1.16, seed: 503 }), canopy, true], [mangoTrunk(), paintedBark, false]],
      far: [],
      tints: [0x587a38, 0x68863e, 0x506f34, 0x7d8a42, 0x8e8344],
      farForm: 'tree',
      farTint: 0.34,
      farSpread: [1.3, 0.74],
    },
    palm: {
      near: [[palmCrown(), frond, true], [palmTrunk(), paintedBark, false]],
      far: [[farPalm, solid, true]],
      tints: [0x9aba56, 0x89ab4d, 0xaec262, 0x92b052],
      farTint: 0.36,
      farSpread: [1, 1],
    },
    shrub: {
      near: [[canopyGeometry(SHRUB_LOBES, 7, { core: 0.44, top: 1.16, seed: 311 }), canopy, true]],
      far: [],
      tints: [0x7c9c46, 0x66883c, 0x90a850, 0x587934, 0x829548],
      farTint: 1,
    },
    banana: {
      near: [[bananaLeaves(), banana, true], [bananaStem(), bananaStemMat, false]],
      far: [],
      tints: [0x6b9432, 0x7ca23c, 0x5d842c],
      farTint: 1,
    },
  };
}

function groupByChunk(plants, formOf, size = CHUNK) {
  const chunks = new Map();
  plants.forEach((plant) => {
    const cx = Math.floor(plant.x / size);
    const cz = Math.floor(plant.z / size);
    const form = formOf(plant.species);
    const key = `${form},${cx},${cz}`;
    if (!chunks.has(key)) chunks.set(key, { form, x: (cx + 0.5) * size, z: (cz + 0.5) * size, plants: [] });
    chunks.get(key).plants.push(plant);
  });
  return [...chunks.values()];
}

const PLAIN = [1, 1];

function palmLean(x, z) {
  return {
    angle: 0.03 + hash(x + 31.7, z + 17.3) * 0.11,
    direction: hash(x - 19.1, z + 43.9) * Math.PI * 2,
  };
}

function palmCrownSize(x, z) {
  return 0.8 + hash(x + 11.3, z - 23.7) * 0.48;
}

function plantMatrix(dummy, plant, species, isFar, part) {
  const { x, z, scale } = plant;
  const [wide, tall] = isFar ? species[plant.species].farSpread : PLAIN;
  const height = scale * tall * (0.82 + hash(z, x) * 0.42);
  let width = scale * wide;
  let leanX = 0;
  let leanZ = 0;
  if (plant.species === 'palm') {
    const lean = palmLean(x, z);
    leanX = lean.angle * Math.cos(lean.direction);
    leanZ = lean.angle * Math.sin(lean.direction);
    if (isFar || part === 0) width = scale * (isFar ? wide : 1) * palmCrownSize(x, z);
  }
  dummy.position.set(x, heightAt(x, z), z);
  dummy.rotation.set(leanX, hash(x, z) * Math.PI * 2, leanZ);
  dummy.scale.set(width, height, width);
  dummy.updateMatrix();
  return dummy.matrix.clone();
}

function buildChunk(scene, culler, species, chunk, level, [near, far, within] = [0, NEAR]) {
  const isFar = level === 'far';
  if (isFar) chunk.plants.sort((a, b) => hash(a.z, a.x) - hash(b.z, b.x));
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const tintOf = (plant) => {
    const { tints, farTint } = species[plant.species];
    return color.set(tints[Math.floor(hash(plant.z, plant.x + 7) * tints.length)]).multiplyScalar(isFar ? farTint : 1);
  };
  species[chunk.form][level].forEach(([geometry, material, tinted], part) => {
    const matrices = chunk.plants.map((plant) => plantMatrix(dummy, plant, species, isFar, part));
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((matrix, i) => {
      mesh.setMatrixAt(i, matrix);
      if (tinted) mesh.setColorAt(i, tintOf(chunk.plants[i]));
    });
    mesh.castShadow = !isFar && chunk.form !== 'shrub' && chunk.form !== 'banana';
    mesh.receiveShadow = !isFar && !tinted;
    mesh.computeBoundingSphere();
    if (isFar) mesh.userData.all = mesh.count;
    scene.add(mesh);
    culler.add(mesh, chunk.x, chunk.z, near, far, within);
  });
}

const TRUNK_ROOM = { palm: 0.9, tree: 1.7, jackfruit: 1.5, mango: 2.1 };
const GROWTH = { palm: 0.95, tree: 0.88, jackfruit: 0.9, mango: 0.95 };
const toPlant = ([x, z, size, kind]) => ({ x, z, scale: size * GROWTH[SPECIES[kind]], species: SPECIES[kind] });
const clearOfRoads = ({ x, z, species }) => roadClearance(x, z) > TRUNK_ROOM[species];

function bananaClumps(buildings, colliders) {
  return buildings.filter((house) => house.seed > 0.4).flatMap((house) => {
    const at = localFrame(house.x, house.z, house.yaw);
    const side = house.seed > 0.7 ? 1 : -1;
    return [0, 1, 2, 3].map((i) => {
      const [x, z] = at(side * (house.width / 2 + 1.6 + (i % 2) * 1.2), (hash(house.x, i) - 0.5) * house.depth);
      return { x, z, scale: 0.9 + hash(house.z, i) * 0.6, species: 'banana' };
    });
  }).filter(({ x, z }) => roadClearance(x, z) > 0.8 && !colliders.blocks(x, z, 0.4));
}

const isOvergrown = (x, z) => inPocket(x, z) || closestOnLine(x, z, geo.yardWall).distance < 14;
const HEDGE_STEP = 2.2;
const HEDGE_OFFSET = 2.4;
function laneHedges(key, colliders) {
  return lanesInTile(key).filter(({ lane }) => lane.width < 5.7).flatMap(({ lane, points }) => (
    frames(resample(points, HEDGE_STEP)).flatMap(({ x, z, rx, rz }) => [-1, 1].map((side) => {
      const reach = side * (lane.width / 2 + HEDGE_OFFSET + hash(z, x + side) * 0.7);
      return { x: x + rx * reach, z: z + rz * reach, scale: 0.6 + hash(x, z + side) * 0.5, species: 'shrub' };
    }))
  )).filter(({ x, z }) => isOvergrown(x, z) && !insidePolygon(x, z, geo.roadside.forecourt) && hash(x + 3, z) > 0.22 && Math.hypot(x - HOME.x, z - HOME.z) > 8.5
    && roadClearance(x, z) > 1.9 && !colliders.blocks(x, z, 0.5));
}

function homeGarden() {
  const at = localFrame(HOME.x, HOME.z, HOME.yaw);
  return [[6.9, -7], [7.4, -9], [6.8, -11.5], [7.6, -13.5]].map(([across, along], i) => {
    const [x, z] = at(across, along);
    return { x, z, scale: 0.85 + i * 0.12, species: 'banana' };
  });
}

function* buildLevel(scene, { culler, species }, plants, level) {
  const formOf = (name) => (level === 'far' && species[name].farForm) || name;
  if (level === 'near') {
    for (const chunk of groupByChunk(plants, formOf)) {
      buildChunk(scene, culler, species, chunk, level);
      yield;
    }
    return;
  }
  for (const square of groupByChunk(plants, formOf, TILE)) {
    buildChunk(scene, culler, species, square, level, [WHOLE_FROM, FAR]);
    yield;
    const within = { x: square.x, z: square.z, reach: WHOLE_FROM };
    for (const chunk of groupByChunk(square.plants, formOf)) buildChunk(scene, culler, species, chunk, level, [NEAR, FAR, within]);
    yield;
  }
}

export const buildDistantTrees = (scene, context, trees) => buildLevel(scene, context, trees.map(toPlant).filter(clearOfRoads), 'far');

export function* buildNearPlants(scene, context, { key, trees, buildings }) {
  const { colliders } = context;
  const rooted = trees.map(toPlant).filter((plant) => clearOfRoads(plant) && !colliders.blocks(plant.x, plant.z, TRUNK_ROOM[plant.species]));
  const garden = tileKey(HOME.x, HOME.z) === key ? homeGarden() : [];
  yield;
  yield* buildLevel(scene, context, [...rooted, ...bananaClumps(buildings, colliders), ...laneHedges(key, colliders), ...garden], 'near');
  rooted.forEach(({ x, z }) => colliders.add({ x, z, hw: 0.22, hd: 0.22 }));
}

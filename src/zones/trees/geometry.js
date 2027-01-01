import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from '../../geometry/shapes.js';

export function paintVertices(geometry, color) {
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

export function paintVerticalAO(geometry, minY, maxY, low, high) {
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
export function taperedLimb(points, radiusAt, segments = 8, sides = 6, { buttress = 0, colorAt = null, vScale = 1 } = {}) {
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

const CORNER_CUT = 0.29; // the leaf texture is a disc, so the corners of a square card are shaded for nothing
const CARD_OUTLINE = [[0, CORNER_CUT], [CORNER_CUT, 0], [1 - CORNER_CUT, 0], [1, CORNER_CUT], [1, 1 - CORNER_CUT], [1 - CORNER_CUT, 1], [CORNER_CUT, 1], [0, 1 - CORNER_CUT]];

/** An eight-sided card that fits the leaf texture, mapped like a square plane of the same size. */
export function leafCard(size) {
  const card = new THREE.BufferGeometry();
  card.setAttribute('position', new THREE.Float32BufferAttribute(CARD_OUTLINE.flatMap(([u, v]) => [(u - 0.5) * size, (v - 0.5) * size, 0]), 3));
  card.setAttribute('normal', new THREE.Float32BufferAttribute(CARD_OUTLINE.flatMap(() => [0, 0, 1]), 3));
  card.setAttribute('uv', new THREE.Float32BufferAttribute(CARD_OUTLINE.flat(), 2));
  card.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
  return card;
}

export function canopyGeometry(lobes, cardsPerLobe, { flushChance = 0, core = 0.4, top = 1.14, seed = 991 } = {}) {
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
    const card = leafCard(size).rotateZ(random() * Math.PI * 2);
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

export const barkShade = (base) => {
  const cBase = new THREE.Color(base);
  return (out, t) => {
    const ao = 0.62 + Math.min(1, t * 2.4) * 0.38;
    out.copy(cBase).multiplyScalar(ao);
  };
};

export const fruit = (x, y, z, radius, length, color, segW = 5, segH = 3) => paintVertices(
  new THREE.SphereGeometry(radius, segW, segH).scale(1, length / radius, 1).translate(x, y, z), color,
);

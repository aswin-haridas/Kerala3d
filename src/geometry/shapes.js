import * as THREE from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { UNREFLECTED_LAYER } from '../render/batch.js';
import { frames } from './polyline.js';

export function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

export function hash(x, z) {
  const value = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

const WIDEST_FACE = 3;
function splitFace([x0, y0], [x1, y1]) {
  const count = Math.ceil(Math.abs(x1 - x0) / WIDEST_FACE) || 1;
  const corner = (t) => ({ offset: x0 + (x1 - x0) * t, height: y0 + (y1 - y0) * t, u: t });
  return Array.from({ length: count }, (_, i) => [corner(i / count), corner((i + 1) / count)]);
}

export function sweep(points, profile, { planar = 0, vScale = 1 } = {}) {
  const rings = frames(points);
  const positions = [];
  const uvs = [];
  const indices = [];
  const place = ({ x, z, y, rx, rz }, { offset, height }) => [x + rx * offset, y + height, z + rz * offset];
  profile.slice(1).flatMap((end, side) => splitFace(profile[side], end)).forEach((face) => {
    const base = positions.length / 3;
    rings.forEach((ring, i) => {
      face.forEach((corner) => {
        const p = place(ring, corner);
        positions.push(...p);
        uvs.push(...(planar ? [p[0] / planar, p[2] / planar] : [corner.u, ring.along / vScale]));
      });
      if (i === 0) return;
      const at = base + i * 2;
      indices.push(at - 2, at - 1, at, at - 1, at + 1, at);
    });
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export const strip = (width, height, offset = 0) => [[offset - width / 2, height], [offset + width / 2, height]];

export const beam = (width, bottom, top, offset = 0) => {
  const left = offset - width / 2;
  const right = offset + width / 2;
  return [[left, bottom], [left, top], [right, top], [right, bottom], [left, bottom]];
};

export function polygonGeometry(polygon, height, planar) {
  const shape = new THREE.Shape(polygon.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, height, 0);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / planar, position.getZ(i) / planar);
  return geometry;
}

const DRAPE_STEP = 5;
const HALVINGS = 16;
export const drapeArea = (geometry, heightAt) => drape(new TessellateModifier(DRAPE_STEP, HALVINGS).modify(geometry), heightAt);

export function drape(geometry, heightAt) {
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) position.setY(i, position.getY(i) + heightAt(position.getX(i), position.getZ(i)));
  geometry.computeVertexNormals();
  return geometry;
}

export function addMerged(scene, geometries, material, { castShadow = false, receiveShadow = true } = {}) {
  if (geometries.length === 0) return null;
  const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  scene.add(mesh);
  return mesh;
}

const SPREAD_CELL = 800;
export function addSpread(scene, geometries, material, { heightAt, ...options }) {
  const cells = new Map();
  geometries.forEach((geometry) => {
    const { position } = geometry.attributes;
    const key = [position.getX(0), position.getZ(0)].map((value) => Math.floor(value / SPREAD_CELL)).join();
    cells.set(key, [...(cells.get(key) ?? []), geometry]);
  });
  cells.forEach((group) => {
    const mesh = addMerged(scene, group.map((geometry) => drape(geometry, heightAt)), material, options);
    if (!mesh.castShadow) mesh.layers.set(UNREFLECTED_LAYER);
  });
}

const PIECE_POINTS = 50;
export const inPieces = (points) => Array.from({ length: Math.ceil((points.length - 1) / PIECE_POINTS) }, (_, i) => (
  points.slice(i * PIECE_POINTS, (i + 1) * PIECE_POINTS + 1)
));
export const sweepInPieces = (points, profile, options) => inPieces(points).map((piece) => sweep(piece, profile, options));

const paintwork = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 });

// Bakes every plain colour under `root` into one mesh, so a whole vehicle costs a draw or two.
export function mergePaint(root, { skip = () => false, plain = () => false } = {}) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const merged = new THREE.Group();
  const painted = [];
  const visit = (node) => {
    if (node !== root && skip(node)) return;
    if (node.isMesh) {
      const { material } = node;
      const toRoot = inverse.clone().multiply(node.matrixWorld);
      if (material.transparent || (material.map && !plain(material))) {
        const kept = new THREE.Mesh(node.geometry, material);
        toRoot.decompose(kept.position, kept.quaternion, kept.scale);
        kept.castShadow = !material.transparent;
        merged.add(kept);
      } else {
        const source = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry;
        const { position, normal } = source.attributes;
        const color = material.map ? new THREE.Color(0x1c1f22) : material.color;
        const geometry = new THREE.BufferGeometry();
        const read = (attribute) => Float32Array.from({ length: attribute.count * 3 }, (_, i) => attribute.getComponent(Math.floor(i / 3), i % 3));
        geometry.setAttribute('position', new THREE.BufferAttribute(read(position), 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(read(normal), 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: position.count * 3 }, (_, i) => color.toArray()[i % 3]), 3));
        painted.push(geometry.applyMatrix4(toRoot));
      }
    }
    node.children.forEach(visit);
  };
  visit(root);
  addMerged(merged, painted, paintwork, { castShadow: true });
  return merged;
}

export function flatten(group) {
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert();
  const byMaterial = new Map();
  group.traverse((child) => {
    if (!child.isMesh) return;
    const geometry = (child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone())
      .applyMatrix4(inverse.clone().multiply(child.matrixWorld));
    Object.keys(geometry.attributes)
      .filter((name) => !['position', 'normal', 'uv'].includes(name))
      .forEach((name) => geometry.deleteAttribute(name));
    geometry.clearGroups();
    if (!byMaterial.has(child.material)) byMaterial.set(child.material, []);
    byMaterial.get(child.material).push(geometry);
  });
  const flat = new THREE.Group();
  byMaterial.forEach((geometries, material) => addMerged(flat, geometries, material, { castShadow: true }));
  return flat;
}

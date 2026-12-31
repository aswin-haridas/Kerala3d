import * as THREE from 'three';
import { nodes } from '../render/nodes.js';
import { createTyrePBR } from '../render/textures.js';

const RUBBER = {
  zen: /^(tyre|tire)$/i,
  eeco: /^tyre$/,
  thar: /^look 8$/,
  hunter350: /^Tyar_stikar/,
  evo3: /Tyre/,
  'mercedes-560sel': /^(sidewall|tread)$/,
  'mclaren-p1': /^Rubber$/,
  'volkswagen-kombi': /^Tread Rubber$/,
};
const RUBBER_GREY = 0.05;
const LAPS = 2;
const SHOULDER = 0.92;
const WIDEST = 0.95;
const PLAIN_BAND = 0.05;

let letteredRubber = null;
export function letteredTyreMaterial() {
  letteredRubber ??= new THREE.MeshStandardMaterial({ ...createTyrePBR(), bumpScale: 1.5, roughness: 0.9, envMapIntensity: 0.5 });
  return letteredRubber;
}

function measureTyre(geometry) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3()).toArray();
  const centre = geometry.boundingBox.getCenter(new THREE.Vector3()).toArray();
  const axle = size.indexOf(Math.min(...size));
  const [up, along] = [(axle + 1) % 3, (axle + 2) % 3];
  return { centre, axle, up, along, radius: size[up] / 2, halfWidth: size[axle] / 2 };
}

function sidewallUvs(geometry) {
  const { position } = geometry.attributes;
  const { centre, axle, up, along, radius, halfWidth } = measureTyre(geometry);
  const u = new Float32Array(position.count);
  const distance = new Float32Array(position.count);
  let bead = radius;
  for (const i of geometry.index.array) {
    if (distance[i]) continue;
    const y = position.getComponent(i, up) - centre[up];
    const z = position.getComponent(i, along) - centre[along];
    const x = position.getComponent(i, axle) - centre[axle];
    u[i] = (x < 0 ? -1 : 1) * (Math.atan2(y, z) / (Math.PI * 2) + 0.5) * LAPS;
    distance[i] = Math.sqrt(y * y + z * z);
    if (Math.abs(x) > halfWidth * WIDEST) bead = Math.min(bead, distance[i]);
  }
  const shoulder = radius * SHOULDER;
  const v = distance.map((r) => 0.75 + 0.25 * THREE.MathUtils.clamp((shoulder - r) / (shoulder - bead), PLAIN_BAND, 1));
  return { u, v };
}

function pickVertices(attribute, vertices) {
  const { itemSize, normalized, array, data, offset = 0 } = attribute;
  const stride = data?.stride ?? itemSize;
  const picked = new array.constructor(vertices.length * itemSize);
  for (let i = 0; i < picked.length; i++) {
    const component = i % itemSize;
    picked[i] = array[vertices[(i - component) / itemSize] * stride + offset + component];
  }
  return new THREE.BufferAttribute(picked, itemSize, normalized);
}

/** Wraps the shared sidewall lettering round a tyre with modelled tread, which stays on the plain band. */
export function wrapSidewalls(geometry) {
  const { u, v } = sidewallUvs(geometry);
  const index = geometry.index.array;
  const vertices = [];
  const uvs = [];
  const copies = new Int32Array(u.length * 2).fill(-1);
  const wrapped = new Uint32Array(index.length);
  for (let i = 0; i < index.length; i += 3) {
    const farthest = Math.max(u[index[i]], u[index[i + 1]], u[index[i + 2]]);
    for (let corner = i; corner < i + 3; corner++) {
      const vertex = index[corner];
      const pastSeam = farthest - u[vertex] > LAPS / 2 ? 1 : 0;
      const slot = vertex * 2 + pastSeam;
      if (copies[slot] < 0) {
        copies[slot] = vertices.push(vertex) - 1;
        uvs.push(u[vertex] + pastSeam * LAPS, v[vertex]);
      }
      wrapped[corner] = copies[slot];
    }
  }
  for (const [name, attribute] of Object.entries(geometry.attributes)) geometry.setAttribute(name, pickVertices(attribute, vertices));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(wrapped, 1));
}

// The printed textures are near black, which a tint cannot brighten, so rubber grey goes underneath the print.
function greyUnderPrint(material) {
  if (nodes) return nodes.rubberMaterial(material, RUBBER_GREY);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>\ndiffuseColor.rgb = mix(vec3(${RUBBER_GREY}), vec3(1.0), diffuseColor.rgb);`,
    );
  };
  return material;
}

export function dressTyres(car, id) {
  const printed = new Set();
  car.traverse((child) => {
    if (!child.isMesh || !RUBBER[id].test(child.material.name)) return;
    if (child.material.map) {
      printed.add(child.material);
      return;
    }
    if (!child.geometry.attributes.uv) wrapSidewalls(child.geometry);
    child.material = letteredTyreMaterial();
  });
  printed.forEach((material) => {
    material.metalness = 0;
    material.aoMap = null;
    material.roughness = Math.max(material.roughness, 0.85);
    greyUnderPrint(material);
  });
}

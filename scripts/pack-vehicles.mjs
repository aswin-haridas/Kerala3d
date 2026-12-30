import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

const FLOAT = 5126;
const BYTE = 5120;
const SHORT = 5122;
const UINT = 5125;
const USHORT = 5123;
const READERS = { [FLOAT]: Float32Array, [UINT]: Uint32Array, [USHORT]: Uint16Array, [SHORT]: Int16Array, [BYTE]: Int8Array, 5121: Uint8Array };
const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

const paint = (color, extra = {}) => ({ color, metal: 0.2, rough: 0.28, clearcoat: 1, ...extra });
const plastic = (color, rough = 0.7) => ({ color, metal: 0.05, rough });
const metal = (color, rough = 0.25) => ({ color, metal: 0.9, rough });
const glass = (color, opacity) => ({ color, metal: 0.2, rough: 0.06, opacity });
const lamp = (color, glow, strength = 0.5) => ({ color, metal: 0.1, rough: 0.2, glow, strength });

const THAR_LOOKS = [
  [/\[PRIMARY\]/, paint([0.42, 0.012, 0.018])],
  [/\[SECONDARY\]/, plastic([0.012, 0.013, 0.015], 0.55)],
  [/glasswindows|glass_full/, glass([0.02, 0.035, 0.045], 0.5)],
  [/scpglassred|thar_rearl/, lamp([0.5, 0.01, 0.01], [0.6, 0.02, 0.02])],
  [/alphaindi/, lamp([0.8, 0.25, 0.02], [0.5, 0.12, 0])],
  [/jeep_lights|vehiclelights|carello|^lights$/, lamp([0.85, 0.87, 0.88], [0.5, 0.48, 0.4], 0.35)],
  [/chrome|rotor|brakedisc|^spec$/, metal([0.55, 0.57, 0.6])],
  [/wheel_lod02|\[WHEEL\]/, metal([0.2, 0.21, 0.23], 0.38)],
  [/^b10$/, plastic([0.018, 0.018, 0.02], 0.92)],
  [/licenseplate/, plastic([0.85, 0.85, 0.82], 0.5)],
  [/leather|belt|kovrolin|interior/, plastic([0.035, 0.035, 0.038], 0.85)],
  [/^red$/, plastic([0.5, 0.02, 0.02], 0.4)],
  [/lgray/, plastic([0.3, 0.31, 0.32], 0.6)],
  [/./, plastic([0.02, 0.021, 0.023], 0.7)],
];

const VEHICLES = {
  thar: {
    looks: THAR_LOOKS,
    skip: /khanda|^that$|^a1$/,
    keep: 0.5,
    turnAround: true,
    wheelOf: ({ node }) => (node === 'wheel_lf.child' ? 'fl' : null),
    copiedWheelAt: [-0.8617, -0.1413, -1.5538],
    copyWheels: { fr: [0.8633, -0.1413, -1.5538], rl: [-0.8617, -0.1413, 0.9646], rr: [0.857, -0.1413, 0.9646] },
  },
  evo3: {
    keep: 1,
    wheelOf: ({ material, centre }) => (/Tyre|Rim/.test(material) ? `${centre.z > 0 ? 'f' : 'r'}${centre.x > 0 ? 'l' : 'r'}` : null),
  },
};

function readModel(path) {
  const file = readFileSync(path);
  if (!path.endsWith('.glb')) {
    const json = JSON.parse(file);
    const load = (uri) => readFileSync(join(dirname(path), decodeURIComponent(uri)));
    return { json, bin: load(json.buffers[0].uri), load };
  }
  const length = file.readUInt32LE(12);
  return { json: JSON.parse(file.subarray(20, 20 + length)), bin: file.subarray(28 + length) };
}

function readAccessor({ json, bin }, index) {
  const { bufferView, byteOffset = 0, componentType, count, type } = json.accessors[index];
  const view = json.bufferViews[bufferView];
  const Reader = READERS[componentType];
  const width = WIDTHS[type];
  const step = view.byteStride ?? width * Reader.BYTES_PER_ELEMENT;
  const values = new Reader(count * width);
  const bytes = new Uint8Array(values.buffer);
  const start = (view.byteOffset ?? 0) + byteOffset;
  for (let i = 0; i < count; i++) {
    bytes.set(bin.subarray(start + i * step, start + i * step + width * Reader.BYTES_PER_ELEMENT), i * width * Reader.BYTES_PER_ELEMENT);
  }
  return values;
}

function* placedPrimitives({ json }) {
  const visit = function* (index, parent) {
    const node = json.nodes[index];
    const local = node.matrix
      ? new THREE.Matrix4().fromArray(node.matrix)
      : new THREE.Matrix4().compose(
        new THREE.Vector3(...(node.translation ?? [0, 0, 0])),
        new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
        new THREE.Vector3(...(node.scale ?? [1, 1, 1])),
      );
    const world = parent.clone().multiply(local);
    if (node.mesh !== undefined) for (const primitive of json.meshes[node.mesh].primitives) yield { node: node.name, primitive, world };
    for (const child of node.children ?? []) yield* visit(child, world);
  };
  for (const root of json.scenes[json.scene ?? 0].nodes) yield* visit(root, new THREE.Matrix4());
}

function gather(model, { looks, skip, wheelOf }) {
  const groups = new Map();
  for (const { node, primitive, world } of placedPrimitives(model)) {
    const material = model.json.materials[primitive.material].name;
    if (skip?.test(material)) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(readAccessor(model, primitive.attributes.POSITION), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(readAccessor(model, primitive.attributes.NORMAL), 3));
    geometry.applyMatrix4(world);
    geometry.computeBoundingBox();
    const centre = geometry.boundingBox.getCenter(new THREE.Vector3());
    const wheel = wheelOf({ node, material, centre });
    const look = looks ? looks.findIndex(([pattern]) => pattern.test(material)) : primitive.material;
    const key = `${wheel ?? 'body'} ${look}`;
    if (!groups.has(key)) groups.set(key, { wheel, look, position: [], normal: [], uv: [], index: [] });
    const group = groups.get(key);
    const start = group.position.length / 3;
    for (const value of geometry.attributes.position.array) group.position.push(value);
    for (const value of geometry.attributes.normal.array) group.normal.push(value);
    if (!looks) for (const value of readAccessor(model, primitive.attributes.TEXCOORD_0)) group.uv.push(value);
    const flipped = world.determinant() < 0;
    const index = primitive.indices === undefined ? [...Array(geometry.attributes.position.count).keys()] : readAccessor(model, primitive.indices);
    for (let i = 0; i < index.length; i += 3) {
      group.index.push(start + index[i], start + index[i + (flipped ? 2 : 1)], start + index[i + (flipped ? 1 : 2)]);
    }
  }
  return [...groups.values()];
}

function weld({ position, normal, uv, index, ...rest }) {
  const seen = new Map();
  const kept = [];
  const remap = new Uint32Array(position.length / 3);
  const round = (value, steps) => Math.round(value * steps);
  for (let i = 0; i < remap.length; i++) {
    const key = [
      ...position.slice(i * 3, i * 3 + 3).map((value) => round(value, 10000)),
      ...normal.slice(i * 3, i * 3 + 3).map((value) => round(value, 40)),
      ...uv.slice(i * 2, i * 2 + 2).map((value) => round(value, 8192)),
    ].join();
    if (!seen.has(key)) {
      seen.set(key, kept.length);
      kept.push(i);
    }
    remap[i] = seen.get(key);
  }
  const pick = (values, width) => Float32Array.from(kept.flatMap((i) => values.slice(i * width, i * width + width)));
  return { ...rest, position: pick(position, 3), normal: pick(normal, 3), uv: uv.length ? pick(uv, 2) : null, index: Uint32Array.from(index, (i) => remap[i]) };
}

function simplify(group, keep) {
  if (keep === 1 || group.index.length < 3000) return group;
  const target = Math.floor((group.index.length * keep) / 3) * 3;
  const [index] = MeshoptSimplifier.simplify(group.index, group.position, 3, target, 0.002);
  const [remap, unique] = MeshoptSimplifier.compactMesh(index);
  const move = (values, width) => {
    const moved = new Float32Array(unique * width);
    remap.forEach((to, from) => { if (to !== 0xffffffff) moved.set(values.subarray(from * width, from * width + width), to * width); });
    return moved;
  };
  return { ...group, index, position: move(group.position, 3), normal: move(group.normal, 3) };
}

function lookMaterial([, { color, metal: metallicFactor, rough: roughnessFactor, clearcoat, opacity = 1, glow, strength = 1 }], index) {
  return {
    name: `look ${index}`,
    pbrMetallicRoughness: { baseColorFactor: [...color, opacity], metallicFactor, roughnessFactor },
    doubleSided: true,
    ...(opacity < 1 && { alphaMode: 'BLEND' }),
    ...(glow && { emissiveFactor: glow.map((value) => value * strength) }),
    ...(clearcoat && { extensions: { KHR_materials_clearcoat: { clearcoatFactor: clearcoat, clearcoatRoughnessFactor: 0.08 } } }),
  };
}

function plainMaterial(material) {
  const { KHR_materials_transmission: transmission, ...extensions } = material.extensions ?? {};
  const clone = structuredClone({ ...material, extensions });
  if (transmission) clone.pbrMetallicRoughness.baseColorFactor = [0.02, 0.03, 0.035, 0.45];
  return clone;
}

function createWriter() {
  const chunks = [];
  const json = { bufferViews: [], accessors: [] };
  let size = 0;
  const addView = (bytes, extra = {}) => {
    json.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...extra });
    const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    chunks.push(padded);
    size += padded.length;
    return json.bufferViews.length - 1;
  };
  const addAccessor = (values, type, extra = {}, stride) => {
    const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
    const bufferView = addView(bytes, stride ? { byteStride: stride } : {});
    const componentType = Number(Object.keys(READERS).find((key) => READERS[key] === values.constructor));
    json.accessors.push({ bufferView, componentType, type, count: stride ? values.byteLength / stride : values.length / WIDTHS[type], ...extra });
    return json.accessors.length - 1;
  };
  return { json, addView, addAccessor, finish: () => Buffer.concat(chunks) };
}

function addMesh(writer, { position, normal, uv, index, look }, materialIndex) {
  const box = new THREE.Box3().setFromArray(position);
  const centre = box.getCenter(new THREE.Vector3());
  const half = Math.max(...box.getSize(new THREE.Vector3()).toArray()) / 2 || 1;
  const count = position.length / 3;
  const places = new Int16Array(count * 4);
  const facings = new Int8Array(count * 4);
  for (let i = 0; i < count; i++) {
    for (let axis = 0; axis < 3; axis++) {
      places[i * 4 + axis] = Math.round(((position[i * 3 + axis] - centre.getComponent(axis)) / half) * 32767);
      facings[i * 4 + axis] = Math.round(normal[i * 3 + axis] * 127);
    }
  }
  const range = (pick) => [0, 1, 2].map((axis) => places.reduce((best, value, i) => (i % 4 === axis ? pick(best, value) : best), pick === Math.min ? 32767 : -32767));
  const attributes = {
    POSITION: writer.addAccessor(places, 'VEC3', { normalized: true, min: range(Math.min), max: range(Math.max) }, 8),
    NORMAL: writer.addAccessor(facings, 'VEC3', { normalized: true }, 4),
    ...(uv && { TEXCOORD_0: writer.addAccessor(uv, 'VEC2') }),
  };
  const indices = writer.addAccessor(count < 65536 ? Uint16Array.from(index) : index, 'SCALAR');
  return { mesh: { primitives: [{ attributes, indices, material: materialIndex(look) }] }, node: { translation: centre.toArray(), scale: [half, half, half] } };
}

function pack(name, input, output) {
  const settings = VEHICLES[name];
  const model = readModel(input);
  const groups = gather(model, settings).map(weld).map((group) => simplify(group, settings.keep));
  const writer = createWriter();
  const gltf = Object.assign(writer.json, { asset: { version: '2.0', generator: 'scripts/pack-vehicles.mjs', extras: model.json.asset.extras }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [] });
  const usedMaterials = new Map();
  const materialIndex = (look) => {
    if (!usedMaterials.has(look)) {
      usedMaterials.set(look, gltf.materials.length);
      gltf.materials.push(settings.looks ? lookMaterial(settings.looks[look], look) : plainMaterial(model.json.materials[look]));
    }
    return usedMaterials.get(look);
  };
  const addNode = (node) => gltf.nodes.push(node) - 1;
  const wheels = new Map();
  for (const group of groups) {
    const { mesh, node } = addMesh(writer, group, materialIndex);
    const index = addNode({ ...node, mesh: gltf.meshes.push(mesh) - 1 });
    if (!group.wheel) gltf.scenes[0].nodes.push(index);
    else wheels.set(group.wheel, [...(wheels.get(group.wheel) ?? []), index]);
  }
  for (const [place, children] of wheels) gltf.scenes[0].nodes.push(addNode({ name: `wheel_${place}`, extras: { wheel: true }, children }));
  for (const [place, [x, y, z]] of Object.entries(settings.copyWheels ?? {})) {
    const turned = x > 0;
    const source = settings.copiedWheelAt;
    const children = wheels.get('fl').map((child) => addNode({ ...gltf.nodes[child] }));
    const offset = addNode({ translation: source.map((value) => -value), children });
    gltf.scenes[0].nodes.push(addNode({ name: `wheel_${place}`, extras: { wheel: true }, translation: [x, y, z], rotation: turned ? [0, 1, 0, 0] : [0, 0, 0, 1], children: [offset] }));
  }
  if (settings.turnAround) gltf.scenes[0].nodes = [addNode({ name: 'car', rotation: [0, 1, 0, 0], children: gltf.scenes[0].nodes })];
  if (!settings.looks) {
    gltf.samplers = model.json.samplers;
    gltf.textures = model.json.textures;
    gltf.images = model.json.images.map(({ uri, mimeType }) => ({ bufferView: writer.addView(model.load(uri)), mimeType: mimeType ?? (/png$/i.test(uri) ? 'image/png' : 'image/jpeg') }));
  }
  gltf.extensionsRequired = ['KHR_mesh_quantization'];
  gltf.extensionsUsed = [...new Set(['KHR_mesh_quantization', ...gltf.materials.flatMap((material) => Object.keys(material.extensions ?? {}))])];
  const bin = writer.finish();
  gltf.buffers = [{ byteLength: bin.length }];
  const text = Buffer.from(JSON.stringify(gltf));
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
  const header = Buffer.alloc(20);
  [0x46546c67, 2, 28 + json.length + bin.length, json.length, 0x4e4f534a].forEach((value, i) => header.writeUInt32LE(value, i * 4));
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(bin.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, Buffer.concat([header, json, binHeader, bin]));
  console.log(name, `${(readFileSync(output).length / 1e6).toFixed(1)} MB`, groups.reduce((sum, { index }) => sum + index.length / 3, 0), 'triangles', groups.length, 'meshes', [...wheels.keys()]);
}

await MeshoptSimplifier.ready;
const [name, input, output] = process.argv.slice(2);
pack(name, input, output);

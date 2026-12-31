import * as THREE from 'three';
import { UNREFLECTED_LAYER } from '../render/batch.js';
import { createContactShadows } from '../render/contactShadows.js';
import { nodes } from '../render/nodes.js';

const FOLDER = 'models/people/';
const MOST = 48; // people of one look drawn at once
const textures = new Map();

/** The clothes and skin picture for one person, shared by walkers and riders. */
export function personTexture(id) {
  if (!textures.has(id)) {
    let texture;
    const loaded = new Promise((done) => { texture = new THREE.TextureLoader().load(`${FOLDER}${id}.webp`, done, undefined, done); });
    texture.userData.loaded = loaded;
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    textures.set(id, texture);
  }
  return textures.get(id);
}

const POSE = `
  uniform highp isampler2D uPoses;
  attribute vec2 aStep;
  vec4 poseAt(float frame) { return vec4(texelFetch(uPoses, ivec2(gl_VertexID, int(frame)), 0)); }
  vec3 unfold(float packed) {
    float whole = packed + 32768.0;
    vec2 e = vec2(floor(whole / 256.0), mod(whole, 256.0)) / 255.0 * 2.0 - 1.0;
    vec3 n = vec3(e.x, 1.0 - abs(e.x) - abs(e.y), e.y);
    float under = max(-n.y, 0.0);
    n.x += n.x >= 0.0 ? -under : under;
    n.z += n.z >= 0.0 ? -under : under;
    return normalize(n);
  }`;

// The walk is stored as finished poses, so a whole street of people is one draw per look.
function usePoses(material, poses, frames) {
  if (nodes) return nodes.posedMaterial(material, { poses, frames });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPoses = { value: poses };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${POSE}
        vec4 poseA; vec4 poseB; float poseMix;
        void readPose() {
          float frame = aStep.y > 0.5 ? mod(aStep.x, ${frames}.0) : ${frames}.0;
          poseMix = aStep.y > 0.5 ? fract(frame) : 0.0;
          poseA = poseAt(floor(frame));
          poseB = aStep.y > 0.5 ? poseAt(mod(floor(frame) + 1.0, ${frames}.0)) : poseA;
        }`)
      .replace('void main() {', 'void main() {\n  readPose();')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = mix(unfold(poseA.w), unfold(poseB.w), poseMix);')
      .replace('#include <begin_vertex>', 'vec3 transformed = mix(poseA.xyz, poseB.xyz, poseMix) / 10000.0;');
  };
  material.customProgramCacheKey = () => `people-${frames}`;
  return material;
}

function poseTable(values, vertices, rows) {
  const table = nodes
    ? new THREE.DataTexture(Int32Array.from(values), vertices, rows, THREE.RGBAIntegerFormat, THREE.IntType)
    : new THREE.DataTexture(values, vertices, rows, THREE.RGBAIntegerFormat, THREE.ShortType);
  if (!nodes) table.internalFormat = 'RGBA16I';
  table.needsUpdate = true;
  return table;
}

async function loadLooks() {
  const read = async (name, kind) => {
    const response = await fetch(FOLDER + name);
    if (!response.ok) throw new Error(`People: HTTP ${response.status}`);
    return response[kind]();
  };
  const [list, buffer] = await Promise.all([read('people.json', 'json'), read('people.bin', 'arrayBuffer')]);
  return list.map(({ id, vertices, indices, frames, seconds, speed, poses, uv, index }) => {
    const table = poseTable(new Int16Array(buffer, poses, vertices * (frames + 1) * 4), vertices, frames + 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(buffer, uv, vertices * 2), 2, true));
    geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer, index, indices), 1));
    const step = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 2), 2).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aStep', step);
    const material = usePoses(new THREE.MeshStandardMaterial({ map: personTexture(id), alphaTest: 0.5, roughness: 0.85, side: THREE.DoubleSide }), table, frames);
    const mesh = new THREE.InstancedMesh(geometry, material, MOST);
    if (!nodes) mesh.customDepthMaterial = usePoses(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), table, frames);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.layers.set(UNREFLECTED_LAYER);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.count = 0;
    return { id, mesh, step, framesPerMetre: frames / (seconds * speed) };
  });
}

function backpackMesh() {
  const mesh = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.15, 0.26, 4, 10).scale(1.1, 1, 0.75), new THREE.MeshStandardMaterial({ roughness: 0.9 }), MOST);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.count = 0;
  return mesh;
}
const PACK_COLOURS = [0xc2571a, 0x1f5c8a, 0x4b6b2f, 0x8a1f2b].map((hex) => new THREE.Color(hex));

/** Draws everyone in one go. A person: { look, x, y, z, yaw, walked (metres), moving, size, pack }. */
export function createPeople(scene) {
  let looks = null;
  let failed = false;
  const packs = backpackMesh();
  scene.add(packs);
  const shadows = createContactShadows(scene, MOST * 2);
  const place = new THREE.Object3D();
  const back = new THREE.Object3D();
  back.position.set(0, 1.27, -0.21);
  place.add(back);

  function load() {
    failed = true; // one attempt at a time
    loadLooks().then((ready) => {
      looks = new Map(ready.map((look) => [look.id, look]));
      scene.add(...ready.map(({ mesh }) => mesh));
    }).catch((error) => {
      console.error(error);
      setTimeout(() => { failed = false; }, 15000);
    });
  }

  return {
    draw(groups) {
      if (!looks) {
        if (!failed) load();
        return;
      }
      for (const { mesh } of looks.values()) mesh.count = 0;
      packs.count = 0;
      shadows.clear();
      for (const people of groups) {
        for (const person of people) {
          const { mesh, step, framesPerMetre } = looks.get(person.look);
          if (mesh.count === MOST) continue;
          place.position.set(person.x, person.y, person.z);
          place.rotation.y = person.yaw;
          place.scale.setScalar(person.size);
          place.updateMatrixWorld(true);
          mesh.setMatrixAt(mesh.count, place.matrixWorld);
          shadows.add(place.matrixWorld, 1.25, 1.25);
          step.setXY(mesh.count++, person.walked * framesPerMetre, person.moving ? 1 : 0);
          if (person.pack === undefined || packs.count === MOST) continue;
          packs.setMatrixAt(packs.count, back.matrixWorld);
          packs.setColorAt(packs.count++, PACK_COLOURS[person.pack % PACK_COLOURS.length]);
        }
      }
      for (const { mesh, step } of looks.values()) {
        mesh.instanceMatrix.needsUpdate = true;
        step.needsUpdate = true;
      }
      packs.instanceMatrix.needsUpdate = true;
      shadows.finish();
      if (packs.instanceColor) packs.instanceColor.needsUpdate = true;
    },
  };
}

import { CullFaceNone, Frustum, LessEqualDepth, Matrix4 } from 'three';
import { nodes } from './nodes.js';
import { view as viewDistance } from './viewDistance.js';

const VERTEX_FLOATS = { position: 3, normal: 3, uv: 2, color: 3 };
const VERTEX_SIZE = 11;
export const INSTANCE_SIZE = 19; // a matrix, then a colour
const BYTES = 4;
const SWAY_ROOM = 1.15;
const STRICTER = 0.01; // a leaf edge that leaves no depth is still shaded, but never the other way round

/** Draws `?leaves=three` the ordinary way, to compare the two. */
export const drawsOwnLeaves = !nodes && new URLSearchParams(globalThis.location?.search).get('leaves') !== 'three';

const meshes = new Set();

function instanceScales(mesh) {
  let scales = mesh.userData.instanceScales;
  if (scales?.length >= mesh.count) return scales;
  const matrices = mesh.instanceMatrix.array;
  scales = new Float32Array(mesh.instanceMatrix.count);
  for (let i = 0; i < mesh.count; i++) {
    const m = i * 16;
    scales[i] = Math.max(
      Math.hypot(matrices[m], matrices[m + 1], matrices[m + 2]),
      Math.hypot(matrices[m + 4], matrices[m + 5], matrices[m + 6]),
      Math.hypot(matrices[m + 8], matrices[m + 9], matrices[m + 10]),
    );
  }
  mesh.userData.instanceScales = scales;
  return scales;
}

/** Hands the drawing of a leafy InstancedMesh to this file. Its shadow is still drawn by three.js. */
export function drawAsLeaves(mesh) {
  if (!drawsOwnLeaves || !mesh.material.userData.sway) return mesh;
  mesh.material.depthWrite = false; // the depth pass has already done it
  meshes.add(mesh);
  mesh.addEventListener('dispose', () => meshes.delete(mesh));
  let count = 0;
  mesh.onBeforeRender = (renderer, scene, camera) => {
    painterFor(renderer).begin(scene, camera);
    count = mesh.count;
    mesh.count = 0; // three.js sets up the program and lights, then draws nothing
  };
  mesh.onAfterRender = (renderer) => {
    mesh.count = count;
    painterFor(renderer).shade(mesh);
  };
  return mesh;
}

const painters = new WeakMap();
function painterFor(renderer) {
  const { properties } = renderer; // three.js makes a new one when the browser takes the graphics card away and gives it back
  if (!painters.has(properties)) painters.set(properties, createPainter(renderer));
  return painters.get(properties);
}

/** Copies the instances inside the view into `out`, nearest first, and returns how many there are. */
export function packVisible(mesh, modelView, planes, out, offset, sortByDepth = true) {
  const matrices = mesh.instanceMatrix.array;
  const colors = mesh.instanceColor?.array;
  const { center, radius } = mesh.geometry.boundingSphere;
  const scales = instanceScales(mesh);
  const camera = modelView.elements;
  const seen = sortByDepth ? [] : null;
  const depths = sortByDepth ? new Float32Array(mesh.count) : null;
  let count = 0;
  let at = offset * INSTANCE_SIZE;
  for (let i = 0; i < mesh.count; i++) {
    const m = i * 16;
    const x = matrices[m] * center.x + matrices[m + 4] * center.y + matrices[m + 8] * center.z + matrices[m + 12];
    const y = matrices[m + 1] * center.x + matrices[m + 5] * center.y + matrices[m + 9] * center.z + matrices[m + 13];
    const z = matrices[m + 2] * center.x + matrices[m + 6] * center.y + matrices[m + 10] * center.z + matrices[m + 14];
    const scale = scales[i];
    const reach = -radius * scale * SWAY_ROOM;
    let inside = true;
    for (let p = 0; p < planes.length && inside; p++) {
      const { normal, constant } = planes[p];
      inside = normal.x * x + normal.y * y + normal.z * z + constant >= reach;
    }
    if (inside) {
      if (depths) {
        seen.push(i);
        depths[i] = -(camera[2] * x + camera[6] * y + camera[10] * z + camera[14]);
      } else {
        for (let k = 0; k < 16; k++) out[at++] = matrices[m + k];
        for (let k = 0; k < 3; k++) out[at++] = colors ? colors[i * 3 + k] : 1;
        count++;
      }
    }
  }
  if (!depths) return count;
  seen.sort((a, b) => depths[a] - depths[b]);
  at = offset * INSTANCE_SIZE;
  for (const i of seen) {
    for (let k = 0; k < 16; k++) out[at++] = matrices[i * 16 + k];
    for (let k = 0; k < 3; k++) out[at++] = colors ? colors[i * 3 + k] : 1;
  }
  return seen.length;
}

const depthVertex = ({ sway }) => `#version 300 es
  in vec3 position;
  in vec2 uv;
  in mat4 instanceMatrix;
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  uniform float uTime;
  uniform float uWind;
  out vec2 vUv;
  out vec3 vViewPosition;
  out float vLeafExposure;
  #define USE_INSTANCING
  void main() {
    vUv = uv;
    vec3 transformed = position;
    ${sway.replace(/#else[^]*?#endif/, '#endif')}
    vec4 mvPosition = modelViewMatrix * (instanceMatrix * vec4(transformed, 1.0));
    vViewPosition = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
  }`;

const depthFragment = ({ fade }) => `#version 300 es
  precision highp float;
  in vec2 vUv;
  in vec3 vViewPosition;
  uniform sampler2D map;
  uniform float alphaTest;
  void main() {
    vec4 diffuseColor = texture(map, vUv);
    ${fade}
    if (diffuseColor.a < alphaTest) discard;
  }`;

function buildProgram(gl, sources) {
  const program = gl.createProgram();
  [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].forEach((type, i) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, sources[i]);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  });
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const logs = gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader));
    throw new Error(`Leaf shader: ${[gl.getProgramInfoLog(program), ...logs].join('\n')}`);
  }
  return program;
}

function createPainter(renderer) {
  const gl = renderer.getContext();
  const { state, properties, info } = renderer;
  const instances = gl.createBuffer();
  const shapes = new WeakMap(); // geometry → its vertices and indices on the graphics card
  const layouts = new WeakMap(); // program → geometry → vertex array
  const depthPrograms = new WeakMap(); // material → program
  const frustum = new Frustum();
  const toClip = new Matrix4();
  const visible = new Map();
  let packed = new Float32Array(512 * INSTANCE_SIZE);
  let pass = -1;
  let eye = null;

  function shapeOf(geometry) {
    let shape = shapes.get(geometry);
    if (shape) return shape;
    const { attributes, index } = geometry;
    const { count } = attributes.position;
    const vertices = new Float32Array(count * VERTEX_SIZE);
    let offset = 0;
    for (const [name, size] of Object.entries(VERTEX_FLOATS)) {
      for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) vertices[i * VERTEX_SIZE + offset + k] = attributes[name].getComponent(i, k);
      offset += size;
    }
    shape = { vertices: gl.createBuffer(), indices: gl.createBuffer(), count: index.count, type: index.array instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, shape.vertices);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, shape.indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index.array, gl.STATIC_DRAW);
    shapes.set(geometry, shape);
    return shape;
  }

  function layoutOf(program, geometry) {
    if (!layouts.has(program)) layouts.set(program, new WeakMap());
    const known = layouts.get(program);
    let layout = known.get(geometry);
    if (layout) return layout;
    const shape = shapeOf(geometry);
    const vertexArray = gl.createVertexArray();
    gl.bindVertexArray(vertexArray);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, shape.indices);
    gl.bindBuffer(gl.ARRAY_BUFFER, shape.vertices);
    let offset = 0;
    for (const [name, size] of Object.entries(VERTEX_FLOATS)) {
      const slot = gl.getAttribLocation(program, name);
      if (slot >= 0) {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, size, gl.FLOAT, false, VERTEX_SIZE * BYTES, offset * BYTES);
      }
      offset += size;
    }
    const matrix = gl.getAttribLocation(program, 'instanceMatrix');
    const color = gl.getAttribLocation(program, 'instanceColor');
    const perInstance = [0, 1, 2, 3].map((column) => ({ slot: matrix + column, size: 4, offset: column * 4 }));
    if (color >= 0) perInstance.push({ slot: color, size: 3, offset: 16 });
    for (const { slot } of perInstance) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribDivisor(slot, 1);
    }
    layout = { vertexArray, perInstance, shape };
    known.set(geometry, layout);
    return layout;
  }

  function depthProgramOf(material) {
    let depth = depthPrograms.get(material);
    if (depth) return depth;
    const { sway } = material.userData;
    const program = buildProgram(gl, [depthVertex(sway), depthFragment(sway)]);
    const at = Object.fromEntries(['modelViewMatrix', 'projectionMatrix', 'uTime', 'uWind', 'map', 'alphaTest'].map((name) => [name, gl.getUniformLocation(program, name)]));
    depth = { program, at };
    depthPrograms.set(material, depth);
    return depth;
  }

  function draw(program, mesh, { first, count }) {
    const { vertexArray, perInstance, shape } = layoutOf(program, mesh.geometry);
    gl.bindVertexArray(vertexArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    for (const { slot, size, offset } of perInstance) {
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, INSTANCE_SIZE * BYTES, (first * INSTANCE_SIZE + offset) * BYTES);
    }
    gl.drawElementsInstanced(gl.TRIANGLES, shape.count, shape.type, 0, count);
    info.update(shape.count, gl.TRIANGLES, count);
  }

  /** Runs `work`, then gives three.js back the vertex array it thinks is in use. */
  function keepingVertexArray(work) {
    const before = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
    work();
    gl.bindVertexArray(before);
  }

  function isShown(mesh, scene, camera) {
    if (!mesh.count || !mesh.layers.test(camera.layers)) return false;
    let at = mesh;
    for (; at.visible && at.parent; at = at.parent);
    return at === scene && at.visible;
  }

  function collect(scene, camera) {
    visible.clear();
    let total = 0;
    for (const mesh of meshes) {
      if (!isShown(mesh, scene, camera)) continue;
      const needed = (total + mesh.count) * INSTANCE_SIZE;
      if (needed > packed.length) {
        const larger = new Float32Array(needed * 2);
        larger.set(packed);
        packed = larger;
      }
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      const modelView = new Matrix4().multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
      frustum.setFromProjectionMatrix(toClip.multiplyMatrices(camera.projectionMatrix, modelView));
      const count = packVisible(mesh, modelView, frustum.planes, packed, total, viewDistance.name !== 'low');
      if (count) visible.set(mesh, { first: total, count, modelView });
      total += count;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    gl.bufferData(gl.ARRAY_BUFFER, packed.subarray(0, total * INSTANCE_SIZE), gl.STREAM_DRAW);
  }

  function layDepth(camera) {
    state.buffers.color.setMask(false);
    state.buffers.depth.setTest(true);
    state.buffers.depth.setMask(true);
    state.buffers.depth.setFunc(LessEqualDepth);
    state.setCullFace(CullFaceNone);
    state.setPolygonOffset(true, 1, 1); // a hair further back, so that the shaded leaf always passes
    for (const [mesh, range] of visible) {
      const { material } = mesh;
      const { uTime, uWind } = material.userData.sway;
      if (!properties.get(material.map).__webglTexture) renderer.initTexture(material.map);
      const { program, at } = depthProgramOf(material);
      state.useProgram(program);
      state.activeTexture(gl.TEXTURE0);
      state.bindTexture(gl.TEXTURE_2D, properties.get(material.map).__webglTexture);
      gl.uniform1i(at.map, 0);
      gl.uniform1f(at.alphaTest, material.alphaTest + STRICTER);
      gl.uniform1f(at.uTime, uTime.value);
      gl.uniform1f(at.uWind, uWind.value);
      gl.uniformMatrix4fv(at.modelViewMatrix, false, range.modelView.elements);
      gl.uniformMatrix4fv(at.projectionMatrix, false, camera.projectionMatrix.elements);
      draw(program, mesh, range);
    }
    state.setPolygonOffset(false);
    state.buffers.color.setMask(true);
  }

  return {
    begin(scene, camera) {
      if (pass === info.render.frame && eye === camera) return; // a mirror may draw in the middle of the main view
      pass = info.render.frame;
      eye = camera;
      keepingVertexArray(() => {
        collect(scene, camera);
        layDepth(camera);
      });
    },
    shade(mesh) {
      const range = visible.get(mesh);
      if (!range) return;
      keepingVertexArray(() => draw(properties.get(mesh.material).currentProgram.program, mesh, range));
    },
  };
}

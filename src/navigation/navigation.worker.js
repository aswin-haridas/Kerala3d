import { createGrid } from '../geometry/grid.js';
import { tileKey } from '../world/tiles.js';
import wasmUrl from './navigation.wasm?url';

const nodes = [];
const grid = createGrid(12);
let solver;
let distances;
let next;

function buildGraph({ lines, playable, openings }) {
  const allowed = new Set(playable);
  const edges = [];
  function connect(a, b) {
    const cost = Math.max(0.01, Math.hypot(a.x - b.x, a.z - b.z));
    edges[a.id].push([b.id, cost]);
    edges[b.id].push([a.id, cost]);
  }
  for (const [line, { points, side }] of lines.entries()) {
    let previous;
    for (const [x, z, y = 0] of points) {
      if (!allowed.has(tileKey(x, z))) {
        previous = null;
        continue;
      }
      const node = { id: nodes.length, x, z, y, side, line };
      nodes.push(node);
      edges.push([]);
      if (previous) connect(previous, node);
      previous = node;
      for (const other of grid.near(x, z)) {
        if (other.line === line || Math.abs(y - other.y) > 1.3) continue;
        const crossing = side && other.side;
        if (crossing && !openings.some(([a, b]) => Math.hypot(a - x, b - z) < 8)) continue;
        const reach = crossing ? 14 : side || other.side ? 6 : 3.6;
        if (Math.hypot(other.x - x, other.z - z) <= reach) connect(node, other);
      }
      grid.add(node, x, z, 14);
    }
  }
  const count = edges.reduce((sum, list) => sum + list.length, 0);
  const start = solver.init(nodes.length, count);
  const memory = solver.memory.buffer;
  const offsets = new Int32Array(memory, start, nodes.length + 1);
  const ids = new Int32Array(memory, solver.edgeIds(), count);
  const weights = new Float32Array(memory, solver.weights(), count);
  next = new Int32Array(memory, solver.directions(), nodes.length);
  let i = 0;
  edges.forEach((list, index) => {
    offsets[index] = i;
    for (const [id, cost] of list) {
      ids[i] = id;
      weights[i++] = cost;
    }
  });
  offsets[nodes.length] = i;
}

function nearest([x, z, y], candidates) {
  let best;
  let gap = Infinity;
  for (const node of candidates) {
    const d = Math.hypot(node.x - x, node.z - z, y === undefined ? 0 : (node.y - y) * 3);
    if (d < gap) {
      best = node;
      gap = d;
    }
  }
  return best;
}

let ready;
self.onmessage = async ({ data }) => {
  if (data.lines) {
    ready = fetch(wasmUrl).then(r => r.arrayBuffer()).then(bytes =>
      WebAssembly.instantiate(bytes, { env: { abort() { throw new Error('Routing failed'); } } })
    ).then(({ instance }) => {
      solver = instance.exports;
      buildGraph(data);
    }).catch(() => self.postMessage({ failed: true }));
    return;
  }
  await ready;
  if (!solver) return;
  const { origin, target, revision } = data;
  if (target) {
    const dest = nearest(target, nodes);
    distances = new Float64Array(solver.memory.buffer, solver.solve(dest.id), nodes.length);
  }
  const local = grid.near(origin[0], origin[1]);
  const start = nearest(origin, local.length ? local : nodes);
  const path = [];
  if (Number.isFinite(distances[start.id])) {
    for (let i = start.id; i >= 0; i = next[i]) {
      const { x, z, y } = nodes[i];
      path.push([x, z, y]);
    }
  }
  self.postMessage({ revision, path, distance: distances[start.id] });
};

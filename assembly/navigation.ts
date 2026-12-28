// Graph stored as CSR. Each undirected edge has two entries.
let offsets!: StaticArray<i32>;
let neighbours!: StaticArray<i32>;
let costs!: StaticArray<f32>;
let queue!: StaticArray<i32>;
let queued!: StaticArray<u8>;
let distances!: StaticArray<f64>;
let next!: StaticArray<i32>;

export function init(nodes: i32, edges: i32): usize {
  offsets = new StaticArray<i32>(nodes + 1);
  neighbours = new StaticArray<i32>(edges);
  costs = new StaticArray<f32>(edges);
  queue = new StaticArray<i32>(nodes + 1);
  queued = new StaticArray<u8>(nodes);
  distances = new StaticArray<f64>(nodes);
  next = new StaticArray<i32>(nodes);
  return changetype<usize>(offsets);
}

export function edgeIds(): usize { return changetype<usize>(neighbours); }
export function weights(): usize { return changetype<usize>(costs); }
export function directions(): usize { return changetype<usize>(next); }

// Relax from the destination once so moving the car only requires a path lookup.
export function solve(target: i32): usize {
  distances.fill(Infinity);
  next.fill(-1);
  distances[target] = 0;
  queue[0] = target;
  queued[target] = 1;
  let head = 0;
  let tail = 1;
  while (head != tail) {
    const node = queue[head];
    head = (head + 1) % queue.length;
    queued[node] = 0;
    for (let i = offsets[node]; i < offsets[node + 1]; i++) {
      const other = neighbours[i];
      const distance = distances[node] + costs[i];
      if (distance >= distances[other]) continue;
      distances[other] = distance;
      next[other] = node;
      if (queued[other]) continue;
      queued[other] = 1;
      queue[tail] = other;
      tail = (tail + 1) % queue.length;
    }
  }
  return changetype<usize>(distances);
}

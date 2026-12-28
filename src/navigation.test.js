import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Wasm routing chooses the shorter detour, resets on retarget and leaves isolated nodes unreachable', async () => {
  const bytes = await readFile(new URL('./navigation.wasm', import.meta.url));
  const { instance } = await WebAssembly.instantiate(bytes, { env: { abort: assert.fail } });
  const wasm = instance.exports;
  const base = wasm.init(4, 6);
  const memory = wasm.memory.buffer;
  new Int32Array(memory, base, 5).set([0, 2, 4, 6, 6]);
  new Int32Array(memory, wasm.edgeIds(), 6).set([1, 2, 0, 2, 0, 1]);
  new Float32Array(memory, wasm.weights(), 6).set([2, 9, 2, 3, 9, 3]);
  const distances = new Float64Array(memory, wasm.solve(2), 4);
  const next = new Int32Array(memory, wasm.directions(), 4);
  assert.deepEqual([...distances], [5, 3, 0, Infinity]);
  assert.deepEqual([...next], [1, 2, -1, -1]);
  wasm.solve(0);
  assert.deepEqual([...distances], [0, 2, 5, Infinity]);
  assert.deepEqual([...next], [-1, 0, 1, -1]);
});

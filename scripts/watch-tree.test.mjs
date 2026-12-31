import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('reports adds, edits, atomic saves, replaced folders and deletes', { timeout: 15000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'tree-')), f = (...p) => join(root, ...p)
  mkdirSync(f('src')); writeFileSync(f('src/a.txt'), 'a'); mkdirSync(f('node_modules'))
  const srv = spawn(process.execPath, [join(import.meta.dirname, 'watch-tree.mjs'), root], { env: { ...process.env, PORT: 0 } })
  t.after(() => { srv.kill(); rmSync(root, { recursive: true }) })
  let out = ''
  while (!/http:\S+\n/.test(out)) out += (await once(srv.stdout, 'data'))[0]
  const base = out.match(/http:\S+/)[0]
  const reader = (await fetch(base + '/events')).body.pipeThrough(new TextDecoderStream()).getReader()
  await reader.read()
  const step = async fn => { fn(); const { value } = await reader.read(); return JSON.parse(value.slice(6)).events.map(e => `${e.kind} ${e.path} ${e.delta}`) }
  const ls = async p => fetch(base + '/ls?p=' + encodeURIComponent(p))

  assert.deepEqual((await step(() => writeFileSync(f('src/b.txt'), 'b'))).sort(), ['added src/b.txt 1'].sort())
  assert.deepEqual((await step(() => writeFileSync(f('src/b.txt'), 'bb'))).sort(), ['changed src/b.txt 0'].sort())
  assert.deepEqual((await step(() => { writeFileSync(f('src/tmp'), 'c'); renameSync(f('src/tmp'), f('src/b.txt')) })).sort(), ['changed src/b.txt 0'].sort())
  assert.deepEqual((await step(() => { rmSync(f('src'), { recursive: true }); mkdirSync(f('src')); writeFileSync(f('src/new.txt'), '') })).sort(), ['deleted src/a.txt -1', 'deleted src/b.txt -1', 'changed src 1'].sort())
  assert.deepEqual((await step(() => writeFileSync(f('src/again.txt'), ''))).sort(), ['added src/again.txt 1'].sort())
  assert.equal((await (await ls('')).json()).count, 2)
  assert.deepEqual((await step(() => rmSync(f('src'), { recursive: true }))).sort(), ['deleted src/again.txt -1', 'deleted src/new.txt -1', 'deleted src 0'].sort())
  assert.equal((await ls('../')).status, 404)
  assert.equal((await ls('node_modules')).status, 404)
})

// Live folder tree. Usage: node scripts/watch-tree.mjs [folder]   (PORT=4777)
import http from 'node:http'
import { watch, readdirSync, readFileSync, lstatSync } from 'node:fs'
import { join, resolve, basename } from 'node:path'

const ROOT = resolve(process.argv[2] ?? '.')
const PORT = Number(process.env.PORT ?? 4777)
const SKIP = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', 'site-packages'])
const MAX_ROWS = 500, MAX_BATCH = 500

const index = new Map() // relative folder -> { watcher, files:Set, dirs:Set }
const clients = new Set()
const pending = new Map() // relative path -> [folder, name, was it a create/delete/move]
let unwatched = 0

const rel = (d, n) => (d ? d + '/' + n : n)
const stat = p => { try { return lstatSync(join(ROOT, p)) } catch { return null } }

// Watch before reading, so nothing created in between is missed. Returns the file count.
function walk(d) {
  const node = { watcher: null, files: new Set(), dirs: new Set() }
  try {
    node.watcher = watch(join(ROOT, d), (type, name) => name && queue(d, name, type === 'rename'))
    node.watcher.on('error', () => {})
  } catch { unwatched++ }
  let entries
  try { entries = readdirSync(join(ROOT, d), { withFileTypes: true }) } catch { node.watcher?.close(); return 0 }
  index.set(d, node)
  let count = 0
  for (const e of entries) {
    if (!e.isDirectory()) { node.files.add(e.name); count++; continue }
    node.dirs.add(e.name)
    if (!SKIP.has(e.name)) count += walk(rel(d, e.name))
  }
  return count
}

function drop(d) {
  const node = index.get(d)
  if (!node) return 0
  node.watcher?.close()
  index.delete(d)
  let count = node.files.size
  for (const n of node.dirs) count += drop(rel(d, n))
  return count
}

function total(d) {
  const node = index.get(d)
  if (!node) return 0
  let count = node.files.size
  for (const n of node.dirs) count += total(rel(d, n))
  return count
}

function queue(d, name, moved) {
  if (SKIP.has(name)) return
  if (!pending.size) setTimeout(flush, 200)
  const p = rel(d, name)
  pending.set(p, [d, name, moved || !!pending.get(p)?.[2]])
}

// ponytail: an inotify queue overflow would lose events; reloading a folder re-reads the disk
function flush() {
  const batch = [...pending]
  pending.clear()
  const events = []
  for (const [path, [d, name, moved]] of batch) {
    const node = index.get(d)
    if (!node) continue
    const s = stat(path), isDir = !!s?.isDirectory()
    const wasDir = node.dirs.has(name), known = wasDir || node.files.has(name)
    if (!s && !known) continue
    if (isDir && wasDir && !moved) continue // only attributes changed
    let delta = 0
    if (!isDir || !wasDir || moved) {
      if (wasDir) delta -= drop(path)
      else if (known) delta--
      node.dirs.delete(name); node.files.delete(name)
      if (isDir) { node.dirs.add(name); delta += walk(path) }
      else if (s) { node.files.add(name); delta++ }
    }
    events.push({ path, kind: !s ? 'deleted' : known ? 'changed' : 'added', dir: s ? isDir : wasDir, size: s?.size, delta, swap: known && !!s && (isDir || wasDir) })
  }
  if (events.length) send({ folders: index.size, unwatched, total: events.length, resync: events.length > MAX_BATCH, events: events.slice(0, MAX_BATCH) })
}

const send = msg => { for (const c of clients) c.write('data: ' + JSON.stringify(msg) + '\n\n') }

function list(d) {
  const node = index.get(d)
  const sort = set => [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const files = sort(node.files)
  return {
    root: basename(ROOT), folders: index.size, unwatched, count: total(d),
    dirs: sort(node.dirs).map(name => {
      const p = rel(d, name), kids = [...index.get(p)?.dirs ?? []].map(n => ({ name: n, count: total(rel(p, n)) }))
      return { name, skipped: !index.has(p), count: total(p), kids }
    }),
    files: files.slice(0, MAX_ROWS).map(name => ({ name, size: stat(rel(d, name))?.size })),
    own: files.length, more: Math.max(0, files.length - MAX_ROWS),
  }
}

console.time('indexed')
const count = walk('')
console.timeEnd('indexed')

const server = http.createServer((req, res) => {
  const { port } = server.address()
  // Local only: the Host check stops other websites reaching this through DNS rebinding.
  if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host)) return res.writeHead(403).end()
  const url = new URL(req.url, 'http://localhost')
  if (url.pathname === '/') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(readFileSync(join(import.meta.dirname, 'watch-tree.html')))
  if (url.pathname === '/ls') {
    const p = url.searchParams.get('p') ?? ''
    if (!index.has(p)) return res.writeHead(404).end() // only indexed folders, so no path escapes ROOT
    return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(list(p)))
  }
  if (url.pathname === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }).write(':ok\n\n')
    clients.add(res)
    return req.on('close', () => clients.delete(res))
  }
  res.writeHead(404).end()
}).listen(PORT, '127.0.0.1', () => console.log(`${count} files in ${index.size} folders, ${unwatched} not watched: http://localhost:${server.address().port}`))

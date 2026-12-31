// The server sends each picture slowly but many at once, and browsers open only six connections to one name.
const HOSTS = ['a', 'b', 'c', 'd'].map((name) => `https://${name}.tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g`);
const AT_ONCE = 20;
const KEEP_IMAGES = 420;
const RETRY_MS = 15000;

const keyOf = (column, row, zoom) => `${zoom}/${row}/${column}`;
export const tileUrl = (column, row, zoom) => `${HOSTS[(column + row) % HOSTS.length]}/${keyOf(column, row, zoom)}.jpg`;

async function fetchPicture(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Satellite picture ${response.status}`);
  return createImageBitmap(await response.blob()); // decoded away from the main thread
}

/** Satellite pictures for everything that draws them. Each user lists the ones it wants now, most urgent first. */
export function createTileStore(load = fetchPicture) {
  const pictures = new Map();
  const failed = new Map();
  const loading = new Map();
  const wants = new Map();

  function next() {
    const wanted = new Map();
    const lists = [...wants];
    const longest = Math.max(0, ...lists.map(([, tiles]) => tiles.length));
    for (let i = 0; i < longest; i++) for (const [onChange, tiles] of lists) if (tiles[i]) wanted.set(keyOf(...tiles[i]), [tiles[i], onChange]);
    // A picture nobody looks at any more gives its place to one that somebody does.
    for (const [key, controller] of loading) if (!wanted.has(key)) {
      loading.delete(key);
      controller.abort();
    }
    for (const [key, [tile, onChange]] of wanted) {
      if (loading.size >= AT_ONCE) return;
      if (!loading.has(key) && !pictures.has(key) && !(failed.get(key) > performance.now())) start(key, tile, onChange);
    }
  }

  async function start(key, tile, onChange) {
    const controller = new AbortController();
    loading.set(key, controller);
    try {
      const picture = await load(tileUrl(...tile), controller.signal);
      pictures.set(key, picture);
      failed.delete(key);
      const spare = new Set([...wants.values()].flat().map((wanted) => keyOf(...wanted)));
      for (const [old, image] of pictures) {
        if (pictures.size <= KEEP_IMAGES) break;
        if (spare.has(old)) continue;
        pictures.delete(old);
        image.close?.();
      }
    } catch {
      if (controller.signal.aborted) return;
      failed.set(key, performance.now() + RETRY_MS);
      setTimeout(next, RETRY_MS + 50);
    } finally {
      if (loading.get(key) === controller) loading.delete(key);
    }
    onChange();
    next();
  }

  return {
    get(column, row, zoom) {
      const key = keyOf(column, row, zoom);
      const picture = pictures.get(key);
      if (!picture) return null;
      pictures.delete(key); // the ones used last are kept longest
      pictures.set(key, picture);
      return picture;
    },
    hasFailed: (column, row, zoom) => failed.has(keyOf(column, row, zoom)),
    want(onChange, tiles) {
      wants.set(onChange, tiles);
      next();
    },
  };
}

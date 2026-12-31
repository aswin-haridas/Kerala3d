import index from '../world/kerala.json' with { type: 'json' };

const SQUARE = index.cellSize;
const PACK = SQUARE * 4;
const packs = new Set(index.groups);
const PACKS_AT_ONCE = 6;
const KEEP_PACKS = 120;
const RETRY_MS = 15000;
export const LANES_BELOW = 9; // metres a pixel: closer than this, every lane shows
const OVERVIEW_GRID = 4; // metres, as in scripts/build-road-overview.py
const [MAIN, HIGHWAY] = [60, 70]; // decimetres

const KINDS = {
  highway: { from: HIGHWAY, color: '#ffd27a', edge: '#7a5312', real: 11, thin: 2.4 },
  main: { from: MAIN, color: '#ffffff', edge: '#3c4a50', real: 8, thin: 1.5 },
  lane: { from: 0, color: 'rgba(255, 255, 255, 0.8)', real: 4.5, thin: 0.9 },
};
const kindOf = (width) => Object.keys(KINDS).find((name) => width >= KINDS[name].from);

/** How wide a road is drawn, in screen pixels, or 0 when it is too small to show. */
export function strokeWidth(kind, metresPerPixel) {
  const { real, thin } = KINDS[kind];
  if (kind === 'lane' && metresPerPixel >= LANES_BELOW) return 0;
  if (kind === 'main' && metresPerPixel > 420) return 0;
  const far = metresPerPixel > 60 ? Math.max(0.35, (60 / metresPerPixel) ** 0.6) : 1;
  return Math.max(real / metresPerPixel, thin * far);
}

function group(lines) {
  const cells = new Map();
  for (const { width, points } of lines) {
    const key = `${Math.floor(points[0] / PACK / 5)}_${Math.floor(points[1] / PACK / 5)}`;
    if (!cells.has(key)) cells.set(key, { box: [Infinity, -Infinity, Infinity, -Infinity], paths: {} });
    const { box, paths } = cells.get(key);
    const path = (paths[kindOf(width)] ??= new Path2D());
    for (let i = 0; i < points.length; i += 2) {
      const [x, z] = [points[i], points[i + 1]];
      if (i) path.lineTo(x, z);
      else path.moveTo(x, z);
      box[0] = Math.min(box[0], x);
      box[1] = Math.max(box[1], x);
      box[2] = Math.min(box[2], z);
      box[3] = Math.max(box[3], z);
    }
  }
  return [...cells.values()];
}

/** Lines of the statewide file: each is a width, then steps along the road. */
export function readOverview(lines) {
  return lines.map(([width, ...steps]) => {
    let [x, z] = [0, 0];
    return { width, points: steps.map((step, i) => (i % 2 ? (z += step) : (x += step)) * OVERVIEW_GRID) };
  });
}

async function read(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
}

/** Draws roads and district borders for a stretch of map. `folder` is where the Kerala packs are. */
export function createRoadPainter(folder, onChange) {
  const loaded = new Map();
  let loading = 0;
  let overview = [];
  let borders = new Path2D();
  const retry = (load) => load().then(onChange, (error) => {
    console.error(error);
    setTimeout(() => retry(load), RETRY_MS);
  });
  retry(async () => { overview = group(readOverview(await read(`${folder}roads.bin`))); });
  retry(async () => {
    const response = await fetch(`${folder}names.json`);
    if (!response.ok) throw new Error(`names.json: ${response.status}`);
    const path = new Path2D();
    for (const line of (await response.json()).borders) for (let i = 0; i < line.length; i += 2) path[i ? 'lineTo' : 'moveTo'](line[i], line[i + 1]);
    borders = path;
  });

  async function load(name) {
    loading++;
    loaded.set(name, {});
    try {
      const records = Object.values(await read(`${folder}${name}.bin`)).flat().filter(([width]) => width > 0);
      loaded.set(name, { cells: group(records.map(([width, ...points]) => ({ width, points: points.map((n) => n / 10) }))) });
    } catch (error) {
      console.error(error);
      loaded.set(name, { retryAt: performance.now() + RETRY_MS });
    } finally {
      loading--;
      onChange();
    }
  }

  /** The detailed squares in view, or null while any of them is still on its way. */
  function detailed({ x0, x1, z0, z1 }) {
    const names = [];
    for (let i = Math.floor(x0 / PACK); i <= Math.floor(x1 / PACK); i++) for (let j = Math.floor(z0 / PACK); j <= Math.floor(z1 / PACK); j++) names.push([i, j]);
    const middle = [(x0 + x1) / 2 / PACK - 0.5, (z0 + z1) / 2 / PACK - 0.5];
    names.sort((a, b) => Math.hypot(a[0] - middle[0], a[1] - middle[1]) - Math.hypot(b[0] - middle[0], b[1] - middle[1]));
    const cells = [];
    let whole = true;
    for (const name of names.map((pair) => pair.join('_')).filter((name) => packs.has(name))) {
      const entry = loaded.get(name);
      if ((!entry || entry.retryAt < performance.now()) && loading < PACKS_AT_ONCE) load(name);
      if (!entry?.cells) {
        whole = false;
        continue;
      }
      loaded.delete(name);
      loaded.set(name, entry);
      cells.push(...entry.cells);
    }
    for (const [name, { cells: held }] of loaded) {
      if (loaded.size <= KEEP_PACKS) break;
      if (held) loaded.delete(name);
    }
    return { cells, whole };
  }

  return (ctx, view, ratio) => {
    const { x0, x1, z0, z1, metresPerPixel } = view;
    const near = metresPerPixel * ratio < LANES_BELOW ? detailed(view) : { cells: [], whole: false };
    const cells = [...(near.whole ? [] : overview), ...near.cells].filter(({ box }) => box[0] < x1 && box[1] > x0 && box[2] < z1 && box[3] > z0);
    const scale = 1 / metresPerPixel;
    ctx.setTransform(scale, 0, 0, scale, -x0 * scale, -z0 * scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const css = metresPerPixel * ratio;
    const stroke = (kind, color, extra) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = (strokeWidth(kind, css) + extra) * css;
      for (const { paths } of cells) if (paths[kind]) ctx.stroke(paths[kind]);
    };
    const shown = Object.keys(KINDS).filter((kind) => strokeWidth(kind, css)).reverse();
    if (css < 60) for (const kind of shown) if (KINDS[kind].edge) stroke(kind, KINDS[kind].edge, 1.6);
    for (const kind of shown) stroke(kind, KINDS[kind].color, 0);
    for (const [color, width] of [['rgba(10, 20, 26, 0.65)', 4], ['#ffffff', 1.6]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * css;
      ctx.setLineDash([7 * css, 5 * css]);
      ctx.stroke(borders);
    }
    ctx.setLineDash([]);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };
}

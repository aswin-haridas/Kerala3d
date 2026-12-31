import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { createRandom } from '../src/geometry/shapes.js';
import { inHighRanges } from '../src/offroad/region.js';
import { seedFrom } from '../src/world/infill.js';

const ROOT = new URL('../', import.meta.url);
const SHOPFRONTS = new URL('src/world/shopfronts.json', ROOT);
const STYLES = new URL('public/kerala/styles.json', ROOT);
const readJson = (file) => JSON.parse(readFileSync(file));

// Four groups each, so that no tile shares its colours with any of the eight around it.
const AWNINGS = [
  [['#0F5E56', '#F2E3BC'], ['#8B2E1F', '#F5E6C8'], ['#2B3A67', '#E3A72F'], ['#D9A441', '#1E4A3C'], ['#4A5A24', '#F4EAD0']],
  [['#1E5A3C', '#F0D48A'], ['#7A1F2B', '#F2E8C9'], ['#1E4D6B', '#F5E7C4'], ['#A8471F', '#F7EBCB'], ['#54616A', '#F4DE9C']],
  [['#1B4332', '#E9B44C'], ['#9E3B2E', '#EFE3C2'], ['#274060', '#F2E3C6'], ['#5A2A4E', '#E8C66A'], ['#E0B25A', '#6B2438']],
  [['#1A6670', '#F7EED3'], ['#6B1F2A', '#E8B64A'], ['#33602F', '#F7F0DC'], ['#7C4A21', '#F3DDA6'], ['#C9CBB8', '#1F5A54']],
];
const PROPS = ['planter', 'bench', 'barrel'];
const STRIPES = [2, 2, 3, 3, 3, 4, 4, 5];

const LIMEWASH = ['#EFE6D0', '#E9DFC6', '#F2E7D2', '#E4DDCB', '#EDE0BE', '#DCD6C8'];
const WARM = [
  ['#D9B878', '#E2C99B', '#CFA96B'],
  ['#D8B98C', '#E8CF9A', '#C9A45B'],
  ['#E6CDA3', '#D2A25E', '#DCC08A'],
  ['#CDBF9E', '#E4B48C', '#D9B96A'],
];
const EARTH = ['#CE8E7A', '#C98F7F', '#D9A8A3', '#C48B6A', '#D8A48F', '#B9806B'];
const COOL = [
  ['#8FA8A0', '#A9BDB0', '#7FA695'],
  ['#9FB0C3', '#A7BCC4', '#8FA9B8'],
  ['#A8B89A', '#9AA88F', '#B4BD9C'],
  ['#B0A8C0', '#C3B8C6', '#93BDB0'],
];
const TILES = ['#A14D3B', '#9C563C', '#8F4A32', '#A65A3E', '#B06A45', '#7E4430'];
const SHEETS = ['#75827A', '#6B7A7A', '#7D8A8A', '#8A969B', '#5F6B70', '#8C8478'];
const TRIMS = ['#3C6868', '#5C3D2E', '#2F5D50', '#6E2F35', '#3A5560', '#7A4A2B', '#43576B', '#E8E0CC'];

const pick = (list, random) => list[Math.floor(random() * list.length)];
const groupOf = (key) => {
  const [i, j] = key.split('_').map(Number);
  return (i & 1) + (j & 1) * 2;
};

/** One small step lighter or darker for a whole entry; few steps, so that the file still compresses well. */
function weather(random) {
  const shift = pick([-8, -4, 0, 4, 8], random);
  return (color) => `#${color.match(/\w\w/g)
    .map((part) => Math.max(0, Math.min(255, parseInt(part, 16) + shift)).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export function makeShopfront(key) {
  const random = createRandom(seedFrom(`shop ${key}`));
  const [canopy, trim] = pick(AWNINGS[groupOf(key)], random).map(weather(random));
  return { canopy, trim, prop: pick(PROPS, random), stripes: pick(STRIPES, random), side: random() < 0.5 ? -1 : 1 };
}

function palmDensity(key, roadKm) {
  const [x, z] = key.split('_').map((n) => (Number(n) + 0.5) * 4160);
  if (inHighRanges(x, z)) return 0;
  const palms = roadKm > 14 ? 0 : roadKm > 8 ? 1 : roadKm > 4 ? 2 : 3;
  return inHighRanges(x, z, 8000) ? Math.min(palms, 1) : palms;
}

/** `roadKm` is the length of road in an average square kilometre of the area, which shows how built up it is. */
export function makeArea(key, roadKm) {
  const random = createRandom(seedFrom(`area ${key}`));
  const aged = weather(random);
  const group = groupOf(key);
  const isTown = roadKm > 8;
  return {
    walls: [pick(LIMEWASH, random), pick(WARM[group], random), pick(EARTH, random), pick(COOL[group], random)].map(aged),
    roofs: [pick(isTown && random() < 0.4 ? SHEETS : TILES, random), pick(SHEETS, random)].map(aged),
    trim: aged(pick(TRIMS, random)),
    trees: palmDensity(key, roadKm),
  };
}

export function roadKmOf(key) {
  const file = new URL(`public/kerala/${key}.bin`, ROOT);
  if (!existsSync(file)) return 0;
  const cells = Object.values(JSON.parse(gunzipSync(readFileSync(file))));
  let length = 0;
  for (const road of cells.flat().filter(([value]) => value > 0)) {
    for (let i = 3; i < road.length; i += 2) length += Math.sqrt((road[i] - road[i - 2]) ** 2 + (road[i + 1] - road[i - 1]) ** 2);
  }
  return length / 10000 / cells.length;
}

export function fillMissing(entries, keys, make) {
  const missing = keys.filter((key) => !Object.hasOwn(entries, key));
  return { filled: { ...entries, ...Object.fromEntries(missing.map((key) => [key, make(key)])) }, added: missing.length };
}

function fillFile(file, keys, make) {
  const { filled, added } = fillMissing(readJson(file), keys, make);
  if (added) writeFileSync(file, `${JSON.stringify(filled, null, 2)}\n`);
  console.log(`${file.pathname.split('/').at(-1)}: added ${added}, now ${Object.keys(filled).length}`);
}

function main() {
  fillFile(SHOPFRONTS, readJson(new URL('src/world/geo.json', ROOT)).tiles, makeShopfront);
  fillFile(STYLES, readJson(new URL('src/world/kerala.json', ROOT)).groups, (key) => makeArea(key, roadKmOf(key)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createCorridor, describeUse, LAND } from './corridor.mjs';
import { densify, round, simplify, toWorld } from './geometry.mjs';
import { closestOnLine } from '../src/polyline.js';
import { TILE, tileKey, tileNeighbours } from '../src/tiles.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = process.argv[2] && path.resolve(process.argv[2]);
if (!base || path.join(base, 'src') === path.join(root, 'src')) {
  throw new Error('Supply a separate checkout containing the original map and textures.');
}
const at = (file) => path.join(root, file);
const fromBase = (file) => path.join(base, file);
const read = (file) => JSON.parse(fs.readFileSync(file));
const write = (file, content) => fs.writeFileSync(at(file), JSON.stringify(content));

const geo = read(fromBase('src/geo.json'));
if (geo.medianOpenings) throw new Error('The base checkout already includes the BMC extension.');
const { route, spine, turnLinks, elements } = read(at('references/osm-bmc.json'));
const originalTiles = new Set(geo.tiles);
const playable = new Set(geo.playable);
const pathTiles = new Set(spine.flatMap((line) => densify(line.map(toWorld), 30).flatMap(([x, z]) => (
  [-150, 0, 150].flatMap((dx) => [-150, 0, 150].map((dz) => tileKey(x + dx, z + dz)))
))));
pathTiles.forEach((key) => playable.add(key));
const tiles = new Set([...playable, ...[...playable].flatMap(tileNeighbours)]);
const roads = geo.roads;
const highway = [geo.highwayEast, geo.highwayWest];
const baseRoads = roads.map(({ points }) => points).concat(highway);
const widths = {
  primary: 7.5, secondary: 5.6, tertiary: 5.6, unclassified: 5.2,
  residential: 3.8, living_street: 3.4, service: 4.4,
  primary_link: 6, secondary_link: 5.6, tertiary_link: 5.6,
};
const osm = [...new Map([
  ...read(at('references/osm-corridor.json')), ...elements,
].map((element) => [`${element.type}${element.id}`, element])).values()];
const ways = osm.filter((e) => e.type === 'way').map((e) => ({ ...e, pts: e.geometry.map(toWorld) }));
const isCovered = ([x, z]) => tiles.has(tileKey(x, z));
const isExisting = ([x, z]) => baseRoads.some((line) => closestOnLine(x, z, line).distance < 2.2);
const onRoute = new Set(route);
const extension = [];
for (const { id, tags, pts } of ways) {
  const width = widths[tags.highway];
  if (!width || tags.access === 'private' || tags.access === 'no' || !pts.some(isCovered)) continue;
  const required = onRoute.has(id);
  if (!required && !pts.some(([x, z]) => pathTiles.has(tileKey(x, z)) && !originalTiles.has(tileKey(x, z)))) continue;
  const fine = densify(pts, 6);
  let run = [];
  function addRun() {
    if (run.length > 1) {
      extension.push({
        name: tags.name || '', width, pavers: tags.surface === 'paving_stones',
        points: simplify(run, 0.25).map((p) => p.map((v) => round(v))),
      });
    }
    run = [];
  }
  fine.slice(1).forEach((b, i) => {
    const a = fine[i];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!isCovered(mid) || isExisting(mid)) {
      addRun();
      return;
    }
    if (!run.length) run.push(a);
    run.push(b);
  });
  addRun();
}
geo.roads = [...roads, ...extension];
geo.medianOpenings = turnLinks.map((id) => {
  const { pts } = ways.find((way) => way.id === id);
  const [a, b] = [pts[0], pts.at(-1)];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2].map((v) => round(v));
});
geo.playable = [...playable];
geo.tiles = [...tiles];
const college = elements.find((e) => e.type === 'node' && e.id === 4292039989);
const junction = read(at('references/osm.json')).find((e) => e.id === 4291964894);
geo.corridorLandmarks = [college, junction].map((e) => toWorld(e.geometry[0]).map((v) => round(v)));

const contents = new Map([...tiles].map((key) => [
  key, originalTiles.has(key) ? read(fromBase(`public/tiles/${key}.json`)) : { buildings: [], trees: [] },
]));
const run = (command, args, options) => execFileSync(command, args, options);
function originalPixels(name) {
  const img = fromBase(`public/textures/${name}.webp`);
  const [width, height] = run('magick', ['identify', '-format', '%w %h', img]).toString().split(' ').map(Number);
  const pixels = run('magick', [img, '-depth', '8', 'rgb:-'], { maxBuffer: width * height * 3 + 1024 });
  const { x0, x1, z0, z1 } = geo.bounds;
  return ([x, z]) => {
    const col = Math.floor((x - x0) * width / (x1 - x0));
    const row = Math.floor((z - z0) * height / (z1 - z0));
    const start = (row * width + col) * 3;
    return pixels.subarray(start, start + 3);
  };
}
const inOriginal = ([x, z]) => originalTiles.has(tileKey(x, z));
const originalLandAt = originalPixels('landcover');
const originalMapAt = originalPixels('minimap');
let seed = 11357;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const corridor = createCorridor({
  tiles, ways, osm, roads: geo.roads, highway, metroMain: geo.metroMain,
  railTracks: geo.railTracks, railSidings: geo.railSidings, water: geo.water, streams: geo.streams,
  yard: geo.yard, random, LAND, describeUse,
  inHome: inOriginal, homeLandAt: originalLandAt,
  homeBuildings: [...contents.values()].flatMap(({ buildings }) => buildings),
});
corridor.buildings.forEach((b) => contents.get(tileKey(b.x, b.z)).buildings.push(b));
corridor.trees.forEach((tree) => contents.get(tileKey(tree[0], tree[1]))?.trees.push(tree));
corridor.writeImages(run, at, geo.roads, (p) => inOriginal(p) ? originalMapAt(p) : undefined);
run('magick', [at('public/textures/minimap.webp'), '-resize', '1000x1000', '-quality', '86', at('public/textures/minimap-small.webp')]);
geo.bounds = corridor.bounds;
write('src/geo.json', geo);
contents.forEach((content, key) => write(`public/tiles/${key}.json`, content));
console.log({ tiles: tiles.size, roadsAdded: extension.length, mappedBuildingsAdded: corridor.mapped });

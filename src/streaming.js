import * as THREE from 'three';
import { createDistanceCuller, release } from './batch.js';
import { createColliders } from './grid.js';
import { tileCentre } from './tiles.js';
import { buildBuildings, buildDistantBuildings } from './zones/buildings.js';
import { buildDistantTrees, buildNearPlants } from './zones/plants.js';
import { buildCulverts, buildPowerLines } from './zones/roads.js';

const DETAIL_RANGE = 560;
const DROP_RANGE = 700;
const DOWNLOADS_AT_ONCE = 6;

function* buildDetail(tile, context) {
  const { group, content, key } = tile;
  const buildings = yield* buildBuildings(group, context, key, content.buildings);
  buildPowerLines(group, context, key);
  yield;
  buildCulverts(group, context, key);
  yield;
  yield* buildNearPlants(group, context, { key, trees: content.trees, buildings });
}

export function createTileStream(scene, world, keys) {
  const tiles = keys.map((key) => {
    const [x, z] = tileCentre(key);
    return { key, x, z, state: 'unloaded', content: null, distance: Infinity, colliders: null, culler: createDistanceCuller() };
  });
  const withDetail = new Set();
  let downloads = 0;
  let job = null;

  async function download(tile) {
    tile.state = 'downloading';
    downloads++;
    try {
      const response = await fetch(`tiles/${tile.key}.json`, { priority: tile.distance < DETAIL_RANGE ? 'high' : 'low' });
      if (!response.ok) throw new Error(`Map square ${tile.key}: ${response.status}`);
      tile.content = await response.json();
      tile.state = 'downloaded';
    } catch (error) {
      console.error(error);
      tile.state = 'failed';
    } finally {
      downloads--;
    }
  }

  function* addOutline(tile) {
    tile.state = 'outlining';
    tile.outline = new THREE.Group();
    const context = { ...world, culler: tile.culler };
    buildDistantBuildings(tile.outline, context, tile.content.buildings);
    yield;
    tile.treeline = new THREE.Group();
    yield* buildDistantTrees(tile.treeline, context, tile.content.trees);
    scene.add(tile.outline, tile.treeline);
    tile.state = 'outlined';
  }

  function* addDetail(tile) {
    tile.state = 'building';
    tile.group = new THREE.Group();
    tile.colliders = createColliders();
    tile.detailCuller = createDistanceCuller();
    yield* buildDetail(tile, { ...world, culler: tile.detailCuller, colliders: tile.colliders });
    scene.add(tile.group);
    tile.outline.visible = false;
    tile.state = 'detailed';
    withDetail.add(tile);
  }

  function dropDetail(tile) {
    scene.remove(tile.group);
    release(tile.group, world.animatables.signMats);
    Object.assign(tile, { group: null, colliders: null, detailCuller: null, state: 'outlined' });
    tile.outline.visible = true;
    withDetail.delete(tile);
  }

  function nextJob() {
    const waiting = tiles.filter((tile) => tile.state === 'downloaded' || (tile.state === 'outlined' && tile.distance < DETAIL_RANGE));
    if (waiting.length === 0) return null;
    const nearest = waiting.reduce((a, b) => (b.distance < a.distance ? b : a));
    return nearest.state === 'downloaded' ? addOutline(nearest) : addDetail(nearest);
  }

  function work(budget) {
    const deadline = performance.now() + budget;
    while (performance.now() < deadline) {
      job ??= nextJob();
      if (!job) return;
      if (job.next().done) job = null;
    }
  }

  function update(x, z, showAll, budget) {
    tiles.forEach((tile) => { tile.distance = Math.hypot(tile.x - x, tile.z - z); });
    withDetail.forEach((tile) => { if (tile.distance > DROP_RANGE) dropDetail(tile); });
    if (downloads < DOWNLOADS_AT_ONCE) {
      tiles.filter((tile) => tile.state === 'unloaded').sort((a, b) => a.distance - b.distance)
        .slice(0, DOWNLOADS_AT_ONCE - downloads).forEach(download);
    }
    work(budget);
    tiles.forEach((tile) => tile.culler.update(x, z, showAll));
    withDetail.forEach((tile) => tile.detailCuller.update(x, z, showAll));
  }

  const near = (x, z) => [...withDetail].flatMap((tile) => tile.colliders.near(x, z));
  const isReady = (range) => tiles.every((tile) => tile.distance > range || tile.state === 'detailed' || tile.state === 'failed');
  const isLoaded = ({ state, distance }) => state === 'failed' || state === 'detailed' || (state === 'outlined' && distance > DETAIL_RANGE);
  const loadedShare = (range) => {
    const inRange = tiles.filter(({ distance }) => distance < range);
    return inRange.filter(isLoaded).length / (inRange.length || Infinity);
  };
  const summary = () => tiles.reduce((counts, { state }) => ({ ...counts, [state]: (counts[state] ?? 0) + 1 }), {});
  return { update, near, isReady, loadedShare, summary };
}

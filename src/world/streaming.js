import * as THREE from 'three';
import { createDistanceCuller, holdStill, release } from '../render/batch.js';
import { createColliders } from '../geometry/grid.js';
import { TILE, tileCentre } from './tiles.js';
import { view } from '../render/viewDistance.js';
import { buildBuildings, buildDistantBuildings } from '../zones/buildings.js';
import { buildDistantTrees, buildNearPlants } from '../zones/plants.js';
import { buildCulverts, buildPowerLines, buildTileRoads } from '../zones/roads.js';

const DETAIL_RANGE = 400;
const LOW_DETAIL_RANGE = 240;
const EDGING_RANGE = 600;
const REFLECT_RANGE = 700;
const DROP_RANGE = 500;
const LOW_DROP_RANGE = 320;
const OUTLINE_RANGE = 1150;
const OUTLINE_DROP_RANGE = 1350;
const DOWNLOADS_AT_ONCE = 6;
const PRELOAD_RANGE = 1400;
const RETAIN_RANGE = 1750;
const LOOKAHEAD_SECONDS = 6;
const STANDARD_DETAIL_RANGES = Object.freeze({ enter: DETAIL_RANGE, leave: DROP_RANGE });
const LOW_DETAIL_RANGES = Object.freeze({ enter: LOW_DETAIL_RANGE, leave: LOW_DROP_RANGE });

export function detailRangesFor(name) {
  return name === 'low' ? LOW_DETAIL_RANGES : STANDARD_DETAIL_RANGES;
}
const frustumMatrix = new THREE.Matrix4();
const frustum = new THREE.Frustum();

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
    const bounds = new THREE.Box3(
      new THREE.Vector3(x - TILE / 2 - 70, -20, z - TILE / 2 - 70),
      new THREE.Vector3(x + TILE / 2 + 70, 220, z + TILE / 2 + 70),
    );
    return { key, x, z, bounds, state: 'unloaded', content: null, distance: Infinity, colliders: null, roads: null, outline: null, treeline: null, forest: null, group: null, detailCuller: null, culler: createDistanceCuller() };
  });
  const withDetail = new Set();
  const nearResults = [];
  const toDownload = [];
  let downloads = 0;
  let job = null;

  async function download(tile) {
    tile.state = 'downloading';
    downloads++;
    tile.controller = new AbortController();
    try {
      const response = await fetch(`tiles/${tile.key}.json`, { signal: tile.controller.signal, priority: tile.distance < detailRangesFor(view.name).enter ? 'high' : 'low' });
      if (!response.ok) throw new Error(`Map square ${tile.key}: ${response.status}`);
      tile.content = await response.json();
      tile.state = 'downloaded';
      tile.retryAt = null;
    } catch (error) {
      if (error.name === 'AbortError') tile.state = 'unloaded';
      else {
        console.error(error);
        tile.state = 'failed';
        tile.retryAt = performance.now() + 5000;
      }
    } finally {
      tile.controller = null;
      downloads--;
    }
  }

  function* addOutline(tile) {
    tile.state = 'outlining';
    tile.roads = new THREE.Group();
    buildTileRoads(tile.roads, world.materials, tile.key);
    holdStill(tile.roads);
    scene.add(tile.roads);
    yield;
    tile.outline = new THREE.Group();
    const context = { ...world, culler: tile.culler };
    buildDistantBuildings(tile.outline, context, tile.content.buildings);
    yield;
    tile.treeline = new THREE.Group();
    tile.forest = new THREE.Group();
    yield* buildDistantTrees(tile.treeline, tile.forest, context, tile.content.trees);
    [tile.outline, tile.treeline, tile.forest].forEach(holdStill);
    scene.add(tile.outline, tile.treeline, tile.forest);
    tile.state = 'outlined';
  }

  function* addDetail(tile) {
    tile.state = 'building';
    tile.group = new THREE.Group();
    tile.colliders = createColliders();
    tile.detailCuller = createDistanceCuller();
    yield* buildDetail(tile, { ...world, culler: tile.detailCuller, colliders: tile.colliders });
    holdStill(tile.group);
    scene.add(tile.group);
    tile.state = 'detailed';
    withDetail.add(tile);
  }

  function dropDetail(tile) {
    scene.remove(tile.group);
    release(tile.group, world.animatables.signMats);
    Object.assign(tile, { group: null, colliders: null, detailCuller: null, state: 'outlined' });
    withDetail.delete(tile);
  }

  function unload(tile) {
    if (tile.state === 'downloading') {
      tile.controller.abort();
      return;
    }
    if (tile.state === 'outlined') {
      for (const group of [tile.roads, tile.outline, tile.treeline, tile.forest]) {
        if (!group) continue;
        scene.remove(group);
        release(group, world.animatables.signMats);
      }
      tile.culler = createDistanceCuller();
      tile.roads = tile.outline = tile.treeline = tile.forest = null;
    } else if (tile.state !== 'downloaded') return;
    tile.content = null;
    tile.state = 'unloaded';
  }

  function nextJob() {
    let nearest = null;
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      if (tile.state !== 'downloaded' && !(tile.state === 'outlined' && tile.distance < detailRangesFor(view.name).enter)) continue;
      if (!nearest || tile.priority < nearest.priority) nearest = tile;
    }
    if (!nearest) return null;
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

  function update(x, z, showAll, budget, camera, vx = 0, vz = 0) {
    const aheadX = x + vx * LOOKAHEAD_SECONDS;
    const aheadZ = z + vz * LOOKAHEAD_SECONDS;
    if (camera) {
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(frustumMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    }
    toDownload.length = 0;
    const now = performance.now();
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      const dx = tile.x - x;
      const dz = tile.z - z;
      tile.distance = Math.sqrt(dx * dx + dz * dz);
      const adx = tile.x - aheadX;
      const adz = tile.z - aheadZ;
      const ahead = Math.sqrt(adx * adx + adz * adz);
      const inView = !camera || frustum.intersectsBox(tile.bounds);
      tile.visible = inView || tile.distance < TILE;
      const onMap = showAll && camera && inView;
      const mapDistance = onMap ? Math.hypot(tile.x - camera.position.x, tile.z - camera.position.z) : Infinity;
      const detailRanges = detailRangesFor(view.name);
      tile.priority = Math.min(tile.distance, ahead + 80, mapDistance + detailRanges.enter);
      if (tile.state === 'detailed' && tile.distance > detailRanges.leave) dropDetail(tile);
      if (Math.min(tile.distance, ahead) > RETAIN_RANGE * view.reach && !onMap) {
        unload(tile);
        continue;
      }
      if (tile.state === 'failed' && now >= tile.retryAt) tile.state = 'unloaded';
      if (tile.state === 'unloaded' && (onMap || Math.min(tile.distance, ahead) <= PRELOAD_RANGE * view.reach)) toDownload.push(tile);
    }
    if (downloads < DOWNLOADS_AT_ONCE && toDownload.length > 0) {
      toDownload.sort((a, b) => a.priority - b.priority);
      const count = Math.min(DOWNLOADS_AT_ONCE - downloads, toDownload.length);
      for (let i = 0; i < count; i++) download(toDownload[i]);
    }
    work(budget);
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      if (!tile.roads) continue;
      tile.roads.visible = tile.visible;
      tile.roads.userData.edging.visible = tile.distance < EDGING_RANGE;
      if (!tile.forest) continue;
      tile.outline.visible = tile.visible && tile.state !== 'detailed';
      const detailRanges = detailRangesFor(view.name);
      tile.treeline.visible = tile.visible && tile.distance < detailRanges.leave;
      tile.forest.visible = tile.visible && tile.distance >= detailRanges.leave;
      if (tile.group) tile.group.visible = tile.visible;
      if (!tile.visible) continue;
      tile.culler.update(x, z, showAll);
      tile.detailCuller?.update(x, z, showAll);
    }
  }

  // Water is rippled, so it reflects only the simple version of each square.
  const savedVisible = new Array(tiles.length * 5);
  const forReflection = (draw) => {
    for (let i = 0; i < tiles.length; i++) {
      const { roads, outline, treeline, forest, group, distance } = tiles[i];
      const base = i * 5;
      savedVisible[base] = roads?.visible;
      savedVisible[base + 1] = outline?.visible;
      savedVisible[base + 2] = treeline?.visible;
      savedVisible[base + 3] = forest?.visible;
      savedVisible[base + 4] = group?.visible;
      if (roads) roads.visible = false;
      if (outline) outline.visible = distance < REFLECT_RANGE;
      if (treeline) treeline.visible = distance < REFLECT_RANGE;
      tiles[i].culler.beginReflection();
      if (forest) forest.visible = false;
      if (group) group.visible = false;
    }
    draw();
    for (let i = 0; i < tiles.length; i++) {
      const { roads, outline, treeline, forest, group } = tiles[i];
      const base = i * 5;
      if (roads) roads.visible = savedVisible[base];
      if (outline) outline.visible = savedVisible[base + 1];
      if (treeline) treeline.visible = savedVisible[base + 2];
      tiles[i].culler.endReflection();
      if (forest) forest.visible = savedVisible[base + 3];
      if (group) group.visible = savedVisible[base + 4];
    }
  };

  const near = (x, z) => {
    nearResults.length = 0;
    withDetail.forEach((tile) => {
      const found = tile.colliders.near(x, z);
      for (let i = 0; i < found.length; i++) nearResults.push(found[i]);
    });
    return nearResults;
  };
  const treesNear = (x, z, range) => {
    const out = [];
    const maxDist = range + TILE;
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      if (!tile.content || tile.distance >= maxDist) continue;
      const trees = tile.content.trees;
      for (let j = 0; j < trees.length; j++) {
        const tree = trees[j];
        if (Math.hypot(tree[0] - x, tree[1] - z) < range) out.push(tree);
      }
    }
    return out;
  };
  const isReady = (range) => tiles.every((tile) => tile.distance > range || tile.state === 'detailed' || tile.state === 'failed');
  const isMissing = (range) => tiles.some(({ distance, retryAt }) => distance < range && !!retryAt);
  const isLoaded = ({ state, distance }) => state === 'failed' || state === 'detailed' || (state === 'outlined' && distance > detailRangesFor(view.name).enter);
  const loadedShare = (range) => {
    const inRange = tiles.filter(({ distance }) => distance < range);
    return inRange.length === 0 ? 1 : inRange.filter(isLoaded).length / inRange.length;
  };
  const summary = () => tiles.reduce((counts, { state }) => ({ ...counts, [state]: (counts[state] ?? 0) + 1 }), {});
  return { update, forReflection, near, treesNear, isReady, isMissing, loadedShare, summary };
}

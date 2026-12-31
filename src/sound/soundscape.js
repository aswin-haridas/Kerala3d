import { closestOnLine } from '../geometry/polyline.js';
import { chain, filter } from './audio.js';
import { createNatureSound } from './nature.js';
import { createTrafficSound } from './traffic.js';
import { createTrainSound } from './trains.js';

const LEVEL = 1;
const FADE_SECONDS = 0.25;
const OPEN_AIR = { level: 1, cutoff: 18000 };
const CABIN = { level: 0.6, cutoff: 2600 };

export const approach = (current, target, dt, timeConstant) =>
  current + (target - current) * (1 - Math.exp(-Math.max(dt, 0) / timeConstant));

export function smoothSoundscape(current, inside, audible, dt) {
  return {
    level: approach(current.level, audible ? (inside ? CABIN.level : OPEN_AIR.level) * LEVEL : 0, dt, FADE_SECONDS),
    cutoff: approach(current.cutoff, inside ? CABIN.cutoff : OPEN_AIR.cutoff, dt, FADE_SECONDS),
  };
}
const TREE_RANGE = 80;
const SURVEY_SECONDS = 1;

const nearestDistance = (x, z, lines) => lines
  .reduce((nearest, line) => Math.min(nearest, closestOnLine(x, z, line).distance), Infinity);

export function createSoundscape(ctx, { highway, waters, treesNear }) {
  const muffle = filter(ctx, 'lowpass', OPEN_AIR.cutoff, 0.5);
  const master = ctx.createGain();
  master.gain.value = 0;
  chain(muffle, master, ctx.destination);
  const layers = [createNatureSound, createTrafficSound, createTrainSound].map((create) => create(ctx, muffle));
  const surroundings = { trees: [], highwayDistance: Infinity, waterDistance: Infinity };
  const world = {};
  let surveyIn = 0;
  let mixLevel = 0;
  let mixCutoff = OPEN_AIR.cutoff;
  let lastLevel = 0;
  let lastCutoff = OPEN_AIR.cutoff;
  let lx = NaN, ly = NaN, lz = NaN;
  let fx = NaN, fy = NaN, fz = NaN;

  function survey({ x, z }) {
    surveyIn = SURVEY_SECONDS;
    surroundings.trees = treesNear(x, z, TREE_RANGE);
    surroundings.highwayDistance = nearestDistance(x, z, [highway]);
    surroundings.waterDistance = nearestDistance(x, z, waters);
  }

  function placeListener({ x, y, z }, facing) {
    if (Math.abs(x - lx) > 0.001 || Math.abs(y - ly) > 0.001 || Math.abs(z - lz) > 0.001) {
      lx = x; ly = y; lz = z;
      ctx.listener.setPosition(x, y, z);
    }
    if (Math.abs(facing.x - fx) > 0.001 || Math.abs(facing.y - fy) > 0.001 || Math.abs(facing.z - fz) > 0.001) {
      fx = facing.x; fy = facing.y; fz = facing.z;
      ctx.listener.setOrientation(fx, fy, fz, 0, 1, 0);
    }
  }

  return {
    update(scene, dt, audible) {
      const targetLevel = audible ? (scene.inside ? CABIN.level : OPEN_AIR.level) * LEVEL : 0;
      const targetCutoff = scene.inside ? CABIN.cutoff : OPEN_AIR.cutoff;
      mixLevel = approach(mixLevel, targetLevel, dt, FADE_SECONDS);
      mixCutoff = approach(mixCutoff, targetCutoff, dt, FADE_SECONDS);
      if (Math.abs(mixLevel - lastLevel) > 1e-4) {
        lastLevel = mixLevel;
        master.gain.value = mixLevel;
      }
      if (Math.abs(mixCutoff - lastCutoff) > 0.5) {
        lastCutoff = mixCutoff;
        muffle.frequency.value = mixCutoff;
      }
      if (!audible) return;
      surveyIn -= dt;
      if (surveyIn <= 0) survey(scene.listener);
      placeListener(scene.listener, scene.facing);
      Object.assign(world, scene, surroundings);
      for (let i = 0; i < layers.length; i++) layers[i].update(world, dt);
    },
  };
}

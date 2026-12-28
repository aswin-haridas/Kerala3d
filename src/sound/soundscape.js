import { closestOnLine } from '../polyline.js';
import { chain, filter } from './audio.js';
import { createNatureSound } from './nature.js';
import { createTrafficSound } from './traffic.js';
import { createTrainSound } from './trains.js';

const LEVEL = 1;
const FADE_SECONDS = 0.25;
const OPEN_AIR = { level: 1, cutoff: 18000 };
const CABIN = { level: 0.6, cutoff: 2600 };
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

  function survey({ x, z }) {
    surveyIn = SURVEY_SECONDS;
    surroundings.trees = treesNear(x, z, TREE_RANGE);
    surroundings.highwayDistance = nearestDistance(x, z, [highway]);
    surroundings.waterDistance = nearestDistance(x, z, waters);
  }

  function placeListener({ x, y, z }, facing) {
    ctx.listener.setPosition(x, y, z);
    ctx.listener.setOrientation(facing.x, facing.y, facing.z, 0, 1, 0);
  }

  return {
    update(scene, dt, audible) {
      const { level, cutoff } = scene.inside ? CABIN : OPEN_AIR;
      master.gain.setTargetAtTime(audible ? level * LEVEL : 0, ctx.currentTime, FADE_SECONDS);
      muffle.frequency.setTargetAtTime(cutoff, ctx.currentTime, FADE_SECONDS);
      if (!audible) return;
      surveyIn -= dt;
      if (surveyIn <= 0) survey(scene.listener);
      placeListener(scene.listener, scene.facing);
      Object.assign(world, scene, surroundings);
      layers.forEach((layer) => layer.update(world, dt));
    },
  };
}

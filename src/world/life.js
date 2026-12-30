import { heightAt } from './mapData.js';
import { createCamp } from '../offroad/camp.js';
import { height, heightsReady } from '../offroad/mountains.js';
import { inMountains, onTracks } from '../offroad/region.js';
import { createTrekkers } from '../offroad/trekkers.js';
import { createPeople } from './people.js';
import { createWalkers } from './walkers.js';

const groundAt = (x, z) => (inMountains(x, z) ? height(x, z) : heightAt(x, z) + 0.03);

/** People on foot, the mountain basecamp and other trekkers' jeeps. */
export function createLife(scene, paths, { colliders, fixed }) {
  const people = createPeople(scene);
  const walkers = createWalkers(paths, { colliders, groundAt, isTrekking: onTracks });
  const camp = createCamp(scene, fixed);
  const trekkers = createTrekkers(scene, paths);
  return {
    boxes: trekkers.boxes,
    update(car, dt, t, onMap) {
      const settled = !inMountains(car.x, car.z) || heightsReady();
      if (settled && !onMap) walkers.update(car, dt);
      trekkers.update(car, dt);
      people.draw(onMap ? [] : [walkers.people, camp.update(car.x, car.z, t)]);
    },
  };
}

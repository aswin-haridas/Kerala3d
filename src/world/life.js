import { createCamp } from '../offroad/camp.js';
import { createTrekkers } from '../offroad/trekkers.js';

/** The mountain basecamp and other trekkers' jeeps. */
export function createLife(scene, paths, fixed) {
  const camp = createCamp(scene, fixed);
  const trekkers = createTrekkers(scene, paths);
  return {
    boxes: trekkers.boxes,
    update(car, dt, t) {
      trekkers.update(car, dt);
      camp.update(car.x, car.z, t);
    },
  };
}

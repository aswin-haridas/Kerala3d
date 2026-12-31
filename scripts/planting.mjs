import { SPECIES } from '../src/world/tiles.js';

const COASTAL = { palm: 0.88, tree: 0.12 };
const HOMESTEAD = { palm: 0.44, jackfruit: 0.2, mango: 0.24, tree: 0.12 };
const WOODLAND = { tree: 0.76, jackfruit: 0.14, mango: 0.06, palm: 0.04 };
const GROVE = { palm: 0.42, tree: 0.36, jackfruit: 0.13, mango: 0.09 };
const ROADSIDE = { tree: 0.6, mango: 0.2, palm: 0.2 };

export const PLANTING = {
  paddy: { chance: 0, mix: COASTAL },
  pitch: { chance: 0, mix: ROADSIDE },
  works: { chance: 0.03, mix: ROADSIDE },
  town: { chance: 0.06, mix: ROADSIDE },
  meadow: { chance: 0.04, mix: ROADSIDE },
  marsh: { chance: 0.08, mix: COASTAL },
  bund: { chance: 0.38, mix: COASTAL },
  shore: { chance: 0.45, mix: COASTAL },
  garden: { chance: 0.35, mix: ROADSIDE },
  scrub: { chance: 0.3, mix: ROADSIDE },
  homes: { chance: 0.34, mix: HOMESTEAD },
  grove: { chance: 0.55, mix: GROVE },
  bare: { chance: 0, mix: WOODLAND },
  forest: { chance: 0.95, mix: WOODLAND },
};

export function speciesFor(place, roll) {
  let passed = 0;
  const name = Object.entries(PLANTING[place].mix).find(([, share]) => (passed += share) > roll)?.[0] ?? 'tree';
  return SPECIES.indexOf(name);
}

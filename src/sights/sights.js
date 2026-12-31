import sights from './sights.json' with { type: 'json' };
import { closestOnSegment } from '../geometry/polyline.js';

/** Kerala's famous places. Beaches and views are only somewhere to arrive; the rest are also built. */
export const SIGHTS = sights;
export const BUILT = sights.filter(({ kind }) => kind !== 'beach' && kind !== 'view');
export const SIGHT_STARTS = Object.fromEntries(sights.map(({ name, start }) => [name, start]));

const KEPT_CLEAR = { waterfall: 75, lighthouse: 14, jatayu: 48, 'hanging-bridge': 75, shiva: 16, arches: 60 };
const clear = BUILT.map(({ x, z, kind, lip }) => ({ x, z, lip, reach: KEPT_CLEAR[kind] }));

/** Whether nothing should grow or be built here. */
export const isSight = (x, z) => clear.some((sight) => Math.abs(x - sight.x) < 160 && Math.abs(z - sight.z) < 160
  && (sight.lip ? closestOnSegment(x, z, ...sight.lip).distance : Math.hypot(x - sight.x, z - sight.z)) < sight.reach);

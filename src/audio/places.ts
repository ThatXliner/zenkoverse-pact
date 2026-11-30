import { AWAY } from '../world/atlas';
import { boundsDistance } from '../world/region';

// Where the listener is, as the sound hears it: one weight per recorded bed,
// summing to 1. The home region splits three ways by the walls and the hall
// roof (the yard, the hall, the valley past the gate); each region further
// down the road owns its own bed. Near a border both sides are heard: a
// region's weight rises over the last BLEND metres before its bounds, so
// walking across a border is a crossfade in space, not a cut.

export const BEDS = ['yard', 'hall', 'valley', 'pass', 'outskirts', 'city'] as const;
export type BedId = (typeof BEDS)[number];
export type BedWeights = Record<BedId, number>;

// The score follows the place, one track per place; the yard and the hall share the compound's.
export const PLACES = ['compound', 'valley', 'pass', 'outskirts', 'city'] as const;
export type Place = (typeof PLACES)[number];
export const PLACE_OF: Record<BedId, Place> = { yard: 'compound', hall: 'compound', valley: 'valley', pass: 'pass', outskirts: 'outskirts', city: 'city' };

const BLEND = 18;
const AWAY_BED: Record<string, BedId> = { pass: 'pass', outskirts: 'outskirts', city: 'city' };

export const emptyWeights = (): BedWeights => ({ yard: 0, hall: 0, valley: 0, pass: 0, outskirts: 0, city: 0 });

// `indoors` and `open` are the world's own answers at the listener (0 to 1).
export function bedWeights(x: number, z: number, indoors: number, open: number, out: BedWeights): BedWeights {
  for (const k of BEDS) out[k] = 0;
  let away = 0;
  for (const def of AWAY) {
    const id = AWAY_BED[def.id];
    if (!id) continue;
    const d = boundsDistance(def.bounds, x - def.origin.x, z - def.origin.z);
    const w = smooth(1 - d / BLEND);
    out[id] += w;
    away += w;
  }
  if (away > 1) { for (const k of BEDS) out[k] /= away; return out; }
  const home = 1 - away;
  out.hall = home * indoors;
  out.yard = home * (1 - indoors) * (1 - open);
  out.valley = home * (1 - indoors) * open;
  return out;
}

const smooth = (t: number): number => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

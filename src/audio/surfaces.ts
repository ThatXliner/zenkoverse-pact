import type * as THREE from 'three';
import { POND, SPAWN } from '../world/compound';
import { groundSurface, heightAt, terraceTier } from '../world/valleyPlan';
import type { CueName } from './cues';

// What a foot lands on. The colliders tag wood, stone and the valley's
// ground; the rest is read from where the foot is: the raked sand of the
// ring, the pond as water (or ice, while Rime holds it frozen), its rim wet
// stone, and the roofs tile. Out of the walls the valley's plan says what is
// underfoot: grass, the packed earth of the road and the paths (gravel), the
// stream and the paddies (water), the cliffs (stone).
export type Surface = 'stone' | 'wood' | 'grass' | 'gravel' | 'sand' | 'water' | 'wet' | 'ice' | 'tile';

const HX = 24, HZ = 20;
const RING_R = 6;
const RIM_R = POND.radius + 1.2;

export function surfaceAt(p: THREE.Vector3, tag: string): Surface {
  if (tag === 'wood') return 'wood';
  if (Math.abs(p.x) > HX + 0.5 || Math.abs(p.z) > HZ + 0.5) {
    const onGround = tag === 'ground' || terraceTier(p.x, p.z) >= 0 || Math.abs(p.y - heightAt(p.x, p.z)) < 0.25;
    return onGround ? groundSurface(p.x, p.y, p.z) : 'stone';
  }
  const dx = p.x - POND.center.x, dz = p.z - POND.center.z;
  const pond = Math.hypot(dx, dz);
  if (Math.abs(dx) < POND.hole && Math.abs(dz) < POND.hole && p.y < -0.35) return 'water';
  if (pond < POND.radius + 0.5 && p.y < 0.1) return 'ice';
  if (pond < RIM_R && p.y < 0.6) return 'wet';
  if (p.y > 2.2) return 'tile';
  if (p.y < 0.4 && Math.hypot(p.x - SPAWN.ring.x, p.z - SPAWN.ring.z) < RING_R) return 'sand';
  return 'stone';
}

// Each surface's steps: the player's walk and run, the steps other bodies
// make (their own takes, so a crowd never echoes the player's feet), and a
// landing. Each is a cue in src/audio/cues.ts with at least four takes.
interface Steps { walk: CueName; run: CueName; other: CueName; land: CueName }
export const STEPS: Record<Surface, Steps> = {
  stone: { walk: 'step.stone', run: 'step.stone.run', other: 'step.stone.other', land: 'land.stone' },
  wood: { walk: 'step.wood', run: 'step.wood.run', other: 'step.wood.other', land: 'land.wood' },
  grass: { walk: 'step.grass', run: 'step.grass.run', other: 'step.grass.other', land: 'land.grass' },
  gravel: { walk: 'step.gravel', run: 'step.gravel.run', other: 'step.gravel.other', land: 'land.gravel' },
  sand: { walk: 'step.sand', run: 'step.sand.run', other: 'step.sand.other', land: 'land.sand' },
  water: { walk: 'step.water', run: 'step.water.run', other: 'step.water.other', land: 'land.water' },
  wet: { walk: 'step.wet', run: 'step.wet.run', other: 'step.wet.other', land: 'land.wet' },
  ice: { walk: 'step.ice', run: 'step.ice.run', other: 'step.ice.other', land: 'land.ice' },
  tile: { walk: 'step.tile', run: 'step.tile.run', other: 'step.tile.other', land: 'land.tile' },
};

// Past a brisk walk (4.1 m/s) the player is running.
const RUN = 5.2;
export const stepCue = (s: Surface, speed: number): CueName => (speed > RUN ? STEPS[s].run : STEPS[s].walk);
export const landCue = (s: Surface): CueName => STEPS[s].land;
export const otherStepCue = (s: Surface): CueName => STEPS[s].other;

import type { Gesture } from '../hands/gestures';
import { MOVES } from './moves';

// Every number the bare-hand fight runs on (issue #114), after Inkbout's
// Fluid ruleset. Nothing in src/combat/fight.ts tunes itself: a change to
// how the fight feels is a change here.
//
// Time is in combat frames. The fight steps at a fixed `hz`, apart from the
// render rate, so "comes out on frame 1" and "+6 on hit" mean what they say.

export type MoveName = 'jab' | 'cross' | 'hook' | 'lungeJab' | 'backJab' | 'strike';
// How a blow lands and sounds: a light, a heavy hand, or the aura strike.
export type MeleeWeight = 'light' | 'heavy' | 'aura';

export interface MoveDef {
  name: MoveName;
  // What the dummy's card calls it.
  label: string;
  // A light comes out on frame 1 when `instantLights` is on; a heavy keeps its windup.
  kind: 'light' | 'heavy';
  weight: MeleeWeight;
  gesture: Gesture;
  // Its place in BLOW_MOVES (src/combat/moves.ts), which the wire sends.
  wire: number;
  hand: 'l' | 'r';
  startup: number;
  active: number;
  recovery: number;
  damage: number;
  hitstun: number;
  // m/s the blow pushes the body away, and up.
  knock: number;
  lift: number;
  // The cone along the aim: metres from the body's edge, and the half-angle in radians.
  reach: number;
  arc: number;
  // Metres the body travels along the aim (negative: back), and over which phase.
  step: number;
  stepIn: 'active' | 'recovery';
  hitstop: number;
}

const move = (m: MoveDef): MoveDef => m;

export const FIGHT = {
  hz: 60,
  instantLights: true,
  // A press is kept this many frames for the hands to come free.
  bufferFrames: 6,
  // After a chain blow ends, a press within this many frames throws the next one.
  chainFrames: 24,
  // How near the aim (as a cosine) a held direction must point to count as toward or away.
  variantCos: 0.5,

  // Each hit in a combo deals this much less, down to `comboMinScale` of the blow.
  comboFalloffPerHit: 0.08,
  comboMinScale: 0.35,
  // Once a combo has dealt this many frames of hitstun the next hit bursts
  // the body free: it takes the damage but no stun, is pushed out at
  // `burstKnock` m/s, and bare hands pass through it for `burstFrames`.
  comboStunCap: 150,
  burstFrames: 30,
  burstKnock: 6,

  // A body's half-width, for the cone's reach and edge.
  body: 0.36,
  // A boss takes this share of a bare-hand blow, and runs on its posture instead of hitstun.
  bossShare: 0.6,

  // The aura strike costs `cost` of the pool, or `open` of an open field's
  // time. In the body layer the fist is already wrapped: it lands `layer` x
  // density harder. It breaks a guard for `guard` seconds and adds `poise`
  // of its damage to a boss's posture.
  aura: { cost: 0.3, open: 0.12, layer: 0.5, guard: 1.5, poise: 1.5 },

  moves: {
    jab: move({ name: 'jab', label: 'Jab', kind: 'light', weight: 'light', gesture: MOVES.punchJab, wire: 0, hand: 'l', startup: 1, active: 2, recovery: 9, damage: 4, hitstun: 17, knock: 0.6, lift: 0.1, reach: 1.3, arc: 0.6, step: 0.15, stepIn: 'active', hitstop: 2 }),
    cross: move({ name: 'cross', label: 'Cross', kind: 'light', weight: 'light', gesture: MOVES.punchCross, wire: 1, hand: 'r', startup: 1, active: 2, recovery: 11, damage: 5, hitstun: 19, knock: 0.8, lift: 0.15, reach: 1.35, arc: 0.55, step: 0.2, stepIn: 'active', hitstop: 3 }),
    hook: move({ name: 'hook', label: 'Hook', kind: 'light', weight: 'heavy', gesture: MOVES.punchHook, wire: 2, hand: 'r', startup: 1, active: 3, recovery: 18, damage: 9, hitstun: 24, knock: 2.4, lift: 0.6, reach: 1.3, arc: 1.0, step: 0.25, stepIn: 'active', hitstop: 5 }),
    // Held toward the aim: the jab drives in behind the fist, live the whole way.
    lungeJab: move({ name: 'lungeJab', label: 'Lunging jab', kind: 'light', weight: 'light', gesture: MOVES.punchJab, wire: 0, hand: 'l', startup: 1, active: 8, recovery: 16, damage: 5, hitstun: 18, knock: 1.2, lift: 0.1, reach: 1.2, arc: 0.5, step: 1.8, stepIn: 'active', hitstop: 3 }),
    // Held away: a short jab, and the feet take you back out of reach after it.
    backJab: move({ name: 'backJab', label: 'Backstep jab', kind: 'light', weight: 'light', gesture: MOVES.punchJab, wire: 0, hand: 'l', startup: 1, active: 2, recovery: 12, damage: 3, hitstun: 14, knock: 1.6, lift: 0.1, reach: 1.45, arc: 0.6, step: -1.0, stepIn: 'recovery', hitstop: 2 }),
    // X: the aura gathers in the fist through a windup you can see coming.
    strike: move({ name: 'strike', label: 'Aura strike', kind: 'heavy', weight: 'aura', gesture: MOVES.auraStrike, wire: 3, hand: 'r', startup: 24, active: 3, recovery: 22, damage: 15, hitstun: 30, knock: 6.5, lift: 2.2, reach: 1.5, arc: 0.7, step: 0.6, stepIn: 'active', hitstop: 7 }),
  },
  // R repeated: each press inside the chain window throws the next.
  chain: ['jab', 'cross', 'hook'] as const satisfies readonly MoveName[],
  // R with a direction held against the aim.
  variants: { toward: 'lungeJab', away: 'backJab' } as const satisfies Record<string, MoveName>,
} as const;

export interface Timing { startup: number; active: number; recovery: number; total: number }

// A move's frames under the rules: a light is out on frame 1 when lights are instant.
export function timing(m: MoveDef): Timing {
  const startup = m.kind === 'light' && FIGHT.instantLights ? 1 : m.startup;
  return { startup, active: m.active, recovery: m.recovery, total: startup + m.active + m.recovery };
}

// What the `hits`-th hit of a combo (0 for the first) deals, as a share of the blow.
export const comboScale = (hits: number): number => Math.max(FIGHT.comboMinScale, 1 - FIGHT.comboFalloffPerHit * hits);

// Frames the attacker is ahead once a blow that connected on frame `hitFrame` ends.
export const advantage = (m: MoveDef, hitFrame: number, stun: number): number => stun - (timing(m).total - hitFrame);

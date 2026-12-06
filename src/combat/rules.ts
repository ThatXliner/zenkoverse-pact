import type { Gesture } from '../hands/gestures';
import { MOVES } from './moves';

// Every number the bare-hand fight runs on (issue #114), after Inkbout's
// Fluid ruleset as of Inkbout f2991bb (its src/sim/rules.ts and
// docs/feel-research.md give the reasons). Nothing in src/combat/fight.ts
// tunes itself: a change to how the fight feels is a change here.
//
// Time is in combat frames. The fight steps at a fixed `hz`, apart from the
// render rate, so "a startup of 3" and "-1 on hit" mean what they say.
//
// A move is authored once, below, and the scales turn it into the frames the
// fight runs (see `timing`, `stunOf`, `blockstunOf`).

export type MoveName = 'jab' | 'cross' | 'hook' | 'lungeJab' | 'backJab' | 'strike';
// How a blow lands and sounds: a light, a heavy hand, or the aura strike.
export type MeleeWeight = 'light' | 'heavy' | 'aura';

export interface MoveDef {
  name: MoveName;
  // What the dummy's card calls it.
  label: string;
  // A light chains into the next light on hit; a heavy keeps its windup.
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
  // Lights wind up for 3 or 4 frames. Fluid tried frame-1 lights that were
  // plus on hit, and its playtests found they made a rush an unreactable wall
  // and one tag a whole string, so they wind up again.
  instantLights: false,
  // Every windup and every recovery, as a share of the authored frames.
  startupScale: 1,
  endLagScale: 0.8,
  // Hitstun and blockstun, as a share of each blow's authored stun. Fluid's
  // one rule change that beat the noise: 0.6 cut time stuck in hitstun and
  // the share of combos over a second, and blockstun moves with it so a hit
  // still leaves the attacker better off than a block.
  hitstunScale: 0.6,
  blockstunScale: 0.6,
  // A press is kept this many frames for the hands to come free. A press made
  // in the freeze of this player's own blow landing waits for that blow to end
  // instead: the freeze outlasts the buffer, and the follow-up pressed as a
  // hit lands is the one that matters.
  bufferFrames: 6,
  // After a chain blow ends, a press within this many frames throws the next one.
  chainFrames: 24,
  // A light that connected goes straight into the chain's next blow, free, on
  // the frame after its freeze: with lights -1 on hit, this is what keeps
  // jab, cross, hook a combo.
  chainOnHit: true,
  // How near the aim (as a cosine) a held direction must point to count as toward or away.
  variantCos: 0.5,

  // Each hit in a combo deals this much less, down to `comboMinScale` of the blow.
  comboFalloffPerHit: 0.08,
  comboMinScale: 0.35,
  // Once a combo has dealt this many frames of hitstun the next hit bursts
  // the body free: it takes the damage but no stun, is pushed out at
  // `burstKnock` m/s, and bare hands pass through it for `burstFrames`.
  comboStunCap: 90,
  burstFrames: 30,
  burstKnock: 6,

  // A body's half-width, for the cone's reach and edge.
  body: 0.36,
  // A boss takes this share of a bare-hand blow, and runs on its posture instead of hitstun.
  bossShare: 0.6,

  // Z (issue #130): hold to block, tap to parry, as in Fluid. A hand guard,
  // apart from Aura Expansion on F. It covers the front: `guardArc` radians
  // either side of the aim (60°, a 120° front), and a blow from further round
  // goes through.
  guardArc: Math.PI / 3,
  // Blocking fills a meter of `guardMeterSize` by this much a point of damage
  // blocked, and it drains by `guardRegenPerFrame` while the guard is down.
  // Full, the guard breaks and the body is dizzy for `guardBreakFrames`:
  // patience is answered by pressure.
  guardMeterSize: 100,
  guardFillPerBlockedDamage: 2.2,
  guardRegenPerFrame: 0.25,
  guardBreakFrames: 80,
  // The feet under a raised guard, as a share of the walk.
  guardWalk: 0.45,
  // A guard parries from the frame it is pressed, for `parryWindow` frames.
  // Let go within `parryTap` frames and it is a committed parry: if nothing
  // comes, the hands stay open `parryWhiffLag` frames more, counted from the
  // press (a missed parry must cost something). Held on, it is a block from
  // then, with no lag.
  parryWindow: 10,
  parryTap: 8,
  parryWhiffLag: 10,
  // A parried attacker reels for this many frames. For `parryCounterFrames`
  // the parrier's next hit on them opens a counter combo: every hit of it
  // deals `parryPunishDamage` times, skipping the combo's falloff, and the
  // opening hit knocks `parryPunishKnockback` times as far.
  parryStunOnAttacker: 56,
  parryPunishDamage: 1.5,
  parryPunishKnockback: 1.25,
  parryCounterFrames: 120,
  // After a parry, blows pass through the parrier for this many frames.
  parryGraceFrames: 10,
  // Z in a blow's windup takes the blow back for a guard (or a parry), free.
  guardCancelWindup: true,
  // The dash on C is the dodge: `dodgeIFrames` frames strikes pass through,
  // `dodgeRecovery` more before the hands are free, and `dodgeCooldown`
  // after that before the next.
  dodgeIFrames: 14,
  dodgeRecovery: 4,
  dodgeCooldown: 16,

  // Cancels (issue #131), as in Fluid. Once a move has had its first active
  // frame (a blow's first live frame, a cast's release), any other action
  // takes over: a blow, a cast, the guard, or a fresh direction. A move's own
  // button cancels it only once it has connected, so mashing a whiff does
  // not restart it; a light that connected chains into the next for free
  // (`chainOnHit`). Fluid found that cost was never what made cancelling
  // feel bad; distance and time were. So cancels are free, on a hit and on a
  // whiff, and a cancel is a loan: whatever it cost comes back if a hit lands
  // within `cancelLoanFrames`. The costs stay rules, in aura meter, so a
  // ruleset can charge for them again.
  cancelCost: 0,
  cancelOnWhiffCost: 0,
  cancelLoanFrames: 45,
  // A move started by a cancel winds up in this share of its windup, so it
  // can catch what the last move hit before it flies out of reach.
  cancelWindup: 0.5,
  // A heavy (or a cast) cancelled into a fresh direction dashes that way at
  // this many times the walk for `cancelDashFrames`, then settles to a walk.
  // Heavy, dash, heavy links only because of this (Fluid: 5 of 6 fighters
  // at 1.8x, 0 of 6 with a plain run; 2.4x overshot). Lights are left out:
  // they chain on hit already, and the feet walk through them anyway.
  cancelDash: 1.8,
  cancelDashFrames: 10,

  // The aura meter (issue #131): Fluid's meter, kept in the aura. Dealing
  // damage fills it `meterGainDealt` a point, taking it `meterGainTaken`; a
  // blow on a guard gives the attacker `meterGainBlocked` and the guard
  // `meterGainGuarded` a point, and a parry gives `parryMeterGain`. Health
  // here is 100 a body, close to a stock's worth of Fluid's %, so the
  // numbers carry over: about 83 dealt, a thug and a bit, fills a bar.
  // It holds two bars; Q (Maximum Output) spends one.
  meterMax: 200,
  meterBar: 100,
  meterGainDealt: 1.2,
  meterGainTaken: 0.8,
  meterGainBlocked: 0.5,
  meterGainGuarded: 0.3,
  parryMeterGain: 30,
  superCost: 100,

  // A Technique cast's windup takes this many light blows for their damage
  // and still comes out; a heavy blow, or one light more, stops it (Fluid's
  // `windupArmor: 'specials'`). Pressing first should win against a jab.
  castArmorHits: 1,

  // The aura strike costs `cost` of the pool, or `open` of an open field's
  // time. In the body layer the fist is already wrapped: it lands `layer` x
  // density harder. It breaks a guard for `guard` seconds and adds `poise`
  // of its damage to a boss's posture.
  aura: { cost: 0.3, open: 0.12, layer: 0.5, guard: 1.5, poise: 1.5 },

  // Authored frames, before the scales. Each light is -1 on hit from its
  // first active frame: its stun (x hitstunScale) is one frame short of what
  // is left of it (recovery x endLagScale).
  moves: {
    jab: move({ name: 'jab', label: 'Jab', kind: 'light', weight: 'light', gesture: MOVES.punchJab, wire: 0, hand: 'l', startup: 3, active: 2, recovery: 9, damage: 4, hitstun: 13, knock: 0.6, lift: 0.1, reach: 1.3, arc: 0.6, step: 0.15, stepIn: 'active', hitstop: 2 }),
    cross: move({ name: 'cross', label: 'Cross', kind: 'light', weight: 'light', gesture: MOVES.punchCross, wire: 1, hand: 'r', startup: 4, active: 2, recovery: 11, damage: 5, hitstun: 17, knock: 0.8, lift: 0.15, reach: 1.35, arc: 0.55, step: 0.2, stepIn: 'active', hitstop: 3 }),
    hook: move({ name: 'hook', label: 'Hook', kind: 'light', weight: 'heavy', gesture: MOVES.punchHook, wire: 2, hand: 'r', startup: 4, active: 3, recovery: 18, damage: 9, hitstun: 27, knock: 2.4, lift: 0.6, reach: 1.3, arc: 1.0, step: 0.25, stepIn: 'active', hitstop: 5 }),
    // Held toward the aim: the jab drives in behind the fist, live the whole way.
    lungeJab: move({ name: 'lungeJab', label: 'Lunging jab', kind: 'light', weight: 'light', gesture: MOVES.punchJab, wire: 0, hand: 'l', startup: 4, active: 8, recovery: 16, damage: 5, hitstun: 33, knock: 1.2, lift: 0.1, reach: 1.2, arc: 0.5, step: 1.8, stepIn: 'active', hitstop: 3 }),
    // Held away: a short jab, and the feet take you back out of reach after it.
    backJab: move({ name: 'backJab', label: 'Backstep jab', kind: 'light', weight: 'light', gesture: MOVES.punchJab, wire: 0, hand: 'l', startup: 3, active: 2, recovery: 12, damage: 3, hitstun: 18, knock: 1.6, lift: 0.1, reach: 1.45, arc: 0.6, step: -1.0, stepIn: 'recovery', hitstop: 2 }),
    // X: the aura gathers in the fist through a windup you can see coming.
    strike: move({ name: 'strike', label: 'Aura strike', kind: 'heavy', weight: 'aura', gesture: MOVES.auraStrike, wire: 3, hand: 'r', startup: 24, active: 3, recovery: 22, damage: 15, hitstun: 30, knock: 6.5, lift: 2.2, reach: 1.5, arc: 0.7, step: 0.6, stepIn: 'active', hitstop: 7 }),
  },
  // R repeated: each press inside the chain window throws the next.
  chain: ['jab', 'cross', 'hook'] as const satisfies readonly MoveName[],
  // R with a direction held against the aim.
  variants: { toward: 'lungeJab', away: 'backJab' } as const satisfies Record<string, MoveName>,
} as const;

export interface Timing { startup: number; active: number; recovery: number; total: number }

// A move's frames under the rules: a light is out on frame 1 when lights are
// instant, and windups and recoveries take their scales. `windup` is the
// share of its windup this one runs: FIGHT.cancelWindup for a move a cancel started.
export function timing(m: MoveDef, windup = 1): Timing {
  const startup = m.kind === 'light' && FIGHT.instantLights ? 1 : Math.max(1, Math.round(m.startup * FIGHT.startupScale * windup));
  const recovery = Math.round(m.recovery * FIGHT.endLagScale);
  return { startup, active: m.active, recovery, total: startup + m.active + recovery };
}

// The hitstun a blow deals under the rules.
export const stunOf = (m: MoveDef): number => Math.round(m.hitstun * FIGHT.hitstunScale);
// The blockstun a blow of `damage` deals to a guard under the rules: Fluid's
// 4 frames plus 0.55 a point of damage, then the scale.
export const blockstunOf = (damage: number): number => Math.max(1, Math.round((4 + damage * 0.55) * FIGHT.blockstunScale));

// What the `hits`-th hit of a combo (0 for the first) deals, as a share of the blow.
export const comboScale = (hits: number): number => Math.max(FIGHT.comboMinScale, 1 - FIGHT.comboFalloffPerHit * hits);

// Frames the attacker is ahead once a blow that connected on frame `hitFrame` ends.
export const advantage = (m: MoveDef, hitFrame: number, stun: number): number => stun - (timing(m).total - hitFrame);

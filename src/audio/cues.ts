import type { SynthName, SynthParams } from './synth';
import { TAKES, type TakeGroup } from './takes';

// Every sound the game makes, by name. A cue is layers: recordings (one of
// `s`, picked at random and never the one it played last, so repeats differ)
// and synthesized voices (`syn`), each with its own gain, pitch and delay.
// Gameplay asks for a cue by name and never for a file, so retuning a sound
// is an edit here and nowhere else.
//
// The recordings carry the physical part of a sound: a foot on gravel, a
// sleeve, a fist on a body, ice cracking, an arc, a flame catching. Most come
// as groups of takes cut from field and foley recordings (`R`, the groups in
// ./takes.ts, levelled by tools/sound-pack.mjs: steps and light foley at -30
// and -26 LUFS, the rest at -18); a few are Kenney's clips by name (`S`). The
// synthesized voices carry the energy around them.
//
// Techniques follow one grammar: a cast cue under the wind-up (air, cloth, a
// rise), an impact cue on the frame it lands (the recording, a crack on the
// front edge, a boom underneath), and for a Maximum Output a charge under the
// sign, an inhale (or rush) on the cut before the blow, the blow, and a tail
// the kit plays where its effect lands, the part other players hear.

export type Bus = 'sfx' | 'ui';

// `w` is the share of a layer's gain that follows the play's weight (a
// negative one fades as the weight grows); `len` cuts a recording short with
// a quick fade; `lp` and `hp` filter it.
interface Rec { gain?: number; pitch?: number; vary?: number; at?: number; lp?: number; hp?: number; w?: number; len?: number }
export type Layer =
  | ({ s: readonly string[] } & Rec)
  | { syn: SynthName; p?: SynthParams; gain?: number; pitch?: number; at?: number; w?: number };

export interface Cue {
  bus: Bus;
  layers: readonly Layer[];
  // Online, sent to the other players and played there at the caster.
  net?: boolean;
  // Reverb send; the room decides how much of it comes back.
  wet?: number;
  // Seconds before the same cue may sound again (a burst of hits in one frame is one sound).
  every?: number;
  // Pulls the ambience and the score down for a moment, by this much.
  duck?: number;
  // Held while its caller renews it (Audio.hold): its recordings loop.
  loop?: boolean;
}

// `footstep_wood_` and 5 → footstep_wood_000 … footstep_wood_004.
const v = (stem: string, count: number, from = 0): string[] => Array.from({ length: count }, (_, i) => `${stem}${String(from + i).padStart(3, '0')}`);
const S = (names: string | readonly string[], gain = 0.6, o: Rec = {}): Layer => ({ s: typeof names === 'string' ? [names] : names, gain, ...o });
// Every take of a recorded group.
const R = (group: TakeGroup, gain = 0.6, o: Rec = {}): Layer => ({ s: Array.from({ length: TAKES[group] }, (_, i) => `${group}_${i}`), gain, vary: 0.05, ...o });
const Y = (syn: SynthName, p: SynthParams = {}, o: { gain?: number; pitch?: number; at?: number; w?: number } = {}): Layer => ({ syn, p, ...o });

const SOFT_M = v('impactSoft_medium_', 3);
const GLASS_L = v('impactGlass_light_', 3), GLASS_H = v('impactGlass_heavy_', 3);
const BELL = v('impactBell_heavy_', 3);

const sfx = (layers: Layer[], o: Omit<Cue, 'bus' | 'layers'> = {}): Cue => ({ bus: 'sfx', layers, wet: 0.25, ...o });
const net = (layers: Layer[], o: Omit<Cue, 'bus' | 'layers' | 'net'> = {}): Cue => sfx(layers, { net: true, ...o });
const ui = (layers: Layer[], o: Omit<Cue, 'bus' | 'layers'> = {}): Cue => ({ bus: 'ui', layers, wet: 0, ...o });

export const CUES = {
  // ------------------------------------------------------------ footsteps
  // Per surface: the player's walk (a heel thud under it grows with the pace),
  // run and landing, and other bodies' steps from takes of their own.
  'step.stone': sfx([R('stone_walk', 0.71), Y('thud', { f: 95, dur: 0.07 }, { gain: 0.07, w: 1 })], { wet: 0.15 }),
  'step.stone.run': sfx([R('stone_run', 0.5), Y('thud', { f: 90, dur: 0.08 }, { gain: 0.06, w: 1 })], { wet: 0.15 }),
  'step.stone.other': sfx([R('stone_walk_b', 0.38, { pitch: 0.96 })], { wet: 0.15 }),
  'land.stone': sfx([R('stone_land', 0.87, { w: 0.4 }), R('stone_scrape', 0.24, { w: 1, at: 0.03 })], { wet: 0.2 }),
  'step.wood': sfx([R('wood_walk', 0.71), Y('thud', { f: 120, dur: 0.06 }, { gain: 0.06, w: 1 })], { wet: 0.2 }),
  'step.wood.run': sfx([R('wood_run', 0.46), Y('thud', { f: 110, dur: 0.07 }, { gain: 0.06, w: 1 })], { wet: 0.2 }),
  'step.wood.other': sfx([R('wood_walk_b', 0.53)], { wet: 0.2 }),
  'land.wood': sfx([R('wood_land', 0.87, { w: 0.4 }), Y('thud', { f: 100, dur: 0.12 }, { gain: 0.2, w: 1 })], { wet: 0.3 }),
  'step.grass': sfx([R('grass_walk', 0.4)], { wet: 0.05 }),
  'step.grass.run': sfx([R('grass_run', 0.74)], { wet: 0.05 }),
  'step.grass.other': sfx([R('grass_walk_b', 0.48, { pitch: 0.96 })], { wet: 0.05 }),
  'land.grass': sfx([R('grass_land', 0.55, { w: 0.4 })], { wet: 0.05 }),
  'step.gravel': sfx([R('gravel_walk', 0.38)], { wet: 0.1 }),
  'step.gravel.run': sfx([R('gravel_run', 0.5)], { wet: 0.1 }),
  'step.gravel.other': sfx([R('gravel_walk_b', 0.33, { pitch: 0.96 })], { wet: 0.1 }),
  'land.gravel': sfx([R('gravel_land', 0.87, { w: 0.4 }), R('gravel_scrape', 0.28, { w: 1, at: 0.04 })], { wet: 0.1 }),
  'step.sand': sfx([R('sand_walk', 0.67)], { wet: 0.05 }),
  'step.sand.run': sfx([R('sand_walk', 0.96, { pitch: 1.08, len: 0.4 })], { wet: 0.05 }),
  'step.sand.other': sfx([R('sand_walk', 0.59, { pitch: 0.92 })], { wet: 0.05 }),
  'land.sand': sfx([R('sand_walk', 0.75, { pitch: 0.88 }), R('gravel_land', 0.28, { lp: 2400, w: 1 })], { wet: 0.05 }),
  'step.water': sfx([R('water_walk', 0.37), Y('splash', { size: 0.5, bubbles: 1 }, { gain: 0.06, w: 1 })], { wet: 0.15 }),
  'step.water.run': sfx([R('water_walk', 0.45, { pitch: 1.1, len: 0.6 }), Y('splash', { size: 0.7, bubbles: 2 }, { gain: 0.13 })], { wet: 0.15 }),
  'step.water.other': sfx([R('water_walk', 0.26, { pitch: 0.92 })], { wet: 0.15 }),
  'land.water': sfx([R('water_walk', 0.53, { pitch: 0.85 }), Y('splash', { size: 1.5, bubbles: 4 }, { gain: 0.31, w: 0.6 }), Y('thud', { f: 70, dur: 0.2 }, { gain: 0.11, w: 1 })], { wet: 0.15 }),
  'step.wet': sfx([R('wet_walk', 0.44)], { wet: 0.15 }),
  'step.wet.run': sfx([R('wet_walk_b', 1.42)], { wet: 0.15 }),
  'step.wet.other': sfx([R('wet_walk_b', 0.73, { pitch: 0.94 })], { wet: 0.15 }),
  'land.wet': sfx([R('wet_walk_b', 1.19, { pitch: 0.9 }), R('stone_land', 0.62, { w: 1 })], { wet: 0.15 }),
  'step.ice': sfx([R('ice_walk', 0.64), Y('tinkle', { count: 2, spread: 0.05 }, { gain: 0.21 })], { wet: 0.2 }),
  'step.ice.run': sfx([R('ice_walk', 0.59, { pitch: 1.06, len: 0.4 }), Y('tinkle', { count: 3, spread: 0.05 }, { gain: 0.22 })], { wet: 0.2 }),
  'step.ice.other': sfx([R('ice_walk', 0.8, { pitch: 0.92 })], { wet: 0.2 }),
  'land.ice': sfx([R('ice_walk', 0.63, { pitch: 0.9 }), R('ice_crack', 0.29, { w: 1 }), Y('tinkle', { count: 6, spread: 0.2 }, { gain: 0.23 })], { wet: 0.25 }),
  'step.tile': sfx([R('tile_walk', 0.4)], { wet: 0.1 }),
  'step.tile.run': sfx([R('tile_run', 0.57)], { wet: 0.1 }),
  'step.tile.other': sfx([R('tile_walk_b', 0.48, { pitch: 0.96 })], { wet: 0.1 }),
  'land.tile': sfx([R('tile_land', 1.64, { w: 0.4 }), R('tile_scrape', 0.45, { w: 1, at: 0.03 })], { wet: 0.15 }),

  // ------------------------------------------------------------ the body
  // A landing's body thud (the surface's own landing plays with it), heavier
  // for a longer fall; cloth on a jump, a dash, a sharp turn.
  'jump': sfx([R('cloth_swish', 0.28, { pitch: 1.1 }), Y('whoosh', { dur: 0.22, f0: 300, f1: 1400 }, { gain: 0.09 })]),
  'land': sfx([R('body_thud', 0.3, { w: 0.8, lp: 5000 }), Y('thud', { f: 80, dur: 0.18 }, { gain: 0.17, w: 1 }), R('cloth_rustle', 0.14)], { wet: 0.2 }),
  'dash': sfx([Y('whoosh', { dur: 0.32, f0: 220, f1: 2600, peak: 0.35 }, { gain: 0.4 }), R('cloth_swish', 0.62, { pitch: 1.15 }), Y('thud', { f: 70, dur: 0.1 }, { gain: 0.22 })]),
  'cloth.turn': sfx([R('cloth_rustle', 0.28, { vary: 0.08 })], { wet: 0.05, every: 0.2 }),
  // A body thrown down and skidding (src/combat/enemies.ts), and one that falls and stays down.
  'body.fall': sfx([R('body_fall', 0.79, { w: 0.5 }), Y('thud', { f: 70, dur: 0.22 }, { gain: 0.36, w: 1 }), R('cloth_rustle', 0.28, { pitch: 0.85 })], { wet: 0.3, every: 0.08 }),
  'body.slide': sfx([R('gravel_scrape', 0.53, { lp: 3500 }), R('cloth_rustle', 0.23, { pitch: 0.8 })], { wet: 0.15, every: 0.16 }),

  // ------------------------------------------------------------ the full hand sign (Alt)
  'sign.begin': sfx([R('cloth_rustle', 0.45, { pitch: 0.9 }), Y('riser', { dur: 0.9, f0: 160, f1: 1400, tone: 0.2 }, { gain: 0.18 })]),
  'sign.seal': sfx([R('block', 1, { pitch: 1.15 }), Y('crack', { dur: 0.05, hp: 2600 }, { gain: 0.5 }), Y('thud', { f: 110, dur: 0.12 }, { gain: 0.58 })], { wet: 0.4 }),
  'sign.release': sfx([R('cloth_swish', 0.5), Y('whoosh', { dur: 0.35, f0: 400, f1: 3200 }, { gain: 0.35 }), Y('shimmer', { f: 660, dur: 1.4 }, { gain: 0.16 }), Y('boom', { f0: 120, f1: 50, dur: 0.4 }, { gain: 0.4 })], { wet: 0.5 }),
  'sign.primed': sfx([S('tick_002', 0.35, { pitch: 0.9 }), Y('shimmer', { f: 1320, dur: 0.9 }, { gain: 0.08 })]),

  // ------------------------------------------------------------ Recoil: kinetic energy, taken in and given back
  'recoil.cast': net([R('cloth_swish', 0.5, { pitch: 1.05 }), Y('whoosh', { dur: 0.24, f0: 160, f1: 900, peak: 0.7 }, { gain: 0.35 })]),
  'recoil.punch.hit': net([R('punch', 0.62, { pitch: 0.8 }), R('impact_deep', 0.33), Y('crack', { dur: 0.07 }, { gain: 0.26 }), Y('whoosh', { dur: 0.16, f0: 1600, f1: 400, peak: 0.08, q: 0.6 }, { gain: 0.29 }), Y('boom', { f0: 140, f1: 42, dur: 0.5 }, { gain: 0.37, w: 0.7 })], { wet: 0.35, duck: 0.3 }),
  'recoil.punch.whiff': net([R('swing', 0.7, { pitch: 0.85 }), Y('whoosh', { dur: 0.3, f0: 260, f1: 2000, peak: 0.4 }, { gain: 0.35 })]),
  'recoil.line': net([R('debris', 0.85), R('gravel_hit', 0.5, { pitch: 0.9 }), Y('rumble', { dur: 1.1, lp: 300 }, { gain: 0.6 }), Y('boom', { f0: 120, f1: 38, dur: 0.7 }, { gain: 0.6 }), Y('crack', { dur: 0.09, hp: 1200 }, { gain: 0.3 })], { wet: 0.4, duck: 0.3 }),
  'recoil.absorb': net([R('leather', 0.66, { pitch: 0.8 }), Y('inhale', { dur: 0.25, f1: 2500 }, { gain: 0.36 }), Y('tone', { f: 82, dur: 0.6, type: 1, lp: 400 }, { gain: 0.42 })]),
  'recoil.absorbed': net([R('punch_body', 0.47, { pitch: 0.7 }), S(v('impactPlate_heavy_', 2), 0.27, { pitch: 1.15 }), Y('thud', { f: 95, dur: 0.2 }, { gain: 0.39 }), Y('shimmer', { f: 220, dur: 0.7 }, { gain: 0.12 })], { wet: 0.35 }),
  'recoil.release': net([R('whoosh_deep', 0.6, { pitch: 1.2 }), Y('whoosh', { dur: 0.35, f0: 180, f1: 1600 }, { gain: 0.35 }), Y('boom', { f0: 100, f1: 40, dur: 0.45 }, { gain: 0.5 })]),
  'recoil.catch': net([R('punch_body', 0.38, { pitch: 1.1 }), S(v('impactWood_medium_', 2), 0.23), R('cloth_rustle', 0.23), Y('thud', { f: 100, dur: 0.12 }, { gain: 0.23 })]),
  'recoil.max.cast': sfx([R('cloth_swish', 0.56, { pitch: 0.8 }), Y('riser', { dur: 1.2, f0: 90, f1: 1800, tone: 0.5 }, { gain: 0.5 })]),
  'recoil.max.charge': sfx([Y('riser', { dur: 1.0, f0: 80, f1: 2400, tone: 0.5 }, { gain: 0.57 }), R('gravel_hit', 0.4, { pitch: 0.6, lp: 900 }), Y('boom', { f0: 60, f1: 40, dur: 1.2 }, { gain: 0.34 })], { duck: 0.6 }),
  'recoil.max.inhale': sfx([Y('inhale', { dur: 0.5, f1: 8000 }, { gain: 0.56 }), R('cloth_swish', 0.67, { pitch: 0.8 })]),
  'recoil.max.blow': sfx([R('impact_deep', 0.84), R('debris', 0.76, { pitch: 0.8 }), R('punch', 0.67, { pitch: 0.6 }), Y('crack', { dur: 0.12, hp: 900 }, { gain: 0.59 }), Y('boom', { f0: 95, f1: 26, dur: 1.8 }, { gain: 0.84 }), Y('rumble', { dur: 2.4, lp: 220 }, { gain: 0.67 })], { wet: 0.6, duck: 1 }),
  'recoil.max.tail': net([R('debris', 0.7, { pitch: 0.7 }), R('gravel_hit', 0.6, { at: 0.05 }), Y('rumble', { dur: 1.6, lp: 400 }, { gain: 0.6 }), Y('boom', { f0: 80, f1: 30, dur: 1.2 }, { gain: 0.5 })], { wet: 0.5 }),

  // ------------------------------------------------------------ Rime: water nucleated through the nails
  'rime.cast': net([R('ice_crack', 0.4, { pitch: 1.3 }), Y('whoosh', { dur: 0.28, f0: 1400, f1: 6000, q: 0.8 }, { gain: 0.25 }), Y('tinkle', { count: 5, spread: 0.2 }, { gain: 0.6 }), R('cloth_rustle', 0.25, { pitch: 1.2 })]),
  'rime.stitch.cast': net([R('icicle', 0.35, { pitch: 1.4 }), Y('inhale', { dur: 0.3, f1: 9000 }, { gain: 0.25 }), Y('tone', { f: 2400, glide: 3600, dur: 0.3 }, { gain: 0.04 })]),
  'rime.spike': net([R('ice_break', 0.85), Y('crack', { dur: 0.05, hp: 3000 }, { gain: 0.25 }), Y('thud', { f: 140, dur: 0.08 }, { gain: 0.25 })], { wet: 0.3 }),
  'rime.ridge': net([R('ice_break', 0.9, { pitch: 0.85 }), R('ice_crack', 0.6, { at: 0.05 }), Y('rumble', { dur: 0.7, lp: 500 }, { gain: 0.3 }), Y('tinkle', { count: 10, spread: 0.5 }, { gain: 0.5 })], { wet: 0.35 }),
  'rime.stitch': net([R('icicle', 1.24), R('ice_crack', 0.58, { pitch: 1.2 }), Y('shimmer', { f: 1760, dur: 1.1 }, { gain: 0.15 }), Y('tinkle', { count: 9, spread: 0.6 }, { gain: 0.88 })], { wet: 0.4 }),
  'rime.freeze': net([R('ice_crack', 0.87, { pitch: 0.8 }), R('ice_break', 0.48, { pitch: 0.7, at: 0.08 }), Y('rumble', { dur: 1.5, lp: 240 }, { gain: 0.39 }), Y('tinkle', { count: 18, spread: 1.2, lo: 1800 }, { gain: 0.52 })], { wet: 0.5 }),
  'rime.max.cast': sfx([R('ice_crack', 0.54, { pitch: 1.2 }), Y('riser', { dur: 1.2, f0: 600, f1: 9000, q: 1.5, tone: 0.1 }, { gain: 0.67 }), Y('tinkle', { count: 10, spread: 1.1 }, { gain: 0.67 })]),
  'rime.max.charge': sfx([R('ice_crack', 0.5, { pitch: 0.9 }), R('ice_crack', 0.35, { pitch: 1.1, at: 0.45 }), Y('riser', { dur: 1.0, f0: 500, f1: 9000, q: 1.2, tone: 0.15 }, { gain: 0.4 }), Y('tinkle', { count: 14, spread: 0.9 }, { gain: 0.5 }), Y('shimmer', { f: 1100, dur: 1.4 }, { gain: 0.08 })], { duck: 0.6 }),
  'rime.max.inhale': sfx([Y('inhale', { dur: 0.5, f1: 10000 }, { gain: 0.5 }), R('whoosh_deep', 0.4, { pitch: 1.3 })]),
  'rime.max.blow': sfx([R('shatter', 0.65, { pitch: 0.75 }), R('ice_break', 0.72, { pitch: 0.6 }), R('impact_deep', 0.44), Y('crack', { dur: 0.1, hp: 2500 }, { gain: 0.44 }), Y('boom', { f0: 90, f1: 30, dur: 1.4 }, { gain: 0.65 }), Y('tinkle', { count: 30, spread: 1.8, lo: 1500 }, { gain: 0.5 }), Y('shimmer', { f: 520, dur: 2.4 }, { gain: 0.11 })], { wet: 0.6, duck: 1 }),
  'rime.max.tail': net([R('icicle', 0.86, { pitch: 0.8 }), R('ice_crack', 0.74, { at: 0.1 }), Y('tinkle', { count: 22, spread: 1.6, lo: 1600 }, { gain: 0.74 }), Y('rumble', { dur: 1.4, lp: 300 }, { gain: 0.55 })], { wet: 0.5 }),

  // ------------------------------------------------------------ Electro: any energy in, only electricity out
  'electro.cast': net([R('spark', 0.29, { pitch: 1.1 }), R('cloth_rustle', 0.16, { pitch: 1.2 }), Y('buzz', { dur: 0.3, f: 120, band: 900, attack: 0.25 }, { gain: 0.08 }), Y('zap', { dur: 0.12, count: 4, hp: 3200 }, { gain: 0.16 })]),
  'electro.convert.cast': net([R('weld', 0.8), Y('buzz', { dur: 0.35, f: 60, band: 500 }, { gain: 0.32 }), Y('inhale', { dur: 0.18, f1: 3000 }, { gain: 0.4 })]),
  'electro.discharge': net([R('taser', 1.5), R('spark', 1.1), Y('zap', { dur: 0.3, count: 22 }, { gain: 1.1 }), Y('crack', { dur: 0.05, hp: 3000 }, { gain: 0.9 }), Y('boom', { f0: 150, f1: 60, dur: 0.3 }, { gain: 0.7, w: 0.6 })], { wet: 0.3, duck: 0.2 }),
  'electro.snap': net([R('spark', 0.36, { pitch: 1.2 }), Y('zap', { dur: 0.08, count: 5, hp: 4000 }, { gain: 0.19 })]),
  'electro.jump': net([R('spark', 1, { pitch: 1.15 }), Y('zap', { dur: 0.1, count: 8, hp: 2800 }, { gain: 0.7 })], { every: 0.03 }),
  'electro.water': net([R('sizzle', 0.5, { pitch: 1.3 }), R('spark', 0.5), Y('splash', { size: 0.8, bubbles: 3 }, { gain: 0.4 }), Y('zap', { dur: 0.45, count: 30, hp: 1800 }, { gain: 0.5 }), Y('buzz', { dur: 0.5, f: 100, band: 1200 }, { gain: 0.2 })], { wet: 0.4 }),
  'electro.metal': net([R('spark', 0.58), S(v('impactMetal_light_', 2), 0.41, { pitch: 1.3, vary: 0.1 }), Y('zap', { dur: 0.15, count: 10, hp: 3500 }, { gain: 0.41 }), Y('shimmer', { f: 1320, dur: 0.4 }, { gain: 0.06 })], { every: 0.04 }),
  // The held line: a hum laid end to end while the key is down, and its sputter as the Charge runs out.
  'electro.current': net([R('arc_loop', 0.53), R('crackle_loop', 0.3), Y('zap', { dur: 0.12, count: 6, hp: 3800 }, { gain: 0.2 })], { loop: true, every: 0.4 }),
  'electro.sputter': net([R('taser', 0.28, { pitch: 0.8 }), Y('zap', { dur: 0.3, count: 6, hp: 3800 }, { gain: 0.19 }), Y('tone', { f: 180, glide: 60, dur: 0.35, lp: 700 }, { gain: 0.09 })]),
  'electro.crackle': net([R('spark', 0.4, { pitch: 1.3, len: 0.25 }), Y('zap', { dur: 0.1, count: 4, hp: 5000 }, { gain: 0.15 })], { every: 0.08 }),
  'electro.converted': net([R('weld', 0.65), S(v('impactPlate_heavy_', 2), 0.3, { pitch: 1.3 }), Y('buzz', { dur: 0.4, f: 90, band: 1400 }, { gain: 0.22 }), Y('zap', { dur: 0.2, count: 10 }, { gain: 0.35 })], { wet: 0.3 }),
  'electro.backlash': net([R('taser', 0.51, { pitch: 0.8 }), R('spark', 0.38, { pitch: 0.9 }), Y('zap', { dur: 0.35, count: 24, hp: 1500 }, { gain: 0.32 }), Y('buzz', { dur: 0.4, f: 55, band: 700 }, { gain: 0.19 })]),
  'electro.supply': net([Y('heartbeat', { gain: 0.73 }), R('hum_loop', 0.66, { len: 0.7 }), Y('buzz', { dur: 0.7, f: 80, band: 700, attack: 0.5 }, { gain: 0.26 })]),
  'electro.spent': net([Y('heartbeat', { gain: 0.7 }), R('spark', 0.3, { pitch: 0.7 }), Y('tone', { f: 220, glide: 90, dur: 0.4, lp: 600 }, { gain: 0.16 })]),
  'electro.ignite': net([R('fire_whoosh', 0.38), R('spark', 0.25), Y('zap', { dur: 0.1, count: 6 }, { gain: 0.19 }), Y('rumble', { dur: 1.0, lp: 500 }, { gain: 0.19 })], { wet: 0.3 }),
  // A snap with nowhere to go: the air takes it a pace and no further.
  'electro.gap': net([R('spark', 0.7, { pitch: 1.1 }), Y('crack', { dur: 0.04, hp: 4200 }, { gain: 0.4 }), Y('zap', { dur: 0.14, count: 9, hp: 3600 }, { gain: 0.35 })]),
  // A heavy discharge landing: the crack in front, the thunder under it.
  'electro.thunder': net([R('thunder', 1.33), R('taser', 0.89, { pitch: 0.7 }), Y('crack', { dur: 0.08, hp: 1800 }, { gain: 1.04 }), Y('zap', { dur: 0.5, count: 34, hp: 1400 }, { gain: 0.74 }), Y('boom', { f0: 120, f1: 36, dur: 0.9 }, { gain: 0.89, w: 0.8 })], { wet: 0.5, duck: 0.4, every: 0.06 }),
  // A body locked by the current, and metal still holding it.
  'electro.seize': net([R('weld', 0.45), Y('buzz', { dur: 0.5, f: 70, band: 1800 }, { gain: 0.2 }), Y('zap', { dur: 0.45, count: 18, hp: 2600 }, { gain: 0.24 })], { every: 0.15 }),
  'electro.hum': sfx([R('hum_loop', 0.19, { len: 0.45 }), R('spark', 0.11, { pitch: 1.3, len: 0.2 }), Y('buzz', { dur: 0.45, f: 100, band: 900 }, { gain: 0.07 })], { every: 0.4 }),
  'electro.max.cast': sfx([R('hum_loop', 0.45, { len: 1.2 }), Y('riser', { dur: 1.2, f0: 120, f1: 3600, tone: 0.3 }, { gain: 0.35 }), Y('buzz', { dur: 1.2, f: 50, band: 600, attack: 1.0 }, { gain: 0.25 })]),
  'electro.max.charge': sfx([R('weld', 0.5, { pitch: 0.8 }), R('arc_loop', 0.5, { len: 1.0 }), Y('riser', { dur: 1.0, f0: 120, f1: 4200, tone: 0.35 }, { gain: 0.4 }), Y('buzz', { dur: 1.1, f: 50, band: 900, attack: 0.9 }, { gain: 0.3 }), Y('zap', { dur: 1.0, count: 26, hp: 3000 }, { gain: 0.25 })], { duck: 0.6 }),
  'electro.max.inhale': sfx([R('spark', 0.45), Y('inhale', { dur: 0.45, f1: 7000 }, { gain: 0.45 }), Y('buzz', { dur: 0.45, f: 100, band: 2400, attack: 0.4 }, { gain: 0.25 })]),
  'electro.max.blow': sfx([R('thunder', 0.84), R('taser', 0.76, { pitch: 0.6 }), R('impact_deep', 0.5), Y('crack', { dur: 0.14, hp: 1200 }, { gain: 0.67 }), Y('zap', { dur: 0.9, count: 70, hp: 1500 }, { gain: 0.59 }), Y('boom', { f0: 110, f1: 28, dur: 1.6 }, { gain: 0.76 }), Y('buzz', { dur: 1.4, f: 50, band: 500 }, { gain: 0.25 })], { wet: 0.6, duck: 1 }),
  'electro.max.tail': net([R('thunder', 0.52, { pitch: 0.8 }), R('spark', 0.47), Y('zap', { dur: 1.2, count: 40, hp: 2400 }, { gain: 0.39 }), Y('buzz', { dur: 1.6, f: 60, band: 800 }, { gain: 0.22 }), Y('rumble', { dur: 1.2, lp: 300 }, { gain: 0.3 })], { wet: 0.5 }),

  // ------------------------------------------------------------ Shift: translation through what lies between
  'shift.cast': net([R('cloth_swish', 0.29, { pitch: 1.25 }), Y('warp', { dur: 0.16, f0: 300, f1: 1400 }, { gain: 0.09 })]),
  'shift.translate.cast': net([R('swish', 0.2, { pitch: 1.3 }), Y('warp', { dur: 0.22, f0: 200, f1: 1800 }, { gain: 0.09 }), Y('inhale', { dur: 0.2 }, { gain: 0.11 })]),
  'shift.cut.hit': net([S(['knifeSlice', 'knifeSlice2'], 0.6), R('punch_body', 0.45), Y('tear', { dur: 0.12 }, { gain: 0.4 }), Y('warp', { dur: 0.25, f0: 1400, f1: 120 }, { gain: 0.16 }), Y('boom', { f0: 120, f1: 50, dur: 0.35 }, { gain: 0.4 })], { wet: 0.3 }),
  'shift.cut.whiff': net([R('swish', 0.6), S(['knifeSlice', 'knifeSlice2'], 0.35, { pitch: 1.1 }), Y('tear', { dur: 0.14 }, { gain: 0.25 })]),
  'shift.translate': net([R('whoosh_deep', 0.47, { pitch: 1.4 }), R('thwop', 0.31, { at: 0.05 }), Y('warp', { dur: 0.35, f0: 1600, f1: 90 }, { gain: 0.19 }), Y('thud', { f: 90, dur: 0.14 }, { gain: 0.27, at: 0.06 })], { wet: 0.3 }),
  'shift.max.cast': sfx([R('whoosh_heavy', 0.34, { pitch: 1.2 }), Y('riser', { dur: 1.2, f0: 200, f1: 4000, tone: 0.3 }, { gain: 0.39 }), Y('warp', { dur: 1.1, f0: 80, f1: 900 }, { gain: 0.11 })]),
  'shift.max.charge': sfx([R('whoosh_heavy', 0.28, { pitch: 1.3 }), Y('riser', { dur: 1.0, f0: 160, f1: 4800, tone: 0.35 }, { gain: 0.37 }), Y('warp', { dur: 1.0, f0: 60, f1: 1200 }, { gain: 0.1 })], { duck: 0.6 }),
  'shift.max.rush': sfx([R('whoosh_heavy', 0.66, { pitch: 1.4, len: 0.6 }), Y('whoosh', { dur: 0.5, f0: 200, f1: 5000, peak: 0.85 }, { gain: 0.45 }), Y('warp', { dur: 0.45, f0: 120, f1: 2600 }, { gain: 0.13 })]),
  'shift.max.blow': sfx([S(['knifeSlice', 'knifeSlice2'], 0.57, { pitch: 0.7 }), R('swish', 0.57, { pitch: 0.7 }), R('impact_deep', 0.57), Y('tear', { dur: 0.25 }, { gain: 0.42 }), Y('crack', { dur: 0.1 }, { gain: 0.42 }), Y('boom', { f0: 110, f1: 30, dur: 1.4 }, { gain: 0.64 })], { wet: 0.6, duck: 1 }),
  'shift.max.tail': net([R('whoosh_deep', 0.49, { pitch: 0.8 }), Y('warp', { dur: 0.6, f0: 2000, f1: 60 }, { gain: 0.25 }), Y('rumble', { dur: 1.0 }, { gain: 0.49 }), Y('tear', { dur: 0.3 }, { gain: 0.37 })], { wet: 0.4 }),

  // ------------------------------------------------------------ Echo: vibration through connected matter
  'echo.cast': net([R('pipe', 0.2, { pitch: 1.3 }), Y('tone', { f: 220, dur: 0.5, type: 1, lp: 900 }, { gain: 0.13 }), Y('shimmer', { f: 440, dur: 0.6 }, { gain: 0.05 })]),
  'echo.ring': net([R('metal_ring', 0.43, { pitch: 1.2 }), S(BELL, 0.22, { pitch: 1.3, vary: 0.06 }), Y('shimmer', { f: 587, dur: 1.4 }, { gain: 0.12 }), Y('thud', { f: 160, dur: 0.1 }, { gain: 0.22 })], { wet: 0.55, every: 0.06 }),
  'echo.shatter': net([R('shatter', 0.62), R('pipe', 0.31, { pitch: 0.8 }), Y('crack', { dur: 0.1, hp: 2000 }, { gain: 0.31 }), Y('shimmer', { f: 880, dur: 1.8 }, { gain: 0.14 }), Y('boom', { f0: 130, f1: 45, dur: 0.6 }, { gain: 0.34 })], { wet: 0.6, duck: 0.4 }),
  'echo.quiet': net([R('bowl', 0.25, { pitch: 0.6, lp: 800, len: 0.8 }), Y('inhale', { dur: 0.35, f1: 1200 }, { gain: 0.25 }), Y('tone', { f: 110, dur: 0.8, lp: 300 }, { gain: 0.25 })]),
  'echo.damped': net([R('punch_body', 0.45, { pitch: 0.6, lp: 700 }), Y('tone', { f: 330, glide: 110, dur: 0.4, lp: 600 }, { gain: 0.2 })]),
  'echo.max.cast': sfx([R('bowl', 0.29, { len: 1.3 }), Y('riser', { dur: 1.2, f0: 110, f1: 2200, tone: 0.4 }, { gain: 0.29 }), Y('shimmer', { f: 220, dur: 1.5 }, { gain: 0.1 })]),
  'echo.max.charge': sfx([R('bowl', 0.35, { pitch: 0.8, len: 1.2 }), Y('riser', { dur: 1.0, f0: 110, f1: 2600, tone: 0.45 }, { gain: 0.31 }), Y('shimmer', { f: 196, dur: 1.6 }, { gain: 0.14 })], { duck: 0.6 }),
  'echo.max.drop': sfx([R('bowl', 0.79, { pitch: 0.5 }), Y('shimmer', { f: 98, dur: 1.2 }, { gain: 0.33 })]),
  'echo.max.blow': sfx([R('bowl', 0.72, { pitch: 0.45 }), R('impact_deep', 0.5), S(BELL, 0.36, { pitch: 0.4 }), Y('crack', { dur: 0.1, hp: 1500 }, { gain: 0.29 }), Y('boom', { f0: 98, f1: 32, dur: 2 }, { gain: 0.65 }), Y('shimmer', { f: 147, dur: 3.2 }, { gain: 0.22 }), Y('rumble', { dur: 2.2 }, { gain: 0.4 })], { wet: 0.8, duck: 1 }),
  'echo.max.tail': net([R('bowl', 0.6, { pitch: 0.55 }), S(BELL, 0.35, { pitch: 0.5 }), Y('shimmer', { f: 196, dur: 2.4 }, { gain: 0.25 }), Y('rumble', { dur: 1.5 }, { gain: 0.4 })], { wet: 0.7 }),

  // ------------------------------------------------------------ Tension: lines strung, drawn and let go
  // A wire under load is a plucked string: it rises as it tightens, cracks
  // when it lets go, and falls flat when it goes slack. Rope creaks carry the
  // draw; a blade's slice carries a line cutting across a body.
  'tension.cast': net([R('cloth_swish', 0.23, { pitch: 1.15 }), Y('whoosh', { dur: 0.18, f0: 600, f1: 2400, peak: 0.6, q: 2 }, { gain: 0.11 })]),
  'tension.thread': net([R('stretch', 0.57, { pitch: 1.3, len: 0.3 }), Y('tear', { dur: 0.1 }, { gain: 0.26, pitch: 1.3 }), Y('twang', { f: 330, bend: 0.75, bendDur: 0.08, dur: 0.7 }, { gain: 0.64 }), S('tick_002', 0.36, { pitch: 0.8 })], { wet: 0.3 }),
  'tension.pin': sfx([S(v('impactWood_light_', 2), 0.35, { pitch: 1.3 }), Y('thud', { f: 140, dur: 0.06 }, { gain: 0.25 })]),
  'tension.snare': net([R('rope_tight', 0.7), R('cloth_rustle', 0.52, { pitch: 0.85 }), Y('twang', { f: 147, bend: 0.6, bendDur: 0.15, dur: 0.9 }, { gain: 0.58 }), Y('thud', { f: 110, dur: 0.12 }, { gain: 0.35 })], { wet: 0.3 }),
  'tension.trip': net([R('rope_creak', 0.45, { pitch: 1.2 }), R('punch_body', 0.4, { pitch: 0.9 }), Y('twang', { f: 262, bend: 1.5, bendDur: 0.1, dur: 0.8 }, { gain: 0.45 }), Y('crack', { dur: 0.04, hp: 2400 }, { gain: 0.18 })], { wet: 0.3, every: 0.05 }),
  'tension.draw': net([R('rope_creak', 0.92), R('rope_tight', 0.53, { at: 0.1 }), Y('tone', { f: 98, glide: 196, dur: 0.9, type: 3, lp: 700 }, { gain: 0.13 }), Y('twang', { f: 110, bend: 0.5, bendDur: 0.8, dur: 1.0, bright: 0.4 }, { gain: 0.4 })], { wet: 0.25 }),
  'tension.taut': sfx([R('stretch', 0.71), Y('twang', { f: 392, dur: 1.1, bright: 0.9 }, { gain: 0.36 }), R('rope_creak', 0.43, { pitch: 1.3 })], { wet: 0.25 }),
  'tension.snap': net([R('rope_tight', 0.68, { pitch: 1.3, len: 0.3 }), Y('crack', { dur: 0.07, hp: 1800 }, { gain: 0.57 }), Y('twang', { f: 220, bend: 2.2, bendDur: 0.05, dur: 0.6 }, { gain: 0.57 }), Y('whoosh', { dur: 0.2, f0: 2600, f1: 700, peak: 0.1, q: 1.4 }, { gain: 0.4 }), S('drawKnife1', 0.34, { pitch: 1.2 })], { wet: 0.35, duck: 0.2 }),
  'tension.cut': net([S(['knifeSlice', 'knifeSlice2'], 0.69), R('punch_body', 0.5, { pitch: 1.1 }), Y('crack', { dur: 0.05, hp: 2000 }, { gain: 0.31 })], { wet: 0.3, every: 0.04 }),
  'tension.break': net([R('stretch', 0.4, { pitch: 1.4, len: 0.25 }), Y('crack', { dur: 0.09, hp: 1400 }, { gain: 0.5 }), Y('twang', { f: 523, bend: 1.8, bendDur: 0.04, dur: 0.4, bright: 0.95 }, { gain: 0.35 }), S(v('impactMetal_light_', 2), 0.25, { pitch: 1.4 })], { wet: 0.3 }),
  'tension.backlash': sfx([R('punch_body', 0.5, { pitch: 1.2 }), Y('crack', { dur: 0.06, hp: 2200 }, { gain: 0.4 }), Y('twang', { f: 466, bend: 1.6, bendDur: 0.05, dur: 0.35 }, { gain: 0.35 })], { wet: 0.2 }),
  'tension.reel': net([R('rope_creak', 0.5, { pitch: 1.3 }), R('cloth_swish', 0.45), Y('whoosh', { dur: 0.5, f0: 300, f1: 2200, peak: 0.4 }, { gain: 0.35 }), Y('twang', { f: 196, bend: 0.5, bendDur: 0.4, dur: 0.6 }, { gain: 0.35 })]),
  'tension.sling': net([R('swish', 0.33, { pitch: 0.9 }), Y('whoosh', { dur: 0.35, f0: 200, f1: 1600, peak: 0.3 }, { gain: 0.23 }), Y('twang', { f: 175, bend: 1.6, bendDur: 0.06, dur: 0.5 }, { gain: 0.23 })]),
  'tension.slack.cast': net([R('cloth_rustle', 0.25, { pitch: 0.9 }), Y('inhale', { dur: 0.2, f1: 1800 }, { gain: 0.1 })]),
  'tension.slack': net([R('rope_creak', 0.4, { pitch: 0.8 }), R('cloth_rustle', 0.4, { pitch: 0.75 }), Y('twang', { f: 196, bend: 1.9, bendDur: 0.35, dur: 0.8, bright: 0.5 }, { gain: 0.4 }), Y('whoosh', { dur: 0.3, f0: 900, f1: 250, peak: 0.2 }, { gain: 0.22 })], { wet: 0.3 }),
  'tension.spoil': net([R('leather', 0.95, { pitch: 0.8 }), Y('tone', { f: 330, glide: 110, dur: 0.35, lp: 900 }, { gain: 0.3 }), Y('thud', { f: 90, dur: 0.2 }, { gain: 0.76 })], { wet: 0.3 }),
  'tension.max.cast': sfx([R('rope_tight', 0.46, { pitch: 0.8 }), Y('riser', { dur: 1.2, f0: 120, f1: 2000, tone: 0.5 }, { gain: 0.4 }), Y('twang', { f: 147, bend: 0.5, bendDur: 1.1, dur: 1.4, bright: 0.5 }, { gain: 0.34 })]),
  'tension.max.charge': sfx([R('rope_creak', 1, { pitch: 0.8 }), R('rope_tight', 0.66, { at: 0.5 }), Y('riser', { dur: 1.0, f0: 110, f1: 2400, tone: 0.45 }, { gain: 0.66 }), Y('twang', { f: 110, bend: 0.5, bendDur: 0.9, dur: 1.4, bright: 0.4 }, { gain: 0.5 })], { duck: 0.6 }),
  'tension.max.spread': sfx([R('stretch', 0.45), Y('twang', { f: 294, dur: 0.9 }, { gain: 0.34 }), Y('twang', { f: 392, dur: 0.9, bright: 0.9 }, { gain: 0.28, at: 0.07 }), Y('twang', { f: 440, dur: 0.9 }, { gain: 0.28, at: 0.14 }), Y('tear', { dur: 0.3 }, { gain: 0.22 })], { wet: 0.4 }),
  'tension.max.blow': sfx([R('impact_deep', 0.56), R('rope_tight', 0.45, { pitch: 1.4, len: 0.3 }), S(['knifeSlice', 'knifeSlice2'], 0.45, { pitch: 0.8 }), Y('crack', { dur: 0.12, hp: 1200 }, { gain: 0.52 }), Y('twang', { f: 110, bend: 2.5, bendDur: 0.06, dur: 1.6 }, { gain: 0.52 }), Y('boom', { f0: 110, f1: 30, dur: 1.6 }, { gain: 0.63 }), Y('rumble', { dur: 1.8, lp: 260 }, { gain: 0.37 })], { wet: 0.6, duck: 1 }),
  'tension.max.tail': net([R('rope_creak', 0.73, { pitch: 0.7 }), R('debris', 0.58, { pitch: 0.8 }), Y('twang', { f: 147, bend: 1.4, bendDur: 0.2, dur: 1.8, bright: 0.6 }, { gain: 0.58 }), Y('rumble', { dur: 1.4, lp: 360 }, { gain: 0.58 })], { wet: 0.5 }),

  // ------------------------------------------------------------ Dark Dimension: a seam opened in space, things put away and let out
  'dark.cast': net([R('cloth_swish', 0.45, { pitch: 1.15 }), Y('tear', { dur: 0.16 }, { gain: 0.18 })]),
  'dark.summon.cast': net([R('cloth_rustle', 0.4, { pitch: 0.95 }), Y('inhale', { dur: 0.2, f1: 1600 }, { gain: 0.14 })]),
  'dark.arsenal.cast': net([R('cloth_rustle', 0.35, { pitch: 1.3 }), S('tick_002', 0.25, { pitch: 1.4 }), S('tick_002', 0.2, { pitch: 1.6, at: 0.07 })]),
  'dark.seal': net([Y('hollow', { dur: 0.3 }, { gain: 0.8 }), Y('tear', { dur: 0.1 }, { gain: 0.2 }), R('thwop', 0.6, { pitch: 0.7, at: 0.27 })], { wet: 0.15 }),
  'dark.summon': net([R('whoosh_deep', 0.41, { pitch: 1.2, len: 0.5 }), Y('hollow', { dur: 0.36, out: 1 }, { gain: 0.66 }), Y('whoosh', { dur: 0.3, f0: 1400, f1: 260, peak: 0.1 }, { gain: 0.21 })], { wet: 0.3 }),
  'dark.fizzle': net([R('thwop', 0.18, { pitch: 1.4 }), Y('tear', { dur: 0.08 }, { gain: 0.11, pitch: 0.7 }), Y('hollow', { dur: 0.12, thump: 0.15 }, { gain: 0.14, pitch: 1.5 })]),
  'dark.refuse': net([R('thwop', 0.63, { pitch: 1.2 }), Y('hollow', { dur: 0.16, out: 1, thump: 0.3 }, { gain: 0.63, pitch: 1.3 })]),
  'dark.strike': net([R('punch', 0.7, { pitch: 0.8 }), S(v('impactWood_heavy_', 2), 0.4, { pitch: 0.9 }), Y('boom', { f0: 120, f1: 40, dur: 0.45 }, { gain: 0.45 })], { wet: 0.3, every: 0.05 }),
  'dark.water': net([R('pour', 0.37, { pitch: 0.7 }), Y('splash', { size: 2.2, bubbles: 6 }, { gain: 0.47 }), Y('thud', { f: 70, dur: 0.25 }, { gain: 0.23 })], { wet: 0.35 }),
  'dark.fire': net([R('fire_whoosh', 0.54), R('fire_crackle', 0.35, { at: 0.2 }), Y('sizzle', { dur: 1.1, hp: 900, pops: 30 }, { gain: 0.19 }), Y('boom', { f0: 90, f1: 40, dur: 0.6 }, { gain: 0.31 })], { wet: 0.35 }),
  'dark.fuel': net([R('pour', 0.3), Y('splash', { size: 1.2, bubbles: 2 }, { gain: 0.18, pitch: 0.7 })]),
  'dark.release': net([R('whoosh_heavy', 0.51, { pitch: 0.8 }), Y('hollow', { dur: 0.6, out: 1, thump: 0.9 }, { gain: 0.62, pitch: 0.7 }), Y('rumble', { dur: 1.0, lp: 420 }, { gain: 0.36 })], { wet: 0.45, duck: 0.4 }),
  'dark.max.cast': sfx([R('whoosh_heavy', 0.3, { pitch: 0.6 }), Y('riser', { dur: 1.2, f0: 70, f1: 900, tone: 0.6 }, { gain: 0.35 }), Y('hollow', { dur: 1.1, thump: 0.2 }, { gain: 0.2, pitch: 0.6 })]),
  'dark.max.charge': sfx([R('whoosh_heavy', 0.35, { pitch: 0.55 }), Y('riser', { dur: 1.0, f0: 60, f1: 1200, tone: 0.6 }, { gain: 0.4 }), Y('hollow', { dur: 1.0, thump: 0.4 }, { gain: 0.35, pitch: 0.5 })], { duck: 0.7 }),
  'dark.max.inhale': sfx([R('whoosh_deep', 0.3, { pitch: 0.6 }), Y('hollow', { dur: 0.45, thump: 0 }, { gain: 0.33, pitch: 0.8 }), Y('inhale', { dur: 0.4, f1: 2200 }, { gain: 0.13 })]),
  'dark.max.blow': sfx([R('impact_deep', 0.84, { pitch: 0.8 }), R('punch', 0.59, { pitch: 0.6 }), Y('hollow', { dur: 0.7, out: 1, thump: 1 }, { gain: 0.76, pitch: 0.6 }), Y('boom', { f0: 90, f1: 28, dur: 1.6 }, { gain: 0.76 })], { wet: 0.55, duck: 1 }),
  'dark.max.tail': net([R('whoosh_heavy', 0.5, { pitch: 0.7 }), Y('hollow', { dur: 0.5, out: 1, thump: 0.5 }, { gain: 0.6, pitch: 0.8 }), Y('rumble', { dur: 1.4, lp: 400 }, { gain: 0.5 })], { wet: 0.5 }),

  // ------------------------------------------------------------ Friction: the grip of the skin, raised or let go
  'friction.cast': net([R('cloth_swish', 0.71, { pitch: 1.05 }), R('squeak', 0.48, { pitch: 1.1, len: 0.15 }), Y('squeak', { f: 1500, glide: 2100, dur: 0.09, rate: 52 }, { gain: 0.16 })]),
  'friction.grip': net([R('leather', 0.74), R('punch_body', 0.49, { pitch: 1.1 }), R('squeak', 0.49, { len: 0.2 }), Y('thud', { f: 110, dur: 0.1 }, { gain: 0.37 }), R('cloth_rustle', 0.43, { pitch: 0.8 })], { wet: 0.2 }),
  'friction.grip.whiff': net([R('cloth_swish', 0.45, { pitch: 1.2 }), Y('whoosh', { dur: 0.22, f0: 300, f1: 1600, peak: 0.5 }, { gain: 0.25 })]),
  'friction.throw': net([R('swing', 0.42, { pitch: 0.7 }), R('cloth_swish', 0.42, { pitch: 0.7 }), Y('whoosh', { dur: 0.4, f0: 160, f1: 1400, peak: 0.35 }, { gain: 0.28 }), Y('boom', { f0: 110, f1: 45, dur: 0.35 }, { gain: 0.21 })], { wet: 0.3 }),
  'friction.slam': net([R('body_fall', 0.77), R('punch', 0.6, { pitch: 0.8 }), S(v('impactWood_heavy_', 2), 0.3, { pitch: 0.85 }), Y('crack', { dur: 0.08, hp: 1400 }, { gain: 0.3 }), Y('boom', { f0: 120, f1: 36, dur: 0.6 }, { gain: 0.51 })], { wet: 0.4, duck: 0.3 }),
  'friction.slips': net([R('squeak', 0.32, { pitch: 1.2 }), Y('squeak', { f: 2600, glide: 700, dur: 0.22, rate: 38 }, { gain: 0.1 }), Y('whoosh', { dur: 0.2, f0: 900, f1: 300, peak: 0.2 }, { gain: 0.11 })]),
  'friction.wrist': net([R('leather', 1, { pitch: 1.3, len: 0.25 }), Y('crack', { dur: 0.04, hp: 2200 }, { gain: 0.6 })]),
  'friction.slip.cast': net([R('cloth_rustle', 0.25, { pitch: 1.3 }), Y('inhale', { dur: 0.18, f1: 3000 }, { gain: 0.11 })]),
  'friction.push': net([R('squeak', 0.65), R('wood_run', 0.78, { pitch: 0.85 }), Y('whoosh', { dur: 0.45, f0: 200, f1: 1100, peak: 0.25 }, { gain: 0.46 })]),
  'friction.skid': net([R('stone_scrape', 0.35, { len: 0.35 }), Y('whoosh', { dur: 0.36, f0: 2400, f1: 3200, peak: 0.5, q: 0.6 }, { gain: 0.07 }), Y('squeak', { f: 900, dur: 0.3, rate: 70, q: 3 }, { gain: 0.02 })], { every: 0.12 }),
  'friction.bowl': net([R('body_fall', 0.5, { pitch: 1.1 }), Y('thud', { f: 90, dur: 0.16 }, { gain: 0.32 }), Y('squeak', { f: 1400, glide: 900, dur: 0.12 }, { gain: 0.08 })], { wet: 0.25 }),
  'friction.glance': net([R('squeak', 0.25, { pitch: 1.3, len: 0.2 }), Y('whoosh', { dur: 0.18, f0: 1800, f1: 600, peak: 0.15 }, { gain: 0.11 })]),
  'friction.stop': net([R('squeak', 0.33), R('stone_scrape', 0.22, { pitch: 1.2, len: 0.25 }), Y('thud', { f: 120, dur: 0.07 }, { gain: 0.11 })], { every: 0.1 }),
  'friction.open': net([R('cloth_rustle', 0.23), R('leather', 0.17), Y('inhale', { dur: 0.22, f1: 1800 }, { gain: 0.08 })]),
  'friction.climb': net([R('cloth_rustle', 0.3, { pitch: 1.2, vary: 0.1 }), R('squeak', 0.3, { pitch: 1.2, len: 0.15 }), R('punch_body', 0.15, { pitch: 1.5 })], { every: 0.12 }),
  'friction.kick': net([R('punch', 0.3, { pitch: 0.9 }), R('swing', 0.25), R('cloth_swish', 0.2, { pitch: 1.1 }), Y('thud', { f: 100, dur: 0.12 }, { gain: 0.18 })]),
  'friction.rail': net([R('wood_run', 0.84, { pitch: 1.1 }), R('squeak', 0.48, { pitch: 1.3, len: 0.15 }), Y('thud', { f: 130, dur: 0.08 }, { gain: 0.36 })], { every: 0.06 }),
  'friction.max.cast': sfx([R('squeak', 0.4, { pitch: 0.8 }), Y('riser', { dur: 1.2, f0: 140, f1: 2000, tone: 0.35 }, { gain: 0.4 }), Y('squeak', { f: 700, glide: 2600, dur: 1.1, rate: 30, q: 4 }, { gain: 0.06 })]),
  'friction.max.charge': sfx([R('cloth_swish', 0.5, { pitch: 0.7 }), R('squeak', 0.4, { pitch: 0.9, at: 0.5 }), Y('riser', { dur: 1.0, f0: 120, f1: 2600, tone: 0.4 }, { gain: 0.4 }), Y('squeak', { f: 600, glide: 3000, dur: 1.0, rate: 24, q: 4 }, { gain: 0.08 })], { duck: 0.6 }),
  'friction.max.inhale': sfx([R('squeak', 0.6, { pitch: 1.2 }), R('cloth_swish', 0.6, { pitch: 0.6 }), Y('inhale', { dur: 0.4, f1: 5000 }, { gain: 0.3 })]),
  'friction.max.blow': sfx([R('punch', 0.84, { pitch: 0.6 }), R('impact_deep', 0.67), R('debris', 0.42), Y('crack', { dur: 0.1, hp: 1200 }, { gain: 0.5 }), Y('boom', { f0: 100, f1: 30, dur: 1.5 }, { gain: 0.76 }), Y('whoosh', { dur: 0.9, f0: 120, f1: 900, peak: 0.2 }, { gain: 0.38 })], { wet: 0.55, duck: 1 }),
  'friction.max.tail': net([R('stone_scrape', 0.7, { pitch: 0.8 }), Y('whoosh', { dur: 1.2, f0: 2600, f1: 3400, peak: 0.15, q: 0.5 }, { gain: 0.35 }), Y('rumble', { dur: 1.2, lp: 500 }, { gain: 0.58 }), Y('squeak', { f: 1100, glide: 500, dur: 0.9, rate: 34 }, { gain: 0.12 })], { wet: 0.45 }),

  // ------------------------------------------------------------ Fuel: vapour laid, herded, and lit by something else
  'fuel.cast': net([R('cloth_rustle', 0.25, { pitch: 0.95 }), R('gas_loop', 0.32, { len: 0.4 }), Y('vent', { dur: 0.35, f: 700, glide: 1400, attack: 0.12 }, { gain: 0.13 })]),
  'fuel.lay': net([R('gas_loop', 0.32, { len: 0.7 }), Y('vent', { dur: 0.7, f: 1100, glide: 500, flutter: 9 }, { gain: 0.16 }), R('cloth_rustle', 0.16, { pitch: 1.2 })]),
  'fuel.pour': net([R('pour', 0.2, { len: 0.3 }), Y('vent', { dur: 0.3, f: 800, flutter: 12 }, { gain: 0.08 })], { every: 0.22 }),
  'fuel.herd': net([R('gas_loop', 0.23, { pitch: 0.8, len: 0.5 }), Y('inhale', { dur: 0.4, f1: 1400 }, { gain: 0.1 }), Y('vent', { dur: 0.5, f: 420, glide: 300, flutter: 4 }, { gain: 0.1 })]),
  'fuel.herding': net([R('gas_loop', 0.2, { pitch: 0.7, len: 0.45 }), Y('vent', { dur: 0.45, f: 380, flutter: 3 }, { gain: 0.07 })], { every: 0.4 }),
  'fuel.soak': net([R('pour', 0.25), Y('vent', { dur: 0.25, f: 1800, glide: 900, attack: 0.02 }, { gain: 0.13 }), Y('splash', { size: 0.35, bubbles: 1 }, { gain: 0.08 })]),
  'fuel.clear': net([R('whoosh_deep', 0.23, { pitch: 1.3, len: 0.5 }), Y('whoosh', { dur: 0.45, f0: 900, f1: 260, peak: 0.25 }, { gain: 0.18 }), Y('vent', { dur: 0.4, f: 500 }, { gain: 0.08 })]),
  'fuel.take': net([R('gas_loop', 0.25, { pitch: 0.9, len: 0.8 }), R('pour', 0.2, { at: 0.2 }), Y('vent', { dur: 0.8, f: 300, glide: 1200, attack: 0.3 }, { gain: 0.15 })]),
  'fuel.drum': net([S(v('impactMetal_light_', 2), 0.35, { pitch: 0.7 }), R('gas_loop', 0.6, { len: 1.2 }), Y('vent', { dur: 1.2, f: 1400, flutter: 14 }, { gain: 0.25 })]),
  // The lighter: the lid's click, the wheel's rasp on the flint, the flame's soft catch.
  'fuel.lighter': net([R('zippo', 0.44), Y('sizzle', { dur: 0.1, hp: 2800, pops: 5 }, { gain: 0.08, at: 0.03 }), Y('vent', { dur: 0.3, f: 900, attack: 0.03 }, { gain: 0.07, at: 0.06 })]),
  'fuel.catch': net([R('fire_whoosh', 0.3, { len: 0.5 }), Y('whump', { size: 0.5 }, { gain: 0.2 }), Y('sizzle', { dur: 0.4, hp: 900, pops: 8 }, { gain: 0.05 })], { every: 0.07 }),
  'fuel.flash': net([R('fire_whoosh', 0.85, { pitch: 0.85 }), R('ignite', 0.43), Y('whump', { size: 1.3 }, { gain: 0.64 }), Y('rumble', { dur: 1.3, lp: 600, attack: 0.03 }, { gain: 0.34 }), Y('sizzle', { dur: 1.0, hp: 1000, pops: 26 }, { gain: 0.13 })], { wet: 0.4, duck: 0.35, every: 0.2 }),
  'fuel.blast': net([R('fire_whoosh', 1, { pitch: 0.7 }), R('impact_deep', 0.8), R('debris', 0.6), S(v('impactMetal_heavy_', 2), 0.35, { pitch: 0.55 }), Y('whump', { size: 2 }, { gain: 0.9 }), Y('crack', { dur: 0.1, hp: 900 }, { gain: 0.5 }), Y('rumble', { dur: 2, lp: 500 }, { gain: 0.65 })], { wet: 0.5, duck: 0.6 }),
  'fuel.alight': sfx([R('fire_crackle', 0.48), Y('sizzle', { dur: 0.5, hp: 1200, pops: 14 }, { gain: 0.12 }), Y('tone', { f: 180, glide: 120, dur: 0.35, lp: 500 }, { gain: 0.08 })], { every: 0.45 }),
  'fuel.max.cast': sfx([R('gas_loop', 0.33, { len: 1.2 }), Y('riser', { dur: 1.2, f0: 70, f1: 1200, tone: 0.3 }, { gain: 0.29 }), Y('vent', { dur: 1.2, f: 300, glide: 1500, flutter: 5, attack: 0.9 }, { gain: 0.17 })]),
  'fuel.max.charge': sfx([R('gas_loop', 0.43, { pitch: 0.8, len: 1.1 }), Y('riser', { dur: 1.0, f0: 60, f1: 1500, tone: 0.3 }, { gain: 0.34 }), Y('vent', { dur: 1.1, f: 250, glide: 1800, flutter: 6, attack: 0.9 }, { gain: 0.26 })], { duck: 0.6 }),
  'fuel.max.inhale': sfx([R('steam', 0.45, { pitch: 0.8, len: 0.5 }), Y('inhale', { dur: 0.5, f1: 2600 }, { gain: 0.5 }), Y('vent', { dur: 0.5, f: 2200, glide: 400 }, { gain: 0.2 })]),
  'fuel.max.blow': sfx([R('fire_whoosh', 0.84, { pitch: 0.6 }), R('impact_deep', 0.67), R('pour', 0.5, { pitch: 0.6 }), Y('splash', { size: 3, bubbles: 9 }, { gain: 0.42 }), Y('boom', { f0: 90, f1: 30, dur: 1.4 }, { gain: 0.76 }), Y('vent', { dur: 1.4, f: 600, glide: 200, flutter: 5 }, { gain: 0.42 })], { wet: 0.5, duck: 1 }),
  'fuel.max.tail': net([R('fire_loop', 0.6, { len: 2.2 }), Y('vent', { dur: 2.2, f: 450, glide: 250, flutter: 3, attack: 0.2 }, { gain: 0.35 }), Y('rumble', { dur: 1.4, lp: 260 }, { gain: 0.3 })]),

  // ------------------------------------------------------------ Blink: a concussive pulse from the eyes
  'blink.cast': net([R('swish', 0.2, { pitch: 1.5 }), Y('tone', { f: 2800, glide: 5200, dur: 0.16 }, { gain: 0.04 }), Y('inhale', { dur: 0.16, f1: 5000 }, { gain: 0.16 })]),
  'blink.flinch': net([R('whoosh_deep', 0.6, { pitch: 1.5, len: 0.5 }), R('punch_body', 0.5, { pitch: 1.1 }), Y('boom', { f0: 160, f1: 55, dur: 0.35 }, { gain: 0.55 }), Y('whoosh', { dur: 0.22, f0: 900, f1: 300, peak: 0.1, q: 0.6 }, { gain: 0.4 }), Y('crack', { dur: 0.05 }, { gain: 0.25 })], { wet: 0.3 }),
  'blink.doubletake': net([R('thwop', 0.5), R('cloth_rustle', 0.4), Y('boom', { f0: 140, f1: 50, dur: 0.3 }, { gain: 0.5 }), Y('whoosh', { dur: 0.4, f0: 400, f1: 2200, peak: 0.3 }, { gain: 0.35 })]),
  'blink.max.cast': sfx([R('whoosh_heavy', 0.2, { pitch: 1.4 }), Y('riser', { dur: 1.2, f0: 300, f1: 5000, tone: 0.2 }, { gain: 0.3 }), Y('tone', { f: 3000, glide: 4200, dur: 1.2, attack: 1.0 }, { gain: 0.04 })]),
  'blink.max.charge': sfx([R('whoosh_heavy', 0.3, { pitch: 1.5 }), Y('riser', { dur: 1.0, f0: 300, f1: 6000, tone: 0.25 }, { gain: 0.4 }), Y('tone', { f: 3200, glide: 4400, dur: 1.0, attack: 0.9 }, { gain: 0.05 })], { duck: 0.6 }),
  'blink.max.inhale': sfx([R('whoosh_deep', 0.4, { pitch: 1.6, len: 0.5 }), Y('inhale', { dur: 0.5, f1: 9000 }, { gain: 0.4 })]),
  'blink.max.blow': sfx([R('impact_deep', 0.74), R('whoosh_heavy', 0.59, { pitch: 1.2 }), S(BELL, 0.37, { pitch: 0.5 }), Y('crack', { dur: 0.12 }, { gain: 0.45 }), Y('boom', { f0: 120, f1: 30, dur: 1.5 }, { gain: 0.66 }), Y('tone', { f: 4200, dur: 2.8, attack: 0.02 }, { gain: 0.03 })], { wet: 0.6, duck: 1 }),
  'blink.max.tail': net([R('whoosh_deep', 0.6), Y('boom', { f0: 100, f1: 34, dur: 1 }, { gain: 0.55 }), Y('whoosh', { dur: 0.6, f0: 1200, f1: 200, peak: 0.1 }, { gain: 0.4 })], { wet: 0.4 }),

  // ------------------------------------------------------------ Heat: any energy in, only heat out
  'heat.cast': net([R('cloth_rustle', 0.24), R('fire_whoosh', 0.21, { pitch: 1.3, len: 0.35 }), Y('inhale', { dur: 0.24, f1: 1800 }, { gain: 0.17 }), Y('sizzle', { dur: 0.3, hp: 5200 }, { gain: 0.04 })]),
  'heat.sear': net([R('sizzle', 1.08), R('punch_body', 0.54, { pitch: 0.9 }), Y('sizzle', { dur: 0.9, hp: 2800 }, { gain: 0.34 }), Y('boom', { f0: 120, f1: 45, dur: 0.4 }, { gain: 0.54 }), Y('whoosh', { dur: 0.22, f0: 500, f1: 1600, peak: 0.15 }, { gain: 0.27 })], { wet: 0.3 }),
  'heat.whiff': net([R('fire_whoosh', 0.25, { pitch: 1.2, len: 0.4 }), Y('whoosh', { dur: 0.28, f0: 240, f1: 1200, peak: 0.4 }, { gain: 0.15 }), Y('sizzle', { dur: 0.35, hp: 6000 }, { gain: 0.04 })]),
  'heat.spot': net([R('sizzle', 0.71, { pitch: 1.2, len: 0.5 }), Y('sizzle', { dur: 0.55, hp: 4400 }, { gain: 0.21 }), Y('thud', { f: 130, dur: 0.08 }, { gain: 0.26 })], { every: 0.05 }),
  'heat.steam': net([R('steam', 0.8), R('sizzle', 0.6, { pitch: 0.8 }), Y('splash', { size: 0.6, bubbles: 3 }, { gain: 0.2 }), Y('whoosh', { dur: 0.9, f0: 500, f1: 2600, peak: 0.15 }, { gain: 0.25 })], { wet: 0.4, every: 0.15 }),
  'heat.glow': net([R('fire_crackle', 0.44, { len: 0.5 }), S(v('impactMetal_light_', 2), 0.31, { pitch: 0.7 }), Y('tone', { f: 140, dur: 0.8, type: 1, lp: 500 }, { gain: 0.12 })], { every: 0.08 }),
  'heat.ignite': net([R('ignite', 0.4), R('fire_whoosh', 0.3), Y('rumble', { dur: 1.2, lp: 600, attack: 0.05 }, { gain: 0.18 }), Y('sizzle', { dur: 0.8, hp: 900, pops: 30 }, { gain: 0.08 })], { wet: 0.3, every: 0.1 }),
  'heat.burn': net([R('fire_crackle', 0.48), Y('rumble', { dur: 0.5, lp: 380 }, { gain: 0.11 })], { every: 0.25 }),
  'heat.convert': net([R('cloth_rustle', 0.5, { pitch: 0.9 }), Y('inhale', { dur: 0.3, f1: 2200 }, { gain: 0.37 }), Y('tone', { f: 70, dur: 0.6, type: 1, lp: 300 }, { gain: 0.37 })]),
  'heat.converted': net([R('sizzle', 1.04), R('punch_body', 0.64, { pitch: 0.8, lp: 1200 }), Y('thud', { f: 80, dur: 0.2 }, { gain: 0.64 })], { wet: 0.3, every: 0.05 }),
  'heat.overrun': net([R('punch', 0.8, { pitch: 0.9 }), R('sizzle', 0.72, { len: 0.4 }), Y('crack', { dur: 0.05 }, { gain: 0.4 })], { every: 0.05 }),
  'heat.drain': net([R('steam', 0.45, { pitch: 0.7, len: 0.4 }), S(v('impactWood_medium_', 2), 0.32, { pitch: 0.8 }), Y('tone', { f: 300, glide: 80, dur: 0.4, lp: 800 }, { gain: 0.15 })], { every: 0.05 }),
  'heat.vent': sfx([R('steam', 0.62, { pitch: 0.8 }), Y('sizzle', { dur: 1.8, hp: 1400, attack: 0.05 }, { gain: 0.22 }), Y('inhale', { dur: 0.8, f1: 900 }, { gain: 0.13 })], { every: 0.6 }),
  'heat.overheat': sfx([R('sizzle', 0.53, { pitch: 1.1, len: 0.5 }), Y('tone', { f: 160, glide: 110, dur: 0.4, lp: 600 }, { gain: 0.21 })], { every: 0.4 }),
  'heat.max.cast': sfx([R('fire_loop', 0.55, { len: 1.2 }), Y('riser', { dur: 1.2, f0: 90, f1: 1600, tone: 0.6 }, { gain: 0.49 }), Y('sizzle', { dur: 1.2, hp: 3000, attack: 1.0 }, { gain: 0.18 })]),
  'heat.max.charge': sfx([R('fire_loop', 0.7, { len: 1.1 }), R('fire_whoosh', 0.45, { at: 0.7, len: 0.4 }), Y('riser', { dur: 1.0, f0: 80, f1: 2000, tone: 0.6 }, { gain: 0.57 }), Y('rumble', { dur: 1.2, lp: 300, attack: 0.8 }, { gain: 0.38 })], { duck: 0.6 }),
  'heat.max.inhale': sfx([R('fire_whoosh', 0.45, { pitch: 1.4, len: 0.5 }), Y('inhale', { dur: 0.5, f1: 6000 }, { gain: 0.5 }), Y('sizzle', { dur: 0.5, hp: 6000, attack: 0.45 }, { gain: 0.22 })]),
  'heat.max.blow': sfx([R('fire_whoosh', 0.84, { pitch: 0.65 }), R('impact_deep', 0.67), R('ignite', 0.5, { at: 0.05 }), Y('crack', { dur: 0.1, hp: 1200 }, { gain: 0.5 }), Y('boom', { f0: 100, f1: 28, dur: 1.6 }, { gain: 0.76 }), Y('sizzle', { dur: 2.4, hp: 1200, attack: 0.02 }, { gain: 0.34 }), Y('rumble', { dur: 2.2, lp: 500 }, { gain: 0.46 })], { wet: 0.6, duck: 1 }),
  'heat.max.tail': net([R('fire_loop', 1.36, { len: 2.2 }), R('fire_crackle', 0.97, { at: 0.3 }), Y('rumble', { dur: 1.6, lp: 420 }, { gain: 0.88 }), Y('whoosh', { dur: 1.2, f0: 300, f1: 2000, peak: 0.2 }, { gain: 0.49 })], { wet: 0.5 }),

  // ------------------------------------------------------------ props and bodies
  'prop.wood': net([S(v('impactWood_heavy_', 2), 0.6, { vary: 0.1 }), Y('thud', { f: 100, dur: 0.12 }, { gain: 0.3 })], { wet: 0.3, every: 0.05 }),
  'prop.metal': net([S(v('impactMetal_heavy_', 2), 0.55, { vary: 0.1 }), Y('shimmer', { f: 340, dur: 0.6 }, { gain: 0.08 })], { wet: 0.3, every: 0.05 }),
  'prop.drop': sfx([S(v('impactWood_light_', 2), 0.45), S(v('impactMetal_light_', 2), 0.25)], { wet: 0.3 }),
  'prop.land': sfx([S(v('impactWood_heavy_', 2), 0.55), S(v('impactPlank_medium_', 2), 0.35), Y('thud', { f: 85, dur: 0.18 }, { gain: 0.45 })], { wet: 0.3 }),

  // Hit weight: four tiers by damage (Audio.hit picks one and passes the weight).
  'hit.light': sfx([R('punch_body', 0.6), R('punch', 0.25, { pitch: 1.15 }), Y('thud', { f: 110, dur: 0.1 }, { gain: 0.3 })], { every: 0.03, wet: 0.2 }),
  'hit.medium': sfx([R('punch', 0.71), R('punch_body', 0.53), Y('thud', { f: 95, dur: 0.16 }, { gain: 0.53, w: 0.6 })], { every: 0.03, wet: 0.25 }),
  'hit.heavy': sfx([R('punch', 0.85, { pitch: 0.9 }), R('punch_body', 0.55, { pitch: 0.85 }), Y('crack', { dur: 0.07 }, { gain: 0.35 }), Y('boom', { f0: 130, f1: 42, dur: 0.55 }, { gain: 0.7, w: 0.6 })], { every: 0.03, wet: 0.35, duck: 0.35 }),
  'hit.crushing': sfx([R('punch', 1, { pitch: 0.75 }), R('impact_deep', 0.7), R('debris', 0.35), Y('crack', { dur: 0.1, hp: 1400 }, { gain: 0.55 }), Y('boom', { f0: 110, f1: 30, dur: 1.1 }, { gain: 0.8 }), Y('rumble', { dur: 0.9 }, { gain: 0.4 })], { every: 0.03, wet: 0.45, duck: 0.6 }),
  // A blow an aura's guard took: the forearm's slap, a dull thump, and the field ringing.
  'hit.guarded': sfx([R('block', 1.27), R('punch', 0.42, { lp: 900, pitch: 0.8 }), Y('thud', { f: 140, dur: 0.08 }, { gain: 0.42 }), Y('shimmer', { f: 740, dur: 0.5 }, { gain: 0.1 })], { every: 0.03, wet: 0.3 }),
  'body.down': sfx([R('body_fall', 0.68), Y('thud', { f: 70, dur: 0.25 }, { gain: 0.31, at: 0.03 }), R('cloth_rustle', 0.24, { pitch: 0.8 })], { wet: 0.3 }),
  // A blow taken: the fist, the body under it, a sub thump; the heavier, the more of it.
  'hurt': sfx([R('punch', 0.85, { pitch: 0.9 }), R('punch_body', 0.6, { pitch: 0.85, w: 0.6 }), Y('thud', { f: 70, dur: 0.24 }, { gain: 0.7, w: 0.7 }), Y('crack', { dur: 0.05 }, { gain: 0.25, w: 1 }), R('cloth_rustle', 0.3, { pitch: 0.9 })], { every: 0.05, duck: 0.4 }),
  'hurt.self': sfx([R('body_thud', 0.78, { lp: 1200 }), Y('tone', { f: 180, glide: 90, dur: 0.35, lp: 500 }, { gain: 0.49 })], { every: 0.1 }),
  'heartbeat': sfx([Y('heartbeat', { gain: 0.7 })], { wet: 0 }),

  // ------------------------------------------------------------ the compound's fighters
  'enemy.swing': sfx([R('swing', 0.35, { pitch: 0.9 }), R('cloth_swish', 0.25), Y('whoosh', { dur: 0.22, f0: 220, f1: 1500, peak: 0.6 }, { gain: 0.18 })]),
  'enemy.palm': sfx([S(BELL, 0.55, { pitch: 0.7 }), Y('boom', { f0: 110, f1: 40, dur: 0.7 }, { gain: 0.7 }), Y('shimmer', { f: 392, dur: 1.4 }, { gain: 0.12 })], { wet: 0.5 }),
  'kuroda.fuel': sfx([R('pour', 0.48, { pitch: 0.7 }), S('spaceTrash1', 0.16, { pitch: 0.55, lp: 1800 }), Y('splash', { size: 1.3, bubbles: 5 }, { gain: 0.36 })]),
  'kuroda.ignite': sfx([R('fire_whoosh', 0.76, { pitch: 0.8 }), R('ignite', 0.42), Y('riser', { dur: 0.12, f0: 300, f1: 3000, tone: 0 }, { gain: 0.5 }), Y('rumble', { dur: 1.6, lp: 700, attack: 0.02 }, { gain: 0.67 }), Y('boom', { f0: 90, f1: 35, dur: 0.9 }, { gain: 0.67 }), Y('tinkle', { count: 14, spread: 1.0, lo: 700, hi: 2400 }, { gain: 0.42 })], { wet: 0.4, duck: 0.6 }),
  'ancient.charge': sfx([Y('riser', { dur: 1.05, f0: 120, f1: 1600, tone: 0.4 }, { gain: 0.4 }), Y('shimmer', { f: 196, dur: 1.2 }, { gain: 0.15 })]),
  'ancient.wave': sfx([S(BELL, 0.8, { pitch: 0.6 }), Y('boom', { f0: 100, f1: 30, dur: 1.3 }, { gain: 1 }), Y('rumble', { dur: 1.4 }, { gain: 0.6 }), Y('shimmer', { f: 262, dur: 2 }, { gain: 0.2 })], { wet: 0.6, duck: 0.7 }),

  // The bosses' Maximum Outputs, on the same grammar as the player's.
  'ancient.max.charge': sfx([Y('riser', { dur: 1.0, f0: 100, f1: 2000, tone: 0.5 }, { gain: 0.5 }), Y('shimmer', { f: 131, dur: 1.6 }, { gain: 0.25 })], { duck: 0.6 }),
  'ancient.max.drop': sfx([S(BELL, 0.5, { pitch: 0.4 }), Y('inhale', { dur: 0.5 }, { gain: 0.4 })]),
  'ancient.max.blow': sfx([S(BELL, 0.84, { pitch: 0.35 }), Y('crack', { dur: 0.1, hp: 1400 }, { gain: 0.5 }), Y('boom', { f0: 90, f1: 28, dur: 2 }, { gain: 0.93 }), Y('shimmer', { f: 131, dur: 3 }, { gain: 0.29 }), Y('rumble', { dur: 2 }, { gain: 0.59 })], { wet: 0.8, duck: 1 }),
  'kuroda.max.charge': sfx([Y('riser', { dur: 1.0, f0: 120, f1: 2600, tone: 0.4 }, { gain: 0.5 }), Y('splash', { size: 2, bubbles: 6 }, { gain: 0.4 })], { duck: 0.6 }),
  'kuroda.max.pour': sfx([Y('splash', { size: 2.5, bubbles: 8 }, { gain: 0.6 }), Y('inhale', { dur: 0.5, f1: 5000 }, { gain: 0.45 })]),
  'kuroda.max.blow': sfx([R('fire_whoosh', 0.71, { pitch: 0.6 }), R('impact_deep', 0.57), R('debris', 0.35), S(v('impactMetal_heavy_', 2), 0.35, { pitch: 0.6 }), Y('crack', { dur: 0.12, hp: 1000 }, { gain: 0.57 }), Y('boom', { f0: 100, f1: 28, dur: 1.8 }, { gain: 0.78 }), Y('rumble', { dur: 2.4, lp: 700 }, { gain: 0.64 }), Y('tinkle', { count: 24, spread: 1.6, lo: 600, hi: 2200 }, { gain: 0.42 })], { wet: 0.6, duck: 1 }),
  // The title card of any Maximum Output, as it lands.
  'cutscene.title': sfx([S(BELL, 0.3, { pitch: 1.6 }), Y('shimmer', { f: 1046.5, dur: 1.2 }, { gain: 0.1 }), Y('taiko', { f: 140, dur: 0.5 }, { gain: 0.35 })], { wet: 0.5 }),

  // ------------------------------------------------------------ aura
  'aura.expand': sfx([Y('inhale', { dur: 0.3, f1: 4000 }, { gain: 0.45 }), Y('boom', { f0: 90, f1: 40, dur: 0.9 }, { gain: 0.85, at: 0.3 }), Y('whoosh', { dur: 0.7, f0: 200, f1: 2600, peak: 0.25 }, { gain: 0.6, at: 0.3 }), Y('shimmer', { f: 392, dur: 1.8 }, { gain: 0.18, at: 0.3 })], { wet: 0.6, net: true, duck: 0.4 }),
  'aura.push': sfx([Y('riser', { dur: 1.1, f0: 70, f1: 520, tone: 0.35 }, { gain: 0.32 }), Y('whoosh', { dur: 1.1, f0: 120, f1: 900, peak: 0.8 }, { gain: 0.3 })], { wet: 0.5, net: true }),
  'aura.release': sfx([Y('boom', { f0: 80, f1: 34, dur: 0.9 }, { gain: 0.75 }), Y('whoosh', { dur: 0.6, f0: 300, f1: 2200, peak: 0.2 }, { gain: 0.5 })], { wet: 0.6, net: true, duck: 0.3 }),
  'aura.retract': sfx([Y('whoosh', { dur: 0.6, f0: 2000, f1: 200, peak: 0.2 }, { gain: 0.85 }), Y('tone', { f: 392, glide: 130, dur: 0.6 }, { gain: 0.16 })], { net: true }),
  'aura.collapse': sfx([S(GLASS_H, 0.68, { pitch: 0.8 }), Y('crack', { dur: 0.12, hp: 1600 }, { gain: 0.48 }), Y('tinkle', { count: 20, spread: 0.9, lo: 1200 }, { gain: 0.64 }), Y('boom', { f0: 100, f1: 34, dur: 0.8 }, { gain: 0.56 })], { wet: 0.5, net: true, duck: 0.6 }),
  'aura.denied': ui([S('error_004', 0.25, { pitch: 0.8 })]),
  // Bare hands (src/combat/fight.ts). Each blow cuts its own air: a jab a
  // quick tight swish, a cross a fuller one, a hook a wide low sweep and the
  // sleeve dragging after it. One that lands adds its own impact, from a light
  // smack to a heavy thump; one that finds nothing ends on the sleeve's snap.
  // The aura strike inhales as the fist fills and lands a punch, a deep
  // impact, a crack on its front and a boom under it.
  'melee.jab': net([R('swish', 0.26, { pitch: 1.2 }), R('cloth_swish', 0.16, { pitch: 1.3 })], { every: 0.05 }),
  'melee.cross': net([R('swing', 0.43, { pitch: 1.05 }), R('cloth_swish', 0.29, { pitch: 1.1 })], { every: 0.05 }),
  'melee.hook': net([R('swing', 0.46, { pitch: 0.8 }), R('cloth_swish', 0.37, { pitch: 0.9 }), Y('whoosh', { dur: 0.3, f0: 180, f1: 900, peak: 0.5 }, { gain: 0.15 })], { every: 0.05 }),
  'melee.whiff': net([R('cloth_rustle', 0.48, { pitch: 1.3, len: 0.2 }), Y('whoosh', { dur: 0.12, f0: 1600, f1: 500, peak: 0.1 }, { gain: 0.14 })], { every: 0.05 }),
  'melee.jab.hit': net([R('punch', 0.66, { pitch: 1.2, hp: 250 }), R('punch_body', 0.46, { pitch: 1.2 }), Y('thud', { f: 130, dur: 0.06 }, { gain: 0.33 })], { wet: 0.2, every: 0.03 }),
  'melee.cross.hit': net([R('punch', 0.79, { pitch: 1.02 }), R('punch_body', 0.57), Y('thud', { f: 105, dur: 0.1 }, { gain: 0.4 })], { wet: 0.25, every: 0.03 }),
  'melee.hook.hit': net([R('punch', 0.85, { pitch: 0.85 }), R('punch_body', 0.65, { pitch: 0.8 }), Y('crack', { dur: 0.05, hp: 1800 }, { gain: 0.2 }), Y('boom', { f0: 120, f1: 45, dur: 0.35 }, { gain: 0.45 })], { wet: 0.3, every: 0.03, duck: 0.2 }),
  'melee.gather': net([Y('inhale', { dur: 0.4, f1: 3200 }, { gain: 0.35 }), R('cloth_rustle', 0.35, { pitch: 0.8 }), Y('shimmer', { f: 523.25, dur: 0.5 }, { gain: 0.1 })], { wet: 0.4 }),
  'melee.strike': net([R('punch', 1.14, { pitch: 0.7 }), R('impact_deep', 0.85), R('punch_body', 0.68, { pitch: 0.7 }), Y('crack', { dur: 0.06, hp: 1500 }, { gain: 0.4 }), Y('boom', { f0: 110, f1: 38, dur: 0.6 }, { gain: 0.74 }), R('swing', 0.57, { pitch: 0.6 })], { wet: 0.45, duck: 0.45, every: 0.05 }),
  'clash.begin': sfx([S(BELL, 0.7, { pitch: 0.55 }), Y('riser', { dur: 0.6, f0: 200, f1: 3000 }, { gain: 0.4 }), Y('boom', { f0: 80, f1: 30, dur: 1.4 }, { gain: 0.9, at: 0.05 })], { wet: 0.6, duck: 0.8 }),
  'clash.round': sfx([Y('taiko', { f: 110 }, { gain: 0.8 }), S('tick_001', 0.35)]),
  'clash.pick': ui([S('click_003', 0.5), Y('thud', { f: 140, dur: 0.08 }, { gain: 0.3 })]),
  'clash.tell.push': sfx([Y('whoosh', { dur: 0.35, f0: 200, f1: 1600 }, { gain: 0.35 }), Y('boom', { f0: 70, f1: 40, dur: 0.4 }, { gain: 0.35 })]),
  'clash.tell.hold': sfx([R('punch_body', 0.8, { pitch: 0.7 }), Y('tone', { f: 98, dur: 0.6, lp: 300 }, { gain: 0.5 })]),
  'clash.tell.feint': sfx([S('glitch_001', 0.3, { pitch: 1.3 }), Y('tear', { dur: 0.08 }, { gain: 0.25 })]),
  'clash.won.round': sfx([S(BELL, 0.6, { pitch: 1.15 }), Y('shimmer', { f: 784, dur: 1 }, { gain: 0.14 })], { wet: 0.5 }),
  'clash.lost.round': sfx([S(BELL, 0.6, { pitch: 0.75 }), Y('boom', { f0: 90, f1: 40, dur: 0.5 }, { gain: 0.5 })], { wet: 0.5 }),
  'clash.even.round': sfx([S(GLASS_L, 0.5), Y('crack', { dur: 0.05 }, { gain: 0.2 })]),
  'clash.won': sfx([S(GLASS_H, 0.85, { pitch: 0.9 }), Y('tinkle', { count: 16, spread: 0.8 }, { gain: 0.8 }), Y('boom', { f0: 100, f1: 36, dur: 0.9 }, { gain: 0.7 })], { wet: 0.5, duck: 0.6 }),

  // ------------------------------------------------------------ fights, wagers, defeat
  'wager.arm': sfx([S('question_002', 0.4), Y('shimmer', { f: 988, dur: 0.8 }, { gain: 0.1 })]),
  'wager.won': sfx([S('confirmation_002', 0.55), Y('shimmer', { f: 1318, dur: 1.2 }, { gain: 0.14 }), Y('pluck', { f: 659.25 }, { gain: 0.6, at: 0.08 })]),
  'wager.lost': sfx([S('glitch_001', 0.5), Y('tone', { f: 220, glide: 70, dur: 0.6, type: 3, lp: 900 }, { gain: 0.15 })]),
  'encounter.start': sfx([Y('taiko', { f: 95, dur: 1 }, { gain: 0.7 }), Y('taiko', { f: 95, dur: 1 }, { gain: 0.55, at: 0.32 })], { wet: 0.5 }),
  'encounter.clear': sfx([S('confirmation_002', 0.55), Y('pluck', { f: 587.33 }, { gain: 0.6 }), Y('pluck', { f: 739.99 }, { gain: 0.55, at: 0.12 }), Y('pluck', { f: 880 }, { gain: 0.6, at: 0.24 })], { wet: 0.4 }),
  // The officer's whistle: two short shrill blasts with a pea's warble.
  'city.whistle': sfx([Y('tone', { f: 2950, dur: 0.22, type: 1 }, { gain: 0.16 }), Y('tone', { f: 3080, dur: 0.5, type: 1, glide: 2900 }, { gain: 0.18, at: 0.3 }), Y('whoosh', { dur: 0.7, f0: 2400, f1: 3600 }, { gain: 0.06, at: 0.05 })], { wet: 0.35, every: 1 }),
  'defeat': sfx([S('lowDown', 0.5, { pitch: 0.6 }), Y('boom', { f0: 70, f1: 28, dur: 2 }, { gain: 0.9 }), Y('tone', { f: 147, glide: 73, dur: 2.2, type: 1, lp: 600 }, { gain: 0.2 })], { wet: 0.6, duck: 1 }),

  // ------------------------------------------------------------ drills
  'drill.ready': sfx([Y('clack', { f: 1900, gap: 0.14 }, { gain: 1.4 })], { wet: 0.5 }),
  'drill.start': sfx([Y('clack', { f: 2100 }, { gain: 1 }), Y('taiko', { f: 120, dur: 0.6 }, { gain: 0.6 })], { wet: 0.5 }),
  'drill.cue': sfx([Y('clack', { f: 1700 }, { gain: 1.1 }), S('tick_002', 0.25, { pitch: 1.2 })], { wet: 0.4 }),
  'drill.hit': sfx([S('confirmation_001', 0.4), Y('pluck', { f: 880, bright: 1 }, { gain: 0.55 })], { wet: 0.3 }),
  'drill.miss': sfx([S('error_006', 0.35), Y('thud', { f: 90, dur: 0.15 }, { gain: 0.35 })]),
  'drill.tier': sfx([S('powerUp9', 0.3), S('bong_001', 0.4, { pitch: 0.9 }), Y('pluck', { f: 587.33 }, { gain: 0.55 }), Y('pluck', { f: 659.25 }, { gain: 0.5, at: 0.1 }), Y('pluck', { f: 880 }, { gain: 0.5, at: 0.2 }), Y('pluck', { f: 1174.66 }, { gain: 0.55, at: 0.3 }), Y('shimmer', { f: 1174.66, dur: 1.6 }, { gain: 0.12, at: 0.3 })], { wet: 0.5 }),
  'drill.fail': sfx([S('lowDown', 0.35), Y('pluck', { f: 293.66, bright: 0 }, { gain: 0.5 }), Y('pluck', { f: 277.18, bright: 0 }, { gain: 0.45, at: 0.18 })], { wet: 0.4 }),

  // ------------------------------------------------------------ Eyes: heard by the bearer alone
  'eye.install': ui([R('cloth_rustle', 0.3, { pitch: 0.8 }), Y('thud', { f: 70, dur: 0.3 }, { gain: 0.55, at: 0.38 }), Y('tone', { f: 110, dur: 1.1, type: 1, lp: 500 }, { gain: 0.14, at: 0.4 }), Y('pluck', { f: 659.25, dur: 1.2 }, { gain: 0.28, at: 0.95 }), Y('shimmer', { f: 1318.5, dur: 1.6 }, { gain: 0.1, at: 0.95 })], { duck: 0.5 }),
  'eye.horizon.open': sfx([Y('pluck', { f: 987.77, dur: 0.5, bright: 1 }, { gain: 0.25 }), Y('shimmer', { f: 1975.5, dur: 0.5 }, { gain: 0.06 })], { every: 0.2, wet: 0.3 }),
  'eye.thread.carry': sfx([Y('pluck', { f: 392, dur: 0.4 }, { gain: 0.25 }), Y('whoosh', { dur: 0.18, f0: 900, f1: 2400 }, { gain: 0.12 })], { every: 0.1 }),
  'eye.thread.snap': sfx([Y('crack', { dur: 0.04, hp: 3000 }, { gain: 0.3 }), Y('pluck', { f: 196, dur: 0.3, bright: 0 }, { gain: 0.3 })], { every: 0.15 }),
  'eye.empty.through': sfx([Y('thud', { f: 60, dur: 0.12 }, { gain: 0.3 }), Y('whoosh', { dur: 0.12, f0: 1800, f1: 300 }, { gain: 0.15 })], { every: 0.12 }),

  // ------------------------------------------------------------ rooftop trial
  'roof.begin': sfx([Y('taiko', { f: 100, dur: 1 }, { gain: 0.9 }), Y('whoosh', { dur: 0.8, f0: 200, f1: 1200 }, { gain: 0.3 })], { wet: 0.5 }),
  'roof.wave': sfx([Y('taiko', { f: 110 }, { gain: 0.55 }), Y('taiko', { f: 110 }, { gain: 0.4, at: 0.18 }), Y('taiko', { f: 90, dur: 1 }, { gain: 0.6, at: 0.36 })], { wet: 0.4 }),
  'roof.boss': sfx([S(v('impactMetal_heavy_', 2), 0.6, { pitch: 0.6 }), Y('boom', { f0: 80, f1: 30, dur: 1.4 }, { gain: 0.6 }), Y('taiko', { f: 80, dur: 1.2 }, { gain: 0.6 })], { wet: 0.5, duck: 0.6 }),
  'roof.spawn': sfx([S(v('impactMetal_medium_', 1), 0.3, { pitch: 1.1 }), Y('thud', { f: 90, dur: 0.14 }, { gain: 0.3 })]),
  'roof.clear': sfx([S('confirmation_002', 0.6), Y('taiko', { f: 120 }, { gain: 0.6 })]),
  'roof.won': sfx([S('confirmation_002', 0.7), Y('pluck', { f: 587.33 }, { gain: 0.6 }), Y('pluck', { f: 783.99 }, { gain: 0.6, at: 0.14 }), Y('pluck', { f: 1174.66 }, { gain: 0.6, at: 0.28 }), Y('taiko', { f: 100, dur: 1 }, { gain: 0.8, at: 0.28 })], { wet: 0.5 }),
  'roof.lost': sfx([S('lowDown', 0.5, { pitch: 0.6 }), Y('boom', { f0: 70, f1: 30, dur: 1.6 }, { gain: 0.55 })], { wet: 0.5 }),

  // ------------------------------------------------------------ interface
  'ui.hover': ui([S('tick_001', 0.06, { pitch: 1.4, vary: 0.05 })], { every: 0.04 }),
  'ui.click': ui([S('click_002', 0.3, { vary: 0.05 })], { every: 0.03 }),
  'ui.select': ui([S('select_001', 0.4), Y('pluck', { f: 1174.66, dur: 0.6, bright: 1 }, { gain: 0.12 })]),
  'ui.open': ui([S('open_001', 0.4)]),
  'ui.close': ui([S('close_001', 0.4)]),
  'ui.toast': ui([S('pluck_001', 0.35), Y('pluck', { f: 1318.5, dur: 0.8, bright: 1 }, { gain: 0.1 })], { every: 0.1 }),
  'ui.toast.good': ui([S('confirmation_001', 0.3), Y('pluck', { f: 1567.98, dur: 0.8, bright: 1 }, { gain: 0.12 })], { every: 0.1 }),
  'ui.toast.bad': ui([S('error_006', 0.22)], { every: 0.15 }),
  'ui.banner': ui([S('bong_001', 0.4, { pitch: 0.75 }), Y('taiko', { f: 110, dur: 0.6 }, { gain: 0.45 })], { every: 0.3 }),
  'ui.plaque': ui([S('glass_002', 0.3), S(['bookFlip1', 'bookFlip2'], 0.35)]),
  'ui.workshop.open': ui([S(['bookFlip1', 'bookFlip2'], 0.5), S('open_001', 0.25, { pitch: 0.9 })]),
  'ui.workshop.close': ui([S('bookPlace1', 0.5), S('close_001', 0.2, { pitch: 0.9 })]),
  'ui.inscribe': ui([S('drawKnife1', 0.18, { pitch: 1.4 }), Y('shimmer', { f: 784, dur: 1.4 }, { gain: 0.12 }), Y('taiko', { f: 140, dur: 0.5 }, { gain: 0.4 })]),
  'ui.track': ui([S('select_002', 0.35)]),
  'ui.arrive': ui([S('confirmation_001', 0.4), Y('pluck', { f: 987.77, dur: 0.9 }, { gain: 0.25 })]),
  'ui.step': ui([S('select_003', 0.35)]),
  'ui.step.done': ui([S('confirmation_001', 0.45), Y('pluck', { f: 1174.66, dur: 0.8 }, { gain: 0.2 })]),
  'ui.camera': ui([S('switch_002', 0.3)]),
  'ui.pause': ui([S('open_001', 0.3, { pitch: 0.85 }), Y('tone', { f: 392, dur: 0.25, lp: 1200 }, { gain: 0.06 })]),
  'ui.resume': ui([S('close_001', 0.3, { pitch: 0.85 })]),
} satisfies Record<string, Cue>;

export type CueName = keyof typeof CUES;
export const isCue = (name: unknown): name is CueName => typeof name === 'string' && Object.prototype.hasOwnProperty.call(CUES, name);

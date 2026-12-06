import * as THREE from 'three';
import type { TechniqueId } from '../pacts/schema';
import { keyLabel, keyPhrase, type Action } from '../app/keymap';
import { DUMMY_SPOT } from './stage';
import { key, named, type Run, type Step } from './steps';

// Each Technique's own steps: its resource and how it fills, its moves in
// the order they make sense, and one good use. `bareHands` marks the
// Techniques that cannot carry a fight alone; they also learn to fight
// without it (src/tutorial/hands.ts).
export interface Lesson { steps: Step[]; bareHands: boolean }

const res = (r: Run) => r.game.techniques.resource;
const hurt = (r: Run) => r.landed() > 0;
// The dummy took a blow, and this key was pressed for it: a punch does not count.
const by = (a: Action) => (r: Run) => r.ev.has(a) && hurt(r);
const drops = (r: Run, dt: number) => r.stage.drop(dt);

// A crate set down between the player and the dummy, for a step that works on a thing.
const crateAhead = (r: Run) => {
  const me = r.game.player.position;
  const to = DUMMY_SPOT.clone().sub(me).setY(0);
  if (to.lengthSq() < 1e-4) to.set(0, 0, -1);
  r.stage.place(me.clone().addScaledVector(to.normalize(), Math.min(2.5, to.length() * 0.5)));
};

// Self-Supply's step needs the Charge to rise, whatever it held before.
let charged = 0;

export const LESSONS: Record<TechniqueId, Lesson> = {
  recoil: { bareHands: false, steps: [
    {
      id: 'recoil.absorb', title: 'Absorb', jp: '蓄',
      line: () => `Hold ${keyPhrase('secondary')} as the crate falls. ${named('secondary')} stores the blow in your Reserve.`,
      // Holding the brace drains a little, so a fresh student starts with enough to hold through one fall.
      enter: (r) => { const t = r.game.techniques; t.resource = Math.max(t.resource, 0.5 * t.def.resource.max); },
      tick: drops,
      done: (r) => r.ev.has('absorbed'),
    },
    {
      id: 'recoil.release', title: 'Release', jp: '放', dummy: true,
      line: () => `Walk up to the dummy and ${keyPhrase('primary')}. ${named('primary')} spends the Reserve as a blow.`,
      done: by('primary'),
    },
  ] },

  shift: { bareHands: false, steps: [
    {
      id: 'shift.translate', title: 'Shift', jp: '転',
      line: () => `${key('secondary')} where you aim. ${named('secondary')} puts you there, through what lies between.`,
      done: (r) => r.ev.has('shifted'),
    },
    {
      id: 'shift.cut', title: 'Arrive and strike', jp: '斬', dummy: true,
      line: () => `Shift to the dummy, then ${keyPhrase('primary')}: ${named('primary')} strikes with the step.`,
      done: by('primary'),
    },
  ] },

  rime: { bareHands: false, steps: [
    {
      id: 'rime.stitch', title: 'Cold Stitch', jp: '縫', dummy: true,
      line: () => `${key('secondary')} on the dummy. ${named('secondary')} freezes it where it stands.`,
      done: (r) => r.ev.has('froze') && r.stage.dummy().frozen > 0,
    },
    {
      id: 'rime.icebreak', title: 'Icebreak', jp: '砕', dummy: true,
      line: () => `${key('primary')} along the ground at it. ${named('primary')} drives a ridge of ice through.`,
      done: by('primary'),
    },
  ] },

  blink: { bareHands: false, steps: [
    {
      id: 'blink.flinch', title: 'Flinch', jp: '瞬', dummy: true,
      line: () => `Face the dummy and ${keyPhrase('primary')}. ${named('primary')} only ever goes forward.`,
      done: by('primary'),
    },
    {
      id: 'blink.doubletake', title: 'Doubletake', jp: '退',
      line: () => `${key('secondary')} blinks at the ground and throws you back, out of reach.`,
      done: (r) => r.ev.has('secondary'),
    },
  ] },

  echo: { bareHands: false, steps: [
    {
      id: 'echo.ring', title: 'Ring', jp: '響', dummy: true,
      line: () => `${key('primary')} on the dummy. Each ${named('primary')} adds resonance.`,
      done: by('primary'),
    },
    {
      id: 'echo.shatter', title: 'Resonance', jp: '共鳴', dummy: true,
      line: () => `Keep ringing it. At five, it shatters.`,
      done: (r) => r.ev.has('shattered'),
    },
  ] },

  heat: { bareHands: false, steps: [
    {
      id: 'heat.sear', title: 'Sear', jp: '焼', dummy: true,
      line: () => `Close to the dummy, ${keyPhrase('primary')}. ${named('primary')} spends Draw as heat. What you can't place stays in you.`,
      done: by('primary'),
    },
    {
      id: 'heat.draw', title: 'Draw', jp: '吸',
      line: () => `Hold ${keyPhrase('secondary')} facing the crate as it falls. ${named('secondary')} takes its motion in as Draw.`,
      tick: drops,
      done: (r) => r.ev.has('absorbed'),
    },
  ] },

  tension: { bareHands: false, steps: [
    {
      id: 'tension.thread', title: 'Thread', jp: '糸', dummy: true,
      line: () => `${key('primary')} at the dummy. ${named('primary')} strings a line from your hand and snares it.`,
      done: by('primary'),
    },
    {
      id: 'tension.draw', title: 'Draw taut', jp: '張', dummy: true,
      line: () => `Hold ${keyPhrase('secondary')}, then let go. The lines haul, fling and cut.`,
      done: by('secondary'),
    },
  ] },

  electro: { bareHands: false, steps: [
    {
      id: 'electro.static', title: 'Static', jp: '静電',
      line: () => `Charge leaks away, and nothing refills it. ${keyLabel('sprint')} on dry ground: running builds static.`,
      done: (r) => r.ev.has('static') && res(r) >= 20,
    },
    {
      id: 'electro.supply', title: 'Self-Supply', jp: '自給',
      line: () => `Stand still and press ${keyLabel('art1')}. ${named('art1')} burns your body for Charge, and strains it.`,
      enter: (r) => { charged = res(r); },
      done: (r) => r.ev.has('art1') && res(r) > charged + 10,
    },
    {
      id: 'electro.convert', title: 'Impact Conversion', jp: '変換',
      line: () => `${key('primary')} as the crate lands on you. ${named('primary')} turns the blow into Charge.`,
      tick: drops,
      done: (r) => r.ev.has('absorbed'),
    },
    {
      id: 'electro.discharge', title: 'Discharge', jp: '放電', dummy: true,
      line: (r) => res(r) < 5
        ? `Out of Charge. Run, or ${keyLabel('art1')} standing still, then hold ${keyPhrase('secondary')} on the dummy.`
        : `Hold ${keyPhrase('secondary')} on the dummy. The line spends Charge while it runs.`,
      done: by('secondary'),
    },
  ] },

  friction: { bareHands: false, steps: [
    {
      id: 'friction.grip', title: 'Grip', jp: '掴', dummy: true,
      line: () => `Run at the dummy and ${keyPhrase('primary')} at arm's length. ${named('primary')} throws with your speed.`,
      done: by('primary'),
    },
    {
      id: 'friction.slip', title: 'Slip', jp: '滑',
      line: () => `Running, hold ${keyLabel('secondary')}. ${named('secondary')} lets go of the ground: you slide on your speed, with no brakes. Let go and the soles catch.`,
      done: (r) => r.ev.has('secondary'),
    },
    {
      id: 'friction.climb', title: 'Climb', jp: '登', at: new THREE.Vector3(-21.6, 0, 6),
      line: (r) => r.ev.has('climbed')
        ? `${key('jump')} kicks off the wall.`
        : 'Run at the wall and keep going. The soles catch; the faster you meet it, the higher you run.',
      done: (r) => r.ev.has('climbed') && (r.ev.has('kicked') || r.game.player.grounded),
    },
  ] },

  dark: { bareHands: true, steps: [
    {
      id: 'dark.seal', title: 'Seal', jp: '封',
      line: () => `${key('primary')} on the crate. ${named('primary')} puts it away where no time passes.`,
      enter: crateAhead,
      done: (r) => r.ev.has('sealed') || r.ev.has('sealed-moving'),
    },
    {
      id: 'dark.summon', title: 'Summon', jp: '出',
      line: () => `${key('secondary')} lets it out where you aim, exactly as it went in.`,
      done: (r) => r.ev.has('summoned'),
    },
    {
      id: 'dark.catch', title: 'Catch', jp: '捕', dummy: true,
      line: () => `Crates come at you. ${key('primary')} on one in flight: it keeps its speed inside.`,
      tick: (r, dt) => r.stage.pitch(dt),
      done: (r) => r.ev.has('sealed-moving'),
    },
    {
      id: 'dark.arsenal', title: 'Arsenal', jp: '蔵', dummy: true,
      line: () => `Near the dummy, ${keyLabel('art1')}. ${named('art1')} lets the fastest kept thing out behind it.`,
      tick: (r, dt) => r.stage.pitch(dt),
      done: (r) => r.ev.has('kept-struck'),
    },
  ] },

  fuel: { bareHands: true, steps: [
    {
      id: 'fuel.lay', title: 'Lay', jp: '撒', dummy: true,
      line: () => `${key('primary')} toward the dummy. ${named('primary')} lays vapour that cannot light itself.`,
      done: (r) => r.ev.has('primary'),
    },
    {
      id: 'fuel.soak', title: 'Soak', jp: '浸', dummy: true,
      line: () => `Close to the dummy, ${keyLabel('art1')}. ${named('art1')} soaks it in fuel.`,
      done: by('art1'),
    },
    {
      id: 'fuel.light', title: 'Light', jp: '火', dummy: true,
      line: () => `Step out of your vapour, then ${keyLabel('tool')} at the dummy. Your lighter does what the Technique can't.`,
      done: by('tool'),
    },
    {
      id: 'fuel.auto', title: 'Auto', jp: '自',
      dummy: true,
      line: (r) => r.ev.has('tool-twice')
        ? `${key('primary')} at the dummy, then step out of the vapour. The lighter lights it once you're clear.`
        : `Double-tap ${keyLabel('tool')} to put the lighter on auto. Each cast lights itself once you step out of it.`,
      // The dummy burned in vapour the lighter lit on auto.
      done: (r) => r.ev.has('auto-lit') && hurt(r),
    },
  ] },
};

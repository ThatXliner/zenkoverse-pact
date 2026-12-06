import * as THREE from 'three';
import type { Game } from '../app/game';
import type { TutorialStepId } from '../app/state';
import { techUi } from '../techniques/techniques';
import { hasMax } from '../techniques/kit';
import { keyLabel, keysLabel, type Action } from '../app/keymap';
import { KEY_SLOTS, type KeySlot } from '../pacts/slots';
import { STAND } from '../drills/fieldReading';
import type { Stage } from './stage';

// A tutorial step asks for one action, says so in one line, and ends when
// the player has done it, never on a timer. What a step reads it reads from
// the run: the events the game has reported since the step began, the yard's
// fixtures, and how long the step has lasted.
export interface Run {
  game: Game;
  ev: ReadonlySet<string>;
  stage: Stage;
  // Game time when the step began, and the damage the dummy has taken since.
  since: number;
  landed(): number;
}

export interface Step {
  id: TutorialStepId;
  title: string;
  jp: string;
  // One short line. It is read every time the card renders, so a key rebound mid-step updates it.
  line(r: Run): string;
  // The beacon's spot, if the step happens somewhere in particular.
  at?: THREE.Vector3;
  // The step is about the training dummy: it stands, and the beacon rings it.
  dummy?: boolean;
  // A step that does not apply is passed over: the Wager step when no Pact holds one.
  when?(g: Game): boolean;
  done(r: Run): boolean;
  enter?(r: Run): void;
  tick?(r: Run, dt: number): void;
}

// Where the first walk ends: open paving north-east of the spawn.
export const MOVE_SPOT = new THREE.Vector3(1.5, 0, 2.5);
const ARRIVE = 1.6;

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// The key, capitalised to open a line, and the name of the Pact on it now.
export const key = (a: Action) => cap(keyLabel(a));
export const named = (s: KeySlot) => techUi.slots.value[s].name;
// The first key whose Pact holds a Wager.
const wagerSlot = () => KEY_SLOTS.find((k) => !!techUi.slots.value[k].wager) ?? null;

// What every Technique learns before its own steps.
export const OPENING: Step[] = [
  {
    id: 'move', title: 'Move', jp: '歩', at: MOVE_SPOT,
    line: () => `${keysLabel(['forward', 'left', 'back', 'right'])} to walk to the gold ring. ${keyLabel('sprint')} sprints.`,
    done: (r) => r.game.player.position.distanceTo(MOVE_SPOT) < ARRIVE,
  },
  {
    id: 'camera', title: 'View', jp: '視点',
    line: () => `${keyLabel('camera')} changes the view. Keep the one you like.`,
    done: (r) => r.ev.has('camera'),
  },
];

// What every Technique learns after its own steps.
export const CLOSING: Step[] = [
  {
    id: 'sign', title: 'Hand sign', jp: '印',
    line: () => `${keyLabel('fullsign')} performs the full hand sign. Cast while your hands hold it: it lands harder.`,
    done: (r) => r.ev.has('signed'),
  },
  {
    id: 'aura', title: 'Aura', jp: '気',
    line: () => `${keyLabel('aura')} wraps you in your aura: blows land softer, Techniques return sooner. Hold it to push the aura out, wider and thinner; others in it are slower.`,
    done: (r) => r.ev.has('aura'),
  },
  {
    id: 'clash', title: 'Aura Clash', jp: '気読み', at: new THREE.Vector3(...STAND),
    line: (r) => r.ev.has('drill-failed:field-reading')
      ? `Close. ${keyLabel('interact')} at the stone to go again.`
      : `Two auras that touch will clash. Learn to read one: ${keyLabel('interact')} at the listening stone.`,
    done: (r) => r.ev.has('drill-passed:field-reading'),
  },
  {
    id: 'pact', title: 'Write a Pact', jp: '契約',
    line: () => `Give something up and your Technique pays you back. ${keyLabel('workshop')} to write a Pact, then test it.`,
    done: (r) => r.ev.has('tried') || r.ev.has('inscribed'),
  },
  {
    id: 'wager', title: 'Wager', jp: '賭',
    when: () => !!wagerSlot(),
    // A Wager lives inside a Pact: the step fires the key whose Pact holds one (Shockline, for Recoil).
    line: (r) => {
      const s = wagerSlot();
      if (!s) return 'A Wager is written into a Pact. The Workshop can add one.';
      const l = techUi.slots.value[s];
      if (r.ev.has('wager-lost')) return `Called wrong, and the forfeit landed. ${key(s)} again once it clears.`;
      return `${key(s)} fires ${l.name}, whose Pact bets that ${l.wager}. Make it true.`;
    },
    // A right call ends it; so does a second wrong one, since both ends of the bet have then been felt.
    done: (r) => r.ev.has('wager-won') || r.ev.has('wager-lost-again') || !wagerSlot(),
  },
  {
    id: 'max', title: 'Maximum Output', jp: '全力',
    when: (g) => hasMax(g.techniques.def),
    line: () => `The ring is full. ${keyLabel('max')} unleashes everything at once.`,
    done: (r) => r.ev.has('max'),
    enter: (r) => { r.game.techniques.charge = 1; },
  },
  {
    id: 'done', title: 'Go', jp: '行',
    line: () => 'The compound is yours. Drills, dummies and sparring partners wait in the yard.',
    done: () => false,
  },
];

import type { Game } from '../app/game';
import type { BlowLog } from '../combat/melee';
import { keyLabel } from '../app/keymap';
import type { Run, Step } from './steps';

// Fighting without the Technique, for the Techniques that cannot carry a
// fight alone (src/tutorial/lessons.ts says which). This block is the whole
// of it: when the fighting system of issue #114 replaces bare hands, its
// steps replace this list and nothing else changes.

const landed = (r: Run, blow: BlowLog['blow'], aura = false) =>
  r.game.melee.log.some((l) => l.t >= r.since && l.blow === blow && l.target !== null && (!aura || l.aura > 0));

// The aura strike draws on the pool: a student who spent it all just before gets it back.
const auraFor = (g: Game) => { if (!g.melee.canStrike && !g.aura.field.open) g.aura.field.reset(); };

export const BARE_HANDS: Step[] = [
  {
    id: 'hands.combo', title: 'Bare hands', jp: '拳', dummy: true,
    line: () => `Your Technique won't win a fight alone. ${keyLabel('punch')} three times on the dummy: jab, cross, hook.`,
    done: (r) => landed(r, 'jab') && landed(r, 'cross') && landed(r, 'hook'),
  },
  {
    id: 'hands.strike', title: 'Aura strike', jp: '気拳', dummy: true,
    line: () => `${keyLabel('strike')} puts your aura into one fist: slower, and it breaks a guard. Land it on the dummy.`,
    enter: (r) => auraFor(r.game),
    tick: (r) => { if (!r.game.melee.current) auraFor(r.game); },
    done: (r) => landed(r, 'strike', true),
  },
];

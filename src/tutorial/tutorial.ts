import type * as THREE from 'three';
import { signal } from '@preact/signals';
import type { Game } from '../app/game';
import { appState, setState, type TutorialStepId } from '../app/state';
import { toast, banner } from '../app/game';
import type { TechniqueId } from '../pacts/schema';
import { Beacon } from './beacon';
import { Stage } from './stage';
import { OPENING, CLOSING, type Run, type Step } from './steps';
import { LESSONS } from './lessons';
import { BARE_HANDS } from './hands';

// The Academy teaches by doing, one thing at a time (issue #13), and what
// it teaches fits the Technique picked (issue #119): the shared opening, the
// Technique's own steps, the bare-hands block for a Technique that cannot
// carry a fight alone, and the shared close. Each step marks the spot it
// happens at with a beacon, and the skip key passes any step.
export function planFor(id: TechniqueId): Step[] {
  const lesson = LESSONS[id];
  return [...OPENING, ...lesson.steps, ...(lesson.bareHands ? BARE_HANDS : []), ...CLOSING];
}

export interface TutorialCard { id: TutorialStepId; index: number; total: number; title: string; jp: string; body: () => string }
export const tutorialUi = { step: signal<TutorialCard | null>(null) };

// How long the last card stays before the compound is the player's.
const DONE_FOR = 7;

export class Tutorial {
  private plan: Step[] = [];
  private index = -1;
  private events = new Set<string>();
  private settleT = 0;
  private doneT = 0;
  private lastSign = 'idle';
  private beacon: Beacon | null = null;
  private readonly stage: Stage;
  // What the dummy had taken when the step began.
  private mark = 0;
  private readonly run: Run;

  constructor(private game: Game) {
    this.stage = new Stage(game);
    this.run = { game, ev: this.events, stage: this.stage, since: 0, landed: () => this.stage.dealt - this.mark };
  }

  get stepId(): TutorialStepId { return this.plan[Math.max(0, this.index)]?.id ?? 'done'; }
  get steps(): readonly TutorialStepId[] { return this.plan.map((s) => s.id); }
  get active(): boolean { return appState.value.kind === 'tutorial'; }

  start(): void {
    this.stage.clear();
    this.plan = this.fresh();
    this.index = -1;
    this.advance();
    banner('入門', 'The Academy. Begin.');
  }

  // The plan for the Technique in hand, without the steps that do not apply to it now.
  private fresh(): Step[] {
    const g = this.game;
    return planFor(g.techniqueId).filter((s) => !s.when || s.when(g));
  }

  skip(): void {
    this.leave(null);
    this.stage.clear();
    this.index = Math.max(0, this.plan.length - 1);
    tutorialUi.step.value = null;
    if (appState.value.kind === 'tutorial') setState({ kind: 'explore' });
    this.game.techniques.charge = Math.max(this.game.techniques.charge, 0.5);
  }

  // The skip key: past this one step, not the whole tutorial.
  skipStep(): void {
    if (!this.active || this.stepId === 'done') return;
    toast(`${this.plan[this.index]!.title}: skipped`);
    this.advance();
  }

  // Straight to one step, from anywhere: the plan is the Technique in hand's, whatever ran before.
  jump(step: TutorialStepId): void {
    this.plan = this.fresh();
    const i = this.plan.findIndex((s) => s.id === step);
    if (i < 0) return;
    this.index = i - 1;
    this.advance();
  }

  notify(ev: string): void {
    if (ev === 'wager-lost' && this.events.has(ev)) this.events.add('wager-lost-again');
    this.events.add(ev);
  }

  private advance(): void {
    const g = this.game;
    const next = this.plan[this.index + 1];
    this.leave(next ?? null);
    this.index++;
    const s = this.plan[this.index];
    if (!s) { this.skip(); return; }
    this.events.clear();
    this.settleT = 0.6;
    if (s.dummy) this.stage.dummy();
    this.mark = this.stage.dealt;
    this.run.since = g.clock.time;
    tutorialUi.step.value = { id: s.id, index: this.index + 1, total: this.plan.length - 1, title: s.title, jp: s.jp, body: () => s.line(this.run) };
    setState({ kind: 'tutorial', step: s.id });
    this.beacon ??= new Beacon(g.renderer.scene);
    this.beacon.show(this.spot(s));
    s.enter?.(this.run);
    if (s.id === 'done') this.doneT = DONE_FOR;
    g.audio.play('ui.step');
  }

  // What a step put in the world goes when the step ends, except the dummy
  // when the next step needs it too.
  private leave(next: Step | null): void {
    this.beacon?.show(null);
    this.stage.leave(!!next?.dummy);
  }

  // A falling crate's landing, else the dummy the step is about, else the step's own spot.
  private spot(s: Step): THREE.Vector3 | null {
    if (this.stage.landing) return this.stage.landing;
    if (s.dummy) return this.stage.dummy().position;
    return s.at ?? null;
  }

  update(dt: number): void {
    if (this.beacon) { this.beacon.hidden = !this.active; this.beacon.update(dt); }
    this.stage.update(dt);
    if (!this.active) return;
    const s = this.plan[this.index];
    if (!s) return;
    const g = this.game;
    if (g.input.hit('skip')) { this.skipStep(); return; }
    if (s.id === 'done') {
      if ((this.doneT -= dt) <= 0) { setState({ kind: 'explore' }); tutorialUi.step.value = null; }
      return;
    }
    // A cast that spends a prime is a signed strike.
    const sign = g.techniques.sign.kind;
    if (this.lastSign === 'primed' && sign === 'idle' && g.techniques.casting) this.events.add('signed');
    this.lastSign = sign;
    s.tick?.(this.run, dt);
    this.beacon?.show(this.spot(s));
    this.settleT -= dt;
    if (this.settleT <= 0 && s.done(this.run)) {
      toast(`${s.title}: done`, 'good');
      this.advance();
    }
  }
}

import * as THREE from 'three';
import { signal } from '@preact/signals';
import type { Game } from '../app/game';
import { toast, banner, hud } from '../app/game';
import { curtain, turnPage } from '../app/curtain';
import { appState, setState } from '../app/state';
import { combatUi } from '../combat/combat';
import { EYES, type EyeId } from '../eyes/registry';
import { TECHNIQUE_IDS, type TechniqueId } from '../techniques/kit';
import type { Enemy } from '../combat/enemies';
import type { Pact } from '../pacts/schema';
import { buildArena, type Arena } from './arena';
import { pickOffers, type Offer } from './offers';
import { slotWords } from '../pacts/readback';
import { keyLabel } from '../app/keymap';
import { CPU } from '../combat/rules';
import { WAVES, WAVE_COUNT, SPAWN_GAP, HEAL_BETWEEN, EYE_AFTER, SCORE, CLEAR_BONUS, WAGER_BONUS, VICTORY_BONUS, roster, scaleFor } from './waves';

// The rooftop trial: the classic arena loop (issue #34) on the hall's roof.
// One run is a small state machine. `fight` spawns a wave and waits for it to
// clear; `offer` holds the world still while the player takes an Eye and a
// Pact; `ending` is the beat after the last wave falls or the player does,
// before the page turns onto `over`, the end screen. Aura works on the roof
// as it does everywhere, from the first wave.
//
// Its cuts follow the rest of the game (src/app/curtain.ts): a scene change
// that moves the player (onto the roof by the board, a retry, leaving, the
// end screen) happens behind a turned page; from the title the camera glides
// down instead. Within a run nothing waits on a transition: a wave is named
// as it opens and as it clears, and the offer sheet comes and goes over play.

// The Eye step names the foreign Technique the Vault Eye on offer holds.
export type OfferStep = { kind: 'eye'; vault: TechniqueId } | { kind: 'pact'; offers: Offer[] };

type Phase =
  | { kind: 'idle' }
  | { kind: 'fight'; wave: number; queue: string[]; spawnT: number; clearT: number; next: THREE.Vector3 | null }
  | { kind: 'offer'; wave: number; steps: OfferStep[] }
  | { kind: 'ending'; wave: number; victory: boolean; holdT: number }
  | { kind: 'over'; victory: boolean };

export interface RunResult {
  victory: boolean;
  score: number;
  wavesCleared: number;
  kills: number;
  pacts: { name: string; text: string }[];
  wagersWon: number;
  wagersLost: number;
  eye: EyeId | null;
  best: number;
  newBest: boolean;
  seconds: number;
}

export const rooftopUi = {
  run: signal<{ wave: number; total: number; title: string; jp: string; left: number; score: number } | null>(null),
  offer: signal<OfferStep | null>(null),
  // The step just taken, kept on the page a moment while its sheet lifts off the resumed fight.
  leaving: signal<OfferStep | null>(null),
  result: signal<RunResult | null>(null),
};

const BEST_KEY = 'zenko.rooftop.best.v1';
const BACKUP_KEY = 'zenko.rooftop.book-backup.v1';
const FIRST_SPAWN = 1.7;
// From the last body falling to the offer: long enough to read the wave's name lettered as cleared.
const CLEAR_HOLD = 1.4;
// The player down on the roof, before the page turns to the end screen.
const DOWN_HOLD = 1.0;
// How long a taken offer's sheet takes to lift off; rooftop.css runs as long.
const SHEET_OUT_MS = 260;
// Seconds before a body climbs on that its hatch is chosen.
const ARRIVAL_LEAD = 1.6;

function readBest(): number {
  try { return Number(JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}').score) || 0; } catch { return 0; }
}

export class Rooftop {
  readonly arena: Arena;
  private phase: Phase = { kind: 'idle' };
  private tracked: Enemy[] = [];
  private score = 0;
  private kills = 0;
  private cleared = 0;
  private taken: { pact: Pact; text: string }[] = [];
  private takenIds = new Set<string>();
  private eyeTaken: EyeId | null = null;
  private startedAt = 0;
  private wagers0 = { won: 0, lost: 0 };
  private winding = new WeakSet<Enemy>();
  // A wave's name waits for the camera to land when the run arrives from the title.
  private captionDue = false;
  private counted = new WeakSet<Enemy>();

  constructor(private game: Game) {
    this.arena = buildArena(game.world.home, game.physics, game.renderer.scene, game.props, game.renderer.lights);
    // A run that was closed mid-way left its Pacts in the saved book. Put the real ones back.
    this.restorePlayer();
  }

  get active(): boolean { return this.phase.kind === 'fight' || this.phase.kind === 'offer' || this.phase.kind === 'ending'; }
  // The player has gone down: the controls are let go while the page waits to turn.
  get down(): boolean { return this.phase.kind === 'ending' && !this.phase.victory; }
  // Seconds between any two enemy wind-ups on the roof: the crowd takes turns.
  get attackGap(): number { const p = this.phase; return p.kind !== 'fight' && p.kind !== 'ending' ? 0 : p.wave === 0 ? 1.5 : p.wave < 3 ? 1.0 : p.wave < 6 ? 0.8 : 0.6; }
  get stage(): string { return this.phase.kind; }
  get wave(): number { return 'wave' in this.phase ? this.phase.wave + 1 : 0; }
  get offers(): Offer[] { const o = rooftopUi.offer.value; return o?.kind === 'pact' ? o.offers : []; }
  get alive(): number { return this.tracked.filter((e) => e.alive).length; }

  // The stair is walked; the board at its top starts the trial.
  interactable(p: THREE.Vector3): { text: string; act: () => void } | null {
    const a = this.arena;
    if (this.active || appState.value.kind === 'rooftop-end' || curtain.value !== 'clear') return null;
    if (Math.abs(p.y - a.deckY) < 1.5 && p.distanceTo(a.consoleAt) < 2.4) return { text: 'Begin the Rooftop trial, eight waves', act: () => turnPage(() => this.begin()) };
    return null;
  }

  // Puts the player at the top or the foot of the stair: how a run ends, and
  // the debug hook's shortcut.
  climbUp(): void {
    const g = this.game;
    g.player.teleport(this.arena.stairTop.clone());
    g.cam.yaw = Math.PI / 2;
    banner('屋上', 'The hall roof. The board by the stair starts the trial.');
  }

  climbDown(): void {
    const g = this.game;
    g.player.teleport(this.arena.stairFoot.clone());
    g.cam.yaw = 0;
  }

  begin(): void {
    const g = this.game;
    this.clearWorld();
    this.restorePlayer();
    try { localStorage.setItem(BACKUP_KEY, g.book.export()); } catch { /* storage unavailable */ }
    g.tutorial.skip();
    g.setTechnique(g.techniqueId);
    g.combat.resetPlayer();
    g.techniques.charge = Math.max(g.techniques.charge, 0.4);
    this.score = 0; this.kills = 0; this.cleared = 0;
    this.taken = []; this.takenIds.clear();
    this.eyeTaken = g.combat.eye;
    this.startedAt = performance.now();
    this.wagers0 = { won: g.combat.wagersWon, lost: g.combat.wagersLost };
    rooftopUi.result.value = null;
    rooftopUi.offer.value = null;
    rooftopUi.leaving.value = null;
    hud.ending.value = false;
    // A stage named on the way up is not lettered over the trial's own first page.
    hud.place.value = null;
    g.player.teleport(this.arena.start.clone());
    g.cam.yaw = -Math.PI / 2;
    g.cam.pitch = 0;
    setState({ kind: 'rooftop' });
    this.startWave(0);
    g.requestLock();
    g.audio.play('roof.begin');
  }

  private startWave(i: number): void {
    const w = WAVES[i]!;
    this.phase = { kind: 'fight', wave: i, queue: shuffleBossFirst(roster(i)), spawnT: FIRST_SPAWN, clearT: 0, next: null };
    this.captionDue = true;
    this.sayWave();
    this.publish();
  }

  // The wave's name, as it opens. While the camera is still coming down from
  // the title it would be lettered over the courtyard, so it waits to land.
  private sayWave(): void {
    const p = this.phase;
    if (!this.captionDue || p.kind !== 'fight' || hud.arriving.value) return;
    this.captionDue = false;
    const w = WAVES[p.wave]!;
    banner(w.jp, `Wave ${p.wave + 1} of ${WAVE_COUNT} · ${w.title}`);
    this.game.audio.play('roof.wave');
  }

  private publish(): void {
    const p = this.phase;
    if (p.kind === 'idle') { rooftopUi.run.value = null; return; }
    const wave = 'wave' in p ? p.wave : this.cleared - 1;
    const w = WAVES[Math.max(0, wave)]!;
    const left = p.kind === 'fight' ? p.queue.length + this.alive : 0;
    const cur = rooftopUi.run.value;
    if (cur && cur.wave === wave + 1 && cur.left === left && cur.score === this.score) return;
    rooftopUi.run.value = { wave: wave + 1, total: WAVE_COUNT, title: w.title, jp: w.jp, left, score: this.score };
  }

  update(dt: number): void {
    const g = this.game;
    this.arena.update(g.clock.time);
    this.sayWave();
    const p = this.phase;
    if (p.kind === 'ending') { this.hold(p, dt); return; }
    if (p.kind !== 'fight' || dt <= 0) return;
    // Whatever carried the player off the roof mid-trial, the fight is up there.
    if (g.player.position.y < this.arena.deckY - 2) { g.player.teleport(this.arena.start.clone()); toast('Back on the roof: the trial is up here', 'bad'); }

    p.spawnT -= dt;
    // Where the next body climbs on is settled a moment before it does.
    if (p.queue.length && !p.next && p.spawnT <= ARRIVAL_LEAD) p.next = this.pickSlot();
    if (p.queue.length && p.spawnT <= 0) { this.spawnOne(p.wave, p.queue.shift()!, p.next ?? this.pickSlot()); p.next = null; p.spawnT = WAVES[p.wave]!.gap ?? SPAWN_GAP; }

    for (const e of this.tracked) if (!e.alive && !this.counted.has(e)) this.credit(e);
    this.telegraph();

    if (!p.queue.length && this.alive === 0 && !g.cutscenes.active) {
      // The last body is down: the wave is named again, as cleared.
      if (p.clearT === 0) { const w = WAVES[p.wave]!; banner(w.jp, `Wave ${p.wave + 1} of ${WAVE_COUNT} · cleared`); }
      p.clearT += dt;
      if (p.clearT >= CLEAR_HOLD) this.waveCleared(p.wave);
    } else p.clearT = 0;
    this.publish();
  }

  private credit(e: Enemy): void {
    this.counted.add(e);
    this.kills++;
    this.score += SCORE[e.key] ?? 10;
  }

  // The hatch the next body will climb out of, and how soon.
  get arriving(): { at: THREE.Vector3; in: number } | null {
    const p = this.phase;
    return p.kind === 'fight' && p.next ? { at: p.next, in: Math.max(0, p.spawnT) } : null;
  }

  private spawnOne(wave: number, key: string, at: THREE.Vector3): void {
    const g = this.game;
    const e = g.encounters.spawn(key, at, scaleFor(wave, key), true);
    e.state = 'chase';
    this.tracked.push(e);
    const boss = key === 'kuroda' || key === 'ancient';
    // Each wave plays a level up from the last (issue #132): its regulars at least the wave's.
    if (!boss) e.setLevel(Math.max(e.level, CPU.rooftop[wave] ?? e.level));
    g.vfx.ring(at.clone().add(new THREE.Vector3(0, 0.08, 0)), boss ? (e.def.emissive ?? 0xff6a1a) : 0xffb36b, 0.3, boss ? 5 : 2.4, 0.5);
    g.vfx.burst(at.clone().add(new THREE.Vector3(0, 0.2, 0)), boss ? 24 : 8, 'spark', boss ? 7 : 4, 0xffb36b);
    g.audio.play(boss ? 'roof.boss' : 'roof.spawn', { at });
    if (boss) {
      banner(e.def.title ?? e.def.name, key === 'ancient' ? 'Ancient. Not assumed to know expansion. She does.' : 'The Kuroda do not control fire. They control what burns.');
      g.vfx.flash(at.clone().add(new THREE.Vector3(0, 1.4, 0)), e.def.emissive ?? 0xff6a1a, 90, 0.5, 20);
    }
  }

  // A hatch far from the player and from the bodies already out.
  private pickSlot(): THREE.Vector3 {
    const g = this.game;
    const alive = this.tracked.filter((e) => e.alive);
    let best = this.arena.slots[0]!, bestScore = -Infinity;
    for (const s of this.arena.slots) {
      const toPlayer = s.distanceTo(g.player.position);
      const crowd = alive.reduce((m, e) => Math.min(m, e.position.distanceTo(s)), 99);
      const score = Math.min(toPlayer, 16) + Math.min(crowd, 4) * 1.5 + Math.random() * 3;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    return best.clone();
  }

  // A ring at the foot of whoever starts a wind-up, so a crowd's blows can
  // be read before they land. The Horizon Eye sees them sooner (src/eyes/horizon.ts).
  private telegraph(): void {
    for (const e of this.tracked) {
      const winding = e.alive && (e.state === 'windup' || e.state === 'cast');
      if (winding && !this.winding.has(e)) {
        this.winding.add(e);
        this.game.vfx.ring(e.position.clone().add(new THREE.Vector3(0, 0.08, 0)), 0xff5a4a, 0.5, e.def.ai === 'ancient' ? 9 : 1.9, 0.35);
      } else if (!winding) this.winding.delete(e);
    }
  }

  private waveCleared(wave: number): void {
    const g = this.game;
    this.cleared = wave + 1;
    this.score += CLEAR_BONUS * (wave + 1);
    this.tracked = [];
    g.combat.hp = Math.min(g.combat.maxHp, g.combat.hp + g.combat.maxHp * HEAL_BETWEEN);
    combatUi.hp.value = g.combat.hp / g.combat.maxHp;
    g.techniques.sealed = 0;
    g.techniques.wagers.clear();
    g.audio.play('roof.clear');
    if (wave + 1 >= WAVE_COUNT) { this.end(wave, true); return; }
    const steps: OfferStep[] = [];
    if (wave + 1 === EYE_AFTER) steps.push({ kind: 'eye', vault: this.foreign() });
    steps.push({ kind: 'pact', offers: pickOffers(g, this.takenIds) });
    this.phase = { kind: 'offer', wave, steps };
    this.publish();
    this.showStep();
    setState({ kind: 'rooftop-offer' });
    g.input.releaseLock();
  }

  private showStep(): void {
    const p = this.phase;
    rooftopUi.offer.value = p.kind === 'offer' ? p.steps[0] ?? null : null;
  }

  private advance(): void {
    const p = this.phase;
    if (p.kind !== 'offer') return;
    const taken = p.steps.shift() ?? null;
    if (p.steps.length) { this.showStep(); return; }
    // The sheet lifts off over the fight it hands back to; play does not wait for it.
    rooftopUi.leaving.value = taken;
    setTimeout(() => { if (rooftopUi.leaving.value === taken) rooftopUi.leaving.value = null; }, SHEET_OUT_MS);
    rooftopUi.offer.value = null;
    // The key that picked the card is still down: it must not also fire its Ability in the wave.
    this.game.input.clear();
    setState({ kind: 'rooftop' });
    this.startWave(p.wave + 1);
    this.game.requestLock();
  }

  // Installs `id`, taking out the Eye already in the socket if there is
  // one. Choosing the Eye already there keeps it.
  chooseEye(id: EyeId): void {
    const step = rooftopUi.offer.value;
    if (step?.kind !== 'eye' || EYES[id].locked) return;
    const g = this.game;
    if (id !== g.combat.eye || (id === 'vault' && g.combat.eyes.vault !== step.vault)) g.combat.installEye(id, step.vault);
    this.eyeTaken = id;
    this.advance();
  }

  // A Technique other than the player's, for the Vault Eye on offer.
  private foreign(): TechniqueId {
    const kept = this.game.combat.eyes.vault;
    if (this.game.combat.eye === 'vault' && kept && kept !== this.game.techniqueId) return kept;
    const others = TECHNIQUE_IDS.filter((t) => t !== this.game.techniqueId);
    return others[Math.floor(Math.random() * others.length)]!;
  }

  // Inscribing binds the Pact to its key, so it is in force when the next wave opens.
  choose(index: number): void {
    const step = rooftopUi.offer.value;
    const offer = step?.kind === 'pact' ? step.offers[index] : undefined;
    if (!offer) return;
    const g = this.game;
    const kit = g.techniques.def;
    const v = g.book.inscribe(offer.pact, kit.shapes);
    if (!v.ok) { toast(`The universe refused: ${v.errors[0]}`, 'bad'); return; }
    this.taken.push({ pact: offer.pact, text: offer.text });
    this.takenIds.add(offer.pact.id);
    g.audio.play('ui.inscribe');
    toast(`"${offer.pact.name}" is inscribed on ${slotWords(offer.pact.slot)}.`, 'good');
    this.advance();
  }

  skipPact(): void {
    if (rooftopUi.offer.value?.kind === 'pact') this.advance();
  }

  // The run is decided. A victory has had its beat already (the last wave
  // lettered as cleared); a defeat holds a moment on the player down. Then the
  // page turns and the end screen is under it.
  private end(wave: number, victory: boolean): void {
    this.phase = { kind: 'ending', wave, victory, holdT: victory ? 0 : DOWN_HOLD };
    hud.ending.value = true;
  }

  private hold(p: Extract<Phase, { kind: 'ending' }>, dt: number): void {
    if (p.holdT === Infinity) return;
    if (!p.victory) this.game.player.rooted = Math.max(this.game.player.rooted, 0.05);
    p.holdT -= dt;
    if (p.holdT > 0) return;
    p.holdT = Infinity;
    turnPage(() => { if (this.phase === p) this.finish(p.victory); });
  }

  private finish(victory: boolean): void {
    const g = this.game;
    this.score += victory ? VICTORY_BONUS : 0;
    const wagersWon = g.combat.wagersWon - this.wagers0.won;
    const wagersLost = g.combat.wagersLost - this.wagers0.lost;
    this.score += WAGER_BONUS * wagersWon;
    const prior = readBest();
    const newBest = this.score > prior;
    if (newBest) { try { localStorage.setItem(BEST_KEY, JSON.stringify({ score: this.score, waves: this.cleared, technique: g.techniqueId })); } catch { /* storage unavailable */ } }
    rooftopUi.result.value = {
      victory, score: this.score, wavesCleared: this.cleared, kills: this.kills,
      pacts: this.taken.map((t) => ({ name: t.pact.name, text: t.text })),
      wagersWon, wagersLost, eye: this.eyeTaken, best: Math.max(prior, this.score), newBest,
      seconds: Math.round((performance.now() - this.startedAt) / 1000),
    };
    this.phase = { kind: 'over', victory };
    hud.ending.value = false;
    rooftopUi.run.value = null;
    rooftopUi.offer.value = null;
    this.clearWorld();
    this.restorePlayer();
    g.input.releaseLock();
    g.audio.play(victory ? 'roof.won' : 'roof.lost');
    setState({ kind: 'rooftop-end' });
  }

  // Defeat arrives from inside an enemy's update; the run ends after the hold, in a later update.
  lose(): void { const p = this.phase; if (p.kind === 'fight' || p.kind === 'offer') this.end(p.wave, false); }

  // Leaves a run that is still going: nothing is scored, nothing is kept.
  abandon(): void {
    if (!this.active) return;
    this.phase = { kind: 'idle' };
    rooftopUi.run.value = null;
    rooftopUi.offer.value = null;
    rooftopUi.leaving.value = null;
    hud.ending.value = false;
    this.clearWorld();
    this.restorePlayer();
    this.game.combat.resetPlayer();
    this.climbDown();
    setState({ kind: 'explore' });
    this.game.requestLock();
  }

  // From the end screen back to the street, or out to the title.
  leave(to: 'street' | 'title'): void {
    this.phase = { kind: 'idle' };
    rooftopUi.result.value = null;
    this.game.combat.resetPlayer();
    this.climbDown();
    if (to === 'title') { setState({ kind: 'title' }); return; }
    setState({ kind: 'explore' });
    this.game.requestLock();
  }

  // The trial is its own scene: it starts, and ends, with nothing left over.
  private clearWorld(): void {
    this.game.endScene();
    this.tracked = [];
  }

  // The Pacts the trial gave stay on the rooftop: the real ones come back.
  // An Eye installed up here is not given back: installing one is for good.
  private restorePlayer(): void {
    const g = this.game;
    try {
      const backup = localStorage.getItem(BACKUP_KEY);
      if (backup) { g.book.import(backup); localStorage.removeItem(BACKUP_KEY); }
    } catch { /* storage unavailable */ }
  }

  // Debug helper: every enemy of the current wave falls at once.
  clearWave(): void {
    const p = this.phase;
    if (p.kind !== 'fight') return;
    p.queue.length = 0;
    for (const e of this.tracked) if (e.alive) e.hurt(1e9, { stagger: false });
  }
}

function shuffleBossFirst(list: string[]): string[] {
  const a = list.map((k) => ({ k, r: Math.random() })).sort((x, y) => x.r - y.r).map((x) => x.k);
  return [...a.filter((k) => k === 'kuroda' || k === 'ancient'), ...a.filter((k) => k !== 'kuroda' && k !== 'ancient')];
}

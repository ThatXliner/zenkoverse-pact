import * as THREE from 'three';
import { signal } from '@preact/signals';
import type { Game } from '../app/game';
import type { Enemy } from './enemies';
import type { Mark } from '../techniques/mark';
import { FIGHT, blockstunOf, parryWindowOf } from './rules';

// The player's hand guard on Z (issue #130), on the rules in
// src/combat/rules.ts: hold to block, tap to parry, as in Fluid. It is the
// hands, apart from Aura Expansion on F. It covers the front, FIGHT.guardArc
// either side of the aim; a blow from further round goes through. The dash on
// C is the dodge: for its first frames strikes pass through the body.
//
// It runs on the fight's fixed frames (src/combat/fight.ts calls `frame`),
// and every enemy blow that reaches the player comes through `take`.

// What the guard is doing. `up`: raised, `frame` counted from the press;
// `fresh` when it was pressed (not held on through something else), so it
// parries until its window (`Guard.window`). `parry`: a tap let go, the
// window and then the whiff lag. `blockstun`: a blow just blocked holds it. `dizzy`: broken.
export type GuardState =
  | { kind: 'down' }
  | { kind: 'up'; frame: number; fresh: boolean }
  | { kind: 'parry'; frame: number }
  | { kind: 'blockstun'; left: number }
  | { kind: 'dizzy'; left: number };

// An enemy's blow reaching the player: from where, for how much, a slam or
// not, and who threw it (null for one with no body behind it, like the
// Master's echo).
// `hitstun` is the frames it holds the player when it lands (issue #132),
// already scaled; `pvp` marks another player's blow, whose damage the server
// applies (src/net/net.ts), with `melee` and `pierce` as hurtPlayer reads them.
// `cancelled` marks a blow a cancel started, which a combo parry turns back
// (FIGHT.comboParry); no enemy cancels, and the wire does not carry it yet.
export interface Strike { from: THREE.Vector3; damage: number; heavy: boolean; by: Enemy | null; hitstun?: number; cancelled?: boolean; pvp?: { melee: boolean; pierce: boolean; cutscene: boolean; hit: number } }
export type StrikeOutcome = 'evaded' | 'parried' | 'blocked' | 'broken' | 'hit';

// What happened, for the checks: each strike's outcome and each parry that
// came to nothing, with the guard's frame and meter then.
// `tap` is a combo parry's tap in hitstun, its frame the window it opened.
export interface GuardLog { t: StrikeOutcome | 'whiff' | 'tap'; tick: number; frame: number; meter: number; by: string | null; front: boolean; combo?: boolean }

export const guardUi = {
  // The guard left, 0 to 1 (1 whole), and what it is doing.
  left: signal(1),
  state: signal<GuardState['kind']>('down'),
};

const PAPER = 0xf3eee4;
const INK = 0x17110c;
const UP = new THREE.Vector3(0, 1, 0);

export class Guard {
  state: GuardState = { kind: 'down' };
  meter = 0;
  // Frames since the dash began, while it is the dodge.
  dodge: number | null = null;
  // Frames blows still pass through after a parry.
  private grace = 0;
  // The last Z press: the fight frame it is read on, and whether it was used.
  private pressTick = -1e9;
  private pressUsed = true;
  private held = false;
  // A Z press whose cancel the meter refused: it waits for the move to end.
  private deferred = false;
  // From being hit until back on the feet and out of hitstun: the parry's
  // window is FIGHT.launchedParryWindow.
  launched = false;
  // The combo parry (FIGHT.comboParry): frames left of the window a tap in
  // hitstun opened, and whether this hit's one tap is spent.
  stunParry = 0;
  private stunTapped = false;
  // The attacker a parry turned back, and the frames its counter can still open.
  counterOn: Enemy | null = null;
  counterLeft = 0;
  readonly log: GuardLog[] = [];
  private mark: Mark | null = null;
  private starT = 0;
  private ghostT = 0;

  constructor(private game: Game) {}

  reset(): void {
    this.state = { kind: 'down' };
    this.meter = 0;
    this.dodge = null;
    this.grace = 0;
    this.pressUsed = true;
    this.deferred = false;
    this.launched = false;
    this.stunParry = 0;
    this.stunTapped = false;
    this.counterOn = null;
    this.counterLeft = 0;
  }

  // The parry's window now: longer while launched.
  get window(): number { return parryWindowOf(this.launched); }

  // Whether the wedge of the guarded front is drawn on the ground.
  get marked(): boolean { return this.mark !== null; }
  get up(): boolean { return this.state.kind === 'up' || this.state.kind === 'blockstun'; }
  // Turning a strike back: a parry's window, or the same first frames of a guard just pressed.
  get parrying(): boolean {
    const s = this.state;
    return (s.kind === 'parry' || (s.kind === 'up' && s.fresh)) && s.frame <= this.window;
  }
  get evading(): boolean { return (this.dodge !== null && this.dodge <= FIGHT.dodgeIFrames) || this.grace > 0; }
  // The hands are the guard's, the dodge's, or dizzy: no blow starts.
  get busy(): boolean { return this.state.kind !== 'down' || (this.dodge !== null && this.dodge <= FIGHT.dodgeIFrames + FIGHT.dodgeRecovery); }
  // A parry's whiff lag, a blockstun or a broken guard: the hands cast nothing either.
  get locked(): boolean { return this.state.kind === 'parry' || this.state.kind === 'blockstun' || this.state.kind === 'dizzy'; }
  // The feet may dash: from a raised guard, not from a parry, a blockstun or a broken guard.
  get canDash(): boolean { return this.state.kind === 'down' || this.state.kind === 'up'; }

  // Z read on the rendered frame, for the fight frame `tick` that comes next.
  input(pressed: boolean, held: boolean, tick: number): void {
    if (pressed) { this.pressTick = tick; this.pressUsed = false; }
    this.held = held;
  }

  // An enemy's blow put the player in hitstun (Fight.hitBy): the parry's
  // window is long until they are back down, the tap for this hit is fresh,
  // and a Z press the meter refused is dropped.
  hit(): void {
    this.launched = true;
    this.stunParry = 0;
    this.stunTapped = false;
    this.deferred = false;
  }

  // One fixed frame of the player's hitstun, before it counts down: a fresh
  // Z tap opens the combo parry's window, counted from the press, once a
  // hit. Returns the frames to add to the hitstun: the whiff lag, when a
  // window runs out inside it.
  stunFrame(tick: number): number {
    const age = tick - this.pressTick, w = this.window;
    if (FIGHT.comboParry && !this.pressUsed && !this.stunTapped && age < w) {
      this.pressUsed = true;
      this.stunTapped = true;
      this.stunParry = w - age;
      this.note('tap', this.stunParry, null, true);
      this.raised();
      return 0;
    }
    if (this.stunParry > 0 && --this.stunParry === 0) { this.note('whiff', w, null, true, true); return FIGHT.parryWhiffLag; }
    return 0;
  }

  // The hitstun ran out with a combo parry's window still open: it carries
  // on as an ordinary parry, its frames counted from the tap.
  stunOver(): void {
    if (this.stunParry <= 0) return;
    this.state = { kind: 'parry', frame: this.window - this.stunParry };
    this.stunParry = 0;
  }

  // The dash began: it is the dodge, out of a raised guard too.
  dodged(): void {
    this.dodge = 0;
    if (this.state.kind === 'up') this.state = { kind: 'down' };
  }

  // One fixed frame. `free` is whether the hands could start a blow; `windup`
  // takes back the player's move (a blow or a cast) while it is still winding
  // up, and `out` cancels it once it is out (issue #131), true when it did.
  frame(tick: number, free: boolean, windup: (() => void) | null, out: (() => boolean) | null = null): void {
    const g = this.game;
    if (this.grace > 0) this.grace--;
    if (this.dodge !== null && ++this.dodge > FIGHT.dodgeIFrames + FIGHT.dodgeRecovery) this.dodge = null;
    if (this.counterLeft > 0) this.counterLeft--;
    // A counter combo lasts until its body gets out of it.
    else if (this.counterOn && this.counterOn.state !== 'hitstun') this.counterOn = null;
    const s = this.state;
    if (s.kind !== 'up' && s.kind !== 'blockstun' && this.meter > 0) this.meter = Math.max(0, this.meter - FIGHT.guardRegenPerFrame);
    let age = tick - this.pressTick;
    let pending = !this.pressUsed && age <= FIGHT.bufferFrames;
    switch (s.kind) {
      case 'dizzy':
        if (--s.left <= 0) this.state = { kind: 'down' };
        return;
      case 'blockstun':
        if (--s.left <= 0) this.state = this.held ? { kind: 'up', frame: this.window + 1, fresh: false } : { kind: 'down' };
        return;
      case 'parry':
        s.frame++;
        // A fresh Z tap, window or lag, cancels the parry into another from
        // the press, for the whiff's cancel cost (FIGHT.parryCancel). With
        // too little meter it waits, as before, for the parry to run out.
        if (pending && age === 0 && g.fight.parryCancel('guard')) {
          this.pressUsed = true;
          this.state = this.held ? { kind: 'up', frame: 1, fresh: true } : { kind: 'parry', frame: 1 };
          this.raised();
          return;
        }
        // With whiff lag a parry is a commitment: it runs out its frames.
        if (s.frame > this.window && s.frame >= this.window + FIGHT.parryWhiffLag) {
          this.state = { kind: 'down' };
          this.note('whiff', s.frame, null, true);
        }
        return;
      case 'up':
        s.frame++;
        if (!free) { this.state = { kind: 'down' }; return; }
        if (this.held) return;
        // Let go soon after the press: the guard was a tap, and the tap a parry,
        // its window and lag counted from the press. Later, it just comes down.
        this.state = s.fresh && s.frame <= FIGHT.parryTap ? { kind: 'parry', frame: s.frame } : { kind: 'down' };
        return;
      case 'down':
        // A Z press the meter refused waits out the move, then counts as
        // pressed the frame the hands come free.
        if (this.deferred) {
          if (windup || out) return;
          this.deferred = false;
          this.pressTick = tick;
          age = 0;
          pending = !this.pressUsed;
        }
        // Z while a move winds up takes it back for the guard; once the move
        // is out, Z cancels it into the guard.
        if (windup && pending && age === 0 && FIGHT.guardCancelWindup) windup();
        else if (out && pending && age === 0) { if (!out()) { this.deferred = true; return; } }
        else if (!free || this.busy) return;
        if (this.held) {
          // A fresh press parries from the frame it was pressed; one held on through something else only blocks.
          this.state = pending ? { kind: 'up', frame: age + 1, fresh: true } : { kind: 'up', frame: this.window + 1, fresh: false };
          this.pressUsed = true;
          this.raised();
        } else if (pending) {
          // Tapped and let go while the hands were busy: it parries as they come free, its window counted from the press.
          this.state = { kind: 'parry', frame: age + 1 };
          this.pressUsed = true;
          this.raised();
        }
        return;
    }
  }

  // Blows pass through for `frames` (the combo cap's burst).
  graceFor(frames: number): void { this.grace = Math.max(this.grace, frames); }

  // Whether a blow from `from` meets the guard: within the arc either side of the aim.
  front(from: THREE.Vector3): boolean {
    const me = this.game.player.position, aim = this.game.fight.aimDir();
    const dx = from.x - me.x, dz = from.z - me.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    return Math.acos(THREE.MathUtils.clamp((dx * aim.x + dz * aim.z) / d, -1, 1)) <= FIGHT.guardArc;
  }

  // An enemy's blow reaches the player. A dodge's first frames let it pass;
  // in front, a parry turns it back and a guard blocks it; otherwise it lands.
  take(s: Strike): { outcome: StrikeOutcome; dealt: number } {
    const g = this.game;
    const front = this.front(s.from);
    const frame = this.state.kind === 'up' || this.state.kind === 'parry' ? this.state.frame : this.dodge ?? 0;
    if (this.evading) {
      this.note('evaded', frame, s.by, front);
      this.evaded();
      return { outcome: 'evaded', dealt: 0 };
    }
    // A combo parry turns back a blow on a player in hitstun who tapped Z
    // for it, if a cancel started it or the player is in the air. No enemy
    // cancels, so against enemies only the air counts.
    const combo = FIGHT.comboParry && g.fight.stun > 0 && this.stunParry > 0 && (!!s.cancelled || !g.player.grounded);
    if (front && (this.parrying || combo)) {
      this.note('parried', frame, s.by, front, combo);
      if (combo) g.fight.unstun();
      this.parried(s);
      return { outcome: 'parried', dealt: 0 };
    }
    if (front && this.up) {
      const broke = this.blocked(s);
      this.note(broke ? 'broken' : 'blocked', frame, s.by, front);
      return { outcome: broke ? 'broken' : 'blocked', dealt: 0 };
    }
    // It lands: a guard caught from behind, or mid-whiff, comes down.
    if (this.state.kind === 'up' || this.state.kind === 'parry') this.state = { kind: 'down' };
    this.note('hit', frame, s.by, front);
    const dealt = s.pvp
      ? g.combat.hurtPlayer(s.damage, { from: s.from, kinetic: !s.pvp.melee, pvp: true, melee: s.pvp.melee, pierce: s.pvp.pierce, cutscene: s.pvp.cutscene })
      : g.combat.hurtPlayer(s.damage, { from: s.from, kinetic: true });
    // A cast's windup may take it on its armour; otherwise it holds the player for its frames.
    if (dealt > 0) { const armoured = g.fight.castStruck(s.heavy); if (!armoured && s.hitstun) g.fight.hitBy(s.hitstun, s.from); }
    return { outcome: 'hit', dealt };
  }

  private note(t: GuardLog['t'], frame: number, by: Enemy | null, front: boolean, combo = false): void {
    this.log.push({ t, tick: this.game.fight.tick, frame, meter: this.meter, by: by?.key ?? null, front, ...(combo ? { combo } : {}) });
    if (this.log.length > 64) this.log.shift();
  }

  // The tap met the blow: the attacker reels open, the parrier is free at once
  // and untouchable a moment, and their next hit on it opens a counter.
  // Another player, whose screen holds their body, is told to reel there.
  private parried(s: Strike): void {
    const g = this.game, me = g.player.position;
    this.state = { kind: 'down' };
    this.stunParry = 0;
    this.grace = FIGHT.parryGraceFrames;
    g.aura.gain(FIGHT.parryMeterGain, 'parry');
    const at = me.clone().add(new THREE.Vector3(0, 1.25, 0)).lerp(s.from.clone().setY(me.y + 1.25), 0.3);
    if (s.pvp) { g.net?.parried(s.pvp.hit); if (s.by) { this.counterOn = s.by; this.counterLeft = FIGHT.parryCounterFrames; } }
    else if (s.by) {
      const push = s.by.position.clone().sub(me).setY(0);
      s.by.parried(FIGHT.parryStunOnAttacker, push.lengthSq() > 1e-4 ? push.normalize().multiplyScalar(2.5) : push);
      this.counterOn = s.by;
      this.counterLeft = FIGHT.parryCounterFrames;
    }
    // A clean white flash and a ring across the line of the blow, a star where it was turned, and a held beat.
    const dir = s.from.clone().sub(me).setY(0).normalize();
    g.vfx.ring(at, PAPER, 0.1, 1.4, 0.28, dir, 1);
    g.vfx.ring(at, INK, 0.08, 0.9, 0.2, dir, 0.9);
    g.vfx.glint(at, 0.8, 0.3);
    g.vfx.burst(at, 8, 'spark', 4, PAPER, dir);
    g.vfx.flash(at, PAPER, 2, 0.18, 6);
    g.clock.hitStop(12 / FIGHT.hz);
    g.cam.kick({ fov: 4, pitch: 0.01 });
    g.audio.play('clash.won.round', { at });
    g.combat.number(at.clone().add(new THREE.Vector3(0, 0.3, 0)), 'Parry', '#f3eee4', false);
  }

  // A blow on the raised guard: no damage, a short blockstun and a push back,
  // and the meter fills. Full, the guard breaks. Returns whether it did.
  private blocked(s: Strike): boolean {
    const g = this.game, me = g.player.position;
    const stun = blockstunOf(s.damage);
    this.state = { kind: 'blockstun', left: stun };
    this.meter += s.damage * FIGHT.guardFillPerBlockedDamage;
    g.aura.gain(s.damage * FIGHT.meterGainGuarded, 'guarded');
    const away = me.clone().sub(s.from).setY(0);
    if (away.lengthSq() > 1e-4) away.normalize();
    g.player.shove(away.clone().multiplyScalar(Math.min(4.5, 1.5 + s.damage * 0.12)));
    g.player.moveLock = Math.max(g.player.moveLock, stun / FIGHT.hz);
    if (s.by) s.by.velocity.addScaledVector(away, -1.2);
    const at = me.clone().add(new THREE.Vector3(0, 1.2, 0)).addScaledVector(away, -0.4);
    g.vfx.burst(at, s.heavy ? 7 : 4, 'spark', s.heavy ? 3.5 : 2.5, PAPER, away.clone().negate());
    g.vfx.ring(at, PAPER, 0.05, s.heavy ? 0.7 : 0.45, 0.14, away, 0.9);
    g.clock.hitStop(Math.round(3 + s.damage * 0.3) / FIGHT.hz);
    g.cam.shake(s.heavy ? 0.12 : 0.06);
    g.audio.play('hit.guarded', { at });
    g.combat.quiet = 0;
    if (this.meter < FIGHT.guardMeterSize) return false;
    this.broken();
    return true;
  }

  // The meter is full: the guard breaks and the body is dizzy, open to anything.
  private broken(): void {
    const g = this.game, me = g.player.position;
    this.meter = 0;
    this.state = { kind: 'dizzy', left: FIGHT.guardBreakFrames };
    g.player.moveLock = Math.max(g.player.moveLock, FIGHT.guardBreakFrames / FIGHT.hz);
    g.fight.cancel();
    const at = me.clone().add(new THREE.Vector3(0, 1.3, 0));
    g.vfx.ring(at, PAPER, 0.2, 1.8, 0.35, UP, 1);
    g.vfx.ring(at, INK, 0.15, 1.3, 0.3, UP, 0.9);
    g.vfx.burst(at, 12, 'shard', 4.5, PAPER);
    g.renderer.impactFrame(2, new THREE.Color(PAPER), at);
    g.cam.shake(0.25);
    g.avatar.playOneShot('Hit_Head');
    g.audio.play('aura.collapse', { at, pitch: 1.2 });
    g.combat.number(at.clone().add(new THREE.Vector3(0, 0.5, 0)), 'Guard broken', '#f3eee4', false);
  }

  // The blow went through the dodge: a whoosh and a word.
  private evaded(): void {
    const g = this.game, me = g.player.position;
    g.audio.play('melee.whiff', { at: me, pitch: 0.9 });
    g.combat.number(me.clone().add(new THREE.Vector3(0, 1.8, 0)), 'Evaded', '#f3eee4', false);
  }

  private raised(): void { this.game.audio.play('cloth.turn', { gain: 0.8 }); }

  // Per rendered frame: how the guard looks. The body crosses its forearms,
  // the first-person hands come up, and a pale wedge on the ground shows the
  // front it covers, filled while it would parry. Dizzy, stars turn over the
  // head. Through the dodge's untouchable frames the body leaves pale
  // afterimages (in first person the fists go pale), and they stop as it ends.
  present(dt: number): void {
    const g = this.game, s = this.state, me = g.player.position;
    const raised = s.kind === 'up' || s.kind === 'blockstun' || s.kind === 'parry';
    const av = g.avatar;
    if (raised && av.stance === null) av.stance = 'hold';
    else if (!raised && av.stance === 'hold' && !g.aura.clash.active) av.stance = null;
    g.hands.guarding = raised;
    if (raised) {
      const aim = g.fight.aimDir();
      const yaw = Math.atan2(-aim.x, -aim.z);
      this.mark ??= g.vfx.mark({ kind: 'sector', radius: 1.25, arc: FIGHT.guardArc, inner: 0.3 }, PAPER, me, yaw, 0.55);
      this.mark.place(me.clone().setY(me.y + 0.03), yaw);
      this.mark.mat.uniforms.fill!.value = this.parrying ? 0.6 : 0;
    } else if (this.mark) { this.mark.cancel(); this.mark = null; }
    if (s.kind === 'dizzy' && (this.starT -= dt) <= 0) {
      this.starT = 0.07;
      stars(g, me.clone().add(new THREE.Vector3(0, 2.05, 0)), g.clock.time);
    }
    if (this.dodge !== null && this.dodge <= FIGHT.dodgeIFrames) {
      if (g.cam.isFirst) g.hands.flare(PAPER, 0.7);
      else if ((this.ghostT -= dt) <= 0) { this.ghostT = 0.04; g.vfx.afterimage(av.root, PAPER, 0.22, false); }
    } else this.ghostT = 0;
    guardUi.left.value = 1 - this.meter / FIGHT.guardMeterSize;
    if (guardUi.state.value !== s.kind) guardUi.state.value = s.kind;
  }
}

// Stars turning over a stunned head, as a panel draws one dizzy: a guard
// broken, or an attacker reeling from a parry.
export function stars(g: Game, over: THREE.Vector3, t: number): void {
  for (let i = 0; i < 2; i++) {
    const a = t * 7 + i * Math.PI;
    g.vfx.glint(over.clone().add(new THREE.Vector3(Math.cos(a) * 0.32, Math.sin(a * 2) * 0.04, Math.sin(a) * 0.32)), 0.22, 0.14);
  }
}

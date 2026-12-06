import * as THREE from 'three';
import { signal } from '@preact/signals';
import type { Game } from '../app/game';
import type { Enemy } from './enemies';
import { hasArea } from './field';
import { damageProp } from '../techniques/kits/shared';
import type { CueName } from '../audio/cues';
import { FIGHT, advantage, comboScale, stunOf, timing, type MoveDef, type MoveName, type Timing } from './rules';
import { Guard, stars, type StrikeOutcome } from './guard';
import { PlayerController } from '../player/controller';

// Bare hands, on the rules in src/combat/rules.ts (issue #114). R is the
// light: a short windup, and pressed again it chains jab, cross, hook, the
// next blow coming straight out of one that landed. X is the heavy, the aura
// strike, with a windup worth reacting to. A direction
// held toward the aim as R is pressed lunges the jab in; held away, the jab
// steps back out. Every blow hits a cone along the aim, whichever way the
// body is walking.
//
// The fight steps at a fixed FIGHT.hz. Its own moves never lock the player
// out: the feet keep walking through a blow, a dash or a Technique cast drops
// it at any frame, and a press made during one waits for it. The only
// lockout is hitstun, and only the one struck takes it: each hit stuns the
// body for the blow's frames, a combo's hits each deal less, and once a combo
// has dealt FIGHT.comboStunCap frames of stun the body bursts free.
//
// Z is the hand guard, and C's dash the dodge (src/combat/guard.ts). A blow
// waits for the guard and the dodge to give the hands back, Z in a blow's
// windup takes the blow back for the guard, and a parried attacker's next
// hits from this player open a counter combo.
//
// A Technique cast's windup shrugs off one light blow from an enemy
// (FIGHT.castArmorHits): it takes the damage and still comes out. A heavy
// blow, or one more, stops it.
//
// Cancels (issue #131): once the player's own move, a blow or a Technique
// cast, has had its first active frame, any other action takes over at once.
// R and X throw their blow, LMB and RMB cast, Z raises the guard, and a fresh
// direction out of the aura strike or a cast dashes that way. The move a
// cancel starts winds up in half its time. A press made in the move's own
// windup waits for its first active frame. A cancel costs aura meter
// (FIGHT.cancelCost on a hit, FIGHT.cancelOnWhiffCost on a whiff), a loan a
// hit soon after pays back. Too little meter and the cancel doesn't happen:
// the meter's bars flicker, and the press waits for the move to end. A
// parry cancels too, for the whiff's cost (FIGHT.parryCancel).

export const meleeUi = {
  // When an aura strike was refused for want of aura (Date.now()).
  denied: signal(0),
  // A cancel refused for want of aura meter: when (Date.now()), and what it needed.
  short: signal({ at: 0, cost: 0 }),
};

// Each blow's sound as it is thrown, and as it lands on a body (src/audio/cues.ts).
const SOUND: Record<MoveName, { swing: CueName; hit: CueName }> = {
  jab: { swing: 'melee.jab', hit: 'melee.jab.hit' },
  lungeJab: { swing: 'melee.jab', hit: 'melee.jab.hit' },
  backJab: { swing: 'melee.jab', hit: 'melee.jab.hit' },
  cross: { swing: 'melee.cross', hit: 'melee.cross.hit' },
  hook: { swing: 'melee.hook', hit: 'melee.hook.hit' },
  strike: { swing: 'melee.gather', hit: 'melee.strike' },
};

// `cancelled`: a cancel started it, or it came out of a cancel's dash (FIGHT.cancelChainFrames).
interface Blow { def: MoveDef; tm: Timing; frame: number; dir: THREE.Vector3; hit: Set<Enemy>; landed: boolean; drew: boolean; sparkT: number; blocked: boolean; cancelled: boolean }
// One line per body a blow hit, or one with no target when it hit nothing.
// `frame` is the blow's frame it connected on, `scale` the combo's share,
// `stun` the hitstun it dealt, `adv` the frames the attacker is ahead after it.
// `counter` marks a hit of a counter combo after a parry.
// `guard` is what the body's own hands made of it (issue #132), when they did.
export interface BlowLog { blow: MoveName; target: string | null; amount: number; aura: number; t: number; tick: number; frame: number; scale: number; stun: number; hits: number; burst: boolean; adv: number | null; counter: boolean; guard?: StrikeOutcome }
// A press waiting for the hands, and the move it chose when made. One made
// in the freeze of a blow of this player's landing (`waits`) keeps until
// that blow is over, however long it runs.
// One made in the windup of this player's own move (`windup`, the blow or
// the cast) keeps until that move's first active frame. One whose cancel
// the meter refused (`after`) keeps until that move, or that parry, ends.
interface Press { kind: 'light' | 'heavy'; held: 'toward' | 'away' | null; left: number; waits: Blow | null; windup: object | null; after: object | null }

// A cancel, for the checks: the move it ended and on which frame, what it
// went into, whether the move had connected, what it cost, and the windup
// share of the move it started. A refusal is one the meter could not pay.
export interface CancelLog { tick: number; from: string; frame: number; into: CancelInto; connected: boolean; cost: number; windup: number }
export interface RefusalLog { tick: number; from: string; into: CancelInto; cost: number; meter: number }
export type CancelInto = 'light' | 'heavy' | 'cast' | 'guard' | 'dash';
// What a cancel came to: none (no move of the player's), a windup dropped
// for a cast, a cancel, the meter short of its cost, or wait for the first
// active frame.
export type CancelResult = 'none' | 'drop' | 'cancel' | 'short' | 'wait';
// The player's own move, as the cancel rules see it.
interface Own { from: string; frame: number; active: boolean; connected: boolean; light: boolean; windup: object | null }

const INK = 0x17110c;
const DIRS = ['forward', 'back', 'left', 'right'] as const;
const UP = new THREE.Vector3(0, 1, 0);
export const STEP = 1 / FIGHT.hz;

export class Fight {
  private blow: Blow | null = null;
  // The chain's next blow, and how many frames the chain stays open.
  private step = 0;
  private chainLeft = 0;
  private queued: Press | null = null;
  private wasDashing = false;
  private acc = 0;
  // The cast whose windup has taken blows, and how many.
  private armour: { cast: object | null; hits: number } = { cast: null, hits: 0 };
  // Combat frames since the game began.
  tick = 0;
  // The aim a blow in flight was thrown along.
  private blowFacing: number | null = null;
  readonly guard: Guard;
  // Every blow thrown and what it hit, for the checks and the dummy's card.
  readonly log: BlowLog[] = [];
  thrown = 0;
  // Every cancel, and a cancel's cost still waiting to be paid back by a hit.
  readonly cancels: CancelLog[] = [];
  readonly refusals: RefusalLog[] = [];
  loan: { amount: number; left: number } | null = null;
  // Frames after a cancel in which a blow begun still counts as cancel-started.
  private cancelChain = 0;
  // Fight frames since a direction key was last pressed.
  private stepAge = 99;
  // The cancel's dash in flight: frames left, for its afterimages.
  private dashLeft = 0;
  private ghostT = 0;
  private wordAt = -1;

  constructor(private game: Game) { this.guard = new Guard(game); }

  get busy(): boolean { return this.blow !== null; }
  // Where the body faces: along a blow in flight, or along the aim while the guard is raised.
  get facing(): number | null {
    if (this.blowFacing !== null) return this.blowFacing;
    if (this.guard.state.kind === 'down' || this.guard.state.kind === 'dizzy') return null;
    const d = this.aimDir();
    return Math.atan2(-d.x, -d.z);
  }
  get current(): { name: MoveName; frame: number; landed: boolean; startup: number } | null { return this.blow && { name: this.blow.def.name, frame: this.blow.frame, landed: this.blow.landed, startup: this.blow.tm.startup }; }
  get nextBlow(): MoveName { return FIGHT.chain[this.chainLeft > 0 || this.blow ? this.step : 0]!; }

  // What the aura strike would cost now, as a share of what the meter shows, and whether there is that much.
  get strikeCost(): number { return this.game.aura.field.open ? FIGHT.aura.open : FIGHT.aura.cost; }
  get canStrike(): boolean { return this.game.aura.field.canDraw(this.strikeCost); }

  reset(): void {
    this.cancel();
    this.step = 0;
    this.chainLeft = 0;
    this.queued = null;
    this.loan = null;
    this.cancelChain = 0;
    this.dashLeft = 0;
    this.stun = this.reel = 0;
    this.combo.hits = this.combo.stun = 0;
    this.guard.reset();
  }

  // Drops the blow in flight. The aura of a strike not yet landed is not spent.
  cancel(): void {
    const b = this.blow;
    if (!b) return;
    this.blow = null;
    this.blowFacing = null;
    this.step = 0;
    this.chainLeft = 0;
    if (this.game.techniques.casting) return;
    this.game.hands.stop();
    this.game.avatar.release(b.def.gesture);
  }

  // A blow taken before this player's own comes out knocks it aside.
  struck(): void { if (this.blow && !this.blow.landed) this.cancel(); }

  // An enemy's blow landed on this player (`heavy`: a slam, not a jab). In a
  // Technique cast's windup the first light blow is taken on the armour and
  // the cast comes out; a heavy one, or one more, stops it.
  // True when the armour took it.
  castStruck(heavy: boolean): boolean {
    const g = this.game, c = g.techniques.current;
    if (!c || c.fired) return false;
    if (this.armour.cast !== c) this.armour = { cast: c, hits: 0 };
    if (!heavy && this.armour.hits < FIGHT.castArmorHits) {
      this.armour.hits++;
      // The armour shows as a glint on the chest: the blow went in and the hands kept going.
      g.vfx.glint(g.player.position.clone().add(new THREE.Vector3(0, 1.3, 0)), 0.45, 0.2);
      return true;
    }
    g.techniques.interrupt();
    return false;
  }

  // The player held by the other side's hands (issue #132): `stun`, the
  // frames of hitstun left from an enemy's blow, and `reel`, the frames left
  // reeling from a blow an enemy parried. Either holds every action, as
  // hitstun and a parry hold an enemy. `combo` is the run of hits it is in,
  // toward the same cap.
  stun = 0;
  reel = 0;
  readonly combo = { hits: 0, stun: 0 };
  private starT = 0;
  get stunned(): boolean { return this.stun > 0 || this.reel > 0; }

  // An enemy's blow landed on the player (src/combat/guard.ts): it holds them
  // for `frames`, dropping whatever their hands were doing. Once a combo has
  // dealt FIGHT.comboStunCap frames of stun the player bursts free instead:
  // pushed out, and blows pass through for FIGHT.burstFrames.
  hitBy(frames: number, from: THREE.Vector3): void {
    const g = this.game, me = g.player.position;
    if (this.combo.stun >= FIGHT.comboStunCap) {
      this.combo.hits = this.combo.stun = 0;
      this.stun = 0;
      this.guard.graceFor(FIGHT.burstFrames);
      const away = me.clone().sub(from).setY(0);
      if (away.lengthSq() < 1e-4) away.copy(this.aimDir()).negate();
      g.player.shove(away.normalize().multiplyScalar(FIGHT.burstKnock));
      const at = me.clone().add(new THREE.Vector3(0, 1.1, 0));
      g.vfx.ring(at, 0xf3eee4, 0.3, 2.2, 0.35, UP, 0.9);
      g.vfx.ring(at, INK, 0.2, 1.6, 0.25, UP, 0.8);
      return;
    }
    this.stun = Math.max(this.stun, frames);
    this.combo.hits++;
    this.combo.stun += frames;
    this.queued = null;
    this.cancel();
    this.guard.hit();
    g.player.moveLock = Math.max(g.player.moveLock, frames / FIGHT.hz);
  }

  // A combo parry turned the next blow back (src/combat/guard.ts): the
  // hitstun is over, and the feet are the player's again.
  unstun(): void {
    this.stun = 0;
    this.combo.hits = this.combo.stun = 0;
    this.game.player.moveLock = 0;
  }

  // An enemy parried the player's blow (src/combat/defence.ts), or another
  // player did online: the blow ends and the player reels, open, for
  // FIGHT.parryStunOnAttacker frames, stars turning over the head.
  parriedBy(_by: Enemy | null): void {
    const g = this.game;
    this.cancel();
    this.queued = null;
    if (g.techniques.casting) g.techniques.interrupt();
    this.reel = FIGHT.parryStunOnAttacker;
    this.starT = 0;
    g.player.moveLock = Math.max(g.player.moveLock, this.reel / FIGHT.hz);
    g.avatar.playOneShot('Hit_Head');
  }

  // The player's move as `e` sees it coming (src/combat/defence.ts): a blow
  // whose cone, a little long, reaches the body, or a cast winding up with the
  // body in front within its reach. Null when nothing is coming at it.
  // `cancelled` marks a blow a cancel started, which a combo parry can turn back.
  threatTo(e: Enemy): { id: object; since: number; impact: number; heavy: boolean; cancelled: boolean } | null {
    const b = this.blow;
    if (b) {
      if (b.frame >= b.tm.startup + b.tm.active || !this.inCone(e, b.def, b.dir, 0.8)) return null;
      return { id: b, since: this.tick - b.frame, impact: this.tick + Math.max(0, b.tm.startup - b.frame), heavy: b.def.kind === 'heavy', cancelled: b.cancelled };
    }
    const c = this.game.techniques.current, me = this.game.player.position;
    if (!c || c.fired || c.held) return null;
    const to = e.position.clone().sub(me).setY(0), d = to.length();
    if (d > 9 || (d > 0.5 && to.normalize().dot(this.aimDir()) < 0.5)) return null;
    return { id: c, since: this.tick - Math.round(c.t * FIGHT.hz), impact: this.tick + Math.max(0, Math.round((c.impactAt - c.t) * FIGHT.hz)), heavy: true, cancelled: false };
  }

  // Whether the hands are free for a blow, but for the player's own move,
  // which a cancel can end.
  private free(): boolean {
    const g = this.game;
    return !g.cutscenes.active && !g.techniques.signing && !g.aura.pushing && !g.aura.clash.active && !g.net?.downed && !this.stunned;
  }

  // The player's own move: the blow in flight, or a Technique cast. A held
  // cast is a stance its key ends, not a move to cancel.
  private own(): Own | null {
    const b = this.blow, t = this.game.techniques, c = t.current;
    if (b) return { from: b.def.name, frame: b.frame, active: b.frame >= b.tm.startup, connected: b.hit.size > 0 || b.blocked, light: b.def.kind === 'light', windup: b.frame < b.tm.startup ? b : null };
    if (c && !(c.fired && c.held)) return { from: 'cast', frame: Math.round(c.t * FIGHT.hz), active: c.fired, connected: t.connected, light: false, windup: c.fired ? null : c };
    return null;
  }

  // The move a press made now would wait for: the player's own one still winding up.
  private windupNow(): object | null { return this.own()?.windup ?? null; }
  // The player's own move, a blow or a cast, as a press whose cancel was refused waits for it to end.
  get moveNow(): object | null { return this.own() ? this.blow ?? this.game.techniques.current : null; }

  // Ends the player's own move for `into` (issue #131). Past its first
  // active frame it is a cancel: it pays its cost from the aura meter (a
  // loan a hit within FIGHT.cancelLoanFrames pays back), shows, and is
  // logged. A blow still winding up is only dropped for a cast, as any
  // windup is (a cast never waits on the hands); anything else waits.
  cancelInto(into: CancelInto): CancelResult {
    const g = this.game, o = this.own();
    if (!o) return 'none';
    if (!o.active) {
      if (into !== 'cast' || !this.blow) return 'wait';
      this.cancel();
      return 'drop';
    }
    const cost = o.connected ? FIGHT.cancelCost : FIGHT.cancelOnWhiffCost;
    if (!g.aura.spend(cost, 'cancel')) { this.refuse(o.from, into, cost); return 'short'; }
    if (cost > 0 && FIGHT.cancelRefundOnHit) this.loan = { amount: cost, left: FIGHT.cancelLoanFrames };
    if (this.blow) this.cancel(); else g.techniques.interrupt();
    this.logCancel({ tick: this.tick, from: o.from, frame: o.frame, into, connected: o.connected, cost, windup: into === 'guard' || into === 'dash' ? 1 : FIGHT.cancelWindup });
    this.cancelChain = FIGHT.cancelChainFrames;
    this.showCancel(into);
    return 'cancel';
  }

  // A parry, in its window or its lag, cancels for the whiff's cost
  // (FIGHT.parryCancel): `into` the guard again (a fresh tap), a blow, a
  // cast or the dodge. The parry ends here; the caller starts what it went
  // into. With too little meter the bars flicker and it plays out as before.
  // A parry has no hit to pay a loan back with, so none is lent.
  parryCancel(into: CancelInto): boolean {
    const g = this.game, s = this.guard.state;
    if (!FIGHT.parryCancel || s.kind !== 'parry' || this.stunned) return false;
    const cost = FIGHT.cancelOnWhiffCost;
    if (!g.aura.spend(cost, 'cancel')) { this.refuse('parry', into, cost); return false; }
    this.guard.state = { kind: 'down' };
    this.logCancel({ tick: this.tick, from: 'parry', frame: s.frame, into, connected: false, cost, windup: 1 });
    this.showCancel(into);
    return true;
  }

  private logCancel(c: CancelLog): void {
    this.cancels.push(c);
    if (this.cancels.length > 64) this.cancels.shift();
  }

  // Too little meter for a cancel: nothing snaps off. The meter's bars dim
  // and flicker once, with a soft dull note, and the press waits.
  private refuse(from: string, into: CancelInto, cost: number): void {
    const g = this.game;
    this.refusals.push({ tick: this.tick, from, into, cost, meter: g.aura.meter });
    if (this.refusals.length > 64) this.refusals.shift();
    meleeUi.short.value = { at: Date.now(), cost };
    g.audio.play('aura.denied', { gain: 0.35, pitch: 1.3 });
  }

  // A hit of the player's landed (src/combat/combat.ts): it pays back a cancel's loan.
  landed(): void {
    if (!this.loan) return;
    this.game.aura.refund(this.loan.amount);
    this.loan = null;
  }

  // A cancel shows as the move snapping off: a ring of the aura at the waist
  // and the word, small; the hands flare in first person. A dash shows
  // itself (see `present`).
  private showCancel(into: CancelInto): void {
    const g = this.game, me = g.player.position, color = g.aura.colorOf(null);
    g.vfx.ring(me.clone().setY(me.y + 1.0), color, 0.25, 0.95, 0.16, UP, 0.85);
    g.vfx.ring(me.clone().setY(me.y + 1.0), INK, 0.2, 0.7, 0.12, UP, 0.7);
    if (g.cam.isFirst) g.hands.flare(color, 0.8);
    g.audio.play('cloth.turn', { pitch: 1.35 });
    if (into !== 'dash' && g.clock.time - this.wordAt > 0.6) {
      this.wordAt = g.clock.time;
      g.combat.number(me.clone().add(new THREE.Vector3(0, 1.9, 0)), 'Cancel', '#d8d2c6', false);
    }
  }

  // A fresh direction out of the aura strike or a cast, past its first
  // active frame: the move ends and the feet dash that way, FIGHT.cancelDash
  // times the walk for FIGHT.cancelDashFrames. Lights are left out, as in
  // Fluid: they chain on hit, and the feet walk through them anyway.
  private dashCancel(): void {
    const g = this.game, o = this.own(), wish = g.player.wish;
    if (!o || !o.active || o.light || this.queued || wish.lengthSq() < 0.01) return;
    const r = this.cancelInto('dash');
    // Refused or not, this press is spent: the feet walk on through the move.
    if (r === 'cancel' || r === 'short') this.stepAge = 99;
    if (r !== 'cancel') return;
    const dir = wish.clone().setY(0).normalize();
    g.player.cancelDash(dir, FIGHT.cancelDash * PlayerController.WALK, FIGHT.cancelDashFrames / FIGHT.hz);
    this.dashLeft = FIGHT.cancelDashFrames;
    this.ghostT = 0;
    const me = g.player.position;
    g.vfx.trail([me.clone().setY(me.y + 0.1).addScaledVector(dir, -0.4), me.clone().setY(me.y + 0.1).addScaledVector(dir, 0.5), me.clone().setY(me.y + 0.1).addScaledVector(dir, 1.3)], INK, 0.3, 0.18);
    g.cam.kick({ fov: 5 });
    g.audio.play('dash', { gain: 0.65, pitch: 1.15 });
  }

  // Per rendered frame: presses are read here, and the fight steps as many
  // fixed frames as the clock has run (none through a hit-stop).
  update(dt: number): void {
    const g = this.game, inp = g.input;
    // C in a parry cancels it into the dodge, for the whiff's cost.
    if (inp.enabled && !g.cutscenes.active && inp.hit('dash') && g.player.dashTimer <= 0 && g.player.dashCooldown <= 0 && this.guard.state.kind === 'parry' && this.parryCancel('dash')) g.player.dodge();
    // A Technique cast takes the hands; so does a dash.
    if (this.blow && g.techniques.casting) this.cancel();
    const dashing = g.player.dashTimer > 0;
    if (dashing && !this.wasDashing) { this.cancel(); this.guard.dodged(); }
    this.wasDashing = dashing;
    const live = inp.enabled && !g.cutscenes.active;
    this.guard.input(live && inp.hit('guard'), live && inp.isDown('guard'), this.tick + 1);
    if (live) {
      // The freeze of a blow of this player's that just landed.
      const waits = g.clock.frozen && this.blow && this.blow.hit.size > 0 ? this.blow : null;
      const windup = this.windupNow();
      if (inp.hit('punch')) this.queued = { kind: 'light', held: this.held(), left: FIGHT.bufferFrames, waits, windup, after: null };
      if (inp.hit('strike')) {
        if (this.canStrike) this.queued = { kind: 'heavy', held: this.held(), left: FIGHT.bufferFrames, waits, windup, after: null };
        else this.deny();
      }
      if (DIRS.some((d) => inp.hit(d))) this.stepAge = 0;
    }
    this.acc = Math.min(this.acc + dt, STEP * 4);
    while (this.acc >= STEP - 1e-6) { this.acc -= STEP; this.frame(); }
    if (this.blow) this.flare();
    this.present(g.clock.raw);
    // The guard has the feet's pace and the dash for the next frame.
    g.player.canDash = this.guard.canDash && !this.stunned;
    g.player.guardScale = this.guard.up ? FIGHT.guardWalk : 1;
    this.guard.present(g.clock.raw);
  }

  // One fixed frame: every body's hitstun counts down, a waiting press
  // tries to start, and the blow in flight runs its frame.
  private frame(): void {
    const g = this.game, t = g.techniques;
    this.tick++;
    for (const e of g.targets()) e.fightFrame();
    if (!this.blow && this.chainLeft > 0) this.chainLeft--;
    if (this.loan && --this.loan.left <= 0) this.loan = null;
    if (this.cancelChain > 0) this.cancelChain--;
    if (this.dashLeft > 0) this.dashLeft--;
    if (this.reel > 0) this.reel--;
    if (this.stun > 0) {
      // A combo parry's tap, or the whiff lag of one that ran out, before the stun counts down.
      this.stun += this.guard.stunFrame(this.tick);
      g.player.moveLock = Math.max(g.player.moveLock, this.stun / FIGHT.hz);
      if (--this.stun === 0) this.guard.stunOver();
    } else if (this.combo.hits) this.combo.hits = this.combo.stun = 0;
    // Back on the feet and out of hitstun, the parry's window is the usual one.
    if (this.guard.launched && this.stun === 0 && g.player.grounded && this.guard.state.kind !== 'parry' && !(this.guard.state.kind === 'up' && this.guard.state.fresh)) this.guard.launched = false;
    const o = this.own();
    // Z in a windup takes the move back; Z once it is out cancels it.
    const windup = o && !o.active ? () => { if (this.blow) this.cancel(); else t.interrupt(); } : null;
    const out = o && o.active ? () => this.cancelInto('guard') === 'cancel' : null;
    this.guard.frame(this.tick, this.free() && !o && !t.casting, windup, out);
    const q = this.queued;
    if (q) {
      if (q.waits && q.waits !== this.blow) q.waits = null;
      if (q.windup && q.windup !== this.windupNow()) q.windup = null;
      if (q.after && q.after !== this.moveNow && q.after !== this.guard.state) q.after = null;
      // A press made in a parry cancels it, for the whiff's cost; refused, it waits for the parry to end.
      const parry = this.guard.state;
      if (parry.kind === 'parry' && !q.after && !this.parryCancel(q.kind)) q.after = parry;
      if (this.tryStart(q)) this.queued = null;
      // A press made in a parry, or refused for want of meter, waits however long that runs.
      else if (!q.waits && !q.windup && !q.after && this.guard.state.kind !== 'parry' && --q.left <= 0) this.queued = null;
    }
    if (this.stepAge < 99) { if (this.stepAge <= FIGHT.bufferFrames) this.dashCancel(); this.stepAge++; }
    if (this.blow) this.advance(this.blow);
  }

  // The direction held as a button is pressed, against the aim.
  private held(): Press['held'] {
    const wish = this.game.player.wish;
    if (wish.lengthSq() < 0.01) return null;
    const c = wish.clone().setY(0).normalize().dot(this.aimDir());
    return c >= FIGHT.variantCos ? 'toward' : c <= -FIGHT.variantCos ? 'away' : null;
  }

  // Not enough aura: the fist stays empty, the meter shudders, and a dull note.
  private deny(): void {
    this.game.audio.play('aura.denied');
    meleeUi.denied.value = Date.now();
  }

  private tryStart(p: Press): boolean {
    if (!this.free() || this.guard.busy) return false;
    const b = this.blow, o = this.own();
    // A held cast is the hands' until its key is let go.
    if (!o && this.game.techniques.casting) return false;
    let windup = 1;
    if (o) {
      // Refused for want of meter: it waits for the move to end.
      if (!o.active || p.after) return false;
      if (p.kind === 'heavy' && !this.canStrike) { this.deny(); return true; }
      // A move's own button waits for it unless it connected; a light that
      // landed goes straight into the chain's next blow, free.
      const mine = b !== null && (p.kind === 'light') === (b.def.kind === 'light');
      if (mine && !o.connected) return false;
      if (mine && p.kind === 'light' && FIGHT.chainOnHit) this.end(b);
      else {
        const r = this.cancelInto(p.kind);
        if (r === 'short') { p.after = this.moveNow; return false; }
        if (r !== 'cancel') return false;
        windup = FIGHT.cancelWindup;
      }
    }
    if (this.blow) return false;
    if (p.kind === 'heavy') {
      if (!this.canStrike) { this.deny(); return true; }
      this.begin(FIGHT.moves.strike, windup);
      this.step = 0;
      return true;
    }
    const i = this.chainLeft > 0 ? this.step : 0;
    // A variant takes the chain's first place: the press after it is the cross.
    const variant = p.held ? FIGHT.variants[p.held] : null;
    this.begin(FIGHT.moves[variant ?? FIGHT.chain[i]!], windup);
    this.step = variant ? 1 : (i + 1) % FIGHT.chain.length;
    return true;
  }

  // `windup` is the share of its windup the blow runs: FIGHT.cancelWindup when a cancel started it.
  private begin(def: MoveDef, windup = 1): void {
    const g = this.game;
    const dir = this.aimDir(), tm = timing(def, windup);
    this.blowFacing = Math.atan2(-dir.x, -dir.z);
    this.blow = { def, tm, frame: 0, dir, hit: new Set(), landed: false, drew: false, sparkT: 0, blocked: false, cancelled: windup < 1 || this.cancelChain > 0 };
    this.chainLeft = 0;
    this.thrown++;
    // The feet carry the blow: in through its active frames, or back out through its recovery.
    if (def.stepIn === 'active') g.player.lunge(dir.clone().multiplyScalar(def.step), (tm.startup - 1 + tm.active) * STEP);
    g.hands.play(def.gesture, 1, () => undefined, (k) => g.cam.kick(k), false);
    g.avatar.perform(def.gesture, 1);
    g.net?.blow(def.wire, dir);
    g.audio.play(SOUND[def.name].swing, { pitch: 0.97 + Math.random() * 0.06 });
    if (def.weight === 'aura') {
      // The fist lights: a star on it and the aura's light round it, until the blow.
      const at = tm.startup * STEP;
      g.vfx.glint(this.fist(def.hand), 0.45, at + 0.05, () => this.fist(def.hand));
      g.vfx.flash(this.fist(def.hand), g.aura.colorOf(null), 1.6, at, 3.5);
      for (const e of g.encounters.enemies) if (e.position.distanceTo(g.player.position) < 4.5) e.threatened();
    }
  }

  private advance(b: Blow): void {
    const g = this.game, tm = b.tm;
    b.frame++;
    const f = b.frame;
    if (b.def.stepIn === 'recovery' && f === tm.startup + tm.active + 1) g.player.lunge(b.dir.clone().multiplyScalar(b.def.step), tm.recovery * STEP);
    if (f >= tm.startup && f < tm.startup + tm.active) {
      if (!b.landed) this.open(b);
      this.strikeFrame(b, f);
      if (this.blow !== b) return;
    }
    if (f === tm.startup + tm.active - 1 && b.hit.size === 0) this.whiff(b);
    if (f >= tm.total) this.end(b);
  }

  private end(b: Blow): void {
    this.blow = null;
    this.blowFacing = null;
    if (b.def.kind === 'light') this.chainLeft = FIGHT.chainFrames;
  }

  // The first active frame: the strike takes its aura (if the aura went
  // elsewhere in the meantime it lands as a plain heavy blow), the fist's
  // ink smear is drawn, and loose props in front of it are knocked away.
  private open(b: Blow): void {
    const g = this.game, def = b.def, me = g.player.position;
    b.landed = true;
    b.drew = def.weight === 'aura' && g.aura.field.canDraw(this.strikeCost);
    if (b.drew) g.aura.field.draw(this.strikeCost);
    const shoulder = me.clone().add(new THREE.Vector3(0, 1.4, 0)).addScaledVector(new THREE.Vector3(-b.dir.z, 0, b.dir.x), def.hand === 'r' ? 0.2 : -0.2);
    const far = shoulder.clone().addScaledVector(b.dir, def.reach + FIGHT.body + 0.3).setY(shoulder.y - 0.1);
    const side = new THREE.Vector3(-b.dir.z, 0, b.dir.x);
    g.vfx.trail(def.name === 'hook' ? [shoulder.clone().addScaledVector(side, 0.4), shoulder.clone().lerp(far, 0.6).addScaledVector(side, 0.15), far] : [shoulder, shoulder.clone().lerp(far, 0.5), far], b.drew ? g.aura.colorOf(null) : INK, def.weight === 'light' ? 0.22 : 0.34, 0.14);
    this.shoveProps(b);
  }

  // Each active frame: every body in the cone not yet hit by this blow takes it.
  private strikeFrame(b: Blow, f: number): void {
    const g = this.game;
    for (const e of g.targets()) {
      if (b.hit.has(e) || !this.inCone(e, b.def, b.dir) || g.aura.clash.involves(e)) continue;
      b.hit.add(e);
      // The body's own hands have their say first (issue #132): a dodge, a parry or a guard.
      const out = e.defence?.take(b.def.damage, g.player.position, e.center().lerp(this.fist(b.def.hand), 0.35), b.def.kind === 'heavy', b.cancelled) ?? null;
      if (out) { this.guarded(b, e, f, out); if (this.blow !== b) return; continue; }
      this.connect(b, e, f);
      if (this.blow !== b) return;
    }
  }

  // A blow the body dodged, parried or guarded: it counts as connected for
  // the chain and the cancels if it met the guard, and a blocked blow fills
  // the attacker's meter. A parry has already ended it (parriedBy).
  private guarded(b: Blow, e: Enemy, f: number, out: StrikeOutcome): void {
    const g = this.game;
    if (out === 'blocked' || out === 'broken') {
      b.blocked = true;
      g.aura.gain(b.def.damage * FIGHT.meterGainBlocked, 'blocked');
      g.player.shove(b.dir.clone().multiplyScalar(-1.2));
    }
    const line: BlowLog = { blow: b.def.name, target: e.key, amount: 0, aura: 0, t: g.clock.time, tick: this.tick, frame: f, scale: 1, stun: 0, hits: e.combo.hits, burst: false, adv: null, counter: false, guard: out };
    this.log.push(line);
    if (this.log.length > 64) this.log.shift();
  }

  private connect(b: Blow, e: Enemy, f: number): void {
    const g = this.game, def = b.def, me = g.player.position;
    const layer = b.drew && g.aura.field.open && !hasArea(g.aura.field.radius) ? g.aura.field.density : 0;
    const color = g.aura.colorOf(null);
    // A parried attacker: the hit that opens the counter, and every hit of the combo it opens, lands harder.
    const gd = this.guard;
    const opener = gd.counterLeft > 0 && gd.counterOn === e;
    const counter = gd.counterOn === e && (opener || e.state === 'hitstun');
    if (opener) gd.counterLeft = 0;
    const scale = counter ? FIGHT.parryPunishDamage : comboScale(e.combo.hits);
    const burst = e.combo.stun >= FIGHT.comboStunCap;
    // A light blow does not stop a committed wind-up, nor the first in a cast's windup (its armour).
    const armoured = def.kind === 'light' && (e.committedWindup || e.castArmour());
    const stun = burst || armoured ? 0 : stunOf(def);
    const amount = def.damage * scale * (1 + FIGHT.aura.layer * layer);
    const fist = this.fist(def.hand);
    const contact = e.center().lerp(fist, 0.35);
    const hits = e.combo.hits;
    const dealt = g.combat.hitEnemy(e, amount, {
      from: me, knock: burst ? 0 : def.knock * (opener ? FIGHT.parryPunishKnockback : 1), lift: def.lift, kind: 'kinetic', melee: def.weight, stop: def.hitstop * STEP, hitstun: stun,
      heavy: b.drew, pierce: b.drew, poise: b.drew ? FIGHT.aura.poise : 0, word: b.drew ? 'DON' : undefined, color: b.drew ? color : undefined,
      sound: b.drew ? undefined : SOUND[def.name].hit,
    });
    if (burst) this.burstFree(e); else e.comboHit(dealt, stun);
    if (b.drew && e.alive && e.def.ai !== 'rival') e.guardBroken = Math.max(e.guardBroken, FIGHT.aura.guard);
    g.vfx.burst(contact, def.weight === 'light' ? 4 : 8, 'spark', def.weight === 'light' ? 2.5 : 4, b.drew ? color : 0xfff0d0, b.dir);
    // The blow's star where it lands, as a panel inks a contact.
    if (!b.drew) g.vfx.ring(contact, 0xffffff, 0.05, def.weight === 'light' ? 0.45 : 0.8, def.weight === 'light' ? 0.1 : 0.16, b.dir, 1);
    if (def.weight === 'heavy') g.cam.shake(0.16);
    if (b.drew) this.auraBurst(b, e, fist, color);
    if (opener) g.combat.number(e.center().add(new THREE.Vector3(0, 0.7, 0)), 'Counter', '#f3eee4', false);
    this.record(b, e, dealt, f, scale, stun, hits, burst, counter);
  }

  // The combo's stun is spent: the body throws the blows off and is out.
  private burstFree(e: Enemy): void {
    const g = this.game;
    const away = e.position.clone().sub(g.player.position).setY(0);
    if (away.lengthSq() < 1e-4) away.copy(this.aimDir());
    e.burst(away.normalize().multiplyScalar(FIGHT.burstKnock));
    const at = e.center();
    g.vfx.ring(at, 0xf3eee4, 0.3, 2.2, 0.35, UP, 0.9);
    g.vfx.ring(at, INK, 0.2, 1.6, 0.25, UP, 0.8);
    g.cam.shake(0.12);
  }

  private whiff(b: Blow): void {
    const g = this.game;
    if (b.drew) this.auraBurst(b, null, this.fist(b.def.hand), g.aura.colorOf(null));
    else g.audio.play('melee.whiff', { pitch: b.def.weight === 'heavy' ? 0.85 : 1 });
    this.record(b, null, 0, b.frame, 1, 0, 0, false, false);
  }

  private record(b: Blow, e: Enemy | null, amount: number, frame: number, scale: number, stun: number, hits: number, burst: boolean, counter: boolean): void {
    const g = this.game;
    const line: BlowLog = {
      blow: b.def.name, target: e?.key ?? null, amount, aura: b.drew ? this.strikeCost : 0, t: g.clock.time, tick: this.tick,
      frame, scale, stun, hits, burst, adv: e && !burst ? advantage(b.def, frame, stun) : null, counter,
    };
    this.log.push(line);
    if (this.log.length > 64) this.log.shift();
    g.yard.observe(line, e, b.tm);
  }

  // Per rendered frame: the cancel's dash trails afterimages in the aura's
  // colour while it runs (the dodge's are pale), and in first person the fists flare.
  private present(dt: number): void {
    const g = this.game;
    // Reeling from a parry: stars turn over the head.
    if (this.reel > 0 && (this.starT -= dt) <= 0) { this.starT = 0.07; stars(g, g.player.position.clone().add(new THREE.Vector3(0, 2.05, 0)), g.clock.time); }
    if (this.dashLeft <= 0) return;
    const color = g.aura.colorOf(null);
    if (g.cam.isFirst) g.hands.flare(color, 0.6);
    else if ((this.ghostT -= dt) <= 0) { this.ghostT = 0.035; g.vfx.afterimage(g.avatar.root, color, 0.24, false); }
  }

  // Each frame of a blow, for the eye: an aura strike's fist fills with the
  // colour in first person, and sparks of it leave the fist for everyone else.
  private flare(): void {
    const b = this.blow!, g = this.game;
    if (b.def.weight !== 'aura') return;
    const color = g.aura.colorOf(null);
    if (b.landed) { if (b.frame < b.tm.startup + 7) g.hands.flare(color, 1); return; }
    const u = Math.min(1, b.frame / b.tm.startup);
    g.hands.flare(color, 0.3 + 0.7 * u);
    if ((b.sparkT -= g.clock.dt) <= 0) {
      b.sparkT = 0.12;
      const at = this.fist('r');
      g.vfx.ring(at, color, 0.28 - 0.12 * u, 0.06, 0.12, b.dir, 0.8);
      g.vfx.burst(at, 1, 'spark', 0.3, color);
    }
  }

  // The aura leaves the fist: a ring standing across the blow's line where it
  // lands, one on the ground under it, an inked frame, and the sound.
  private auraBurst(b: Blow, target: Enemy | null, fist: THREE.Vector3, color: number): void {
    const g = this.game;
    const at = target ? target.center().lerp(fist, 0.3) : fist.clone().addScaledVector(b.dir, 0.6);
    g.vfx.ring(at, color, 0.15, target ? 1.9 : 1.2, 0.32, b.dir, 1);
    g.vfx.ring(at, 0xffffff, 0.1, target ? 1.1 : 0.7, 0.2, b.dir, 0.9);
    const feet = (target ? target.position : g.player.position.clone().addScaledVector(b.dir, 1.4)).clone().setY((target ?? g.player).position.y + 0.07);
    g.vfx.ring(feet, color, 0.3, target ? 2.8 : 1.6, 0.5, UP, 0.7);
    g.vfx.burst(at, 10, 'spark', 5, color, b.dir);
    g.vfx.flash(at, color, 2.5, 0.2, 6);
    g.audio.play('melee.strike', { at });
    if (!target) g.renderer.impactFrame(1, new THREE.Color(color), at);
    g.cam.shake(target ? 0.3 : 0.15);
    g.cam.kick({ fov: target ? 7 : 4, pitch: 0.015 });
  }

  // Loose props in the cone are knocked away; an aura strike breaks what can break.
  private shoveProps(b: Blow): void {
    const g = this.game, me = g.player.position, def = b.def;
    for (const p of g.props.instances) {
      const to = p.mesh.position.clone().sub(me).setY(0);
      const d = to.length();
      if (d > def.reach + 0.8 || d < 0.01 || to.normalize().dot(b.dir) < Math.cos(def.arc) || Math.abs(p.mesh.position.y - me.y - 1) > 1.3) continue;
      g.props.push(p, b.dir.clone().setY(0.3).multiplyScalar(p.def.mass * (b.drew ? 5 : def.weight === 'heavy' ? 2.5 : 1.2)));
      if (b.drew || def.weight === 'heavy') damageProp(g, p, b.drew ? 40 : 10, me);
    }
  }

  // Whether a body stands in the blow's cone: within its reach of the body's
  // edge, and within its arc of the aim (widened by the body's own width).
  // A body bursting free is out of reach of bare hands.
  // `long` reaches that much further, for a body seeing the blow come.
  private inCone(e: Enemy, def: MoveDef, dir: THREE.Vector3, long = 0): boolean {
    const me = this.game.player.position;
    if (!e.alive || e.disposed || e.evade > 0 || Math.abs(e.position.y - me.y) > 1.6) return false;
    const dx = e.position.x - me.x, dz = e.position.z - me.z, d = Math.hypot(dx, dz);
    if (d - FIGHT.body > def.reach + long + (long > 0 ? Math.max(0, def.step) : 0)) return false;
    if (d < 0.05) return true;
    return Math.acos(THREE.MathUtils.clamp((dx * dir.x + dz * dir.z) / d, -1, 1)) <= def.arc + Math.atan(FIGHT.body / d);
  }

  // Flat, along the aim: under the cursor top-down, else where the camera faces.
  aimDir(): THREE.Vector3 {
    const g = this.game, me = g.player.position;
    if (g.cam.isTop && g.cam.floorPoint) {
      const v = g.cam.floorPoint.clone().sub(me).setY(0);
      if (v.lengthSq() > 0.04) return v.normalize();
    }
    const d = g.cam.aimDirection().setY(0);
    return d.lengthSq() > 1e-4 ? d.normalize() : new THREE.Vector3(-Math.sin(g.cam.yaw), 0, -Math.cos(g.cam.yaw));
  }

  // Where a fist is in the world: on the body's hand, or in first person,
  // where the hand is drawn in front of the eye.
  private fist(hand: 'l' | 'r'): THREE.Vector3 {
    const g = this.game;
    if (g.cam.isFirst) {
      const aim = g.cam.aimDirection();
      const right = new THREE.Vector3().crossVectors(aim, UP).normalize();
      return g.player.eye().addScaledVector(aim, 0.75).addScaledVector(right, hand === 'r' ? 0.12 : -0.12).add(new THREE.Vector3(0, -0.22, 0));
    }
    return g.avatar.boneWorld(`hand_${hand}`, new THREE.Vector3());
  }
}

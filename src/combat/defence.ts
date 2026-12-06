import * as THREE from 'three';
import type { Game } from '../app/game';
import type { Enemy } from './enemies';
import type { Mark } from '../techniques/mark';
import { FIGHT, blockstunOf, parryWindowOf, skillAt, type Skill } from './rules';
import type { StrikeOutcome } from './guard';

// An enemy's hands on the player's rules (issue #132): the same guard on the
// same frames as the player's on Z (src/combat/guard.ts), with its meter,
// blockstun, break and parry, and the same dodge. What it chooses, and when,
// is its level's (`skillAt`, src/combat/rules.ts): how many frames the
// player's move must be out before it answers, how often it rethinks, how
// often it misjudges, whether it knows to dodge or to time a parry, and how
// often it guards ahead of a blow instead of on sight of one.
//
// Caught in the player's cancel loop or thrown into the air, a level that
// parries (7 and up) can break it with a combo parry (FIGHT.comboParry): once
// it has seen the follow-up for its reaction time, it taps the guard in its
// hitstun, as often as its level is sharp.
//
// It runs on the fight's fixed frames (Enemy.fightFrame), and every bare-hand
// blow of the player's that reaches the body comes through `take` first.

// What the guard is doing, as the player's does. `up`: raised, `frame`
// counted from the press, `fresh` when pressed (so it parries until its
// window). `parry`: a tap let go, its window and then its whiff lag.
// `blockstun`: a blow just blocked holds it.
type GuardState =
  | { kind: 'down' }
  | { kind: 'up'; frame: number; fresh: boolean }
  | { kind: 'parry'; frame: number }
  | { kind: 'blockstun'; left: number };

// The player's move as an enemy sees it (Fight.threatTo): an id, the fight
// frame it began on and the one its first live frame lands on, and whether it
// is heavy (the aura strike or a cast).
// `cancelled`: a cancel started it.
export interface Threat { id: object; since: number; impact: number; heavy: boolean; cancelled: boolean }

// What the brain chose last, for the checks and the playtest.
export type Answer = 'guard' | 'parry' | 'dodge' | 'none' | 'read' | 'tap';
export interface DefenceLog { tick: number; t: StrikeOutcome | 'whiff' | Answer; slip?: boolean }

const PAPER = 0xf3eee4;
const INK = 0x17110c;
const UP = new THREE.Vector3(0, 1, 0);
// The dodge's speed and length, as the player's dash.
const DODGE_SPEED = 13.5;

export class Defence {
  skill: Skill;
  state: GuardState = { kind: 'down' };
  meter = 0;
  // Frames since the dodge began, while it lasts; frames until the next.
  dodge: number | null = null;
  private dodgeCd = 0;
  private dodgeDir = new THREE.Vector3();
  // Frames blows still pass through after a parry.
  private grace = 0;
  // A press waiting: the fight frame it lands on, held until `until` (a guard) or let go at once (a parry).
  private press: { at: number; until: number; tap: boolean } | null = null;
  private holdUntil = 0;
  private think = 0;
  private answered: object | null = null;
  // A parry turned the player's blow back: the frames its counter can still open.
  counterLeft = 0;
  // From a bare-hand hit until back on the ground and out of hitstun: the
  // parry's window is FIGHT.launchedParryWindow.
  launched = false;
  // The combo parry: frames left of the window this hit's tap opened, whether
  // the tap is spent, and when it means to tap (frames before the follow-up
  // lands; null: it lets it come; undefined: not decided yet).
  stunParry = 0;
  private stunTapped = false;
  private breakAt: number | null | undefined = undefined;
  readonly log: DefenceLog[] = [];
  // Hands that never choose anything (the checks' still bodies); a blow still meets whatever is up.
  idle = false;
  private mark: Mark | null = null;
  private ghostT = 0;
  private posed = false;
  private bar: GuardBar | null = null;

  constructor(private game: Game, private e: Enemy, level: number) {
    this.skill = skillAt(level);
  }

  setLevel(level: number): void { this.skill = skillAt(level); }

  // Raised: the guard is up or holding a blockstun.
  get up(): boolean { return this.state.kind === 'up' || this.state.kind === 'blockstun'; }
  // Turning a blow back: a parry's window, or the first frames of a fresh guard.
  get parrying(): boolean {
    const s = this.state;
    return (s.kind === 'parry' || (s.kind === 'up' && s.fresh)) && s.frame <= this.window;
  }
  get window(): number { return parryWindowOf(this.launched); }
  get evading(): boolean { return (this.dodge !== null && this.dodge <= FIGHT.dodgeIFrames) || this.grace > 0; }
  // The hands are the guard's or the dodge's: the body starts no blow.
  get busy(): boolean { return this.state.kind !== 'down' || this.dodge !== null || this.press !== null; }
  // The feet: none in a blockstun or a dodge, slow behind a guard.
  get pace(): number { return this.state.kind === 'blockstun' ? 0 : this.up ? FIGHT.guardWalk : 1; }

  reset(): void {
    this.state = { kind: 'down' };
    this.press = null;
    this.dodge = null;
    this.launched = false;
    this.stunParry = 0;
  }

  // A bare-hand blow put the body in hitstun (Enemy.comboHit): the next tap is fresh, and the window long.
  struck(): void {
    this.launched = true;
    this.stunParry = 0;
    this.stunTapped = false;
    this.breakAt = undefined;
  }

  // One fixed frame in hitstun: a level that parries watches the player's
  // next blow and, if a cancel started it or the body is in the air, taps
  // to meet it once it has seen it for its reaction time. Returns the frames
  // to add to the hitstun: the whiff lag, when a window runs out inside it.
  private stunFrame(tick: number): number {
    const sk = this.skill, e = this.e, w = this.window;
    if (FIGHT.comboParry && sk.parries && !this.idle && !this.stunTapped) {
      const t = this.game.fight.threatTo(e);
      if (t && (t.cancelled || !e.grounded) && tick - t.since >= sk.react) {
        this.breakAt ??= this.roll() < sk.sharp ? 1 + Math.floor(this.roll() * (w - 2)) - Math.floor(this.roll() * (sk.late + 1)) : null;
        if (this.breakAt !== null && t.impact - tick + 1 <= this.breakAt) {
          this.stunTapped = true;
          this.stunParry = w;
          this.note('tap');
        }
      }
      return 0;
    }
    if (this.stunParry > 0 && --this.stunParry === 0) { this.note('whiff'); return FIGHT.parryWhiffLag; }
    return 0;
  }

  // The hitstun ran out with a combo parry's window open: it carries on as
  // an ordinary parry, its frames counted from the tap. This runs the frame
  // after the stun's last, once this frame's guard has already stepped.
  stunOver(): void {
    if (this.stunParry <= 0) return;
    this.state = { kind: 'parry', frame: this.window - this.stunParry + 2 };
    this.stunParry = 0;
  }

  // Whether the body is free to answer: on its feet, not stunned, not in a
  // committed blow, a cast, a run or a hold.
  private able(): boolean {
    const e = this.e, s = e.state;
    return e.alive && !e.run && e.locked <= 0 && e.frozen <= 0 && e.gripped <= 0 && (s === 'chase' || s === 'idle' || s === 'recover' || (s === 'windup' && !e.committedWindup)) && !this.game.rooftop.down;
  }

  // One fixed frame (Enemy.fightFrame): the guard's frames run, a waiting
  // press lands, the dodge carries the body, and every `every` frames the
  // brain looks at what the player is doing.
  frame(tick: number): void {
    const e = this.e;
    if (this.grace > 0) this.grace--;
    if (this.counterLeft > 0) this.counterLeft--;
    if (this.dodgeCd > 0) this.dodgeCd--;
    if (this.dodge !== null && ++this.dodge > FIGHT.dodgeIFrames + FIGHT.dodgeRecovery) this.dodge = null;
    const s = this.state;
    if (s.kind !== 'up' && s.kind !== 'blockstun' && this.meter > 0) this.meter = Math.max(0, this.meter - FIGHT.guardRegenPerFrame);
    if (e.alive && e.state === 'hitstun') { if (e.hitstun > 0) e.hitstun += this.stunFrame(tick); }
    else if (this.launched && e.grounded && s.kind !== 'parry' && !(s.kind === 'up' && s.fresh)) this.launched = false;
    if (!e.alive || e.state === 'hitstun' || e.state === 'reeling' || e.state === 'knocked' || e.state === 'stagger') {
      this.state = { kind: 'down' };
      this.press = null;
      return;
    }
    switch (s.kind) {
      case 'blockstun':
        if (--s.left <= 0) this.state = tick < this.holdUntil ? { kind: 'up', frame: this.window + 1, fresh: false } : { kind: 'down' };
        return;
      case 'parry':
        if (++s.frame >= this.window + FIGHT.parryWhiffLag) { this.state = { kind: 'down' }; this.note('whiff'); }
        return;
      case 'up':
        s.frame++;
        // A tap let go: a parry, its window and lag counted from the press.
        if (s.fresh && this.press?.tap && s.frame >= 3) { this.state = { kind: 'parry', frame: s.frame }; this.press = null; return; }
        if (tick < this.holdUntil) return;
        // About to let go with a blow it has seen coming: it holds on through it.
        { const t = this.idle ? null : this.game.fight.threatTo(e); if (t && tick - t.since >= this.skill.react) { this.holdUntil = t.impact + 10; return; } }
        this.state = { kind: 'down' };
        return;
      case 'down':
        break;
    }
    const p = this.press;
    if (p && tick >= p.at) {
      if (!this.able()) { this.press = null; return; }
      if (e.state === 'windup') e.takeBack();
      this.state = { kind: 'up', frame: 1, fresh: true };
      this.holdUntil = p.tap ? tick + this.window + FIGHT.parryWhiffLag : p.until;
      if (!p.tap) this.press = null;
      this.game.audio.play('cloth.turn', { at: e.center(), gain: 0.6 });
      return;
    }
    if (p || this.dodge !== null || this.idle || !this.able()) return;
    if (--this.think > 0) return;
    this.think = this.skill.every;
    this.decide(tick);
  }

  // What the player is doing, and what to do about it.
  private decide(tick: number): void {
    const g = this.game, e = this.e, sk = this.skill;
    const t = g.fight.threatTo(e);
    if (t && t.id !== this.answered && tick - t.since >= sk.react) {
      this.answered = t.id;
      this.answer(t, tick);
      return;
    }
    if (!sk.guards || this.up) return;
    // Guarding ahead, on a read rather than on sight: the player is close and
    // the body is not swinging. A blow already out that it has not yet seen
    // counts for nothing either way.
    const d = e.position.distanceTo(g.player.position);
    if (d < 2.8 && e.state !== 'windup' && this.roll() < sk.read * sk.taste.guard) {
      this.raise(tick, tick + 18 + Math.floor(this.roll() * 24));
      this.note('read');
    }
  }

  // Seen in time: guard it, time a parry, dodge it, or let it come. A slip
  // is any of them, good or not; otherwise each is weighed by how well it
  // answers this move and how much the level has grown into it.
  private answer(t: Threat, tick: number): void {
    const sk = this.skill;
    const until = t.impact - tick;
    const w: [Answer, number][] = [['none', 0.55 * (1 - sk.taste.guard) + 0.08]];
    if (sk.guards) w.push(['guard', sk.taste.guard * (t.heavy ? 0.8 : 1.2)]);
    if (sk.parries && until >= 1) w.push(['parry', sk.taste.parry * 1.3]);
    if (sk.dodges && this.dodgeCd <= 0) w.push(['dodge', sk.taste.dodge * (t.heavy ? 1.4 : 0.6)]);
    const slip = this.roll() < sk.slip;
    let pick: Answer = 'none';
    if (slip) pick = w[Math.floor(this.roll() * w.length)]![0];
    else {
      const total = w.reduce((a, [, x]) => a + x * x, 0);
      let r = this.roll() * total;
      for (const [k, x] of w) { r -= x * x; if (r <= 0) { pick = k; break; } }
    }
    this.note(pick, slip);
    if (pick === 'guard') this.raise(tick, t.impact + 20);
    else if (pick === 'parry') {
      // Pressed to meet the blow inside the window, off by up to `late` frames either way.
      const lead = 2 + Math.floor(this.roll() * 5);
      const off = Math.round((this.roll() * 2 - 1) * sk.late);
      this.press = { at: Math.max(tick, t.impact - lead + off), until: 0, tap: true };
    } else if (pick === 'dodge') this.dodgeNow();
  }

  private raise(tick: number, until: number): void { this.press = { at: tick, until, tap: false }; }

  // The dodge: back off the line of the blow, untouchable for its frames.
  private dodgeNow(): void {
    const g = this.game, e = this.e;
    if (e.state === 'windup') e.takeBack();
    const away = e.position.clone().sub(g.player.position).setY(0);
    if (away.lengthSq() < 1e-4) away.set(0, 0, 1);
    away.normalize().applyAxisAngle(UP, (this.roll() < 0.5 ? 1 : -1) * 0.6);
    this.dodgeDir.copy(away);
    this.dodge = 0;
    this.dodgeCd = FIGHT.dodgeIFrames + FIGHT.dodgeRecovery + FIGHT.dodgeCooldown;
    this.ghostT = 0;
    g.audio.play('dash', { at: e.center(), gain: 0.5 });
  }

  // The dodge's feet, per rendered frame: back along its line for FIGHT.dodgeStep metres.
  dodgeVelocity(): THREE.Vector3 | null {
    if (this.dodge === null || this.dodge >= Math.round((FIGHT.dodgeStep / DODGE_SPEED) * FIGHT.hz)) return null;
    return this.dodgeDir.clone().multiplyScalar(DODGE_SPEED);
  }

  // Whether a blow from `from` meets the guard: within the arc either side of the body's facing.
  front(from: THREE.Vector3): boolean {
    const e = this.e, dx = from.x - e.position.x, dz = from.z - e.position.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw);
    return Math.acos(THREE.MathUtils.clamp((dx * fx + dz * fz) / d, -1, 1)) <= FIGHT.guardArc;
  }

  // A bare-hand blow of the player's reaches the body: the dodge lets it
  // pass; in front, a parry turns it back and a guard blocks it. Null: it lands.
  // `cancelled`: a cancel started the blow, so a combo parry can turn it back.
  take(damage: number, from: THREE.Vector3, at: THREE.Vector3, heavy: boolean, cancelled = false): StrikeOutcome | null {
    if (this.evading) { this.note('evaded'); this.evaded(); return 'evaded'; }
    if (!this.front(from)) {
      if (this.up || this.state.kind === 'parry') this.state = { kind: 'down' };
      return null;
    }
    const e = this.e;
    const combo = FIGHT.comboParry && e.state === 'hitstun' && this.stunParry > 0 && (cancelled || !e.grounded);
    if (this.parrying || combo) {
      this.note('parried');
      if (combo) e.unstun();
      this.parried(from, at);
      return 'parried';
    }
    if (this.up) {
      const broke = this.blocked(damage, from, at, heavy);
      this.note(broke ? 'broken' : 'blocked');
      return broke ? 'broken' : 'blocked';
    }
    // Caught mid-whiff: the guard comes down.
    if (this.state.kind === 'parry') this.state = { kind: 'down' };
    return null;
  }

  // The tap met the blow: the player reels, the body is free at once and
  // untouchable a moment, and its next blow on the player is a counter.
  private parried(from: THREE.Vector3, at: THREE.Vector3): void {
    const g = this.game, e = this.e;
    this.state = { kind: 'down' };
    this.press = null;
    this.stunParry = 0;
    this.grace = FIGHT.parryGraceFrames;
    this.counterLeft = FIGHT.parryCounterFrames;
    // An opening: it swings at once, unless the level lets it go.
    if (!this.idle && this.roll() >= this.skill.drop) e.attackCd = Math.min(e.attackCd, 0);
    const dir = from.clone().sub(e.position).setY(0).normalize();
    g.vfx.ring(at, PAPER, 0.1, 1.4, 0.28, dir, 1);
    g.vfx.ring(at, INK, 0.08, 0.9, 0.2, dir, 0.9);
    g.vfx.glint(at, 0.8, 0.3);
    g.vfx.burst(at, 8, 'spark', 4, PAPER, dir.clone().negate());
    g.vfx.flash(at, PAPER, 2, 0.18, 6);
    g.clock.hitStop(12 / FIGHT.hz);
    g.cam.kick({ fov: -3, pitch: 0.012 });
    g.audio.play('clash.lost.round', { at });
    g.combat.number(e.center().add(new THREE.Vector3(0, 0.9, 0)), 'Parry', '#f3eee4', false);
    g.fight.parriedBy(e);
  }

  // A blow on the raised guard: no damage, a blockstun and a push back, and
  // the meter fills. Full, the guard breaks and the body is dizzy: it reels,
  // open, for FIGHT.guardBreakFrames. Returns whether it broke.
  private blocked(damage: number, from: THREE.Vector3, at: THREE.Vector3, heavy: boolean): boolean {
    const g = this.game, e = this.e;
    this.state = { kind: 'blockstun', left: blockstunOf(damage) };
    this.meter += damage * FIGHT.guardFillPerBlockedDamage;
    const away = e.position.clone().sub(from).setY(0);
    if (away.lengthSq() > 1e-4) away.normalize();
    e.velocity.addScaledVector(away, Math.min(4.5, 1.5 + damage * 0.12));
    g.vfx.burst(at, heavy ? 7 : 4, 'spark', heavy ? 3.5 : 2.5, PAPER, away.clone().negate());
    g.vfx.ring(at, PAPER, 0.05, heavy ? 0.7 : 0.45, 0.14, away, 0.9);
    g.clock.hitStop(Math.round(3 + damage * 0.3) / FIGHT.hz);
    g.audio.play('hit.guarded', { at });
    if (this.meter < FIGHT.guardMeterSize) {
      // Blocked: an opening to punish once the blockstun is over, at a level that takes it.
      if (!this.idle && this.roll() >= this.skill.drop) { this.holdUntil = 0; e.attackCd = Math.min(e.attackCd, 0); }
      return false;
    }
    this.meter = 0;
    this.state = { kind: 'down' };
    this.press = null;
    const c = e.center().add(new THREE.Vector3(0, 0.3, 0));
    g.vfx.ring(c, PAPER, 0.2, 1.8, 0.35, UP, 1);
    g.vfx.ring(c, INK, 0.15, 1.3, 0.3, UP, 0.9);
    g.vfx.burst(c, 12, 'shard', 4.5, PAPER);
    g.renderer.impactFrame(2, new THREE.Color(PAPER), c);
    g.cam.shake(0.2);
    g.audio.play('aura.collapse', { at: c, pitch: 1.2 });
    g.combat.number(c.clone().add(new THREE.Vector3(0, 0.7, 0)), 'Guard broken', '#f3eee4', false);
    e.dizzy(FIGHT.guardBreakFrames);
    return true;
  }

  private evaded(): void {
    const g = this.game, e = this.e;
    g.audio.play('melee.whiff', { at: e.center(), pitch: 0.9 });
    g.combat.number(e.center().add(new THREE.Vector3(0, 0.9, 0)), 'Evaded', '#f3eee4', false);
  }

  private note(t: DefenceLog['t'], slip = false): void {
    this.log.push({ tick: this.game.fight.tick, t, ...(slip ? { slip } : {}) });
    if (this.log.length > 64) this.log.shift();
  }

  private roll(): number { return Math.random(); }

  // Per rendered frame: how the guard looks, as the player's does. The
  // body crosses its forearms and a pale wedge on the ground shows the front
  // it covers, filled while it would parry; a thin pale bar over the head
  // shows the meter while it holds any; through the dodge's untouchable frames
  // the body leaves pale afterimages.
  present(dt: number): void {
    const g = this.game, e = this.e, s = this.state, av = e.avatar;
    const raised = e.alive && (s.kind === 'up' || s.kind === 'blockstun' || s.kind === 'parry');
    // Only the stance it set itself comes down: an Aura Clash poses the body too.
    if (raised && av.stance === null) { av.stance = 'hold'; this.posed = true; }
    else if (!raised && this.posed) { if (av.stance === 'hold') av.stance = null; this.posed = false; }
    if (raised) {
      this.mark ??= g.vfx.mark({ kind: 'sector', radius: 1.25, arc: FIGHT.guardArc, inner: 0.3 }, PAPER, e.position, e.yaw, 0.55);
      this.mark.place(e.position.clone().setY(e.position.y + 0.03), e.yaw);
      this.mark.mat.uniforms.fill!.value = this.parrying ? 0.6 : 0;
    } else if (this.mark) { this.mark.cancel(); this.mark = null; }
    if (this.dodge !== null && this.dodge <= FIGHT.dodgeIFrames && (this.ghostT -= dt) <= 0) { this.ghostT = 0.04; g.vfx.afterimage(av.root, PAPER, 0.22, false); }
    const show = e.alive && (this.meter > 0.5 || raised);
    if (show) (this.bar ??= new GuardBar(g.renderer.scene, e.height + 0.22)).update(e.position, 1 - this.meter / FIGHT.guardMeterSize, g.renderer.camera);
    else this.bar?.hide();
  }

  dispose(): void { this.mark?.cancel(); this.mark = null; this.bar?.dispose(); this.bar = null; }
}

// A thin pale bar over the head: what is left of the guard before it breaks,
// red when it is nearly gone, as the player's Guard bar on the HUD.
class GuardBar {
  private back = new THREE.Sprite(new THREE.SpriteMaterial({ color: INK, transparent: true, opacity: 0.7, depthTest: false }));
  private fill = new THREE.Sprite(new THREE.SpriteMaterial({ color: PAPER, transparent: true, depthTest: false }));
  private static readonly W = 0.7;
  private right = new THREE.Vector3();

  constructor(scene: THREE.Object3D, private lift: number) {
    for (const s of [this.back, this.fill]) { s.renderOrder = 20; s.visible = false; scene.add(s); }
    this.back.scale.set(GuardBar.W + 0.04, 0.06, 1);
  }

  update(at: THREE.Vector3, left: number, cam: THREE.Camera): void {
    this.back.visible = this.fill.visible = true;
    this.right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    this.back.position.set(at.x, at.y + this.lift, at.z);
    this.fill.position.copy(this.back.position).addScaledVector(this.right, -GuardBar.W * (1 - left) / 2);
    this.fill.scale.set(Math.max(0.001, GuardBar.W * left), 0.035, 1);
    this.fill.material.color.setHex(left < 0.3 ? 0xff7a6a : PAPER);
  }

  hide(): void { this.back.visible = this.fill.visible = false; }
  dispose(): void { this.back.removeFromParent(); this.fill.removeFromParent(); }
}

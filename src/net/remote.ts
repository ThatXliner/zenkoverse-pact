import * as THREE from 'three';
import type { Game } from '../app/game';
import { Enemy, ENEMY_DEFS, NO_SCALE } from '../combat/enemies';
import type { CharacterModel } from '../character/avatar';
import { RULES, STATE_FLAG, type PlayerInfo, type PlayerState } from './protocol';
import type { Gesture } from '../hands/gestures';
import { KITS } from '../techniques/techniques';
import { EyeMark } from '../eyes/mark';
import { eyeFromCode } from '../eyes/registry';
import { BLOW_MOVES } from '../combat/moves';
import type { MeleeWeight } from '../combat/rules';

// Each seat in a room has a suit colour and a look, the same on every screen.
export const SEAT_SUITS = [0x2a4a9e, 0xb3263a, 0x1f8a80, 0xd98a1c, 0x6a3fa0, 0x3f8f3a, 0x3a3d48, 0xc0407e];
const SEAT_LOOKS: CharacterModel[] = ['parted', 'buns', 'buzzed', 'long', 'beard', 'bald', 'parted', 'buns'];
export const seatSuit = (slot: number): number => SEAT_SUITS[slot % SEAT_SUITS.length]!;

// Two samples further apart than this are a jump (a respawn, a Shift), drawn
// as a cut rather than a slide.
const JUMP = 5;
// How far past the newest sample the body may be carried on its velocity
// before it waits for the next one.
const EXTRAPOLATE_MS = 150;
const KEEP_MS = 1500;

interface Timed { ct: number; run: () => void }

// Another player in the room. It is an Enemy so every Technique's targeting
// (cones, spheres, rays against the enemy group, the Maximum Output target)
// treats it like any other body, but it has no AI: it is drawn where its
// owner's own simulation put it, about `interpMs` in the past, and a hit on
// it goes to the server instead of taking health here.
export class RemotePlayer extends Enemy {
  info: PlayerInfo;
  away = false;
  cine = false;
  // Standing on land this screen has not built (out on the pass while this
  // player is in the compound): not drawn, not hit, no name plate, until
  // this screen builds that land or they come back to it.
  elsewhere = false;
  // Their aura field as their own screen draws it.
  fieldRadius = 0;
  fieldDensity = 0;
  // While they push it out: how far it can go, and 0..1 how far into the push
  // it is drawn (eased, as their own screen eases it).
  fieldLimit = 0;
  fieldPush = 0;
  // Until when (performance.now ms) another player's Heat has this body burning.
  burnUntil = 0;
  private buf: PlayerState[] = [];
  // The sender's clock minus ours, from recent arrivals. The largest is the
  // least delayed sample, so it tracks the sender without the jitter.
  private skews: number[] = [];
  private offset: number | null = null;
  private events: Timed[] = [];
  private lastFrozen = 0;
  private signShown: PlayerState['sign'] = 0;
  private wasPushing = false;
  private sample: PlayerState | null = null;
  // Their installed Eye, marked on the body; what it shows them is theirs alone.
  private eyeMark: EyeMark;
  // A held Ability's gesture on this body (a brace, Open Hand, a draw), kept
  // until their own screen says the key came up, and when it began.
  private held: { gesture: Gesture; at: number } | null = null;
  // Hits this client sent that the server has not confirmed yet. The name
  // plate subtracts them, so the attacker sees the bar drop on the blow
  // instead of a round trip later.
  private unconfirmed: { amount: number; at: number }[] = [];
  readonly id: number;

  constructor(game: Game, info: PlayerInfo, private onStatus: (target: RemotePlayer, frozen: number, slow: number) => void, private onHit: (target: RemotePlayer, amount: number, opts: { from?: THREE.Vector3; knock?: number; lift?: number; melee?: MeleeWeight }) => void) {
    const def = { ...ENEMY_DEFS.rival!, name: info.name, model: SEAT_LOOKS[info.slot % SEAT_LOOKS.length]!, tint: seatSuit(info.slot) };
    super(game, 'rival', new THREE.Vector3(0, -50, 0), NO_SCALE, false, def);
    this.id = info.id;
    this.info = info;
    this.hp = info.hp;
    this.avatar.root.visible = false;
    this.eyeMark = new EyeMark(this.avatar);
    if (info.down) this.die();
  }

  get seen(): boolean { return this.sample !== null; }

  push(s: PlayerState, now: number): void {
    const last = this.buf[this.buf.length - 1];
    // A sender whose clock went back has reloaded: start its timeline again.
    if (last && s.ct < last.ct - 1000) { this.buf.length = 0; this.skews.length = 0; this.offset = null; this.events.length = 0; }
    else if (last && s.ct <= last.ct) return;
    this.buf.push(s);
    this.skews.push(s.ct - now);
    if (this.skews.length > 40) this.skews.shift();
    while (this.buf.length > 2 && this.buf[0]!.ct < s.ct - KEEP_MS) this.buf.shift();
  }

  // Casts and effects wait until the drawn body reaches the moment they happened.
  at(ct: number, run: () => void): void {
    if (this.offset === null || !ct) { run(); return; }
    this.events.push({ ct, run });
  }

  // Where the sender's timeline is drawn now.
  private renderTime(now: number): number | null {
    if (!this.skews.length) return null;
    const target = Math.max(...this.skews);
    this.offset = this.offset === null || Math.abs(target - this.offset) > 250 ? target : this.offset + (target - this.offset) * 0.05;
    return now + this.offset - RULES.interpMs;
  }

  private interpolate(t: number): PlayerState | null {
    const b = this.buf;
    if (!b.length) return null;
    if (t <= b[0]!.ct) return b[0]!;
    for (let i = 0; i < b.length - 1; i++) {
      const s0 = b[i]!, s1 = b[i + 1]!;
      if (t > s1.ct) continue;
      const u = (t - s0.ct) / (s1.ct - s0.ct);
      if (dist(s0.p, s1.p) > JUMP) return u < 1 ? s0 : s1;
      return {
        ...s1,
        p: [lerp(s0.p[0], s1.p[0], u), lerp(s0.p[1], s1.p[1], u), lerp(s0.p[2], s1.p[2], u)],
        v: [lerp(s0.v[0], s1.v[0], u), lerp(s0.v[1], s1.v[1], u), lerp(s0.v[2], s1.v[2], u)],
        yaw: s0.yaw + wrap(s1.yaw - s0.yaw) * u,
        pitch: lerp(s0.pitch, s1.pitch, u),
        g: u < 0.5 ? s0.g : s1.g,
      };
    }
    const last = b[b.length - 1]!;
    const ahead = Math.min(t - last.ct, EXTRAPOLATE_MS) / 1000;
    if (ahead <= 0 || !last.g) return last;
    return { ...last, p: [last.p[0] + last.v[0] * ahead, last.p[1], last.p[2] + last.v[2] * ahead] };
  }

  override hurt(amount: number, opts: { from?: THREE.Vector3; knock?: number; lift?: number; stagger?: boolean; melee?: MeleeWeight } = {}): void {
    if (!this.alive) return;
    this.avatar.flash(1.2);
    // The attacker sees the blow land at once; the body's real position stays its owner's.
    const from = opts.from ?? this.game.player.position;
    this.avatar.impact(this.position.clone().sub(from), 0.35 + Math.min(1, amount / 40) * 0.5 + (opts.knock ?? 0) * 0.12);
    this.unconfirmed.push({ amount, at: performance.now() });
    this.onHit(this, amount, opts);
  }

  get shownHp(): number {
    const now = performance.now();
    while (this.unconfirmed.length && now - this.unconfirmed[0]!.at > RULES.hitTimeoutMs + 500) this.unconfirmed.shift();
    return Math.max(0, this.hp - this.unconfirmed.reduce((s, u) => s + u.amount, 0));
  }

  // The server confirmed health changed: the body reacts on every screen.
  // `mine` when the change answers a hit this client sent.
  struck(hp: number, mine = false): void {
    if (mine) this.unconfirmed.shift();
    const hurt = hp < this.hp;
    this.hp = hp;
    if (!hurt) return;
    this.avatar.flash(1.2);
    if (this.alive) this.avatar.playUpper('Hit_Chest', 1.2);
    // A blow from someone else: the rock comes from the front, where most blows land.
    if (this.alive && !mine) this.avatar.impact(new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), 0.6);
  }

  override die(): void {
    if (!this.alive) return;
    this.alive = false;
    this.hp = 0;
    this.unconfirmed.length = 0;
    this.held = null;
    this.avatar.glide = false;
    this.collider.setEnabled(false);
    this.avatar.die();
  }

  revive(hp: number): void {
    this.alive = true;
    this.hp = hp;
    this.frozen = 0;
    this.resonance = 0;
    this.collider.setEnabled(!this.elsewhere);
    this.avatar.revive();
  }

  override update(dt: number): void {
    if (this.disposed) return;
    const now = performance.now();
    const t = this.renderTime(now);
    const s = t === null ? null : this.interpolate(t);
    if (t !== null && this.events.length) {
      this.events.sort((a, b) => a.ct - b.ct);
      // Anything older than half a second is from while this tab was hidden: dropped, not replayed in a burst.
      while (this.events.length && this.events[0]!.ct <= t) { const e = this.events.shift()!; if (t - e.ct < 500) e.run(); }
    }
    // Effects from Techniques on this body: freezes travel to its owner, the
    // stacks a Technique counts stay with the attacker.
    if (this.frozen > this.lastFrozen + 0.01) this.onStatus(this, this.frozen, this.slow);
    this.tickFrost(dt);
    this.lastFrozen = this.frozen;
    this.slow = THREE.MathUtils.lerp(this.slow, 1, 1 - Math.exp(-1.5 * dt));
    this.resonance = Math.max(0, this.resonance - dt * 0.5);
    if (!s) return;
    this.sample = s;
    this.cine = s.cine;
    this.fieldRadius = this.alive ? s.f?.[0] ?? 0 : 0;
    this.fieldDensity = s.f?.[1] ?? 0;
    this.pushField(this.alive && this.fieldRadius > 0 ? s.f?.[2] ?? 0 : 0, dt);
    this.eyeMark.set(eyeFromCode(s.e));
    this.position.set(s.p[0], s.p[1], s.p[2]);
    this.velocity.set(s.v[0], s.v[1], s.v[2]);
    this.yaw = s.yaw;
    this.grounded = s.g;
    this.body.setNextKinematicTranslation({ x: s.p[0], y: s.p[1] + this.height / 2, z: s.p[2] });
    const root = this.avatar.root;
    const gone = !this.game.world.present(this.position);
    if (gone !== this.elsewhere) { this.elsewhere = gone; if (this.alive) this.collider.setEnabled(!gone); }
    root.visible = !gone;
    root.position.copy(this.position);
    if (this.alive) {
      root.rotation.y = s.yaw;
      this.avatar.setLocomotion(this.velocity, s.g, dt);
      this.avatar.setAimPitch(s.pitch);
      if (s.sign !== this.signShown) {
        // The full sign starts on this body when it starts on its owner's,
        // and a prime that lapses lets the stance go. A Maximum Output's
        // sign plays from its own message instead.
        const kit = KITS[this.info.tech as keyof typeof KITS];
        if (kit && s.sign === 1 && !s.cine) this.avatar.perform(kit.sign);
        else if (kit && s.sign === 0) this.avatar.release(kit.sign);
        this.signShown = s.sign;
      }
      // Their kit's pose: crouched low in a glide, and a held Ability's
      // gesture let go when their key comes up (a sender without the flags
      // keeps it until their next gesture, as before).
      const k = s.k ?? 0;
      this.avatar.glide = !!(k & STATE_FLAG.glide);
      this.avatar.wall = k & STATE_FLAG.wall ? { run: !!(k & STATE_FLAG.run) } : null;
      this.avatar.hands = k & STATE_FLAG.pin ? 'pin' : k & STATE_FLAG.press ? 'press' : k & STATE_FLAG.hang ? 'hang' : null;
      if (this.held && s.k !== undefined && !(s.k & STATE_FLAG.holding) && now - this.held.at > 250) { this.avatar.release(this.held.gesture); this.held = null; }
      // In a Maximum Output's cutscene: the two in it glow for everyone
      // watching, but not in the cutscene's own close-ups.
      if (s.cine && this.game.cutscenes.partner !== this.id) this.avatar.flash(0.55);
    }
    // How hot the body shows: their own flush, or a burn someone else's Heat put on it.
    this.avatar.heat = this.alive ? Math.max(s.h ?? 0, Math.min(1, (this.burnUntil - now) / 1000) * 0.9) : 0;
    this.avatar.update(dt);
  }

  // A field being pushed out: the pulse is drawn from `fieldPush`, and the
  // body holds its arms out unless a clash has given it a stance of its own.
  private pushField(limit: number, dt: number): void {
    const pushing = limit > 0;
    if (pushing) this.fieldLimit = limit;
    this.fieldPush += ((pushing ? 1 : 0) - this.fieldPush) * (1 - Math.exp(-(pushing ? 14 : 5) * dt));
    if (pushing && this.avatar.stance === null) this.avatar.stance = 'push';
    else if (!pushing && this.wasPushing && this.avatar.stance === 'push' && !this.game.aura.clash.involves(this)) this.avatar.stance = null;
    this.wasPushing = pushing;
  }

  // The key of the cast gesture this body played last (primary, openHand, ...), for the checks.
  gestureKey: string | null = null;

  // A cast's gesture, by its key, on this body as on their own.
  perform(key: string, gesture: Gesture, speed: number): void {
    this.gestureKey = key;
    this.avatar.perform(gesture, speed);
    this.held = gesture.hold ? { gesture, at: performance.now() } : null;
  }

  // A bare-hand blow they threw, by its place in BLOW_MOVES. An aura strike
  // gathering inside this player's field is sensed like a cast.
  blow(n: number, dir: [number, number, number]): void {
    const gesture = BLOW_MOVES[n];
    if (!gesture || !this.alive) return;
    this.perform(`blow${n}`, gesture, 1);
    if (n !== 3) return;
    this.game.aura.senseBlow(this, dir, gesture.impactAt);
    // Their fist fills as it does on their screen: the star rides it to the blow.
    const fist = () => this.avatar.boneWorld('hand_r', new THREE.Vector3());
    this.game.vfx.glint(fist(), 0.45, gesture.impactAt + 0.05, fist);
  }

  // The drawn position, for the checks.
  get drawn(): THREE.Vector3 | null { return this.sample ? this.position : null; }
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const wrap = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

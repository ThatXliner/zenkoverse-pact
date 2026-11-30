import * as THREE from 'three';
import { effect } from '@preact/signals';
import type { Game } from '../app/game';
import { appState } from '../app/state';
import { settings } from '../app/settings';
import { HALL, STORE } from '../world/compound';
import { STREAM, WATER_Y } from '../world/valleyPlan';
import { blinkUi } from '../techniques/kits/blink';
import { CUES, isCue, type Cue, type CueName, type Layer } from './cues';
import { SYNTHS, makeNoise, type Noise, type Voice } from './synth';
import { Library } from './library';
import { Ambience, type AmbienceView } from './ambience';
import { Score, type ScoreView, type Slot } from './score';
import { bedWeights, emptyWeights, PLACE_OF, PLACES, BEDS, type Place } from './places';
import { Tap } from './tap';
import { put } from './param';
import { clashUi } from '../combat/clash';
import { STEP_CUE, type Surface } from './surfaces';

// The mixer. Nothing exists until the first click or key (browsers refuse to
// play before one, and the game should not try): then the context, the buses,
// the room reverbs, the score and the ambience start, and the recordings
// begin to load. Nothing the boot waits on is audio.
//
//   master (settings.volume) -> glue compressor -> limiter -> speakers
//     music  (settings.music):    the score (score.ts)
//     world  (settings.effects):  cues, dry and through the reverb send  } through the
//     bed    (settings.ambience): the place beds and the water            } muffle filter
//     ui     (settings.effects):  menus, toasts, the Workshop
//
// The reverb send (a cue's `wet`) feeds one room per kind of space, each
// weighted by how much the listener is in it: the hall, the walled yard, the
// city street, and the open air of the valley and the road beyond. Cues
// placed in the world (`at`) go through a panner, HRTF when the sound is
// near (it places it best) and equal-power past that; the listener is the
// player's head, facing where the camera faces, so a sound to your left is
// on your left in every view. The bed and the score duck under big moments,
// a cutscene holds them down, and the tab going away suspends everything.

export interface PlayOptions {
  // Where in the world; omitted, the sound is the player's own (or the UI's).
  at?: THREE.Vector3;
  gain?: number;
  pitch?: number;
  // 0 to 1: how much of the cue's weight-scaled layers sound (hit weight).
  weight?: number;
  // Played for another player's cast, not sent on again.
  remote?: boolean;
}

export interface SoundEvent {
  t: number;
  cue: string;
  bus: 'sfx' | 'ui';
  // `running` sounded; `suspended` or `none` was dropped (no gesture yet, or the tab is away).
  ctx: 'none' | 'suspended' | 'running' | 'closed' | 'interrupted';
  at: [number, number, number] | null;
  gain: number;
  layers: number;
}

export interface AudioView {
  unlocked: boolean;
  gestureAt: number | null;
  state: string;
  // The audio clock, in seconds (the tap's levels and the score's changes are on it).
  time: number;
  library: { loaded: number; total: number; failed: number };
  volumes: { master: number; music: number; effects: number; ambience: number };
  muffle: number;
  ambience: AmbienceView | null;
  score: ScoreView | null;
  // The place the score follows, and the slot it wants now.
  place: Place;
  want: Slot;
  // The reverb rooms' send levels.
  rooms: Record<Room, number>;
  // The stream and the falls as heard where the listener stands.
  heard: { stream: number; falls: number } | null;
  log: SoundEvent[];
}

const LOG_MAX = 600;
const GESTURES = ['pointerdown', 'mousedown', 'keydown', 'touchend'] as const;
// Placed cues nearer than this (metres) use HRTF.
const HRTF_RANGE = 14;
// Seconds the fight music holds after the last enemy falls.
const FIGHT_LINGER = 2.5;

type Room = 'hall' | 'yard' | 'street' | 'open';
// Each room's impulse: seconds, how fast it decays, the pre-delay.
const ROOMS: Record<Room, [number, number, number]> = { hall: [1.9, 2.6, 0.012], yard: [0.9, 4.5, 0.035], street: [1.4, 3.4, 0.022], open: [2.6, 5.5, 0.07] };

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private out!: AudioNode;
  private musicBus!: GainNode;
  private bedBus!: GainNode;
  private worldBus!: GainNode;
  private uiBus!: GainNode;
  private duckBed!: GainNode;
  private duckMusic!: GainNode;
  private muffleFilter!: BiquadFilterNode;
  private dry!: GainNode;
  private send!: GainNode;
  private rooms: Record<Room, GainNode> | null = null;
  private noise!: Record<Noise, AudioBuffer>;
  private ambience: Ambience | null = null;
  private score: Score | null = null;
  private tapping: Promise<Tap> | null = null;
  private place: Place = 'compound';
  private want: Slot = 'title';
  private fightUntil = 0;
  private readonly target = emptyWeights();
  private readonly library = new Library(import.meta.env.BASE_URL);
  private last = new Map<string, number>();
  private steps = new WeakMap<object, number>();
  private heartAt = 0;
  private muffle = 0;
  private room = 0;
  private readonly streamAt = new THREE.Vector3();
  private gestureAt: number | null = null;
  private hum: { gain: GainNode; tone: ConstantSourceNode; filter: BiquadFilterNode; level: number; stop: () => void } | null = null;
  // A cue a kit plays is offered here first; online, the room's wire sends it on.
  mirror: ((cue: CueName, at: THREE.Vector3 | null, gain: number, pitch: number) => void) | null = null;
  readonly log: SoundEvent[] = [];

  constructor(private game: Game) {
    const onGesture = (): void => {
      this.gestureAt ??= performance.now();
      this.unlock();
      if (this.ctx?.state === 'running') for (const e of GESTURES) window.removeEventListener(e, onGesture, true);
    };
    for (const e of GESTURES) window.addEventListener(e, onGesture, true);
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      this.score?.suspend(document.hidden);
      if (document.hidden) void this.ctx.suspend(); else void this.ctx.resume();
    });
  }

  // Only ever called from inside a user gesture (the listeners above, or a button's handler).
  unlock(): void {
    if (this.ctx) { if (this.ctx.state !== 'running' && !document.hidden) void this.ctx.resume(); return; }
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.noise = makeNoise(ctx);
    this.master = ctx.createGain();
    // Glue first (a gentle compressor that sits the music, the bed and the
    // cues together), then a hard limiter, so a Maximum Output on top of a
    // fight never clips.
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -16; glue.knee.value = 8; glue.ratio.value = 3; glue.attack.value = 0.012; glue.release.value = 0.28;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.12;
    // The compressors add their own make-up gain, and a fast transient gets
    // through the limiter's attack: a decibel of headroom keeps the peaks of a
    // Maximum Output over a fight under 0 dBFS (check:audio measures them).
    const trim = ctx.createGain();
    trim.gain.value = 0.89;
    this.master.connect(glue).connect(limiter).connect(trim).connect(ctx.destination);
    this.out = trim;

    this.musicBus = ctx.createGain();
    this.duckMusic = ctx.createGain();
    this.duckMusic.connect(this.musicBus).connect(this.master);

    this.muffleFilter = ctx.createBiquadFilter();
    this.muffleFilter.type = 'lowpass';
    this.muffleFilter.frequency.value = 20000;
    this.muffleFilter.connect(this.master);
    this.worldBus = ctx.createGain();
    this.worldBus.connect(this.muffleFilter);
    this.uiBus = ctx.createGain();
    this.uiBus.connect(this.master);

    this.dry = ctx.createGain();
    this.dry.connect(this.worldBus);
    this.duckBed = ctx.createGain();
    this.bedBus = ctx.createGain();
    this.duckBed.connect(this.bedBus).connect(this.muffleFilter);

    // The send: one convolution room per kind of space, faded in as the listener enters it.
    this.send = ctx.createGain();
    const rooms = {} as Record<Room, GainNode>;
    for (const [room, [secs, decay, pre]] of Object.entries(ROOMS) as [Room, [number, number, number]][]) {
      const c = ctx.createConvolver();
      c.buffer = impulse(ctx, secs, decay, pre);
      const g = ctx.createGain();
      g.gain.value = 0;
      this.send.connect(c).connect(g).connect(this.worldBus);
      rooms[room] = g;
    }
    this.rooms = rooms;

    this.ambience = new Ambience(ctx, this.duckBed, (k) => this.noise[k], this.library, import.meta.env.BASE_URL);
    this.score = new Score(ctx, this.duckMusic, (k) => this.noise[k], import.meta.env.BASE_URL);
    this.library.load(ctx);
    this.applyVolumes();
    effect(() => { void settings.value; this.applyVolumes(); });
    void ctx.resume();
  }

  get unlocked(): boolean { return this.ctx !== null; }

  play(name: CueName, opts: PlayOptions = {}): void {
    const cue: Cue = CUES[name];
    const ctx = this.ctx;
    const now = performance.now();
    const gain = opts.gain ?? 1;
    const running = ctx?.state === 'running';
    // A repeat inside the cue's `every` is the same sound: dropped, and not logged.
    if (running && cue.every) {
      if (now - (this.last.get(name) ?? -Infinity) < cue.every * 1000) return;
      this.last.set(name, now);
    }
    this.record({ t: now, cue: name, bus: cue.bus, ctx: ctx ? ctx.state as SoundEvent['ctx'] : 'none', at: opts.at ? [round(opts.at.x), round(opts.at.y), round(opts.at.z)] : null, gain: round(gain), layers: cue.layers.length });
    if (cue.net && !opts.remote) this.mirror?.(name, opts.at ?? null, gain, opts.pitch ?? 1);
    if (!ctx || !running) return;
    const t = ctx.currentTime + 0.005;
    const out = ctx.createGain();
    out.gain.value = gain;
    let tail: AudioNode = out;
    if (opts.at) tail = tail.connect(this.panner(ctx, opts.at));
    if (cue.bus === 'ui') tail.connect(this.uiBus);
    else {
      tail.connect(this.dry);
      if (cue.wet) { const s = ctx.createGain(); s.gain.value = cue.wet; tail.connect(s).connect(this.send); }
    }
    const pitch = opts.pitch ?? 1, weight = opts.weight ?? 1;
    let longest = 0;
    for (const layer of cue.layers) longest = Math.max(longest, this.layer(ctx, out, t, layer, pitch, weight));
    // Let the graph go once the last layer and its reverb have died.
    window.setTimeout(() => out.disconnect(), (longest + 3) * 1000);
    if (cue.duck) this.duck(cue.duck);
  }

  // A blow on a body: the tier and the weight inside it scale with the damage.
  hit(amount: number, at?: THREE.Vector3): void {
    const name: CueName = amount >= 80 ? 'hit.crushing' : amount >= 40 ? 'hit.heavy' : amount >= 15 ? 'hit.medium' : 'hit.light';
    const weight = THREE.MathUtils.clamp(amount / 100, 0.1, 1);
    this.play(name, { at, weight, pitch: 1.08 - weight * 0.16 });
  }

  // The player's own step, on what the controller says is underfoot.
  footstep(tag: string, speed: number): void {
    const s = this.game.world.surfaceAt(this.game.player.position, tag);
    this.play(STEP_CUE[s], { gain: THREE.MathUtils.clamp(0.55 + speed * 0.06, 0.6, 1.1), pitch: 0.96 + Math.random() * 0.08 });
  }

  land(v: number): void {
    const s = this.game.world.surfaceAt(this.game.player.position, this.game.player.surface);
    if (s === 'water') { this.play('land.water'); return; }
    this.play('land', { weight: THREE.MathUtils.clamp(v / 12, 0.1, 1), gain: THREE.MathUtils.clamp(v / 8, 0.35, 1.2) });
    this.play(STEP_CUE[s], { gain: 0.7 });
  }

  // Pulls the bed and the score down by `amount` and lets them back over a second.
  duck(amount: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const g of [this.duckBed.gain, this.duckMusic.gain]) {
      const floor = Math.max(0.15, 1 - amount * 0.7);
      g.cancelScheduledValues(t);
      g.setValueAtTime(Math.min(g.value, 1), t);
      g.linearRampToValueAtTime(floor, t + 0.03);
      g.setTargetAtTime(1, t + 0.25 + amount * 0.6, 0.45);
    }
  }

  // Every frame: the listener follows the player, the rooms and the score follow the scene,
  // the other bodies in the compound step where they walk.
  update(raw: number): void {
    const ctx = this.ctx, g = this.game;
    if (!ctx || ctx.state !== 'running' || !this.ambience) return;
    const t = ctx.currentTime;
    const st = appState.value.kind;
    const inWorld = st !== 'title' && st !== 'boot';
    const cam = g.renderer.camera;
    const L = ctx.listener;
    const fwd = new THREE.Vector3();
    let pos: THREE.Vector3;
    if (inWorld) {
      pos = g.player.position.clone().add(new THREE.Vector3(0, 1.6, 0));
      fwd.set(-Math.sin(g.cam.yaw), 0, -Math.cos(g.cam.yaw));
    } else { pos = cam.position.clone(); cam.getWorldDirection(fwd); }
    // Written straight to the params, never scheduled: an automation event a frame piles up.
    if (L.positionX) {
      put(L.positionX, pos.x); put(L.positionY, pos.y); put(L.positionZ, pos.z);
      put(L.forwardX, fwd.x); put(L.forwardY, fwd.y); put(L.forwardZ, fwd.z);
    } else { L.setPosition(pos.x, pos.y, pos.z); L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0); }

    const indoors = inWorld ? g.world.indoorsAt(g.player.position) : 0;
    const outdoors = inWorld ? g.world.openAt(g.player.position) : 0;
    if (inWorld) bedWeights(g.player.position.x, g.player.position.z, indoors, outdoors, this.target);
    // Off the world (the title) the yard is heard faintly under the title's music.
    else { for (const k of BEDS) this.target[k] = 0; this.target.yard = 0.4; }
    this.room += (indoors - this.room) * Math.min(1, raw * 3);
    // The rooms follow the beds' weights as heard, so a reverb crossfades with its place.
    const w = this.ambience.weights, rooms = this.rooms!;
    put(rooms.hall.gain, this.room * 0.9);
    put(rooms.yard.gain, w.yard * (1 - this.room) * 0.35);
    put(rooms.street.gain, w.city * 0.4);
    put(rooms.open.gain, (w.valley + w.pass + w.outskirts) * 0.16);
    // The stream's voice at the nearest running water: the valley's stream, or a creek out on the pass.
    g.world.waterNear(pos.x, pos.z, this.streamAt, STREAM, WATER_Y);

    const clash = g.aura.clash.active;
    const cutscene = g.cutscenes.active ? 1 : 0;
    this.want = this.chooseSlot(inWorld, st, clash, t);
    const round = clash ? clashUi.peek() : null;
    const menu = st === 'paused' || st === 'workshop';
    // Under a cutscene the score sits at Nacre's voice-over level; a menu dims and muffles it.
    const duck = (cutscene ? 0.45 : 1) * (menu ? 0.7 : 1) * (st === 'defeat' ? 0.5 : 1);
    this.score!.update(this.want, duck, menu ? 0.45 : 0, round ? { round: round.round, rounds: round.rounds } : null);
    this.ambience.update(raw, this.target, indoors, Math.max(cutscene, clash ? 0.6 : 0), this.streamAt);

    // The aura field hums while it is open; the voice exists only then.
    const f = g.aura.field;
    const open = inWorld && f.open;
    if (open && !this.hum) this.hum = this.makeHum(ctx);
    const hum = this.hum;
    if (hum) {
      hum.level += ((open ? 0.05 + f.density * 0.06 : 0) - hum.level) * Math.min(1, raw * (open ? 6 : 3));
      put(hum.gain.gain, hum.level);
      put(hum.filter.frequency, 260 + f.density * 900 + Math.sin(t * 2.1) * 60);
      put(hum.tone.offset, 92 + f.density * 18);
      if (!open && hum.level < 0.002) { hum.stop(); this.hum = null; }
    }

    // Blind (Blink's Maximum Output) or low on health: the world closes in.
    const hpFrac = g.combat.hp / g.combat.maxHp;
    const low = inWorld && hpFrac > 0 && hpFrac < 0.3;
    const want = blinkUi.blind.value > 0 ? 1 : low ? 0.35 : 0;
    this.muffle += (want - this.muffle) * Math.min(1, raw * (want > this.muffle ? 12 : 2));
    put(this.muffleFilter.frequency, 20000 * Math.pow(500 / 20000, this.muffle));
    if (low && worldRunning() && t >= this.heartAt) { this.play('heartbeat', { gain: 0.6 + (0.3 - hpFrac) * 2 }); this.heartAt = t + 0.6 + hpFrac * 1.6; }

    // The others' footsteps: the same cadence the player's controller uses.
    if (inWorld && worldRunning()) for (const e of g.targets()) {
      if (!e.alive || !e.grounded || e.disposed) continue;
      const speed = Math.hypot(e.velocity.x, e.velocity.z);
      if (speed < 0.6) { this.steps.set(e, 0.25); continue; }
      const prev = this.steps.get(e) ?? 0.25, next = prev + raw * speed * 0.62;
      this.steps.set(e, next);
      if (Math.floor(prev) !== Math.floor(next)) this.play(STEP_CUE[this.bodySurface(e.position)], { at: e.position, gain: 0.8 });
    }
  }

  // The score's slot: the title off the world; a clash; a fight while one
  // lasts and a moment after; otherwise the place, which changes only once
  // another place clearly holds the listener (no flapping on a border).
  private chooseSlot(inWorld: boolean, st: string, clash: boolean, now: number): Slot {
    if (!inWorld) return 'title';
    const sums = Object.fromEntries(PLACES.map((p) => [p, 0])) as Record<Place, number>;
    for (const k of BEDS) sums[PLACE_OF[k]] += this.target[k];
    let best: Place = this.place, top = 0;
    for (const p of PLACES) if (sums[p] > top) { top = sums[p]; best = p; }
    if (best !== this.place && (sums[this.place] < 0.4 || top > 0.65)) this.place = best;
    if (clash) return 'clash';
    const fighting = st === 'rooftop' || this.game.encounters.enemies.some((e) => e.alive && e.def.ai !== 'dummy');
    if (fighting) this.fightUntil = now + FIGHT_LINGER;
    if (now < this.fightUntil && st !== 'defeat') return 'fight';
    return this.place;
  }

  // The listening post the audition and the checks read (made once, on first ask).
  tap(): Promise<Tap> {
    if (!this.ctx) return Promise.reject(new Error('audio is not unlocked'));
    this.tapping ??= Tap.open(this.ctx, this.out, this.musicBus, this.bedBus);
    return this.tapping;
  }

  view(): AudioView {
    const s = settings.value;
    const r = (x: number) => Math.round(x * 1000) / 1000;
    const rooms = this.rooms;
    return {
      unlocked: this.unlocked, gestureAt: this.gestureAt, state: this.ctx?.state ?? 'none', time: this.ctx?.currentTime ?? 0,
      library: { loaded: this.library.loaded, total: this.library.total, failed: this.library.failed },
      volumes: { master: s.volume, music: s.music, effects: s.effects, ambience: s.ambience }, muffle: this.muffle,
      ambience: this.ambience?.view() ?? null, score: this.score?.view() ?? null, place: this.place, want: this.want,
      rooms: rooms ? { hall: r(rooms.hall.gain.value), yard: r(rooms.yard.gain.value), street: r(rooms.street.gain.value), open: r(rooms.open.gain.value) } : { hall: 0, yard: 0, street: 0, open: 0 },
      log: this.log.map((e) => ({ ...e })),
      heard: this.ambience && this.ctx ? this.ambience.heard({ x: this.ctx.listener.positionX?.value ?? 0, y: this.ctx.listener.positionY?.value ?? 0, z: this.ctx.listener.positionZ?.value ?? 0 }) : null,
    };
  }

  // Renders one cue offline, dry and unplaced, and measures it: how a check
  // hears a cue it cannot listen to (silent means a layer is missing).
  async render(name: CueName): Promise<{ peak: number; rms: number; seconds: number; missing: string[] }> {
    const cue: Cue = CUES[name];
    const rate = 24000, off = new OfflineAudioContext(1, rate * 6, rate);
    const out = off.createGain();
    out.connect(off.destination);
    const missing = cue.layers.flatMap((l) => ('s' in l ? l.s.filter((n) => !this.library.has(n)) : []));
    let seconds = 0;
    for (const layer of cue.layers) seconds = Math.max(seconds, this.layer(off as unknown as AudioContext, out, 0, layer, 1, 1));
    const d = (await off.startRendering()).getChannelData(0);
    const n = Math.min(d.length, Math.max(1, Math.ceil(seconds * rate)));
    let peak = 0, sum = 0;
    for (let i = 0; i < n; i++) { const x = Math.abs(d[i]!); peak = Math.max(peak, x); sum += x * x; }
    return { peak: Math.round(peak * 1000) / 1000, rms: Math.round(Math.sqrt(sum / n) * 10000) / 10000, seconds: round(seconds), missing };
  }

  // A cue another player's wire sent: played at their body unless it names a place.
  replay(name: unknown, at: THREE.Vector3 | null, gain: unknown, pitch: unknown, body: THREE.Vector3): void {
    if (!isCue(name)) return;
    const n = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? THREE.MathUtils.clamp(x, 0, 4) : d);
    this.play(name, { at: at ?? body, gain: n(gain, 1), pitch: n(pitch, 1) || 1, remote: true });
  }

  // A low chord on one root (so it retunes at once), through a resonant low-pass.
  private makeHum(ctx: AudioContext): NonNullable<Audio['hum']> {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 400; filter.Q.value = 3;
    filter.connect(gain).connect(this.dry);
    const tone = ctx.createConstantSource();
    tone.offset.value = 98;
    const oscs = ([[1, 0], [1.5, 4], [2, -6]] as const).map(([ratio, det]) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.detune.value = det; o.frequency.value = 0;
      const m = ctx.createGain(); m.gain.value = ratio;
      tone.connect(m).connect(o.frequency);
      const og = ctx.createGain(); og.gain.value = 0.3 / ratio;
      o.connect(og).connect(filter);
      o.start();
      return o;
    });
    tone.start();
    return { gain, tone, filter, level: 0, stop: () => { for (const o of oscs) o.stop(); tone.stop(); gain.disconnect(); } };
  }

  private bodySurface(p: THREE.Vector3): Surface {
    const inside = (b: { x0: number; x1: number; z0: number; z1: number }) => p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1 && p.y < 1.5;
    return this.game.world.surfaceAt(p, inside(HALL) || inside(STORE) ? 'wood' : 'stone');
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const s = settings.value, t = this.ctx.currentTime;
    // Faders are heard logarithmically: a squared slider feels even.
    this.master.gain.setTargetAtTime(s.volume * s.volume, t, 0.03);
    this.musicBus.gain.setTargetAtTime(s.music * s.music, t, 0.03);
    this.worldBus.gain.setTargetAtTime(s.effects * s.effects, t, 0.03);
    this.uiBus.gain.setTargetAtTime(s.effects * s.effects, t, 0.03);
    this.bedBus.gain.setTargetAtTime(s.ambience * s.ambience, t, 0.03);
  }

  private panner(ctx: AudioContext, at: THREE.Vector3): PannerNode {
    const p = ctx.createPanner();
    const L = ctx.listener;
    const near = L.positionX ? Math.hypot(at.x - L.positionX.value, at.y - L.positionY.value, at.z - L.positionZ.value) < HRTF_RANGE : false;
    p.panningModel = near ? 'HRTF' : 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 3;
    p.rolloffFactor = 1.1;
    p.maxDistance = 80;
    p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z;
    return p;
  }

  private layer(ctx: AudioContext, out: AudioNode, t0: number, layer: Layer, pitch: number, weight: number): number {
    const t = t0 + (layer.at ?? 0);
    const scale = layer.w ? 1 - layer.w + layer.w * weight : 1;
    const gain = (layer.gain ?? 1) * scale;
    if (gain <= 0.001) return 0;
    if ('syn' in layer) {
      const v: Voice = { ctx, out, t, gain, pitch: pitch * (layer.pitch ?? 1), noise: (k) => this.noise[k] };
      return (layer.at ?? 0) + SYNTHS[layer.syn](v, layer.p ?? {});
    }
    const ready = layer.s.filter((n) => this.library.has(n));
    const buf = this.library.get(ready[Math.floor(Math.random() * ready.length)] ?? '');
    if (!buf) return 0;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = pitch * (layer.pitch ?? 1) * (1 + (Math.random() * 2 - 1) * (layer.vary ?? 0.03));
    const g = ctx.createGain();
    g.gain.value = gain;
    let node: AudioNode = src;
    if (layer.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = layer.lp; node = node.connect(f); }
    node.connect(g).connect(out);
    src.start(t);
    return (layer.at ?? 0) + buf.duration / src.playbackRate.value;
  }

  private record(e: SoundEvent): void {
    this.log.push(e);
    if (this.log.length > LOG_MAX) this.log.splice(0, this.log.length - LOG_MAX);
  }
}

function worldRunning(): boolean {
  const k = appState.value.kind;
  return k !== 'paused' && k !== 'workshop' && k !== 'title' && k !== 'boot';
}

const round = (x: number): number => Math.round(x * 100) / 100;

// A room's impulse response: a few early reflections, then a noise tail that
// darkens as it dies (high frequencies die first in a real room).
function impulse(ctx: AudioContext, seconds: number, decay: number, pre: number): AudioBuffer {
  const rate = ctx.sampleRate, len = Math.floor(rate * seconds);
  const b = ctx.createBuffer(2, len, rate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const x = i / len;
      const tone = 0.15 + 0.85 * (1 - x);
      lp += ((Math.random() * 2 - 1) - lp) * tone;
      d[i] = i < pre * rate ? 0 : lp * Math.pow(1 - x, decay);
    }
    for (let k = 0; k < 6; k++) {
      const at = Math.floor((pre + 0.008 + k * 0.011 + Math.random() * 0.006) * rate);
      if (at < len) d[at] = (d[at] ?? 0) + (Math.random() < 0.5 ? -1 : 1) * (0.5 - k * 0.06);
    }
  }
  return b;
}

import SOURCES from './sources.json';
import { SYNTHS, type Noise } from './synth';
import { put, ramp } from './param';

// The score: one recorded track for each place and state, streamed from
// audio/music (never decoded whole: a three-minute stereo track is some 60 MB
// as samples). Each track plays through its own <audio> element into the
// graph; a slot keeps a second element for the moment it loops, when it
// crossfades into its own start. A place track that gives way to a fight is
// paused where it was and picks up from there afterwards; a fight and a clash
// start from the top.
//
// How a change sounds depends on what it changes to (FADES): a clash cuts in,
// a fight comes in fast, the way back to a place is slower, place to place is
// a long equal-power crossfade. The Aura Clash escalates with each exchange:
// its track opens from behind a low-pass and swells, and a taiko strikes
// each new exchange, harder each time.

export const SLOTS = ['title', 'compound', 'valley', 'pass', 'outskirts', 'city', 'fight', 'clash'] as const;
export type Slot = (typeof SLOTS)[number];
const COMBAT: ReadonlySet<Slot> = new Set(['fight', 'clash']);

export interface Credit { slot: Slot; title: string; author: string; license: string; page: string }
// What the in-game credits list: every track, its composer and its license.
export const MUSIC_CREDITS: readonly Credit[] = SLOTS.map((slot) => {
  const s = SOURCES.music[slot];
  return { slot, title: s.title, author: s.author, license: s.license, page: s.page };
});

// Seconds in for the track that starts, and out for the one it replaces.
const FADES = {
  first: { in: 5, out: 0 },
  loop: { in: 7, out: 7 },
  place: { in: 5, out: 5 },
  fight: { in: 0.9, out: 1.6 },
  clash: { in: 0.35, out: 0.8 },
  calm: { in: 3.5, out: 3 },
} as const;
type FadeKind = keyof typeof FADES;
// A loop starts its crossfade this long before the end.
const LOOP_LEAD = FADES.loop.in;
// The files sit at -18 LUFS (tools/score.mjs); 4 dB over unity puts the score
// clearly over the bed at the default faders.
const LEVEL = 1.6;

export interface ScoreChange { at: number; from: Slot | null; to: Slot; fade: FadeKind; fadeIn: number; fadeOut: number }
export interface ScoreView {
  slot: Slot | null;
  decks: { slot: Slot; gain: number; time: number; duration: number; playing: boolean }[];
  changes: ScoreChange[];
  loops: number;
  clash: { heat: number; filter: number; strikes: number };
  failed: Slot[];
}

interface Deck { slot: Slot; el: HTMLAudioElement; gain: GainNode; endsAt: number | null }

export class Score {
  private readonly bus: GainNode;
  private readonly duck: GainNode;
  private readonly filter: BiquadFilterNode;
  private readonly drums: GainNode;
  private readonly decks: Deck[] = [];
  private current: Deck | null = null;
  private heat = 0;
  private round = 0;
  private strikes = 0;
  private loops = 0;
  private hidden = false;
  private readonly failed = new Set<Slot>();
  readonly changes: ScoreChange[] = [];

  constructor(private ctx: AudioContext, out: AudioNode, private noise: (k: Noise) => AudioBuffer, private base: string) {
    this.bus = ctx.createGain();
    this.bus.gain.value = LEVEL;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 20000;
    this.filter.Q.value = 0.5;
    this.duck = ctx.createGain();
    this.bus.connect(this.filter).connect(this.duck).connect(out);
    this.drums = ctx.createGain();
    this.drums.connect(this.duck);
    // The fight and the clash are fetched now, so the first blow is not left waiting on the network.
    for (const s of ['fight', 'clash'] as const) this.deck(s, false);
  }

  get slot(): Slot | null { return this.current?.slot ?? null; }

  // Every frame. `want` is what should be playing; `duck` the level under a
  // cutscene or a menu (1 is full); `muffle` (0 to 1) closes the low-pass;
  // `clash` the exchange under way in an Aura Clash, if one is.
  update(want: Slot, duck: number, muffle: number, clash: { round: number; rounds: number } | null): void {
    const ctx = this.ctx, now = ctx.currentTime;
    if (this.current?.slot !== want) this.change(want);
    const cur = this.current;
    // A loop: into its own start on the slot's other element.
    if (cur && cur.endsAt === null && Number.isFinite(cur.el.duration) && cur.el.duration > LOOP_LEAD * 3 && cur.el.currentTime > cur.el.duration - LOOP_LEAD) {
      const next = this.deck(cur.slot, true, cur);
      next.el.currentTime = 0;
      this.loops++;
      this.fadeOut(cur, FADES.loop.out);
      this.fadeIn(next, FADES.loop.in);
      this.current = next;
    }
    // Decks whose fade has finished stop where they are.
    for (const d of this.decks) if (d.endsAt !== null && now >= d.endsAt) { d.el.pause(); d.endsAt = null; if (COMBAT.has(d.slot)) d.el.currentTime = 0; }

    // The clash: each exchange opens the filter further, raises the track and strikes a drum.
    const round = clash ? clash.round : 0;
    this.heat = clash ? Math.min(1, (round + 0.5) / (clash.rounds + 0.5)) : 0;
    if (clash && round > this.round) this.strike(round, clash.rounds);
    this.round = round;
    const shut = Math.max(muffle, clash ? 1 - this.heat : 0);
    put(this.filter.frequency, 20000 * Math.pow(500 / 20000, shut * 0.8));
    put(this.duck.gain, duck * (clash ? 0.78 + 0.22 * this.heat : 1));
  }

  // The tab went away (true) or came back: the elements stop with the context.
  suspend(hidden: boolean): void {
    this.hidden = hidden;
    for (const d of this.decks) {
      if (hidden) d.el.pause();
      else if (d === this.current || d.endsAt !== null) void d.el.play().catch(() => undefined);
    }
  }

  view(): ScoreView {
    const r = (x: number) => Math.round(x * 1000) / 1000;
    return {
      slot: this.slot,
      decks: this.decks.map((d) => ({ slot: d.slot, gain: r(d.gain.gain.value), time: r(d.el.currentTime), duration: r(d.el.duration || 0), playing: !d.el.paused })),
      changes: this.changes.map((c) => ({ ...c })),
      loops: this.loops,
      clash: { heat: r(this.heat), filter: Math.round(this.filter.frequency.value), strikes: this.strikes },
      failed: [...this.failed],
    };
  }

  private change(want: Slot): void {
    const from = this.current;
    const kind: FadeKind = !from ? 'first' : want === 'clash' ? 'clash' : want === 'fight' ? 'fight' : COMBAT.has(from.slot) ? 'calm' : 'place';
    const fade = FADES[kind];
    // A place track resumes where it stopped; a fight and a clash start over.
    const next = this.deck(want, true);
    if (COMBAT.has(want) && next.endsAt === null) next.el.currentTime = 0;
    if (from) this.fadeOut(from, fade.out);
    this.fadeIn(next, fade.in);
    this.current = next;
    this.changes.push({ at: Math.round(this.ctx.currentTime * 100) / 100, from: from?.slot ?? null, to: want, fade: kind, fadeIn: fade.in, fadeOut: fade.out });
    if (this.changes.length > 60) this.changes.shift();
  }

  // The slot's element to play: one not fading out, made on first use; `avoid` is the one looping away.
  private deck(slot: Slot, play: boolean, avoid?: Deck): Deck {
    const mine = this.decks.filter((d) => d.slot === slot && d !== avoid);
    let d = mine.find((x) => x.endsAt === null && x !== this.current) ?? mine.find((x) => x !== this.current) ?? null;
    if (!d) {
      const el = new Audio();
      el.preload = 'auto';
      el.src = `${this.base}assets/audio/music/${slot}.ogg`;
      el.addEventListener('error', () => this.failed.add(slot));
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      this.ctx.createMediaElementSource(el).connect(gain).connect(this.bus);
      d = { slot, el, gain, endsAt: null };
      this.decks.push(d);
    }
    if (play && !this.hidden) void d.el.play().catch(() => undefined);
    return d;
  }

  // Equal power: sin up, cos down, from wherever the gain is now.
  private fadeIn(d: Deck, secs: number): void {
    d.endsAt = null;
    if (!this.hidden) void d.el.play().catch(() => undefined);
    ramp(this.ctx, d.gain.gain, 1, secs);
  }

  private fadeOut(d: Deck, secs: number): void {
    d.endsAt = this.ctx.currentTime + secs + 0.05;
    ramp(this.ctx, d.gain.gain, 0, secs);
  }

  private strike(round: number, rounds: number): void {
    this.strikes++;
    const t = this.ctx.currentTime + 0.01, k = round / rounds;
    const v = (at: number, gain: number) => ({ ctx: this.ctx, out: this.drums, t: at, gain, pitch: 1, noise: this.noise });
    SYNTHS.taiko(v(t, 1), { f: 70, dur: 1.1, gain: 0.35 + 0.25 * k });
    // A flam before the last exchange's strike, and a second drum answering.
    if (round >= rounds) SYNTHS.taiko(v(t - 0.006, 1), { f: 180, dur: 0.25, gain: 0.18 });
    if (round > 1) SYNTHS.taiko(v(t + 0.21, 1), { f: 96, dur: 0.6, gain: 0.2 + 0.1 * k });
  }
}

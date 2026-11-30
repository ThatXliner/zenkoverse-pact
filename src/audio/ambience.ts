import { POND } from '../world/compound';
import { FALLS, WATER_Y } from '../world/valleyPlan';
import { SYNTHS, type Noise, type Voice } from './synth';
import type { Library } from './library';
import { BEDS, emptyWeights, type BedId, type BedWeights } from './places';
import { put } from './param';

// The world's ambience: one recorded stereo bed per place (audio/beds, a
// 30 s loop each), blended every frame by where the listener stands
// (places.ts), and the water as point sources: the stream at its nearest
// stretch, the falls where they land, both recordings, and the pond's
// lapping, synthesized. Under a roof everything outdoors is heard through
// the walls (low-passed and quieter) and the hall's room tone comes up, with
// its boards creaking; a temple bell sounds far off now and then at home.
//
// The beds are fetched after the first click (some 1.6 MB of Opus) and kept
// compressed; a bed is decoded only when the listener nears its place (some
// 11 MB as samples) and let go once it has been silent a while, so at most
// the two or three around the listener are held decoded at once.

export interface AmbienceView {
  indoors: number;
  // The beds' weights as heard now (the targets smoothed): they sum to about 1.
  weights: BedWeights;
  // Each bed's gain, and its loop's length once decoded (0 while it is not held).
  beds: Record<BedId, { gain: number; seconds: number; playing: boolean }>;
  water: { creek: boolean; falls: boolean };
  // Seconds of decoded bed audio held right now.
  heldSeconds: number;
  events: { bells: number; creaks: number; bubbles: number };
}

// Levels on top of the files' common loudness (-24 LUFS, tools/score.mjs):
// a bed sits some 6 dB under the score, and a room tone is quieter than a street.
const TRIM: Record<BedId, number> = { yard: 0.45, hall: 0.22, valley: 0.42, pass: 0.34, outskirts: 0.42, city: 0.52 };
const OUTDOORS: Record<BedId, boolean> = { yard: true, hall: false, valley: true, pass: true, outskirts: true, city: true };
// Seconds a silent bed stays decoded before it is let go.
const RELEASE_AFTER = 20;
// How fast a bed's weight follows the listener (per second): a teleport crossfades over a few seconds.
const FOLLOW = 0.9;

interface Loop {
  file: string;
  bytes: ArrayBuffer | null;
  buffer: AudioBuffer | null;
  decoding: boolean;
  src: AudioBufferSourceNode | null;
  gain: GainNode;
  level: number;
  // The audio clock when it fell silent.
  silentSince: number;
}

export class Ambience {
  private outside: GainNode;
  private outsideFilter: BiquadFilterNode;
  private room: GainNode;
  private beds: Record<BedId, Loop>;
  private creek: Loop;
  private falls: Loop;
  private pond: GainNode;
  private pondPanner: PannerNode;
  private streamPanner: PannerNode;
  private fallsPanner: PannerNode;
  private indoors = 0;
  private hush = 0;
  private home = 1;
  private nextBell = 0;
  private nextCreak = 0;
  private nextBubble = 0;
  readonly weights: BedWeights = emptyWeights();
  readonly counts = { bells: 0, creaks: 0, bubbles: 0 };

  constructor(private ctx: AudioContext, bed: AudioNode, private noise: (k: Noise) => AudioBuffer, private library: Library, base: string) {
    const now = ctx.currentTime;
    // Everything outdoors goes through one filter the walls close down.
    this.outsideFilter = ctx.createBiquadFilter();
    this.outsideFilter.type = 'lowpass';
    this.outsideFilter.frequency.value = 18000;
    this.outside = ctx.createGain();
    this.outsideFilter.connect(this.outside).connect(bed);
    this.room = ctx.createGain();
    this.room.connect(bed);

    const loop = (file: string, out: AudioNode): Loop => {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(out);
      return { file: `${base}assets/audio/beds/${file}.ogg`, bytes: null, buffer: null, decoding: false, src: null, gain, level: 0, silentSince: 0 };
    };
    this.beds = Object.fromEntries(BEDS.map((id) => [id, loop(id, OUTDOORS[id] ? this.outsideFilter : this.room)])) as Record<BedId, Loop>;

    this.streamPanner = this.placed(3, 1.3, 70);
    this.fallsPanner = this.placed(7, 1.1, 220);
    this.fallsPanner.positionX.value = FALLS.x; this.fallsPanner.positionY.value = WATER_Y + 2; this.fallsPanner.positionZ.value = -51.2;
    this.creek = loop('creek', this.streamPanner);
    this.falls = loop('falls', this.fallsPanner);

    // The pond: low lapping where the pond is, and a bubble now and then.
    this.pondPanner = this.placed(2.5, 1.6, 60);
    this.pondPanner.positionX.value = POND.center.x;
    this.pondPanner.positionY.value = POND.surfaceY;
    this.pondPanner.positionZ.value = POND.center.z;
    const lapBp = ctx.createBiquadFilter();
    lapBp.type = 'bandpass'; lapBp.frequency.value = 420; lapBp.Q.value = 0.8;
    this.lfo(0.31, 160, lapBp.frequency);
    this.pond = ctx.createGain();
    this.pond.gain.value = 0.12;
    const lapAm = ctx.createGain(); lapAm.gain.value = 0.6;
    this.lfo(0.45, 0.4, lapAm.gain);
    const lap = ctx.createBufferSource();
    lap.buffer = noise('pink'); lap.loop = true; lap.start(now, Math.random());
    lap.connect(lapBp).connect(lapAm).connect(this.pond).connect(this.pondPanner);

    this.nextBell = now + 20 + Math.random() * 20;
    this.nextCreak = now + 4;
    this.nextBubble = now + 2;
    void this.fetchAll();
  }

  // `target` is where the listener stands (places.ts); `indoors` how far
  // under a roof (0 to 1); `hush` (0 to 1) holds the bed down under a
  // cutscene or a clash; `stream` is the nearest point of running water.
  // Levels are smoothed here and written straight to their params (`put`),
  // never scheduled: an automation event a frame piles up.
  update(dt: number, target: BedWeights, indoors: number, hush: number, stream?: { x: number; y: number; z: number }): void {
    const ctx = this.ctx, now = ctx.currentTime;
    const k = (rate: number) => Math.min(1, dt * rate);
    this.indoors += (indoors - this.indoors) * k(3);
    this.hush += (hush - this.hush) * k(4);
    const i = this.indoors, quiet = 1 - this.hush * 0.7;
    put(this.outsideFilter.frequency, 18000 * Math.pow(650 / 18000, i));
    put(this.outside.gain, (1 - i * 0.62) * quiet);
    put(this.room.gain, quiet);
    if (stream) { put(this.streamPanner.positionX, stream.x); put(this.streamPanner.positionY, stream.y); put(this.streamPanner.positionZ, stream.z); }

    for (const id of BEDS) {
      const b = this.beds[id];
      b.level += (target[id] - b.level) * k(FOLLOW);
      if (b.level < 1e-3 && target[id] === 0) b.level = 0;
      this.weights[id] = Math.round(b.level * 1000) / 1000;
      // Equal power: the weights sum to 1, so their square roots keep the loudness level across a blend.
      put(b.gain.gain, Math.sqrt(b.level) * TRIM[id]);
      if (target[id] > 0 || b.level > 0) { b.silentSince = now; this.play(b); }
      else if (b.buffer && now - b.silentSince > RELEASE_AFTER) this.release(b);
    }
    // The water is where it runs: at home (the stream, the falls, the pond) and on the pass (its creek).
    this.home = this.weights.yard + this.weights.hall + this.weights.valley;
    put(this.creek.gain.gain, 0.55 * Math.min(1, this.home + this.weights.pass));
    put(this.falls.gain.gain, 0.8 * this.home);
    put(this.pond.gain, 0.12 * this.home);
    this.play(this.creek);
    this.play(this.falls);

    if (now >= this.nextBell) { if (this.home > 0.5) this.bell(now); this.nextBell = now + 45 + Math.random() * 40; }
    if (now >= this.nextBubble) { if (this.home > 0.5) { this.counts.bubbles++; SYNTHS.bubble(this.voice(this.pondPanner, now, 0.4), { f: 350 + Math.random() * 500 }); } this.nextBubble = now + 0.6 + Math.random() * 3.5; }
    if (now >= this.nextCreak) { if (i > 0.5) this.creak(now); this.nextCreak = now + 5 + Math.random() * 10; }
  }

  view(): AmbienceView {
    const g = (n: GainNode) => Math.round(n.gain.value * 1000) / 1000;
    let held = 0;
    for (const l of [...Object.values(this.beds), this.creek, this.falls]) held += l.buffer?.duration ?? 0;
    return {
      indoors: Math.round(this.indoors * 1000) / 1000,
      weights: { ...this.weights },
      beds: Object.fromEntries(BEDS.map((id) => { const b = this.beds[id]; return [id, { gain: g(b.gain), seconds: Math.round((b.buffer?.duration ?? 0) * 1000) / 1000, playing: !!b.src }]; })) as AmbienceView['beds'],
      water: { creek: !!this.creek.src, falls: !!this.falls.src },
      heldSeconds: Math.round(held),
      events: { ...this.counts },
    };
  }

  // What the listener hears of the placed water, by distance: the stream
  // and the falls (for the checks, which cannot listen).
  heard(listener: { x: number; y: number; z: number }): { stream: number; falls: number } {
    const at = (p: PannerNode) => Math.hypot(p.positionX.value - listener.x, p.positionY.value - listener.y, p.positionZ.value - listener.z);
    const fall = (p: PannerNode, d: number) => p.refDistance / (p.refDistance + p.rolloffFactor * (Math.max(d, p.refDistance) - p.refDistance));
    const r = (x: number) => Math.round(x * 1000) / 1000;
    const on = (l: Loop) => (l.src ? l.gain.gain.value : 0);
    return { stream: r(on(this.creek) * fall(this.streamPanner, at(this.streamPanner))), falls: r(on(this.falls) * fall(this.fallsPanner, at(this.fallsPanner))) };
  }

  // One request at a time, low priority: the beds wait behind everything the game asks for.
  private async fetchAll(): Promise<void> {
    for (const l of [this.creek, this.falls, ...BEDS.map((id) => this.beds[id])]) {
      try {
        const res = await fetch(l.file, { priority: 'low' } as RequestInit);
        if (res.ok) l.bytes = await res.arrayBuffer();
      } catch { /* the bed stays silent */ }
    }
  }

  // Starts a loop once its bytes are here, decoding them first if they are not held.
  private play(l: Loop): void {
    if (l.src || l.decoding || !l.bytes) return;
    if (!l.buffer) {
      l.decoding = true;
      // decodeAudioData takes the buffer it is given: hand it a copy, keep the bytes.
      this.ctx.decodeAudioData(l.bytes.slice(0)).then((b) => { l.buffer = b; }, () => { l.bytes = null; }).finally(() => { l.decoding = false; });
      return;
    }
    const s = this.ctx.createBufferSource();
    s.buffer = l.buffer;
    s.loop = true;
    s.connect(l.gain);
    s.start(this.ctx.currentTime, Math.random() * l.buffer.duration);
    l.src = s;
  }

  private release(l: Loop): void {
    l.src?.stop();
    l.src?.disconnect();
    l.src = null;
    l.buffer = null;
  }

  // A point source on the outdoor bus that fades with distance.
  private placed(ref: number, rolloff: number, max: number): PannerNode {
    const p = this.ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = ref;
    p.rolloffFactor = rolloff;
    p.maxDistance = max;
    p.connect(this.outsideFilter);
    return p;
  }

  private voice(out: AudioNode, t: number, gain: number, pitch = 1): Voice {
    return { ctx: this.ctx, out, t, gain, pitch, noise: this.noise };
  }

  private lfo(freq: number, depth: number, target: AudioParam): void {
    const o = this.ctx.createOscillator();
    o.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.value = depth;
    o.connect(g).connect(target);
    o.start(this.ctx.currentTime);
  }

  private bell(now: number): void {
    this.counts.bells++;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1400;
    lp.connect(this.outsideFilter);
    const b = this.library.get('impactBell_heavy_000');
    if (b) {
      const s = this.ctx.createBufferSource();
      s.buffer = b; s.playbackRate.value = 0.32;
      const g = this.ctx.createGain(); g.gain.value = 0.08;
      s.connect(g).connect(lp); s.start(now);
    }
    SYNTHS.shimmer(this.voice(lp, now, 1), { f: 146.83, dur: 6, gain: 0.05 });
  }

  private creak(now: number): void {
    const names = ['creak1', 'creak2', 'creak3'].filter((n) => this.library.has(n));
    const b = this.library.get(names[Math.floor(Math.random() * names.length)] ?? '');
    if (!b) return;
    this.counts.creaks++;
    const s = this.ctx.createBufferSource();
    s.buffer = b; s.playbackRate.value = 0.8 + Math.random() * 0.3;
    const g = this.ctx.createGain(); g.gain.value = 0.05 + Math.random() * 0.05;
    const p = this.ctx.createStereoPanner(); p.pan.value = Math.random() * 1.4 - 0.7;
    s.connect(g).connect(p).connect(this.room); s.start(now);
  }
}

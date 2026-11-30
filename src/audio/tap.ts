// A listening post on the mix, for the tools that cannot listen: the
// audition recorder (tools/record-mix.mjs) and the audio check. Made only
// when one of them asks (`game.audio.tap()`), never in play.
//
// A worklet measures every sample of the master output, the score and the
// bed: the master's sample peak since the last reset, and each one's RMS
// level every 100 ms on the audio clock. A MediaRecorder can record the
// master output, exactly what reaches the speakers.

export interface Levels { t: number; master: number; music: number; bed: number }

const WORKLET = `
class Meter extends AudioWorkletProcessor {
  constructor() { super(); this.n = 0; this.sum = [0, 0, 0]; this.peak = 0; }
  process(inputs) {
    for (let k = 0; k < 3; k++) {
      const chans = inputs[k] || [];
      for (const d of chans) for (let i = 0; i < d.length; i++) {
        const x = d[i];
        this.sum[k] += x * x / Math.max(1, chans.length);
        if (k === 0 && Math.abs(x) > this.peak) this.peak = Math.abs(x);
      }
    }
    this.n += 128;
    if (this.n >= sampleRate / 10) {
      const db = this.sum.map((s) => 10 * Math.log10(s / this.n + 1e-12));
      this.port.postMessage({ t: currentTime, db, peak: this.peak });
      this.n = 0; this.sum = [0, 0, 0];
    }
    return true;
  }
}
registerProcessor('zenko-meter', Meter);
`;

export class Tap {
  readonly levels: Levels[] = [];
  peak = 0;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];

  private constructor(private stream: MediaStream, node: AudioWorkletNode) {
    node.port.onmessage = (e: MessageEvent<{ t: number; db: number[]; peak: number }>) => {
      const r = (x: number) => Math.round(x * 10) / 10;
      this.peak = Math.max(this.peak, e.data.peak);
      this.levels.push({ t: Math.round(e.data.t * 100) / 100, master: r(e.data.db[0]!), music: r(e.data.db[1]!), bed: r(e.data.db[2]!) });
      if (this.levels.length > 6000) this.levels.splice(0, 1000);
    };
  }

  static async open(ctx: AudioContext, master: AudioNode, music: AudioNode, bed: AudioNode): Promise<Tap> {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const node = new AudioWorkletNode(ctx, 'zenko-meter', { numberOfInputs: 3, numberOfOutputs: 1, outputChannelCount: [1] });
    master.connect(node, 0, 0);
    music.connect(node, 0, 1);
    bed.connect(node, 0, 2);
    // A worklet runs only while something pulls on it: a silent path to the output.
    const mute = ctx.createGain();
    mute.gain.value = 0;
    node.connect(mute).connect(ctx.destination);
    const dest = ctx.createMediaStreamDestination();
    master.connect(dest);
    return new Tap(dest.stream, node);
  }

  // The master's peak starts over (a check reads it per stretch of play).
  reset(): void { this.peak = 0; this.levels.length = 0; }

  record(): void {
    this.chunks = [];
    this.recorder = new MediaRecorder(this.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 });
    this.recorder.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.recorder.start(1000);
  }

  // The recording as base64 WebM/Opus.
  async stop(): Promise<string> {
    const rec = this.recorder;
    if (!rec) return '';
    await new Promise<void>((done) => { rec.onstop = () => done(); rec.stop(); });
    this.recorder = null;
    const bytes = new Uint8Array(await new Blob(this.chunks, { type: 'audio/webm' }).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
}

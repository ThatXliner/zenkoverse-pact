#!/usr/bin/env node
// The sound board: every cue played one after another through the game's own
// mixer, recorded off the master in headless Chrome, so the cues can be
// auditioned and measured without opening the game. Writes, under
// captures/sound-board/:
//   sound-board.wav   the master output, as the speakers would get it
//   sound-board.ogg   the same, smaller, to listen to
//   sound-board.txt   where each cue starts, and its peak and loudness
//   sound-board.json  the same, for tools
// Each cue plays unplaced (as the player's own), alone, after the last has
// died away; a held cue (Electro's line) is held for two seconds and let go.
// Music and the ambience beds are muted. Peaks are after the master's
// compressor and limiter; at 0 dBFS a cue clips the output.
// Usage: node tools/record-cues.mjs [url] [--port 4421] [--only prefix,prefix] [--gap 0.5] [--out dir]
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, openSync, writeSync, closeSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { resolveTarget } from './lib/target.mjs';
import { loudness, samplePeak, truePeak } from './lib/loudness.mjs';

const { url, args, stop } = await resolveTarget();
const only = args.only ? args.only.split(',') : null;
const gap = +(args.gap ?? 0.5);
const out = resolve(args.out ?? 'captures/sound-board');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('crash', () => errors.push('the page crashed'));

// Whatever the game connects to its context's destination is copied into an
// AudioWorklet tap (off the main thread, so a busy page drops nothing), which
// posts stereo chunks stamped with the context frame they start on.
await page.addInitScript(() => {
  const connect = AudioNode.prototype.connect;
  const taps = new WeakMap();
  window.__rec = { chunks: [], rate: 0 };
  const worklet = `registerProcessor('tap', class extends AudioWorkletProcessor {
    constructor() { super(); this.buf = new Float32Array(8192); this.n = 0; this.at = 0; }
    process(inputs) {
      const i = inputs[0], L = i[0], R = i[1] ?? i[0];
      if (!L) return true;
      if (this.n === 0) this.at = currentFrame;
      for (let k = 0; k < L.length; k++) { this.buf[2 * (this.n + k)] = L[k]; this.buf[2 * (this.n + k) + 1] = R[k]; }
      this.n += L.length;
      if (this.n >= 4096) { this.port.postMessage({ at: this.at, pcm: this.buf.slice(0, this.n * 2) }); this.n = 0; }
      return true;
    }
  });`;
  AudioNode.prototype.connect = function (dest, ...rest) {
    const result = connect.call(this, dest, ...rest);
    // The game's live context only: a cue rendered offline (Audio.render) is not heard.
    if (dest instanceof AudioDestinationNode && dest.context instanceof AudioContext) {
      let bus = taps.get(dest);
      if (!bus) {
        const ctx = dest.context;
        bus = ctx.createGain();
        taps.set(dest, bus);
        window.__rec.rate = ctx.sampleRate;
        window.__rec.ctx = ctx;
        void ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([worklet], { type: 'text/javascript' }))).then(() => {
          const node = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
          node.port.onmessage = (e) => window.__rec.chunks.push(e.data);
          connect.call(bus, node);
          connect.call(node, dest);
        });
      }
      connect.call(this, bus, ...rest);
    }
    return result;
  };
});

const api = (fn, ...a) => page.evaluate(([f, ...rest]) => new Function('g', 'a', `return (${f})(g, ...a)`)(window.game, rest), [fn.toString(), ...a]);
await page.goto(`${url}?debug`);
await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
await page.waitForFunction(() => document.activeElement?.textContent === 'Begin', null, { timeout: 20000 });
await page.keyboard.press('Enter');
await page.locator('.card', { hasText: 'Recoil' }).click();
await page.getByRole('button', { name: 'Skip tutorial' }).click();
await page.waitForFunction(() => window.game.state() === 'explore', null, { timeout: 10000 });
await page.waitForFunction(() => { const a = window.game.audio(); return a.library.total > 0 && a.library.loaded + a.library.failed >= a.library.total; }, null, { timeout: 60000 });
await api((g) => { g.god(true); g.teleport('courtyard'); g.setting('music', 0); g.setting('ambience', 0); g.setting('effects', 1); g.setting('volume', 1); });
await page.waitForTimeout(1500);

// The recording is pulled out of the page as it grows (as base64 floats, a
// few chunks at a time), into a raw file here, each chunk at its own frame.
// It starts now: `f0` is the context frame the file's first sample is.
const rawPath = join(out, 'sound-board.f32');
const raw = openSync(rawPath, 'w');
const rate = await page.evaluate(() => window.__rec.rate);
const f0 = await page.evaluate(() => { window.__rec.chunks = []; return Math.round(window.__rec.ctx.currentTime * window.__rec.rate); });
let frames = 0;
const drain = async () => {
  for (;;) {
    const got = await page.evaluate(() => {
      const c = window.__rec.chunks.splice(0, 32);
      return { more: window.__rec.chunks.length > 0, chunks: c.map((x) => {
        const bytes = new Uint8Array(x.pcm.buffer);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return { at: x.at, b64: btoa(bin) };
      }) };
    });
    for (const c of got.chunks) {
      const at = c.at - f0;
      if (at < 0) continue;
      const buf = Buffer.from(c.b64, 'base64');
      writeSync(raw, buf, 0, buf.length, at * 8);
      frames = Math.max(frames, at + buf.length / 8);
    }
    if (!got.more) return;
  }
};
const frameNow = () => page.evaluate(() => Math.round(window.__rec.ctx.currentTime * window.__rec.rate));

const names = (await api((g) => g.audioCues())).filter((n) => !only || only.some((p) => n.startsWith(p)));
const lengths = await page.evaluate(async (ns) => { const o = {}; for (const n of ns) o[n] = (await window.game.audioRender(n))?.seconds ?? 1; return o; }, names);
const index = [];
console.log(`recording ${names.length} cues`);
for (const name of names) {
  const held = (await api((g, n) => g.audioCue?.(n), name))?.loop ?? false;
  const at = (await frameNow()) - f0;
  let seconds = Math.min(6, lengths[name] || 1);
  if (held) {
    seconds = 2.2;
    const t = Date.now();
    while (Date.now() - t < 2000) { await api((g, n) => g.game.audio.hold(n), name); await page.waitForTimeout(50); }
    await api((g, n) => g.game.audio.release(n), name);
  } else await api((g, n) => g.game.audio.play(n), name);
  const takes = await api((g, n) => { const e = g.game.audio.log.filter((x) => x.cue === n).at(-1); return e?.takes ?? []; }, name);
  index.push({ cue: name, at, seconds, takes });
  await page.waitForTimeout((seconds + gap) * 1000);
  await drain();
}
await page.waitForTimeout(500);
await drain();
closeSync(raw);

// Measure each cue's stretch of the recording, from the WAV-to-be.
const bytes = readFileSync(rawPath);
const all = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
const L = new Float32Array(frames), R = new Float32Array(frames);
for (let i = 0; i < frames; i++) { L[i] = all[2 * i]; R[i] = all[2 * i + 1]; }
const rows = index.map((c) => {
  const a = Math.max(0, c.at), b = Math.min(frames, a + Math.round((c.seconds + gap * 0.8) * rate));
  const seg = [L.subarray(a, b), R.subarray(a, b)];
  const l = loudness(seg, rate);
  return { cue: c.cue, start: +(a / rate).toFixed(3), seconds: c.seconds, peak: +samplePeak(seg).toFixed(1), truePeak: +truePeak(seg).toFixed(1), momentary: +l.momentary.toFixed(1), integrated: +l.integrated.toFixed(1), takes: c.takes };
});
const wav = join(out, 'sound-board.wav');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(rate), '-ac', '2', '-i', rawPath, '-c:a', 'pcm_s16le', wav]);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-c:a', 'libopus', '-b:a', '160k', join(out, 'sound-board.ogg')]);
rmSync(rawPath);
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(3).padStart(6, '0')}`;
const lines = [`# ${rows.length} cues, ${mmss(frames / rate)} at ${rate} Hz. Peak and true peak in dBFS after the master limiter; loudness in LUFS (momentary = loudest 400 ms).`, '# start      cue                          peak   tpeak  moment  integ  takes'];
for (const r of rows) lines.push(`${mmss(r.start)}  ${r.cue.padEnd(28)} ${String(r.peak).padStart(6)} ${String(r.truePeak).padStart(6)} ${String(r.momentary).padStart(7)} ${String(r.integrated).padStart(6)}  ${r.takes.join(' ')}`);
writeFileSync(join(out, 'sound-board.txt'), lines.join('\n') + '\n');
writeFileSync(join(out, 'sound-board.json'), JSON.stringify({ rate, seconds: frames / rate, cues: rows }, null, 1));
const clipped = rows.filter((r) => r.peak >= -0.01);
console.log(`wrote ${wav} (${mmss(frames / rate)}), ${join(out, 'sound-board.ogg')}, ${join(out, 'sound-board.txt')}`);
console.log(clipped.length ? `CLIPPED: ${clipped.map((r) => `${r.cue} ${r.peak}`).join(', ')}` : 'no cue clipped the master');
if (errors.length) console.log(`page errors: ${errors.slice(0, 5).join(' | ')}`);
await browser.close();
stop();

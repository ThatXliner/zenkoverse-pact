#!/usr/bin/env node
// Finds the separate sounds in a recording, so one file of twenty footsteps
// becomes twenty takes. tools/build-assets.mjs cuts the sound pack's takes
// with `pickTakes`; run alone it lists what it hears, to choose a section:
// when each sound starts, how long it rings, how loud it peaks.
// Usage: node tools/find-takes.mjs <file> [--from s] [--to s] [--gap s] [--rise dB]
//   --gap    sounds starting closer than this to the last are part of it (default 0.25)
//   --rise   how far above the noise floor a sound must climb to count (default 18)
import { execFileSync } from 'node:child_process';
import { parseArgs } from './lib/target.mjs';

const HOP = 0.005;

// A 10 ms RMS envelope every 5 ms, in dB, of the recording folded to mono.
export function envelope(path) {
  const rate = 48000;
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const x = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));
  const hop = rate * HOP, win = rate * 0.01;
  const env = [];
  for (let i = 0; i + win < x.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + win; j++) s += x[j] * x[j];
    env.push(10 * Math.log10(s / win + 1e-12));
  }
  const sorted = [...env].sort((a, b) => a - b);
  return { env, floor: sorted[Math.floor(sorted.length * 0.1)], seconds: env.length * HOP };
}

// Where sounds start: the envelope above the floor by `rise` and jumping
// well above where it was 40 ms before. A jump closer than `gap` to the
// last start is part of that sound (a step on gravel crunches several times).
export function findTakes({ env, floor }, { from = 0, to = Infinity, gap = 0.25, rise = 18, max = 1.2 } = {}) {
  const on = floor + rise;
  const starts = [];
  const first = Math.max(0, Math.floor(from / HOP)), last = Math.min(env.length, Math.floor(to / HOP));
  for (let i = first; i < last; i++) {
    const before = Math.min(...env.slice(Math.max(0, i - 8), i + 1));
    if (env[i] > on && env[i] - before > rise * 0.5 && (!starts.length || i - starts.at(-1) >= gap / HOP)) starts.push(i);
  }
  return starts.map((s, k) => measure(env, floor, rise, s, Math.min(last, starts[k + 1] ?? Infinity, s + Math.round(max / HOP))));
}

// The takes a sound pack keeps from one section: every sound found there,
// or the `n` loudest, each running until it dies away, `max` seconds, or
// the next kept take, whichever is first.
export function pickTakes(e, { from = 0, to = Infinity, gap = 0.25, rise = 18, max = 1.2, n = Infinity } = {}) {
  let found = findTakes(e, { from, to, gap, rise, max: 30 });
  if (found.length > n) found = [...found].sort((a, b) => b.peak - a.peak).slice(0, n).sort((a, b) => a.start - b.start);
  const last = Math.min(e.env.length, Math.floor(to / HOP));
  return found.map((t, k) => {
    const s = Math.round(t.start / HOP) + 2;
    const next = found[k + 1] ? Math.round(found[k + 1].start / HOP) - 2 : last;
    return measure(e.env, e.floor, rise, s, Math.min(next, s + Math.round(max / HOP)));
  });
}

// One sound from frame `s` to at most `limit`: it ends where it has died
// into the floor, or 40 dB under its peak. It starts 10 ms early to keep its front edge.
function measure(env, floor, rise, s, limit) {
  let peak = -Infinity;
  for (let j = s; j < limit; j++) peak = Math.max(peak, env[j]);
  let end = limit;
  for (let j = limit - 1; j > s; j--) if (env[j] > Math.max(floor + rise * 0.4, peak - 40)) { end = j + 1; break; }
  const start = Math.max(0, s - 2);
  return { start: +(start * HOP).toFixed(3), dur: +((end - start) * HOP).toFixed(3), peak: +(peak + 3).toFixed(1) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { args, positional } = parseArgs(process.argv.slice(2));
  if (!positional[0]) { console.error('usage: node tools/find-takes.mjs <file> [--from s] [--to s] [--gap s] [--rise dB]'); process.exit(1); }
  const e = envelope(positional[0]);
  for (const t of findTakes(e, { from: +(args.from ?? 0), to: args.to ? +args.to : Infinity, gap: +(args.gap ?? 0.25), rise: +(args.rise ?? 18) })) console.log(`${t.start.toFixed(3)}\t${t.dur.toFixed(3)}\t${t.peak.toFixed(1)} dB`);
}

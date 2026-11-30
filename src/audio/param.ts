// AudioParam helpers the mixer, the score and the bed share.

// An equal-power fade of `p` to `to` over `secs`, from wherever it is now:
// a quarter sine up, a quarter cosine down.
const CURVE = 64;
export function ramp(ctx: AudioContext, p: AudioParam, to: number, secs: number): void {
  const now = ctx.currentTime, from = p.value;
  p.cancelScheduledValues(now);
  p.setValueAtTime(from, now);
  if (secs <= 0.02 || Math.abs(to - from) < 1e-4) { p.setValueAtTime(to, now + 0.01); return; }
  const c = new Float32Array(CURVE);
  for (let i = 0; i < CURVE; i++) {
    const x = i / (CURVE - 1);
    c[i] = to > from ? from + (to - from) * Math.sin((x * Math.PI) / 2) : to + (from - to) * Math.cos((x * Math.PI) / 2);
  }
  p.setValueCurveAtTime(c, now + 0.005, secs);
}

// Writes a per-frame level only when it has moved. Levels that follow the
// listener are set straight, never scheduled: an automation event a frame piles up.
export function put(p: AudioParam, v: number): void {
  if (Math.abs(p.value - v) > Math.abs(v) * 0.002 + 1e-5) p.value = v;
}

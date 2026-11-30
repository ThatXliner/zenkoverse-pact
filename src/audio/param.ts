// AudioParam helpers the mixer, the score and the bed share.

// An equal-power fade of `p` to `to` over `secs`, from wherever it is now:
// a quarter sine up, a quarter cosine down, as a chain of short linear
// ramps. Not setValueCurveAtTime: Firefox refuses any later event while a
// curve is running, and cancelScheduledValues does not clear a curve that
// has already begun, so the next fade threw inside the frame.
const STEPS = 16;
export function ramp(ctx: AudioContext, p: AudioParam, to: number, secs: number): void {
  const now = ctx.currentTime, from = p.value;
  p.cancelScheduledValues(now);
  p.setValueAtTime(from, now);
  if (secs <= 0.02 || Math.abs(to - from) < 1e-4) { p.linearRampToValueAtTime(to, now + 0.01); return; }
  for (let i = 1; i <= STEPS; i++) {
    const x = i / STEPS;
    const v = to > from ? from + (to - from) * Math.sin((x * Math.PI) / 2) : to + (from - to) * Math.cos((x * Math.PI) / 2);
    p.linearRampToValueAtTime(v, now + secs * x);
  }
}

// Writes a per-frame level only when it has moved. Levels that follow the
// listener are set straight, never scheduled: an automation event a frame piles up.
export function put(p: AudioParam, v: number): void {
  if (Math.abs(p.value - v) > Math.abs(v) * 0.002 + 1e-5) p.value = v;
}

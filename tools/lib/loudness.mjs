// Loudness as ITU-R BS.1770 measures it: each channel through the K-weighting
// filter (a high shelf for the head, a high-pass under the voice), then the
// mean square over 400 ms windows every 100 ms. `momentary` is the loudest
// window (what a one-shot is levelled by), `integrated` the gated mean over
// the whole (what a longer passage is judged by), `peak` the largest sample
// after 4x oversampling (an estimate of true peak).

function biquad(b0, b1, b2, a1, a2) {
  return (x) => {
    const y = new Float32Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  };
}

function kWeight(rate) {
  // The coefficients for any rate, as libebur128 derives them.
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan(Math.PI * f0 / rate);
  const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf = biquad((Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0);
  f0 = 38.13547087602444; Q = 0.5003270373238773;
  K = Math.tan(Math.PI * f0 / rate);
  a0 = 1 + K / Q + K * K;
  const hp = biquad(1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0);
  return (x) => hp(shelf(x));
}

const lufs = (ms) => -0.691 + 10 * Math.log10(ms + 1e-20);

// `channels` is an array of Float32Arrays at `rate`.
export function loudness(channels, rate) {
  const k = kWeight(rate);
  const sq = channels.map((c) => { const y = k(c); for (let i = 0; i < y.length; i++) y[i] *= y[i]; return y; });
  const len = channels[0].length, win = Math.round(rate * 0.4), hop = Math.round(rate * 0.1);
  // Running sums make each window cheap; a clip shorter than a window is one window, padded with silence.
  const prefix = new Float64Array(len + 1);
  for (let i = 0; i < len; i++) { let s = 0; for (const c of sq) s += c[i]; prefix[i + 1] = prefix[i] + s; }
  const blocks = [];
  for (let s = 0; s === 0 || s + win <= len; s += hop) blocks.push((prefix[Math.min(len, s + win)] - prefix[s]) / win);
  const momentary = lufs(Math.max(...blocks));
  const loud = blocks.filter((b) => lufs(b) > -70);
  const mean = (bs) => bs.reduce((a, b) => a + b, 0) / Math.max(1, bs.length);
  const gate = lufs(mean(loud)) - 10;
  const integrated = loud.length ? lufs(mean(loud.filter((b) => lufs(b) > gate))) : -Infinity;
  return { momentary, integrated, peak: truePeak(channels) };
}

// The largest sample in dBFS after 4x oversampling with a windowed sinc.
export function truePeak(channels) {
  const taps = 8, kernel = [];
  for (let p = 1; p < 4; p++) {
    const k = [];
    for (let t = -taps + 1; t <= taps; t++) {
      const x = t - p / 4;
      const w = 0.5 + 0.5 * Math.cos(Math.PI * x / taps);
      k.push(x === 0 ? 1 : (Math.sin(Math.PI * x) / (Math.PI * x)) * w);
    }
    kernel.push(k);
  }
  let peak = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) {
    peak = Math.max(peak, Math.abs(c[i]));
    for (const k of kernel) {
      let s = 0;
      for (let j = 0; j < k.length; j++) { const v = c[i + j - taps + 1]; if (v !== undefined) s += v * k[j]; }
      if (Math.abs(s) > peak) peak = Math.abs(s);
    }
  }
  return 20 * Math.log10(peak + 1e-12);
}

export function samplePeak(channels) {
  let peak = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
  return 20 * Math.log10(peak + 1e-12);
}

#!/usr/bin/env node
// Each stage of the journey has its own light (src/render/env.ts `MOODS`):
// the sun's angle and colour, the sky's fill, the haze and the painted sky.
// This checks, through the `?debug` api only, that:
// - the Academy, the valley, the pass, the outskirts and the city each stand
//   in a light of their own, and the light depends on where the player
//   stands, not on the camera: the top-down view and the one over the
//   shoulder read the same values, at each stage and partway across a border;
// - walking from the bus stop into the city with real held keys turns the
//   light over many metres, a little each frame, with no frame jumping.
// It saves a strip of frames from that walk (`border-strip.jpg`).
// Usage: node tools/check-mood.mjs [url] [--port 4173] [--out captures/mood-check]
// Without a url it serves dist/ (run `npm run build` first).
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { resolveTarget } from './lib/target.mjs';

const { url, args, stop } = await resolveTarget();
const out = args.out ?? 'captures/mood-check';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|WebGL|GPU stall|Automatic fallback|WebSocket/.test(m.text())) errors.push(`console: ${m.text()}`); });
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); return ok; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (fn, arg) => page.evaluate(([src, a]) => (0, eval)(src)(window.game, a), [fn.toString(), arg]);

// The light as one vector, each part on a comparable scale.
const MOOD_VEC = `(m) => [...m.sun, ...m.sunColor, m.sunIntensity / 3, ...m.sky, ...m.ground, ...m.fogColor, m.fogDensity * 300, ...m.horizon, ...m.mid, ...m.zenith]`;
const mood = () => page.evaluate((src) => { const m = window.game.mood(); return { v: (0, eval)(src)(m), stages: m.stages }; }, MOOD_VEC);
const dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));

console.log('boot and leave the title with real clicks');
await page.goto(`${url}?debug`);
await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
await page.waitForFunction(() => document.activeElement?.textContent === 'Begin', null, { timeout: 60000 });
await page.getByRole('button', { name: 'Begin', exact: true }).click();
await page.locator('.card', { hasText: 'Recoil' }).click();
await page.getByRole('button', { name: 'Skip tutorial' }).click();
await page.waitForFunction(() => window.game.state() === 'explore', null, { timeout: 8000 });
await api((g) => g.god(true));

// Reads the light at a spot in both views; the frames run in real time between reads.
async function bothViews(where) {
  await api((g, w) => { g.teleport(w); g.camera('top'); }, where);
  await wait(500);
  const top = await mood();
  await api((g) => { g.camera('third'); g.look(Math.PI * 0.85, -0.05); });
  await wait(500);
  const third = await mood();
  await api((g) => g.camera('top'));
  return { top, third };
}

console.log('each stage has its own light, the same in every view');
const STAGES = [['courtyard', 'compound'], ['road', 'valley'], ['tarn', 'pass'], ['busstop', 'outskirts'], ['city:plaza', 'city']];
const at = {};
for (const [spot, stage] of STAGES) {
  const { top, third } = await bothViews(spot);
  at[stage] = top.v;
  check(top.stages[stage] > 0.99, `${spot} stands in the light of the ${stage} (${(top.stages[stage] * 100).toFixed(1)}%)`);
  check(dist(top.v, third.v) < 1e-6, `${spot}: the top-down view and the one over the shoulder read the same light (apart by ${dist(top.v, third.v).toExponential(1)})`);
}
for (let i = 0; i < STAGES.length; i++) for (let j = i + 1; j < STAGES.length; j++) {
  const a = STAGES[i][1], b = STAGES[j][1], d = dist(at[a], at[b]);
  check(d > 0.02, `the ${a} and the ${b} differ (${d.toFixed(3)})`);
}

// The road from the bus stop round the bend into the city's main road (city metres from its origin).
const W = await api((g) => g.world());
const C = W.origins.city;
const route = [[66, 500], [66, 516], [66.6, 520.5], [68.4, 524.2], [71.2, 526.9], [75, 528], [C[0] - 66, C[2] + 23], [C[0] - 36, C[2] + 23]];
const border = W.bounds.city.x0;

console.log('partway across the border, the same in every view');
for (const dx of [-8, 0, 8]) {
  const p = [border + dx, 20, C[2] + 23];
  const { top, third } = await bothViews(p);
  check(dist(top.v, third.v) < 1e-6, `${dx >= 0 ? '+' : ''}${dx} m from the border (city ${(top.stages.city * 100).toFixed(0)}%): both views read the same light`);
}

const KEYS = { n: 'KeyW', s: 'KeyS', e: 'KeyD', w: 'KeyA' };
// Walks the route with real held keys in the top-down view, sprinting.
async function walk(onStep) {
  const held = new Set();
  const hold = async (want) => {
    for (const k of [...held]) if (!want.has(k)) { await page.keyboard.up(k); held.delete(k); }
    for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
  };
  const pos = () => api((g) => { const p = g.game.player.position; return [p.x, p.z]; });
  let [fx, fz] = await pos(), reached = 0;
  for (const [tx, tz] of route) {
    const t0 = Date.now(), lx = tx - fx, lz = tz - fz, ll = Math.hypot(lx, lz) || 1;
    for (;;) {
      const [x, z] = await pos();
      if (onStep) await onStep(x, z);
      if (Math.hypot(tx - x, tz - z) < 1.4) { reached++; break; }
      if (Date.now() - t0 > 30000) break;
      const u = Math.min(ll, Math.max(0, ((x - fx) * lx + (z - fz) * lz) / ll) + 2.5);
      const dx = fx + (lx / ll) * u - x, dz = fz + (lz / ll) * u - z, len = Math.hypot(dx, dz) || 1;
      const want = new Set(['ShiftLeft']);
      if (Math.abs(dx) / len > 0.38) want.add(dx > 0 ? KEYS.e : KEYS.w);
      if (Math.abs(dz) / len > 0.38) want.add(dz > 0 ? KEYS.s : KEYS.n);
      await hold(want);
      await wait(50);
    }
    [fx, fz] = [tx, tz];
  }
  await hold(new Set());
  return reached === route.length;
}

console.log('walking from the bus stop into the city, the light turns over distance');
{
  await api((g) => { g.teleport('busstop'); g.camera('top'); });
  await wait(600);
  // Every frame's light and where the player stood, from requestAnimationFrame in the page.
  await page.evaluate((src) => {
    const vec = (0, eval)(src), s = window.__mood = { list: [], on: true };
    const loop = () => { if (!s.on) return; const p = window.game.game.player.position, m = window.game.mood(); s.list.push([p.x, p.z, m.stages.city, vec(m)]); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }, MOOD_VEC);
  const ok = await walk();
  const list = await page.evaluate(() => { window.__mood.on = false; return window.__mood.list; });
  check(ok, `the walk reaches the city's main road (${list.length} frames)`);
  const first = list[0][3], last = list.at(-1)[3], whole = dist(first, last);
  check(list[0][2] < 0.01 && list.at(-1)[2] > 0.99, `it starts in the outskirts' light and ends in the city's (city ${(list[0][2] * 100).toFixed(1)}% to ${(list.at(-1)[2] * 100).toFixed(1)}%)`);
  // mood() reports the light drawn last frame: pair each frame's light with the frame before's place.
  let worst = 0, worstAt = null;
  for (let i = 1; i < list.length; i++) { const d = dist(list[i][3], list[i - 1][3]); if (d > worst) { worst = d; worstAt = list[i]; } }
  check(worst < whole * 0.05, `no frame jumps: the largest change in one frame is ${(100 * worst / whole).toFixed(2)}% of the whole turn${worstAt ? ` (at ${worstAt[0].toFixed(1)}, ${worstAt[1].toFixed(1)})` : ''}`);
  const share = list.map(([x, z, , v]) => [x, z, dist(v, first) / whole]);
  const a = share.find((s) => s[2] > 0.1), b = share.find((s) => s[2] > 0.9);
  const metres = a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
  const frames = a && b ? share.indexOf(b) - share.indexOf(a) : 0;
  check(metres > 12 && frames > 30, `the turn from 10% to 90% takes ${metres.toFixed(1)} m and ${frames} frames of walking`);
}

console.log('the same walk as a strip of frames');
{
  await api((g) => { g.teleport('busstop'); g.camera('top'); });
  await wait(600);
  const shots = [];
  let lastX = -Infinity;
  const start = border - 30;
  await walk(async (x, z) => {
    if (shots.length >= 8 || z < 526 || x < start || x - lastX < 7.5) return;
    lastX = x;
    const city = await api((g) => g.mood().stages.city);
    shots.push({ buf: await page.screenshot({ animations: 'disabled' }), label: `x ${x.toFixed(0)} · city ${(city * 100).toFixed(0)}%` });
  });
  const w = 480, h = 270, lh = 26, cols = 4, rows = Math.ceil(shots.length / cols);
  const parts = [];
  for (const [i, s] of shots.entries()) {
    const left = (i % cols) * w, top = Math.floor(i / cols) * (h + lh);
    parts.push({ input: Buffer.from(`<svg width="${w}" height="${lh}"><rect width="100%" height="100%" fill="#222"/><text x="8" y="18" font-family="Helvetica" font-size="15" fill="#eee">${i + 1}. ${s.label}</text></svg>`), left, top });
    parts.push({ input: await sharp(s.buf).resize(w, h).toBuffer(), left, top: top + lh });
  }
  const file = join(out, 'border-strip.jpg');
  if (shots.length) await sharp({ create: { width: cols * w, height: rows * (h + lh), channels: 3, background: '#111' } }).composite(parts).jpeg({ quality: 88 }).toFile(file);
  check(shots.length >= 6, `${shots.length} frames across the border saved to ${file}`);
}

for (const e of [...errors, ...(await page.evaluate(() => window.game.errors))]) failures.push(e), console.log('  ERROR', e);
await browser.close();
stop();
console.log(failures.length ? `\n${failures.length} failed` : '\nall ok');
process.exit(failures.length ? 1 : 0);

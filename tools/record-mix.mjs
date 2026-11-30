#!/usr/bin/env node
// An audition of the mix, since an agent cannot listen: drives the built game
// in headless Chrome along a fixed route (the title, the compound yard, the
// hall, the valley and the falls, the pass, the outskirts, a walk across the
// border into the city, the city, a fight, an Aura Clash) and records the
// master output (`game.audio.tap()`, exactly what reaches the speakers).
//
// Writes to captures/audio-mix/<time>/: mix.wav (the recording), frames/ (one
// screenshot a stop, one a second on the border walk), strip.png, mix.mp4
// (the frames over the sound), and report.json with the measurements:
// integrated loudness, true peak and loudness range of the whole (ffmpeg
// ebur128), each stop's short-term loudness and the score and bed levels the
// game measured there, and the bed and master levels across the border.
// Usage: node tools/record-mix.mjs [url] [--port 4411] [--out captures/audio-mix]
import { chromium } from 'playwright';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { resolveTarget } from './lib/target.mjs';

const { url, args, stop } = await resolveTarget();
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const out = resolve(args.out ?? 'captures/audio-mix', stamp);
const frames = join(out, 'frames');
mkdirSync(frames, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|WebGL|GPU stall|Automatic fallback/.test(m.text())) errors.push(`console: ${m.text()}`); });
const api = (fn, arg) => page.evaluate(([src, a]) => (0, eval)(src)(window.game, a), [fn.toString(), arg]);
const wait = (ms) => page.waitForTimeout(ms);
const now = () => api((g) => g.audio().time);

await page.goto(`${url}?debug`);
await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
await page.waitForFunction(() => document.activeElement?.textContent === 'Begin', null, { timeout: 60000 });
// Enter on Begin is the gesture that starts the sound; the tap records from right after it.
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.game.audio().state === 'running', null, { timeout: 10000 });
await page.evaluate(async () => { const t = await window.game.game.audio.tap(); t.reset(); t.record(); window.__t0 = window.game.audio().time; });
const t0 = await page.evaluate(() => window.__t0);

const stops = [];
let frameN = 0;
const shot = async (name) => {
  const file = join(frames, `${String(++frameN).padStart(3, '0')}-${name}.png`);
  await page.screenshot({ path: file, animations: 'disabled' });
  return { file, at: (await now()) - t0 };
};
// Holds a stop for `secs`, with a frame halfway, and notes what the mix was doing.
async function hold(name, secs, setup) {
  if (setup) await setup();
  const from = (await now()) - t0;
  await wait((secs * 1000) / 2);
  const frame = await shot(name);
  await wait((secs * 1000) / 2);
  const v = await api((g) => { const a = g.audio(); return { place: a.place, want: a.want, slot: a.score?.slot, weights: a.ambience?.weights, rooms: a.rooms }; });
  stops.push({ name, from, to: (await now()) - t0, frames: [frame], ...v });
  console.log(`  ${name.padEnd(14)} ${from.toFixed(1)}-${((await now()) - t0).toFixed(1)} s  score ${v.slot}  place ${v.place}`);
}

console.log('recording the route');
await hold('title', 10);
await page.locator('.card', { hasText: 'Recoil' }).click();
await page.getByRole('button', { name: 'Skip tutorial' }).click();
await page.waitForFunction(() => window.game.state() === 'explore', null, { timeout: 8000 });
await api((g) => { g.god(true); g.camera('third'); });
await hold('courtyard', 14, () => api((g) => { g.teleport('courtyard'); g.look(0, 0); }));
await hold('hall', 10, () => api((g) => g.teleport('hall')));
await hold('valley', 14, () => api((g) => { g.teleport('field'); g.look(Math.PI, 0); }));
await hold('falls', 8, () => api((g) => g.teleport('falls')));
await hold('pass', 14, () => api((g) => g.teleport('teahouse')));
await hold('outskirts', 12, () => api((g) => g.teleport('busstop')));

// The border: from the outskirts' road along +x into the city's main road, on foot.
const entrance = await api((g) => g.world().spawns['city:entrance']);
const border = { name: 'border walk', from: 0, to: 0, frames: [], x: [] };
{
  await api((g, p) => { g.teleport([p[0] - 30, p[1] + 0.3, p[2]]); g.look(-Math.PI / 2, 0); }, entrance);
  await wait(4000);
  border.from = (await now()) - t0;
  await api((g) => g.hold('forward', true));
  for (let i = 0; i < 12; i++) {
    await wait(1000);
    const s = await api((g) => { const p = g.game.player.position; const a = g.audio(); return { x: p.x, weights: a.ambience?.weights, slot: a.score?.slot }; });
    border.x.push({ at: (await now()) - t0, dx: Math.round((s.x - entrance[0]) * 10) / 10, weights: s.weights, slot: s.slot });
    border.frames.push(await shot('border'));
  }
  await api((g) => g.hold('forward', false));
  border.to = (await now()) - t0;
  stops.push(border);
  console.log(`  border walk    ${border.from.toFixed(1)}-${border.to.toFixed(1)} s  from ${border.x[0]?.dx} m to ${border.x.at(-1)?.dx} m of the city's entrance`);
}
await hold('city', 14, () => api((g) => g.teleport('city:plaza')));
await hold('fight', 16, () => api((g) => { g.teleport('ring'); g.encounter('sparring'); }));
await api((g) => g.game.encounters.reset());
await wait(5000);
// The Master in the hall: her field reaches the player's body layer and a clash starts.
{
  await api((g) => { g.refinement(0); g.auraReady(); g.encounter('ancient'); g.camera('top'); });
  await wait(1500);
  await page.keyboard.down('KeyF'); await wait(80); await page.keyboard.up('KeyF');
  const from = (await now()) - t0;
  const started = await page.waitForFunction(() => window.game.aura().clash.stage !== null, null, { timeout: 15000 }).then(() => true, () => false);
  const fr = [];
  if (started) for (let i = 0; i < 8 && (await api((g) => g.aura().clash.stage !== null)); i++) { await wait(900); fr.push(await shot('clash')); }
  await wait(3000);
  const v = await api((g) => { const a = g.audio(); return { slot: a.score?.slot, clash: a.score?.clash }; });
  stops.push({ name: 'clash', from, to: (await now()) - t0, frames: fr, started, ...v });
  console.log(`  clash          ${from.toFixed(1)}-${((await now()) - t0).toFixed(1)} s  started ${started}  strikes ${v.clash?.strikes}`);
}

const recorded = await page.evaluate(async () => { const t = await window.game.game.audio.tap(); return { b64: await t.stop(), peak: t.peak, levels: t.levels, t0: window.__t0 }; });
const changes = (await api((g) => g.audio().score?.changes ?? [])).map((c) => ({ ...c, at: Math.round((c.at - t0) * 100) / 100 }));
await browser.close();
stop();

writeFileSync(join(out, 'mix.webm'), Buffer.from(recorded.b64, 'base64'));
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(out, 'mix.webm'), '-ar', '48000', '-c:a', 'pcm_s16le', join(out, 'mix.wav')]);

// Measurements: the whole, and each stop's short-term loudness (EBU R128, 3 s windows).
const p = spawnSync('ffmpeg', ['-nostats', '-hide_banner', '-v', 'verbose', '-i', join(out, 'mix.wav'), '-af', 'ebur128=peak=true:framelog=verbose', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 });
const short = [...p.stderr.matchAll(/t:\s*([\d.]+)\s+TARGET.*?S:\s*(-?[\d.]+|-inf)/g)].map((m) => [Number(m[1]), m[2] === '-inf' ? -120 : Number(m[2])]);
const tail = p.stderr.slice(p.stderr.lastIndexOf('Summary:'));
const num = (re) => Number((tail.match(re) ?? [])[1]);
const whole = { integrated: num(/I:\s+(-?[\d.]+) LUFS/), truePeak: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/), range: num(/LRA:\s+([\d.]+) LU/), samplePeakInPage: Math.round(20 * Math.log10(recorded.peak || 1e-9) * 10) / 10 };
const stat = (xs) => xs.length ? { mean: Math.round((xs.reduce((a, v) => a + v, 0) / xs.length) * 10) / 10, min: Math.min(...xs), max: Math.max(...xs) } : null;
// The game's own meters are on the audio clock; the recording starts at t0.
const lv = recorded.levels.map((l) => ({ ...l, t: l.t - recorded.t0 }));
for (const s of stops) {
  const mid = short.filter(([t]) => t >= s.from + 3 && t <= s.to).map(([, v]) => v).filter((v) => v > -70);
  s.shortTerm = stat(mid);
  const own = lv.filter((l) => l.t >= s.from + 3 && l.t <= s.to);
  s.music = stat(own.map((l) => l.music).filter((v) => v > -90));
  s.bed = stat(own.map((l) => l.bed).filter((v) => v > -90));
}
// Across the border: the bed's level second by second (a seam is a dip or a bump).
border.bedBySecond = [];
for (let t = Math.floor(border.from); t < border.to; t++) {
  const xs = lv.filter((l) => l.t >= t && l.t < t + 1).map((l) => l.bed);
  if (xs.length) border.bedBySecond.push({ t, bed: Math.round((10 * Math.log10(xs.reduce((a, v) => a + Math.pow(10, v / 10), 0) / xs.length)) * 10) / 10 });
}

// The frame strip and the video: each frame held until the next.
const shots = stops.flatMap((s) => s.frames).filter((f) => f?.file).sort((a, b) => a.at - b.at);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-pattern_type', 'glob', '-i', join(frames, '*.png'), '-vf', `scale=320:-1,tile=6x${Math.ceil(readdirSync(frames).length / 6)}:padding=4`, '-frames:v', '1', join(out, 'strip.png')]);
const list = shots.map((s, i) => `file '${s.file}'\nduration ${Math.max(0.1, (shots[i + 1]?.at ?? s.at + 3) - (i === 0 ? 0 : s.at)).toFixed(2)}`).join('\n') + `\nfile '${shots.at(-1).file}'\n`;
writeFileSync(join(out, 'frames.txt'), list);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(out, 'frames.txt'), '-i', join(out, 'mix.wav'), '-vf', 'scale=960:-2,format=yuv420p', '-r', '10', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-c:a', 'aac', '-b:a', '192k', '-shortest', join(out, 'mix.mp4')]);

const report = { url, out, whole, stops, changes, errors };
writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
console.log(`\nwhole: ${whole.integrated} LUFS integrated, true peak ${whole.truePeak} dBTP, range ${whole.range} LU; master sample peak in the game ${whole.samplePeakInPage} dBFS`);
for (const s of stops) console.log(`  ${s.name.padEnd(14)} short-term ${s.shortTerm ? `${s.shortTerm.mean} LUFS (${s.shortTerm.min} to ${s.shortTerm.max})` : '-'}  score ${s.music?.mean ?? '-'} dBFS  bed ${s.bed?.mean ?? '-'} dBFS`);
console.log(`  border, bed by second: ${border.bedBySecond.map((b) => b.bed).join(' ')}`);
console.log(`  score changes: ${changes.map((c) => `${c.at}s ${c.from ?? '-'}->${c.to} (${c.fade})`).join(', ')}`);
if (errors.length) console.log(`  page errors: ${errors.slice(0, 5).join(' | ')}`);
console.log(`\n${out}`);

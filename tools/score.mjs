// The recorded score and the ambience beds, for tools/build-assets.mjs.
// Every source is pinned in src/audio/sources.json (URL and sha256, credit
// and license); the game reads the same file. A source missing from the raw
// dir (<raw>/music, <raw>/beds) is downloaded once and checked against its
// hash, so a rebuild on another machine makes the same files.
//
// Loudness. Every file is measured (EBU R128, ffmpeg ebur128) and set to its
// target with one gain, so its own dynamics stay; a limiter runs only when
// that gain would push the true peak over the ceiling.
//   music          -18 LUFS integrated, true peak at most -1.5 dBTP
//   place beds     -24 LUFS (six under the music, as a bed sits in a mix)
//   placed water   -20 LUFS (the distance from the listener takes the rest)
// The mix in src/audio sets the balance from there; the files are on one scale.
//
// Music is stereo Opus at 96 kb/s, cut (where a source runs long) at the
// quietest moment in its `cut` window and faded out; a long quiet intro is
// skipped. Beds are 30 s stereo Opus at 80 kb/s; the placed water is 20 s
// mono at 48 kb/s. A bed is the steadiest stretch of its recording, its last
// seconds crossfaded (equal power) into its first, so it loops without a seam.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SOURCES = JSON.parse(readFileSync(new URL('../src/audio/sources.json', import.meta.url), 'utf8'));
const MUSIC = SOURCES.music;
const BEDS = SOURCES.beds;

const TARGET = { music: -18, bed: -24, water: -20 };
const CEILING = -1.5;
const BED_SECONDS = 30, WATER_SECONDS = 20, SEAM = 3;
const UA = 'Mozilla/5.0 (compatible; asset-build)';

const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args], { stdio: ['ignore', 'ignore', 'inherit'], maxBuffer: 1 << 28 });
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function fetchPinned(src, dest) {
  if (existsSync(dest) && sha256(readFileSync(dest)) === src.sha256) return dest;
  console.log(`  downloading ${src.url}`);
  const res = await fetch(src.url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`${src.url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = sha256(buf);
  if (got !== src.sha256) throw new Error(`${src.url}: sha256 ${got}, pinned ${src.sha256}`);
  mkdirSync(join(dest, '..'), { recursive: true });
  writeFileSync(dest + '.part', buf);
  renameSync(dest + '.part', dest);
  return dest;
}

// The raw recording on disk: downloaded (and unzipped, for a member of a zip) when missing.
async function rawFile(raw, kind, id, src) {
  const ext = src.url.split('.').pop().toLowerCase();
  const got = await fetchPinned(src, join(raw, kind, `${id}.${ext}`));
  if (!src.member) return got;
  const out = join(raw, kind, `${id}.${src.member.split('.').pop()}`);
  if (!existsSync(out)) writeFileSync(out, execFileSync('unzip', ['-p', got, src.member], { maxBuffer: 1 << 28 }));
  return out;
}

function parseEbur(log) {
  const short = [];
  for (const m of log.matchAll(/t:\s*([\d.]+)\s+TARGET.*?S:\s*(-?[\d.]+|-inf)/g)) short.push([Number(m[1]), m[2] === '-inf' ? -120 : Number(m[2])]);
  const tail = log.slice(log.lastIndexOf('Summary:'));
  const num = (re) => Number((tail.match(re) ?? [])[1]);
  return { I: num(/I:\s+(-?[\d.]+) LUFS/), LRA: num(/LRA:\s+([\d.]+) LU/), TP: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/), short };
}

// Integrated loudness, true peak, and the short-term loudness every 0.1 s.
function loudness(file) {
  const p = spawnSync('ffmpeg', ['-nostats', '-hide_banner', '-v', 'verbose', '-i', file, '-af', 'ebur128=peak=true:framelog=verbose', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (p.status !== 0) throw new Error(`measuring ${file}: ${p.stderr.slice(-400)}`);
  return parseEbur(p.stderr);
}

// One gain to the target; a limiter only if that gain would cross the ceiling.
function levelFilter(m, target, trim = 0) {
  const gain = target - m.I + trim;
  const f = [`volume=${gain.toFixed(2)}dB`];
  if (m.TP + gain > CEILING) f.push(`alimiter=limit=${Math.pow(10, (CEILING - 1) / 20).toFixed(4)}:level=false:attack=5:release=60`);
  return f.join(',');
}

// Where a quiet intro ends: two seconds before the short-term loudness first
// comes within 12 LU of the whole track's (0 when it starts there).
function introEnd(m) {
  const at = m.short.find(([, s]) => s >= m.I - 12)?.[0] ?? 0;
  return at > 4 ? at - 2 : 0;
}

// Encodes to Opus at the target loudness. The encoder drops some of the top
// octave, which K-weighting counts, so the result is measured and, if it
// missed by more than half a LU, encoded once more with the difference made up.
function encode(src, dest, target, opus) {
  const m = loudness(src);
  const run = (trim) => ff(['-i', src, '-af', levelFilter(m, target, trim), '-c:a', 'libopus', ...opus, '-vbr', 'on', '-application', 'audio', '-ar', '48000', '-map_metadata', '-1', dest]);
  run(0);
  const miss = target - loudness(dest).I;
  if (Math.abs(miss) > 0.5) run(miss);
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? -120; };

// The quietest moment in [a, b] seconds: where a long track is cut and faded.
function quietest(short, a, b) {
  let best = b, lo = Infinity;
  for (const [t, s] of short) if (t >= a && t <= b && s < lo) { lo = s; best = t; }
  return best;
}

// The steadiest `len` seconds: least spread of short-term loudness, with a
// penalty for any spike well over the window's median (a car horn, a shout).
function steadiest(short, len) {
  const end = short.length ? short[short.length - 1][0] : 0;
  let best = 0, bestScore = Infinity;
  for (let s = 1; s + len < end - 1; s += 0.5) {
    const w = short.filter(([t]) => t >= s + 3 && t <= s + len).map(([, v]) => v);
    if (w.length < 10) continue;
    const mean = w.reduce((a, v) => a + v, 0) / w.length;
    const sd = Math.sqrt(w.reduce((a, v) => a + (v - mean) ** 2, 0) / w.length);
    const score = sd + 0.5 * Math.max(0, Math.max(...w) - median(w) - 6);
    if (score < bestScore) { bestScore = score; best = s; }
  }
  return best;
}

export async function buildMusic(raw, out) {
  const dir = join(out, 'audio', 'music');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'zenko-music-'));
  const rows = [];
  for (const [slot, src] of Object.entries(MUSIC)) {
    const file = await rawFile(raw, 'music', slot, src);
    // Skip an intro far under the track (the game fades every track in
    // anyway), cut a long track at its quietest moment in `cut` and fade it
    // out, and trim any silence left at either end.
    const trimmed = join(tmp, `${slot}.trim.wav`);
    const m0 = loudness(file);
    const start = introEnd(m0);
    const end = src.cut ? quietest(m0.short, src.cut[0], src.cut[1]) : null;
    const cut = [];
    if (start > 0 || end) cut.push(`atrim=${start.toFixed(2)}${end ? `:${end.toFixed(2)}` : ''},asetpts=PTS-STARTPTS`);
    if (start > 0) cut.push('afade=t=in:d=2:curve=qsin');
    if (end) cut.push(`afade=t=out:st=${(end - start - 6).toFixed(2)}:d=6:curve=qsin`);
    const chain = [...cut, 'aresample=48000,silenceremove=start_periods=1:start_threshold=-60dB,areverse,silenceremove=start_periods=1:start_threshold=-60dB,areverse'].join(',');
    ff(['-i', file, '-af', chain, '-ac', '2', '-c:a', 'pcm_f32le', trimmed]);
    const dest = join(dir, `${slot}.ogg`);
    encode(trimmed, dest, TARGET.music, ['-b:a', '96k', '-ac', '2']);
    rows.push(report(`music/${slot}`, dest));
  }
  rmSync(tmp, { recursive: true, force: true });
  return rows;
}

export async function buildBeds(raw, out) {
  const dir = join(out, 'audio', 'beds');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'zenko-beds-'));
  const rows = [];
  for (const [id, src] of Object.entries(BEDS)) {
    const file = await rawFile(raw, 'beds', id, src);
    const len = src.mono ? WATER_SECONDS : BED_SECONDS;
    const start = steadiest(loudness(file).short, len + SEAM);
    const X = SEAM, L = len;
    // head = the first X seconds fading in, over the X seconds after L fading out;
    // body = X..L. Played head, body, head, ...: the sample after the body's last
    // is the one that followed it in the recording.
    const graph = [
      `[0:a]atrim=start=${start}:end=${start + L + X},asetpts=PTS-STARTPTS,aresample=48000,highpass=f=30,asplit=3[a][b][c]`,
      `[a]atrim=0:${X},asetpts=PTS-STARTPTS,afade=t=in:d=${X}:curve=qsin[h]`,
      `[b]atrim=${L}:${L + X},asetpts=PTS-STARTPTS,afade=t=out:d=${X}:curve=qsin[t]`,
      `[h][t]amix=inputs=2:normalize=0[head]`,
      `[c]atrim=${X}:${L},asetpts=PTS-STARTPTS[body]`,
      `[head][body]concat=n=2:v=0:a=1[out]`,
    ].join(';');
    const loop = join(tmp, `${id}.loop.wav`);
    ff(['-i', file, '-filter_complex', graph, '-map', '[out]', '-ac', src.mono ? '1' : '2', '-c:a', 'pcm_f32le', loop]);
    const dest = join(dir, `${id}.ogg`);
    encode(loop, dest, src.mono ? TARGET.water : TARGET.bed, ['-b:a', src.mono ? '48k' : '80k']);
    rows.push({ ...report(`beds/${id}`, dest), from: start });
  }
  rmSync(tmp, { recursive: true, force: true });
  return rows;
}

function report(name, file) {
  const m = loudness(file);
  const bytes = readFileSync(file).length;
  const seconds = m.short.length ? m.short[m.short.length - 1][0] : 0;
  return { name, seconds: Math.round(seconds * 10) / 10, I: m.I, TP: m.TP, LRA: m.LRA, kb: Math.round(bytes / 1024) };
}

export function printRows(rows) {
  for (const r of rows) console.log(`  ${r.name.padEnd(18)} ${String(r.seconds).padStart(6)} s  ${String(r.I).padStart(6)} LUFS  TP ${String(r.TP).padStart(5)} dBTP  LRA ${String(r.LRA).padStart(4)}  ${String(r.kb).padStart(5)} KB${r.from !== undefined ? `  from ${r.from} s` : ''}`);
}

const LICENSE_URL = { 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/', 'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/' };
// The attribution each track's license asks for, and what was changed.
export const musicAttributions = () => Object.values(MUSIC).map((s) => `"${s.title}" by ${s.author} (${s.page}), licensed under ${s.license} (${LICENSE_URL[s.license]}). ${s.cut ? 'Cut to length and faded out; level-matched' : 'Level-matched'} for the game.`);
export const musicCredits = () => Object.values(MUSIC).map((s) => ({ title: `"${s.title}"`, author: s.author, url: s.page, license: s.license, use: `Music. ${s.use}` }));
export const bedCredits = () => Object.values(BEDS).map((s) => ({ title: s.title, author: s.author, url: s.page, license: s.license, use: `Ambience. ${s.use}` }));

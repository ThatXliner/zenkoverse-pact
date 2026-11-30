// public/assets/audio/sounds.pack: every one-shot and loop the cues play
// (src/audio/cues.ts), in one file the game fetches after the first click.
// Kenney's clips are transcoded as they are; the recordings in
// tools/sounds.mjs are cut into takes, levelled and encoded here. The pack's
// format is src/audio/library.ts's: a little-endian u32 header length, a JSON
// index of [name, offset, length], then the Ogg files back to back.
// It also writes src/audio/takes.ts, the groups of takes and how many each
// has, so a cue that names a group that is not in the pack fails to compile.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { envelope, pickTakes } from './find-takes.mjs';
import { loudness } from './lib/loudness.mjs';
import { BITRATE, FREESOUND, LEVELS, RECORDINGS } from './sounds.mjs';

const RATE = 48000;
const UA = 'Mozilla/5.0 (compatible; game-asset-build)';
const sourcePath = (raw, id) => join(raw, 'freesound', `${id}.mp3`);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

// The recordings this build reads, missing from the raw dir.
export const missingSounds = (raw) => RECORDINGS.filter(([id]) => !existsSync(sourcePath(raw, id))).map(([id]) => `freesound/${id}.mp3`);

// Downloads what the raw dir lacks: Kenney's packs from kenney.nl (a signed
// link, asked for with the page's cookie) and the recordings from their pinned
// preview URLs, each checked against its pinned hash.
export async function fetchSounds(raw, kenneyPacks) {
  for (const pack of kenneyPacks) {
    const dir = join(raw, 'kenney', pack);
    if (existsSync(join(dir, 'Audio'))) continue;
    const page = await fetch(`https://kenney.nl/assets/${pack}`, { headers: { 'User-Agent': UA } });
    const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const id = (await page.text()).match(/data-download-id='([0-9a-f]+)'/)?.[1];
    if (!id) throw new Error(`kenney.nl/assets/${pack}: no download link on the page`);
    const link = await (await fetch(`https://kenney.nl/download-link/${id}`, { headers: { 'User-Agent': UA, Cookie: cookie, Referer: `https://kenney.nl/assets/${pack}` } })).json();
    const zip = Buffer.from(await (await fetch(link.url, { headers: { 'User-Agent': UA, Cookie: cookie } })).arrayBuffer());
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'pack.zip'), zip);
    execFileSync('unzip', ['-q', '-o', join(dir, 'pack.zip'), '-d', dir]);
    console.log(`fetched kenney ${pack}`);
  }
  mkdirSync(join(raw, 'freesound'), { recursive: true });
  for (const [id, , title, path, pin] of RECORDINGS) {
    const f = sourcePath(raw, id);
    if (existsSync(f) && sha(readFileSync(f)).startsWith(pin)) continue;
    const r = await fetch(FREESOUND + path, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`${FREESOUND + path}: HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (!sha(buf).startsWith(pin)) throw new Error(`${FREESOUND + path} ("${title}") is not the file pinned in tools/sounds.mjs (sha256 ${sha(buf).slice(0, 16)}, pinned ${pin})`);
    writeFileSync(f, buf);
    console.log(`fetched freesound ${id} ${title}`);
  }
}

function decode(file, channels) {
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', String(channels), '-ar', String(RATE), '-af', 'highpass=f=35', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const all = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));
  const n = all.length / channels;
  return Array.from({ length: channels }, (_, c) => { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = all[i * channels + c]; return x; });
}

const channelsOf = (file) => +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=channels', '-of', 'csv=p=0', file]).toString().trim().replace(/,$/, '');

// A take: a slice with a 2 ms fade in and a short fade out, so no cut clicks.
function slice(pcm, start, dur) {
  const a = Math.round(start * RATE), n = Math.round(dur * RATE);
  const fin = Math.round(0.002 * RATE), fout = Math.min(Math.round(0.03 * RATE), Math.floor(n * 0.2));
  return pcm.map((c) => {
    const x = c.slice(a, a + n);
    for (let i = 0; i < fin && i < x.length; i++) x[i] *= i / fin;
    for (let i = 0; i < fout; i++) x[x.length - 1 - i] *= i / fout;
    return x;
  });
}

// A span that loops without a seam: its last 0.25 s crossfaded (equal power) into its first.
function loopSlice(pcm, start, dur) {
  const a = Math.round(start * RATE), n = Math.round(dur * RATE), xf = Math.round(0.25 * RATE);
  return pcm.map((c) => {
    const x = c.slice(a, a + n);
    for (let i = 0; i < xf; i++) { const u = i / xf; x[i] = x[i] * Math.sqrt(u) + c[a + n + i] * Math.sqrt(1 - u); }
    return x;
  });
}

// The takes each clip cuts from its recording, as PCM.
function cut(raw, [id, , , , , clips]) {
  const file = sourcePath(raw, id);
  const src = channelsOf(file);
  const env = envelope(file);
  const out = [];
  const decoded = new Map();
  for (const [group, spec] of Object.entries(clips)) {
    const ch = spec.mono ? 1 : src;
    if (!decoded.has(ch)) decoded.set(ch, decode(file, ch));
    const pcm = decoded.get(ch);
    if (spec.loop) { out.push({ group, loop: true, pcm: loopSlice(pcm, ...spec.loop), spec }); continue; }
    const spans = spec.at ?? pickTakes(env, { from: spec.from, to: spec.to, gap: spec.gap, n: spec.n, max: spec.max }).map((t) => [t.start, t.dur]);
    if (!spans.length) throw new Error(`freesound ${id}: no takes found for ${group}`);
    for (const [start, dur] of spans) out.push({ group, pcm: slice(pcm, start, dur), spec, span: [start, dur] });
  }
  return out;
}

function encode(pcm, gain, file, tmp) {
  const n = pcm[0].length, ch = pcm.length;
  const inter = new Float32Array(n * ch);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) inter[i * ch + c] = pcm[c][i] * gain;
  const rawFile = join(tmp, 'take.f32');
  writeFileSync(rawFile, Buffer.from(inter.buffer));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', String(ch), '-i', rawFile, '-c:a', 'libopus', '-b:a', `${BITRATE[ch]}k`, '-vbr', 'on', '-application', 'audio', file]);
  return readFileSync(file);
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

// Builds the pack into `outFile` and the take list into `takesFile`; returns what went in.
export function buildSoundPack(raw, kenney, outFile, takesFile) {
  const tmp = mkdtempSync(join(tmpdir(), 'zenko-sounds-'));
  const files = [];
  // Kenney's clips: mono Opus, any leading silence trimmed so a hit lands on its frame.
  for (const [pack, names] of Object.entries(kenney)) for (const n of names) {
    const f = join(tmp, `${n}.ogg`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(raw, 'kenney', pack, 'Audio', `${n}.ogg`), '-ac', '1', '-af', 'silenceremove=start_periods=1:start_threshold=-60dB', '-c:a', 'libopus', '-b:a', '48k', '-vbr', 'on', f]);
    files.push({ name: n, bytes: readFileSync(f) });
  }
  const groups = new Map();
  for (const rec of RECORDINGS) for (const t of cut(raw, rec)) {
    if (!groups.has(t.group)) groups.set(t.group, []);
    groups.get(t.group).push({ ...t, id: rec[0] });
  }
  const report = [], counts = new Map();
  for (const [group, takes] of groups) {
    const loop = takes[0].loop;
    const target = takes[0].spec.target ?? LEVELS.groups.find(([re]) => re.test(group))?.[1] ?? (loop ? LEVELS.loops : LEVELS.target);
    // Each recording's takes are levelled together, so they keep their
    // natural differences while the recordings in a group match each other.
    const kept = [];
    for (const id of new Set(takes.map((t) => t.id))) {
      const own = takes.filter((t) => t.id === id).map((t) => ({ ...t, level: loudness(t.pcm, RATE) }));
      // Loops are judged over their length, one-shots by their loudest moment.
      const at = (t) => (loop ? t.level.integrated : t.level.momentary);
      const mid = median(own.map(at));
      // A take far quieter than its siblings is a scrap the cutter caught between two sounds.
      const real = own.filter((t) => at(t) > mid - LEVELS.scrap);
      // Each take is drawn halfway to the median, so no step in a walk drops out or jumps.
      const pull = (t) => (mid - at(t)) * LEVELS.even;
      const db = Math.min(target - mid, ...real.map((t) => LEVELS.ceiling - t.level.peak - pull(t)));
      for (const t of real) kept.push({ ...t, db: db + pull(t) });
    }
    kept.forEach((t, i) => {
      const name = `${group}_${i}`;
      const bytes = encode(t.pcm, Math.pow(10, t.db / 20), join(tmp, `${name}.ogg`), tmp);
      files.push({ name, bytes });
      report.push({ name, id: t.id, span: t.span ?? t.spec.loop, ch: t.pcm.length, seconds: +(t.pcm[0].length / RATE).toFixed(3), bytes: bytes.length, momentary: +(t.level.momentary + t.db).toFixed(1), integrated: +(t.level.integrated + t.db).toFixed(1), peak: +(t.level.peak + t.db).toFixed(1) });
    });
    counts.set(group, kept.length);
  }
  let offset = 0;
  const index = files.map((f) => { const e = [f.name, offset, f.bytes.length]; offset += f.bytes.length; return e; });
  const head = Buffer.from(JSON.stringify(index));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(head.length);
  writeFileSync(outFile, Buffer.concat([len, head, ...files.map((f) => f.bytes)]));
  rmSync(tmp, { recursive: true, force: true });
  const list = [...counts].map(([g, n]) => `  ${g}: ${n},`).join('\n');
  writeFileSync(takesFile, `// Written by tools/sound-pack.mjs from tools/sounds.mjs: each group of\n// recorded takes in the sound pack and how many takes it has.\nexport const TAKES = {\n${list}\n} as const;\n\nexport type TakeGroup = keyof typeof TAKES;\n`);
  return { files: files.length, bytes: offset + head.length + 4, report };
}

// CREDITS.md's lines for the recordings, one per recording.
export function soundCredits() {
  return RECORDINGS.map(([id, author, title, , , clips]) => `- "${title}" by ${author}, CC0 1.0, https://freesound.org/s/${id}/ (${Object.keys(clips).join(', ')})`);
}

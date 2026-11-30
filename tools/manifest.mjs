#!/usr/bin/env node
// Writes public/assets/manifest.json from what is on disk: the byte list the
// loading bar reads, and apart from it the sound library and the music and
// ambience files, which the game fetches only after the first click
// (src/audio/library.ts, score.ts, ambience.ts). build-assets.mjs calls this
// at the end; run it alone after adding or removing an asset by hand.
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// `dir` is the assets folder to list (build-assets passes its staging folder);
// the URLs are relative to it either way.
export function writeManifest(root, dir = join(root, 'public/assets')) {
  const out = dir;
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])).filter((f) => !f.endsWith('manifest.json') && !f.endsWith('.DS_Store'));
  const all = walk(out).sort().map((f) => ({ url: 'assets/' + relative(out, f), bytes: statSync(f).size }));
  const isAudio = (f) => f.url.startsWith('assets/audio/');
  const files = all.filter((f) => !isAudio(f));
  // The packs of one-shots the library decodes; the score and the beds
  // (audio/music, audio/beds) stream or load on their own, by name.
  const audio = all.filter((f) => isAudio(f) && f.url.endsWith('.pack'));
  const streams = all.filter((f) => isAudio(f) && !f.url.endsWith('.pack'));
  const sum = (list) => list.reduce((a, f) => a + f.bytes, 0);
  const manifest = { files, total: sum(files), audio, audioTotal: sum(audio), streams, streamTotal: sum(streams) };
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest));
  return manifest;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const m = writeManifest(new URL('..', import.meta.url).pathname);
  console.log(`assets: ${m.files.length} files, ${(m.total / 1e6).toFixed(2)} MB at boot; ${(m.audioTotal / 1e6).toFixed(2)} MB of sound and ${(m.streamTotal / 1e6).toFixed(2)} MB of music and ambience after the first click`);
}

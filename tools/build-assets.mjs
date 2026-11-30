#!/usr/bin/env node
// Builds public/assets from raw CC0 downloads and writes CREDITS.md and the
// asset manifest. Usage: node tools/build-assets.mjs <raw-download-dir> [--only human,props,audio,music,beds] [--fetch]
// The raw dir holds: kaykit-city/, kenney/<pack>/, quaternius/, freesound/<id>.mp3.
// The music and beds sections download their pinned sources into music/ and
// beds/ there (tools/score.mjs). With --fetch, the audio section first
// downloads the Kenney sound packs and the Freesound recordings it lacks
// (tools/sound-pack.mjs), from pinned URLs.
// With --only, just those sections rebuild and the rest of public/assets stays;
// the manifest is always regenerated from what is on disk.
//
// public/assets is never touched until the build has succeeded: the script
// refuses a raw dir that lacks what the chosen sections read, builds into a
// staging folder beside it (a copy of the current assets under --only), and
// swaps that in only at the end. A failed or mistyped run leaves it as it was.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, existsSync, statSync, cpSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildHuman } from './human.mjs';
import { writeManifest } from './manifest.mjs';
import { buildMusic, buildBeds, printRows, musicCredits, musicAttributions, bedCredits } from './score.mjs';
import { buildSoundPack, fetchSounds, missingSounds, soundCredits } from './sound-pack.mjs';
import { LEVELS } from './sounds.mjs';

const USAGE = 'usage: node tools/build-assets.mjs <raw-download-dir> [--only human,props,audio,music,beds] [--fetch]';
const SECTIONS = ['human', 'props', 'audio', 'music', 'beds'];
// What each section reads from the raw dir.
const NEEDS = {
  human: ['quaternius/Universal Base Characters[Standard]', 'quaternius/Universal Animation Library[Standard]'],
  props: ['kenney/city-kit-suburban', 'kenney/food-kit', 'kenney/furniture-kit', 'kaykit-city'],
  audio: ['kenney/impact-sounds/Audio', 'kenney/interface-sounds/Audio', 'kenney/digital-audio/Audio', 'kenney/rpg-audio/Audio'],
  // Downloaded into the raw dir when missing.
  music: [],
  beds: [],
};
const fail = (msg) => { console.error(`build-assets: ${msg}\n${USAGE}`); process.exit(1); };

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) { console.log(USAGE); process.exit(0); }
let rawArg = null, only = null, fetchRaw = false;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--fetch') fetchRaw = true;
  else if (a === '--only') {
    const v = argv[++i];
    if (!v || v.startsWith('-')) fail('--only needs a list of sections');
    only = new Set(v.split(','));
    for (const n of only) if (!SECTIONS.includes(n)) fail(`unknown section "${n}" (sections: ${SECTIONS.join(', ')})`);
  } else if (a.startsWith('-')) fail(`unknown option ${a}`);
  else if (rawArg) fail(`unexpected argument ${a}`);
  else rawArg = a;
}
if (!rawArg) fail('no raw download directory given');
const raw = resolve(rawArg);
if (!existsSync(raw) || !statSync(raw).isDirectory()) fail(`raw download directory ${raw} does not exist`);
if (fetchRaw && (!only || only.has('audio'))) await fetchSounds(raw, NEEDS.audio.map((d) => d.split('/')[1]));
const missing = SECTIONS.filter((n) => !only || only.has(n)).flatMap((n) => NEEDS[n]).filter((d) => !existsSync(join(raw, d)));
if (!only || only.has('audio')) missing.push(...missingSounds(raw));
if (missing.length) fail(`${raw} is missing ${missing.join(', ')}`);

const root = new URL('..', import.meta.url).pathname;
const live = join(root, 'public/assets');
// Built here, beside public/ on the same disk, so the final swap is a rename.
const out = join(root, `.assets-staging-${process.pid}`);
rmSync(out, { recursive: true, force: true });
if (only && existsSync(live)) cpSync(live, out, { recursive: true });
for (const d of ['characters', 'props', 'audio']) mkdirSync(join(out, d), { recursive: true });
process.on('exit', (code) => { if (code !== 0) rmSync(out, { recursive: true, force: true }); });

const gltf = (...args) => execFileSync('npx', ['gltf-transform', ...args], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });

function compressGlb(src, dst, { webp = true } = {}) {
  const tmp = dst + '.tmp.glb';
  gltf('resample', src, tmp);
  gltf('weld', tmp, tmp);
  gltf('dedup', tmp, tmp);
  gltf('prune', tmp, tmp);
  if (webp) gltf('webp', tmp, tmp, '--quality', '85');
  gltf('meshopt', tmp, dst, '--level', 'high');
  rmSync(tmp);
}

// The compound's props: the dojo's furniture, the things the Techniques throw.
const kenney = {
  'city-kit-suburban': ['planter'],
  'food-kit': ['barrel', 'steamer', 'pot-stew'],
};
const furniture = ['bench', 'chair', 'bookcaseOpen', 'lampSquareFloor', 'rugRectangle', 'cardboardBoxClosed', 'cardboardBoxOpen', 'pottedPlant', 'radio', 'coatRackStanding', 'desk', 'stoolBar'];
const cityBits = ['box_A', 'box_B'];
// Sound: the clips kept from Kenney's CC0 packs, transcoded as they are; the
// recordings cut into takes are listed in tools/sounds.mjs. The game loads
// them after the first click (src/audio/library.ts), not at boot.
const range = (stem, n, from = 0) => Array.from({ length: n }, (_, i) => `${stem}${String(from + i).padStart(3, '0')}`);
const audio = {
  'impact-sounds': [
    ...range('impactSoft_medium_', 3),
    ...range('impactMetal_heavy_', 2), ...range('impactMetal_medium_', 1), ...range('impactMetal_light_', 2), ...range('impactGlass_heavy_', 3), ...range('impactGlass_light_', 3),
    ...range('impactWood_heavy_', 2), ...range('impactWood_medium_', 2), ...range('impactWood_light_', 2), ...range('impactPlank_medium_', 2), ...range('impactBell_heavy_', 3), ...range('impactPlate_heavy_', 2),
  ],
  'rpg-audio': ['knifeSlice', 'knifeSlice2', 'bookFlip1', 'bookFlip2', 'bookPlace1', 'drawKnife1'],
  'interface-sounds': ['click_002', 'click_003', 'select_001', 'select_002', 'select_003', 'confirmation_001', 'confirmation_002', 'error_004', 'error_006', 'open_001', 'close_001', 'tick_001', 'tick_002', 'question_002', 'glass_002', 'pluck_001', 'bong_001', 'glitch_001', 'switch_002'],
  'digital-audio': ['powerUp9', 'lowDown', 'spaceTrash1'],
};

// Each section names its credits and the build that fills public/assets.
// Credits are always written; builds run when selected.
const sections = {
  human: {
    credits: [
      { title: 'Universal Base Characters (Standard)', author: 'Quaternius', url: 'https://quaternius.com/packs/universalbasecharacters.html', license: 'CC0 1.0', use: 'The rigged human with finger bones behind every character: the first-person arms and hands, the player and the enemies. Drawn cel-shaded at runtime with flat fills and an ink hull; its skin textures are not used. The suit, sleeve and cuff are generated from the skin mesh by tools/human.mjs.' },
      { title: 'Universal Animation Library (Standard)', author: 'Quaternius', url: 'https://quaternius.com/packs/universalanimationlibrary.html', license: 'CC0 1.0', use: 'Locomotion, jump, hit, death and casting clips, retargeted onto the base character by bone name.' },
    ],
    async build() {
      rmSync(join(out, 'characters', 'human.glb'), { force: true });
      const speeds = await buildHuman(raw, out);
      const rawGlb = join(out, 'characters', 'human.raw.glb');
      compressGlb(rawGlb, join(out, 'characters', 'human.glb'), { webp: false });
      rmSync(rawGlb);
      console.log('human.glb clip speeds (m/s):', speeds);
    },
  },
  props: {
    credits: [
      { title: 'City Kit (Suburban)', author: 'Kenney', url: 'https://kenney.nl/assets/city-kit-suburban', license: 'CC0 1.0', use: 'Planters in the courtyard.' },
      { title: 'Food Kit', author: 'Kenney', url: 'https://kenney.nl/assets/food-kit', license: 'CC0 1.0', use: 'Barrels, a steamer and a pot: things for the Techniques to throw.' },
      { title: 'Furniture Kit', author: 'Kenney', url: 'https://kenney.nl/assets/furniture-kit', license: 'CC0 1.0', use: 'The training hall\'s furniture, benches, cardboard boxes, stools, chairs and the coat-rack training dummies.' },
      { title: 'KayKit City Builder Bits 1.0', author: 'Kay Lousberg', url: 'https://github.com/KayKit-Game-Assets/KayKit-City-Builder-Bits-1.0', license: 'CC0 1.0', use: 'Crates.' },
    ],
    build() {
      for (const [pack, names] of Object.entries(kenney)) for (const n of names) compressGlb(join(raw, 'kenney', pack, 'Models', 'GLB format', `${n}.glb`), join(out, 'props', `${n}.glb`));
      for (const n of furniture) compressGlb(join(raw, 'kenney', 'furniture-kit', 'Models', 'GLTF format', `${n}.glb`), join(out, 'props', `furn-${n}.glb`));
      for (const n of cityBits) compressGlb(join(raw, 'kaykit-city', `${n}.gltf`), join(out, 'props', `kk-${n}.glb`));
    },
  },
  audio: {
    credits: [
      { title: 'Impact Sounds', author: 'Kenney', url: 'https://kenney.nl/assets/impact-sounds', license: 'CC0 1.0', use: 'Props knocked about (wood, metal, planks), glass and bells under the aura and the clashes, plates and soft thuds under a few Technique beats.' },
      { title: 'Interface Sounds', author: 'Kenney', url: 'https://kenney.nl/assets/interface-sounds', license: 'CC0 1.0', use: 'Menu, Workshop, toast and drill feedback.' },
      { title: 'Digital Audio', author: 'Kenney', url: 'https://kenney.nl/assets/digital-audio', license: 'CC0 1.0', use: 'The drills\' and defeat stings, Kuroda\'s fuel.' },
      { title: 'RPG Audio', author: 'Kenney', url: 'https://kenney.nl/assets/rpg-audio', license: 'CC0 1.0', use: 'Shift\'s and Tension\'s blade cuts, the Workshop\'s pages.' },
      { title: 'Field and foley recordings (listed below)', author: 'Freesound contributors', url: 'https://freesound.org', license: 'CC0 1.0', use: 'Footsteps on every surface, cloth, landings and falls, punches, blocks and whooshes, and the physical layer under every Technique: ice, sparks and arcs, fire and gas, rope, metal, air.' },
    ],
    build() {
      // Only the sound pack: other packs in audio/ are built by their own sections.
      const { files, bytes, report } = buildSoundPack(raw, audio, join(out, 'audio', 'sounds.pack'), join(root, 'src/audio/takes.ts'));
      const loud = report.filter((r) => r.peak > LEVELS.ceiling + 0.05);
      console.log(`sounds.pack: ${files} clips, ${(bytes / 1e6).toFixed(2)} MB; ${report.length} recorded takes${loud.length ? `; over the ceiling: ${loud.map((r) => r.name).join(', ')}` : ''}`);
      mkdirSync(join(root, '.audit'), { recursive: true });
      writeFileSync(join(root, '.audit', 'sound-takes.json'), JSON.stringify(report, null, 1));
    },
  },
  music: {
    credits: musicCredits(),
    async build() { printRows(await buildMusic(raw, out)); },
  },
  beds: {
    credits: bedCredits(),
    async build() { printRows(await buildBeds(raw, out)); },
  },
};

for (const [name, s] of Object.entries(sections)) {
  if (only && !only.has(name)) continue;
  console.log(`building ${name}`);
  await s.build();
}

// Everything built: the staging folder becomes public/assets.
const manifest = writeManifest(root, out);
const old = join(root, `.assets-old-${process.pid}`);
if (existsSync(live)) renameSync(live, old);
renameSync(out, live);
rmSync(old, { recursive: true, force: true });

export const CREDITS_FOOT = ['Typography is loaded from Google Fonts under the SIL Open Font License: Shippori Mincho B1, Zen Kaku Gothic New, Inter, and Yuji Syuku (the brush lettering).', '', 'The compound itself (walls, hall, roofs, stair, bridge, ring, pond, lanterns, trees and hills), the cel-shading materials, the ink line effect, the sky, the ice, aura and shock-ring effects, the generated clothing shells, the hand poses and gestures, all UI, and every synthesized sound (the pond lapping, the far temple bell, the taiko that strike each exchange of an Aura Clash, and the whooshes, risers, booms and shimmers layered into the Techniques, src/audio) are original to this repository.'];
const lines = ['# Credits', '', 'Every third-party asset in `public/assets/` is listed here with its source and license. `tools/build-assets.mjs` compresses them from the raw downloads (meshopt for geometry) and writes this file.', '', '| Asset | Author | License | Source | Used for |', '| --- | --- | --- | --- | --- |'];
for (const s of Object.values(sections)) for (const c of s.credits) lines.push(`| ${c.title} | ${c.author} | ${c.license} | ${c.url} | ${c.use} |`);
const packTitle = { 'impact-sounds': 'Impact Sounds', 'interface-sounds': 'Interface Sounds', 'digital-audio': 'Digital Audio', 'rpg-audio': 'RPG Audio' };
lines.push('', 'Every recording in `public/assets/audio/sounds.pack`, by the Kenney pack (CC0 1.0) it comes from. Each is transcoded to mono Opus and kept under its original name:', '');
for (const [pack, names] of Object.entries(audio)) lines.push(`- ${packTitle[pack]} (https://kenney.nl/assets/${pack}): ${names.join(', ')}.`);
lines.push('', `The recordings below, from Freesound, are cut into takes by \`tools/sound-pack.mjs\`, levelled so each group's median take peaks at ${LEVELS.target} LUFS (momentary; steps -30, light foley -26, loops -24 integrated) and no take over ${LEVELS.ceiling} dBTP, and packed into the same file under the group names in parentheses (\`stone_walk_0\`, ...):`, '', ...soundCredits());
lines.push('', 'The music, as its licenses ask to be credited:', '');
for (const a of musicAttributions()) lines.push(`- ${a}`);
lines.push('', 'The music and the ambience are level-matched by `tools/score.mjs`: music at -18 LUFS integrated, the place beds at -24 LUFS and the placed water at -20 LUFS, each with a true peak at most -1.5 dBTP.');
lines.push('', ...CREDITS_FOOT, '');
writeFileSync(join(root, 'CREDITS.md'), lines.join('\n'));
console.log(`assets: ${manifest.files.length} files, ${(manifest.total / 1e6).toFixed(1)} MB at boot; ${(manifest.audioTotal / 1e6).toFixed(2)} MB of sound and ${(manifest.streamTotal / 1e6).toFixed(2)} MB of music and ambience after the first click`);

#!/usr/bin/env node
// What the game played, read from the mixer (`game.audio()`) and measured at
// its listening post (`game.audio.tap()`: the level of the score, the bed and
// the master every 100 ms, and the master's sample peak), since a headless
// browser cannot be listened to. It checks that nothing is made or fetched
// before the first key, that Enter on Begin starts the mixer, the title's
// music and the sound library; then, place by place (the yard, the hall, the
// valley, the pass, the outskirts, the city), that the place's bed is the one
// heard and its score is the one playing, each change a crossfade; that a
// walk across a border blends the two beds; the water placed where it runs;
// a fight's music coming in fast and the place's picking up where it left
// off; an Aura Clash escalating with each exchange; the tab going away
// suspending everything; the master never reaching 0 dBFS. Then a footstep
// per surface, every Technique's casts and its Maximum Output (charge,
// title, blow), hit weight by damage, the aura, the drill, the interface,
// other bodies' steps placed in the world, and the volume settings surviving
// a reload. Fails on any page error.
// The recordings: every surface's steps play four or more takes of their own,
// never the same twice running; every Technique cue, blow, landing and fall
// has a recorded layer that loaded; Electro's held line holds a loop for as
// long as the key is down and lets it go on release; bare-hand blows sound
// as themselves; and no cue alone, through a copy of the master's chain at
// full volume, reaches full scale. tools/record-cues.mjs records them all
// through the real master to listen to.
// Usage: node tools/check-audio.mjs [url] [--port 4412]
import { chromium } from 'playwright';
import { resolveTarget } from './lib/target.mjs';

const { url, stop } = await resolveTarget();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|WebGL|GPU stall|Automatic fallback/.test(m.text())) errors.push(`console: ${m.text()}`); });
const audioRequests = [];
page.on('request', (r) => { if (/\/assets\/audio\//.test(r.url())) audioRequests.push(r.url()); });
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const api = (fn, arg) => page.evaluate(([src, a]) => (0, eval)(src)(window.game, a), [fn.toString(), arg]);
const view = () => api((g) => g.audio());
const cues = async () => (await view()).log.map((e) => e.cue);
const clear = () => api((g) => g.audioClear());
const wait = (ms) => page.waitForTimeout(ms);
const played = (log, name) => log.some((e) => e.cue === name && e.ctx === 'running');
// The tap's mean level (dB) of `bus` over the last `secs` seconds, as power.
const level = (bus, secs = 1.5) => page.evaluate(async ([b, s]) => {
  const t = await window.game.game.audio.tap();
  const now = window.game.audio().time;
  const xs = t.levels.filter((l) => l.t > now - s).map((l) => Math.pow(10, l[b] / 10));
  return xs.length ? Math.round(10 * Math.log10(xs.reduce((a, v) => a + v, 0) / xs.length) * 10) / 10 : -120;
}, [bus, secs]);
const deck = (v, slot) => v.score.decks.filter((d) => d.slot === slot).sort((a, b) => b.gain - a.gain)[0];

console.log('before the first key');
await page.goto(`${url}?debug`);
await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
await wait(800);
{
  const v = await view();
  check(!v.unlocked && v.state === 'none', `no audio context before a gesture (state ${v.state})`);
  check(v.log.every((e) => e.ctx !== 'running'), `nothing sounded before a gesture (${v.log.length} cues asked for)`);
  check(audioRequests.length === 0, `no sound, music or ambience file fetched before a gesture (${audioRequests.length})`);
}

console.log('Enter on Begin');
await page.waitForFunction(() => document.activeElement?.textContent === 'Begin', null, { timeout: 60000 });
await page.keyboard.press('Enter');
await page.waitForFunction(() => { const a = window.game.audio(); return a.library.total > 0 && a.library.loaded + a.library.failed >= a.library.total; }, null, { timeout: 30000 }).catch(() => undefined);
await page.evaluate(() => window.game.game.audio.tap().then((t) => t.reset()));
{
  const v = await view();
  check(v.unlocked && v.state === 'running', `the key unlocked the mixer (state ${v.state})`);
  check(v.library.total > 0 && v.library.loaded === v.library.total && v.library.failed === 0, `sound library loaded after the key: ${v.library.loaded}/${v.library.total}, ${v.library.failed} failed`);
  check(played(v.log, 'ui.open'), 'Begin sounded (ui.open)');
  const music = audioRequests.filter((u) => /\/music\//.test(u)).map((u) => u.split('/').pop());
  check(music.includes('title.ogg') && !music.some((m) => /compound|valley|pass|outskirts|city/.test(m)), `the title's music is fetched, and no place's yet (${[...new Set(music)].join(', ')})`);
}
await wait(3000);
{
  const v = await view();
  const t = deck(v, 'title');
  check(v.score.slot === 'title' && t?.playing && t.time > 1, `the title's music plays (${v.score.slot}, ${t?.time.toFixed(1)} s in, gain ${t?.gain})`);
  check(v.score.changes[0]?.fade === 'first' && v.score.changes[0]?.fadeIn >= 4, `it fades in (${v.score.changes[0]?.fadeIn} s)`);
  const m = await level('music');
  check(m > -45, `the score is heard on the title: ${m} dBFS`);
  check(!v.score.failed.length, `no track failed to load (${v.score.failed.join(', ') || 'none'})`);
}
console.log('every cue, rendered offline');
{
  const rows = await page.evaluate(async () => {
    const out = [];
    for (const n of window.game.audioCues()) out.push([n, await window.game.audioRender(n)]);
    return out;
  });
  const silent = rows.filter(([, r]) => !r || r.peak < 0.01).map(([n]) => n);
  const missing = rows.filter(([, r]) => r?.missing.length).map(([n, r]) => `${n} (${r.missing.join(', ')})`);
  check(rows.length > 100 && !silent.length, `all ${rows.length} cues make sound${silent.length ? `; silent: ${silent.join(', ')}` : ''}`);
  check(!missing.length, `every recording a cue names is in the library${missing.length ? `; missing: ${missing.join('; ')}` : ''}`);
  // Each cue alone at full volume through the master's limiter: 1 or more is full scale, a clip.
  const loudest = rows.filter(([, r]) => r).sort((a, b) => b[1].master - a[1].master);
  const over = loudest.filter(([, r]) => r.master >= 1);
  check(!over.length, `no cue clips the master (loudest ${loudest.slice(0, 3).map(([n, r]) => `${n} ${r.master}`).join(', ')})${over.length ? `; over: ${over.map(([n, r]) => `${n} ${r.master}`).join(', ')}` : ''}`);
  const physical = /^(recoil|rime|electro|shift|echo|tension|dark|friction|fuel|blink|heat|melee|hit|land|step|body|hurt)\./;
  const shapes = await page.evaluate((ns) => ns.map((n) => [n, window.game.audioCue(n)]), rows.map(([n]) => n).filter((n) => physical.test(n) || n === 'land'));
  const bare = shapes.filter(([, c]) => !c.recorded.length).map(([n]) => n);
  const unloaded = rows.filter(([n, r]) => physical.test(n) && r && !r.takes.length).map(([n]) => n);
  check(shapes.length > 200 && !bare.length && !unloaded.length, `every one of ${shapes.length} Technique, blow, step, landing and fall cues plays a recorded layer that loaded${bare.length ? `; synth only: ${bare.join(', ')}` : ''}${unloaded.length ? `; nothing loaded: ${unloaded.join(', ')}` : ''}`);
}

console.log('every surface plays its own recorded takes');
{
  const names = (await api((g) => g.audioCues())).filter((n) => /^step\.[a-z]+(\.run|\.other)?$/.test(n));
  const seen = {};
  for (const n of names) {
    await clear();
    await api((g, n) => { for (let i = 0; i < 16; i++) g.game.audio.play(n); }, n);
    const takes = (await view()).log.filter((e) => e.cue === n).map((e) => e.takes[0]);
    const repeats = takes.filter((t, i) => i > 0 && t === takes[i - 1]).length;
    seen[n] = new Set(takes);
    check(takes.length === 16 && takes.every(Boolean) && seen[n].size >= 4 && !repeats, `${n}: ${seen[n].size} recorded takes in 16 steps, ${repeats} twice running`);
  }
  const walks = names.filter((n) => /^step\.[a-z]+$/.test(n));
  const shared = walks.flatMap((a, i) => walks.slice(i + 1).filter((b) => [...seen[a]].some((t) => seen[b].has(t)) && !/water|sand|ice/.test(a + b)).map((b) => `${a}/${b}`));
  check(walks.length >= 9 && !shared.length, `${walks.length} surfaces (${walks.map((n) => n.slice(5)).join(', ')}) walk on takes of their own${shared.length ? `; shared: ${shared.join(', ')}` : ''}`);
  const others = names.filter((n) => n.endsWith('.other') && !/water|sand|ice/.test(n));
  const echoed = others.filter((n) => [...seen[n]].some((t) => seen[n.replace('.other', '')].has(t)));
  check(!echoed.length, `other bodies step on different takes from the player's${echoed.length ? `; the same: ${echoed.join(', ')}` : ''}`);
}
await page.locator('.card', { hasText: 'Recoil' }).click();
await page.getByRole('button', { name: 'Skip tutorial' }).click();
await page.waitForFunction(() => window.game.state() === 'explore', null, { timeout: 8000 });
await api((g) => { g.god(true); g.camera('third'); });
await wait(1500);

console.log('place by place: the bed heard and the score playing');
// Each stop: where, the bed that should hold the listener, the score's slot.
const PLACES = [['courtyard', 'yard', 'compound'], ['hall', 'hall', 'compound'], ['field', 'valley', 'valley'], ['teahouse', 'pass', 'pass'], ['busstop', 'outskirts', 'outskirts'], ['city:plaza', 'city', 'city']];
const beds = {};
for (const [where, bed, slot] of PLACES) {
  const changed = (await view()).score.changes.length;
  await api((g, p) => g.teleport(p), where);
  // Sample the decks through the first seconds: a change is a crossfade when both are partly up at once.
  let overlap = false;
  for (let i = 0; i < 12; i++) {
    await wait(250);
    const v = await view();
    const up = v.score.decks.filter((d) => d.gain > 0.05 && d.gain < 0.95);
    if (up.length >= 2) overlap = true;
  }
  await wait(3500);
  const v = await view();
  const a = v.ambience;
  const top = Object.entries(a.weights).sort((x, y) => y[1] - x[1])[0];
  const b = a.beds[bed];
  beds[bed] = await level('bed');
  check(top[0] === bed && top[1] > 0.8 && b.playing && b.gain > 0.1, `${where}: the ${bed} bed holds the listener (weight ${a.weights[bed]}, gain ${b.gain}) and plays`);
  check(beds[bed] > -50, `${where}: the bed is heard at ${beds[bed]} dBFS`);
  const d = deck(v, slot);
  const last = v.score.changes.at(-1);
  check(v.score.slot === slot && d?.playing && d.gain > 0.9, `${where}: the ${slot} score plays (gain ${d?.gain}, ${d?.time.toFixed(1)} s in)`);
  if (v.score.changes.length > changed) check(last.fade === 'place' && last.fadeIn >= 3 && overlap, `${where}: ${last.from} crossfades into ${slot} over ${last.fadeIn} s (both heard at once: ${overlap})`);
  const m = await level('music');
  check(m > -50, `${where}: the score is heard at ${m} dBFS`);
  if (where === 'hall') check(a.indoors > 0.8 && v.rooms.hall > 0.5 && a.beds.yard.gain < 0.2, `hall: indoors ${a.indoors}, the hall's room ${v.rooms.hall}, the yard behind the walls (gain ${a.beds.yard.gain})`);
  if (where === 'city:plaza') check(v.rooms.street > 0.3 && v.rooms.yard < 0.05, `city: the street's room (${v.rooms.street}), not the yard's (${v.rooms.yard})`);
}
{
  const v = await view();
  const lens = Object.entries(v.ambience.beds).filter(([, b]) => b.seconds > 0).map(([k, b]) => `${k} ${b.seconds}`);
  check(lens.length > 0 && Object.values(v.ambience.beds).every((b) => b.seconds === 0 || Math.abs(b.seconds - 30) < 0.03), `beds decode to whole 30 s loops (${lens.join(', ')})`);
}

console.log('the water, placed where it runs');
{
  const sample = async (where, ms = 2600) => { await api((g, p) => g.teleport(p), where); await wait(ms); return (await view()).heard; };
  const yard = await sample('courtyard', 2500);
  const field = await sample('field');
  const bridge = await sample('bridge', 1500);
  const falls = await sample('falls', 1500);
  const city = await sample('city:plaza', 4000);
  check(bridge.stream > field.stream * 2 && bridge.stream > 0.1, `the stream swells at the bridge: ${field.stream} in the field, ${bridge.stream} on the bridge`);
  check(falls.falls > 0.15 && falls.falls > yard.falls * 5, `the falls roar at the pool: ${falls.falls}, ${yard.falls} in the yard`);
  check(city.stream < 0.005 && city.falls < 0.005, `no valley water in the city (stream ${city.stream}, falls ${city.falls})`);
}

console.log('a walk across a border');
{
  const e = await api((g) => g.world().spawns['city:entrance']);
  await api((g, p) => { g.teleport([p[0] - 26, p[1] + 0.3, p[2]]); g.look(-Math.PI / 2, 0); }, e);
  await wait(5000);
  const rows = [];
  await api((g) => g.hold('forward', true));
  for (let i = 0; i < 11; i++) {
    await wait(1000);
    const v = await view();
    rows.push({ o: v.ambience.weights.outskirts, c: v.ambience.weights.city, bed: await level('bed', 1) });
  }
  await api((g) => g.hold('forward', false));
  const sums = rows.map((r) => r.o + r.c);
  const both = rows.some((r) => r.o > 0.2 && r.c > 0.2);
  check(rows[0].o > 0.6 && rows.at(-1).c > 0.9, `from the outskirts (${rows[0].o}) into the city (${rows.at(-1).c})`);
  check(both && sums.every((s) => s > 0.9 && s < 1.1), `the two beds blend across it, their weights summing to ${Math.min(...sums).toFixed(2)} to ${Math.max(...sums).toFixed(2)}`);
  const ends = Math.min(rows[0].bed, rows.at(-1).bed);
  check(Math.min(...rows.map((r) => r.bed)) > ends - 6, `no hole in the bed at the border: ${rows.map((r) => r.bed).join(' ')} dBFS`);
}

console.log('a fight, and back');
{
  await api((g) => { g.teleport('courtyard'); });
  await wait(6000);
  const before = deck(await view(), 'compound')?.time ?? 0;
  await api((g) => { g.teleport('ring'); g.encounter('sparring'); });
  await wait(1500);
  let v = await view();
  check(v.score.slot === 'fight' && v.score.changes.at(-1).fadeIn <= 1, `a fight's music comes in fast (${v.score.slot}, ${v.score.changes.at(-1).fadeIn} s)`);
  await wait(4000);
  v = await view();
  check(deck(v, 'fight')?.gain > 0.9 && (await level('music')) > -45, `and plays (gain ${deck(v, 'fight')?.gain})`);
  const paused = deck(v, 'compound');
  check(paused && !paused.playing && paused.time >= before, `the compound's music waits where it was (${paused?.time.toFixed(1)} s, after ${before.toFixed(1)} s)`);
  await api((g) => g.game.encounters.reset());
  await wait(1500);
  check((await view()).score.slot === 'fight', 'the fight music holds a moment after the fight');
  await wait(4500);
  v = await view();
  const back = v.score.changes.at(-1);
  check(v.score.slot === 'compound' && back.fade === 'calm' && deck(v, 'compound').time > (paused?.time ?? 0), `then the compound's picks up where it left off (${back.fade}, ${back.fadeIn} s, at ${deck(v, 'compound').time.toFixed(1)} s)`);
}

console.log('an Aura Clash, escalating');
{
  await api((g) => { g.refinement(0); g.auraReady(); g.encounter('ancient'); g.camera('top'); });
  await wait(1500);
  await page.keyboard.down('KeyF'); await wait(80); await page.keyboard.up('KeyF');
  const started = await page.waitForFunction(() => window.game.aura().clash.stage !== null, null, { timeout: 15000 }).then(() => true, () => false);
  check(started, 'the Master\'s field reaches the body layer and a clash starts');
  const byRound = new Map();
  for (let i = 0; i < 60 && (await api((g) => g.aura().clash.stage !== null)); i++) {
    const s = await api((g) => ({ round: g.aura().clash.view?.round ?? 0, score: g.audio().score }));
    if (s.score.slot === 'clash' && s.round > 0) byRound.set(s.round, s.score.clash);
    await wait(150);
  }
  const rows = [...byRound.entries()].sort((a, b) => a[0] - b[0]);
  const v = await view();
  check(v.score.changes.some((c) => c.to === 'clash' && c.fadeIn < 0.5), 'the clash cuts in');
  check(rows.length >= 2 && rows.every(([, c], i) => i === 0 || (c.heat > rows[i - 1][1].heat && c.filter >= rows[i - 1][1].filter)), `each exchange opens it up: ${rows.map(([r, c]) => `round ${r} heat ${c.heat} filter ${c.filter} Hz`).join('; ')}`);
  check(v.score.clash.strikes >= rows.length, `a taiko strikes each exchange (${v.score.clash.strikes})`);
  await api((g) => g.game.encounters.reset());
}

console.log('the tab goes away and comes back');
{
  const hide = (h) => page.evaluate((hidden) => { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  await hide(true);
  await wait(400);
  let v = await view();
  check(v.state === 'suspended' && v.score.decks.every((d) => !d.playing), `hidden: the context suspends (${v.state}) and the music stops`);
  await hide(false);
  await wait(800);
  v = await view();
  check(v.state === 'running' && v.score.decks.some((d) => d.playing), `back: it runs again (${v.state}) and the music with it`);
}

console.log('footsteps per surface');
for (const [where, want] of [[[0, 0.6, -12], 'step.wood'], [[0, 0.6, 4], 'step.stone'], [[-8, 0.6, 8], 'step.sand'], [[-34, 0.6, 0], 'step.grass'], [[11, -0.6, 11], 'step.water'], [[14.6, 0.6, 11], 'step.wet'], [[0, 0.3, 31], 'step.gravel'], [[2, 1.3, 47], 'step.wood'], [[-38.6, 0, 2], 'step.water']]) {
  await api((g, p) => { g.teleport(p); g.look(0, 0); }, where);
  await wait(300);
  await clear();
  await api((g) => g.hold('forward', true));
  await wait(900);
  await api((g) => g.hold('forward', false));
  const log = (await view()).log.filter((e) => e.cue.startsWith('step.'));
  check(log.some((e) => e.cue === want) && log.every((e) => e.takes.length), `${want} at ${where.join(',')}, recorded: ${[...new Set(log.map((e) => `${e.cue} ${e.takes.join(' ')}`))].join(', ') || 'no steps'}`);
}

console.log('every Technique: casts, Maximum Output');
const techs = await api((g) => g.techniques());
const maxes = await api((g) => g.cutscenes().ids);
for (const t of techs) {
  await api((g, id) => { g.technique(id); g.teleport('courtyard'); g.game.techniques.resource = 100; }, t);
  const audio = await api((g) => ({ ...g.game.techniques.def.audio }));
  for (const slot of ['primary', 'secondary']) {
    await clear();
    await api((g, s) => g.cast(s), slot);
    await wait(700);
    await api((g, s) => g.hold(s, false), slot);
    const log = await cues();
    check(log.includes(audio[slot]), `${t} ${slot}: ${audio[slot]} (${log.filter((c) => c.startsWith(t + '.')).join(', ')})`);
  }
  // A Technique without a Maximum Output (Friction) has none to hear.
  if (!maxes.includes(`max-${t}`)) continue;
  await clear();
  await api((g, id) => g.cutscene(`max-${id}`), t);
  await page.waitForFunction(() => !window.game.cutscenes().active, null, { timeout: 15000 }).catch(() => undefined);
  await wait(300);
  const log = await cues();
  check([`${t}.max.charge`, 'cutscene.title', `${t}.max.blow`].every((c) => log.includes(c)), `${t} Maximum Output: charge, title, blow (${log.filter((c) => c.startsWith(t + '.max') || c === 'cutscene.title').join(', ')})`);
  check(log.some((c) => c.startsWith(t + '.max.') && c !== `${t}.max.charge` && c !== `${t}.max.blow`), `${t} Maximum Output has its inhale or rush and tail`);
}

console.log("Electro's held line");
{
  await api((g) => { g.technique('electro'); g.teleport('courtyard'); g.game.techniques.resource = 100; });
  await clear();
  await api((g) => { g.cast('secondary'); g.hold('secondary', true); });
  await wait(600);
  const held = await api((g) => g.game.audio.holding);
  const log = (await view()).log.filter((e) => e.cue === 'electro.current');
  await api((g) => g.hold('secondary', false));
  await wait(250);
  const after = await api((g) => g.game.audio.holding);
  check(held.includes('electro.current') && log.length === 1 && log[0].takes.some((t) => t.startsWith('arc_loop')), `held, the line is one recorded arc loop, not a string of one-shots (${log.length} started, ${log[0]?.takes.join(' ')})`);
  check(!after.includes('electro.current'), `let go, the loop stops (${after.join(', ') || 'nothing held'})`);
  await api((g) => g.technique('recoil'));
}

console.log('bare hands: each blow sounds as itself');
{
  // Frame by frame, as tools/check-fight.mjs throws them: a body in reach, then none.
  const tap = async () => { await page.keyboard.press('KeyR'); await api((g) => g.step(16, 1 / 60)); };
  await api((g) => { g.loop(false); g.game.encounters.reset(); g.camera('third'); g.teleport([0, 0, 7]); g.look(0, -0.12); g.step(20, 1 / 60); });
  await api((g) => { const G = g.game, V = G.player.position.constructor; const e = G.encounters.spawn('thug', new V(0, 0, 5.4)); e.field = null; e.castCd = 1e9; e.attackCd = 1e9; g.step(5, 1 / 60); });
  await clear();
  for (let i = 0; i < 3; i++) await tap();
  const hits = (await cues()).filter((c) => c.startsWith('melee.'));
  check(['melee.jab', 'melee.jab.hit', 'melee.cross', 'melee.cross.hit', 'melee.hook', 'melee.hook.hit'].every((c) => hits.includes(c)), `a jab, a cross and a hook each swing and land as themselves: ${hits.join(', ')}`);
  await api((g) => { g.game.encounters.reset(); g.teleport([0, 0, 7]); g.step(40, 1 / 60); });
  await clear();
  await tap();
  check((await cues()).includes('melee.whiff'), 'a jab into the air ends on the sleeve\'s snap (melee.whiff)');
  await api((g) => g.loop(true));
}

console.log('hit weight, the aura, the drill');
{
  await api((g) => { g.technique('recoil'); g.encounter('dummy-room'); });
  await wait(600);
  await clear();
  await api((g) => { const e = g.game.encounters.enemies.find((x) => x.alive); g.game.combat.hitEnemy(e, 8); });
  await wait(80);
  await api((g) => { const e = g.game.encounters.enemies.find((x) => x.alive); g.game.combat.hitEnemy(e, 25); });
  await wait(80);
  await api((g) => { const e = g.game.encounters.enemies.find((x) => x.alive); g.game.combat.hitEnemy(e, 50); });
  await wait(80);
  await api((g) => { const e = g.game.encounters.enemies.find((x) => x.alive); g.game.combat.hitEnemy(e, 120); });
  await wait(200);
  const hits = (await view()).log.filter((e) => e.cue.startsWith('hit.'));
  check(hits.map((e) => e.cue).join(',') === 'hit.light,hit.medium,hit.heavy,hit.crushing', `blows of 8, 25, 50, 120 weigh light to crushing: ${hits.map((e) => e.cue).join(', ')}`);
  check(hits.every((e) => e.at !== null), 'hits are placed at the body struck');
  await api((g) => g.encounter('dummy-room'));
}
{
  await api((g) => { g.game.encounters.reset(); g.teleport('courtyard'); g.auraReady(); });
  await clear();
  await api((g) => g.game.aura.expand());
  await wait(500);
  await api((g) => g.game.aura.retract());
  await wait(200);
  const log = await cues();
  check(log.includes('aura.expand') && log.includes('aura.retract'), `aura expands and retracts audibly: ${log.filter((c) => c.startsWith('aura')).join(', ')}`);
}
{
  await clear();
  await api((g) => { g.technique('recoil'); g.drill('recoil-crane'); });
  await page.waitForFunction(() => window.game.audio().log.some((e) => e.cue === 'drill.cue'), null, { timeout: 8000 }).catch(() => undefined);
  await api((g) => { const d = g.game.drills; d.score(1); d.score(0); const c = d.current; c.score = 999; c.spawned = 999; for (const i of c.live) i.dispose?.(); c.live = []; });
  await wait(400);
  const log = await cues();
  check(['drill.ready', 'drill.cue', 'drill.hit', 'drill.miss', 'drill.tier'].every((c) => log.includes(c)), `drill: ready, cue, hit, miss, tier (${log.filter((c) => c.startsWith('drill')).join(', ')})`);
}

console.log('other bodies, placed in the world');
{
  await api((g) => { g.teleport('ring'); g.encounter('sparring'); });
  await wait(300);
  await clear();
  await wait(2500);
  const log = (await view()).log;
  const theirs = log.filter((e) => e.cue.startsWith('step.') && e.at);
  check(theirs.length > 0 && theirs.every((e) => e.cue.endsWith('.other') && e.takes.length), `opponents' footsteps are their own recorded takes, placed at them (${theirs.length}: ${[...new Set(theirs.map((e) => e.cue))].join(', ')})`);
  check(log.some((e) => e.cue === 'enemy.swing' && e.at), 'an opponent\'s wind-up sounds where they stand');
  await api((g) => g.game.encounters.reset());
}

console.log('interface');
{
  await clear();
  await api((g) => g.workshop(true));
  await wait(300);
  await api((g) => g.workshop(false));
  await wait(200);
  await api((g) => { g.game.audio.play('ui.toast'); });
  const log = await cues();
  check(log.includes('ui.workshop.open') && log.includes('ui.workshop.close'), `the Workshop opens and closes audibly: ${log.filter((c) => c.startsWith('ui.')).join(', ')}`);
}

console.log('the master, and what is held');
{
  // Minutes at home: the beds of the places left behind have been let go.
  const v = await view();
  const held = Object.entries(v.ambience.beds).filter(([, b]) => b.seconds > 0).map(([k]) => k);
  check(held.every((k) => ['yard', 'hall', 'valley'].includes(k)), `only the beds near the listener stay decoded (${held.join(', ')}; ${v.ambience.heldSeconds} s of audio)`);
}
{
  const peak = await page.evaluate(async () => (await window.game.game.audio.tap()).peak);
  const db = Math.round(20 * Math.log10(peak || 1e-9) * 10) / 10;
  check(peak > 0.01 && peak < 1, `the master never clipped: sample peak ${db} dBFS over the whole run`);
}

console.log('volume settings persist');
{
  await page.keyboard.press('Escape');
  await wait(300);
  await api((g) => { g.setting('volume', 0.7); g.setting('music', 0.25); g.setting('effects', 0.45); g.setting('ambience', 0); });
  await page.reload();
  await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
  const v = await view();
  check(v.volumes.master === 0.7 && v.volumes.music === 0.25 && v.volumes.effects === 0.45 && v.volumes.ambience === 0, `master, music, effects and ambience survive a reload: ${JSON.stringify(v.volumes)}`);
  check(!v.unlocked, 'after a reload the mixer waits for a gesture again');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const labels = await page.locator('.row label').allTextContents();
  check(['Master volume', 'Music', 'Effects', 'Ambience'].every((l) => labels.includes(l)), `the settings sheet has the four faders: ${labels.filter((l) => /volume|Music|Effects|Ambience/.test(l)).join(', ')}`);
  await api((g) => { g.setting('volume', 0.8); g.setting('music', 0.6); g.setting('effects', 0.9); g.setting('ambience', 1); });
}

check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''}`);
await browser.close();
stop();
if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
console.log('\nall audio checks passed');

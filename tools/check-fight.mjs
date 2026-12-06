#!/usr/bin/env node
// Bare hands on the fight rules (src/combat/rules.ts, src/combat/fight.ts),
// driven with real keys and the mouse, frame by frame on the fixed step:
//   R winds up for 3 frames, and pressed again chains jab, cross, hook;
//   every light is -1 on hit (hitstun 0.6x, recovery 0.8x), and a block's stun
//   (0.6x) is shorter than a hit's;
//   a light that landed goes straight into the next one, so the chain combos;
//   a press in the freeze of a hit waits it out: X pressed as a jab lands
//   comes out when the jab ends, past the 6-frame buffer;
//   X keeps its windup: nothing lands before frame 24, and it spends its share
//   of the pool; with too little aura it does not fire and the HUD says so;
//   a blow hits a cone along the aim, whichever way the feet walk: a body
//   in front takes it and one behind does not, top-down along the cursor and
//   in first person along the camera;
//   R held toward the aim lunges in and reaches a body a plain jab cannot;
//   held away, the jab steps back out;
//   each hit in a combo deals 8% less, down to 35%;
//   once a combo has dealt 90 frames of hitstun the body bursts free, and
//   bare hands pass through it for a moment;
//   own moves never lock the player out: the feet walk through a windup, a
//   dash or a cast drops a blow; hitstun is the only lockout;
//   a boss takes the whole blow and its hitstun (issue #132), its cast's windup
//   takes one light blow and not two; a light does not stop a committed wind-up;
//   a Technique cast's windup takes one enemy jab and still comes out; a slam stops it;
//   the yard dummy's card gives a blow's frames, and its "on hit" is the advantage measured live (-1);
//   Z held blocks a thug's jab in front: no damage, a blockstun of the rules'
//   frames, the guard meter fills 2.2 a point, the feet slow, and the HUD, the
//   crossed arms and the wedge on the ground show it; a jab from behind goes
//   through; the meter drains 0.25 a frame once the guard is down;
//   blocking fills the meter until the guard breaks: 80 frames dizzy, the HUD
//   says so, and a blow then lands;
//   Z tapped parries from the press for 10 frames: the attacker reels 56
//   frames, and the parrier's hits on it deal 1.5x with no falloff, the first
//   knocking 1.25x as far; a hold parries in its first 10 frames and blocks
//   after; a tap that meets nothing leaves the hands shut until frame 20, and
//   R pressed in it waits for it; a hold let go comes down at once;
//   Z in a blow's windup takes it back for the guard; Z tapped as a blow ends
//   parries as the hands come free, its window counted from the press;
//   the dash on C lets strikes through for 14 frames, gives the hands back
//   after 18, and comes again 34 frames after it began;
//   cancels (issue #131): X pressed in a jab's windup waits for its first
//   live frame and then cancels it, for 10 meter on a hit and 20 on a whiff,
//   into a strike that winds up in 12 frames, half its 24; a whiffed jab's
//   own button waits for it to end, any other cancels it; R out of a landed
//   strike throws a 2-frame jab; Z once a blow is out cancels it into the
//   parry on the press;
//   a fresh direction out of the strike or a cast dashes at 1.8x the walk for
//   10 frames, then walks; a direction held from before, or one out of a
//   light, does not; strike, dash, jab is a combo, strike then jab is not;
//   casts: R in a cast's windup comes out as it fires, a landed jab cancels
//   into a cast with half its windup and the cast still pays its resource, Z
//   takes a cast's windup back and cancels a fired one, RMB cancels a fired
//   LMB cast, a direction dashes out of one;
//   a cancel's cost is a loan: no hit within 45 frames keeps it spent, a hit
//   gives it back;
//   too little meter refuses a cancel out of a blow, a cast, into a cast, the
//   dash or the guard: the bars flicker with a red tick at the price, and the
//   press comes on the frame after the move's last, with its full windup;
//   the combo parry: in hitstun a Z tap opens a 20-frame window from the
//   press, once a hit; it turns back a cancelled follow-up, or any in the air,
//   and ends the hitstun; a grounded follow-up no cancel started still lands;
//   a window that runs out adds the 10-frame whiff lag to the hitstun, and one
//   still open as the stun ends runs on as a parry;
//   from a hit until back on the ground a parry lasts 20 frames, else 10;
//   a parry cancels, window or lag, for 20: a fresh Z starts it over, R
//   throws the jab, LMB casts, C dodges; with no meter it runs out as before
//   and a press in it waits for its end;
//   the aura meter fills 1.2 a point dealt, 0.8 taken, 0.3 guarded and 30 a
//   parry, holds two bars, lights and chimes as a bar fills, and Q spends one
//   bar (and does nothing short of one) without its own blow filling it;
//   enemies on the player's rules (issue #132): CPU levels 1 to 10 react in
//   48 down to 7 frames, guard from 1, dodge from 4, parry from 7, and each
//   enemy has its level; an enemy's raised guard blocks a jab in front (no
//   damage, a blockstun, 2.2 a point on its meter, 0.5 a point to the
//   attacker's aura meter), the chain goes on through a block, pressure breaks
//   it (dizzy, open) and a blow from behind lands; its parry makes the player
//   reel 56 frames with no blow and no dash, and its next blow is a 1.5x
//   counter; its dodge lets a jab through for 14 frames and steps it back;
//   level 1 never answers the strike's 24-frame windup and level 10 nearly
//   always does; a thug's jab holds the player 11 frames of hitstun, a press
//   in the buffer waits it out, and at the 90-frame cap the player bursts
//   free; a boss takes the whole blow and its hitstun, and its cast takes one
//   light blow; the hand guard takes bare hands only;
//   a level 10 enemy combo-parries the player's strike, cancel, strike loop
//   and a level 6 takes it; the enemy's window turns back a cancelled strike
//   and not the chain's cross;
//   online, B takes A's chain once each, scaled as A's screen scaled it.
// It saves the dummy's card, a raised guard, a parry and a guard break, a
// cancel's dash, a refused cancel (and the meter close up), an enemy's combo
// parry, Maximum Output's card, and frame strips of a chain and an aura strike.
// Usage: node tools/check-fight.mjs [url] [--out captures/fight] [--port 4181] [--no-shots] [--offline-only]
// Without a URL it serves dist/ through server/index.mjs (run `npm run build` first).
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveTarget } from './lib/target.mjs';

const { url, args, stop } = await resolveTarget(process.argv.slice(2), { realtime: true });
const out = args.out ?? 'captures/fight';
const shots = args['no-shots'] !== 'true';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errors = [];
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); return ok; };
const watch = (page, name) => {
  page.on('pageerror', (e) => errors.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|WebGL|GPU stall|Automatic fallback|WebSocket/.test(m.text())) errors.push(`${name} console: ${m.text()}`); });
};
const apiOf = (page) => (fn, ...a) => page.evaluate(([f, ...rest]) => new Function('g', 'a', `return (${f})(g, ...a)`)(window.game, rest), [fn.toString(), ...a]);

const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
watch(page, 'solo');
const api = apiOf(page);
const step = (n) => api((g, n) => g.step(n, 1 / 60), n);
const fight = () => api((g) => g.fight());
// A key pressed and let go, then the frames after it run: the game reads the press on the next one.
const tap = async (code, frames = 1) => { await page.keyboard.press(code); await step(frames); };
// A key pressed with a direction held, as a player holds W or S and presses R.
const tapHeld = async (held, code, frames = 1) => { await page.keyboard.down(held); await step(2); await page.keyboard.press(code); await step(1); await page.keyboard.up(held); await step(frames - 1); };
// Steps until the fight's frame counter has moved `n` (a hit-stop holds it).
const ticks = async (n) => { const t0 = (await fight()).tick; for (let i = 0; i < n * 4 && (await fight()).tick < t0 + n; i++) await step(1); };
const shade = (s) => s.toFixed(2);

// In by the title with real keys: Begin takes the focus, Enter opens the
// Technique select, and Fuel (no damage of its own) is picked.
await page.goto(`${url}?debug`);
await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
await page.waitForFunction(() => document.activeElement?.textContent === 'Begin', null, { timeout: 20000 });
await page.keyboard.press('Enter');
await page.locator('.card', { hasText: 'Fuel' }).click();
await page.getByRole('button', { name: 'Skip tutorial' }).click();
await page.waitForFunction(() => window.game.state() === 'explore', null, { timeout: 10000 });
await api((g) => g.loop(false));

// A fresh scene in the yard, facing -z.
const fresh = (view = 'third', at = [0, 0, 7], yaw = 0) => api((g, view, at, yaw) => {
  const G = g.game;
  G.startRun({ skipTutorial: true }); g.god(true); g.technique('fuel'); g.step(5);
  G.encounters.reset();
  g.teleport(at); g.camera(view); g.look(yaw, -0.12); g.step(20);
}, view, at, yaw);
// A body at `at`; `passive` ones never swing or cast.
const body = (at, key = 'thug', passive = true) => api((g, at, key, passive) => {
  const G = g.game, V = G.player.position.constructor;
  const e = G.encounters.spawn(key, new V(...at));
  e.field = null; e.castCd = 1e9;
  // Its own hands choose nothing unless a check asks them to (issue #132).
  if (e.defence) e.defence.idle = true;
  if (passive) e.attackCd = 1e9;
  return G.encounters.enemies.indexOf(e);
}, at, key, passive);
const bodies = async () => (await fight()).bodies;
// Holds the bodies (and the player, with `me`) where they stand after each frame.
const pin = (me) => api((g, me) => {
  const G = g.game;
  for (const e of G.encounters.enemies) { e.home ??= e.position.clone(); e.position.x = e.home.x; e.position.z = e.home.z; e.velocity.set(0, e.velocity.y, 0); }
  if (me) { G.player.position.x = me[0]; G.player.position.z = me[2]; }
}, me);
const lastLog = async () => (await fight()).log.at(-1);
const toScreen = (at) => api((g, at) => { const G = g.game, V = G.player.position.constructor; const q = new V(...at).project(G.renderer.camera); return [(q.x * 0.5 + 0.5) * innerWidth, (-q.y * 0.5 + 0.5) * innerHeight]; }, at);

const rules = (await fight()).moves;

// ------------------------------------------------------------- windup
console.log('\nR: a 3-frame windup, -1 on hit');
await fresh();
await body([0, 0, 5.4]);
{
  const t0 = (await fight()).tick;
  await tap('KeyR', 1);
  const early = (await fight()).log.length;
  await step(2);
  const f = await fight();
  const l = f.log.at(-1);
  check(f.tick === t0 + 3, `one rendered frame at 60 Hz is one fight frame (${f.tick - t0} for 3)`);
  check(early === f.log.length - 1 && l?.blow === 'jab' && l.target === 'thug' && l.frame === 3, `the jab lands on its third frame, not before: ${l?.blow} on ${l?.target} at frame ${l?.frame}`);
  const lights = ['jab', 'cross', 'hook', 'lungeJab', 'backJab'];
  check(lights.every((n) => rules[n].startup >= 3 && rules[n].startup <= 4), `every light winds up for 3 to 4 frames (${lights.map((n) => `${n} ${rules[n].startup}`).join(', ')})`);
  const adv = lights.map((n) => rules[n].hitstun - (rules[n].total - rules[n].startup));
  check(adv.every((a) => a === -1), `every light is -1 on hit from its first active frame (${lights.map((n, i) => `${n} ${adv[i]}`).join(', ')})`);
  check(f.scales.hitstun === 0.6 && f.scales.blockstun === 0.6 && f.scales.endLag === 0.8, `hitstun ${f.scales.hitstun}x, blockstun ${f.scales.blockstun}x, end lag ${f.scales.endLag}x`);
  check(Object.values(rules).every((m) => m.blockstun < m.hitstun), `a blocked blow stuns for less than a hit (${Object.entries(rules).map(([n, m]) => `${n} ${m.blockstun}/${m.hitstun}`).join(', ')})`);
}

console.log('\na press in the freeze of a hit waits it out');
await fresh();
await body([0, 0, 5.4]);
await api((g) => { g.game.encounters.enemies[0].hp = 1e5; });
{
  // R lands the jab; R again in its freeze: the cross comes straight out of it.
  await tap('KeyR', 3);
  const frozen = await api((g) => g.game.clock.frozen);
  const hit = await lastLog();
  await page.keyboard.press('KeyR');
  await ticks(1);
  const f = await fight();
  check(frozen && hit?.blow === 'jab' && hit.target === 'thug', `the jab landed and the game is in its freeze (${hit?.blow}, frozen ${frozen})`);
  check(f.blow?.name === 'cross' && f.blow.frame === 1, `R pressed in the freeze throws the cross on the first frame after it (${f.blow?.name} frame ${f.blow?.frame})`);
  await ticks(rules.cross.startup);
  const c = await lastLog();
  check(c?.blow === 'cross' && c.target === 'thug' && c.hits === 1, `the cross lands while the jab still holds the body: hit ${c?.hits + 1} of one combo`);
}
await fresh();
await body([0, 0, 5.4]);
{
  await tap('KeyR', 3);
  const frozen = await api((g) => g.game.clock.frozen);
  const left = rules.jab.total - (await lastLog()).frame;
  await page.keyboard.press('KeyX');
  let startedAt = null;
  for (let i = 0; i < 30 && startedAt === null; i++) {
    await ticks(1);
    const f = await fight();
    if (f.blow?.name === 'strike') startedAt = f.blow.frame;
    else if (f.blow?.name === 'jab' && i > 20) break;
  }
  check(frozen && left > 6 && startedAt !== null, `X pressed in the jab's freeze, ${left} frames before the jab ends (the buffer is 6), still comes out (${startedAt === null ? 'dropped' : 'thrown'})`);
}

console.log('\nR again: jab, cross, hook');
await fresh();
await body([0, 0, 5.4]);
{
  const n0 = (await fight()).log.length;
  for (let i = 0; i < 3; i++) await tap('KeyR', 16);
  await step(30);
  const f = await fight();
  const hits = f.log.slice(n0).filter((l) => l.target);
  check(hits.map((l) => l.blow).join(',') === 'jab,cross,hook', `three presses throw ${hits.map((l) => l.blow).join(', ')}`);
  const want = hits.map((l) => Math.round(rules[l.blow].damage * l.scale));
  check(hits.map((l) => l.amount).join(',') === want.join(','), `they deal ${hits.map((l) => l.amount).join(', ')}, the combo scaling each (${hits.map((l) => shade(l.scale)).join(', ')})`);
  check(f.next === 'jab', `after the hook the chain comes round to the jab (${f.next})`);
  check(f.bodies[0].state === 'hitstun' || f.bodies[0].state === 'chase', `the body was held in hitstun, not knocked down (${f.bodies[0].state})`);
}
await step(80);
await tap('KeyR', 4);
check((await lastLog())?.blow === 'jab', `a pause drops the chain back to the jab (${(await lastLog())?.blow})`);

// ---------------------------------------------------------------- heavy
console.log('\nX: the aura strike keeps its windup');
await fresh();
await body([0, 0, 5.3]);
{
  const n0 = (await fight()).log.length;
  await tap('KeyX', 1);
  let landedAt = null, frames = [];
  for (let i = 0; i < 60 && landedAt === null; i++) {
    const f = await fight();
    if (f.blow) frames.push(f.blow.frame);
    if (f.log.length > n0) landedAt = f.log.at(-1).frame;
    else await ticks(1);
  }
  const f = await fight();
  const s = f.log.at(-1);
  check(rules.strike.startup >= 20 && landedAt === rules.strike.startup, `nothing lands until frame ${landedAt} (startup ${rules.strike.startup}, ${(rules.strike.startup / 60).toFixed(2)} s of windup)`);
  check(s?.blow === 'strike' && s.target === 'thug' && s.amount === 15, `it lands for ${s?.amount} (a hook is ${rules.hook.damage})`);
  await step(10);
  const a = await fight();
  check(Math.abs(a.strike.pool - 0.7) < 0.02 && a.strike.state === 'recovering', `it took 30% of the pool (${(a.strike.pool * 100).toFixed(0)}% left, ${a.strike.state})`);
  check(a.bodies[0].state === 'hitstun' && a.bodies[0].guardBroken > 0, `the thug is in hitstun (${a.bodies[0].state}) with its guard broken (${a.bodies[0].guardBroken.toFixed(1)} s)`);
}

console.log('\nwith too little aura, X does nothing and the HUD shows it');
await step(60);
await api((g) => { g.game.aura.field.pool = 0.2; });
await step(2);
{
  const before = await fight();
  await page.keyboard.press('KeyX');
  await step(1);
  const f = await fight();
  check(f.thrown === before.thrown && f.blow === null, 'no blow is thrown');
  check(f.denied > before.denied, 'the refusal is marked');
  check(await page.locator('.aura-meter[data-strike=short]').count() === 1, 'the aura meter marks the strike short of its notch');
}

// ------------------------------------------------------------- the cone
console.log('\nthe cone follows the aim, not the feet');
await fresh();
await body([0, 0, 5.4]);
await body([0, 0, 8.6]);
await page.keyboard.down('KeyD');
await step(6);
await tap('KeyR', 12);
await page.keyboard.up('KeyD');
{
  const b = await bodies();
  const moved = await api((g) => g.game.player.position.x);
  check(b[0].hp < 70 && b[1].hp === 70, `walking right, the body in front of the aim takes the jab and the one behind does not (${b.map((x) => x.hp).join(', ')})`);
  check(moved > 0.15, `and the feet kept walking through it (${moved.toFixed(2)} m)`);
}
await fresh();
await body([0, 0, 3]);
await tap('KeyR', 12);
check((await lastLog())?.target === null && (await bodies())[0].hp === 70, 'a body 4 m away is out of reach: the jab hits air');

console.log('\ntop-down, along the cursor');
await fresh('top');
await body([1.6, 0, 7]);
await body([-1.6, 0, 7]);
{
  const [x, y] = await toScreen([3, 0.5, 7]);
  await page.mouse.move(x, y);
  await step(10);
  await tap('KeyR', 12);
  const hp = (await bodies()).map((b) => b.hp);
  check(hp[0] < 70 && hp[1] === 70, `the body on the cursor's side takes it, the one opposite does not (${hp.join(', ')})`);
}

console.log('\nfirst person, along the camera');
await fresh('first');
await body([-1.6, 0, 7]);
await body([1.6, 0, 7]);
await api((g) => g.look(Math.PI / 2, -0.05));
await step(4);
await tap('KeyR', 12);
{
  const hp = (await bodies()).map((b) => b.hp);
  check(hp[0] < 70 && hp[1] === 70, `turned left, the body to the left takes it and the one to the right does not (${hp.join(', ')})`);
}

// ------------------------------------------------------------ variants
console.log('\nR with a direction held: the lunging jab and the backstep jab');
await fresh();
await body([0, 0, 4.5]);
{
  const z0 = await api((g) => g.game.player.position.z);
  await tapHeld('KeyW', 'KeyR', 20);
  const l = (await fight()).log.find((x) => x.blow === 'lungeJab');
  const z1 = await api((g) => g.game.player.position.z);
  check(!!l && l.target === 'thug', `held toward the aim, R lunges in and reaches a body 2.5 m out, past a plain jab's reach (${l?.blow} on ${l?.target} at frame ${l?.frame})`);
  check(z0 - z1 > 1, `the body travelled ${(z0 - z1).toFixed(2)} m with it`);
}
await fresh();
await body([0, 0, 5.4]);
{
  const z0 = await api((g) => g.game.player.position.z);
  await tapHeld('KeyS', 'KeyR', 30);
  const l = (await fight()).log.find((x) => x.blow === 'backJab');
  const z1 = await api((g) => g.game.player.position.z);
  check(!!l && l.target === 'thug' && l.frame === rules.backJab.startup, `held away, R is the backstep jab, out on frame ${rules.backJab.startup} like the jab (${l?.blow} on ${l?.target} at frame ${l?.frame})`);
  check(z1 - z0 > 0.8, `and the feet take the body ${(z1 - z0).toFixed(2)} m back out after it`);
  check((await fight()).next === 'cross', `the press after a variant is the cross (${(await fight()).next})`);
}

// ------------------------------------------------- scaling, the cap, the burst
console.log('\na long combo: scaling, the hitstun cap and the burst');
await fresh();
await body([0, 0, 5.4]);
await api((g) => { g.game.encounters.enemies[0].hp = 1e5; });
{
  const n0 = (await fight()).log.length;
  let burstAt = -1;
  for (let i = 0; i < 120 && burstAt < 0; i++) {
    // Mashed: a press every 4 frames, so the buffer always holds the next.
    await page.keyboard.press('KeyR');
    for (let k = 0; k < 4; k++) { await step(1); await pin([0, 0, 7]); }
    const f = await fight();
    burstAt = f.log.slice(n0).findIndex((l) => l.burst);
  }
  const f = await fight();
  const lines = f.log.slice(n0).filter((l) => l.target);
  const before = lines.slice(0, burstAt);
  const stunBefore = before.reduce((s, l) => s + l.stun, 0);
  check(before.every((l, i) => Math.abs(l.scale - Math.max(0.35, 1 - 0.08 * i)) < 1e-9), `each hit deals 8% less: ${before.map((l) => shade(l.scale)).join(', ')}`);
  check(f.scaleAt.slice(9).every((s) => s === 0.35) && f.scaleAt[8] > 0.35, `and the rules floor it at 35% from the tenth hit (${f.scaleAt.map(shade).join(', ')})`);
  check(burstAt > 0 && stunBefore >= f.cap && stunBefore - before.at(-1).stun < f.cap, `the body bursts free on hit ${burstAt + 1}, once the combo has dealt ${stunBefore} frames of stun (cap ${f.cap})`);
  const b = f.bodies[0];
  check(lines[burstAt].stun === 0 && b.state !== 'hitstun' && b.combo.hits === 0, `the bursting hit stuns nothing and the combo is over (${b.state}, ${b.combo.hits} hits)`);
  // The blow the burst came on runs out, then R at once.
  for (let i = 0; i < 40 && (await fight()).blow; i++) await ticks(1);
  const ev = (await bodies())[0].evade;
  const n1 = (await fight()).log.length;
  await page.keyboard.press('KeyR');
  for (let i = 0; i < 12 && (await fight()).log.length === n1; i++) await ticks(1);
  const through = (await fight()).log[n1];
  check(ev > 0 && through?.target === null, `for ${ev} more frames bare hands pass through it (${through?.blow} hit ${through?.target ?? 'nothing'})`);
  await step(30);
  await api((g) => { const e = g.game.encounters.enemies[0]; e.position.set(0, e.position.y, 5.4); e.attackCd = 1e9; });
  await step(20);
  await tap('KeyR', 3);
  const fresh1 = await lastLog();
  check(fresh1.target === 'thug' && fresh1.scale === 1, `after it a new combo starts whole (${fresh1.blow}, ${fresh1.scale})`);
}

console.log('\nmashing R never holds a thug for good');
await fresh();
await body([0, 0, 5.4], 'thug', false);
await api((g) => { g.game.encounters.enemies[0].hp = 1e5; });
{
  let held = 0, longest = 0, windups = 0, was = '';
  for (let f = 0; f < 60 * 15; f++) {
    if (f % 5 === 0) await page.keyboard.press('KeyR');
    const st = await api((g) => { g.step(1, 1 / 60); const e = g.game.encounters.enemies[0]; e.position.set(0, e.position.y, 5.4); g.game.player.position.set(0, g.game.player.position.y, 7); return e.state; });
    if (st === 'windup' && was !== 'windup') windups++;
    if (st === 'hitstun') { held += 1 / 60; longest = Math.max(longest, held); } else held = 0;
    was = st;
  }
  check(windups >= 3, `the thug winds up ${windups} times in 15 s of mashing`);
  const cap = (await fight()).cap;
  check(cap === 90 && longest < cap / 60 + 0.5, `it is never held longer than ${longest.toFixed(2)} s at a time (the cap is ${cap} frames, ${(cap / 60).toFixed(2)} s of stun)`);
}

// ------------------------------------------------------ no own lockout
console.log('\nown moves never lock the player out');
await fresh();
await body([0, 0, 5.3]);
{
  await tap('KeyX', 4);
  const x0 = await api((g) => g.game.player.position.x);
  await page.keyboard.down('KeyD');
  await step(10);
  const mid = await fight();
  const x1 = await api((g) => g.game.player.position.x);
  await page.keyboard.up('KeyD');
  check(mid.blow?.name === 'strike' && x1 - x0 > 0.2, `the feet walk ${(x1 - x0).toFixed(2)} m through the strike's windup (frame ${mid.blow?.frame})`);
  await tap('KeyC', 1);
  check((await fight()).blow === null, 'a dash drops it at once');
}
await fresh();
await body([0, 0, 5.4]);
await tap('KeyR', 1);
await api((g) => { g.game.techniques.resource = 100; g.cast('primary'); });
await step(1);
check((await fight()).blow === null && await api((g) => g.game.techniques.casting), 'a cast takes the hands from a blow at once');
await step(120);
await page.keyboard.press('KeyR');
await step(1);
await api((g) => { g.game.techniques.resource = 100; g.cast('primary'); });
await step(1);
check(await api((g) => g.game.techniques.casting), 'and a cast is never refused for a blow in flight');

console.log('\na boss is on the same rules: the whole blow and its hitstun; its cast takes one light blow; a jab does not stop a committed blow');
await fresh();
await body([0, 0, 5.4], 'kuroda');
await tap('KeyR', 4);
check((await lastLog())?.amount === 4 && (await bodies())[0].state === 'hitstun', `the Enforcer takes ${(await lastLog())?.amount} from a jab (a thug 4) and is held in hitstun (${(await bodies())[0].state})`);
await step(40);
{
  await api((g) => { const e = g.game.encounters.enemies[0]; e.setState('cast'); e.castHits = 0; });
  await tap('KeyR', 4);
  const one = (await bodies())[0].state;
  await step(30);
  await api((g) => { const e = g.game.encounters.enemies[0]; if (e.state !== 'cast') e.setState('cast'); });
  await tap('KeyR', 4);
  const two = (await bodies())[0].state;
  check(one === 'cast' && two === 'hitstun', `his cast's windup takes the first jab and goes on (${one}); the next stops it (${two})`);
  await api((g) => { const e = g.game.encounters.enemies[0]; e.setState('chase'); });
}
await fresh();
await body([0, 0, 5.4], 'thug', false);
{
  const committed = await api((g) => { const e = g.game.encounters.enemies[0]; e.attackCd = 0; for (let i = 0; i < 40 && !(e.state === 'windup' && e.stateTime > 0.3); i++) g.step(1, 1 / 60); return e.state; });
  await tap('KeyR', 4);
  const st = (await bodies())[0].state;
  check(committed === 'windup' && (st === 'windup' || st === 'strike' || st === 'recover'), `a jab into a committed wind-up does not stop it (${committed} then ${st})`);
}

console.log('\na cast takes one jab in its windup and comes out; a slam stops it');
// A thug's jab, then a brawler's slam, timed to land in the windup of the
// Technique's primary, with god mode off so the blow lands.
async function castUnder(key) {
  await fresh();
  await body([0, 0, 5.4], key, false);
  return api((g) => {
    const G = g.game, e = G.encounters.enemies[0];
    g.god(false); G.combat.hp = G.combat.maxHp = 1000;
    e.attackCd = 0;
    for (let i = 0; i < 120 && e.state !== 'windup'; i++) { g.step(1, 1 / 60); e.position.set(0, e.position.y, 5.4); }
    // The cast's windup, read from one dropped at once; the real one starts
    // when the blow is half that windup from landing.
    G.techniques.resource = 100;
    g.cast('primary');
    const impactAt = G.techniques.current.impactAt;
    G.techniques.interrupt();
    const windup = e.attack.windup;
    for (let i = 0; i < 120 && e.state === 'windup' && e.stateTime < windup - impactAt * 0.5; i++) { g.step(1, 1 / 60); e.position.set(0, e.position.y, 5.4); }
    G.techniques.resource = 100;
    g.cast('primary');
    const c = G.techniques.current;
    const hp0 = G.combat.hp;
    let landedAt = null, fired = false, dropped = false;
    for (let i = 0; i < 180 && !fired && !dropped; i++) {
      g.step(1, 1 / 60);
      e.position.set(0, e.position.y, 5.4);
      if (landedAt === null && G.combat.hp < hp0) landedAt = c.t;
      if (c.fired) fired = true;
      else if (G.techniques.current !== c) dropped = true;
    }
    return { impactAt: c.impactAt, windup, landedAt, fired, dropped, took: hp0 - G.combat.hp };
  });
}
{
  // The cast starts once the blow is already winding up, so the blow lands early in the cast's windup.
  const jab = await castUnder('thug');
  check(jab.landedAt !== null && jab.landedAt < jab.impactAt && jab.took > 0, `the thug's jab lands ${jab.landedAt?.toFixed(2)} s into a windup of ${jab.impactAt?.toFixed(2)} s, for ${Math.round(jab.took)}`);
  check(jab.fired && !jab.dropped, `and the cast still comes out (${jab.fired ? 'fired' : 'dropped'})`);
  const slam = await castUnder('bruiser');
  check(slam.landedAt !== null && slam.landedAt < slam.impactAt && slam.dropped && !slam.fired, `a brawler's slam in the windup stops the cast (landed ${slam.landedAt?.toFixed(2)} s in, ${slam.dropped ? 'dropped' : 'fired'})`);
}

// ------------------------------------------------------------ the guard
// A thug at the front (or behind), swinging, with god mode off so a blow
// that lands shows on health. `soon(n)` steps until its blow is `n` frames
// from landing; the bodies hold their places.
const guardOf = async () => (await fight()).guard;
async function swinging(key = 'thug', at = [0, 0, 5.4], view = 'third') {
  await fresh(view);
  await body(at, key, false);
  await api((g) => { const G = g.game; g.god(false); G.combat.hp = G.combat.maxHp = 1000; G.encounters.enemies[0].attackCd = 9; });
  await pin([0, 0, 7]);
}
const hold = () => pin([0, 0, 7]);
// Fight frames with the bodies held where they stand.
const held = async (n) => { const t0 = (await fight()).tick; for (let i = 0; i < n * 4 && (await fight()).tick < t0 + n; i++) { await step(1); await hold(); } };
const soon = (n) => api((g, n) => {
  const G = g.game, e = G.encounters.enemies[0];
  e.attackCd = Math.min(e.attackCd, 0);
  for (let i = 0; i < 400; i++) {
    if (e.state === 'windup' && e.attack.windup - e.stateTime <= n / 60 + 1e-6) return { ok: true, left: Math.round((e.attack.windup - e.stateTime) * 60) };
    g.step(1, 1 / 60);
    for (const b of G.encounters.enemies) { b.home ??= b.position.clone(); b.position.x = b.home.x; b.position.z = b.home.z; }
    G.player.position.x = 0; G.player.position.z = 7;
  }
  return { ok: false, left: null };
}, n);
// Steps until the guard logs a strike (or `max` frames), holding the bodies.
async function untilStrike(max = 40) {
  const n0 = (await guardOf()).log.filter((l) => l.t !== 'whiff').length;
  for (let i = 0; i < max; i++) {
    const strikes = (await guardOf()).log.filter((l) => l.t !== 'whiff');
    if (strikes.length > n0) return strikes.at(-1);
    await step(1); await hold();
  }
  return null;
}
const hp = () => api((g) => g.game.combat.hp);
const shotAt = async (name) => { if (!shots) return; const f = join(out, `${name}.png`); await page.screenshot({ path: f }); console.log(`  ${f}`); };

console.log('\nZ held blocks a blow in front');
await swinging();
{
  const r = await guardOf();
  check(r.rules.arc === Math.PI / 3 && r.rules.size === 100 && r.rules.fill === 2.2 && r.rules.regen === 0.25 && r.rules.breakFrames === 80, `the rules: a 120° front, a meter of ${r.rules.size} filling ${r.rules.fill} a point and draining ${r.rules.regen} a frame, broken for ${r.rules.breakFrames}`);
  await page.keyboard.down('KeyZ');
  await step(2); await hold();
  const g0 = await guardOf();
  check(g0.state === 'up' && g0.hud.stance === 'hold' && g0.hud.mark && g0.hud.meter, `held, the guard is up: the arms cross (${g0.hud.stance}), a wedge marks the front on the ground (${g0.hud.mark}), and the HUD shows the guard (${g0.hud.text})`);
  await soon(8);
  await shotAt('guard');
  if (shots) {
    for (const v of ['top', 'first']) { await api((g, v) => g.camera(v), v); await step(1); await hold(); await shotAt(`guard-${v}`); }
    await api((g) => { g.camera('third'); g.look(0, -0.12); }); await step(1); await hold();
  }
  const hp0 = await hp();
  const l = await untilStrike();
  const g1 = await guardOf();
  const dmg = 11;
  check(l?.t === 'blocked' && l.front && (await hp()) === hp0, `the thug's jab is blocked: ${l?.t}, health ${hp0} to ${await hp()}`);
  check(g1.state === 'blockstun' && Math.abs(g1.meter - dmg * 2.2) < 1e-6, `it holds the guard in blockstun and fills the meter ${g1.meter.toFixed(1)} (${dmg} x 2.2)`);
  for (let i = 0; i < 60 && (await guardOf()).state === 'blockstun'; i++) await step(1);
  const bs = (await fight()).tick - l.tick;
  const want = Math.max(1, Math.round((4 + dmg * 0.55) * 0.6));
  check(bs === want && (await guardOf()).state === 'up', `blockstun lasts ${bs} frames ((4 + ${dmg} x 0.55) x 0.6 = ${want}), then the guard is up again while Z is held`);
  check((await guardOf()).hud.text === String(Math.round((1 - g1.meter / 100) * 100)), `the HUD's guard reads ${(await guardOf()).hud.text}`);
  // The feet under a raised guard.
  const pace = async () => { const z0 = await api((g) => g.game.player.position.z); await page.keyboard.down('KeyS'); await step(30); await page.keyboard.up('KeyS'); const z1 = await api((g) => g.game.player.position.z); await api((g) => g.teleport([0, 0, 7])); await step(10); return z1 - z0; };
  await api((g) => { g.game.encounters.enemies[0].attackCd = 99; });
  const guarded = await pace();
  await page.keyboard.up('KeyZ');
  await step(2);
  const meterDown = (await guardOf()).meter;
  await ticks(40);
  const drained = meterDown - (await guardOf()).meter;
  check(Math.abs(drained - 40 * 0.25) < 0.3, `let go, the meter drains ${drained.toFixed(2)} in 40 frames (0.25 a frame)`);
  const free = await pace();
  check(guarded > 0.3 && guarded < free * 0.6, `the feet walk ${guarded.toFixed(2)} m in half a second behind a guard, ${free.toFixed(2)} m without`);
}

console.log('\na blow from behind goes through the guard');
await swinging('thug', [0, 0, 8.6]);
{
  await page.keyboard.down('KeyZ');
  await step(2); await hold();
  await soon(6);
  const hp0 = await hp();
  const l = await untilStrike();
  await page.keyboard.up('KeyZ');
  check(l?.t === 'hit' && !l.front && (await hp()) < hp0, `with the guard up and facing away, the jab lands: ${l?.t}, health ${hp0} to ${await hp()}`);
}

console.log('\nthe guard breaks: dizzy, and open');
await swinging('bruiser', [0, 0, 5.5]);
{
  await page.keyboard.down('KeyZ');
  await step(2); await hold();
  const outcomes = [];
  for (let i = 0; i < 6 && !outcomes.includes('broken'); i++) {
    await soon(3);
    const l = await untilStrike();
    outcomes.push(l?.t);
  }
  const g1 = await guardOf();
  check(outcomes.at(-1) === 'broken' && outcomes.slice(0, -1).every((t) => t === 'blocked') && outcomes.length === Math.ceil(100 / (16 * 1.35 * 2.2)), `slams on the guard: ${outcomes.join(', ')} (each fills ${(16 * 1.35 * 2.2).toFixed(1)})`);
  check(g1.state === 'dizzy' && g1.left === 80 && g1.meter === 0, `broken, the body is dizzy for ${g1.left} frames and the meter starts over`);
  await step(16); await hold();
  const hudNow = await guardOf();
  check(hudNow.hud.text === 'Dizzy' && hudNow.hud.state === 'dizzy', `the HUD's guard reads "${hudNow.hud.text}"`);
  await shotAt('guard-break');
  // A broken guard comes back after its frames, whatever Z does, and a blow in them lands.
  await api((g) => { g.game.encounters.enemies[0].attackCd = 0; });
  let landed = null;
  const hp0 = await hp();
  const brokeAt = g1.log.at(-1).tick;
  for (let i = 0; i < 400 && (await guardOf()).state === 'dizzy'; i++) {
    await step(1); await hold();
    const l = (await guardOf()).log.at(-1);
    if (l.t === 'hit') landed = l;
  }
  const dizzy = (await fight()).tick - brokeAt;
  await ticks(1);
  const after = (await guardOf()).state;
  await page.keyboard.up('KeyZ');
  check(dizzy === 80 && after === 'up', `it stays dizzy for ${dizzy} frames with Z held, then the guard comes back up (${after})`);
  check(!landed || (await hp()) < hp0, landed ? `a slam in them lands for ${hp0 - (await hp())}` : 'no slam came in the dizzy frames');
}

console.log('\nZ tapped parries; the attacker reels, and its punishment is a counter');
await swinging();
{
  await soon(4);
  await page.keyboard.press('KeyZ');
  const hp0 = await hp();
  const l = await untilStrike(20);
  const f = await fight();
  check(l?.t === 'parried' && l.frame <= 10 && (await hp()) === hp0, `the tap meets the jab ${l?.frame} frames after the press: ${l?.t}, no damage`);
  check(f.bodies[0].state === 'reeling' && f.bodies[0].reel >= 54 && f.guard.counterOn === 'thug' && f.guard.state === 'down', `the thug reels (${f.bodies[0].state}, ${f.bodies[0].reel} frames left) and the parrier is free at once (${f.guard.state})`);
  await step(3); await hold();
  await shotAt('parry');
  if (shots) { for (let i = 0; i < 20; i++) { await step(1); await hold(); } await shotAt('parry-reel'); }
  // Punish: R twice, the chain on the reeling thug.
  await held(6);
  await page.keyboard.press('KeyR'); await held(4);
  await page.keyboard.press('KeyR'); await held(8);
  const hits = (await fight()).log.filter((x) => x.target === 'thug').slice(-2);
  check(hits.length === 2 && hits.every((x) => x.counter && x.scale === 1.5) && hits[0].amount === 6 && hits[1].amount === Math.round(5 * 1.5), `the punish is a counter: ${hits.map((x) => `${x.blow} ${x.amount} (x${x.scale})`).join(', ')}, no falloff`);
  // Reeling held for its frames, from a fresh parry with nothing landing on it.
}
await swinging();
{
  await soon(4);
  await page.keyboard.press('KeyZ');
  const p = await untilStrike(20);
  for (let i = 0; i < 300 && (await bodies())[0].state === 'reeling'; i++) { await step(1); await hold(); }
  const reel = (await fight()).tick - p.tick;
  check(p?.t === 'parried' && reel === 56, `left alone, the thug reels ${reel} frames and then fights again (${(await bodies())[0].state})`);
  // The counter's opener, a knock 1.25x as hard, once the reel is over but inside the 120 frames.
  await api((g) => { g.game.encounters.enemies[0].attackCd = 9; });
  const g1 = await guardOf();
  check(g1.counterLeft > 0 && g1.counterOn === 'thug', `${g1.counterLeft} frames of the counter's window are left`);
  await page.keyboard.press('KeyR'); await held(4);
  const o = await lastLog();
  check(o?.counter && o.scale === 1.5 && o.amount === 6, `the next jab on it opens the counter: ${o?.amount} (x${o?.scale})`);
  await ticks(130);
  await api((g) => { const e = g.game.encounters.enemies[0]; e.position.set(0, e.position.y, 5.4); e.home = e.position.clone(); });
  await tap('KeyR', 4);
  const n = await lastLog();
  check(n?.target === 'thug' && !n.counter && n.scale === 1, `once the combo is over, a jab is a jab again (${n?.amount}, x${n?.scale})`);
}

console.log('\na hold parries in its first 10 frames, then blocks');
await swinging();
{
  await soon(5);
  await page.keyboard.down('KeyZ');
  const l = await untilStrike(20);
  await page.keyboard.up('KeyZ');
  check(l?.t === 'parried' && l.frame <= 10, `pressed ${l?.frame} frames before the jab and held: ${l?.t}`);
}
await swinging();
{
  await soon(16);
  await page.keyboard.down('KeyZ');
  const l = await untilStrike(30);
  await page.keyboard.up('KeyZ');
  check(l?.t === 'blocked' && l.frame > 10, `pressed ${l?.frame} frames before it and held: ${l?.t}`);
}

console.log('\na tap that meets nothing costs 10 frames; a hold let go costs none');
await fresh();
await body([0, 0, 5.4]);
{
  await tap('KeyZ', 1);
  const g0 = await guardOf();
  await ticks(11);
  await page.keyboard.press('KeyR');
  let open = 0;
  let early = false;
  for (let i = 0; i < 30 && (await guardOf()).state === 'parry'; i++) { if ((await fight()).blow) early = true; await ticks(1); open++; }
  const g1 = await guardOf();
  const whiff = g1.log.at(-1);
  check(g0.state === 'parry' && whiff?.t === 'whiff' && whiff.frame === 20, `the tap is a parry until frame ${whiff?.frame} (10 of window, 10 of whiff lag)`);
  const f = await fight();
  check(!early && f.blow?.name === 'jab' && f.blow.frame === 1, `R pressed in the whiff lag waits for it and comes out as it ends (${f.blow?.name} frame ${f.blow?.frame})`);
  await step(30);
  await page.keyboard.down('KeyZ');
  await ticks(12);
  await page.keyboard.up('KeyZ');
  await ticks(1);
  const g2 = await guardOf();
  check(g2.state === 'down', `Z held 12 frames and let go comes down at once (${g2.state})`);
}

console.log('\nZ takes a blow back in its windup; tapped once it is out, it cancels the blow into the parry');
await fresh();
await body([0, 0, 5.3]);
{
  const pool0 = (await fight()).strike.pool;
  await tap('KeyX', 5);
  const b = (await fight()).blow;
  await tap('KeyZ', 1);
  const f = await fight();
  check(b?.name === 'strike' && b.frame < 24 && f.blow === null && f.guard.state === 'parry' && f.strike.pool === pool0, `Z on frame ${b?.frame} of the strike's windup drops it for the guard (${f.guard.state}), and spends no aura`);
}
await fresh();
await body([0, 0, 5.4]);
{
  await tap('KeyR', 3);
  // The jab landed; Z tapped 3 frames before it ends.
  const end = rules.jab.total;
  while ((await fight()).blow && (await fight()).blow.frame < end - 3) await ticks(1);
  // A cancel costs meter: enough for this one.
  await api((g) => { g.game.aura.meter = 100; });
  const n0 = (await fight()).cancels.length;
  await tap('KeyZ', 1);
  const f = await fight(), c = f.cancels.at(-1);
  check(f.blow === null && f.guard.state === 'parry' && f.guard.frame === 1 && f.cancels.length === n0 + 1 && c.from === 'jab' && c.into === 'guard' && c.cost === 10, `tapped 3 frames before the jab ends, the jab is cancelled into the parry on the press, for 10 (${f.guard.state} frame ${f.guard.frame}, ${c?.from} into ${c?.into}, cost ${c?.cost})`);
}

console.log('\nthe dash on C is the dodge');
await swinging();
{
  check((await guardOf()).rules.iFrames === 14 && (await guardOf()).rules.dodgeRecovery === 4 && (await guardOf()).rules.dodgeCooldown === 16, 'the rules: 14 frames untouchable, 4 of recovery, 16 of cooldown');
  await soon(4);
  const hp0 = await hp();
  await tap('KeyC', 1);
  const l = await untilStrike(20);
  check(l?.t === 'evaded' && (await hp()) === hp0, `dashed as the jab comes, it passes through: ${l?.t} on dodge frame ${l?.frame}`);
}
await fresh();
await step(40);
{
  await tap('KeyC', 1);
  let evading = 0;
  for (let i = 0; i < 30; i++) { if ((await guardOf()).evading) evading++; await ticks(1); }
  check(evading === 14, `strikes pass through for ${evading} frames`);
  await step(40);
  await tap('KeyC', 1);
  while ((await guardOf()).dodge < 14) await ticks(1);
  await page.keyboard.press('KeyR');
  let came = null;
  for (let i = 0; i < 20 && came === null; i++) { await ticks(1); const f = await fight(); if (f.blow) came = f.guard.dodge === null ? 'after' : f.guard.dodge; }
  check(came === 'after', `R pressed on the dodge's frame 14 waits, and comes out once its 18 frames are over (${came})`);
}
await fresh();
{
  const at = async () => api((g) => g.game.player.dashTimer > 0);
  await tap('KeyC', 1);
  let again = null;
  for (let i = 2; i < 60 && again === null; i++) {
    await step(1);
    await page.keyboard.press('KeyC');
    if (await at() && i > 12) again = i;
  }
  check(again !== null && again >= 33 && again <= 36, `the next dash comes ${again} frames after the first (14 + 4 + 16 = 34)`);
  // Let the dash run out before the next scene.
  await step(30);
}

// ------------------------------------------------------------ cancels
// Issue #131: once a move is out, any other action takes over, free; the
// move a cancel starts winds up in half its time; a fresh direction out of
// a heavy or a cast dashes; casts cancel in and out; the aura meter fills
// from hits and Q spends a bar.
const meterOf = async () => (await fight()).meter;
const setMeter = (v) => api((g, v) => { g.game.aura.meter = v; }, v);
const refill = () => api((g) => { const t = g.game.techniques; t.resource = t.def.resource.max; for (const k of Object.keys(t.cooldown)) t.cooldown[k] = 0; });
const castOf = () => api((g) => { const c = g.game.techniques.current; return c && { slot: c.slot, t: c.t, impactAt: c.impactAt, fired: c.fired, held: c.held }; });
const click = async (button = 'left', frames = 1) => { await page.mouse.move(640, 300); await page.mouse.down({ button }); await step(1); await page.mouse.up({ button }); await step(frames - 1); };
const speed = () => api((g) => Math.hypot(g.game.player.velocity.x, g.game.player.velocity.z));
const now = async () => (await fight()).tick;
// Fight frames until `pred(fight view)` holds, up to `max`; returns that view or null.
const until = async (pred, max = 60) => { for (let i = 0; i < max; i++) { const f = await fight(); if (pred(f)) return f; await ticks(1); } return null; };
// Blows and cancels logged after fight frame `t0`.
const since = (f, t0) => ({ log: f.log.filter((l) => l.tick > t0), cancels: f.cancels.filter((c) => c.tick > t0) });
// Fight frames until a blow logged after `t0` matches `pred`; that entry, or null.
const logged = async (t0, pred, max = 40) => { const f = await until((v) => since(v, t0).log.some(pred), max); return f ? since(f, t0).log.find(pred) : null; };
const cr = (await fight()).cancelRules;

console.log('\ncancels: once a move is out, any other action takes over, for aura meter');
check(cr.cost === 10 && cr.whiff === 20 && cr.refund === true && cr.loan === 45 && cr.chain === 20 && cr.windup === 0.5 && cr.dash === 1.8 && cr.dashFrames === 10, `the rules: cancels cost ${cr.cost} on a hit and ${cr.whiff} on a whiff, a loan of ${cr.loan} frames a hit pays back, windup x${cr.windup}, a dash of ${cr.dash}x the walk for ${cr.dashFrames} frames, and a blow ${cr.chain} frames after a cancel counts as cancelled`);
await fresh();
await setMeter(200);
await body([0, 0, 5.4]);
{
  const t0 = await now();
  await tap('KeyR', 1);
  await tap('KeyX', 1);
  const mid = await fight();
  check(mid.blow?.name === 'jab' && mid.blow.frame === 2 && since(mid, t0).cancels.length === 0, `X pressed on the jab's frame 2, in its windup, waits (${mid.blow?.name} frame ${mid.blow?.frame})`);
  const f = await until((v) => v.blow?.name === 'strike', 20);
  const c = f && since(f, t0).cancels[0], jab = f && since(f, t0).log.find((l) => l.blow === 'jab');
  check(c?.from === 'jab' && c.frame === 3 && c.into === 'heavy' && c.connected && c.cost === 10, `the jab lands on frame 3 and X cancels it into the strike for 10 (${c?.from} frame ${c?.frame} into ${c?.into}, ${c?.connected ? 'on hit' : 'on whiff'}, cost ${c?.cost})`);
  check(c && jab?.target && c.tick === jab.tick + 1, `on the first fight frame after the jab's freeze (hit on ${jab?.tick}, cancel on ${c?.tick})`);
  check(f?.blow.startup === 12, `the strike a cancel starts winds up in half its time: ${f?.blow.startup} frames, not ${rules.strike.startup}`);
  const hit = await logged(t0, (l) => l.blow === 'strike');
  check(hit?.frame === 12, `and lands on its frame 12 (${hit?.frame}, ${hit?.target ?? 'missed'})`);
}
await fresh();
await setMeter(200);
{
  // A whiff: the jab's own button waits for it; any other cancels it.
  const t0 = await now();
  await tap('KeyR', 8);
  await tap('KeyR', 1);
  const f = await fight();
  check(f.blow?.name === 'jab' && f.blow.frame === 9 && since(f, t0).cancels.length === 0, `R on frame 8 of a jab that missed waits for it to end (still the jab, frame ${f.blow?.frame})`);
  const next = await until((v) => v.blow?.frame === 1, 12);
  check(next?.blow.name === 'cross' && next.blow.startup === rules.cross.startup && since(next, t0).cancels.length === 0, `the cross comes as it ends, with its full windup (${next?.blow.startup}) and no cancel`);
  await step(70);
  const t1 = await now();
  await tap('KeyR', 4);
  await tap('KeyX', 1);
  const g = await fight(), c = since(g, t1).cancels[0];
  check(g.blow?.name === 'strike' && c?.from === 'jab' && !c.connected && c.cost === 20 && g.blow.startup === 12, `X on frame 4 of a jab that missed cancels it all the same, for 20 (${c?.from} into ${c?.into}, ${c?.connected ? 'hit' : 'whiff'}, cost ${c?.cost}, windup ${g.blow?.startup})`);
  await step(60);
}
await fresh();
await setMeter(200);
await body([0, 0, 5.3]);
{
  await api((g) => g.auraReady());
  const t0 = await now();
  await tap('KeyX', 1);
  await logged(t0, (l) => l.blow === 'strike');
  await tap('KeyR', 1);
  const f = await until((v) => v.blow?.name === 'jab', 12);
  const c = f && since(f, t0).cancels[0];
  check(c?.from === 'strike' && c.into === 'light' && f.blow.startup === 2, `R after the strike lands cancels it into a jab that winds up in 2 frames, not ${rules.jab.startup} (${c?.from} into ${c?.into}, ${f?.blow?.startup})`);
  await step(60);
}

console.log('\ncancelling into a fresh direction dashes');
await fresh();
await setMeter(200);
{
  await api((g) => g.auraReady());
  const t0 = await now();
  await tap('KeyX', 1);
  await until((v) => v.blow?.frame >= 25, 40);
  const x0 = await api((g) => g.game.player.position.x);
  await page.keyboard.down('KeyD');
  await step(1);
  const f = await fight(), c = since(f, t0).cancels[0];
  check(f.blow === null && c?.from === 'strike' && c.into === 'dash' && f.rushing && c.cost === 20, `D pressed after the strike's first live frame ends it in a dash, for the whiff's 20 (${c?.from} into ${c?.into}, dashing ${f.rushing}, cost ${c?.cost})`);
  const vs = [];
  for (let i = 0; i < 14; i++) { await step(1); vs.push(await speed()); }
  const fast = vs.filter((v) => Math.abs(v - 1.8 * 4.1) < 0.05).length;
  const x1 = await api((g) => g.game.player.position.x);
  await step(20);
  const walk = await speed();
  await page.keyboard.up('KeyD');
  check(fast === 10, `at ${(1.8 * 4.1).toFixed(2)} m/s (1.8 x the walk's 4.1) for ${fast} frames`);
  check(Math.abs(walk - 4.1) < 0.1, `then a walk again (${walk.toFixed(2)} m/s), ${(x1 - x0).toFixed(2)} m on`);
  if (shots) {
    // The dash once more, captured mid-way: the afterimages in the aura's colour.
    await step(40);
    await api((g) => { g.camera('top'); g.step(10); });
    await tap('KeyX', 1);
    await until((v) => v.blow?.frame >= 26, 40);
    await page.keyboard.down('KeyA');
    await step(5);
    await shotAt('cancel-dash');
    await page.keyboard.up('KeyA');
  }
  await step(30);
}
await fresh();
await setMeter(200);
{
  // A direction held since before the strike came out is not a fresh one.
  const t0 = await now();
  await page.keyboard.down('KeyD');
  await step(3);
  await tap('KeyX', 1);
  await until((v) => v.blow?.frame >= 30, 40);
  const f = await fight();
  await page.keyboard.up('KeyD');
  check(f.blow?.name === 'strike' && !f.rushing && since(f, t0).cancels.length === 0, `a direction held from before the strike does not dash it (${f.blow?.name} frame ${f.blow?.frame})`);
  await step(40);
  const t1 = await now();
  await tap('KeyR', 4);
  await page.keyboard.down('KeyD');
  await step(2);
  const g = await fight();
  await page.keyboard.up('KeyD');
  check(g.blow?.name === 'jab' && !g.rushing && since(g, t1).cancels.length === 0, `a fresh direction out of a jab does not dash: lights chain, and the feet walk through them (${g.blow?.name})`);
  await step(30);
}
{
  // Strike, dash in, jab: the jab lands inside the strike's hitstun, a combo.
  // Without the dash the thug is out of reach by then.
  const link = async (dash) => {
    await fresh();
await setMeter(200);
    await body([0, 0, 5.3]);
    await api((g) => g.auraReady());
    const t0 = await now();
    await tap('KeyX', 1);
    await logged(t0, (l) => l.blow === 'strike');
    if (dash) await page.keyboard.down('KeyW');
    await ticks(8);
    if (dash) await page.keyboard.up('KeyW');
    await page.keyboard.press('KeyR');
    const j = await logged(t0, (l) => l.blow === 'jab', 12);
    const f = await fight();
    await step(40);
    return { j, dashed: since(f, t0).cancels.some((c) => c.into === 'dash') };
  };
  const d = await link(true);
  check(d.dashed && d.j?.target === 'thug' && d.j.hits === 1, `strike, dash, jab: the jab lands as the combo's second hit (${d.j?.target ?? 'missed'}, after ${d.j?.hits ?? '-'} hit)`);
  const w = await link(false);
  check(!w.dashed && !w.j?.target, `strike, then a jab with no dash: the thug is out of reach by then (${w.j?.target ?? 'missed'})`);
}

console.log('\ncasts cancel in and out, and still pay their own resource');
await fresh();
await setMeter(200);
await body([0, 0, 5.4]);
{
  await refill();
  await click('left', 1);
  const plain = await castOf();
  await api((g) => g.game.techniques.interrupt());
  await refill();
  await step(30);
  const t0 = await now();
  await click('left', 1);
  await tap('KeyR', 1);
  const mid = await fight(), c0 = await castOf();
  check(c0 && !c0.fired && !mid.blow && since(mid, t0).cancels.length === 0, `R pressed in a cast's windup waits for it (cast at ${c0?.t.toFixed(2)} s of ${c0?.impactAt.toFixed(2)})`);
  const f = await until((v) => v.blow !== null, 60);
  const c = f && since(f, t0).cancels[0];
  check(c?.from === 'cast' && c.into === 'light' && f.blow.startup === 2 && !(await castOf()) && c.cost === (c.connected ? 10 : 20), `the cast fires and the jab cancels it at once, winding up in 2 frames, for ${c?.cost} out of a cast that ${c?.connected ? 'hit' : 'missed'} (${c?.from} into ${c?.into}, on the cast's frame ${c?.frame})`);
  await step(40);
  await refill();
  const t1 = await now();
  await tap('KeyR', 1);
  await logged(t1, (l) => l.target === 'thug', 6);
  const r0 = await api((g) => g.game.techniques.resource);
  await click('left', 1);
  const cast = await castOf(), g = await fight(), k = since(g, t1).cancels[0];
  const r1 = await api((g) => g.game.techniques.resource);
  check(cast && k?.from === 'jab' && k.into === 'cast' && k.cost === 10 && Math.abs(cast.impactAt - plain.impactAt * 0.5) < 0.01, `a jab that landed cancels into a cast whose windup is ${cast?.impactAt.toFixed(3)} s, half of ${plain?.impactAt.toFixed(3)} s, for 10 (${k?.from} into ${k?.into}, cost ${k?.cost})`);
  check(r1 < r0, `the cast still pays its ${Math.round(r0 - r1)} Fuel`);
  await step(60);
}
await fresh();
await setMeter(200);
{
  await refill();
  const t0 = await now();
  await click('left', 2);
  const r0 = await api((g) => g.game.techniques.resource);
  const c0 = await castOf();
  await tap('KeyZ', 1);
  const f = await fight(), r1 = await api((g) => g.game.techniques.resource);
  check(c0 && !c0.fired && !(await castOf()) && f.guard.state === 'parry' && since(f, t0).cancels.length === 0 && r1 <= r0 + 1, `Z in a cast's windup takes it back for the guard (${f.guard.state}); the Fuel it paid stays spent`);
  await step(40);
  await refill();
  const t1 = await now();
  await click('left', 1);
  for (let i = 0; i < 60 && !(await castOf())?.fired; i++) await ticks(1);
  await tap('KeyZ', 1);
  const g = await fight(), c = since(g, t1).cancels[0];
  check(c?.from === 'cast' && c.into === 'guard' && g.guard.state === 'parry' && !(await castOf()), `Z once the cast has fired cancels it into the guard (${c?.from} into ${c?.into}, ${g.guard.state})`);
  await step(40);
  await refill();
  const t2 = await now();
  await click('left', 1);
  for (let i = 0; i < 60 && !(await castOf())?.fired; i++) await ticks(1);
  await click('right', 1);
  const h = await fight(), cc = since(h, t2).cancels[0], held = await castOf();
  check(cc?.from === 'cast' && cc.into === 'cast' && held?.slot === 'secondary', `RMB once the LMB cast has fired cancels it into the next cast (${cc?.from} into ${cc?.into}, now ${held?.slot})`);
  await step(60);
  await refill();
  const t3 = await now();
  await click('left', 1);
  for (let i = 0; i < 60 && !(await castOf())?.fired; i++) await ticks(1);
  await page.keyboard.down('KeyD');
  await step(1);
  const d = await fight(), dc = since(d, t3).cancels[0];
  await page.keyboard.up('KeyD');
  check(dc?.from === 'cast' && dc.into === 'dash' && d.rushing, `a fresh direction once the cast has fired dashes out of it (${dc?.from} into ${dc?.into})`);
  await step(40);
}

console.log('\na cancel is a loan: a hit soon after pays back what it cost');
await fresh();
{
  await setMeter(50);
  const t0 = await now();
  await tap('KeyR', 4);
  await tap('KeyX', 1);
  const f = await fight(), c = since(f, t0).cancels[0];
  check(c?.cost === 20 && Math.abs(f.meter.value - 30) < 1e-6 && f.loan?.amount === 20, `a whiffed jab cancelled into X spends 20 (meter ${f.meter.value.toFixed(1)}), lent for ${f.loan?.left} frames`);
  await ticks(46);
  const g = await fight();
  check(g.loan === null && Math.abs(g.meter.value - 30) < 1e-6, `no hit inside 45 frames: the loan lapses and the meter stays at ${g.meter.value.toFixed(1)}`);
  await step(30);
  await body([0, 0, 5.4]);
  await setMeter(50);
  const t1 = await now();
  await tap('KeyR', 1);
  await logged(t1, (l) => l.target === 'thug', 6);
  const m1 = (await meterOf()).value;
  await tap('KeyX', 1);
  const k = await until((v) => since(v, t1).cancels.length > 0, 15), kc = k && since(k, t1).cancels[0];
  check(kc?.cost === 10 && Math.abs(k.meter.value - (m1 - 10)) < 1e-6 && k.loan?.amount === 10, `a jab that landed cancelled into X spends 10 (meter ${m1.toFixed(1)} to ${k.meter.value.toFixed(1)})`);
  await logged(t1, (l) => l.blow === 'strike', 30);
  const h = await fight();
  const refund = h.meter.log.filter((l) => l.t === 'refund' && l.tick > t1);
  check(refund.length === 1 && refund[0].n === 10 && h.loan === null, `and the strike lands 12 frames later: the 10 comes back (${refund.length ? `refund ${refund[0].n}` : 'no refund'}, meter ${h.meter.value.toFixed(1)})`);
  await step(60);
}

console.log('\ntoo little meter: the cancel does not happen, and the press waits for the move to end');
// Each block reads the frame a press made under the price comes out on: the
// frame after the move's last, as a buffered press comes, with its full windup.
const refusedSince = (f, t0) => f.refusals.filter((r) => r.tick > t0);
// Fight frames until the player's blow is `name` at frame 1; the tick before it and the blow then.
const firstFrameOf = async (name, max = 60) => {
  let before = await fight();
  for (let i = 0; i < max; i++) {
    await ticks(1);
    const f = await fight();
    if (f.blow?.name === name && f.blow.frame === 1) return { before, f };
    before = f;
  }
  return null;
};
await fresh();
{
  await setMeter(15);
  const t0 = await now();
  await tap('KeyR', 4);
  const j = await fight(), jab1 = j.tick - j.blow.frame + 1;
  await tap('KeyX', 1);
  const f = await fight(), r = refusedSince(f, t0)[0];
  check(r?.from === 'jab' && r.into === 'heavy' && r.cost === 20 && f.blow?.name === 'jab' && f.meter.value === 15 && since(f, t0).cancels.length === 0, `X on frame 4 of a whiffed jab with 15 in the meter is refused (${r ? `${r.from} into ${r.into}, needs ${r.cost}` : 'no refusal'}); the jab runs on (frame ${f.blow?.frame}) and the meter keeps its ${f.meter.value}`);
  const flick = await page.waitForSelector('.aura-meter .bars.short > i > u', { timeout: 300 }).then(() => true, () => false);
  const tick = await page.evaluate(() => document.querySelector('.aura-meter .bars.short > i > u')?.style.left ?? null);
  check(flick && tick === '20%', `the meter's bars dim and flicker once, with a red tick at the price (${flick ? `flickering, tick at ${tick}` : 'still'})`);
  if (shots) {
    await shotAt('refused-cancel');
    // The meter, close up: the bars over the aura's name, the red tick at 20.
    await sharp(join(out, 'refused-cancel.png')).extract({ left: 0, top: 640, width: 320, height: 60 }).resize(1280).toFile(join(out, 'refused-cancel-meter.png'));
  }
  const s = await firstFrameOf('strike');
  check(s?.f.tick - jab1 === rules.jab.total && s.f.blow.startup === rules.strike.startup && since(s.f, t0).cancels.length === 0, `the strike comes ${s?.f.tick - jab1} frames after the jab's first, on the frame after its ${rules.jab.total}, with its full ${s?.f.blow.startup}-frame windup, and nothing is cancelled`);
  await step(80);
}
await fresh();
await body([0, 0, 5.4]);
{
  await setMeter(9);
  const t0 = await now();
  await tap('KeyR', 1);
  await logged(t0, (l) => l.target === 'thug', 6);
  await setMeter(9);
  await tap('KeyX', 1);
  const f = await until((v) => refusedSince(v, t0).length > 0, 15), r = f && refusedSince(f, t0)[0];
  check(r?.into === 'heavy' && r.cost === 10 && f.blow?.name === 'jab' && since(f, t0).cancels.length === 0, `a jab that landed, with 9 in the meter: X is refused (needs ${r?.cost}) and the jab runs on (frame ${f?.blow?.frame})`);
  // The refused X came out as the jab ended and threw the thug clear: a fresh one.
  await fresh();
  await body([0, 0, 5.4]);
  await setMeter(10);
  const t1 = await now();
  await tap('KeyR', 1);
  await logged(t1, (l) => l.target === 'thug', 6);
  await setMeter(10);
  await tap('KeyX', 1);
  const g = await until((v) => since(v, t1).cancels.length > 0, 15), c = g && since(g, t1).cancels[0];
  check(c?.into === 'heavy' && c.cost === 10 && g.meter.value === 0 && g.blow?.name === 'strike' && refusedSince(g, t1).length === 0, `with exactly 10 it goes through and empties the meter (${c?.from} into ${c?.into}, meter ${g?.meter.value})`);
  await step(80);
}
await fresh();
{
  // Out of a cast and into one: the same price, and a refused one waits the same way.
  await refill();
  await click('left', 1);
  const plain = await castOf();
  await api((g) => g.game.techniques.interrupt());
  await refill();
  await step(30);
  await setMeter(15);
  const t0 = await now();
  await click('left', 1);
  for (let i = 0; i < 60 && !(await castOf())?.fired; i++) await ticks(1);
  await tap('KeyR', 1);
  const f = await fight(), r = refusedSince(f, t0)[0];
  check(r?.from === 'cast' && r.into === 'light' && r.cost === 20 && (await castOf()) && !f.blow, `R once a cast that hit nothing has fired, with 15 in the meter: refused (${r?.from} into ${r?.into}, needs ${r?.cost}), and the cast plays on`);
  let castLeft = 0;
  for (let i = 0; i < 90 && (await castOf()); i++) { await ticks(1); castLeft++; }
  const j = await fight();
  check(j.blow?.name === 'jab' && j.blow.frame === 1 && j.blow.startup === rules.jab.startup && since(j, t0).cancels.length === 0, `the jab comes on the frame the cast ends, ${castLeft} frames on, with its full ${j.blow?.startup}-frame windup`);
  await step(60);
  await body([0, 0, 5.4]);
  await refill();
  const t1 = await now();
  await tap('KeyR', 1);
  await logged(t1, (l) => l.target === 'thug', 6);
  await setMeter(5);
  await click('left', 1);
  const g = await fight(), q = refusedSince(g, t1)[0];
  check(q?.from === 'jab' && q.into === 'cast' && q.cost === 10 && !(await castOf()) && g.blow?.name === 'jab', `LMB after a jab that landed, with 5 in the meter: refused (${q?.from} into ${q?.into}, needs ${q?.cost}), and the jab runs on`);
  let c = null;
  for (let i = 0; i < 30 && !(c = await castOf()); i++) await ticks(1);
  const h = await fight();
  check(c && Math.abs(c.impactAt - plain.impactAt) < 0.01 && since(h, t1).cancels.length === 0 && !h.blow, `the cast comes as the jab ends, with its full windup (${c?.impactAt.toFixed(3)} s of ${plain.impactAt.toFixed(3)})`);
  await step(60);
}
await fresh();
{
  // The cancel's dash pays the price too.
  await api((g) => g.auraReady());
  await setMeter(15);
  const t0 = await now();
  await tap('KeyX', 1);
  await until((v) => v.blow?.frame >= 28, 40);
  await page.keyboard.down('KeyD');
  await step(1);
  const f = await fight(), r = refusedSince(f, t0)[0];
  await step(3);
  const g = await fight();
  await page.keyboard.up('KeyD');
  check(r?.from === 'strike' && r.into === 'dash' && r.cost === 20 && !f.rushing && g.blow?.name === 'strike' && refusedSince(g, t0).length === 1, `D out of the strike with 15 in the meter does not dash (${r?.from} into ${r?.into}, needs ${r?.cost}); the strike runs on and is refused once, not every frame`);
  await step(60);
}
await fresh();
{
  // Z: the guard comes up as the move ends, counted from then.
  await setMeter(0);
  const t0 = await now();
  await tap('KeyR', 5);
  const j = await fight(), jab1 = j.tick - j.blow.frame + 1;
  await tap('KeyZ', 1);
  const f = await fight(), r = refusedSince(f, t0)[0];
  check(r?.into === 'guard' && r.cost === 20 && f.blow?.name === 'jab' && f.guard.state === 'down', `Z on frame 6 of a whiffed jab with an empty meter is refused (needs ${r?.cost}); the jab runs on`);
  const g = await until((v) => v.guard.state !== 'down', 20);
  check(g?.tick - jab1 === rules.jab.total && g.guard.state === 'parry' && g.guard.frame === 1, `the parry comes ${g?.tick - jab1} frames after the jab's first, on the frame after its ${rules.jab.total}, at its frame ${g?.guard.frame}`);
  await step(60);
}

console.log('\nthe combo parry: in hitstun, a Z tap turns back a cancelled follow-up, or any in the air');
// The blows here reach the player through the guard as an enemy's do
// (Guard.take), with or without the mark of a cancel: no enemy cancels.
const strikeMe = (stun, cancelled = false) => api((g, stun, cancelled) => {
  const G = g.game, V = G.player.position.constructor, p = G.player.position;
  // A run of blows here: none of the moment of protection a hurt gives.
  G.combat.invuln = 0;
  return G.fight.guard.take({ from: new V(p.x, p.y + 1, p.z - 1.4), damage: 2, heavy: false, by: null, hitstun: stun, cancelled }).outcome;
}, stun, cancelled);
const mortal = () => api((g) => { const G = g.game; g.god(false); G.combat.hp = G.combat.maxHp = 1000; });
const gv = async () => (await fight()).guard;
// Fight frames until the guard logs a combo parry's tap; that fight view.
const tapped = async () => until((v) => v.guard.log.at(-1)?.t === 'tap', 10);
check(cr.comboParry === true && cr.launchedWindow === 20, `the rules: combo parry ${cr.comboParry ? 'on' : 'off'}; a parry lasts ${cr.launchedWindow} frames from a hit until back down`);
await fresh();
await mortal();
await step(10);
{
  const o = await strikeMe(30);
  await tap('KeyZ', 1);
  const f = await tapped();
  check(o === 'hit' && f?.guard.stunParry === 20 && f.guard.launched && f.guard.window === 20 && f.held.stun > 0, `hit for 30 frames, a Z tap opens a 20-frame window from the press (${f?.guard.stunParry} left, launched ${f?.guard.launched}, stun ${f?.held.stun})`);
  await ticks(4);
  const p = await strikeMe(30, true);
  const g = await fight();
  check(p === 'parried' && g.held.stun === 0 && g.guard.log.at(-1).combo === true, `a follow-up a cancel started, 4 frames on, is parried (${p}) and the hitstun ends (stun ${g.held.stun})`);
  await step(40);
}
await fresh();
await mortal();
await step(10);
{
  await strikeMe(30);
  await tap('KeyZ', 1);
  const f = await tapped();
  await ticks(3);
  await tap('KeyZ', 1);
  const g = await gv();
  check(f && g.stunParry === f.guard.stunParry - 4 && g.log.filter((l) => l.t === 'tap').length === f.guard.log.filter((l) => l.t === 'tap').length, `one tap a hit: a second tap 4 frames on opens nothing (${g.stunParry} left, not 20)`);
  const o = await strikeMe(30);
  const h = await fight();
  check(o === 'hit' && h.held.stun === 30 && h.guard.stunParry === 0, `on the ground, a follow-up no cancel started still lands (${o}, stun ${h.held.stun}): strings that need no cancel still combo`);
  await tap('KeyZ', 1);
  const k = await tapped();
  check(k?.guard.stunParry === 20, `the new hit gives a new tap (${k?.guard.stunParry} left)`);
  await step(60);
}
await fresh();
await mortal();
await step(10);
{
  // A window that runs out in hitstun adds the parry's whiff lag to it.
  await strikeMe(40);
  await tap('KeyZ', 1);
  const f = await tapped();
  const seen = [];
  for (let i = 0; i < 22; i++) { await ticks(1); const v = await fight(); seen.push({ k: v.tick - f.tick, stun: v.held.stun, left: v.guard.stunParry }); }
  const end = seen.find((s) => s.left === 0), prev = seen[seen.indexOf(end) - 1];
  check(end?.k === 20 && end.stun === prev.stun - 1 + 10, `the window runs out 20 frames after the tap and the stun grows by the whiff lag: ${prev?.stun} then ${end?.stun} (10 more, less the frame)`);
  await step(80);
}
await fresh();
await mortal();
await step(10);
{
  // Still open as the hitstun ends: it carries on as a parry, counted from the tap.
  await strikeMe(8);
  await tap('KeyZ', 1);
  const f = await tapped();
  const g = await until((v) => v.held.stun === 0, 20);
  const k = g.tick - f.tick + 1;
  check(g.guard.state === 'parry' && g.guard.frame === k && g.guard.parrying, `the stun ends ${k - 1} frames after the tap and the parry runs on at its frame ${g.guard.frame}, still turning blows back`);
  const w = await until((v) => v.guard.state !== 'parry', 40);
  const whiff = w.guard.log.at(-1);
  check(whiff?.t === 'whiff' && whiff.frame === 30, `its window and lag end on its frame ${whiff?.frame} (20 + 10)`);
  await step(30);
}
await fresh();
await mortal();
await step(10);
{
  // In the air, any follow-up can be parried.
  await api((g) => { g.teleport([0, 6, 7]); });
  await step(2);
  await strikeMe(30);
  await tap('KeyZ', 1);
  await tapped();
  await ticks(3);
  const air = await api((g) => !g.game.player.grounded);
  const o = await strikeMe(30);
  check(air && o === 'parried', `hit in the air, tapped, and a follow-up no cancel started is parried all the same (${o}, in the air ${air})`);
  await step(90);
}

console.log('\nthe launched parry window: from being hit until back down, a parry lasts 20 frames');
await fresh();
await mortal();
await step(10);
{
  await tap('KeyZ', 1);
  const seen = [];
  for (let i = 0; i < 14; i++) { const v = await gv(); if (v.state === 'parry') seen.push([v.frame, v.parrying]); await ticks(1); }
  const lastOn = Math.max(...seen.filter(([, p]) => p).map(([f]) => f));
  check(lastOn === 10 && (await gv()).window === 10, `on the feet and unhit, a tap parries to its frame ${lastOn}`);
  await step(40);
  await api((g) => { g.teleport([0, 7, 7]); });
  await step(2);
  await strikeMe(6);
  await until((v) => v.held.stun === 0, 20);
  const up = await api((g) => !g.game.player.grounded);
  await tap('KeyZ', 1);
  const on = [];
  let whiff = null;
  for (let i = 0; i < 40; i++) {
    const v = await gv();
    if (v.state === 'parry') on.push([v.frame, v.parrying]);
    if (v.log.at(-1)?.t === 'whiff' && !whiff) whiff = v.log.at(-1);
    if (v.state === 'down' && on.length) break;
    await ticks(1);
  }
  const last = Math.max(...on.filter(([, p]) => p).map(([f]) => f));
  check(up && last === 20 && whiff?.frame === 30, `hit in the air, out of the stun and still falling, a tap parries to its frame ${last} and its lag ends on ${whiff?.frame} (20 + 10)`);
  await until((v) => v.guard.launched === false, 120);
  const g = await gv();
  check(!g.launched && g.window === 10 && (await api((g) => g.game.player.grounded)), `back on the ground the window is ${g.window} again`);
  await step(30);
}

console.log('\nthe parry cancels, window or lag, for the whiff cost');
check(cr.parryCancel === true, 'the rules: a parry cancels for the whiff cost (20)');
await fresh();
{
  await setMeter(100);
  const t0 = await now();
  await tap('KeyZ', 1);
  await until((v) => v.guard.state === 'parry' && v.guard.frame === 5, 10);
  await tap('KeyZ', 1);
  const f = await fight(), c = since(f, t0).cancels.at(-1);
  check(c?.from === 'parry' && c.into === 'guard' && c.cost === 20 && c.frame === 6 && f.guard.state === 'parry' && f.guard.frame === 1 && f.meter.value === 80, `a fresh Z tap on the parry's frame ${c?.frame} starts it over at frame ${f.guard.frame} for ${c?.cost} (meter ${f.meter.value})`);
  await step(50);
  await setMeter(100);
  const t1 = await now();
  await tap('KeyZ', 1);
  await until((v) => v.guard.state === 'parry' && v.guard.frame === 13, 20);
  await tap('KeyR', 1);
  const g = await fight(), k = since(g, t1).cancels.at(-1);
  check(k?.from === 'parry' && k.into === 'light' && g.guard.state === 'down' && g.blow?.name === 'jab' && g.blow.frame === 1 && g.meter.value === 80, `R in its whiff lag (frame ${k?.frame}) throws the jab on the press (${g.blow?.name} frame ${g.blow?.frame}), for 20`);
  await step(50);
  await refill();
  await setMeter(100);
  const t2 = await now();
  await tap('KeyZ', 1);
  await until((v) => v.guard.state === 'parry' && v.guard.frame === 8, 20);
  await click('left', 1);
  const h = await fight(), cc = since(h, t2).cancels.at(-1), cast = await castOf();
  check(cc?.from === 'parry' && cc.into === 'cast' && cast && !cast.fired && h.meter.value === 80, `LMB in the window casts (${cast ? 'casting' : 'nothing'}), for 20`);
  await step(80);
  await setMeter(100);
  const t3 = await now();
  await tap('KeyZ', 1);
  await until((v) => v.guard.state === 'parry' && v.guard.frame === 8, 20);
  await tap('KeyC', 1);
  const d = await fight(), dc = since(d, t3).cancels.at(-1);
  check(dc?.from === 'parry' && dc.into === 'dash' && d.guard.dodge !== null && d.meter.value === 80, `C in the window dodges (dodge frame ${d.guard.dodge}), for 20`);
  await step(60);
}
await fresh();
{
  // With no meter it plays out as before.
  await setMeter(0);
  const t0 = await now();
  await tap('KeyZ', 1);
  await until((v) => v.guard.state === 'parry' && v.guard.frame === 5, 10);
  await tap('KeyZ', 1);
  const f = await fight(), r = refusedSince(f, t0)[0];
  check(r?.from === 'parry' && r.into === 'guard' && f.guard.state === 'parry' && f.guard.frame === 6 && since(f, t0).cancels.length === 0, `with an empty meter a fresh tap is refused (${r?.from} into ${r?.into}) and the parry runs on (frame ${f.guard.frame})`);
  const w = await until((v) => v.guard.state !== 'parry', 30);
  check(w?.guard.log.at(-1).t === 'whiff' && w.guard.log.at(-1).frame === 20 && w.guard.state === 'down', `it ends on its frame ${w?.guard.log.at(-1).frame} as before, and the old tap brings no parry after it (${w?.guard.state})`);
  await step(40);
  const t1 = await now();
  await tap('KeyZ', 1);
  await until((v) => v.guard.state === 'parry' && v.guard.frame === 12, 20);
  await tap('KeyR', 1);
  const g = await fight();
  check(g.guard.state === 'parry' && !g.blow && refusedSince(g, t1).length === 1, `R in its lag with an empty meter is refused, and waits`);
  const s = await firstFrameOf('jab', 20);
  check(s?.before.guard.state === 'parry' && s.before.guard.frame === 19 && s.f.guard.state === 'down', `the jab comes on the frame the parry ends (parry frame ${s?.before.guard.frame} the frame before)`);
  await step(40);
}

console.log('\nthe aura meter: hits fill it, and Q spends a bar');
check(cr.max === 200 && cr.bar === 100 && cr.dealt === 1.2 && cr.taken === 0.8 && cr.guarded === 0.3 && cr.parry === 30 && cr.super === 100, `the rules: ${cr.max / cr.bar} bars of ${cr.bar}; ${cr.dealt} a point dealt, ${cr.taken} taken, ${cr.guarded} guarded, ${cr.parry} a parry; Q costs ${cr.super}`);
await fresh();
await body([0, 0, 5.4]);
{
  await setMeter(0);
  const t0 = await now();
  await tap('KeyR', 1);
  const l = await logged(t0, (l) => l.target === 'thug', 6);
  const m = (await meterOf()).value;
  check(l && Math.abs(m - l.amount * 1.2) < 1e-6, `a jab dealing ${l?.amount} fills ${m.toFixed(1)} (1.2 a point)`);
  await step(40);
}
await swinging();
{
  await setMeter(0);
  await soon(2);
  const h0 = await hp();
  await untilStrike(20);
  const taken = h0 - (await hp()), m = (await meterOf()).value;
  check(taken > 0 && Math.abs(m - taken * 0.8) < 1e-6, `a thug's jab taken for ${taken} fills ${m.toFixed(1)} (0.8 a point)`);
  await setMeter(0);
  await page.keyboard.down('KeyZ');
  await held(14);
  await soon(2);
  const l = await untilStrike(20);
  const g = (await meterOf()).value;
  await page.keyboard.up('KeyZ');
  check(l?.t === 'blocked' && Math.abs(g - 11 * 0.3) < 1e-6, `blocked, it fills ${g.toFixed(1)} (0.3 a point)`);
  await held(30);
  await setMeter(0);
  await soon(5);
  await tap('KeyZ', 1);
  const p = await untilStrike(20);
  const q = (await meterOf()).value;
  check(p?.t === 'parried' && Math.abs(q - 30) < 1e-6, `parried, it fills ${q.toFixed(1)}`);
}
await fresh();
await body([0, 0, 5.4]);
{
  await setMeter(96);
  await api((g) => g.audioClear());
  await step(2);
  const before = (await meterOf()).hud;
  const t0 = await now();
  await tap('KeyR', 1);
  await logged(t0, (l) => l.target === 'thug', 6);
  await step(2);
  const m = await meterOf(), cues = (await api((g) => g.audio())).log.map((e) => e.cue);
  const flash = await page.locator('.aura-meter .bars.filled').count();
  check(before.full === 0 && m.hud.full === 1 && m.hud.label === 'Q ×1' && flash === 1, `filling a bar lights it on the HUD and flashes it (bars full ${before.full} to ${m.hud.full}, "${m.hud.label}")`);
  check(cues.includes('sign.primed'), 'and a quiet chime plays (sign.primed)');
  await api((g) => g.game.aura.gain(500, 'check'));
  await step(2);
  check((await meterOf()).value === 200 && (await meterOf()).hud.full === 2, `it holds two bars at most (${(await meterOf()).value}, "${(await meterOf()).hud.label}")`);
  await setMeter(60);
  await step(2);
  await page.keyboard.press('KeyQ');
  await step(3);
  const no = await api((g) => g.cutscenes().active);
  check(!no && (await meterOf()).value === 60, `Q with 60 in the meter does nothing (cutscene ${no}, meter ${(await meterOf()).value})`);
  await setMeter(150);
  await step(2);
  await page.keyboard.press('KeyQ');
  await step(2);
  const yes = await api((g) => g.cutscenes().active);
  const spent = (await meterOf()).value;
  check(yes && spent === 50, `Q with 150 plays Maximum Output and spends one bar (meter ${spent})`);
  if (shots) { await step(70); await shotAt('max-output'); }
  for (let i = 0; i < 400 && (await api((g) => g.cutscenes().active)); i++) await step(2);
  const after = (await meterOf()).value;
  check(after === 50, `its own blow fills nothing (meter ${after} after the cutscene)`);
  await step(30);
}

// ------------------------------------------------------------ enemies
// Issue #132: enemies on the player's rules. Their hands guard, parry and
// dodge on the player's frames, their blows hold the player in hitstun under
// the same cap, and a level (Inkbout's 1 to 10) decides how they choose.
const handsOf = async (i = 0) => (await bodies())[i].hands;
// Sets body `i`'s hands going (or idle), at `level`.
const awake = (i, level, on = true) => api((g, i, level, on) => { const e = g.game.encounters.enemies[i]; e.setLevel(level); e.defence.idle = !on; }, i, level, on);
// Raises body `i`'s guard now, held for `frames` (a block: not fresh, so it does not parry).
const raiseGuard = (i, frames) => api((g, i, frames) => { const d = g.game.encounters.enemies[i].defence, t = g.game.fight.tick; d.state = { kind: 'up', frame: 11, fresh: false }; d.holdUntil = t + frames; }, i, frames);
const heldOf = async () => (await fight()).held;

console.log('\nCPU levels 1 to 10, as in Inkbout and Smash');
{
  const sk = await api(() => {
    const out = {};
    for (let l = 1; l <= 10; l++) { const e = window.game.game.encounters.spawn('thug', new window.game.game.player.position.constructor(0, -50, 0)); e.setLevel(l); out[l] = { ...e.defence.skill }; e.die(); e.dispose(); }
    window.game.game.encounters.enemies.length = 0;
    return out;
  });
  check(sk[1].react === 48 && sk[7].react === 27 && sk[9].react === 14 && sk[10].react === 7 && sk[9].every === 8, `reaction ${[1, 3, 5, 7, 9, 10].map((l) => `L${l} ${sk[l].react}`).join(', ')} frames; level 9 rethinks every ${sk[9].every}`);
  check(sk[1].guards && !sk[3].dodges && sk[4].dodges && !sk[6].parries && sk[7].parries, 'guarding from level 1, dodging from 4, parrying from 7');
  check(sk[1].slip > 0.4 && sk[9].slip > 0 && sk[9].slip < 0.1 && sk[10].slip === 0, `misjudging: L1 ${sk[1].slip}, L9 ${sk[9].slip}, L10 ${sk[10].slip}`);
  check(sk[1].taste.guard === 0.6 && sk[6].taste.guard < 1 && sk[7].taste.guard === 1, `below 7 a new player's taste for the guard (L1 ${sk[1].taste.guard}, L6 ${sk[6].taste.guard.toFixed(2)}, L7 ${sk[7].taste.guard})`);
  check(sk[7].sharp === 0.28 && sk[8].sharp === 0.38 && sk[9].sharp === 1 && sk[10].sharp === 1, `caught in a cancel loop, a level that parries tries a combo parry: L7 ${sk[7].sharp}, L8 ${sk[8].sharp}, L9 ${sk[9].sharp}, L10 ${sk[10].sharp}`);
  await fresh();
  const roles = await api(() => { const G = window.game.game, V = G.player.position.constructor; const out = {}; for (const k of ['thug', 'runner', 'bruiser', 'husk', 'hand', 'kuroda', 'ancient']) { const e = G.encounters.spawn(k, new V(0, -50, 0)); out[k] = e.level; } G.encounters.reset(); return out; });
  check(roles.thug === 1 && roles.runner === 2 && roles.bruiser === 3 && roles.husk === 4 && roles.hand === 5 && roles.kuroda === 9 && roles.ancient === 10, `each enemy's level: ${Object.entries(roles).map(([k, v]) => `${k} ${v}`).join(', ')}`);
}

console.log('\nan enemy guards: a blow in front is blocked, its meter fills, and it breaks');
await fresh();
await body([0, 0, 5.4]);
{
  await raiseGuard(0, 600);
  await step(2);
  const up = await handsOf();
  const hp0 = (await bodies())[0].hp, m0 = (await meterOf()).value;
  const t0 = await now();
  await tap('KeyR', 1);
  const l = await logged(t0, (l) => l.target === 'thug', 6);
  const h = await handsOf();
  check(up.up && up.stance === 'hold' && l?.guard === 'blocked' && (await bodies())[0].hp === hp0, `its forearms cross (${up.stance}) and the jab is blocked: ${l?.guard}, health ${hp0} to ${(await bodies())[0].hp}`);
  check(h.state === 'blockstun' && Math.abs(h.meter - 4 * 2.2) < 1e-6 && Math.abs((await meterOf()).value - m0 - 2) < 1e-6, `it holds a blockstun, its meter fills ${h.meter.toFixed(1)} (4 x 2.2), and the attacker's aura meter ${((await meterOf()).value - m0).toFixed(1)} (0.5 a point)`);
  const cross = await logged(t0, (l) => l.blow === 'cross', 12);
  await tap('KeyR', 1);
  const c2 = await logged(t0, (l) => l.blow === 'cross', 12);
  check(c2?.guard === 'blocked', `a blocked jab still chains into the cross (${c2?.blow} ${c2?.guard ?? 'landed'})`);
  if (shots) { await api((g) => { g.camera('third'); g.look(0, -0.25); g.step(4); }); await shotAt('enemy-guard'); }
  // Pressure breaks it: blow after blow until the meter fills.
  let broke = null;
  for (let i = 0; i < 30 && !broke; i++) {
    await pin();
    await tap('KeyR', 1);
    const l = await logged(t0, (x) => x.guard === 'broken', 14);
    if (l) broke = l;
  }
  const b = (await bodies())[0];
  check(broke && b.state === 'reeling' && b.reel > 70, `blow after blow fills it and the guard breaks: dizzy and open (${b.state}, ${b.reel} frames left)`);
  if (shots) await shotAt('enemy-guard-break');
  await step(10);
  await pin();
  const t1 = await now();
  await tap('KeyR', 1);
  const open = await logged(t1, (x) => x.target === 'thug', 8);
  check(open?.amount > 0 && !open.guard, `a blow on the broken guard lands (${open?.amount})`);
  await step(120);
}
await fresh();
await body([0, 0, 5.4]);
{
  // Behind it, the guard covers nothing.
  await api((g) => { const e = g.game.encounters.enemies[0]; e.yaw = 0; });
  await raiseGuard(0, 600);
  await api((g) => { g.game.encounters.enemies[0].yaw = 0; });
  const t0 = await now();
  await tap('KeyR', 1);
  const l = await logged(t0, (l) => l.target === 'thug', 6);
  check(l && !l.guard && l.amount > 0, `facing away with its guard up, the jab lands (${l?.amount})`);
  await step(40);
}

console.log('\nan enemy parries: the player reels, and its next blow is a counter');
await fresh();
await body([0, 0, 5.4], 'thug', false);
{
  await api((g) => { const G = g.game, e = G.encounters.enemies[0]; g.god(false); G.combat.hp = G.combat.maxHp = 1000; e.attackCd = 9; });
  await pin([0, 0, 7]);
  // It presses its guard on the frame the jab is thrown; the jab lands on frame 3, inside the 10-frame window.
  await api((g) => { const d = g.game.encounters.enemies[0].defence; d.press = { at: g.game.fight.tick + 1, until: 0, tap: true }; });
  const t0 = await now();
  await tap('KeyR', 1);
  const l = await logged(t0, (l) => l.target === 'thug', 6);
  const f = await fight();
  check(l?.guard === 'parried' && f.blow === null && f.held.reel > 40, `the jab is parried: the blow ends and the player reels (${l?.guard}, ${f.held.reel} frames left)`);
  if (shots) { await step(3); await shotAt('enemy-parry'); }
  const r0 = await now();
  await page.keyboard.press('KeyR');
  await page.keyboard.press('KeyC');
  let free = null;
  for (let i = 0; i < 80 && free === null; i++) { await ticks(1); await hold(); if ((await heldOf()).reel === 0) free = (await now()) - l.tick; }
  const g2 = await fight();
  check(free !== null && Math.abs(free - 56) <= 2 && since(g2, r0).log.length === 0 && !(await api((g) => g.game.player.dashTimer > 0)), `it reels ${free} frames (the rules' 56) with no blow and no dash`);
  // Its counter: the next blow lands 1.5x.
  await api((g) => { const e = g.game.encounters.enemies[0]; e.attackCd = 0; e.defence.counterLeft = 120; });
  const h0 = await hp();
  await untilStrike(120);
  const took = h0 - (await hp());
  check(Math.abs(took - 11 * 1.5) < 0.6, `its next blow is a counter: ${took.toFixed(1)} (11 x 1.5)`);
  await step(30);
}

console.log('\nan enemy dodges: the blow passes through');
await fresh();
await body([0, 0, 6]);
{
  const z0 = (await bodies())[0].at[2];
  const t0 = await now();
  // It dodges on the jab's first frame; the jab comes out on its third, into the dodge.
  await tap('KeyR', 1);
  await api((g) => { g.game.encounters.enemies[0].defence.dodgeNow(); });
  let ev = 0;
  for (let i = 0; i < 20; i++) { await ticks(1); if ((await handsOf()).evading) ev++; }
  const l = (await fight()).log.find((x) => x.tick > t0 && x.target === 'thug');
  const z1 = (await bodies())[0].at[2];
  check(l?.guard === 'evaded', `the jab passes through the dodge: ${l?.guard}`);
  check(ev === 14 && Math.abs(z1 - z0) > 1.4, `it stays untouchable to frame 14 and steps ${Math.abs(z1 - z0).toFixed(1)} m back off the line`);
  if (shots) await shotAt('enemy-dodge');
  await step(40);
}

console.log('\nwho can answer on sight: the strike\'s 24 frames beat level 1 and lose to level 10');
{
  const trial = async (level) => {
    const outs = [];
    for (let i = 0; i < 5; i++) {
      await fresh();
      await body([0, 0, 5.3]);
      await awake(0, level);
      // Only its hands answer here: a thug otherwise gives ground before a gathering strike.
      await api((g) => { g.game.encounters.enemies[0].threatened = () => undefined; });
      await api((g) => g.auraReady());
      await step(2);
      const t0 = await now();
      await tap('KeyX', 1);
      const l = await logged(t0, (l) => l.blow === 'strike', 40);
      outs.push(l?.guard ?? (l?.target ? 'hit' : 'missed'));
      if (process.env.DEBUG_HANDS) console.log('DEBUG', level, outs.at(-1), JSON.stringify((await handsOf()).log.slice(-4)), l?.tick, l?.frame);
      await step(30);
    }
    return outs;
  };
  const low = await trial(1), top = await trial(10);
  check(low.every((o) => o === 'hit'), `level 1 (48 frames to react) never answers it: ${low.join(', ')}`);
  check(top.filter((o) => o !== 'hit').length >= 4, `level 10 (7 frames) answers nearly every one: ${top.join(', ')}`);
}

console.log('\nan enemy\'s blow holds the player in hitstun, under the same cap');
await swinging();
{
  await soon(2);
  await untilStrike(20);
  const h = await heldOf();
  check(h.stun === 11 && h.combo.hits === 1, `a thug's jab holds the player ${h.stun} frames (18 x 0.6)`);
  // R pressed 3 frames before the hitstun ends, inside the buffer.
  for (let i = 0; i < 20 && (await heldOf()).stun > 3; i++) { await ticks(1); await hold(); }
  await page.keyboard.press('KeyR');
  await page.keyboard.press('KeyC');
  let out = null;
  for (let i = 0; i < 20 && out === null; i++) { await ticks(1); await hold(); const f = await fight(); if (f.blow) out = f.held.stun; }
  check(out === 0 && !(await api((g) => g.game.player.dashTimer > 0)), `R pressed in it waits for it to end (stun ${out} when the jab came), and the dash does nothing`);
  await held(30);
  await soon(2);
  await api((g) => { const f = g.game.fight; f.stun = 600; f.combo.stun = 90; f.combo.hits = 6; });
  await untilStrike(20);
  const b = await fight();
  check(b.held.stun === 0 && b.guard.evading && b.held.combo.hits === 0, `at 90 frames of combo stun the next blow bursts the player free: no stun, blows pass through a moment`);
}

console.log('\nan enemy that parries breaks the player\'s cancel loop with a combo parry');
{
  // Strike, then strike again out of a cancel, the body held in place. Its
  // hands sit idle for the first strike, then wake at `level`.
  const loop = async (level) => {
    await fresh();
    await setMeter(200);
    await body([0, 0, 5.3]);
    await awake(0, level, false);
    await api((g) => { g.game.encounters.enemies[0].threatened = () => undefined; });
    await api((g) => g.auraReady());
    await step(2);
    const t0 = await now();
    await tap('KeyX', 1);
    for (let i = 0; i < 40 && !since(await fight(), t0).log.some((l) => l.blow === 'strike'); i++) { await ticks(1); await hold(); }
    await awake(0, level, true);
    await page.keyboard.press('KeyX');
    let second = null;
    for (let i = 0; i < 40 && !second; i++) { await ticks(1); await hold(); second = since(await fight(), t0).log.filter((l) => l.blow === 'strike')[1] ?? null; }
    const f = await fight();
    return { second, f, hands: f.bodies[0].hands, cancel: since(f, t0).cancels[0] };
  };
  const top = await loop(10);
  const taps = top.hands.log.filter((l) => l.t === 'tap');
  check(top.cancel?.into === 'heavy' && top.cancel.connected && top.cancel.cost === 10, `the second strike comes out of a cancel, for 10 (${top.cancel?.from} into ${top.cancel?.into})`);
  check(taps.length === 1 && top.second?.guard === 'parried' && top.f.held.reel > 0, `level 10, in the first strike's hitstun, taps once and parries the cancelled strike (${top.second?.guard ?? top.second?.target ?? 'nothing'}); the player reels (${top.f.held.reel} frames left)`);
  if (shots) { await step(2); await shotAt('combo-parry'); }
  await step(80);
  const low = await loop(6);
  check(low.second?.target === 'thug' && !low.second.guard && !low.hands.log.some((l) => l.t === 'tap'), `level 6, which does not parry, takes it (${low.second?.guard ?? (low.second?.target ? 'hit' : 'missed')})`);
  await step(80);
}
await fresh();
await body([0, 0, 5.4]);
{
  // The rule itself, on a still body with its window held open: a follow-up
  // no cancel started lands on the ground, and a cancelled one is turned back.
  await setMeter(200);
  await awake(0, 10, false);
  // The window held open and the hitstun long enough for a cancelled strike's 12-frame windup.
  const open = () => api((g) => { const e = g.game.encounters.enemies[0]; e.defence.stunParry = 20; e.hitstun = 30; });
  const t0 = await now();
  await tap('KeyR', 1);
  await logged(t0, (l) => l.blow === 'jab' && l.target === 'thug', 6);
  await open();
  await page.keyboard.press('KeyR');
  const c = await logged(t0, (l) => l.blow === 'cross', 20);
  const air = !(await api((g) => g.game.encounters.enemies[0].grounded));
  check(c?.target === 'thug' && !c.guard && !air, `in hitstun with the window open, the chain's cross (no cancel) lands on the ground (${c?.guard ?? 'hit'})`);
  await step(60);
  const t1 = await now();
  await tap('KeyR', 1);
  await logged(t1, (l) => l.blow === 'jab' && l.target === 'thug', 6);
  await open();
  await page.keyboard.press('KeyX');
  const x = await logged(t1, (l) => l.blow === 'strike', 30);
  const xair = !(await api((g) => g.game.encounters.enemies[0].grounded));
  check(x?.guard === 'parried' && !xair, `the same window turns back a strike a cancel started, on the ground (${x?.guard ?? 'hit'})`);
  await step(80);
}

console.log('\nthe hand guard takes bare hands only');
await fresh();
await body([0, 0, 5.4]);
{
  await raiseGuard(0, 600);
  const hp0 = (await bodies())[0].hp;
  await api((g) => { const G = g.game; G.combat.hitEnemy(G.encounters.enemies[0], 10, { from: G.player.position.clone() }); });
  check((await bodies())[0].hp < hp0, 'a Technique\'s blow is not a bare hand: the hand guard does not take it');
  await step(20);
}

// ------------------------------------------------------------ the dummy
console.log('\nthe yard dummy reads out the frames');
const card = async () => (await fight()).card;
await fresh('third', [-15.9, 0, 6.8], Math.PI / 2);
await step(10);
{
  const f0 = await fight();
  check(!!f0.dummy, 'a dummy stands in the yard');
  check(f0.card?.move === null, `near it, its card waits for a blow ("${await page.locator('.frame-card .t').textContent().catch(() => '')}")`);
  // Each blow in the chain, the card against the rules and against what
  // happened frame by frame. Each press comes once the dummy is free, so
  // each blow starts a combo of its own but the chain carries on.
  await step(60);
  for (const name of ['jab', 'cross', 'hook']) {
    const pressedAt = (await fight()).tick;
    await page.keyboard.press('KeyR');
    let hitTick = null, attackerFree = null, victimFree = null;
    for (let i = 0; i < 160 && (attackerFree === null || victimFree === null); i++) {
      await step(1);
      const f = await fight();
      if (hitTick === null && f.log.at(-1)?.target === 'dummy' && f.log.at(-1).tick > pressedAt) hitTick = f.log.at(-1).tick;
      if (hitTick !== null && attackerFree === null && f.blow === null) attackerFree = f.tick + 1;
      if (hitTick !== null && victimFree === null && f.dummy.combo.hits === 0) victimFree = f.tick;
    }
    const c = await card();
    const r = rules[name];
    const measured = victimFree - attackerFree;
    check(c?.move?.toLowerCase() === name && c.startup === r.startup && c.active === r.active && c.recovery === r.recovery,
      `${name}: the card reads startup ${c?.startup}, active ${c?.active}, recovery ${c?.recovery}`);
    check(c?.onHit === measured && measured === -1, `${name}: on hit ${c?.onHit > 0 ? '+' : ''}${c?.onHit}, and the dummy was free ${measured} frames after the player was`);
  }
  // A short chain, so the card shows a combo in progress for the picture.
  await step(80);
  await page.keyboard.press('KeyR'); await ticks(4);
  await page.keyboard.press('KeyR'); await ticks(8);
  const c = await card();
  check(c?.hits === 2 && Math.abs(c.scale - 0.92) < 1e-9 && c.stun > 0, `mid-combo it counts the hits, the scaling and the stun (${c?.hits} hits, ${c && Math.round(c.scale * 100)}%, ${c?.stun} of ${c?.cap})`);
  const text = (await page.locator('.frame-card').innerText()).replace(/\s+/g, ' ');
  console.log(`  card: ${text}`);
  if (shots) {
    await page.screenshot({ path: join(out, 'dummy.png') });
    const box = await page.locator('.frame-card').boundingBox();
    await page.screenshot({ path: join(out, 'dummy-card.png'), clip: { x: Math.max(0, box.x - 260), y: Math.max(0, box.y - 120), width: Math.min(1280 - Math.max(0, box.x - 260), box.width + 300), height: Math.min(720 - Math.max(0, box.y - 120), box.height + 300) } });
    console.log(`  ${join(out, 'dummy.png')}`);
  }
}

// ---------------------------------------------------------------- strips
const strips = [];
// Each frame is cut to the two bodies: a box round the player and the
// first enemy as the camera sees them at the start.
async function strip(name, frames, every, start, onFrame) {
  const tiles = [];
  const box = await api(() => {
    const G = window.game.game, V = G.player.position.constructor, cam = G.renderer.camera;
    cam.updateMatrixWorld(true);
    const scr = (p) => { const q = p.clone().add(new V(0, 1, 0)).project(cam); return [(q.x * 0.5 + 0.5) * innerWidth, (-q.y * 0.5 + 0.5) * innerHeight]; };
    const a = scr(G.player.position), b = scr(G.encounters.enemies[0].position);
    const w = Math.min(innerWidth, Math.max(G.cam.isTop ? 300 : 440, Math.abs(a[0] - b[0]) * 3, Math.abs(a[1] - b[1]) * 4)), h = Math.round(w * 0.75);
    const x = Math.round(Math.max(0, Math.min(innerWidth - w, (a[0] + b[0]) / 2 - w / 2))), y = Math.round(Math.max(0, Math.min(innerHeight - h, (a[1] + b[1]) / 2 - h * 0.55)));
    return { left: x, top: y, width: Math.round(w), height: Math.min(h, innerHeight - y) };
  });
  await start();
  for (let i = 0; i < frames; i++) {
    if (onFrame) await onFrame(i);
    await step(every);
    if (shots) tiles.push(await sharp(await page.screenshot({ animations: 'disabled' })).extract(box).resize(400, 300).png().toBuffer());
  }
  if (!shots) return;
  const cols = 5, rows = Math.ceil(tiles.length / cols);
  const file = join(out, `${name}.png`);
  await sharp({ create: { width: 400 * cols, height: 300 * rows, channels: 3, background: '#000' } }).composite(tiles.map((b, i) => ({ input: b, left: (i % cols) * 400, top: Math.floor(i / cols) * 300 }))).png().toFile(file);
  strips.push(file);
}

if (shots) {
  console.log('\nframe strips');
  for (const view of ['top', 'third']) {
    await fresh(view);
    await body([0.3, 0, 5.2], 'thug', false);
    await api((g) => { const e = g.game.encounters.enemies[0]; e.attackCd = 3.5; });
    if (view === 'top') { const [x, y] = await toScreen([0.6, 1, 3.6]); await page.mouse.move(x, y); }
    await step(10);
    await strip(`chain-${view}`, 30, 2, () => page.keyboard.press('KeyR'), async (i) => { if (i === 7 || i === 15) await page.keyboard.press('KeyR'); });
    console.log(`  ${view}: ${(await fight()).log.slice(-3).map((l) => `${l.blow} ${l.amount}`).join(', ')}`);
    await fresh(view);
    await body([0.3, 0, 5.2], 'thug', false);
    await api((g) => { const e = g.game.encounters.enemies[0]; e.attackCd = 4; });
    if (view === 'top') { const [x, y] = await toScreen([0.6, 1, 3.6]); await page.mouse.move(x, y); }
    await step(10);
    await strip(`strike-${view}`, 20, 2, async () => { await page.keyboard.press('KeyX'); });
  }
  for (const f of strips) console.log(`  ${f}`);
}

// ------------------------------------------------------------------ online
if (args['offline-only'] !== 'true') {
  console.log('\nonline: A punches B');
  const room = `fight-${Date.now().toString(36)}`;
  async function player(name, tech) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 600 } });
    const p = await ctx.newPage();
    watch(p, name);
    await p.goto(`${url}?debug&room=${room}`);
    await p.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
    await p.locator('.card').filter({ has: p.locator('h3', { hasText: new RegExp(`^${tech}$`, 'i') }) }).click();
    await p.locator('input[name=name]').fill(name);
    await p.locator('[data-join]').click();
    await p.waitForFunction(() => window.game.net()?.status === 'online', null, { timeout: 15000 });
    return { page: p, api: apiOf(p) };
  }
  const A = await player('Ada', 'fuel');
  const B = await player('Bo', 'tension');
  await A.page.waitForFunction(() => window.game.net().remotes.length === 1, null, { timeout: 10000 });
  await B.page.waitForFunction(() => window.game.net().remotes.length === 1, null, { timeout: 10000 });
  const idOf = async (P) => (await P.api((g) => g.net())).id;
  const aId = await idOf(A), bId = await idOf(B);
  await B.api((g) => { g.teleport([0, 0, 5.4]); g.camera('third'); });
  await A.api((g) => { g.teleport([0, 0, 7]); g.camera('third'); g.look(0, -0.1); });
  await A.page.waitForFunction((b) => { const r = window.game.net().remotes.find((x) => x.id === b); return r?.drawn && Math.abs(r.drawn[2] - 5.4) < 0.2; }, bId, { timeout: 10000 });
  await A.page.waitForTimeout(2000);
  const hpB0 = (await B.api((g) => g.net())).hp;
  const sawOnB = B.page.evaluate((a) => new Promise((done) => {
    const keys = [];
    const t0 = performance.now();
    const tick = () => {
      const r = window.game.game.net.remotes.get(a);
      if (r?.gestureKey && keys.at(-1) !== r.gestureKey) keys.push(r.gestureKey);
      if (r?.gestureKey) r.gestureKey = null;
      if (performance.now() - t0 > 4000) done(keys); else requestAnimationFrame(tick);
    };
    tick();
  }), aId);
  for (let i = 0; i < 3; i++) { await A.page.keyboard.press('KeyR'); await A.page.waitForTimeout(200); }
  const seen = await sawOnB;
  await A.page.waitForTimeout(1000);
  const sentA = (await A.api((g) => g.net())).sent.filter((h) => h.target === bId).map((h) => h.amount);
  const logA = (await A.api((g) => g.fight())).log.filter((l) => l.target === 'rival');
  const hpB1 = (await B.api((g) => g.net())).hp;
  const want = logA.map((l) => Math.round(({ jab: 4, cross: 5, hook: 9 })[l.blow] * l.scale));
  check(logA.map((l) => l.blow).join(',') === 'jab,cross,hook' && sentA.join(',') === want.join(','), `A's screen sent the chain to B, scaled: ${sentA.join(', ')} (${logA.map((l) => shade(l.scale)).join(', ')})`);
  const total = sentA.reduce((s, x) => s + x, 0);
  check(Math.abs(hpB0 - hpB1 - total) < 0.01, `B took it once each: ${hpB0} to ${hpB1}`);
  check(seen.join(',') === 'blow0,blow1,blow2', `B's screen played A's jab, cross and hook on A's body (${seen.join(', ')})`);
  const hpOnA = (await A.api((g) => g.net())).remotes.find((r) => r.id === bId).hp;
  check(Math.abs(hpOnA - hpB1) < 0.01, `both screens agree on B's health (${hpOnA})`);

  // Issue #132: A's bare hands meet B's guard on B's screen, where B's body is.
  console.log('\nonline: B guards and parries A');
  await A.page.waitForTimeout(1500);
  await B.api((g) => { g.look(Math.PI, -0.1); g.game.input.inject('guard', true); });
  await B.page.waitForTimeout(600);
  const hpB2 = (await B.api((g) => g.net())).hp;
  await A.page.keyboard.press('KeyR');
  await A.page.waitForTimeout(900);
  const gB = (await B.api((g) => g.fight())).guard;
  const hpB3 = (await B.api((g) => g.net())).hp;
  check(gB.log.at(-1)?.t === 'blocked' && hpB3 >= hpB2, `B holding Z toward A blocks A's jab: ${gB.log.at(-1)?.t}, health ${hpB2} to ${hpB3} (the server's regen only)`);
  await B.api((g) => g.game.input.inject('guard', false));
  await A.page.waitForTimeout(1500);
  // B taps Z as A's jab leaves; the parry is B's, and A reels on A's screen.
  const reel = A.page.evaluate(() => new Promise((done) => { const t0 = performance.now(); const tick = () => { const r = window.game.game.fight.reel; if (r > 0) done(r); else if (performance.now() - t0 > 2500) done(0); else requestAnimationFrame(tick); }; tick(); }));
  // The parry's timing is the offline checks'; here B's guard is caught in
  // its parry window as A's blow arrives, so what is tested is the wire: B's
  // parry reaches A through the server, and A reels on A's own screen.
  await B.api(() => { const gd = window.game.game.fight.guard, take = gd.take.bind(gd); gd.take = (s) => { if (s.pvp) gd.state = { kind: 'parry', frame: 1 }; gd.take = take; return take(s); }; });
  await A.page.keyboard.press('KeyR');
  const reeled = await reel;
  const gB2 = (await B.api((g) => g.fight())).guard;
  check(gB2.log.some((l) => l.t === 'parried') && reeled > 0, `B's guard, caught in its parry window, parries A's jab (${gB2.log.at(-1)?.t}) and A reels on A's screen (${reeled} frames left when seen)`);
  const errsA = await A.api((g) => g.errors), errsB = await B.api((g) => g.errors);
  for (const e of [...errsA, ...errsB]) errors.push(e);
  await A.page.context().close();
  await B.page.context().close();
}

for (const e of [...errors, ...(await api((g) => g.errors))]) { failures.push(e); console.log('ERROR', e); }
writeFileSync(join(out, 'report.json'), JSON.stringify({ failures, strips }, null, 2));
await browser.close();
stop?.();
console.log(failures.length ? `\n${failures.length} failed -> ${join(out, 'report.json')}` : '\nall passed');
process.exit(failures.length ? 1 : 0);

#!/usr/bin/env node
// Proves Friction in play, with real held keys and clicks, and saves frame
// strips of its moves from the top-down and over-the-shoulder cameras:
//   Slip, held, lets the soles go: a slide keeps its speed on the hall's
//   boards, dies in the ring's sand, glances blows, bowls a body over, and
//   lets go into a catch that brakes; Open Hand stops it dead;
//   Railstep, Slip let go into a turn and pressed again, outruns a sprint and
//   a plain slide when timed, and falls behind both when not;
//   the soles catch on a wall a new player runs at, from above, inside ten
//   seconds; a Slip run-up carries higher than a sprint, and a sprint than a
//   walk; a run up a shop front goes over onto its roof; kicks between the
//   two faces of the cross alley climb it; a run at a face's slant goes
//   along it; Slip on a wall drops down it or skates along it; a wet face
//   (the bath house), a dusty one (the viaduct) and wet skin skid down; out
//   of Skin the soles peel off;
//   Grip throws, carries a slide's speed, runs on the freeze's chain, slams
//   a body into a wall, costs the wrist on a heavy one and fails wet; it pins
//   a body with a wall at its back to the wall, and from a wall drops onto a
//   body below and pins it to the floor; walking off lets a pin go;
//   Open Hand refuses a shove, perches on a wall for nothing, hangs from the
//   gate's roof hand over hand, and keeps the hands from anything else;
//   nothing Friction does gives Skin back;
//   Friction has no Maximum Output: Q does nothing and no screen offers it,
//   and a save holding Railstep or Absolute Traction loses them;
//   Suriashi, its drill, is cleared with real keys and raises Control;
//   the ward's invisible edge cannot be climbed.
// The ?debug hooks place the player and the bodies and read state; every
// move is made with its key or button. Checks never import the source.
// Usage: node tools/check-friction.mjs [url] [--out captures/friction] [--no-shots]
// Without a URL it serves dist/ itself (run `npm run build` first).
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveTarget } from './lib/target.mjs';

const { url, args, stop } = await resolveTarget();
const out = args.out ?? 'captures/friction';
const shots = args['no-shots'] !== 'true';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|WebGL|GPU stall|Automatic fallback/.test(m.text())) errors.push(`console: ${m.text()}`); });
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); return ok; };
const api = (fn, ...a) => page.evaluate(([f, ...rest]) => { const g = window.game; return new Function('g', 'a', `return (${f})(g, ...a)`)(g, rest); }, [fn.toString(), ...a]);
const step = (n = 1) => api((g, k) => g.step(k, 1 / 60), n);
const pos = () => api((g) => { const p = g.game.player.position; return [p.x, p.y, p.z]; });
const speed = () => api((g) => g.game.player.planarSpeed.value);
const kit = () => api((g) => g.friction());
const skin = () => api((g) => g.game.techniques.resource);
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
// Feet above whatever is under them.
const height = () => api((g) => { const G = g.game, p = G.player.position, V = p.constructor; const h = G.physics.castRay(p.clone().add(new V(0, 0.05, 0)), new V(0, -1, 0), 60, 0x0005, G.player.body); return h ? p.y - h.point.y : 60; });

let origin = [0, 0, 0];
const at = (x, y, z) => [origin[0] + x, origin[1] + y, origin[2] + z];
const load = async (region) => {
  await page.goto(`${url}?debug${region ? `&region=${region}` : ''}`);
  await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
  await api((g) => { g.loop(false); localStorage.removeItem('zenko.drills.v1'); g.game.drills.progress = {}; g.game.mastery.reset(); });
  origin = region ? await api((g, r) => g.world().origins[r], region) : [0, 0, 0];
};
// A fresh run with Friction in hand at `p` (region metres), in `camera`,
// facing `yaw`, Skin full, the mouse over the playfield, the run's arrival
// shot over (input waits for it) and the title's page faded off the canvas
// (it fades on real time, and a click on it never reaches the game).
const stage = async (p, camera = 'top', yaw = 0, pitch = -0.1) => {
  for (const k of [...held]) await key(k, false);
  await page.mouse.move(640, 420);
  await api((g, p, camera, yaw, pitch) => {
    g.technique('friction'); g.game.startRun({ skipTutorial: true }); g.loop(false); g.step(5);
    for (let i = 0; i < 600 && !g.game.input.enabled; i++) g.step(1);
    g.god(true); g.teleport(p); g.camera(camera); g.look(yaw, pitch); g.step(30);
    const t = g.game.techniques; t.resource = t.def.resource.max;
  }, at(...p), camera, yaw, pitch);
  await page.waitForFunction(() => !document.elementFromPoint(640, 420)?.closest('.title-brand, .title'), null, { timeout: 10000 });
};
// A body that stands where it is put and does not strike back.
const body = (k, p) => api((g, k, p) => {
  const G = g.game, V = G.player.position.constructor;
  const e = G.encounters.spawn(k, new V(...p));
  e.attackCd = 1e9; e.castCd = 1e9; e.field = null;
  g.step(3);
  return G.encounters.enemies.length - 1;
}, k, at(...p));
const enemy = (i) => api((g, i) => { const e = g.game.encounters.enemies[i]; return { at: [e.position.x, e.position.y, e.position.z], hp: e.hp, state: e.state, gripped: e.gripped }; }, i);
const fill = () => api((g) => { const t = g.game.techniques; t.resource = t.def.resource.max; for (const k of Object.keys(t.cooldown)) t.cooldown[k] = 0; });
const screenOf = (p) => api((g, p) => { const cam = g.game.renderer.camera, V = cam.position.constructor; cam.updateMatrixWorld(); const q = new V(...p).project(cam); return [(q.x * 0.5 + 0.5) * innerWidth, (-q.y * 0.5 + 0.5) * innerHeight]; }, p);
// Aims the top-down cursor at a world point (absolute metres).
const aimAt = async (p) => { const [x, y] = await screenOf(p); await page.mouse.move(Math.max(4, Math.min(1276, x)), Math.max(4, Math.min(716, y))); await step(2); };
const mouse = async (button, down) => { if (down) await page.mouse.down({ button }); else await page.mouse.up({ button }); };
const click = async (button = 'left') => { await mouse(button, true); await step(1); await mouse(button, false); };
const held = new Set();
const key = async (code, down) => { if (down && !held.has(code)) { held.add(code); await page.keyboard.down(code); } if (!down && held.has(code)) { held.delete(code); await page.keyboard.up(code); } };
const tap = async (code) => { await key(code, true); await step(1); await key(code, false); };
const letGo = async () => { for (const k of [...held]) await key(k, false); await mouse('right', false); await mouse('left', false); };
// Top-down, W is north (-z) and D is east (+x).
const TOP = { n: 'KeyW', s: 'KeyS', w: 'KeyA', e: 'KeyD' };
// Steps until `done` holds or `n` frames pass; returns the frames taken.
const until = async (done, n = 300) => { for (let f = 0; f < n; f++) { if (await done()) return f; await step(1); } return n; };

// Frames: a strip of crops around the player.
const tiles = [];
const tile = async (half = 230) => {
  if (!shots) return;
  const [x, y] = await api((g) => { const cam = g.game.renderer.camera, V = cam.position.constructor; cam.updateMatrixWorld(); const q = g.game.player.position.clone().add(new V(0, 0.9, 0)).project(cam); return [(q.x * 0.5 + 0.5) * innerWidth, (-q.y * 0.5 + 0.5) * innerHeight]; });
  const left = Math.round(Math.min(1280 - 2 * half, Math.max(0, x - half))), top = Math.round(Math.min(720 - 2 * half, Math.max(0, y - half)));
  tiles.push(await sharp(await page.screenshot({ clip: { x: left, y: top, width: 2 * half, height: 2 * half }, animations: 'disabled' })).resize(300, 300).png().toBuffer());
};
const full = async () => { if (shots) tiles.push(await sharp(await page.screenshot({ animations: 'disabled' })).resize(640, 360).png().toBuffer()); };
const strip = async (name) => {
  if (!shots || !tiles.length) return;
  const { width: w, height: h } = await sharp(tiles[0]).metadata();
  await sharp({ create: { width: w * tiles.length, height: h, channels: 3, background: '#000' } }).composite(tiles.map((b, i) => ({ input: b, left: i * w, top: 0 }))).png().toFile(join(out, `${name}.png`));
  tiles.length = 0;
};

await load(null);

// ------------------------------------------------------------------ Slip
console.log('Slip');
for (const camera of ['top', 'third']) {
  await stage([10, 0.3, -11], camera, Math.PI / 2, -0.15);
  if (camera === 'top') await aimAt([0, 0.3, -11]);
  const start = await pos();
  await mouse('right', true);
  await step(3); await tile();
  const v0 = (await step(8), await speed());
  await tile();
  await step(52);
  const v1 = await speed();
  await tile();
  if (camera === 'top') {
    check(v0 > 8, `held Slip lets the soles go and the push starts the slide fast: ${v0.toFixed(1)} m/s`);
    check(v1 > v0 * 0.85, `on polished boards it keeps its speed: ${v0.toFixed(1)} to ${v1.toFixed(1)} m/s over a second`);
    check(await api((g) => g.game.avatar.glide), 'the body crouches into the glide');
  }
  // Open Hand while it slides: fingertips and soles catch, and it stops dead.
  await tap('Digit1');
  let stopAt = null;
  for (let f = 0; f < 40; f++) { await step(1); if (!stopAt && (await api((g) => g.game.player.footing.kind)) === 'plant') stopAt = await pos(); }
  await tile();
  await mouse('right', false);
  const rest = await pos();
  if (camera === 'top') {
    check(!!stopAt && (await speed()) < 0.3 && flat(stopAt, rest) < 0.6, `Open Hand stops the slide dead: at rest ${stopAt ? flat(stopAt, rest).toFixed(2) : '?'} m after the palms land`);
    check(flat(start, rest) > 8, `the slide covered ${flat(start, rest).toFixed(1)} m`);
  }
  await strip(`slip-${camera}`);
}
// Held, it runs as long as the key is down; let go, the soles catch and brake.
await stage([12, 0.3, -11], 'top', Math.PI / 2);
await aimAt([4, 0.3, -11]);
await mouse('right', true);
await step(100);
const heldV = await speed(), heldKind = (await kit()).stance;
await mouse('right', false);
await step(18);
const caughtV = await speed();
check(heldKind === 'glide' && heldV > 6, `held 1.7 s on the boards it is still a slide at ${heldV.toFixed(1)} m/s`);
check(caughtV < heldV * 0.45, `let go with nothing steered, the soles catch and brake: ${heldV.toFixed(1)} to ${caughtV.toFixed(1)} m/s in 0.3 s`);
// The sparring ring's raked sand drags the slide to a stop.
await stage([-8, 0, 13.4], 'top', 0, -0.1);
await aimAt(at(-8, 0, 2));
await mouse('right', true);
await step(10);
const sand0 = await speed();
await step(30);
const sand1 = await speed();
await mouse('right', false);
await step(40);
check(sand1 < sand0 * 0.5, `the ring's sand drags it down: ${sand0.toFixed(1)} to ${sand1.toFixed(1)} m/s in half a second`);
// A blow taken mid-slide glances.
await stage([10, 0.3, -11], 'top', Math.PI / 2);
await aimAt([0, 0.3, -11]);
const blowAt = () => api((g) => { g.game.combat.invuln = 0; g.god(false); const V = g.game.player.position.constructor; const d = g.game.combat.hurtPlayer(20, { from: g.game.player.position.clone().add(new V(0, 1, -1)), kinetic: true }); g.god(true); return d; });
const plainBlow = await blowAt();
await step(30);
await mouse('right', true);
await step(12);
const slidBlow = await blowAt();
await mouse('right', false);
await step(60);
check(plainBlow === 20 && slidBlow < 12, `a blow glances off a slide: ${slidBlow.toFixed(1)} of 20 (standing: ${plainBlow})`);
// A body in the way is bowled over and takes the speed.
await stage([10, 0.3, -11], 'top', Math.PI / 2);
const thugI = await body('thug', [4, 0.3, -11]);
const t0 = await enemy(thugI);
await aimAt([0, 0.3, -11]);
await mouse('right', true);
let bowled = null;
for (let f = 0; f < 70 && !bowled; f++) { await step(1); const e = await enemy(thugI); if (e.hp < t0.hp) { await step(1); bowled = { e, v: await speed() }; } }
await mouse('right', false);
await step(60);
check(!!bowled && bowled.e.state === 'knocked' && bowled.v < 6, `sliding into a thug knocks it down (${bowled ? `${t0.hp} to ${bowled.e.hp}, ${bowled.e.state}` : 'no hit'}) and the slide gives up its speed (${bowled?.v.toFixed(1)} m/s after)`);

// ------------------------------------------------------------------ the wall, for a new player
// From above, a player who runs at a wall and keeps going is on it, more
// than a body's height up, inside ten seconds of trying.
console.log('Walls');
for (const camera of ['top', 'third']) {
  await stage([-14, 0, 6], camera, Math.PI / 2, 0.05);
  await key(camera === 'top' ? TOP.w : 'KeyW', true);
  const t = await until(async () => (await kit()).stance === 'wall' && (await height()) > 1.5, 600);
  const crop = camera === 'top' ? 150 : 230;
  for (const f of [0, 20, 40]) { await step(f ? 20 : 0); await tile(crop); }
  await key(camera === 'top' ? TOP.w : 'KeyW', false);
  await step(30); await tile(crop);
  await tap('Space');
  await step(12); await tile(crop);
  await strip(`climb-${camera}`);
  if (camera === 'top') check(t < 600, `top-down, holding the key toward the west wall puts the body more than 1.5 m up it in ${(t / 60).toFixed(1)} s`);
  else check(t < 600, `and over the shoulder, holding W at it: ${(t / 60).toFixed(1)} s`);
}
// The kick leaves the wall toward the aim.
await stage([-14, 0, 6], 'top', Math.PI / 2);
await key(TOP.w, true);
await until(async () => (await kit()).stance === 'wall' && (await height()) > 1.5, 600);
await key(TOP.w, false);
const onWall = await pos();
await aimAt(at(-20, 0, 0));
await tap('Space');
await step(14);
const kickedTo = await pos();
check(kickedTo[0] - onWall[0] > 0.8 && kickedTo[2] < onWall[2] - 0.5 && kickedTo[1] > onWall[1], `Space kicks off the wall toward the aim: ${(kickedTo[0] - onWall[0]).toFixed(2)} m out, ${(onWall[2] - kickedTo[2]).toFixed(2)} m along, ${(kickedTo[1] - onWall[1]).toFixed(2)} m up`);
// A run at the wall's slant goes along it.
await stage([-19, 0, 14], 'top', 0);
await key('ShiftLeft', true); await key(TOP.w, true); await key(TOP.n, true);
await until(async () => (await kit()).stance === 'wall', 120);
const along0 = await pos();
let peakAlong = 0;
for (let f = 0; f < 45; f++) { await step(1); if ((await kit()).stance === 'wall' && (await height()) > 0.4) peakAlong = Math.max(peakAlong, along0[2] - (await pos())[2]); }
await letGo();
check(peakAlong > 2, `run at the wall's slant, the body runs along it ${peakAlong.toFixed(1)} m off the floor`);
// Wet skin skids down: the pond's rim, then straight to the wall.
await stage([-14, 0, 6], 'top', Math.PI / 2);
await api((g) => { g.teleport([11, 0, 14.6]); g.step(5); g.teleport([-14, 0, 6]); g.step(2); });
await key(TOP.w, true);
let wetTop = 0, wetWall = false;
for (let f = 0; f < 150; f++) { await step(1); const k = await kit(); wetWall ||= k.stance === 'wall'; wetTop = Math.max(wetTop, await height()); }
await key(TOP.w, false);
check(wetWall && wetTop < 0.9, `with wet skin the soles catch the wall but skid down it (highest ${wetTop.toFixed(2)} m)`);
// Open Hand perches on a wall for nothing; without it the wall costs Skin.
await stage([-14, 0, 6], 'top', Math.PI / 2);
await key(TOP.w, true);
await until(async () => (await kit()).stance === 'wall' && (await height()) > 1.5, 600);
await key(TOP.w, false);
const s0 = await skin(); await step(60); const s1 = await skin();
await key('Digit1', true); await step(10);
const p0 = await skin(), h0 = await height(); await step(60); const p1 = await skin(), h1 = await height();
const perched = (await kit()).stance;
await key('Digit1', false);
check(s1 < s0 - 8, `a second on the wall costs Skin: ${s0.toFixed(0)} to ${s1.toFixed(0)}`);
check(perched === 'wall' && p1 >= p0 - 0.5 && Math.abs(h1 - h0) < 0.1, `with Open Hand held the body perches (${perched}, ${h0.toFixed(2)} to ${h1.toFixed(2)} m) for nothing: ${p0.toFixed(0)} to ${p1.toFixed(0)}`);
// Open Hand holds the hands: no Grip while the palms are open.
await stage([-3, 0, 6], 'top', 0);
const heldI = await body('thug', [-3, 0, 4.9]);
await aimAt(at(-3, 0, 3));
await key('Digit1', true); await step(20);
await click('left'); await step(20);
const noGrip = await enemy(heldI);
await key('Digit1', false); await step(20);
check(noGrip.gripped === 0 && noGrip.hp === 70, `with the palms open the left click takes nothing (gripped ${noGrip.gripped.toFixed(2)}, hp ${noGrip.hp})`);
// Planted, a shove does not move the body.
await stage([-3, 0, 6], 'top', 0);
await api((g) => g.god(false));
await key('Digit1', true);
await step(20);
const planted0 = await pos();
const shove = () => api((g) => { g.game.combat.invuln = 0; const V = g.game.player.position.constructor; g.game.combat.hurtPlayer(15, { from: g.game.player.position.clone().add(new V(0, 1, -1.2)), kinetic: true }); });
await shove(); await step(30);
const planted1 = await pos();
await key('Digit1', false);
await step(40);
await shove(); await step(30);
const loose = await pos();
await api((g) => g.god(true));
check(flat(planted0, planted1) < 0.05 && flat(planted1, loose) > 0.3, `with Open Hand held a blow's shove does not move the body (${flat(planted0, planted1).toFixed(2)} m; without it, ${flat(planted1, loose).toFixed(2)} m)`);
// Open Hand hangs from the gate's roof and goes hand over hand under it.
for (const camera of ['top', 'third']) {
  await stage([-2, 0, 19.3], camera, -Math.PI / 2, 0.1);
  await key('Digit1', true); await step(15);
  await tap('Space');
  const hung = await until(async () => (await kit()).stance === 'ceiling', 60);
  await step(20);
  const c0 = await pos();
  await tile();
  await key(camera === 'top' ? TOP.e : 'KeyW', true);
  await step(50); await tile();
  await step(40); await tile();
  const c1 = await pos(); const k1 = await kit();
  await key(camera === 'top' ? TOP.e : 'KeyW', false);
  await key('Digit1', false);
  await step(30); await tile();
  const dropped = await kit();
  await strip(`hang-${camera}`);
  if (camera === 'top') {
    check(hung < 60 && c0[1] > 0.8, `a jump with Open Hand held catches the gate's roof: hanging ${c0[1].toFixed(2)} m up`);
    check(k1.stance === 'ceiling' && c1[0] - c0[0] > 1.5 && c1[1] > 0.8, `and hand over hand it crosses ${(c1[0] - c0[0]).toFixed(1)} m under it`);
    check(dropped.stance === 'feet', 'closing the palms drops the body');
  }
}

// ------------------------------------------------------------------ Grip
console.log('Grip');
const throwOnce = async (camera, slideFirst, save) => {
  await stage([12, 0.3, -11], camera, Math.PI / 2, -0.1);
  const i = await body('thug', slideFirst ? [4, 0.3, -11] : [10.6, 0.3, -11]);
  if (camera === 'top') await aimAt([6, 0.3, -11]);
  if (slideFirst) {
    await mouse('right', true);
    await step(24);
    for (let f = 0; f < 60 && flat(await pos(), (await enemy(i)).at) > 4.2; f++) await step(1);
  }
  const before = await enemy(i);
  await click('left');
  let grip = 0;
  const beats = new Set([8, 13, 22, 40]);
  for (let f = 1; f <= 75; f++) { await step(1); const e = await enemy(i); grip = Math.max(grip, e.gripped); if (save && beats.has(f)) await tile(); }
  await mouse('right', false);
  const after = await enemy(i);
  return { held: grip, moved: after.at[0] - before.at[0], hp: before.hp - after.hp };
};
const plain = await throwOnce('top', false, true);
await strip('grip-top');
const plainThird = await throwOnce('third', false, true);
await strip('grip-third');
check(plain.held > 0.2 && plain.moved < -2, `Grip takes the thug (held ${plain.held.toFixed(2)} s) and throws it along the aim: ${(-plain.moved).toFixed(1)} m`);
check(plainThird.held > 0.2 && plainThird.moved < -2, `and over the shoulder: ${(-plainThird.moved).toFixed(1)} m`);
const carried = await throwOnce('third', true, false);
check(carried.moved < plainThird.moved - 1.5, `a slide's speed goes into the throw: ${(-carried.moved).toFixed(1)} m against ${(-plainThird.moved).toFixed(1)} m standing`);
// Mashed at one body, the holds shrink and then stop taking.
await stage([0, 0, 9], 'top', 0);
const dummyI = await body('dummy', [0, 0, 7.7]);
await aimAt([0, 0, 4]);
const grips = [];
let heldFor = 0;
for (let n = 0; n < 14; n++) {
  await fill();
  await click('left');
  let peak = 0;
  for (let f = 0; f < 26; f++) { await step(1); const g = (await enemy(dummyI)).gripped; peak = Math.max(peak, g); if (g > 0) heldFor += 1 / 60; }
  grips.push(+peak.toFixed(3));
}
const took = grips.filter((h) => h > 0);
check(took.length === 3 && took[1] < took[0] && took[2] < took[1], `fourteen grips mashed at one body over six seconds: holds ${grips.join(', ')} (three that halve, then none)`);
check(heldFor < 0.6, `in all of it the body was held for ${heldFor.toFixed(2)} s`);
// Thrown into a wall, the stop is a blow of its own.
await stage([-19.2, 0, 2], 'top', Math.PI / 2);
await body('thug', [-20.4, 0, 2]);
await aimAt([-30, 0, 2]);
await api((g) => { const G = g.game; window.__hits = []; const orig = G.combat.hitEnemy; G.combat.__orig = orig; G.combat.hitEnemy = function (e, a, o) { window.__hits.push(Math.round(a)); return orig.call(this, e, a, o); }; });
await click('left');
await step(70);
const wallHits = await api((g) => { g.game.combat.hitEnemy = g.game.combat.__orig; return window.__hits; });
check(wallHits.length >= 3, `a thug thrown into the west wall takes the seize, the throw and the wall: ${wallHits.join(', ')}`);
// A heavy body costs the wrist; a light one does not.
const wristFor = async (k) => {
  await stage([0, 0, 9], 'top', 0);
  await api((g) => g.god(false));
  await body(k, [0, 0, 7.6]);
  await aimAt([0, 0, 4]);
  const hp = await api((g) => g.game.combat.hp);
  await click('left'); await step(30);
  const after = await api((g) => g.game.combat.hp);
  await api((g) => g.god(true));
  return hp - after;
};
const lightCost = await wristFor('thug'), heavyCost = await wristFor('husk');
check(lightCost === 0 && heavyCost > 0, `holding a husk costs the wrist ${heavyCost.toFixed(1)} health; a thug costs ${lightCost}`);
// Wet hands slip: from the pond's rim a grip does not hold.
await stage([11, 0, 14.6], 'top', Math.PI);
await step(10);
const wetI = await body('thug', [11, 0, 16]);
await aimAt([11, 0, 20]);
await click('left');
let wetHeld = 0;
for (let f = 0; f < 30; f++) { await step(1); wetHeld = Math.max(wetHeld, (await enemy(wetI)).gripped); }
check(wetHeld === 0, 'with wet hands (standing on the pond\'s rim) Grip does not hold');

// ------------------------------------------------------------------ pins
console.log('Pins');
// A body with the wall at its back is pinned to the wall, and stays there.
for (const camera of ['top', 'third']) {
  await stage([-21.5, 0, 6], camera, Math.PI / 2, -0.05);
  const pinI = await body('thug', [-22.9, 0, 6]);
  if (camera === 'top') await aimAt(at(-24, 0, 6));
  await click('left');
  const atPin = [];
  for (let f = 1; f <= 50; f++) { await step(1); if (f === 20 || f === 40) { atPin.push(await enemy(pinI)); await tile(); } }
  const k = await kit();
  await step(40); await tile();
  await strip(`pin-wall-${camera}`);
  if (camera === 'top') {
    check(k.pins === 1 && atPin.every((e) => e.gripped > 0 && e.at[0] < -23 && e.at[1] > 0.1), `Grip on a thug with the wall behind it pins it to the wall: ${atPin.map((e) => `x ${e.at[0].toFixed(2)}, ${e.at[1].toFixed(2)} m up`).join('; ')}`);
    check(atPin[0].hp < 70, `the wall takes it hard: 70 to ${atPin[0].hp}`);
  }
}
// The pin is the holder's: walk off and it lets go.
await stage([-21.5, 0, 6], 'top', Math.PI / 2);
const walkI = await body('thug', [-22.9, 0, 6]);
await aimAt(at(-24, 0, 6));
await click('left');
await step(15);
await key(TOP.e, true); await step(40); await key(TOP.e, false);
const walkedOff = await enemy(walkI);
check((await kit()).pins === 0 && walkedOff.gripped === 0, 'walking away from a pinned body lets it go');
// From a wall, Grip on a body below drops onto it and pins it to the floor.
for (const camera of ['top', 'third']) {
  await stage([-14, 0, 6], camera, Math.PI / 2, -0.4);
  const downI = await body('thug', [-21.2, 0, 6]);
  await key(camera === 'top' ? TOP.w : 'KeyW', true);
  await until(async () => (await kit()).stance === 'wall' && (await height()) > 1.6, 600);
  await key(camera === 'top' ? TOP.w : 'KeyW', false);
  if (camera === 'third') await api((g) => g.look(-Math.PI / 2, -0.5));
  if (camera === 'top') await aimAt((await enemy(downI)).at);
  await tile();
  const hp0 = (await enemy(downI)).hp;
  await click('left');
  const dove = await until(async () => (await kit()).pins === 1, 90);
  await tile();
  await step(30);
  const down = await enemy(downI), me = await pos();
  await tile();
  await step(60); await tile();
  await strip(`pin-floor-${camera}`);
  if (camera === 'top') check(dove < 90 && down.gripped > 0 && down.state === 'knocked' && down.hp < hp0 && flat(me, down.at) < 1.5, `from the wall, Grip drops the body onto the thug below and pins it to the floor (${down.state}, held ${down.gripped.toFixed(2)} s, ${hp0} to ${down.hp}, ${flat(me, down.at).toFixed(2)} m off)`);
}

// ------------------------------------------------------------------ no Skin loop
console.log('Skin');
await stage([10, 0.3, -11], 'top', Math.PI / 2);
await body('thug', [4, 0.3, -11]);
await body('dummy', [6, 0.3, -9]);
await api((g) => { g.game.techniques.resource = 10; });
const regen = await api((g) => g.game.techniques.def.resource.regen);
let worst = 0;
const watch = async (n) => { for (let f = 0; f < n; f++) { const a = await skin(); await step(1); const b = await skin(); worst = Math.max(worst, b - a); } };
await aimAt([0, 0.3, -11]);
await mouse('right', true); await watch(60); await mouse('right', false);
await click('left'); await watch(40);
await key('Digit1', true); await watch(30); await key('Digit1', false); await watch(10);
check(worst <= regen / 60 + 1e-6, `no Friction move gives Skin back: the most it rose in a frame is ${worst.toFixed(3)} (regen alone is ${(regen / 60).toFixed(3)})`);

// ------------------------------------------------------------------ no Maximum Output
console.log('No Maximum Output');
await stage([0, 0, 9], 'top', 0);
await body('thug', [0, 0, 6]);
await api((g) => { g.game.techniques.charge = 1; });
await tap('KeyQ'); await step(30);
const q = await api((g) => ({ cut: g.cutscenes().active, casting: g.game.techniques.casting, last: g.game.techniques.lastCast.kind, card: !!document.querySelector('.ab[data-slot="max"]'), cards: [...document.querySelectorAll('.ab[data-slot]')].map((e) => e.dataset.slot) }));
check(!q.cut && !q.casting && q.last !== 'max', 'Q does nothing: no cutscene and no cast');
check(!q.card, `the HUD shows no Q card (cards: ${q.cards.join(', ')})`);
const steps = await api((g) => g.game.tutorial.fresh().map((s) => s.id));
check(steps.includes('friction.climb') && !steps.includes('max'), `the tutorial teaches the climb and has no Maximum Output step: ${steps.join(', ')}`);
await api((g) => g.workshop(true)); await step(5);
await page.locator('.ws-book .bk', { hasText: 'Grip' }).first().click().catch(() => undefined);
await page.locator('.ph', { hasText: /left click|Left click/ }).first().click().catch(() => undefined);
await step(3);
const tilesShown = await api(() => [...document.querySelectorAll('.opts.slots .opt[data-slot]')].map((e) => e.dataset.slot));
await api((g) => g.workshop(false)); await step(5);
check(tilesShown.length > 0 && !tilesShown.includes('max'), `the Workshop's key picker offers no Maximum Output slot: ${tilesShown.join(', ')}`);
await page.keyboard.press('Escape'); await step(5);
await page.locator('.tabs button', { hasText: 'controls' }).click({ timeout: 5000 }).catch(() => undefined);
await page.locator('.binds').waitFor({ timeout: 5000 }).catch(() => undefined);
const rows = await api(() => [...document.querySelectorAll('.krow[data-action]')].map((e) => e.dataset.action));
await page.keyboard.press('Escape'); await step(5);
await page.waitForFunction(() => window.game.state() === 'explore', null, { timeout: 5000 }).catch(() => undefined);
check(rows.includes('primary') && !rows.includes('max'), `the pause menu's controls list no Maximum Output key for Friction (${rows.filter((r) => /primary|secondary|max|art/.test(r)).join(', ')})`);
// A save from before: Railstep and Absolute Traction leave the book.
const retired = await api((g) => {
  const G = g.game, b = G.book;
  const old = JSON.parse(b.export());
  old.inscribed.push({ id: 'friction.railstep', technique: 'friction', name: 'Railstep', slot: 'art2', grant: { shape: 'railstep' }, clauses: [{ kind: 'restrict', restriction: { param: 'direction', value: 'line' } }], inscribed: true, inscribedAt: 0 });
  old.inscribed.push({ id: 'friction.absolute-traction', technique: 'friction', name: 'Absolute Traction', slot: 'max', grant: { shape: 'traction' }, clauses: [{ kind: 'restrict', restriction: { param: 'resource', value: 'all' } }], inscribed: true, inscribedAt: 0 });
  old.bindings.friction = { ...(old.bindings.friction ?? {}), art2: 'friction.railstep', max: 'friction.absolute-traction' };
  b.import(JSON.stringify(old));
  g.technique('recoil'); g.technique('friction');
  return { left: b.inscribed.value.filter((p) => p.technique === 'friction').map((p) => p.id), art2: b.binding('art2') ?? null, max: b.binding('max') ?? null };
});
check(!retired.left.includes('friction.railstep') && !retired.left.includes('friction.absolute-traction') && !retired.art2 && !retired.max, `a save holding Railstep and Absolute Traction loses both and their keys (left: ${retired.left.join(', ')})`);

// ------------------------------------------------------------------ Suriashi
console.log('Suriashi');
await stage([-11.4, 0.3, -7.4], 'top', 0);
await api((g) => g.drill('friction-suriashi'));
await step(5);
const drillMark = () => api((g) => { const c = g.game.drills.current; const it = c?.live[0]; return it?.mark ? { at: [it.mark.at.x, it.mark.at.y, it.mark.at.z], r: it.mark.radius } : null; });
const control0 = await api((g) => g.game.mastery.get('friction', 'control'));
// One mark: aim at it, hold Slip, steer nothing, and press Open Hand when
// the stop will land on it: its palms land about a fifth of a second later.
const slideTo = async (overshoot = false) => {
  let m = null;
  for (let f = 0; f < 600 && !m; f++) { await step(1); m = await drillMark(); }
  if (!m) return false;
  await aimAt(m.at);
  await mouse('right', true);
  for (let f = 0; f < 300; f++) {
    await step(1);
    const p = await pos(), v = await speed();
    if (!overshoot && f > 24 && flat(p, m.at) < v * 0.2 + 0.25) break;
    if (overshoot && f > 70) break;
  }
  const score = () => api((g) => g.game.drills.current?.score ?? -1);
  const s0 = await score();
  // The slide runs on under the key until the palms land, then the key comes up.
  await tap('Digit1');
  await until(async () => (await speed()) < 0.3, 40);
  await mouse('right', false);
  let p = await pos();
  for (let f = 0; f < 200 && (await drillMark()); f++) { await step(1); p = await pos(); }
  const s1 = await score();
  return { scored: s1 >= 0 ? s1 > s0 : flat(p, m.at) <= m.r, miss: flat(p, m.at), r: m.r };
};
await step(2);
await api((g) => { const c = g.game.drills.current; if (c) c.waiting = false; });
const tierRuns = [];
for (let n = 0; n < 4; n++) tierRuns.push(await slideTo());
const scoredFirst = tierRuns.filter((r) => r.scored).length;
for (let f = 0; f < 600 && (await api((g) => g.game.drills.running)); f++) await step(1);
const reached = await api((g) => g.game.drills.reached('friction-suriashi'));
console.log(`    marks: ${tierRuns.map((r) => `${r.scored ? 'in' : 'out'} ${r.miss.toFixed(2)}/${r.r} m`).join(', ')}`);
await api((g) => g.drill('friction-suriashi'));
const over = await slideTo(true);
await api((g) => g.quitDrill());
check(!over.scored && over.miss > over.r, `a slide stopped ${over.miss.toFixed(2)} m from the mark scores nothing`);
const control1 = await api((g) => g.game.mastery.get('friction', 'control'));
check(scoredFirst >= 3 && reached === 1 && control1 >= 0.55 && control0 < 0.55, `Suriashi's first tier is cleared with real input (${scoredFirst} of 4 marks), and Control stands at ${control1.toFixed(2)} (from ${control0.toFixed(2)})`);

for (const e of [...errors, ...(await api((g) => g.errors))]) check(false, e);
errors.length = 0;

// ------------------------------------------------------------------ the city
console.log('The city');
await load('city');
// Railstep on the main road: three runs of four seconds east, with real keys.
const run4 = async (how) => {
  await stage([-50, 0, 23], 'top', 0);
  const x0 = (await pos())[0];
  await key(TOP.e, true);
  if (how === 'sprint') { await key('ShiftLeft', true); await step(240); await letGo(); return { d: (await pos())[0] - x0, v: await speed(), log: '' }; }
  await step(20);
  await mouse('right', true);
  if (how === 'slip') { await step(220); await letGo(); return { d: (await pos())[0] - x0, v: await speed(), log: '' }; }
  // Zigzag: glide 0.37 s steering one way, then turn the keys the other way
  // and let go (good), or let go steering nothing (bad); press again at once.
  const log = [];
  let side = TOP.n, f = 20;
  if (how === 'good') await key(side, true);
  while (f < 240) {
    await step(22); f += 22;
    await key(side, false); side = side === TOP.n ? TOP.s : TOP.n;
    if (how === 'good') await key(side, true);
    await step(2); f += 2;
    await mouse('right', false); await step(1); f += 1;
    log.push(`${(await kit()).stance} ${(await speed()).toFixed(1)}`);
    await step(4); f += 4;
    await mouse('right', true); await step(1); f += 1;
  }
  // The soles' marks on the road behind it, zigzagging.
  if (how === 'good') await full();
  await letGo();
  return { d: (await pos())[0] - x0, v: await speed(), log: log.join(', ') };
};
const sprint = await run4('sprint'), slip = await run4('slip'), good = await run4('good');
await strip('railstep-top');
const bad = await run4('bad');
console.log(`    good: ${good.log}\n    bad: ${bad.log}`);
check(good.d > sprint.d * 1.2 && good.d > slip.d * 1.2, `Railstep timed into the turns covers ${good.d.toFixed(1)} m in four seconds: a sprint ${sprint.d.toFixed(1)} m, a held slide ${slip.d.toFixed(1)} m`);
check(good.v > 11, `and its speed builds with each catch to ${good.v.toFixed(1)} m/s`);
check(bad.d < sprint.d && bad.d < slip.d, `let go with nothing steered, each catch only brakes: ${bad.d.toFixed(1)} m`);

// How high the run up a shop's side goes, by how fast it meets it, with the
// keys let go at the catch: the station street into the west row's first shop.
const runUp = async (how, save) => {
  await stage([-9, 0, -26], 'top', 0);
  if (how !== 'walk') await key('ShiftLeft', true);
  await key(TOP.s, true);
  if (how === 'slip') { await step(20); await mouse('right', true); }
  await until(async () => (await kit()).stance === 'wall', 400);
  await letGo();
  let top = 0;
  for (let f = 0; f < 150; f++) { await step(1); top = Math.max(top, await height()); if (save && [5, 25, 50, 80].includes(f)) await tile(); }
  return top;
};
const walkUp = await runUp('walk'), sprintUp = await runUp('sprint'), slipUp = await runUp('slip', true);
await strip('run-up-top');
check(slipUp > sprintUp + 1 && sprintUp > walkUp + 1, `the speed into the wall decides the run up it: a walk ${walkUp.toFixed(1)} m, a sprint ${sprintUp.toFixed(1)} m, a Slip run-up ${slipUp.toFixed(1)} m`);
// Kept going, the run carries over the top onto the roof.
for (const camera of ['top', 'third']) {
  await stage([-9, 0, -26], camera, Math.PI, 0.1);
  const k = camera === 'top' ? TOP.s : 'KeyW';
  await key('ShiftLeft', true); await key(k, true);
  await step(20); await mouse('right', true);
  await until(async () => (await kit()).stance === 'wall', 400);
  await mouse('right', false);
  const roofed = await until(async () => (await kit()).stance === 'feet' && (await pos())[1] - origin[1] > 6, 500);
  for (let f = 0; f < 4; f++) { await tile(camera === 'top' ? 260 : 300); await step(15); }
  await letGo();
  const p = await pos();
  await step(20); await tile(camera === 'top' ? 260 : 300);
  await strip(`vault-${camera}`);
  if (camera === 'top') check(roofed < 500 && p[1] - origin[1] > 6.8 && p[2] - origin[2] > -14, `a Slip run-up carries up the shop and over onto its roof (${(p[1] - origin[1]).toFixed(1)} m up, in ${(roofed / 60).toFixed(1)} s)`);
  else check(roofed < 500, 'and over the shoulder');
}
// Kicks between the faces of the cross alley, 2.5 m apart, climb it.
{
  await stage([-9, 0, 0.6], 'top', 0);
  await key(TOP.s, true);
  await until(async () => (await kit()).stance === 'wall', 120);
  await key(TOP.s, false);
  const heights = [];
  let face = 's';
  for (let n = 0; n < 8; n++) {
    await until(async () => { const k = await kit(); return k.stance !== 'wall' || k.vy < 1.2; }, 90);
    if ((await kit()).stance !== 'wall') break;
    heights.push(+(await height()).toFixed(1));
    face = face === 's' ? 'n' : 's';
    const me = await pos();
    await aimAt([me[0], me[1], me[2] + (face === 's' ? 3 : -3)]);
    await tap('Space');
    await until(async () => (await kit()).stance !== 'flight', 60);
    await tile(260);
  }
  await until(() => api((g) => g.game.player.grounded), 90);
  const p = await pos(), k = await kit();
  await tile(260);
  await strip('kick-chain-top');
  console.log(`    heights at each kick: ${heights.join(', ')}`);
  check(heights.length >= 2 && heights.at(-1) > heights[0] + 2, `kicks between the cross alley's two faces climb it: ${heights.join(' → ')} m at each kick`);
  check(p[1] - origin[1] > 6.5 && k.stance === 'feet', `and the last goes over onto a roof (${(p[1] - origin[1]).toFixed(1)} m up)`);
}
// Slip on a wall drops down it fast, or skates along it.
{
  await stage([-9, 0, -26], 'top', 0);
  await key('ShiftLeft', true); await key(TOP.s, true);
  await step(20); await mouse('right', true);
  await until(async () => (await kit()).stance === 'wall', 400);
  await mouse('right', false);
  await until(async () => (await height()) > 4, 200);
  await letGo();
  await step(5);
  await mouse('right', true);
  let fastest = 0;
  for (let f = 0; f < 30; f++) { await step(1); fastest = Math.min(fastest, await api((g) => g.game.player.velocity.y)); }
  await mouse('right', false);
  check(fastest < -6, `Slip held on a wall drops the body down it at ${(-fastest).toFixed(1)} m/s`);
  await stage([-9, 0, -26], 'top', 0);
  await key('ShiftLeft', true); await key(TOP.s, true);
  await step(20); await mouse('right', true);
  await until(async () => (await kit()).stance === 'wall', 400);
  await mouse('right', false);
  await until(async () => (await height()) > 3, 200);
  await letGo();
  await key(TOP.e, true); await mouse('right', true);
  const sk0 = await pos();
  let skated = 0;
  for (let f = 0; f < 40; f++) { await step(1); if ((await kit()).stance === 'wall') skated = (await pos())[0] - sk0[0]; }
  await letGo();
  check(skated > 3, `with Slip held and a key along the face, the body skates ${skated.toFixed(1)} m along it in two thirds of a second`);
}
// Out of Skin on a wall, the soles peel off, and do not take the face again
// on the way down however hard the key pushes into it.
{
  await stage([-9, 0, -26], 'top', 0);
  await api((g) => g.god(false));
  await key('ShiftLeft', true); await key(TOP.s, true);
  await until(async () => (await kit()).stance === 'wall', 400);
  await step(20);
  const hp0 = await api((g) => g.game.combat.hp);
  await api((g) => { g.game.techniques.resource = 4; });
  const t = await until(async () => (await kit()).stance !== 'wall', 120);
  const k = await kit(), hp1 = await api((g) => g.game.combat.hp);
  const fell = [];
  for (let f = 0; f < 90 && !(await api((g) => g.game.player.grounded)); f++) { await step(1); fell.push((await kit()).stance); }
  await letGo();
  await api((g) => g.god(true));
  check(t < 60 && k.spent && hp1 < hp0, `with the Skin run out the soles peel off the wall in ${(t / 60).toFixed(2)} s and tear (${hp0} to ${hp1})`);
  check(fell.length > 5 && !fell.includes('wall'), `and fall ${(fell.length / 60).toFixed(2)} s to the street without catching it again, the key still pushing in`);
}
// The bath house's tiled walls are wet: the soles catch and skid down.
{
  await stage([-58, 0, -17.4], 'top', 0);
  await key('ShiftLeft', true); await key(TOP.s, true);
  await step(20); await mouse('right', true);
  let caught = false, top = 0;
  for (let f = 0; f < 200; f++) { await step(1); const k = await kit(); caught ||= k.stance === 'wall'; if (caught) top = Math.max(top, await height()); if (caught && [10, 30].includes(f % 200)) await tile(); }
  await tile();
  await letGo();
  await strip('wet-wall-top');
  check(caught && top < 1, `a Slip run-up into the bath house's wet tiles catches and skids down (highest ${top.toFixed(2)} m)`);
}
// The viaduct's concrete is grimed with brake dust: the soles skid on it too.
{
  await stage([-36, 0, -37.4], 'top', 0);
  await key(TOP.n, true);
  let caught = false, top = 0;
  for (let f = 0; f < 150; f++) { await step(1); const k = await kit(); caught ||= k.stance === 'wall'; if (caught) top = Math.max(top, await height()); }
  await letGo();
  check(caught && top < 1, `run at the viaduct's dusty face, the soles catch and skid down it (highest ${top.toFixed(2)} m)`);
}
// The ward is closed by walls nobody can see: the soles find nothing there.
{
  await stage([65.2, 0, 23], 'third', -Math.PI / 2, 0.15);
  await key('KeyW', true); await key('ShiftLeft', true);
  let edgeTop = 0, onEdge = false;
  for (let f = 0; f < 120; f++) { await step(1); edgeTop = Math.max(edgeTop, (await pos())[1] - origin[1]); onEdge ||= (await kit()).stance === 'wall'; }
  const wall = await api((g) => { const G = g.game, p = G.player.position, V = p.constructor; const h = G.physics.castRay(p.clone().add(new V(0, 1.15, 0)), new V(1, 0, 0), 0.75, 0x0001, G.player.body); return h ? { toi: h.toi, tag: h.collider.surfaceTag } : null; });
  await letGo();
  check(!!wall && !onEdge && edgeTop < 0.6, `at the ward's east edge the soles find nothing to hold on the invisible wall ${wall ? `${wall.toi.toFixed(2)} m off, tagged ${wall.tag}` : '(not found)'}: rose ${edgeTop.toFixed(2)} m`);
}

for (const e of [...errors, ...(await api((g) => g.errors))]) check(false, e);
writeFileSync(join(out, 'report.json'), JSON.stringify({ url, failures, errors }, null, 2));
await browser.close();
stop();
console.log(failures.length ? `\n${failures.length} failure(s)` : '\nall checks passed');
process.exit(failures.length ? 1 : 0);

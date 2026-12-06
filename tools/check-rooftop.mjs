#!/usr/bin/env node
// Plays the rooftop trial (issues #34 and #5) the way a player does and fails
// on any page error. It checks:
//   entry: the title's Rooftop button, and the hall stair plus the board on the roof;
//   eight waves to victory in the top-down and first-person views and to
//   defeat in the over-the-shoulder and top-down views (no enemy swings
//   through the 1 s hold on the player down), with
//   the 35% heal, the Eye offer after wave 3, Aura Expansion from wave 1,
//   scaling wave sizes, and the end screen's score, waves, Pacts and Wagers;
//   every Pact offer: valid in the schema, shown as a readback sentence, and
//   never two with the same sacrifice;
//   the rule that Pacts taken on the roof do not stay in the real book;
//   the sheets fit the viewport at 1280x720 and 1920x1080;
//   the trial's cuts, played in real time and sampled every frame: from the
//   title the camera glides down and the run strip and wave 1's name wait for
//   it to land; a cleared wave is named before its offer opens, over a HUD
//   that stays under the sheet; the answered sheet lifts off over the next
//   wave and the key that answered it does not also fire; a defeat holds a
//   moment with the HUD stepping back; the end screen, a retry, leaving, the
//   board and leaving mid-run each change scene behind a turned page.
// Offers and the Eye are taken with real clicks and keys. The
// ?debug hooks only teleport, switch the camera, give god mode, clear a wave
// and read state. Wave 1 is fought by a pilot that aims and punches.
// Usage: node tools/check-rooftop.mjs [url] [--url http://localhost:4173/] [--out captures/rooftop] [--port 4173]
// Without a URL it serves dist/ itself (run `npm run build` first).
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { resolveTarget } from './lib/target.mjs';

const { url, args, stop } = await resolveTarget();

const out = args.out ?? 'captures/rooftop';
mkdirSync(out, { recursive: true });


const WAVE_SIZES = [4, 6, 7, 4, 9, 10, 12, 1];
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|WebGL|GPU stall|Automatic fallback/.test(m.text())) errors.push(`console: ${m.text()}`); });
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const shot = (name) => page.screenshot({ path: join(out, `${name}.png`), animations: 'disabled' });
const status = () => page.evaluate(() => window.game.rooftop.status());
const offered = [];
// An answered sheet lifts off for a moment over the next wave; the live one is the other.
const LIVE_OFFER = '.rt-wrap:not(.leaving) .rt-offer';

async function boot(loop = false) {
  await page.goto(`${url}?debug`);
  await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
  await page.waitForFunction(() => document.activeElement?.textContent === 'Begin', null, { timeout: 60000 });
  if (!loop) await page.evaluate(() => window.game.loop(false));
  await page.waitForTimeout(300);
}

// Steps the game until the expression is true in the page, or the frames run out.
const stepUntil = (expr, maxFrames, chunk = 6) => page.evaluate(({ expr, maxFrames, chunk }) => {
  const g = window.game;
  const test = new Function('g', `return (${expr});`);
  for (let f = 0; f < maxFrames; f += chunk) { if (test(g)) return true; g.step(chunk); }
  return test(g);
}, { expr, maxFrames, chunk });

const bookState = () => page.evaluate(() => { const b = window.game.game.book; return JSON.stringify({ inscribed: b.inscribed.value.map((p) => p.id).sort(), bindings: b.bindings.value }); });

// Standing still is one sacrifice however it is written.
const family = (tag) => (tag === 'body:noMove' ? 'trigger:still' : tag);

async function readOffers(label) {
  await page.locator('.rt-wrap.leaving').waitFor({ state: 'detached', timeout: 2000 }).catch(() => undefined);
  const cards = await page.locator(LIVE_OFFER).evaluateAll((els) => els.map((e) => ({ id: e.dataset.pact, slot: e.dataset.slot, tags: e.dataset.tags.split(',').filter(Boolean), text: e.querySelector('.rt-read').textContent, name: e.querySelector('h3').textContent, foot: e.querySelector('.rt-foot i').textContent })));
  const valid = await page.evaluate(() => window.game.rooftop.offers());
  check(cards.length === 3, `${label}: three Pacts are offered`);
  check(valid.length === cards.length && valid.every((v) => v.valid), `${label}: every offer is valid in the Pact schema`);
  const raw = cards.flatMap((c) => c.tags);
  check(new Set(raw).size === raw.length, `${label}: no two offers share a sacrifice tag (${cards.map((c) => c.tags.join('+')).join(' | ')})`);
  const fam = cards.map((c) => new Set(c.tags.map(family)));
  const famAll = fam.flatMap((s) => [...s]);
  check(new Set(famAll).size === famAll.length, `${label}: no two offers spell the same sacrifice differently (standing still as a trigger and as a vow never to move)`);
  check(cards.every((c) => /^"[^"]+" on /.test(c.text) && /unwritten\.$/.test(c.text) && !/%|\+\d/.test(c.text)), `${label}: each shows its readback sentence, not a percentage`);
  check(new Set(cards.map((c) => c.id)).size === 3 && cards.every((c) => c.tags.length > 0), `${label}: offers are distinct and each pays a sacrifice`);
  offered.push(...cards.map((c) => ({ label, ...c })));
  return cards;
}

async function fits(label) {
  const r = await page.evaluate(() => {
    const sheet = document.querySelector('.rt-wrap:not(.leaving) .rt-sheet');
    if (!sheet) return null;
    const b = sheet.getBoundingClientRect();
    const scroller = [...sheet.querySelectorAll('.rt-cards, .rt-stats')][0];
    return { top: b.top, left: b.left, right: window.innerWidth - b.right, bottom: window.innerHeight - b.bottom, clipped: scroller ? scroller.scrollHeight > scroller.clientHeight + 1 : false };
  });
  const vp = page.viewportSize();
  check(!!r && r.top >= 0 && r.left >= 0 && r.right >= 0 && r.bottom >= 0 && !r.clipped, `${label}: the sheet fits ${vp.width}x${vp.height} with nothing clipped`);
}

// The pilot: aim at the nearest enemy, close in and punch. In the top-down
// view it aims the way a player does, by putting the cursor on the enemy and
// walking with the screen's axes; in the others it turns to face it. Returns
// true if the wave was cleared by hand.
function pilot(maxFrames) {
  return page.evaluate((maxFrames) => {
    const g = window.game, G = g.game;
    const V = G.player.position.constructor;
    const top = G.cam.mode === 'top';
    for (let f = 0; f < maxFrames; f += 4) {
      if (g.rooftop.status().app !== 'rooftop') break;
      const live = G.encounters.enemies.filter((e) => e.alive);
      const p = G.player.position;
      const near = live.sort((a, b) => a.position.distanceTo(p) - b.position.distanceTo(p))[0];
      if (near) {
        const d = new V().subVectors(near.position, p);
        const flat = Math.hypot(d.x, d.z);
        if (top) {
          const ndc = near.position.clone().add(new V(0, 1, 0)).project(G.renderer.camera);
          G.input.mouse.x = ndc.x; G.input.mouse.y = ndc.y;
          // Screen-relative keys: north is up the screen.
          g.hold('forward', flat > 1.3 && d.z < -0.3);
          g.hold('back', flat > 1.3 && d.z > 0.3);
          g.hold('right', flat > 1.3 && d.x > 0.3);
          g.hold('left', flat > 1.3 && d.x < -0.3);
        } else {
          g.look(Math.atan2(-d.x, -d.z), Math.atan2(near.position.y + 1.1 - (p.y + 1.64), flat));
          g.hold('forward', flat > 1.3);
        }
        if (flat < 3.2) { g.hold('primary', true); g.step(1); g.hold('primary', false); }
      } else for (const k of ['forward', 'back', 'left', 'right']) g.hold(k, false);
      g.step(4);
    }
    for (const k of ['forward', 'back', 'left', 'right']) g.hold(k, false);
    G.input.mouse.x = 0; G.input.mouse.y = 0;
    return g.rooftop.status().stage === 'offer';
  }, maxFrames);
}

// Stands the player in the open eight metres from the boss, facing it.
async function frameBoss() {
  await page.evaluate(() => {
    const g = window.game, G = g.game;
    const boss = G.encounters.enemies.find((e) => e.alive && e.isBoss);
    if (!boss) return;
    const a = G.rooftop.arena;
    const P = boss.position.constructor;
    const world = 1;
    let at = null;
    for (let i = 0; i < 16 && !at; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const c = new P(boss.position.x + Math.cos(ang) * 8, a.deckY, boss.position.z + Math.sin(ang) * 8);
      if (Math.abs(c.x - a.center.x) > a.half.x - 1 || Math.abs(c.z - a.center.z) > a.half.z - 1) continue;
      const eye = new P(c.x, a.deckY + 1.64, c.z);
      const to = new P(boss.position.x - c.x, 1.0 - 1.64, boss.position.z - c.z);
      const len = to.length();
      const hit = G.physics.castRay(eye, to.normalize(), len, world);
      if (!hit || hit.toi > len - 0.5) at = c;
    }
    at ??= a.start;
    g.teleport([at.x, a.deckY, at.z]);
    g.step(2);
    const p = G.player.position;
    g.look(Math.atan2(-(boss.position.x - p.x), -(boss.position.z - p.z)), 0.05);
    g.step(10);
  });
}

// Faces the middle of the roof from the lift side, where the whole wave shows.
async function frameWave() {
  await page.evaluate(() => {
    const g = window.game, G = g.game;
    const a = G.rooftop.arena;
    g.teleport([a.center.x - 9, a.deckY, a.center.z - 4]);
    g.step(2);
    g.look(-Math.PI / 2, 0.14);
    g.step(10);
  });
}

// One whole run to victory: eight waves, offers taken by clicking.
async function victoryRun(camera, viewport) {
  const tag = `victory/${camera}`;
  console.log(`\n${tag} at ${viewport.width}x${viewport.height}`);
  await page.setViewportSize(viewport);
  await page.evaluate(() => window.game.loop(false));
  const before = await bookState();
  await page.evaluate((c) => { const g = window.game; g.technique('recoil'); g.rooftop.begin(); g.camera(c); }, camera);
  await page.evaluate(() => window.game.step(10));
  check((await status()).app === 'rooftop' && (await status()).wave === 1, `${tag}: the run opens at wave 1`);
  // Aura works on the roof from the first wave: F opens a field, F again retracts it.
  const aura = await page.evaluate(() => { const g = window.game, f = g.game.aura.field; const tap = (n) => { g.hold('aura', true); g.step(1); g.hold('aura', false); g.step(n); }; tap(20); const on = f.open; tap(2); const back = f.state; g.auraReady(); return on && back === 'recovering'; });
  check(aura, `${tag}: F opens an aura field on the roof at wave 1, and F again retracts it`);

  for (let w = 1; w <= 8; w++) {
    const size = WAVE_SIZES[w - 1];
    if (w === 1) {
      await page.evaluate(() => window.game.god(true));
      const handCleared = await pilot(60 * 45);
      check(handCleared, `${tag}: wave 1 is cleared by aiming and punching alone, with no clear helper`);
      if (!handCleared) await page.evaluate(() => window.game.rooftop.clearWave());
    } else {
      await page.evaluate(() => window.game.god(true));
      check(await stepUntil(`g.rooftop.status().alive === ${size}`, 60 * 14), `${tag}: wave ${w} puts ${size} on the roof at once`);
      if (w === 5 && camera === 'top') { await frameWave(); await shot('wave-in-progress'); }
      if (w === 4 || w === 8) { await page.evaluate((n) => window.game.step(n), w === 8 ? 200 : 20); await frameBoss(); if (camera === 'top') await shot(w === 4 ? 'boss-kuroda' : 'boss-ancient'); }
      if (w === 4 && camera === 'top') {
        await page.evaluate(() => { const g = window.game; g.camera('third'); g.step(30); });
        await shot('boss-kuroda-third');
        await page.evaluate((c) => { window.game.camera(c); window.game.step(10); }, camera);
      }
      await page.evaluate(() => { const G = window.game.game; G.combat.hp = 30; });
      await page.evaluate(() => window.game.rooftop.clearWave());
    }
    if (w < 8) {
      const reached = await stepUntil("g.rooftop.status().app === 'rooftop-offer'", 60 * 6);
      check(reached, `${tag}: clearing wave ${w} opens the offer`);
      const hp = (await status()).hp;
      if (w > 1) check(Math.abs(hp - 65) < 0.01, `${tag}: wave ${w} heals 35% of maximum health (${hp.toFixed(0)}/100 from 30)`);
      if (w === 3) {
        const eyes = await page.locator(`${LIVE_OFFER}.eye`).count();
        const locked = await page.locator(`${LIVE_OFFER}.eye.locked`).count();
        check(eyes === 5 && locked === 1, `${tag}: the Eye offer comes after wave 3 (${eyes} Eyes, ${locked} locked)`);
        await fits(`${tag} Eye offer`);
        if (camera === 'top') await shot('eye-offer');
        await page.locator(`${LIVE_OFFER}.eye[data-eye="horizon"]`).click();
        check((await status()).eye === 'horizon', `${tag}: the Horizon Eye is installed`);
        // The installation plays over the sheet and ends on its own, or on a key.
        await page.locator('.eye-install').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
      }
      const cards = await readOffers(`${tag} wave ${w} offer`);
      if (w === 1) { await fits(`${tag} Pact offer`); if (camera === 'top') await shot('pact-offer'); }
      const pickIdx = (w + (camera === 'first' ? 1 : 0)) % 3;
      if (w % 2 === 0) await page.keyboard.press(String(pickIdx + 1));
      else await page.locator(LIVE_OFFER).nth(pickIdx).click();
      const taken = cards[pickIdx];
      const bound = await page.evaluate(({ slot, id }) => { const b = window.game.game.book; return { id: b.binding(slot), inscribed: !!b.inscribed.value.find((p) => p.id === id && p.inscribed) }; }, taken);
      check(bound.id === taken.id && bound.inscribed, `${tag}: "${taken.name}" is inscribed and bound to its key`);
      const st = await status();
      check(st.app === 'rooftop' && st.wave === w + 1, `${tag}: wave ${w + 1} begins after the Pact`);
    } else {
      const ended = await stepUntil("g.rooftop.status().stage === 'ending'", 60 * 6) && await stepUntil('false', 4)
        .then(() => page.waitForFunction(() => window.game.state() === 'rooftop-end', null, { timeout: 3000 })).then(() => true, () => false);
      check(ended, `${tag}: clearing wave 8 ends the run in victory`);
    }
  }

  const end = await page.evaluate(() => ({
    victory: !!document.querySelector('.rt-sheet.end.win'), score: Number(document.querySelector('[data-stat=score]').textContent), best: document.querySelector('[data-stat=best]').textContent,
    waves: document.querySelector('[data-stat=waves]').textContent, pacts: Number(document.querySelector('[data-stat=pacts]').textContent),
    won: document.querySelector('[data-stat=wagers-won]').textContent, lost: document.querySelector('[data-stat=wagers-lost]').textContent,
    stored: JSON.parse(localStorage.getItem('zenko.rooftop.best.v1') ?? '{}'),
  }));
  check(end.victory && end.waves === '8 / 8', `${tag}: the end screen reads victory, ${end.waves} waves`);
  check(end.score > 1000 && end.stored.score >= end.score, `${tag}: score ${end.score}, best score kept in localStorage (${end.stored.score})`);
  check(end.pacts === 7, `${tag}: the end screen counts ${end.pacts} Pacts taken`);
  check(/^\d+$/.test(end.won) && /^\d+$/.test(end.lost), `${tag}: Wagers won ${end.won}, lost ${end.lost}`);
  await fits(`${tag} end screen`);
  if (camera === 'top') await shot('end-victory');
  check((await bookState()) === before, `${tag}: Pacts taken on the roof are gone from the real book afterwards`);
  check((await status()).eye === 'horizon' && await page.evaluate(() => JSON.parse(localStorage.getItem('zenko.eye.v1') ?? 'null')?.id === 'horizon'), `${tag}: the Eye installed on the roof is kept after the run, as installing one is for good`);
}

async function defeatRun(camera, viewport) {
  const tag = `defeat/${camera}`;
  console.log(`\n${tag}`);
  await page.setViewportSize(viewport);
  await page.evaluate(() => window.game.loop(false));
  await page.evaluate((c) => { const g = window.game; g.god(false); g.rooftop.begin(); g.camera(c); g.step(6); }, camera);
  // The run is lost, the player is held down a moment, then the page turns to the end screen.
  const ending = await stepUntil("g.rooftop.status().stage === 'ending'", 60 * 70, 10);
  // Through the 1 s hold on the player down, nobody swings at them any more (issue #132).
  const hold = await page.evaluate(() => {
    const g = window.game, G = g.game, hp0 = G.combat.hp;
    let swinging = 0;
    for (let i = 0; i < 55; i++) { g.step(1, 1 / 60); swinging += G.encounters.enemies.filter((e) => e.alive && (e.state === 'windup' || e.state === 'strike')).length; }
    return { swinging, took: hp0 - G.combat.hp };
  });
  check(ending && hold.swinging === 0 && hold.took === 0, `${tag}: through the defeat hold no enemy winds up or strikes (${hold.swinging} enemy-frames swinging, ${hold.took} health taken)`);
  const reached = ending && await stepUntil('false', 30)
    .then(() => page.waitForFunction(() => window.game.state() === 'rooftop-end', null, { timeout: 3000 })).then(() => true, () => false);
  check(reached, `${tag}: standing still loses the run`);
  const end = await page.evaluate(() => ({ lose: !!document.querySelector('.rt-sheet.end.lose'), waves: document.querySelector('[data-stat=waves]').textContent, pacts: document.querySelector('[data-stat=pacts]').textContent, text: document.querySelector('.rt-sheet.end').textContent }));
  check(end.lose && /敗北/.test(end.text), `${tag}: the end screen reads defeat`);
  check(end.waves === '0 / 8' && end.pacts === '0', `${tag}: no waves cleared (${end.waves}), no Pacts (${end.pacts})`);
  await fits(`${tag} end screen`);
  if (camera === 'third') await shot('end-defeat');
  await page.getByRole('button', { name: 'Climb again' }).click();
  await page.waitForFunction(() => window.game.state() === 'rooftop', null, { timeout: 3000 }).catch(() => undefined);
  const st = await status();
  check(st.app === 'rooftop' && st.wave === 1 && st.hp === 100, `${tag}: "Climb again" starts a fresh run at full health`);
  await page.getByRole('button', { name: 'Climb again' }).waitFor({ state: 'detached', timeout: 2000 }).catch(() => undefined);
}

// ------------------------------------------------- the cuts, in real time

// Every animation frame while sampling: the state, the trial's stage, the
// camera's arrival, the run strip, the banner, the HUD, the offer sheets, the
// page turn, the place title and the input the game would act on.
await page.addInitScript(() => {
  window.__frames = [];
  window.__sampling = false;
  const tick = () => {
    if (window.__sampling && window.game?.game?.ready) {
      const G = window.game.game;
      const strip = document.querySelector('.rt-strip');
      window.__frames.push({
        t: performance.now(), state: window.game.state(), stage: window.game.rooftop.status().stage,
        arriving: !!document.querySelector('.hud.arriving'),
        strip: strip ? Number(getComputedStyle(strip).opacity) : null,
        banner: document.querySelector('.hud .banner .small')?.textContent ?? null,
        hud: !!document.querySelector('.hud'), ending: !!document.querySelector('.hud.ending'),
        leaving: !!document.querySelector('.rt-wrap.leaving'), sheet: !!document.querySelector('.rt-wrap:not(.leaving)'),
        curtain: document.querySelector('.curtain')?.dataset.phase ?? null,
        place: document.querySelector('.place-title .en')?.textContent ?? null,
        input: G.input.enabled,
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sample = (on) => page.evaluate((on) => { window.__sampling = on; if (on) window.__frames = []; }, on);
const frames = async () => { const f = await page.evaluate(() => window.__frames); await sample(false); return f; };
const secs = (f, a, b) => ((f[b].t - f[a].t) / 1000).toFixed(2);

// A scene change behind a turned page: the page covers the old scene, the new
// one arrives under it, the page lifts off it and is gone.
function turned(f, from, to, what) {
  const closing = f.filter((x) => x.curtain === 'closing');
  check(closing.length > 0 && closing.every((x) => x.state === from), `${what}: the page covers the ${from} screen before it changes (${closing.length} frames)`);
  const swap = f.findIndex((x) => x.state === to);
  check(swap >= 0 && f[swap].curtain === 'closed', `${what}: ${to} arrives under the covered page (${swap >= 0 ? f[swap].curtain : 'never'})`);
  check(f.some((x) => x.state === to && x.curtain === 'opening') && f.at(-1).curtain === null, `${what}: the page lifts off it and is gone`);
}

async function transitions() {
  console.log('\nthe cuts: from the title, the camera comes down onto the roof');
  await boot(true);
  await page.getByRole('button', { name: 'Rooftop', exact: true }).click();
  await page.locator('.card', { hasText: 'Recoil' }).click();
  await sample(true);
  await page.getByRole('button', { name: 'Climb to the rooftop' }).click();
  await sleep(3800);
  {
    const f = (await frames()).filter((x) => x.state === 'rooftop');
    const glide = f.filter((x) => x.arriving);
    const landed = f.findIndex((x) => !x.arriving);
    check(glide.length > 10 && landed > 0, `the camera glides down from the title (${glide.length} frames), not a cut`);
    check(glide.every((x) => !x.strip), `the run strip waits with the HUD's edges while it comes down (opacity up to ${Math.max(0, ...glide.map((x) => x.strip ?? 0)).toFixed(2)})`);
    check(f.slice(landed).some((x) => x.strip === 1), 'and is in once the camera has landed');
    check(glide.every((x) => !/Wave 1 of 8/.test(x.banner ?? '')), 'wave 1 is not named over the courtyard while the camera is still coming down');
    const named = f.findIndex((x) => /Wave 1 of 8 · Academy Exam/.test(x.banner ?? ''));
    check(named >= landed && named > 0 && f[named].t - f[landed].t < 400, `wave 1 is named as the camera lands (${named > 0 && landed > 0 ? secs(f, landed, named) : '?'} s after)`);
    const top = await page.evaluate(() => window.game.game.cam.mode);
    check(top === 'top', `the view it lands in is top-down (${top})`);
  }

  console.log('\nthe cuts: a wave cleared, the offer');
  await page.evaluate(() => window.game.god(true));
  await sample(true);
  await page.evaluate(() => window.game.rooftop.clearWave());
  await page.waitForFunction(() => window.game.state() === 'rooftop-offer', null, { timeout: 8000 });
  await sleep(900);
  {
    const f = await frames();
    const said = f.findIndex((x) => x.state === 'rooftop' && /Wave 1 of 8 · cleared/.test(x.banner ?? ''));
    const offer = f.findIndex((x) => x.state === 'rooftop-offer');
    check(said >= 0 && offer > said && f[offer].t - f[said].t > 800, `the cleared wave is named before its offer opens (${said >= 0 && offer > 0 ? secs(f, said, offer) : '?'} s before)`);
    const under = f.slice(offer);
    check(under.every((x) => x.hud && x.strip !== null), 'the HUD and the run strip stay under the offer sheet instead of cutting away');
  }
  await sample(true);
  await page.keyboard.down('Digit1');
  await sleep(150);
  const held = await page.evaluate(() => ({ state: window.game.state(), down: [...window.game.game.input.down] }));
  await page.keyboard.up('Digit1');
  await sleep(1400);
  {
    const f = await frames();
    check(held.state === 'rooftop' && held.down.length === 0, `the key that took the Pact is not also held in the wave (${held.down.join(', ') || 'nothing held'})`);
    const out = f.filter((x) => x.leaving);
    check(out.length > 3 && out.every((x) => x.state === 'rooftop' && !x.sheet), `the answered sheet lifts off over wave 2 as it plays (${out.length} frames)`);
    const first = f.findIndex((x) => x.leaving), last = f.findLastIndex((x) => x.leaving);
    check(first >= 0 && f[last].t - f[first].t < 450 && !f.at(-1).leaving, `and is gone within ${first >= 0 ? secs(f, first, last) : '?'} s`);
    check(f.some((x) => /Wave 2 of 8 · Rooftop Ambush/.test(x.banner ?? '')), 'wave 2 is named as it opens');
  }

  console.log('\nthe cuts: victory');
  for (let w = 2; w <= 7; w++) {
    await page.waitForFunction(() => window.game.rooftop.status().stage === 'fight', null, { timeout: 15000 });
    await page.evaluate(() => window.game.rooftop.clearWave());
    await page.waitForFunction(() => window.game.state() === 'rooftop-offer' && document.querySelector('.rt-wrap:not(.leaving) .rt-offer'), null, { timeout: 15000 });
    await sleep(300);
    if (await page.locator(`${LIVE_OFFER}.eye`).count()) {
      await page.keyboard.press('1');
      await page.locator('.eye-install').waitFor({ state: 'detached', timeout: 8000 }).catch(() => undefined);
      await page.waitForSelector(`${LIVE_OFFER}:not(.eye)`, { timeout: 5000 });
      await sleep(300);
    }
    await page.keyboard.press('1');
  }
  await page.waitForFunction(() => window.game.rooftop.status().stage === 'fight' && window.game.rooftop.status().wave === 8 && window.game.rooftop.status().alive > 0, null, { timeout: 15000 });
  await sample(true);
  await page.evaluate(() => window.game.rooftop.clearWave());
  await page.waitForFunction(() => window.game.state() === 'rooftop-end', null, { timeout: 8000 });
  await sleep(1000);
  {
    const f = await frames();
    check(f.some((x) => x.state === 'rooftop' && /Wave 8 of 8 · cleared/.test(x.banner ?? '')), 'the last wave is named as cleared on the roof');
    check(f.some((x) => x.state === 'rooftop' && x.ending), "the HUD's edges step back before the page turns");
    turned(f, 'rooftop', 'rooftop-end', 'victory');
  }

  console.log('\nthe cuts: climb again');
  await sample(true);
  await page.getByRole('button', { name: 'Climb again' }).click();
  await sleep(1800);
  {
    const f = await frames();
    turned(f, 'rooftop-end', 'rooftop', 'climb again');
    check(f.some((x) => /Wave 1 of 8/.test(x.banner ?? '')) && !f.some((x) => x.ending), 'the new run opens at wave 1, named, with the HUD in');
  }

  console.log('\nthe cuts: defeat');
  await page.evaluate(() => { window.game.god(false); });
  await sample(true);
  await page.evaluate(() => window.game.game.combat.hurtPlayer(9999));
  await page.waitForFunction(() => window.game.state() === 'rooftop-end', null, { timeout: 8000 });
  await sleep(1000);
  {
    const f = await frames();
    const down = f.filter((x) => x.state === 'rooftop' && x.stage === 'ending' && x.curtain === null);
    const span = down.length ? (down.at(-1).t - down[0].t) / 1000 : 0;
    check(span > 0.7 && span < 1.6, `the player is held down on the roof ${span.toFixed(2)} s before the page turns`);
    // The frame it falls on already read its input; from the next on, none.
    check(down.length > 1 && down.slice(1).every((x) => !x.input), `with the controls let go (${down.slice(1).filter((x) => x.input).length} frames still taking input)`);
    check(down.some((x) => x.ending), "while the HUD's edges step back");
    turned(f, 'rooftop', 'rooftop-end', 'defeat');
  }

  console.log('\nthe cuts: from the end screen to the title');
  await sample(true);
  await page.getByRole('button', { name: 'Title' }).click();
  await sleep(1600);
  turned(await frames(), 'rooftop-end', 'title', 'title');

  console.log('\nthe cuts: onto the roof by the board, and off it from the pause menu');
  await page.waitForFunction(() => document.activeElement?.textContent === 'Begin', null, { timeout: 10000 });
  await page.keyboard.press('Enter');
  await sleep(300);
  await page.getByRole('button', { name: 'Skip tutorial' }).click();
  await page.waitForFunction(() => document.querySelector('.place-title'), null, { timeout: 8000 }).catch(() => undefined);
  await page.evaluate(() => { const g = window.game; g.teleport(g.game.rooftop.arena.consoleAt.toArray()); });
  await page.waitForFunction(() => /Begin the Rooftop trial/.test(document.querySelector('.prompt')?.textContent ?? ''), null, { timeout: 5000 });
  const placeShown = await page.evaluate(() => !!document.querySelector('.place-title'));
  await sample(true);
  await page.keyboard.press('KeyE');
  await sleep(1800);
  {
    const f = await frames();
    turned(f, 'explore', 'rooftop', 'the board');
    check(placeShown && !f.some((x) => x.state === 'rooftop' && x.place), `the yard's place name, on the page when E was pressed (${placeShown}), is not carried onto the trial`);
  }
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Leave the rooftop' }).waitFor({ timeout: 3000 });
  await sample(true);
  await page.getByRole('button', { name: 'Leave the rooftop' }).click();
  await sleep(1600);
  turned(await frames(), 'paused', 'explore', 'leave the rooftop');
}

// ---------------------------------------------------------------- the checks

await transitions();


console.log('\ntitle entry');
await boot();
const titleButtons = await page.locator('.menu button').allTextContents();
check(titleButtons.includes('Rooftop') && !titleButtons.some((t) => /arena/i.test(t)), `the title offers Rooftop and no Arena (classic): ${titleButtons.join(', ')}`);
await shot('title');
check(!existsSync('public/arena') && !existsSync('dist/arena'), 'the classic arena build is gone from public/ and dist/');
await page.getByRole('button', { name: 'Rooftop', exact: true }).click();
await page.locator('.card', { hasText: 'Recoil' }).click();
await page.getByRole('button', { name: 'Climb to the rooftop' }).click();
await page.evaluate(() => window.game.step(30));
{
  const s = await status();
  const onDeck = await page.evaluate(() => window.game.game.player.position.y);
  check(s.app === 'rooftop' && s.stage === 'fight' && onDeck > 4.5, `Rooftop from the title lands on the hall roof (y ${onDeck.toFixed(1)}) in wave 1`);
}
await page.evaluate(() => window.game.rooftop.begin());

console.log('\nentry by the stair and the board');
await boot();
await page.evaluate(() => { const g = window.game; g.game.startRun({ skipTutorial: true }); g.step(5); });
{
  // Walk up the hall stair: from its foot, north, in the top-down view W is north.
  const foot = await page.evaluate(() => window.game.game.rooftop.arena.stairFoot.toArray());
  await page.evaluate((b) => { const g = window.game; g.camera('top'); g.teleport(b); g.step(10); g.hold('forward', true); g.step(60 * 4); g.hold('forward', false); g.step(10); }, foot);
  const y = await page.evaluate(() => window.game.game.player.position.y);
  check(y > 4.5, `W up the stair reaches the hall roof (y ${y.toFixed(1)})`);
  await page.evaluate(() => window.game.step(10));
  const board = await page.evaluate(() => window.game.game.rooftop.arena.consoleAt.toArray());
  await page.evaluate((b) => { const g = window.game; g.teleport(b); g.step(10); }, board);
  const prompt2 = await page.locator('.prompt').textContent().catch(() => '');
  check(/Begin the Rooftop trial/.test(prompt2), `the roof shows the prompt "${prompt2}"`);
  await page.keyboard.down('KeyE'); await page.evaluate(() => window.game.step(2)); await page.keyboard.up('KeyE');
  await page.waitForFunction(() => window.game.state() === 'rooftop', null, { timeout: 3000 }).catch(() => undefined);
  await page.waitForFunction(() => !document.querySelector('.curtain'), null, { timeout: 3000 }).catch(() => undefined);
  const s = await status();
  check(s.app === 'rooftop' && s.wave === 1, 'E at the board starts the trial');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.game.step(3));
  check((await status()).app === 'paused', 'Esc pauses the run');
  await page.getByRole('button', { name: 'Leave the rooftop' }).click();
  await page.waitForFunction(() => window.game.state() === 'explore', null, { timeout: 3000 }).catch(() => undefined);
  const after = await page.evaluate(() => ({ app: window.game.state(), y: window.game.game.player.position.y, stage: window.game.rooftop.status().stage }));
  check(after.app === 'explore' && after.y < 2 && after.stage === 'idle', 'Leave the rooftop returns to the yard');
}

await boot();
await victoryRun('top', { width: 1280, height: 720 });
await boot();
await victoryRun('first', { width: 1920, height: 1080 });
await boot();
await defeatRun('third', { width: 1280, height: 720 });
await defeatRun('top', { width: 1280, height: 720 });

console.log('\noffer rules over many rolls');
await boot();
for (const t of ['recoil', 'shift', 'rime', 'blink', 'echo', 'heat', 'tension', 'electro', 'friction', 'dark', 'fuel']) {
  const bad = await page.evaluate((t) => window.game.rooftop.audit(t, 300), t);
  check(bad.length === 0, `${t}: 300 rolls, each three valid Pacts with no shared sacrifice${bad.length ? ` (${bad.slice(0, 2).join('; ')})` : ''}`);
}

console.log('\noffers across every run');
const tagsSeen = new Set(offered.flatMap((o) => o.tags));
check(offered.length >= 3 * 7 * 2, `${offered.length} offers were inspected`);
check(tagsSeen.size >= 8, `the offers drew on ${tagsSeen.size} different sacrifices`);
const adds = offered.filter((o) => /^art[1-4]$/.test(o.slot));
check(adds.length > 0 && adds.every((o) => /^Adds to [1-4]\.$/.test(o.foot)), `${adds.length} offers add a Pact on an empty extra slot and say so ("${adds[0]?.foot}")`);
check(offered.filter((o) => !/^art/.test(o.slot)).every((o) => !/^Adds to/.test(o.foot)), 'an offer that takes a main key never claims to add');

const pageErrors = await page.evaluate(() => window.game.errors);
errors.push(...pageErrors.map((e) => `window: ${e}`));
writeFileSync(join(out, 'report.json'), JSON.stringify({ url, failures, errors, offers: offered }, null, 2));
console.log(`\n${failures.length} failures, ${errors.length} page errors -> ${join(out, 'report.json')}`);
for (const e of errors.slice(0, 20)) console.log('  ERROR', e);
await browser.close();
stop();
process.exit(failures.length || errors.length ? 1 : 0);

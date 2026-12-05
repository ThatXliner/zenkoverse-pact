#!/usr/bin/env node
// How the game arrives and how it changes scene, played with real keys and
// clicks: the loading page dissolves into the title behind the same
// lettering; Begin glides the camera down from the title's orbit into the
// top-down view instead of cutting to it, and the HUD's edges wait for the
// camera to land; each stage of the journey (the Academy, the valley, the
// pass road, the outskirts) is lettered large as the player walks into it,
// once, and not under the compass as well; leaving to the title and getting
// back up after a defeat happen behind a turned page; after a cutscene the
// HUD's edges come back in rather than all at once; and a jump in the
// top-down view lifts the body on the page while the yard holds still under
// it, instead of the whole yard bobbing with the camera. The `?debug` hooks only
// read state, move the player between legs, and knock the player down.
// Usage: node tools/check-feel.mjs [url] [--port 4173]
// Without a URL it serves dist/ itself (run `npm run build` first).
import { chromium } from 'playwright';
import { resolveTarget } from './lib/target.mjs';

const { url, stop } = await resolveTarget();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); return ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = () => page.evaluate(() => window.game.state());

// Every animation frame, from now until `stopSampling`: the camera, the HUD's
// arrival, an edge's opacity, the place title, the zone caption, the page turn.
await page.addInitScript(() => {
  window.__frames = [];
  window.__sampling = false;
  const op = (sel) => { const e = document.querySelector(sel); return e ? Number(getComputedStyle(e).opacity) : null; };
  const tick = () => {
    if (window.__sampling && window.game?.game?.ready) {
      const c = window.game.game.renderer.camera.position;
      window.__frames.push({
        t: performance.now(), state: window.game.state(), cam: [c.x, c.y, c.z],
        arriving: !!document.querySelector('.hud.arriving'), vitals: op('.hud .vitals'),
        place: document.querySelector('.place-title .en')?.textContent ?? null,
        zone: document.querySelector('.zone-line .en')?.textContent ?? null,
        curtain: document.querySelector('.curtain')?.dataset.phase ?? null,
        boot: document.querySelector('.title.boot') ? (document.querySelector('.title.boot').classList.contains('leaving') ? 'leaving' : 'loading') : null,
        screen: (() => {
          const a = window.__anchor; if (!a) return null;
          const g = window.game.game, cam = g.renderer.camera, h = innerHeight;
          const y = (v) => (1 - v.project(cam).y) / 2 * h;
          return { ground: y(g.player.position.clone().set(a[0], a[1], a[2])), body: y(g.player.position.clone().setY(g.player.position.y + 1)), feet: g.player.position.y };
        })(),
        brandMatch: (() => { const a = document.querySelectorAll('.jp-big'); if (a.length < 2) return null; const r = [...a].map((e) => e.getBoundingClientRect()); return Math.abs(r[0].left - r[1].left) + Math.abs(r[0].top - r[1].top); })(),
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const sample = (on) => page.evaluate((on) => { window.__sampling = on; if (on) window.__frames = []; }, on);
const frames = () => page.evaluate(() => window.__frames);

console.log('\nthe loading page dissolves into the title');
await page.goto(`${url}?debug`);
await page.evaluate(() => { window.__sampling = true; });
await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
await page.waitForFunction(() => document.activeElement?.textContent === 'Begin', null, { timeout: 60000 });
await sleep(1800);
{
  const f = await frames();
  const leaving = f.filter((x) => x.boot === 'leaving' && x.state === 'title');
  check(leaving.length > 3, `the loading page stays over the title and fades (${leaving.length} frames)`);
  const match = leaving.map((x) => x.brandMatch).filter((m) => m !== null);
  check(match.length > 0 && Math.max(...match) < 1, `its lettering stands exactly where the title's does (off by ${match.length ? Math.max(...match).toFixed(1) : '?'} px)`);
  check(f.at(-1).boot === null, 'then it is gone');
}

console.log('\nBegin: the camera comes down from the title into the top-down view');
await page.keyboard.press('Enter');
await sleep(500);
await sample(true);
await page.getByRole('button', { name: 'Skip tutorial' }).click();
await sleep(3800);
await sample(false);
{
  const f = (await frames()).filter((x) => x.state === 'explore');
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const end = f.at(-1).cam;
  const travel = d(f[0].cam, end);
  const steps = f.slice(1).map((x, i) => d(x.cam, f[i].cam));
  const biggest = Math.max(...steps);
  check(travel > 10, `the first frame of play is still up at the title's view, ${travel.toFixed(1)} m from where it settles`);
  check(biggest < travel * 0.12, `no frame jumps: the biggest step is ${(100 * biggest / travel).toFixed(1)}% of the way`);
  const landed = f.findIndex((x) => d(x.cam, end) < 0.25);
  const seconds = (f[landed].t - f[0].t) / 1000;
  check(seconds > 1.2 && seconds < 3.2, `it lands in ${seconds.toFixed(2)} s`);
  const hidden = f.filter((x) => x.arriving);
  check(hidden.length > 0 && hidden.every((x) => x.vitals === 0), `the HUD's edges wait while it comes down (${hidden.length} frames)`);
  const freed = f.findIndex((x) => !x.arriving);
  const speed = (i) => d(f[i].cam, f[i - 1].cam) / Math.max(1, f[i].t - f[i - 1].t);
  const peak = Math.max(...f.slice(1).map((_, i) => speed(i + 1)));
  const atFree = freed > 0 ? speed(freed) / peak : 1;
  check(freed > 0 && atFree < 0.05 && f[freed].t <= f[landed].t + 400, `and come in as it lands, the camera down to ${(100 * atFree).toFixed(1)}% of its top speed`);
  const named = f.findIndex((x) => x.place === 'The Academy');
  check(named >= freed && freed >= 0, `"The Academy" is lettered once the camera has landed, not before (${named >= 0 ? ((f[named].t - f[0].t) / 1000).toFixed(2) : 'never'} s)`);
  const top = await page.evaluate(() => window.game.game.cam.mode);
  check(top === 'top', `the view it lands in is top-down (${top})`);
}

console.log('\nwalking out of the gate names the valley; walking back says nothing');
await page.evaluate(() => { window.game.god(true); window.game.teleport('gate'); });
await sleep(500);
await sample(true);
await page.keyboard.down('KeyS');
await sleep(4000);
await page.keyboard.up('KeyS');
await sleep(800);
{
  const f = await frames();
  const named = f.filter((x) => x.place === 'The valley');
  check(named.length > 0, `walking south out of the gate letters "The valley" (${named.length} frames)`);
  check(named.every((x) => x.zone !== 'The valley'), 'the caption under the compass does not say it again at the same time');
}
await sample(true);
await page.keyboard.down('KeyW');
await sleep(3200);
await page.keyboard.up('KeyW');
await sleep(1200);
{
  const f = await frames();
  const zone = await page.evaluate(() => window.game.game.world.areaAt(window.game.game.player.position)?.id);
  check(zone === 'compound', `back in through the gate (${zone})`);
  check(!f.some((x) => x.place === 'The Academy'), 'the Academy, named a minute ago, is not named again');
}

console.log('\nthe pass road and the outskirts are named on arrival');
for (const [spawn, label] of [['tarn', 'The pass road'], ['busstop', 'The outskirts']]) {
  await page.evaluate((s) => window.game.teleport(s), spawn);
  const ok = await page.waitForFunction((l) => document.querySelector('.place-title .en')?.textContent === l, label, { timeout: 30000 }).then(() => true, () => false);
  check(ok, `at the ${spawn}: "${label}"`);
}
// The bus stop is a smaller place inside the outskirts: its caption waits
// under the compass until the stage's name has gone, so the two never stack.
await sample(true);
await page.waitForFunction(() => !document.querySelector('.place-title'), null, { timeout: 10000 }).catch(() => {});
await sleep(900);
await sample(false);
{
  const f = await frames();
  const both = f.filter((x) => x.place && x.zone);
  check(both.length === 0, `no frame shows a stage's name and a caption together (${both.length})`);
  const after = f.filter((x) => !x.place).map((x) => x.zone).find(Boolean);
  check(after === 'Bus stop', `once the name has gone, the caption says where in it (${after ?? 'nothing'})`);
}

console.log('\na cutscene gives the HUD back one edge at a time');
await page.evaluate(() => { window.game.teleport('courtyard'); });
await sleep(1500);
await sample(true);
await page.evaluate(() => window.game.cutscene('max-echo'));
await page.waitForFunction(() => window.game.state() === 'cinematic', null, { timeout: 5000 });
await page.waitForFunction(() => window.game.state() !== 'cinematic', null, { timeout: 15000 });
await sleep(1200);
await sample(false);
{
  const f = await frames();
  const back = f.findIndex((x, i) => i > 0 && f[i - 1].vitals === null && x.vitals !== null);
  const after = f.slice(back);
  const first = after[0]?.vitals ?? 1;
  const full = after.findIndex((x) => x.vitals === 1);
  check(back >= 0 && first < 0.5, `the vitals come back faded in, not at once (opacity ${first.toFixed(2)} on their first frame)`);
  check(full > 0 && (after[full].t - after[0].t) < 1200, `and are whole within ${full > 0 ? ((after[full].t - after[0].t) / 1000).toFixed(2) : '?'} s`);
}

console.log('\na jump in the top-down view lifts the body on the page; the yard holds still');
await page.evaluate(() => { const g = window.game; g.teleport('courtyard'); g.camera('top'); });
await sleep(1500);
await page.evaluate(() => { const p = window.game.game.player.position; window.__anchor = [p.x + 3, p.y, p.z + 2]; });
await sample(true);
await page.keyboard.press('Space');
await sleep(1600);
await sample(false);
await page.evaluate(() => { window.__anchor = null; });
{
  const f = (await frames()).map((x) => x.screen).filter(Boolean);
  const feet0 = f[0].feet;
  const rise = Math.max(...f.map((s) => s.feet - feet0));
  const groundDrift = Math.max(...f.map((s) => Math.abs(s.ground - f[0].ground)));
  const bodyRise = Math.max(...f.map((s) => f[0].body - s.body));
  check(rise > 0.5, `Space jumps (${rise.toFixed(2)} m)`);
  check(bodyRise > 20, `the body rises ${bodyRise.toFixed(0)} px on the page`);
  check(groundDrift < 3, `the ground beside it moves ${groundDrift.toFixed(1)} px through the jump and the landing`);
}

console.log('\nthe yard dummy\'s frame-data card stands clear of the player');
// Round the dummy with real keys, from its east side to its west: every
// frame, the card must cover none of the player's feet, middle or head.
await page.evaluate(() => { const g = window.game; g.teleport([-14.6, 0, 6.8]); g.camera('top'); });
await sleep(1200);
const watchCard = (ms) => page.evaluate((ms) => new Promise((done) => {
  const out = [], t0 = performance.now();
  const tick = () => {
    const g = window.game.game, cam = g.renderer.camera, el = document.querySelector('.frame-card');
    if (el) {
      const r = el.getBoundingClientRect(), p = g.player.position;
      const pt = (up) => { const v = p.clone().setY(p.y + up).project(cam); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; };
      out.push({ side: el.classList.contains('left') ? 'left' : 'right', card: [r.left, r.top, r.right, r.bottom], body: [pt(0.1), pt(0.9), pt(1.7)] });
    }
    if (performance.now() - t0 < ms) requestAnimationFrame(tick); else done(out);
  };
  requestAnimationFrame(tick);
}), ms);
const round = watchCard(4200);
for (const [key, ms] of [['KeyS', 700], ['KeyA', 1900], ['KeyW', 700]]) { await page.keyboard.down(key); await sleep(ms); await page.keyboard.up(key); }
{
  const f = await round;
  const inside = (c, [x, y]) => x > c[0] - 4 && x < c[2] + 4 && y > c[1] - 4 && y < c[3] + 4;
  const covered = f.filter((x) => x.body.some((b) => inside(x.card, b)));
  check(f.length > 60, `the card shows all the way round (${f.length} frames)`);
  check(covered.length === 0, `it covers the player on ${covered.length} frames`);
  check(f[0]?.side === 'left' && f.at(-1)?.side === 'right', `it stands west of the dummy while the player is east, and east once they are west (${f[0]?.side} to ${f.at(-1)?.side})`);
}

console.log('\nquitting to the title turns the page');
await sample(true);
await page.keyboard.press('Escape');
await sleep(300);
await page.getByRole('button', { name: 'Quit to title' }).click();
await sleep(1600);
await sample(false);
{
  const f = await frames();
  const closing = f.filter((x) => x.curtain === 'closing');
  check(closing.length > 0 && closing.every((x) => x.state === 'paused'), `the page covers the game before it changes (${closing.length} frames, all still in the pause menu)`);
  const swap = f.findIndex((x) => x.state === 'title');
  check(swap >= 0 && f[swap].curtain === 'closed', `the title arrives under the covered page (${f[swap]?.curtain})`);
  check(f.some((x) => x.state === 'title' && x.curtain === 'opening'), 'and the page lifts off it');
  check(f.at(-1).curtain === null, 'then the page is gone');
}

console.log('\ngoing down and back to the yard turns the page');
await page.waitForFunction(() => document.activeElement?.textContent === 'Begin', null, { timeout: 10000 });
await page.keyboard.press('Enter');
await sleep(400);
await page.getByRole('button', { name: 'Skip tutorial' }).click();
await sleep(2500);
await page.evaluate(() => { const g = window.game; g.god(false); g.teleport('hall'); g.game.combat.hurtPlayer(9999); });
await page.waitForFunction(() => window.game.state() === 'defeat', null, { timeout: 5000 });
await sleep(400);
await sample(true);
await page.getByRole('button', { name: 'Back to the yard' }).click();
await sleep(1600);
await sample(false);
{
  const f = await frames();
  const swap = f.findIndex((x) => x.state === 'explore');
  check(f.some((x) => x.curtain === 'closing' && x.state === 'defeat'), 'the page covers the defeat screen first');
  check(swap >= 0 && f[swap].curtain === 'closed', `the yard comes up under the covered page (${f[swap]?.curtain})`);
  const at = await page.evaluate(() => window.game.game.world.zoneAt(window.game.game.player.position)?.id);
  check(at === 'ring' || at === 'courtyard', `back in the yard (${at})`);
  check(!f.some((x) => x.arriving), 'with no glide from the title: it was not on the title');
}

check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
await browser.close();
stop();
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
process.exit(failures.length ? 1 : 0);

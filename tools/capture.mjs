#!/usr/bin/env node
// Capture harness for the gauntlet critics. Drives the built game through the
// `?debug` hooks to fixed scenarios and saves screenshots and short frame
// sequences per piece. Usage:
//   node tools/capture.mjs [url] [--out captures] [--only hands,district] [--url http://...] [--port 4173] [--gpu]
// Pieces: ui, hud, hands, variants, sign, poses, third-person, views, compound, vfx, style, encounters, fight, expand, roles, workshop, tutorial, drill, electro, perf.
// Without a URL it serves dist/ itself (run `npm run build` first).
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveTarget } from './lib/target.mjs';

const { url, args, stop } = await resolveTarget();

const out = args.out ?? 'captures';
const only = args.only ? new Set(args.only.split(',')) : null;
const TECHS = ['recoil', 'shift', 'rime', 'blink', 'echo', 'heat', 'tension', 'electro', 'friction', 'dark', 'fuel'];
const MODAL_SIZES = [[1280, 720], [1920, 1080]];
const HUD_SIZES = [[1280, 720], [1920, 1080], [2000, 1000], [2560, 1440]];
mkdirSync(out, { recursive: true });


// --gpu runs the installed Chrome on the real GPU (Metal), which is many times
// faster than SwiftShader and matches what a player sees.
const browser = args.gpu === 'true'
  ? await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] })
  : await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|WebGL|GPU stall|Automatic fallback/.test(m.text())) errors.push(`console: ${m.text()}`); });

const report = { url, shots: [], failures: [], errors };
const shot = async (piece, name) => {
  const dir = join(out, piece);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}.png`);
  await page.screenshot({ path: file, timeout: 120000, animations: 'disabled' });
  report.shots.push({ piece, name, file });
  process.stdout.write(`  ${piece}/${name}\n`);
};
const api = (fn, ...a) => page.evaluate(([f, ...rest]) => { const g = window.game; return new Function('g', 'a', `return (${f})(g, ...a)`)(g, rest); }, [fn.toString(), ...a]);
const step = (frames, dt = 1 / 60) => api((g, n, d) => g.step(n, d), frames, dt);
const settle = (ms) => page.waitForTimeout(ms);

const ready = async () => { await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 }); await api((g) => g.loop(false)); await step(4); };
await page.goto(`${url}?debug`);
await ready();
const run = (piece) => !only || only.has(piece);

if (run('ui')) {
  await shot('ui', 'title');
  for (const [w, h] of MODAL_SIZES) {
    await page.setViewportSize({ width: w, height: h });
    await settle(200);
    await page.keyboard.press('Enter');
    await step(3);
    await settle(200);
    await shot('ui', `technique-select-${w}x${h}`);
    await checkFit(`technique-select-${w}x${h}`, '.select');
    await page.reload();
    await ready();
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function checkFit(name, selector) {
  const r = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return { missing: true };
    const b = el.getBoundingClientRect();
    const over = [...el.querySelectorAll('*')].some((c) => { const r = c.getBoundingClientRect(); return r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1; });
    return { w: b.width, h: b.height, vw: innerWidth, vh: innerHeight, over, docScroll: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight };
  }, selector);
  if (r.missing || r.over || r.docScroll || r.w > r.vw + 1 || r.h > r.vh + 1) report.failures.push({ check: 'modal-fit', name, detail: r });
}

// The HUD must sit fully on screen at every window size (issue #35): the
// top-left column keeps the same margin on both edges as the other corners,
// nothing leaves the viewport, and no HUD block overlaps another.
async function checkHud(name) {
  const r = await page.evaluate(() => {
    const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
    const blocks = Object.fromEntries(['.top-left', '.top-center', '.objective', '.vitals', '.abilities'].map((s) => [s, rect(s)]).filter(([, b]) => b));
    const w = innerWidth, h = innerHeight;
    const out = [];
    for (const [sel, b] of Object.entries(blocks)) if (b.left < 0 || b.top < 0 || b.right > w || b.bottom > h) out.push(`${sel} leaves the viewport`);
    const tl = document.querySelector('.top-left');
    const strayed = [...(tl ? tl.querySelectorAll('*') : [])].find((c) => { const b = c.getBoundingClientRect(); return b.width && (b.left < 0 || b.right > w || b.top < 0); });
    if (strayed) out.push(`.top-left child ${strayed.className || strayed.tagName} leaves the viewport`);
    const pad = blocks['.top-left']?.left ?? 0;
    const margins = { 'top-left top': blocks['.top-left']?.top, 'vitals left': blocks['.vitals']?.left, 'vitals bottom': blocks['.vitals'] && h - blocks['.vitals'].bottom, 'abilities right': blocks['.abilities'] && w - blocks['.abilities'].right, 'abilities bottom': blocks['.abilities'] && h - blocks['.abilities'].bottom, 'objective right': blocks['.objective'] && w - blocks['.objective'].right, 'objective top': blocks['.objective']?.top };
    for (const [k, v] of Object.entries(margins)) if (v !== undefined && Math.abs(v - pad) > 1.5) out.push(`${k} margin ${v.toFixed(1)}px differs from the ${pad.toFixed(1)}px corner margin`);
    const names = Object.keys(blocks);
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      const a = blocks[names[i]], b = blocks[names[j]];
      if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) out.push(`${names[i]} overlaps ${names[j]}`);
    }
    return { problems: out, blocks, w, h };
  });
  if (!r.blocks['.top-left'] || !r.blocks['.top-center']) r.problems.push('top-left column or compass missing');
  if (r.problems.length) report.failures.push({ check: 'hud-layout', name, detail: r.problems });
}

async function startRun(tech, opts = {}) {
  await api((g, t, o) => { g.technique(t); g.game.startRun({ skipTutorial: !o.tutorial }); g.loop(false); }, tech, opts);
  await step(12);
}

if (run('hud')) {
  for (const tutorial of [false, true]) {
    await startRun('recoil', { tutorial });
    await api((g) => { g.teleport('courtyard'); g.camera('top'); g.look(0, 0); });
    for (const [w, h] of HUD_SIZES) {
      await page.setViewportSize({ width: w, height: h });
      await settle(150);
      await step(30);
      await shot('hud', `${tutorial ? 'tutorial' : 'explore'}-${w}x${h}`);
      await checkHud(`${tutorial ? 'tutorial' : 'explore'}-${w}x${h}`);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
  }
}

if (run('hands')) {
  for (const t of TECHS) {
    await startRun(t);
    await api((g) => { g.teleport('ring'); g.camera('first'); g.look(0.4, -0.05); });
    await step(20);
    await shot('hands', `${t}-idle`);
    await api((g) => g.cast('primary'));
    for (const f of [3, 8, 14, 20, 30]) { await step(f === 3 ? 3 : 6); await shot('hands', `${t}-primary-f${f}`); }
    await step(40);
    await api((g) => g.hold('secondary', true));
    await api((g) => g.cast('secondary'));
    for (const f of [6, 16]) { await step(f === 6 ? 6 : 10); await shot('hands', `${t}-secondary-f${f}`); }
    await api((g) => g.hold('secondary', false));
    await step(10);
  }
}

// Trained activation shortens the sign (short), then drops it (none). Each
// variant must still read as its gesture. `primed` is the cast after a full
// sign: the flick, with the hands coming out of the primed stance.
if (run('variants')) {
  await startRun('recoil');
  await api((g) => { g.teleport('ring'); g.camera('first'); g.look(0.4, -0.05); });
  const setActivation = (a) => api((g, v) => { const m = g.game.mastery; m.stats.value = { ...m.stats.value, recoil: { ...m.stats.value.recoil, activation: v } }; }, a);
  for (const [name, act, primed] of [['short', 0.5, false], ['none', 0.9, false], ['primed', 0.9, true]]) {
    await setActivation(act);
    if (primed) { await api((g) => g.hold('fullsign', true)); await step(1); await api((g) => g.hold('fullsign', false)); await step(110); }
    await step(20);
    await api((g) => g.cast('primary'));
    for (const f of [3, 8, 14, 24]) { await step(f === 3 ? 3 : f === 24 ? 10 : 6); await shot('variants', `recoil-${name}-f${f}`); }
    await step(40);
  }
  await setActivation(0);
}

// The full sign (Alt) per Technique, first person, at its beats: the
// anticipation, the seal, the hold, the release and the primed stance.
if (run('sign')) {
  for (const t of TECHS) {
    await startRun(t);
    await api((g) => { g.teleport('ring'); g.camera('first'); g.look(0.4, -0.05); });
    await step(20);
    await api((g) => g.hold('fullsign', true));
    await step(1);
    await api((g) => g.hold('fullsign', false));
    let at = 1;
    for (const [name, f] of [['anticipation', 18], ['seal', 36], ['hold', 60], ['release', 74], ['stance', 100]]) { await step(f - at); at = f; await shot('sign', `${t}-${name}`); }
  }
}

// One frame per authored hand pose, held on both hands, for judging the rig.
if (run('poses')) {
  await startRun('rime');
  await api((g) => { g.teleport('ring'); g.camera('first'); g.look(0.4, -0.05); });
  for (const p of ['rest', 'restLow', 'sprint', 'bracePalm', 'braceWide', 'chamber', 'punch', 'palmDown', 'slamUp', 'slamDown', 'clawReady', 'clawReach', 'point', 'pointFar', 'cupEyes', 'cupFlinch', 'shieldEyes', 'palmSurface', 'palmPress', 'snapReady', 'snapped', 'quietSpread', 'guard', 'raiseHigh', 'crossChest', 'flat', 'landCatch']) {
    await api((g, n) => g.pose(n), p);
    await step(45);
    await shot('poses', p);
  }
  // Side and top views of the poses where finger and palm contact matters.
  for (const p of ['punch', 'chamber', 'clawReady', 'snapped', 'point', 'rest']) {
    await api((g, n) => g.pose(n), p);
    for (const [name, yaw, pitch] of [['side', 1.2, 0.15], ['top', 0, 1.25], ['inner', -1.1, 0.3]]) {
      await api((g, y, pt) => g.handsView(y, pt), yaw, pitch);
      await step(45);
      await shot('poses', `${p}-${name}`);
    }
  }
  await api((g) => { g.handsView(0, 0); g.pose(null); });
}

if (run('third-person')) {
  await startRun('recoil');
  await api((g) => { g.teleport('courtyard'); g.camera('third'); g.look(0, -0.15); });
  await step(30);
  await shot('third-person', 'idle');
  await api((g) => { g.hold('forward', true); });
  for (const f of [10, 20, 30]) { await step(10); await shot('third-person', `walk-f${f}`); }
  await api((g) => { g.hold('sprint', true); });
  for (const f of [10, 20, 30]) { await step(10); await shot('third-person', `run-f${f}`); }
  await api((g) => { g.hold('forward', false); g.hold('sprint', false); });
  await step(30);
  await api((g) => g.cast('primary'));
  for (const f of [8, 16, 24]) { await step(8); await shot('third-person', `cast-f${f}`); }
}

// Each camera view in each part of the compound: the frames the style is
// judged on. Every view must read as the same drawing.
const PLACES = [['hall', 'hall', Math.PI, -0.05], ['courtyard', 'courtyard', 0, -0.1], ['ring', 'ring', 0.5, -0.1], ['roof', 'roof', Math.PI / 2, -0.2], ['store', 'store', -Math.PI / 2, -0.15], ['gate', 'gate', Math.PI, -0.1], ['pond', 'pond', 2.3, -0.2]];
if (run('views')) {
  await startRun('recoil');
  for (const view of ['top', 'third', 'first']) {
    for (const [name, where, yaw, pitch] of PLACES) {
      await api((g, v, w, y, p) => { g.teleport(w); g.camera(v); g.look(y, p); }, view, where, yaw, pitch);
      await step(30);
      await shot('views', `${view}-${name}`);
    }
  }
}

if (run('compound')) {
  await startRun('recoil');
  const vistas = [['hall-from-yard', 'courtyard', 0, -0.08], ['hall-inside', 'hall', Math.PI, -0.05], ['ring', 'ring', 2.6, -0.1], ['stairs', 'stairs', 0, -0.05], ['roof-west', 'roof', Math.PI / 2, -0.2], ['roof-east', 'roof', -Math.PI / 2, -0.15], ['bridge', 'store', Math.PI / 2, -0.2], ['wall-walk', 'gate', -Math.PI / 2, -0.1], ['gate', 'gate', Math.PI, -0.05], ['pond', 'pond', 2.3, -0.2]];
  for (const [name, where, yaw, pitch] of vistas) {
    await api((g, w, y, p) => { g.teleport(w); g.camera('first'); g.look(y, p); }, where, yaw, pitch);
    await step(24);
    await shot('compound', name);
  }
  await api((g) => { g.teleport('courtyard'); g.camera('top'); });
  await step(30);
  await shot('compound', 'courtyard-top');
  await api((g) => { g.teleport('hall'); g.camera('top'); });
  await step(60);
  await shot('compound', 'hall-top-cutaway');
}

if (run('vfx')) {
  for (const t of TECHS) {
    await startRun(t);
    await api((g) => { g.teleport('ring'); g.camera('third'); g.look(0, -0.15); });
    await step(30);
    await api((g) => g.cast('primary'));
    for (const f of [12, 20, 32]) { await step(f === 12 ? 12 : 8); await shot('vfx', `${t}-primary-f${f}`); }
    await step(40);
    await api((g) => g.cast('secondary'));
    await step(18);
    await shot('vfx', `${t}-secondary-f18`);
    await step(40);
    await api((g) => { g.game.techniques.charge = 1; g.game.techniques.beginMax(); });
    for (const f of [15, 45, 70, 95, 120]) { await step(f === 15 ? 15 : 25, 1 / 60); await shot('vfx', `${t}-max-f${f}`); }
    await api((g) => g.game.cutscenes.skip());
    await step(20);
  }
}

// The look, at 1920x1080, from every camera: the courtyard and the hall, a
// fight, each Technique's casts at a dummy, and every Maximum Output at its
// beats (the sign, the card, the impact frame, the blow, the aftermath and the
// cut back to the view it started from). Before/after frames for a restyle.
// --techs recoil,ancient and --views top narrow it; --scenes false skips the
// places and the fight.
const VIEWS = (args.views ?? 'top,third,first').split(',');
const STYLE_TECHS = (args.techs ?? [...TECHS, 'ancient', 'kuroda'].join(',')).split(',');
if (run('style')) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await settle(200);
  await startRun('recoil');
  const face = (view, yaw, pitch) => api((g, v, y, p) => {
    g.camera(v); g.look(y, p);
    // Top-down aims with the cursor: put it up the screen, at what the camera faces.
    g.game.input.mouse.x = 0; g.game.input.mouse.y = 0.3;
  }, view, yaw, pitch);
  for (const [name, where, yaw, pitch] of args.scenes === 'false' ? [] : [['courtyard', 'courtyard', 0, -0.1], ['hall', 'hall', Math.PI, -0.05], ['pond', 'pond', 2.3, -0.2]]) {
    for (const view of VIEWS) {
      await api((g, w) => g.teleport(w), where);
      await face(view, yaw, pitch);
      // Long enough for a roof over the player to fade out from the top-down camera.
      await step(90);
      await shot('style', `${name}-${view}`);
    }
  }
  if (args.scenes !== 'false') await api((g) => { g.god(true); g.encounter('sparring'); });
  await step(60);
  for (const view of args.scenes === 'false' ? [] : VIEWS) {
    await api((g, v) => { const e = g.game.encounters.enemies[0]; const p = g.game.player.position; if (e) g.look(Math.atan2(-(e.position.x - p.x), -(e.position.z - p.z)), -0.08); g.camera(v); }, view);
    await step(50);
    await shot('style', `fight-${view}`);
    await api((g) => g.cast('primary'));
    await step(14);
    await shot('style', `fight-${view}-cast`);
    await step(30);
  }
  await api((g) => { g.god(false); g.game.encounters.reset(); });
  for (const t of TECHS.filter((x) => STYLE_TECHS.includes(x))) {
    for (const view of VIEWS) {
      await startRun(t);
      await api((g) => {
        const game = g.game, V = game.player.position.constructor;
        g.teleport([-8, 0, 12]);
        const e = game.encounters.spawn('dummy', new V(-8, 0, 6.5));
        e.yaw = 0; e.frozen = 1e6;
      });
      await face(view, 0, -0.06);
      await step(30);
      await api((g) => g.cast('primary'));
      for (const f of [8, 16]) { await step(8); await shot('style', `${t}-${view}-primary-f${f}`); }
      await step(50);
      await api((g) => g.hold('secondary', true));
      await api((g) => g.cast('secondary'));
      for (const f of [10, 22]) { await step(f === 10 ? 10 : 12); await shot('style', `${t}-${view}-secondary-f${f}`); }
      await api((g) => g.hold('secondary', false));
      await step(50);
      // A Technique without a Maximum Output (Friction) has no cutscene to play.
      if ((await api((g) => g.cutscenes().ids)).includes(`max-${t}`)) await playMax(`${t}-${view}-max`, (g, id) => g.cutscene(id), `max-${t}`);
    }
  }
  for (const [enc, id] of [['ancient', 'boss-ancient'], ['kuroda', 'boss-kuroda']].filter(([e]) => STYLE_TECHS.includes(e))) {
    await startRun('recoil');
    await api((g, e) => { g.god(false); g.teleport([-8, 0, 12]); g.camera('top'); g.encounter(e); }, enc);
    await step(20);
    await playMax(`${enc}-ultimate`, (g) => { const b = g.game.encounters.enemies.find((e) => e.isBoss); g.game.encounters.bossUltimate(b); }, id);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

// One Maximum Output frame by frame, shot at its beats.
async function playMax(label, start, id) {
  const d = (await api((g) => g.cutscenes())).defs[id];
  await api(start, id);
  const want = [['sign', 0.45], ['title', 0.75], ['wind', d.beat - 0.15], ['impact-frame', d.beat], ['impact', d.beat + 0.08], ['bloom', d.beat + 0.4], ['after', d.total - 0.3]];
  for (let n = 0; n < 600; n++) {
    const v = await api((g) => { const tl = g.game.cutscenes.timeline; return { t: tl?.t ?? null, active: g.game.cutscenes.active }; });
    if (!v.active) break;
    while (want.length && v.t >= want[0][1]) { const [name] = want.shift(); await shot('style', `${label}-${name}`); }
    await step(1);
  }
  await step(40);
  await shot('style', `${label}-back`);
}

if (run('encounters')) {
  for (const id of ['sparring', 'kuroda', 'ancient', 'dummy-room']) {
    await startRun('recoil');
    await api((g) => g.god(true));
    await api((g, i) => { g.encounter(i); g.camera('top'); }, id);
    await step(60);
    await shot('encounters', `${id}-top-f60`);
    await api((g) => g.camera('third'));
    await step(90);
    await shot('encounters', `${id}-f150`);
    if (id === 'ancient') {
      await api((g) => { const boss = g.game.encounters.enemies.find((e) => e.isBoss); if (boss) g.game.encounters.bossUltimate(boss); });
      for (const f of [20, 50, 80]) { await step(f === 20 ? 20 : 30); await shot('encounters', `ancient-ultimate-f${f}`); }
      await api((g) => g.game.cutscenes.skip());
    }
    await api((g) => g.god(false));
  }
}

// Every enemy role in one line-up, held still: from the top-down camera the
// game is played in, over the shoulder, and a close portrait of each, so the
// costumes and silhouettes can be judged side by side.
const ROLES = ['thug', 'bruiser', 'runner', 'husk', 'dummy', 'kuroda', 'ancient'];
if (run('roles')) {
  await startRun('recoil');
  await api((g, roles) => {
    const game = g.game, V = game.player.position.constructor;
    g.teleport([0, 0, 7]);
    roles.forEach((k, i) => { const e = game.encounters.spawn(k, new V((i - (roles.length - 1) / 2) * 2.6, 0, 4.4)); e.frozen = 1e6; e.field = null; });
    g.camera('top');
  }, ROLES);
  await step(40);
  await shot('roles', 'lineup-top');
  await api((g) => { g.camera('third'); g.look(0, -0.08); });
  await step(40);
  await shot('roles', 'lineup-shoulder');
  for (let i = 0; i < ROLES.length; i++) {
    await api((g, n, x) => {
      const game = g.game, V = game.player.position.constructor;
      // Alone in the frame, from the front three-quarter: along the way it faces, turned 25 degrees.
      game.encounters.enemies.forEach((o, j) => { o.avatar.root.visible = j === n; });
      g.teleport([0, 0, 15]);
      const e = game.encounters.enemies[n], h = e.height, a = Math.atan2(-(0 - x), -(15 - 4.4)) + 0.45;
      const from = new V(x - Math.sin(a) * 3.2, h * 0.95, 4.4 - Math.cos(a) * 3.2), look = new V(x, h * 0.55, 4.4);
      game.cam.play({ duration: 1e6, position: (_t, out) => out.copy(from), lookAt: (_t, out) => out.copy(look), fov: () => 40 });
    }, i, (i - (ROLES.length - 1) / 2) * 2.6);
    await step(20);
    await shot('roles', `portrait-${ROLES[i]}`);
  }
  await api((g) => { g.game.cam.skipRequested = true; g.game.encounters.reset(); });
  await step(2);
}

if (run('workshop')) {
  await startRun('recoil');
  for (const [w, h] of MODAL_SIZES) {
    await page.setViewportSize({ width: w, height: h });
    await api((g) => g.workshop(true));
    await settle(300);
    await shot('workshop', `book-${w}x${h}`);
    await checkFit(`workshop-book-${w}x${h}`, '.sheet');
    await page.locator('.ws-book .bk.new').click();
    await settle(150);
    await shot('workshop', `add-term-${w}x${h}`);
    await checkFit(`workshop-add-term-${w}x${h}`, '.sheet');
    for (const [param, value] of [['Body', 'with both hands'], ['Direction', 'only from the front'], ['Range', 'within a few steps'], ['Trigger', 'only while standing still'], ['Duration', 'while held']]) {
      await page.getByRole('button', { name: '+ add a term' }).click();
      await page.locator('.opt', { hasText: param }).click();
      await settle(120);
      await shot('workshop', `pick-${param.toLowerCase()}-${w}x${h}`);
      await checkFit(`workshop-pick-${param.toLowerCase()}-${w}x${h}`, '.sheet');
      await page.locator('.opt', { hasText: value }).click();
    }
    await page.locator('.ws-sentence .ph', { hasText: 'releases stored energy' }).click();
    await settle(120);
    await shot('workshop', `pick-grant-${w}x${h}`);
    await checkFit(`workshop-pick-grant-${w}x${h}`, '.sheet');
    await page.locator('.btn.primary', { hasText: 'Inscribe' }).click();
    await settle(200);
    await shot('workshop', `confirm-${w}x${h}`);
    await checkFit(`workshop-confirm-${w}x${h}`, '.confirm .box');
    await page.locator('.btn', { hasText: 'Not yet' }).click();
    await page.locator('.btn', { hasText: 'Discard draft' }).click();
    await api((g) => g.workshop(false));
    await settle(100);
  }
  for (const [w, h] of MODAL_SIZES) {
    await page.setViewportSize({ width: w, height: h });
    for (const tab of ['menu', 'settings', 'codex', 'map']) {
      await page.evaluate((t) => { const ev = new KeyboardEvent('keydown', { code: 'Escape' }); window.dispatchEvent(ev); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape' })); }, tab);
      await step(2);
      await page.evaluate((t) => { const b = [...document.querySelectorAll('.tabs button')].find((x) => x.textContent.trim() === t); b?.click(); }, tab);
      await settle(150);
      await shot('ui', `pause-${tab}-${w}x${h}`);
      await checkFit(`pause-${tab}-${w}x${h}`, '.sheet');
      await page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape' })); });
      await step(2);
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

if (run('tutorial')) {
  await startRun('recoil', { tutorial: true });
  await step(30);
  await shot('tutorial', 'step-move');
  for (const s of ['camera', 'recoil.absorb', 'recoil.release', 'sign', 'aura', 'clash', 'pact', 'max']) {
    await api((g, st) => g.tutorialStep(st), s);
    await step(20);
    await shot('tutorial', `step-${s}`);
  }
}

if (run('drill')) {
  await startRun('recoil');
  await api((g) => { g.teleport([-20, 0, 10]); g.camera('third'); g.look(0, 0.2); g.drill('recoil-crane'); });
  for (const f of [60, 150]) { await step(f === 60 ? 60 : 90); await shot('drill', `recoil-crane-f${f}`); }
  await api((g) => g.quitDrill());
  await startRun('electro');
  await api((g) => { const p = g.game.world.pond.center; g.teleport([p.x, 0, p.z - 8]); g.camera('third'); g.look(Math.PI, -0.2); g.drill('electro-wet-stone'); });
  for (const f of [60, 150]) { await step(f === 60 ? 60 : 90); await shot('drill', `electro-wet-stone-f${f}`); }
  await api((g) => g.quitDrill());
}

// Electro in the sandbox (issue #19), from the top-down camera and over the
// shoulder: a discharge into the koi pond with two bodies standing in it,
// through an iron pot to a body beyond, and the pot left holding the charge.
// `npm run check:electro` proves the rules; this is for the critic's eye.
if (run('electro')) {
  for (const view of ['top', 'third']) {
    const scene = async (name, setup, at, pitch) => {
      await startRun('electro');
      await api((g, v, src) => {
        const G = g.game, V = G.player.position.constructor;
        g.quitDrill(); g.god(true); g.camera(v);
        new Function('g', 'G', 'V', `(${src})(g, G, V)`)(g, G, V);
        G.techniques.resource = 100;
        for (const e of G.encounters.enemies) { e.attackCd = 1e9; e.castCd = 1e9; e.locked = 1e9; }
      }, view, setup.toString());
      await api((g, at, pitch) => {
        const G = g.game, V = G.player.position.constructor, p = G.player.position;
        g.look(Math.atan2(-(at[0] - p.x), -(at[2] - p.z)), pitch);
        for (let i = 0; i < 2; i++) { const n = new V(...at).project(G.renderer.camera); G.input.mouse.x = n.x; G.input.mouse.y = n.y; g.step(30); }
        G.techniques.cast('secondary', true);
      }, at, pitch);
      let prev = 0;
      for (const f of [16, 20, 26, 34]) { await step(f - prev); prev = f; await shot('electro', `${name}-${view}-f${f}`); }
      await api((g) => { for (const p of window.__electroProps ?? []) g.game.props.remove(p); window.__electroProps = []; });
    };
    await scene('pond', (g, G, V) => {
      const p = G.world.pond;
      g.teleport([p.center.x, 0.25, p.center.z + 3.4]);
      G.encounters.spawn('thug', new V(p.center.x + 0.9, -0.9, p.center.z - 0.7));
      G.encounters.spawn('thug', new V(p.center.x - 1.3, -0.9, p.center.z + 0.9));
    }, [11, -0.15, 13.1], -0.95);
    await scene('pot', (g, G, V) => {
      g.teleport([0, 0, 7]);
      (window.__electroProps ??= []).push(G.props.spawn('pot', new V(0, 0, 5.4)));
      G.encounters.spawn('thug', new V(0.4, 0, 3.6));
    }, [0, 0.4, 5.4], -0.25);
    await scene('touch', (g, G, V) => { g.teleport([0, 0, 7]); G.encounters.spawn('thug', new V(0.45, 0, 5.85)); }, [0.45, 1, 5.85], -0.12);
  }
  await api((g) => g.quitDrill());
  await startRun('friction');
  await api((g) => { g.teleport([-11.4, 0.3, -7.4]); g.camera('top'); g.drill('friction-suriashi'); });
  for (const f of [70, 130]) { await step(f === 70 ? 70 : 60); await shot('drill', `friction-suriashi-f${f}`); }
}

// Dark Dimension in the sandbox (issue #21), top-down and over the shoulder:
// a crate pitched out of the storehouse door in the Kaeshi drill, sealed in
// the air, and let out again up its own heading from the straw figure.
// `npm run check:dark` proves the rules; this is for the critic's eye.
if (run('dark')) {
  for (const view of ['top', 'third']) {
    await startRun('dark');
    await api((g, v) => { g.god(true); g.teleport([12.6, 0, -0.6]); g.camera(v); g.look(-2.4, -0.15); g.game.drills.progress['dark-kaeshi'] = 1; g.drill('dark-kaeshi'); g.step(2); g.game.input.inject('interact', true); g.step(1); g.game.input.inject('interact', false); }, view);
    // Wait for the pitch, then seal it near the top of its arc.
    await api((g) => {
      const G = g.game, T = G.techniques;
      for (let i = 0; i < 400; i++) { const v = g.kaeshi(); const p = v.crates.length && G.props.byId(v.crates.at(-1)); if (p && p.body.linvel().y < 2.4 && p.body.linvel().y > 0) break; g.step(1); }
      const p = G.props.byId(g.kaeshi().crates.at(-1));
      const V = G.player.position.constructor;
      const aim = p.mesh.position.clone().addScaledVector(new V(p.body.linvel().x, 0, p.body.linvel().z), 0.25);
      const d = aim.clone().sub(G.player.position);
      g.look(Math.atan2(-d.x, -d.z), -0.05);
      const n = aim.project(G.renderer.camera); G.input.mouse.x = n.x; G.input.mouse.y = n.y; g.step(2);
      T.cast('primary', true);
    });
    for (const f of [8, 14, 20]) { await step(f === 8 ? 8 : 6); await shot('dark', `seal-${view}-f${f}`); }
    await api((g) => {
      const G = g.game, T = G.techniques, V = G.player.position.constructor;
      for (let i = 0; i < 120 && (T.casting || g.dark().gate > 0); i++) g.step(1);
      const k = g.dark().stored.at(-1), fig = g.kaeshi().figure;
      if (!k || !fig) return;
      const f = Math.hypot(k.vel[0], k.vel[2]) || 1;
      const at = new V(fig[0] - (k.vel[0] / f) * 1.8, 0, fig[2] - (k.vel[2] / f) * 1.8);
      const d = at.clone().sub(G.player.position);
      g.look(Math.atan2(-d.x, -d.z), -0.3);
      const n = at.project(G.renderer.camera); G.input.mouse.x = n.x; G.input.mouse.y = n.y; g.step(2);
      T.cast('secondary', true);
    });
    for (const f of [16, 24, 32, 40]) { await step(f === 16 ? 16 : 8); await shot('dark', `summon-${view}-f${f}`); }
    await api((g) => g.quitDrill());
  }
}

// Fuel (issue #20): a trail laid from the hall's east lantern out to two
// thugs, then a dense charge at the lantern's foot; the flame climbs out of
// the lantern and runs the trail to them. Top-down and over the shoulder,
// and Dōkasen's posts set out. `npm run check:fuel` proves the rules.
if (run('fuel')) {
  for (const view of ['top', 'third']) {
    await startRun('fuel');
    await api((g, v) => {
      const G = g.game, V = G.player.position.constructor;
      g.quitDrill(); g.god(true); g.camera(v); g.teleport([5.3, 0, -0.9]);
      for (const at of [[10.6, 0, 4.4], [11.4, 0, 3.4]]) { const e = G.encounters.spawn('thug', new V(...at)); e.attackCd = 1e9; e.castCd = 1e9; e.locked = 1e9; }
      G.techniques.resource = 100;
    }, view);
    // Aim the cast at a point: under the cursor top-down, along the look over the shoulder.
    const castAt = (slot, at) => api((g, slot, at) => {
      const G = g.game, V = G.player.position.constructor, p = G.player.eye();
      g.look(Math.atan2(-(at[0] - p.x), -(at[2] - p.z)), Math.atan2(at[1] - p.y, Math.hypot(at[0] - p.x, at[2] - p.z)));
      for (let i = 0; i < 3; i++) { const n = new V(...at).project(G.renderer.camera); G.input.mouse.x = n.x; G.input.mouse.y = n.y; g.step(10); }
      G.techniques.cast(slot, true);
    }, slot, at);
    await castAt('primary', [11, 0, 4]);
    await step(40);
    await shot('fuel', `trail-${view}`);
    await api((g) => { g.teleport([7.6, 0, -2.8]); g.step(10); });
    await castAt('art1', [5.0, 0, -1.4]);
    let prev = 0;
    for (const f of [20, 32, 46, 62]) { await step(f - prev); prev = f; await shot('fuel', `fuse-${view}-f${f}`); }
  }
  await startRun('fuel');
  await api((g) => { g.teleport([6.6, 0, -1.4]); g.camera('top'); g.drill('fuel-dokasen'); });
  for (const f of [70, 130]) { await step(f === 70 ? 70 : 60); await shot('drill', `fuel-dokasen-f${f}`); }
  await api((g) => g.quitDrill());
}

// Fight direction (issues #10 and #11), from the top-down camera the game is
// played in unless named: each role's telegraph mid wind-up and its blow, the
// Kuroda pour, fuse and ignition (and his three-pool line below half), the
// Master's palm, its echo, her wave and her step away, and the feel of the
// player's own blows: a heavy Recoil strike's held impact frame, a thrown
// body's smear and skid, and the same strike in first person at arm's length.
if (run('fight')) {
  // Steps one frame at a time until `cond` holds; false if it never did.
  const until = (cond, max = 900) => api((g, src, n) => {
    const f = new Function('g', `return (${src})(g)`);
    for (let i = 0; i < n; i++) { if (f(g)) return true; g.step(1); }
    return false;
  }, cond.toString(), max);
  const solo = async (key) => {
    await startRun('recoil');
    await api((g, k) => {
      const G = g.game, V = G.player.position.constructor;
      g.god(true); g.teleport([-8, 0, 8]); g.camera('top'); g.look(0, 0);
      G.encounters.spawn(k, new V(-8, 0, 5.2));
    }, key);
  };
  for (const key of ['thug', 'bruiser', 'runner', 'husk']) {
    await solo(key);
    if (await until((g) => g.game.encounters.enemies.some((e) => e.state === 'windup' && e.committed))) { await step(3); await shot('fight', `${key}-windup`); }
    if (await until((g) => g.game.encounters.enemies.some((e) => e.state === 'strike'))) { await step(2); await shot('fight', `${key}-strike`); }
  }

  await startRun('recoil');
  // In the open yard north of the gate, where the top-down camera sees him and his line.
  await api((g) => { g.god(true); g.encounter('kuroda'); g.camera('top'); const G = g.game; for (const e of G.encounters.enemies) if (!e.isBoss) e.hurt(9999); g.teleport([0, 0, 4]); const k = G.encounters.enemies.find((e) => e.isBoss); k.position.set(1.5, 0, 7.5); });
  const kuroda = '(g) => g.game.encounters.enemies.find((e) => e.def.ai === "kuroda")';
  if (await until(new Function('return ' + `(g) => { const k = (${kuroda})(g); return k && k.state === 'cast' && k.t > 0.8; }`)(), 1200)) await shot('fight', 'kuroda-pour');
  if (await until(new Function('return ' + `(g) => { const k = (${kuroda})(g); return k && k.state === 'recover' && k.t > 0.25; }`)(), 200)) await shot('fight', 'kuroda-fuse');
  await step(12); await shot('fight', 'kuroda-ignite');
  await step(40); await shot('fight', 'kuroda-burnt');
  await api((g) => { const k = g.game.encounters.enemies.find((e) => e.def.ai === 'kuroda'); k.hp = k.maxHp * 0.45; k.castCd = 0; });
  if (await until(new Function('return ' + `(g) => { const k = (${kuroda})(g); return k && k.state === 'cast' && k.t > 1.0; }`)(), 1200)) await shot('fight', 'kuroda-line-pour');
  if (await until(new Function('return ' + `(g) => { const k = (${kuroda})(g); return k && k.state === 'recover' && k.t > 0.3; }`)(), 200)) await shot('fight', 'kuroda-line-fuse');
  await step(30); await shot('fight', 'kuroda-line-burnt');
  await api((g) => g.game.cutscenes.skip?.());

  await startRun('recoil');
  await api((g) => { g.god(true); g.encounter('ancient'); g.camera('top'); });
  const master = '(g) => g.game.encounters.enemies.find((e) => e.def.ai === "ancient")';
  const when = (body) => new Function('return ' + `(g) => { const m = (${master})(g); return !!m && (${body}); }`)();
  if (await until(when("m.state === 'windup' && m.committed"), 1500)) await shot('fight', 'ancient-palm-windup');
  if (await until(when('m.echoes.length > 0 && m.echoes[0].t > 0.35'), 200)) await shot('fight', 'ancient-echo');
  if (await until(when("m.state === 'cast' && m.t > 0.7"), 1500)) await shot('fight', 'ancient-wave-cast');
  await api((g) => { const m = g.game.encounters.enemies.find((e) => e.def.ai === 'ancient'); const p = m.position; g.teleport([p.x + 1.5, p.y, p.z + 2.4]); m.stepCd = 0; m.setState('chase'); m.attackCd = 3; m.castCd = 5; });
  if (await until(when('m.glide > 0.1'), 120)) { await step(16); await shot('fight', 'ancient-step'); }

  for (const view of ['top', 'third', 'first']) {
    await startRun('recoil');
    await api((g, v) => {
      const G = g.game, V = G.player.position.constructor;
      g.god(true); g.teleport([-8, 0, 8]);
      const e = G.encounters.spawn('thug', new V(-8, 0, 6.6));
      e.attackCd = 1e6;
      g.camera(v); g.look(0, v === 'first' ? -0.05 : -0.1);
      G.input.mouse.x = 0; G.input.mouse.y = 0.2;
      G.techniques.resource = 100;
    }, view);
    await step(20);
    await api((g) => g.cast('primary'));
    if (await until((g) => g.game.techniques.current?.fired, 60)) {
      await step(1); await shot('fight', `recoil-heavy-${view}-impact`);
      await step(4); await shot('fight', `recoil-heavy-${view}-f5`);
      await step(10); await shot('fight', `recoil-heavy-${view}-f15`);
      await step(20); await shot('fight', `recoil-heavy-${view}-f35`);
    }
  }
}

// Aura Expansion's beat, top-down, over the shoulder and in first person: mid gather, the
// release frame, the shockwave, the field settling, and the open field a
// second later, with two bodies and a crate close enough to be shoved.
if (run('expand')) {
  for (const view of ['top', 'third', 'first']) {
    await startRun('recoil');
    await api((g, v) => {
      const G = g.game, V = G.player.position.constructor;
      g.god(true); g.teleport([-8, 0, 8]); g.auraReady();
      for (const [x, z] of [[-6.2, 6.6], [-10, 6.9]]) { const e = G.encounters.spawn('thug', new V(x, 0, z)); e.attackCd = 1e6; e.castCd = 1e6; }
      G.props.spawn('crate', new V(-8, 0.5, 5.6));
      g.camera(v); g.look(0, -0.12);
    }, view);
    await step(30);
    await api((g) => g.game.aura.expand());
    for (const [f, name] of [[9, 'gather'], [10, 'release'], [4, 'shock'], [12, 'settle'], [60, 'open']]) { await step(f); await shot('expand', `${view}-${name}`); }
  }
}

if (run('perf')) {
  await startRun('recoil');
  await api((g) => { g.teleport('courtyard'); g.camera('top'); g.loop(true); });
  await settle(1500);
  const fps = await page.evaluate(async () => { const t0 = performance.now(); let n = 0; await new Promise((r) => { const f = () => { n++; if (performance.now() - t0 > 2000) r(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }); return { ...window.game.stats(), fps: Math.round(n / 2) }; });
  report.perf = fps;
  await api((g) => g.loop(false));
}

const pageErrors = await api((g) => g.errors);
report.errors.push(...pageErrors.map((e) => `window: ${e}`));
writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
console.log(`\n${report.shots.length} screenshots, ${report.failures.length} fit failures, ${report.errors.length} errors -> ${join(out, 'report.json')}`);
for (const e of report.errors.slice(0, 20)) console.log('  ERROR', e);
for (const f of report.failures) console.log('  FAIL', f.check, f.name, JSON.stringify(f.detail));
await browser.close();
stop();
process.exit(report.errors.length || report.failures.length ? 1 : 0);

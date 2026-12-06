#!/usr/bin/env node
// Walks every Technique's tutorial from its first step to its last, the way
// a player does: the title, the Technique's card, Begin at the Academy, then
// each step done with real keys and clicks in the top-down view. A step that
// does not turn over on its own fails the check; the skip key is pressed
// only to carry on past a failure, and that counts as one. Saves a top-down
// frame as each step opens, under <out>/<technique>/.
// The `?debug` hooks only read state (where the dummy stands, which step is
// up); every action goes through the keyboard and the mouse.
// Usage: node tools/check-tutorials.mjs [url] [--port 4173] [--out captures/tutorials]
//        [--only electro,dark] [--browser chromium|firefox]
import { chromium, firefox } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { resolveTarget } from './lib/target.mjs';

const { url, args, stop } = await resolveTarget();
const out = resolve(args.out ?? 'captures/tutorials');
const ALL = ['recoil', 'shift', 'rime', 'blink', 'echo', 'heat', 'tension', 'electro', 'friction', 'dark', 'fuel'];
const only = args.only ? args.only.split(',') : ALL;
const NAMES = { recoil: 'Recoil', shift: 'Shift', rime: 'Rime', blink: 'Blink', echo: 'Echo', heat: 'Heat', tension: 'Tension', electro: 'Electro', friction: 'Friction', dark: 'Dark Dimension', fuel: 'Fuel' };
const gecko = args.browser === 'firefox';

const browser = gecko ? await firefox.launch() : await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function walkTutorial(tech) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const G = (fn, arg) => page.evaluate(fn, arg);
  const stepId = () => G(() => window.game.game.tutorial.stepId);
  const dir = join(out, tech);
  mkdirSync(dir, { recursive: true });
  // Every toast the tutorial raises, with the step it came up in.
  await page.addInitScript(() => {
    window.__toasts = [];
    new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains('toast')) window.__toasts.push({ text: n.textContent, step: window.game?.game?.tutorial?.stepId ?? null });
    }).observe(document, { childList: true, subtree: true });
  });

  await page.goto(`${url}?debug`);
  await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
  await G(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Begin', null, { timeout: 60000 });
  await page.keyboard.press('Enter');
  await page.locator('.card', { hasText: NAMES[tech] }).click();
  await page.getByRole('button', { name: 'Begin at the Academy' }).click();
  await page.waitForFunction(() => window.game.state() === 'tutorial', null, { timeout: 10000 });
  check(await G(() => window.game.game.cam.mode) === 'top', `${tech}: a fresh player starts in the top-down view`);
  const plan = await G(() => window.game.game.tutorial.steps);
  console.log(`${tech}: ${plan.join(' > ')}`);

  // Where things are, read through the debug hooks; where they are on screen, from the camera.
  const me = () => G(() => window.game.game.player.position.toArray());
  const dummy = () => G(() => window.game.game.encounters.enemies.filter((e) => e.def.ai === 'dummy' && e.alive).sort((a, b) => a.position.distanceTo(window.game.game.player.position) - b.position.distanceTo(window.game.game.player.position))[0]?.position.toArray() ?? null);
  const screen = (p, lift = 0) => G(([x, y, z, l]) => { const v = new window.game.game.player.position.constructor(x, y + l, z).project(window.game.game.renderer.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, [...p, lift]);
  const aimAt = async (p, lift = 0.9) => { const [x, y] = await screen(p, lift); await page.mouse.move(Math.max(5, Math.min(1275, x)), Math.max(5, Math.min(715, y)), { steps: 3 }); await wait(120); };
  const aimAtDummy = async () => { const d = await dummy(); if (d) await aimAt(d); };
  // Ahead of the player on screen: north, toward the top.
  const aimAhead = async (m = 2.4) => { const p = await me(); await aimAt([p[0], p[1], p[2] - m], 0); };
  const click = async (button = 'left', hold = 60) => { await page.mouse.down({ button }); await wait(hold); await page.mouse.up({ button }); };
  const held = new Set();
  const want = async (k, on) => {
    if (on && !held.has(k)) { held.add(k); await page.keyboard.down(k); }
    if (!on && held.has(k)) { held.delete(k); await page.keyboard.up(k); }
  };
  const release = async () => { for (const k of [...held]) await want(k, false); };
  // Top-down, W is north and D is east.
  const walkTo = async (x, z, near = 0.7, ms = 9000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const [px, , pz] = await me();
      const dx = x - px, dz = z - pz;
      if (Math.hypot(dx, dz) < near) break;
      await want('KeyD', dx > 0.3); await want('KeyA', dx < -0.3); await want('KeyS', dz > 0.3); await want('KeyW', dz < -0.3);
      await wait(40);
    }
    await release();
  };
  const walkNear = async (p, d) => {
    const q = await me();
    const dx = q[0] - p[0], dz = q[2] - p[2], len = Math.hypot(dx, dz) || 1;
    if (len > d) await walkTo(p[0] + dx / len * d * 0.8, p[2] + dz / len * d * 0.8, 0.4);
  };
  const toDummy = async (d) => { const p = await dummy(); if (p) await walkNear(p, d); await aimAtDummy(); };
  // Repeats one try until the step turns over or the time runs out.
  const until = async (id, attempt, ms = 25000) => {
    const end = Date.now() + ms;
    while (Date.now() < end && (await stepId()) === id) { await attempt(); await wait(250); }
    await release();
  };
  const press = (k) => page.keyboard.press(k);

  const ACT = {
    move: async (id) => { const s = await G(() => window.game.game.nav.target.value?.position.toArray()); await walkTo(s[0], s[2]); await until(id, () => walkTo(s[0], s[2])); },
    camera: async (id) => {
      await press('KeyV');
      await until(id, () => press('KeyV'), 3000);
      for (let i = 0; i < 3 && (await G(() => window.game.game.cam.mode)) !== 'top'; i++) { await press('KeyV'); await wait(250); }
    },
    sign: (id) => until(id, async () => {
      await press('AltLeft');
      await page.waitForFunction(() => window.game.sign().kind === 'primed', null, { timeout: 4000 }).catch(() => undefined);
      await aimAhead(); await click();
      await wait(600);
    }),
    aura: (id) => until(id, () => press('KeyF')),
    clash: async (id) => {
      const s = await G(() => window.game.game.nav.target.value?.position.toArray());
      await walkTo(s[0], s[2], 0.8);
      await press('KeyE');
      await page.waitForFunction(() => window.game.state() === 'drill', null, { timeout: 5000 }).catch(() => undefined);
      await wait(400);
      await press('KeyE');
      const ANSWER = { 'It swells toward you!': 'KeyA', 'It draws tight!': 'KeyW', 'Its far side flickers!': 'KeyS' };
      let last = '';
      for (let i = 0; i < 700 && (await G(() => window.game.state())) === 'drill'; i++) {
        const cue = await G(() => document.querySelector('.drill-hud .cue')?.textContent ?? '');
        if (ANSWER[cue] && cue !== last) await press(ANSWER[cue]);
        last = cue;
        await wait(40);
      }
      await until(id, () => wait(200), 4000);
    },
    pact: async (id) => {
      await press('Tab');
      await page.locator('.ws-sheet').waitFor();
      await page.locator('.ws-book .bk.new').click();
      await page.locator('.opt', { hasText: 'Trigger' }).click();
      await page.locator('.opt', { hasText: 'only with feet on the ground' }).click();
      await page.getByRole('button', { name: 'Try it on the dummies' }).click();
      await until(id, () => wait(200), 6000);
    },
    wager: (id) => until(id, async () => {
      await aimAtDummy();
      await press('Digit1');
      const end = await page.waitForFunction(() => /的中|外れ/.test(document.querySelector('.banner .big')?.textContent ?? '') && document.querySelector('.banner .big').textContent, null, { timeout: 3000 }).then((h) => h.jsonValue(), () => '');
      await wait(/外れ/.test(end) ? 5600 : 900);
    }),
    max: (id) => until(id, async () => { await press('KeyQ'); await wait(1500); }),
    'hands.combo': (id) => until(id, async () => {
      await toDummy(1.3);
      for (let i = 0; i < 3; i++) { await press('KeyR'); await wait(330); }
      await wait(500);
    }),
    'hands.strike': (id) => until(id, async () => { await toDummy(1.3); await press('KeyX'); await wait(1300); }),

    'recoil.absorb': async (id) => {
      await aimAhead();
      await page.mouse.down({ button: 'right' });
      await page.waitForFunction((s) => window.game.game.tutorial.stepId !== s, id, { timeout: 12000 }).catch(() => undefined);
      await page.mouse.up({ button: 'right' });
    },
    'recoil.release': (id) => until(id, async () => { await toDummy(1.2); await click(); await wait(700); }),
    'shift.translate': (id) => until(id, async () => { await aimAhead(4); await click('right'); await wait(1000); }),
    'shift.cut': (id) => until(id, async () => { await toDummy(1.4); await click(); await wait(700); }),
    'rime.stitch': (id) => until(id, async () => { await toDummy(6); await click('right'); await wait(1100); }),
    'rime.icebreak': (id) => until(id, async () => { await toDummy(3.5); await click(); await wait(800); }),
    'blink.flinch': (id) => until(id, async () => { await toDummy(3); await click(); await wait(700); }),
    'blink.doubletake': (id) => until(id, async () => { await aimAhead(); await click('right'); await wait(1200); }),
    'echo.ring': (id) => until(id, async () => { await toDummy(3); await click(); await wait(600); }),
    'echo.shatter': (id) => until(id, async () => { await toDummy(3); await click(); await wait(550); }),
    'heat.draw': async (id) => {
      await aimAhead();
      await page.mouse.down({ button: 'right' });
      await page.waitForFunction((s) => window.game.game.tutorial.stepId !== s, id, { timeout: 14000 }).catch(() => undefined);
      await page.mouse.up({ button: 'right' });
    },
    'heat.sear': (id) => until(id, async () => { await toDummy(1.4); await click(); await wait(800); }),
    'tension.thread': (id) => until(id, async () => { await toDummy(4); await click(); await wait(900); }),
    'tension.draw': (id) => until(id, async () => { await aimAtDummy(); await click('right', 900); await wait(900); }),
    'electro.static': async (id) => {
      const [x, , z] = await me();
      await want('ShiftLeft', true);
      await until(id, async () => { await walkTo(x - 6, z, 0.8, 3000); await want('ShiftLeft', true); await walkTo(x + 2, z, 0.8, 3000); await want('ShiftLeft', true); }, 30000);
      await release();
    },
    'electro.supply': (id) => until(id, async () => { await press('Digit1'); await wait(1200); }),
    'electro.convert': (id) => until(id, async () => {
      await aimAhead();
      // Meet the crate as it comes down to about head height.
      await page.waitForFunction(() => { const G = window.game.game, p = G.player.position; return G.props.instances.some((c) => c.mesh.position.y - p.y < 2.6 && c.mesh.position.y - p.y > 1.2 && c.body.linvel().y < -2 && Math.hypot(c.mesh.position.x - p.x, c.mesh.position.z - p.z) < 3.4); }, null, { timeout: 4000, polling: 'raf' }).catch(() => undefined);
      await click();
      await wait(700);
    }),
    'electro.discharge': (id) => until(id, async () => { await toDummy(2.5); await click('right', 1500); await wait(500); }),
    'friction.grip': (id) => until(id, async () => {
      const d = await dummy();
      await walkNear(d, 4);
      await aimAtDummy();
      await want('ShiftLeft', true);
      await walkTo(d[0], d[2], 1.3, 2000);
      await aimAtDummy(); await click();
      await wait(900);
    }),
    'friction.slip': (id) => until(id, async () => { const [x, , z] = await me(); await want('KeyW', true); await wait(500); await aimAhead(); await click('right', 600); await wait(300); await release(); await walkTo(x, z, 1, 2000); }),
    // Run west at the wall by the beacon, hold on up it, then kick off.
    'friction.climb': (id) => until(id, async () => {
      const s = await G(() => window.game.game.nav.target.value?.position.toArray());
      if (s) await walkTo(s[0] + 2.5, s[2], 0.6);
      await want('KeyA', true); await wait(2500);
      await press('Space'); await wait(800); await release();
    }),
    'dark.seal': (id) => until(id, async () => {
      const c = await G(() => { const G = window.game.game, p = G.player.position; return G.props.instances.filter((q) => q.key === 'crate').sort((a, b) => a.mesh.position.distanceTo(p) - b.mesh.position.distanceTo(p))[0]?.mesh.position.toArray(); });
      if (c) await aimAt(c, 0);
      await click(); await wait(1000);
    }),
    'dark.summon': (id) => until(id, async () => { await aimAhead(3); await click('right'); await wait(1000); }),
    'dark.catch': (id) => until(id, async () => {
      await toDummy(6);
      // Wait for a crate in the air on its way in, then put the cursor on the ground where it is about to be and seal.
      const c = await page.waitForFunction(() => { const G = window.game.game, p = G.player.position; const c = G.props.instances.find((c) => { const v = c.body.linvel(); const d = Math.hypot(c.mesh.position.x - p.x, c.mesh.position.z - p.z); return Math.hypot(v.x, v.y, v.z) > 4 && d < 4 && d > 2.4; }); if (!c) return null; const v = c.body.linvel(); return [c.mesh.position.x + v.x * 0.3, p.y, c.mesh.position.z + v.z * 0.3]; }, null, { timeout: 4000, polling: 'raf' }).then((h) => h.jsonValue(), () => null);
      if (c) { const [x, y] = await screen(c); await page.mouse.move(x, y); }
      await click();
      await wait(900);
    }),
    'dark.arsenal': (id) => until(id, async () => { await toDummy(4); await press('Digit1'); await wait(1600); }),
    'fuel.lay': (id) => until(id, async () => { await toDummy(5); await click(); await wait(800); }),
    'fuel.soak': (id) => until(id, async () => { await toDummy(2.5); await press('Digit1'); await wait(900); }),
    'fuel.light': (id) => until(id, async () => {
      // Out of the trail: a step to the side, so the flame catches the dummy and not her.
      const [x, , z] = await me();
      await walkTo(x + 2.2, z, 0.5, 2000);
      await aimAtDummy(); await press('KeyT');
      await wait(2200);
    }),
    'fuel.auto': (id) => until(id, async () => {
      // On once: a double tap. Then a trail at the dummy, and a walk back out of it.
      if (!(await G(() => window.game.fuel().hands.auto))) { await press('KeyT'); await wait(120); await press('KeyT'); await wait(300); }
      await toDummy(5);
      await click(); await wait(700);
      const [x, , z] = await me(); const d = await dummy();
      const away = Math.hypot(x - d[0], z - d[2]) || 1;
      await walkTo(x + (x - d[0]) / away * 2.2, z + (z - d[2]) / away * 2.2, 0.5, 2500);
      await wait(1500);
    }),
  };

  const passed = [];
  for (const id of plan) {
    if (id === 'done') break;
    const at = await stepId();
    if (at !== id) { check(false, `${tech}: reaches "${id}" (at "${at}")`); break; }
    await wait(700);
    await page.screenshot({ path: join(dir, `${String(plan.indexOf(id) + 1).padStart(2, '0')}-${id}.png`) });
    const act = ACT[id];
    if (!act) { check(false, `${tech}: the check knows how to do "${id}"`); await press('Backspace'); continue; }
    await act(id);
    const turned = (await stepId()) !== id;
    check(turned, `${tech}: "${id}" done with keys and clicks`);
    if (turned) passed.push(id);
    else { await press('Backspace'); await wait(400); }
  }
  check(await page.waitForFunction(() => window.game.game.tutorial.stepId === 'done', null, { timeout: 15000 }).then(() => true, () => false), `${tech}: the last card shows`);
  await page.screenshot({ path: join(dir, `${String(plan.length).padStart(2, '0')}-done.png`) });
  check(await page.waitForFunction(() => window.game.state() === 'explore', null, { timeout: 15000 }).then(() => true, () => false), `${tech}: the tutorial hands over to free play`);
  check(await G(() => window.game.game.encounters.enemies.filter((e) => e.def.ai === 'dummy').length) <= 3, `${tech}: the tutorial's own dummy is gone after it`);
  // A cast the tutorial asks for works: it never runs into an empty resource.
  const empty = (await G(() => window.__toasts)).filter((t) => /^Out of /.test(t.text));
  check(empty.length === 0, `${tech}: no step runs out of its resource${empty.length ? ` (${empty.map((t) => `"${t.text}" at ${t.step}`).slice(0, 3).join(', ')})` : ''}`);
  errors.push(...(await G(() => window.game.errors)).map((e) => `window: ${e}`));
  check(errors.length === 0, `${tech}: no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
  await page.close();
  return { tech, plan, passed };
}

const report = [];
for (const tech of only) report.push(await walkTutorial(tech));
writeFileSync(join(out, 'report.json'), JSON.stringify({ url, browser: gecko ? 'firefox' : 'chromium', report, failures }, null, 2));
await browser.close();
stop();
console.log(`\n${failures.length} failures -> ${join(out, 'report.json')}`);
process.exit(failures.length ? 1 : 0);

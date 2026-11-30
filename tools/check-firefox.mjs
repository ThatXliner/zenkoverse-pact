#!/usr/bin/env node
// The game in Firefox (Zen and other Gecko browsers), through the real menus
// with first person saved: the arrival lands, W walks, and nothing throws.
// Firefox is stricter than Chromium about audio automation; a throw inside
// the frame freezes the whole game there while Chromium plays on (#126).
// Usage: node tools/check-firefox.mjs [url] [--port 4173]
import { firefox } from 'playwright';
import { resolveTarget } from './lib/target.mjs';

const { url, stop } = await resolveTarget();
const browser = await firefox.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  ok  ' : '  FAIL'} ${msg}`); if (!ok) failed++; };
const ready = () => page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
const probe = () => page.evaluate(() => { const G = window.game.game; return { p: G.player.position.toArray(), easing: G.cam.easing }; });

await page.goto(`${url}?debug`);
await ready();
await page.evaluate(() => window.game.camera('first'));
await page.reload();
await ready();
await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Begin', null, { timeout: 60000 });
await page.keyboard.press('Enter'); await page.waitForTimeout(800);
await page.keyboard.press('Enter'); await page.waitForTimeout(800);
await page.getByText('Begin at the Academy').click();
await page.waitForTimeout(3000);
const before = await probe();
check(!before.easing, 'the arrival lands in first person within 3 s');
await page.keyboard.down('w'); await page.waitForTimeout(1500); await page.keyboard.up('w');
const after = await probe();
const moved = Math.hypot(after.p[0] - before.p[0], after.p[2] - before.p[2]);
check(moved > 2, `W walks (${moved.toFixed(1)} m in 1.5 s)`);
check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
await browser.close();
stop?.();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);

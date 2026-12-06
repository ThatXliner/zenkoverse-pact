#!/usr/bin/env node
// Dense frame strips of Dark Dimension's Seal and Summon, for judging the
// motion by eye: one crop every two frames (1/30 s), from the top-down and
// over-the-shoulder cameras, with real clicks.
//   node tools/frames-dark.mjs [url] [--out captures/dark-frames]
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { resolveTarget } from './lib/target.mjs';

const { url, args, stop } = await resolveTarget();
const PX = Number(args.px ?? 220);
const out = args.out ?? 'captures/dark-frames';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
const api = (fn, ...a) => page.evaluate(([f, ...rest]) => new Function('g', 'a', `return (${f})(g, ...a)`)(window.game, rest), [fn.toString(), ...a]);
const step = (n = 1) => api((g, k) => g.step(k, 1 / 60), n);
await page.goto(`${url}?debug`);
await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
// The loading page fades on real time; it takes clicks until it is gone.
await page.waitForFunction(() => !document.querySelector('.title.boot'), null, { timeout: 20000 }).catch(() => {});
await api((g) => g.loop(false));
const screenOf = (p) => api((g, p) => { const cam = g.game.renderer.camera, V = cam.position.constructor; cam.updateMatrixWorld(); const q = new V(...p).project(cam); return [(q.x * 0.5 + 0.5) * innerWidth, (-q.y * 0.5 + 0.5) * innerHeight]; }, p);
const aimAt = async (p) => { const [x, y] = await screenOf(p); await page.mouse.move(x, y); await step(Number(args.every ?? 2)); };
const click = async (b) => { await page.mouse.down({ button: b }); await step(1); await page.mouse.up({ button: b }); };
const crop = async (focus, half) => {
  const [x, y] = await screenOf(focus);
  const left = Math.round(Math.min(1280 - 2 * half, Math.max(0, x - half))), top = Math.round(Math.min(720 - 2 * half, Math.max(0, y - half)));
  return sharp(await page.screenshot({ clip: { x: left, y: top, width: 2 * half, height: 2 * half }, animations: 'disabled' })).resize(Number(args.px ?? 220), Number(args.px ?? 220)).png().toBuffer();
};
const sheet = async (name, tiles, cols = Number(args.cols ?? 8)) => {
  tiles = tiles.slice(Number(args.from ?? 0));
  const rows = Math.ceil(tiles.length / cols);
  await sharp({ create: { width: PX * cols, height: PX * rows, channels: 3, background: '#000' } })
    .composite(tiles.map((b, i) => ({ input: b, left: (i % cols) * PX, top: Math.floor(i / cols) * PX }))).png().toFile(join(out, `${name}.png`));
  console.log(`  ${name}.png (${tiles.length} frames)`);
};
for (const camera of ['top', 'third']) {
  await api((g, camera) => {
    g.technique('dark'); g.game.startRun({ skipTutorial: true }); g.loop(false); g.step(5);
    g.god(true); g.teleport([12.6, 0, -0.6]); g.camera(camera); g.look(Math.PI / 2, -0.25); g.step(150);
    g.game.book.preview.value = null;
  }, camera);
  const at = await api((g, key) => { const p = g.game.props.spawn(key, new g.game.player.position.constructor(9.2, 0.05, -0.6)); window.__id = p.id; g.step(30); return p.mesh.position.toArray(); }, args.prop ?? 'barrel');
  const half = Number(args.half ?? (camera === "top" ? 200 : 260));
  await aimAt(at);
  let tiles = [];
  await click('left');
  for (let i = 0; i < Number(args.n ?? 24); i++) { tiles.push(await crop(at, half)); await step(Number(args.every ?? 2)); }
  await sheet(`seal-${camera}`, tiles);
  await api((g) => { const t = g.game.techniques; t.resource = t.def.resource.max; for (const k of Object.keys(t.cooldown)) t.cooldown[k] = 0; g.step(120); });
  const spot = camera === 'top' ? [8, 0, 2.5] : [8.5, 0.3, -0.6];
  await aimAt(spot);
  tiles = [];
  await click('right');
  for (let i = 0; i < Number(args.n ?? 24); i++) { tiles.push(await crop([spot[0], 1, spot[2]], half)); await step(Number(args.every ?? 2)); }
  await sheet(`summon-${camera}`, tiles);
}
await browser.close();
stop();

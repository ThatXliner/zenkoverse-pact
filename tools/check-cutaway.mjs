#!/usr/bin/env node
// In the top-down view the player is never lost under the city: a street
// tree, a willow, the station's deck and the tracks over the walk beneath
// it, a shop's front on the south side of a street, the lane torii and the
// blocks at the ward's edge all fade when they stand between the camera and
// the player, and come back after.
//  - With real held keys the player walks in under each of them and stops;
//    the camera must then see at least three of nine points over the body
//    (feet, middle and head, each at the middle and either shoulder), past
//    anything still drawn solid. A utility pole or a post right in front can
//    cover two columns of them, and is left to stand; what hides a person,
//    a crown, a deck, a wall, covers them all.
//  - A sweep stands the player on every floor of the ward on a 5 m grid,
//    street level and deck level, and asks the same.
// A moving train is left out: it passes.
// The `?debug` hooks place the player for the sweep and read the scene.
// Usage: node tools/check-cutaway.mjs [url] [--port 4173] [--out captures/cutaway] [--step 5]
// Without a URL it serves dist/ itself (run `npm run build` first).
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { resolveTarget } from './lib/target.mjs';

const { url, args, stop } = await resolveTarget();
const out = args.out ?? 'captures/cutaway';
const STEP = Number(args.step ?? 5);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); return ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// How many of the feet, middle and head the camera sees, and what hides the rest.
await page.addInitScript(() => {
  window.__seen = () => {
    const G = window.game.game, cam = G.renderer.camera, p = G.player.position;
    const rc = new G.raycaster.constructor();
    rc.camera = cam;
    const meshes = [];
    G.renderer.scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.name !== 'train') meshes.push(o); });
    const own = (m) => { for (let q = m; q; q = q.parent) if (q === G.avatar.root) return true; return false; };
    const drawn = (m) => { for (let q = m; q; q = q.parent) if (!q.visible) return false; const mat = Array.isArray(m.material) ? m.material[0] : m.material; return !(mat.transparent && mat.opacity < 0.5); };
    // Nine points over the body: the feet, the middle and the head, each
    // at the middle and a shoulder's width either side. A post or a pole
    // covers a column of them; what hides a person covers them all.
    let seen = 0; const by = [];
    for (const up of [0.4, 1.0, 1.6]) for (const side of [-0.22, 0, 0.22]) {
      const to = p.clone().setY(p.y + up).setX(p.x + side).sub(cam.position);
      const len = to.length();
      rc.set(cam.position, to.normalize()); rc.far = len - 0.6;
      const hit = rc.intersectObjects(meshes, false).find((h) => !own(h.object) && drawn(h.object));
      if (!hit) { seen++; continue; }
      if (side !== 0) continue;
      // A baked piece carries its colour in its vertices: name it by that.
      const m = hit.object, mat = Array.isArray(m.material) ? m.material[0] : m.material, ca = m.geometry.getAttribute('color');
      const colour = ca && hit.face ? '#' + new mat.color.constructor().setRGB(ca.getX(hit.face.a), ca.getY(hit.face.a), ca.getZ(hit.face.a), 'srgb-linear').getHexString() : mat.map ? 'textured' : '#' + mat.color.getHexString();
      by.push(`${m.userData.cutaway ?? 'static'} ${colour} ${(hit.point.y - p.y).toFixed(1)} m up`);
    }
    return { seen, by };
  };
});

await page.goto(`${url}?debug&region=city`);
await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
await page.waitForFunction(() => document.activeElement?.textContent === 'Begin', null, { timeout: 60000 });
await page.keyboard.press('Enter');
await sleep(400);
await page.getByRole('button', { name: 'Skip tutorial' }).click();
await page.waitForFunction(() => window.game.state() === 'explore', null, { timeout: 10000 });
await page.evaluate(() => { window.game.god(true); window.game.camera('top'); });
await sleep(2500);
const O = await page.evaluate(() => window.game.world().origins.city);
const at = (x, y, z) => [x + O[0], y + O[1], z + O[2]];
const here = () => page.evaluate(() => { const p = window.game.game.player.position; return [p.x, p.y, p.z]; });

console.log('\nwalking in under what stands over the street');
// [name, where the walk starts (region metres), key, where it ends]
const WALKS = [
  ['the pocket park\'s zelkova', [-7, 0.2, 33.2], 'KeyD', [-3.4, 33.2]],
  ['a willow on the canal walk', [-37.4, 0.2, 38.0], 'KeyD', [-33.4, 38.0]],
  ['the plaza\'s zelkova', [-15, 0.2, -22.8], 'KeyD', [-11, -22.8]],
  ['the walk under the station deck', [-12, 0.2, -32], 'KeyW', [-12, -37]],
  ['the walk under the tracks', [-8, 0.2, -38.5], 'KeyW', [-8, -44]],
  ['a shop front on the main road\'s south side', [-40, 0.2, 24], 'KeyS', [-40, 28.1]],
  ['the lane torii at the shrine', [-41.5, 0.2, 8], 'KeyW', [-41.5, 4.7]],
  ['the corner past the Kuroda yard', [56, 0.2, -16], 'KeyD', [64, -16]],
];
for (const [name, from, key, to] of WALKS) {
  await page.evaluate((p) => window.game.teleport(p), at(...from));
  await sleep(900);
  const goal = at(to[0], 0, to[1]);
  await page.keyboard.down(key);
  const t0 = Date.now();
  for (;;) {
    const p = await here();
    if (Math.hypot(p[0] - goal[0], p[2] - goal[2]) < 0.6 || Date.now() - t0 > 6000) break;
    await sleep(16);
  }
  await page.keyboard.up(key);
  await sleep(700);
  const p = await here();
  const s = await page.evaluate(() => window.__seen());
  await page.screenshot({ path: join(out, `${name.replace(/[^a-z]+/gi, '-')}.png`) });
  const off = Math.hypot(p[0] - goal[0], p[2] - goal[2]);
  check(off < 1.2 && s.seen >= 3, `${name}: ${s.seen} of 9 seen${s.by.length ? ` (hidden by ${s.by.join(', ')})` : ''}, ${off.toFixed(1)} m from the spot`);
}

console.log(`\nevery floor of the ward on a ${STEP} m grid`);
const sweep = await page.evaluate(async ([step]) => {
  const g = window.game, G = g.game, b = g.world().bounds.city, o = g.world().origins.city;
  const V = G.player.position.constructor;
  g.loop(false);
  const spots = [];
  for (let x = b.x0 + 2; x < b.x1; x += step) for (let z = b.z0 + 2; z < b.z1; z += step) for (const up of [2.0, 9.5]) {
    const h = G.physics.castRay(new V(x, o[1] + up, z), new V(0, -1, 0), up + 1);
    if (!h || h.toi < 0.05) continue;
    // The viaduct's top beyond the station is not a place anyone walks.
    const rx = x - o[0], rz = z - o[2], ry = h.point.y - o[1];
    if (ry > 3 && rz < -40 && Math.abs(rx) > 22) continue;
    if (spots.some((s) => s[0] === x && s[2] === z && Math.abs(s[1] - h.point.y) < 1)) continue;
    spots.push([x, h.point.y, z]);
  }
  const hidden = [];
  for (const [x, y, z] of spots) {
    g.teleport([x, y + 0.1, z]); g.step(60);
    const p = G.player.position;
    if (Math.hypot(p.x - x, p.z - z) > 0.8) continue;
    const s = window.__seen();
    if (s.seen < 3) hidden.push(`(${(x - o[0]).toFixed(0)}, ${(p.y - o[1]).toFixed(1)}, ${(z - o[2]).toFixed(0)}) by ${s.by.join(', ')}`);
  }
  g.loop(true);
  return { n: spots.length, hidden };
}, [STEP]);
check(sweep.n > 300, `${sweep.n} standing spots tried`);
check(sweep.hidden.length === 0, `the player is seen at every one${sweep.hidden.length ? `; hidden at ${sweep.hidden.length}:\n      ${sweep.hidden.slice(0, 20).join('\n      ')}` : ''}`);

const gameErrors = await page.evaluate(() => window.game.errors);
check(errors.length + gameErrors.length === 0, `no page errors${errors.length + gameErrors.length ? `: ${[...errors, ...gameErrors].slice(0, 3).join(' | ')}` : ''}`);
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
await browser.close();
stop();
process.exit(failures.length ? 1 : 0);

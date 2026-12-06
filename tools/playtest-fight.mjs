#!/usr/bin/env node
// How a fight FEELS against each CPU level, not who wins: a slimmed port of
// Inkbout's `npm run playtest` (scripts/playtest.ts and feel-metrics.ts as of
// f2991bb), which is how Fluid's numbers were picked (issue #132).
//
// Scripted players with different habits fight one thug set to each level
// in the yard, through the debug API, on the fixed 60 Hz step. Each sees the
// thug as it was 18 frames ago, as a person reacts, and presses keys through
// the game's own input. From the player's side it measures:
//   stuck     share of fight frames held by the thug's hands: hitstun, a
//             blockstun, a parried reel, a broken guard
//   own       share spent in its own blows
//   rush lost of the times it walks into the thug's reach, how often the
//             thug hits first (within 45 frames)
//   guarded   share of its blows that reached the thug and were blocked,
//             parried or dodged
//   dealt/taken per minute, health points
// Styles: `rusher` walks in and mashes R, with an X now and then; `spacer`
// stays outside the thug's reach and steps in to punish a swing it saw miss;
// `guard` walks in, holds Z when it sees a windup, and punishes after a block.
//
// Usage: node tools/playtest-fight.mjs [url] [--port 4190] [--levels 1,2,...,10]
//        [--styles rusher,spacer,guard] [--seconds 40] [--set key=value,...]
// --set overrides fight rules (src/combat/rules.ts) for the run, as Inkbout's
// playtest does, e.g. --set hitstunScale=0.5. Without a URL it serves dist/.
import { chromium } from 'playwright';
import { resolveTarget } from './lib/target.mjs';

const { url, args, stop } = await resolveTarget(process.argv.slice(2));
const levels = (args.levels ?? '1,2,3,4,5,6,7,8,9,10').split(',').map(Number);
const styles = (args.styles ?? 'rusher,spacer,guard').split(',');
const seconds = Number(args.seconds ?? 40);
const overrides = Object.fromEntries((args.set ? args.set.split(',') : []).map((kv) => { const [k, v] = kv.split('='); return [k, Number(v)]; }));

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${url}?debug`);
await page.waitForFunction(() => window.game?.game?.ready, null, { timeout: 180000 });
await page.waitForFunction(() => document.activeElement?.textContent === 'Begin', null, { timeout: 20000 });
await page.keyboard.press('Enter');
await page.locator('.card', { hasText: 'Fuel' }).click();
await page.getByRole('button', { name: 'Skip tutorial' }).click();
await page.waitForFunction(() => window.game.state() === 'explore', null, { timeout: 10000 });
await page.evaluate((o) => { window.game.loop(false); if (Object.keys(o).length) window.game.rules(o); }, overrides);

// One bout in the page: a fresh yard, the thug at `level`, the style's
// player, `frames` fight frames. Returns its tally.
async function bout(style, level, frames, seed) {
  return page.evaluate(({ style, level, frames, seed }) => {
    const g = window.game, G = g.game, V = G.player.position.constructor;
    let rnd = seed >>> 0;
    const rand = () => ((rnd = (rnd * 1664525 + 1013904223) >>> 0) / 4294967296);
    G.startRun({ skipTutorial: true }); g.technique('fuel'); g.step(5);
    G.encounters.reset();
    g.teleport([0, 0, 7]); g.camera('third'); g.look(0, -0.12); g.step(10);
    g.god(false); G.combat.hp = G.combat.maxHp = 1e6;
    const e = G.encounters.spawn('thug', new V(0, 0, 3));
    e.hp = 1e6; e.castCd = 1e9; e.field = null;
    e.setLevel(level);
    const inp = G.input, held = new Set();
    const key = (a, on) => { if (on && !held.has(a)) { held.add(a); inp.inject(a, true); } if (!on && held.has(a)) { held.delete(a); inp.inject(a, false); } };
    const tap = (a) => { inp.inject(a, true); inp.inject(a, false); };
    const REACT = 18, REACH = 2.4;
    const seen = [];
    const t = { frames: 0, stuck: 0, own: 0, rushes: 0, rushLost: 0, rushWon: 0, blows: 0, guarded: 0, parried: 0, dodged: 0, dealt: 0, taken: 0, thugSwings: 0 };
    let rush = null, wasNear = false, hpP = G.combat.hp, hpE = e.hp, nextX = 60 + Math.floor(rand() * 60), punish = 0, lastLog = G.fight.log.length ? G.fight.log.at(-1).tick : 0, wasState = e.state, mash = 0;
    for (let f = 0; f < frames; f++) {
      // What the player sees: the thug as it was REACT frames ago.
      const me = G.player.position, d = Math.hypot(e.position.x - me.x, e.position.z - me.z);
      seen.push({ state: e.state, d });
      const look = seen.length > REACT ? seen[seen.length - 1 - REACT] : seen[0];
      G.cam.yaw = Math.atan2(-(e.position.x - me.x), -(e.position.z - me.z));
      G.cam.pitch = -0.12;
      let fwd = false, back = false;
      if (style === 'rusher') {
        // In and mashing for a second or so, then out a moment, and in again.
        if (punish > 0) { punish--; back = true; }
        else {
          fwd = d > 1.3;
          if (d < 1.9 && ++mash % 5 === 0) tap('punch');
          if (--nextX <= 0 && d < 2) { tap('strike'); nextX = 90 + Math.floor(rand() * 90); }
          if (mash > 60 + rand() * 40) { mash = 0; punish = 35; }
        }
      } else if (style === 'spacer') {
        // Outside its reach, until a swing it saw is spent; then in, and the chain.
        if (punish > 0) { punish--; fwd = d > 1.3; if (d < 1.9 && punish % 5 === 0) tap('punch'); }
        else { fwd = d > 3.2; back = d < 2.9; }
        if (look.state === 'recover' && punish === 0 && look.d < 4) punish = 40;
      } else if (style === 'guard') {
        const coming = look.state === 'windup' && look.d < 3;
        key('guard', coming);
        if (!coming) {
          if (punish > 0) { punish--; if (d < 1.9 && punish % 5 === 0) tap('punch'); fwd = d > 1.3; }
          else fwd = d > 2;
          if (look.state === 'recover' || look.state === 'reeling') punish = Math.max(punish, 30);
        }
      }
      key('forward', fwd); key('back', back && !fwd);
      g.step(1, 1 / 60);
      // The tally, from the player's side.
      const F = G.fight, gs = F.guard.state.kind;
      t.frames++;
      if (F.stunned || gs === 'blockstun' || gs === 'dizzy') t.stuck++;
      else if (F.current) t.own++;
      const hitMe = G.combat.hp < hpP, hitIt = e.hp < hpE;
      t.taken += hpP - G.combat.hp; t.dealt += hpE - e.hp;
      hpP = G.combat.hp; hpE = e.hp;
      if (e.state === 'windup' && wasState !== 'windup') t.thugSwings++;
      wasState = e.state;
      const near = Math.hypot(e.position.x - G.player.position.x, e.position.z - G.player.position.z) < REACH;
      if (near && !wasNear && fwd && !rush) { rush = { until: F.tick + 45 }; t.rushes++; }
      wasNear = near;
      if (rush) {
        if (hitMe) { t.rushLost++; rush = null; } else if (hitIt) { t.rushWon++; rush = null; } else if (F.tick >= rush.until) rush = null;
      }
      for (const l of F.log) {
        if (l.tick <= lastLog) continue;
        if (l.target) { t.blows++; if (l.guard === 'blocked' || l.guard === 'broken') t.guarded++; if (l.guard === 'parried') t.parried++; if (l.guard === 'evaded') t.dodged++; }
      }
      if (F.log.length) lastLog = Math.max(lastLog, F.log.at(-1).tick);
    }
    for (const a of [...held]) key(a, false);
    G.encounters.reset();
    return t;
  }, { style, level, frames, seed });
}

const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const rows = [];
const started = performance.now();
for (const level of levels) {
  const sum = {};
  const per = {};
  for (const [i, style] of styles.entries()) {
    const t = await bout(style, level, seconds * 60, level * 97 + i * 13 + 1);
    per[style] = t;
    for (const [k, v] of Object.entries(t)) sum[k] = (sum[k] ?? 0) + v;
  }
  const min = sum.frames / 3600;
  rows.push({
    level,
    stuck: pct(sum.stuck, sum.frames), own: pct(sum.own, sum.frames),
    rushLost: pct(sum.rushLost, sum.rushLost + sum.rushWon), rushes: sum.rushes,
    guarded: pct(sum.guarded + sum.parried + sum.dodged, sum.blows), parried: pct(sum.parried, sum.blows), dodged: pct(sum.dodged, sum.blows),
    dealt: Math.round(sum.dealt / min), taken: Math.round(sum.taken / min),
    styles: Object.fromEntries(Object.entries(per).map(([s, t]) => [s, `${pct(t.stuck, t.frames)}% stuck, rush lost ${pct(t.rushLost, t.rushLost + t.rushWon)}%, ${pct(t.guarded + t.parried + t.dodged, t.blows)}% guarded`])),
  });
  console.error(`  level ${level} done`);
}

const label = Object.keys(overrides).length ? Object.entries(overrides).map(([k, v]) => `${k}=${v}`).join(' ') : 'rules as shipped';
console.log(`Playtest: ${label}; ${styles.join(', ')} against one thug at each level, ${seconds} s a bout, ${((performance.now() - started) / 1000).toFixed(0)} s`);
console.log('level  stuck%  own%  rush lost%  (rushes)  guarded%  parried%  dodged%  dealt/min  taken/min');
for (const r of rows) console.log(`${String(r.level).padStart(5)}  ${String(r.stuck).padStart(6)}  ${String(r.own).padStart(4)}  ${String(r.rushLost).padStart(10)}  ${String(`(${r.rushes})`).padStart(8)}  ${String(r.guarded).padStart(8)}  ${String(r.parried).padStart(8)}  ${String(r.dodged).padStart(7)}  ${String(r.dealt).padStart(9)}  ${String(r.taken).padStart(9)}`);
if (args.verbose) for (const r of rows) console.log(`L${r.level}: ${Object.entries(r.styles).map(([s, v]) => `${s} ${v}`).join('; ')}`);
if (errors.length) console.log(`page errors: ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
stop();

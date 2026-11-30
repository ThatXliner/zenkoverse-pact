import * as THREE from 'three';
import type { Game } from '../app/game';
import type { Enemy } from '../combat/enemies';
import type { PropInstance } from '../world/props';

// What the tutorial puts in the yard for a step to be done with: a training
// dummy to hit, crates dropped over the aim to be caught, crates thrown at
// the player from behind the dummy, and a crate on the ground. A step names
// what it needs; the dummy stays while the steps in a row need it.

// The dummy stands on open paving north of where the first walk ends.
export const DUMMY_SPOT = new THREE.Vector3(1.5, 0, -2);
// A dropped crate falls from this high over the aim, one at a time, this long apart.
const DROP_HEIGHT = 6.5;
const DROP_EVERY = 1.4;
// A thrown crate leaves from over the dummy's far shoulder and reaches the chest in about this long.
const THROW_EVERY = 2.4;
const THROW_SPEED = 9;
const GRAVITY = 9.81;
// A crate that has had its turn is cleared this long after it appeared.
const CRATE_LIFE = 5;

interface Crate { p: PropInstance; t: number; life: number; thrown?: boolean }

export class Stage {
  private dummy_: Enemy | null = null;
  private crates: Crate[] = [];
  private dropT = 0;
  private throwT = 0;
  // Where the latest dropped crate will land, for the beacon.
  landing: THREE.Vector3 | null = null;

  constructor(private game: Game) {}

  // The training dummy, put up if it is not standing.
  dummy(): Enemy {
    const g = this.game;
    if (this.dummy_ && !this.dummy_.disposed && g.encounters.enemies.includes(this.dummy_)) return this.dummy_;
    this.dummy_ = g.encounters.spawn('dummy', DUMMY_SPOT.clone());
    return this.dummy_;
  }

  // Everything the dummy has taken since it was put up.
  get dealt(): number { return this.dummy_?.damageTaken ?? 0; }

  takeDown(): void {
    const e = this.dummy_, list = this.game.encounters.enemies;
    this.dummy_ = null;
    if (!e) return;
    const i = list.indexOf(e);
    if (i >= 0) list.splice(i, 1);
    e.dispose();
  }

  // A crate at rest on the ground, kept until the step ends.
  place(at: THREE.Vector3): PropInstance {
    const p = this.game.props.spawn('crate', at.clone().setY(at.y + 0.5));
    this.crates.push({ p, t: 0, life: Infinity });
    return p;
  }

  // One crate at a time falls over where the player aims, so the catch is
  // about timing and facing and never about walking to a spot.
  drop(dt: number): void {
    const g = this.game;
    if (this.crates.some((c) => c.life === CRATE_LIFE && c.t < CRATE_LIFE - 2 && c.p.body.translation().y > c.p.half.y + 0.3) || (this.dropT -= dt) > 0) return;
    const dir = g.cam.aimDirection().setY(0);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
    const at = g.player.position.clone().addScaledVector(dir.normalize(), 2.4).setY(g.player.position.y + DROP_HEIGHT);
    const p = g.props.spawn('crate', at);
    p.body.setLinvel({ x: 0, y: -1.5, z: 0 }, true);
    g.audio.play('prop.drop', { at });
    this.crates.push({ p, t: 0, life: CRATE_LIFE });
    this.dropT = DROP_EVERY;
    this.landing = at.clone().setY(g.player.position.y);
  }

  // A crate thrown at the player's chest from over the dummy, as a thug would throw it.
  pitch(dt: number): void {
    const g = this.game;
    if ((this.throwT -= dt) > 0) return;
    this.throwT = THROW_EVERY;
    const e = this.dummy();
    const me = g.player.position;
    const away = e.position.clone().sub(me).setY(0);
    if (away.lengthSq() < 1e-4) away.set(0, 0, -1);
    const from = e.position.clone().addScaledVector(away.normalize(), 0.9).setY(e.position.y + 2.6);
    const to = me.clone().setY(me.y + 1.2);
    const T = THREE.MathUtils.clamp(from.distanceTo(to) / THROW_SPEED, 0.45, 1.1);
    const p = g.props.spawn('crate', from);
    p.body.setLinvel({ x: (to.x - from.x) / T, y: (to.y - from.y + 0.5 * GRAVITY * T * T) / T, z: (to.z - from.z) / T }, true);
    p.body.setAngvel({ x: 2, y: 1, z: 0 }, true);
    g.audio.play('prop.drop', { at: from });
    this.crates.push({ p, t: 0, life: CRATE_LIFE, thrown: true });
  }

  // The step is over: its crates go a moment later, and the dummy goes unless the next step needs it.
  leave(keepDummy: boolean): void {
    for (const c of this.crates) { c.life = CRATE_LIFE; c.t = Math.max(c.t, CRATE_LIFE - 2); }
    this.dropT = 1.5;
    this.throwT = 1.2;
    this.landing = null;
    if (!keepDummy) this.takeDown();
  }

  // Clears the crates that have had their turn. One held by a Technique
  // (kinematic) waits until it is let go; one sealed away is the player's now.
  update(dt: number): void {
    const g = this.game;
    this.crates = this.crates.filter((c) => !c.p.sealed);
    for (const c of this.crates) c.t += dt;
    // A thrown crate that has come to rest goes at once: the catch is for one
    // in flight, and one lying on the aim line would be sealed first.
    const resting = (c: Crate) => { if (!c.thrown || c.t < 0.8) return false; const v = c.p.body.linvel(); return Math.hypot(v.x, v.y, v.z) < 1; };
    const gone = this.crates.filter((c) => !c.p.alive || ((c.t > c.life || resting(c)) && !c.p.body.isKinematic()));
    for (const c of gone) g.props.remove(c.p);
    if (gone.length) this.crates = this.crates.filter((c) => !gone.includes(c));
  }

  clear(): void {
    for (const c of this.crates) this.game.props.remove(c.p);
    this.crates = [];
    this.landing = null;
    this.takeDown();
  }
}

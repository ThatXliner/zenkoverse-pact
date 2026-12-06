import * as THREE from 'three';
import type { TechniqueKit, AbilityContext } from '../kit';
import type { Game } from '../../app/game';
import { signGesture, gestureSet, rangeFor, targetsAllowed, propsInCone, damageProp } from './shared';
import type { Pact } from '../../pacts/schema';
import type { KeySlot } from '../../pacts/slots';
import type { Enemy } from '../../combat/enemies';
import type { PropInstance } from '../../world/props';
import { WALK, PLAYER_HEIGHT, PLAYER_RADIUS, type Footing } from '../../player/controller';
import { GROUP_WORLD, GROUP_PROP, GROUP_PLAYER, groups, RAPIER } from '../../physics/world';
import { surfaceAt, type Surface } from '../../audio/surfaces';
import { suriashi, showStation } from '../../drills/suriashi';

// Friction (摩): the user sets how hard their own skin grips. Never the
// floor's, never an opponent's: only where the skin touches. Raised, a hand
// cannot slip and the soles hold a wall; lowered, the soles let go and the
// body slides on whatever speed it had, with no brakes and little steering.
// The grip is only as strong as the wrist behind it, and wet skin slips.
//
// The body is always in one stance, which decides its footing each frame:
//   feet     ordinary walking (with Open Hand held, planted dead)
//   glide    Slip held: the soles let go on the floor
//   stride   a Railstep catch: the planted foot carries the speed a beat,
//            for the next press of Slip to glide on
//   wall     the soles on a built face: running up or along it, hanging,
//            skating or dropping down it, perched with Open Hand
//   ceiling  Open Hand's palms under an overhang, hand over hand
//   flight   in the air off a wall or a kick, keeping its speed
//   dive     dropping from a wall onto a body below, to pin it
// Railstep is no Ability: it is Slip's release timed into a turn, found
// and practised (see `release`).

const COLOR = 0xe0a96d;
const INK = 0x17110c;

// How long the skin stays wet after the water (or the Kuroda's fuel), seconds.
const WET_SECONDS = 5;
// How much of a slide's speed the floor takes each second, by what it is.
// Loose dust and water stop it; polished boards and ice barely touch it.
const DRAG: Record<Surface, number> = { ice: 0.03, wet: 0.12, wood: 0.18, tile: 0.22, stone: 0.26, grass: 0.9, gravel: 2.4, sand: 2.4, water: 4 };
const AIR_DRAG = 0.12;
// Slip's push from a standstill, m/s, before Output; a tapped Slip glides at
// least this long. Soles that caught less than `rest` seconds ago have no
// push in them: only Railstep's timed catch gives speed back.
const PUSH = { speed: 8.5, rest: 0.6 }, GLIDE_MIN = 0.22;
// The least a dead stop plants the feet for, however briefly Open Hand is held.
const PLANT_SECONDS = 0.25;
// Railstep. A release of Slip counts when the glide has run `early` to
// `late` seconds and the keys steer `minTurn` to `maxTurn` radians off the
// way the body is going: the speed turns up to `turn` radians toward them
// and gains `kick` m/s, less as it nears `cap`. The planted foot carries it
// `stride` seconds for the next press. Any other release brakes to `brake`.
const RAIL = { early: 0.15, late: 1.1, minTurn: 0.26, maxTurn: 1.75, turn: 1.05, kick: 4, cap: 20, stride: 0.34, brake: 0.5 };
// Walls. The soles catch a built face met at `catch` m/s or more; the run
// up it starts at `runUp` m/s up per m/s into it (`leap` from the air, so a
// kick across a gap gains a storey, not the whole wall) and dies at `fall` m/s².
// Holding on, the body climbs at `climb` m/s and shuffles at `side`; Slip
// skates along it at `skate` or drops down it at `drop`; wet skin or a wet
// face skids down at `skid`. A kick leaves at `kickOut` out and `kickUp` up.
const WALL = { reach: 0.5, catch: 3.0, runUp: 1.0, leap: 0.45, fall: 5, climb: 1.6, side: 2.2, skate: 7.5, drop: 8, skid: 3.5, kickOut: 6.5, kickUp: 6.8, run: 1.2 };
// Skin a second: on a wall (a still perch on Open Hand costs nothing), gliding, and moving on a ceiling.
const DRAIN = { wall: 14, glide: 6, hang: 10 };
// The palms reach a ceiling this far above the head and hang the body this far below it.
const HANG = { reach: 0.75, drop: 0.45, speed: 1.6 };
// A pin holds a body this long (on the freeze's chain), and breaks when the holder is this far off.
const PIN = { floor: 1.3, wall: 1.0, reach: 2.2 };
// A body or a prop heavier than these costs the wrist to hold (health).
const HEAVY_BUILD = 1.1, HEAVY_MASS = 25;
// Faces the soles and palms can take: built ones, never the bare ground.
// A wet face (the bath house's tiles) or a dusty one (the viaduct's grimed
// concrete) takes them but will not hold them: they skid down it.
const BUILT = new Set(['stone', 'wood', 'tile', 'metal', 'wet', 'dust']);

const catalogue: Pact[] = [
  { id: 'friction.grip', technique: 'friction', name: 'Grip', slot: 'primary', grant: { shape: 'grip', behaviors: ['carry'] }, clauses: [
    { kind: 'restrict', restriction: { param: 'range', value: 'touch' } }, { kind: 'restrict', restriction: { param: 'target', value: 'single' } }] },
  { id: 'friction.slip', technique: 'friction', name: 'Slip', slot: 'secondary', grant: { shape: 'slip', behaviors: ['glance'] }, clauses: [
    { kind: 'restrict', restriction: { param: 'body', value: 'barefoot' } }] },
  { id: 'friction.open-hand', technique: 'friction', name: 'Open Hand', slot: 'secondary', grant: { shape: 'openHand' }, clauses: [
    { kind: 'restrict', restriction: { param: 'duration', value: 'held' } }, { kind: 'restrict', restriction: { param: 'body', value: 'bothHands' } }] },
  { id: 'friction.soles', technique: 'friction', name: 'Soles', slot: 'passive', grant: { shape: 'soles' }, clauses: [
    { kind: 'restrict', restriction: { param: 'target', value: 'self' } }] },
];

// ---------------------------------------------------------------- state
interface Face { point: THREE.Vector3; normal: THREE.Vector3; slick: 'wet' | 'dust' | null }
// `feet` holds the soles' last two marked positions, so each stroke overlaps the last.
interface Marks { feet: [THREE.Vector3, THREE.Vector3][] | null; mark: number; sound: number }
type Stance =
  | { kind: 'feet' }
  | { kind: 'glide'; age: number; potency: number; glance: boolean; hit: Set<Enemy> }
  | { kind: 'stride'; left: number; potency: number; glance: boolean }
  | { kind: 'wall'; normal: THREE.Vector3; vy: number; along: number; age: number; print: number; skate: boolean; drop: boolean }
  | { kind: 'ceiling'; move: THREE.Vector3 }
  | { kind: 'flight' }
  | { kind: 'dive'; e: Enemy; t: number; potency: number };
interface Hold { e: Enemy; left: number; carry: number; all: boolean; potency: number }
// A body held down on the floor or pressed to a wall, where `at` is.
interface Pinned { e: Enemy; at: THREE.Vector3; on: 'floor' | 'wall' }
// `at` is where the body stood last frame and `dt` that frame's length: the
// body moves after this kit's tick, so a frame's distance is read the next.
interface Thrown { e: Enemy; t: number; potency: number; dir: THREE.Vector3; at: THREE.Vector3; dt: number; mark: number }
interface Flung { prop: PropInstance; t: number; potency: number; hit: Set<Enemy> }

const FEET: Stance = { kind: 'feet' };
let stance: Stance = FEET;
// Open Hand held (both palms open), and how long a tapped one still holds.
let palms: { left: number; held: boolean } | null = null;
// Slip as last cast: the key that holds the soles let go, and what the cast carried.
let slip: { key: KeySlot | null; potency: number; glance: boolean } = { key: null, potency: 1, glance: false };
const marks: Marks = { feet: null, mark: 0, sound: 0 };
const holds: Hold[] = [];
const pins: Pinned[] = [];
const thrown: Thrown[] = [];
const flung: Flung[] = [];
let wet = 0;
// Game time the soles last caught out of a glide.
let caughtAt = -Infinity;
// Out of Skin on a wall: the soles cannot catch again until the feet are down.
let spent = false;
// The face last kicked off, which the soles skip for a moment.
let kicked: { normal: THREE.Vector3; left: number } | null = null;

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const flatOf = (v: THREE.Vector3): THREE.Vector3 => { const f = v.clone().setY(0); return f.lengthSq() > 1e-6 ? f.normalize() : new THREE.Vector3(0, 0, -1); };
const planar = (v: THREE.Vector3): number => Math.hypot(v.x, v.z);
const aimFlat = (g: Game): THREE.Vector3 => flatOf(g.cam.aimDirection());
const control = (g: Game): number => g.mastery.get('friction', 'control');
const tangentOf = (n: THREE.Vector3): THREE.Vector3 => new THREE.Vector3(-n.z, 0, n.x);
const tagOf = (c: RAPIER.Collider): string | undefined => (c as RAPIER.Collider & { surfaceTag?: string }).surfaceTag;

// The wrist pays for a hold on something heavy: the grip does not slip, the joint takes it.
function wrist(g: Game, heavy: number): void {
  if (heavy <= 0) return;
  g.combat.hurtPlayer(heavy * (1 - g.mastery.get('friction', 'tolerance') * 0.5), { self: true });
  g.audio.play('friction.wrist', { at: g.player.eye() });
}

// A grip that did not take: the hand skids off with a squeal.
function slipOff(g: Game, at: THREE.Vector3, dir: THREE.Vector3): void {
  g.vfx.trail([at.clone().addScaledVector(dir, 0.3), at.clone(), at.clone().addScaledVector(dir, -0.5).add(new THREE.Vector3(0, -0.15, 0))], COLOR, 0.12, 0.25);
  g.vfx.glint(at, 0.35, 0.18);
  g.audio.play('friction.slips', { at });
}

// ---------------------------------------------------------------- faces
// A face the skin can hold, `reach` along `dir` from `from`. Only a built
// face takes it: plaster, stone, timber, tile, never the bare ground. And
// only one that is there to touch: the walls that keep everyone inside a
// place and the rails nobody can see are colliders with nothing drawn on
// them, so the skin finds nothing there (see `drawn`).
function faceAt(g: Game, from: THREE.Vector3, dir: THREE.Vector3, reach: number): Face | null {
  const hit = g.physics.castRay(from, dir, reach, GROUP_WORLD, g.player.body);
  if (!hit || hit.toi <= 0) return null;
  const tag = tagOf(hit.collider);
  if (!tag || !BUILT.has(tag) || Math.abs(hit.normal.y) >= 0.4 || g.physics.unseen.has(hit.collider.handle)) return null;
  if (!drawn(g, from, dir, hit.toi, hit.collider)) return null;
  return { point: hit.point, normal: flatOf(hit.normal), slick: tag === 'wet' || tag === 'dust' ? tag : null };
}

// The underside of something built within the palms' reach over the head:
// the height of it, or null.
function ceilingOver(g: Game): number | null {
  const p = g.player;
  const from = p.position.clone().add(new THREE.Vector3(0, PLAYER_HEIGHT - 0.05, 0));
  const hit = g.physics.castRay(from, UP, HANG.reach + HANG.drop, GROUP_WORLD, p.body);
  if (!hit || hit.toi <= 0 || hit.normal.y > -0.6 || g.physics.unseen.has(hit.collider.handle)) return null;
  return drawn(g, from, UP, hit.toi, hit.collider) ? hit.point.y : null;
}

// How far the feet are above whatever is under them (up to 60 m).
function heightOf(g: Game): number {
  const p = g.player;
  const hit = g.physics.castRay(p.position.clone().add(new THREE.Vector3(0, 0.05, 0)), DOWN, 60, GROUP_WORLD | GROUP_PROP, p.body);
  return hit ? Math.max(0, p.position.y - hit.point.y) : 60;
}

// Whether something is drawn where the ray met a collider, read once per
// collider and half metre (a wall's collider can rise past what is drawn of
// it) and kept for as long as the collider is. A piece the top-down cutaway
// has faded out of the way is still there.
const DRAWN = new WeakMap<object, Map<number, boolean>>();
const SEEN = new THREE.Raycaster();
function drawn(g: Game, from: THREE.Vector3, dir: THREE.Vector3, toi: number, collider: object): boolean {
  let byPlace = DRAWN.get(collider);
  if (!byPlace) DRAWN.set(collider, byPlace = new Map());
  const at = from.clone().addScaledVector(dir, toi);
  const key = Math.round(at.y * 2) * 1e6 + Math.round(at.x * 2) * 1e3 + Math.round(at.z * 2);
  const known = byPlace.get(key);
  if (known !== undefined) return known;
  SEEN.set(from, dir);
  SEEN.near = Math.max(0, toi - 0.3);
  SEEN.far = toi + 0.3;
  SEEN.camera = g.renderer.camera;
  const shown = (o: THREE.Object3D | null): boolean => { for (; o; o = o.parent) if ((!o.visible && !('cutaway' in o.userData)) || o === g.avatar.root) return false; return true; };
  const there = SEEN.intersectObject(g.renderer.scene, true).some((i) => (i.object as THREE.Mesh).isMesh && shown(i.object));
  byPlace.set(key, there);
  return there;
}

// ---------------------------------------------------------------- Grip
function seize(ctx: AbilityContext): number {
  const g = ctx.game, p = g.player;
  // Off the floor, the hands go for a body below: the body drops onto it.
  if ((stance.kind === 'wall' || stance.kind === 'ceiling' || stance.kind === 'flight') && heightOf(g) > 1) {
    const e = bodyBelow(g, ctx.aim);
    if (e) {
      stance = { kind: 'dive', e, t: 0, potency: ctx.potency };
      g.audio.play('friction.push', { at: p.position, pitch: 0.8 });
      return 1;
    }
  }
  const flat = flatOf(ctx.dir);
  const reach = 1.5 + rangeFor(ctx, 1.4);
  const allow = targetsAllowed(ctx);
  const hand = p.eye().addScaledVector(flat, 0.7).add(new THREE.Vector3(0, -0.35, 0));
  const carry = planar(p.velocity);
  const e = allow.people ? g.techniques.enemiesInCone(p.eye(), flat, reach, 0.75).filter((x) => x.gripped <= 0).sort((a, b) => a.position.distanceTo(p.position) - b.position.distanceTo(p.position))[0] : undefined;
  if (e) {
    const at = e.center();
    // A body with a wall at its back goes against the wall and stays there.
    const back = faceAt(g, at, flatOf(e.position.clone().sub(p.position)), 1.6);
    // A wet hand, or a body the chain of holds has run out on, will not stay held.
    const held = wet > 0 ? 0 : e.grip(back ? PIN.wall : 0.32);
    if (held <= 0) {
      slipOff(g, at, flat);
      g.combat.hitEnemy(e, 5 * ctx.potency, { from: p.position, knock: 2.5, kind: 'kinetic' });
      return 1;
    }
    wrist(g, e.isBoss ? 6 : (e.def.build ?? 1) > HEAVY_BUILD ? 3 : 0);
    if (back) { pinToWall(g, e, back, ctx.potency); return 1; }
    g.combat.hitEnemy(e, 7 * ctx.potency, { from: p.position, stagger: false, kind: 'kinetic' });
    holds.push({ e, left: Math.min(held, 0.15), carry, all: ctx.behaviors.includes('carry'), potency: ctx.potency });
    g.vfx.ring(at, COLOR, 0.12, 0.7, 0.22, flat);
    g.vfx.glint(at, 0.45, 0.16);
    g.audio.play('friction.grip', { at });
    return 1;
  }
  const prop = allow.props ? propsInCone(g, p.eye(), flat, reach, 0.8).sort((a, b) => a.mesh.position.distanceTo(p.position) - b.mesh.position.distanceTo(p.position))[0] : undefined;
  if (prop) {
    // The prop's material decides how it leaves the hand.
    const response = prop.def.traits.map((t) => friction.traits[t]).find((f) => f) ?? ((pr: PropInstance, c: AbilityContext) => fling(c, pr, 1));
    response(prop, ctx);
    return 1;
  }
  g.vfx.trail([hand.clone().addScaledVector(flat, -0.3), hand, hand.clone().addScaledVector(flat, 0.6)], INK, 0.16, 0.14);
  g.audio.play('friction.grip.whiff');
  return 0;
}

// The body below the feet nearest where the player aims (or the nearest, without an aim), within a drop's reach.
function bodyBelow(g: Game, aim: THREE.Vector3 | null): Enemy | undefined {
  const p = g.player.position;
  const to = aim ?? p;
  return g.techniques.enemiesInSphere(p, 9)
    .filter((e) => e.gripped <= 0 && e.def.ai !== 'rival' && p.y - e.position.y > 0.6 && Math.hypot(e.position.x - p.x, e.position.z - p.z) < 5)
    .sort((a, b) => a.position.distanceTo(to) - b.position.distanceTo(to))[0];
}

// The skin does not let go of the body, and the wall behind it does not move.
function pinToWall(g: Game, e: Enemy, face: Face, potency: number): void {
  const at = face.point.clone().addScaledVector(face.normal, 0.45).setY(e.position.y + 0.3);
  pins.push({ e, at, on: 'wall' });
  // The holder steps in to arm's length.
  const p = g.player, to = at.clone().sub(p.position).setY(0);
  if (to.length() > 1) p.lunge(to.setLength(to.length() - 0.95), 0.12);
  g.combat.hitEnemy(e, 10 * potency, { from: e.position.clone().addScaledVector(face.normal, 1), stagger: false, kind: 'kinetic' });
  const c = face.point.clone().setY(e.center().y);
  g.vfx.ring(c.clone().addScaledVector(face.normal, 0.04), COLOR, 0.2, 1.3, 0.3, face.normal);
  g.vfx.burst(c, 6, 'debris', 3, undefined, face.normal);
  g.cam.shake(0.15);
  g.audio.play('friction.slam', { at: c });
}

// The drop lands: the body under it goes down and stays down.
function pinToFloor(g: Game, e: Enemy, potency: number): void {
  const p = g.player;
  const fall = Math.max(0, -p.velocity.y);
  const held = wet > 0 ? 0 : e.grip(PIN.floor);
  g.combat.hitEnemy(e, (12 + fall * 1.5) * potency, { from: e.position.clone().add(new THREE.Vector3(0.01, 3, 0)), knock: held > 0 ? 4.5 : 3, lift: 0, kind: 'kinetic', heavy: true });
  const at = e.position.clone();
  if (held > 0) { pins.push({ e, at, on: 'floor' }); wrist(g, e.isBoss ? 6 : (e.def.build ?? 1) > HEAVY_BUILD ? 3 : 0); }
  else slipOff(g, e.center(), DOWN);
  const floor = at.clone().add(new THREE.Vector3(0, 0.05, 0));
  g.vfx.ring(floor, COLOR, 0.3, 1.8, 0.35);
  g.vfx.burst(floor, 10, 'debris', 4);
  g.cam.shake(0.3);
  g.audio.play('friction.slam', { at: floor });
}

function tickPins(g: Game): void {
  const p = g.player;
  for (let i = pins.length - 1; i >= 0; i--) {
    const pin = pins[i]!, e = pin.e;
    // The hold is the holder's: walk off and it ends.
    if (!e.alive || e.gripped <= 0 || Math.hypot(p.position.x - pin.at.x, p.position.z - pin.at.z) > PIN.reach) { e.letGo(); pins.splice(i, 1); continue; }
    const d = pin.at.clone().sub(e.position);
    e.velocity.set(d.x * 14, d.y * 14 + 0.34, d.z * 14);
  }
}

// A prop seized and thrown, at the aim, with the thrower's speed in it.
function fling(ctx: AbilityContext, prop: PropInstance, k: number): void {
  const g = ctx.game, p = g.player;
  const dir = aimFlat(g);
  if (wet > 0 && prop.def.traits.includes('metal')) { slipOff(g, prop.mesh.position.clone(), dir); g.props.push(prop, dir.clone().multiplyScalar(prop.def.mass * 2)); return; }
  const speed = (9 + planar(p.velocity) * (ctx.behaviors.includes('carry') ? 1 : 0.6)) * k;
  g.props.launch(prop, dir.clone().multiplyScalar(speed).add(new THREE.Vector3(0, 2.2, 0)));
  prop.body.setAngvel({ x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 8, z: (Math.random() - 0.5) * 8 }, true);
  flung.push({ prop, t: 1.6, potency: ctx.potency, hit: new Set() });
  wrist(g, prop.def.mass > HEAVY_MASS ? 3 : 0);
  const at = prop.mesh.position.clone();
  g.vfx.ring(at, COLOR, 0.15, 0.9, 0.22, dir);
  g.vfx.trail([at.clone().addScaledVector(dir, -1.2).add(new THREE.Vector3(0, 0.4, 0)), at, at.clone().addScaledVector(dir, 1.4)], COLOR, 0.3, 0.2);
  g.audio.play('friction.throw', { at });
}

// The hold runs out and the body goes where the aim points, carrying the
// thrower's speed: a grip that cannot slip passes all of it on.
function throwBody(g: Game, h: Hold): void {
  const e = h.e, p = g.player;
  e.letGo();
  if (!e.alive) return;
  const dir = aimFlat(g);
  const carry = Math.max(h.carry, planar(p.velocity)) * (h.all ? 1 : 0.6);
  const v = 9 + carry;
  const from = e.position.clone().addScaledVector(dir, -1);
  g.combat.hitEnemy(e, (12 + v * 1.6) * h.potency, { from, knock: v, lift: 1.6, kind: 'kinetic', heavy: v > 11 });
  thrown.push({ e, t: 1.6, potency: h.potency, dir, at: e.position.clone(), dt: 0, mark: 0 });
  const c = e.center();
  const side = new THREE.Vector3().crossVectors(dir, UP).normalize();
  g.vfx.trail([c.clone().addScaledVector(side, 0.9).add(new THREE.Vector3(0, 0.5, 0)), c.clone().addScaledVector(dir, -0.2), c.clone().addScaledVector(dir, 1.2).add(new THREE.Vector3(0, -0.3, 0))], COLOR, 0.42, 0.22);
  g.renderer.speed(dir, 0.5, 0.2);
  g.cam.kick({ fov: 6, roll: -0.03 });
  g.audio.play('friction.throw', { at: c });
}

function tickHolds(g: Game, dt: number): void {
  const p = g.player;
  for (let i = holds.length - 1; i >= 0; i--) {
    const h = holds[i]!;
    if (!h.e.alive) { h.e.letGo(); holds.splice(i, 1); continue; }
    // Held, the body is hauled to the hand, a little off its feet.
    const hand = p.position.clone().addScaledVector(aimFlat(g), 1.05);
    const pull = hand.sub(h.e.position);
    h.e.velocity.set(pull.x * 14, (p.position.y + 0.12 - h.e.position.y) * 12, pull.z * 14).clampLength(0, 12);
    h.left -= dt;
    if (h.left <= 0) { holds.splice(i, 1); throwBody(g, h); }
  }
}

// A thrown body skids along the floor, leaving marks, and if something
// stops it short (a wall, another body) the stop is a blow of its own.
function tickThrown(g: Game, dt: number): void {
  for (let i = thrown.length - 1; i >= 0; i--) {
    const th = thrown[i]!, e = th.e;
    th.t -= dt;
    if (!e.alive || th.t <= 0) { thrown.splice(i, 1); continue; }
    const moved = th.dt > 0 ? Math.hypot(e.position.x - th.at.x, e.position.z - th.at.z) / th.dt : Infinity;
    const meant = planar(e.velocity);
    if (meant > 5 && moved < meant * 0.4) {
      const hit = Math.min(14, meant);
      g.combat.hitEnemy(e, hit * 2.4 * th.potency, { from: e.position.clone().addScaledVector(th.dir, 1), stagger: true, kind: 'kinetic', heavy: hit > 9 });
      for (const o of g.techniques.enemiesInSphere(e.position, 1.4)) if (o !== e) g.combat.hitEnemy(o, hit * 1.5 * th.potency, { from: e.position, knock: hit * 0.6, lift: 1.5, kind: 'kinetic' });
      e.velocity.x = -th.dir.x * 1.5; e.velocity.z = -th.dir.z * 1.5;
      const c = e.center().addScaledVector(th.dir, 0.4);
      g.vfx.ring(c, COLOR, 0.3, 1.9, 0.32, th.dir.clone().negate());
      g.vfx.burst(c, 9, 'debris', 4.5, undefined, th.dir.clone().negate());
      g.cam.shake(0.3);
      g.audio.play('friction.slam', { at: c });
      thrown.splice(i, 1);
      continue;
    }
    // Skid marks under a body sliding on the floor.
    th.mark -= dt;
    if (e.grounded && meant > 2.5 && th.mark <= 0) {
      const y = e.position.y + 0.03;
      g.vfx.trail([th.at.clone().setY(y), e.position.clone().setY(y)], INK, 0.22, 0.9);
      th.mark = 0.05;
    }
    th.at.copy(e.position);
    th.dt = dt;
  }
}

// A thrown prop that reaches a body knocks it down; one that hits a wall hard enough breaks.
function tickFlung(g: Game, dt: number): void {
  for (let i = flung.length - 1; i >= 0; i--) {
    const f = flung[i]!;
    f.t -= dt;
    if (!f.prop.alive || f.t <= 0) { flung.splice(i, 1); continue; }
    const v = f.prop.body.linvel();
    const speed = Math.hypot(v.x, v.y, v.z);
    if (speed < 4) continue;
    const at = f.prop.mesh.position;
    for (const e of g.techniques.enemiesInSphere(at, 1.0)) {
      if (f.hit.has(e)) continue;
      f.hit.add(e);
      g.combat.hitEnemy(e, (6 + f.prop.def.mass * speed * 0.06) * f.potency, { from: at.clone().sub(new THREE.Vector3(v.x, 0, v.z).normalize()), knock: Math.min(9, speed * 0.6), lift: 2, kind: 'kinetic' });
      damageProp(g, f.prop, speed * 3, at);
    }
  }
}

// ---------------------------------------------------------------- Slip
function startGlide(ctx: AbilityContext): void {
  const g = ctx.game, p = g.player;
  const glance = ctx.behaviors.includes('glance');
  slip = { key: ctx.slot === 'passive' ? null : ctx.slot, potency: ctx.potency, glance };
  // On a wall, Slip skates along the face or drops down it (see `onWall`).
  if (stance.kind === 'wall') return;
  if (stance.kind === 'ceiling' || stance.kind === 'dive') return;
  const chained = stance.kind === 'stride';
  if (!chained && g.clock.time - caughtAt >= PUSH.rest) {
    const moving = planar(p.velocity) > 1.5;
    const dir = moving ? flatOf(p.velocity) : p.wish.lengthSq() > 0.01 ? p.wish.clone().normalize() : flatOf(ctx.dir);
    const speed = Math.max(planar(p.velocity), PUSH.speed + 3 * ctx.potency);
    p.velocity.x = dir.x * speed; p.velocity.z = dir.z * speed;
    const foot = p.position.clone().add(new THREE.Vector3(0, 0.04, 0));
    g.vfx.ring(foot, COLOR, 0.3, 1.5, 0.3);
    g.vfx.trail([foot.clone().addScaledVector(dir, -1.4), foot.clone().addScaledVector(dir, -0.4), foot], INK, 0.35, 0.4);
    g.renderer.speed(dir, 0.8, 0.25);
    g.audio.play('friction.push', { at: p.position });
  }
  stance = { kind: 'glide', age: 0, potency: ctx.potency, glance, hit: new Set() };
  // The soles let go this frame, before the walk can brake the push.
  p.footing = slideFooting(g);
  g.mastery.gainPassive('friction', 'control', 0.003);
}

// The soles on the move: two skid marks drawn behind them, the dust a dusty
// floor gives up, the hiss, and speed lines once it is fast.
function soleMarks(g: Game, dt: number): void {
  const p = g.player, s = marks;
  const sp = planar(p.velocity);
  if (!p.grounded || sp < 2) { s.feet = null; return; }
  const dir = flatOf(p.velocity);
  const side = new THREE.Vector3().crossVectors(dir, UP).normalize().multiplyScalar(0.16);
  const y = p.position.y + 0.03;
  const feet: [THREE.Vector3, THREE.Vector3] = [p.position.clone().add(side).setY(y), p.position.clone().sub(side).setY(y)];
  s.mark -= dt;
  if (!s.feet) s.feet = [feet];
  else if (s.mark <= 0) {
    for (let k = 0; k < 2; k++) g.vfx.trail([...s.feet.map((f) => f[k]!), feet[k]!], INK, 0.13, 1.4);
    const surface = surfaceAt(p.position, p.surface);
    if (surface === 'gravel' || surface === 'sand' || surface === 'grass') g.vfx.burst(p.position.clone().add(new THREE.Vector3(0, 0.1, 0)), 1, 'debris', 2, undefined, dir.clone().negate());
    s.feet = [s.feet.at(-1)!, feet];
    s.mark = 0.05;
  }
  s.sound -= dt;
  if (s.sound <= 0) { g.audio.play('friction.skid', { at: p.position, pitch: 0.8 + Math.min(0.6, sp / 25) }); s.sound = 0.24; }
  if (sp > 6.5) g.renderer.speed(dir, Math.min(0.6, 0.2 + (sp - 6.5) * 0.05), 0.12);
}

// Whatever stands in the way of a slide takes the speed: the body is bowled
// over and the slider loses most of what it had. Not while the hands are
// reaching for a grab: the grab takes the body instead, and the speed with it.
function bowl(g: Game, s: Extract<Stance, { kind: 'glide' }>): void {
  const p = g.player;
  const sp = planar(p.velocity);
  const dir = flatOf(p.velocity);
  const c = g.techniques.current;
  const reaching = !!c && !c.fired && c.ctx.shape === 'grip';
  if (sp <= 4 || reaching) return;
  for (const e of g.techniques.enemiesInSphere(p.position, 1.15)) {
    // A body in the slider's own grip rides along; it is not bowled over.
    if (s.hit.has(e) || e.state === 'knocked' || e.gripped > 0 || Math.abs(e.position.y - p.position.y) > 1.2) continue;
    s.hit.add(e);
    g.combat.hitEnemy(e, (5 + sp * 1.5) * s.potency, { from: e.position.clone().addScaledVector(dir, -1), knock: Math.min(10, sp * 0.75), lift: 1.4, kind: 'kinetic', heavy: sp > 10 });
    p.velocity.x *= 0.55; p.velocity.z *= 0.55;
    g.vfx.ring(e.center(), COLOR, 0.2, 1.3, 0.25, dir);
    g.audio.play('friction.bowl', { at: e.center() });
  }
  for (const prop of g.props.instances) {
    if (prop.mesh.position.distanceTo(p.position.clone().add(new THREE.Vector3(0, 0.5, 0))) > 1.0) continue;
    g.props.push(prop, dir.clone().multiplyScalar(prop.def.mass * sp * 0.5).add(new THREE.Vector3(0, prop.def.mass * 1.5, 0)));
  }
}

// Slick soles: steering that trained control earns, and the floor's own drag.
function slideFooting(g: Game): Footing {
  const p = g.player;
  return { kind: 'slide', steer: 1.0 + control(g) * 2.2, drag: p.grounded ? DRAG[surfaceAt(p.position, p.surface)] : AIR_DRAG };
}

// Slip let go: the soles catch. Timed into a turn, the catching foot throws
// the speed into the new heading with a small kick and carries it a beat
// for the next press (Railstep); otherwise the catch only brakes.
function release(g: Game, s: Extract<Stance, { kind: 'glide' }>): Stance {
  const p = g.player;
  const v = new THREE.Vector3(p.velocity.x, 0, p.velocity.z);
  const sp = v.length();
  const wish = p.wish;
  const turn = wish.lengthSq() > 0.04 && sp > 0.5 ? Math.atan2(v.x * wish.z - v.z * wish.x, v.x * wish.x + v.z * wish.z) : 0;
  const timed = s.age >= RAIL.early && s.age <= RAIL.late;
  const steered = Math.abs(turn) >= RAIL.minTurn && Math.abs(turn) <= RAIL.maxTurn;
  const foot = p.position.clone().add(new THREE.Vector3(0, 0.05, 0));
  caughtAt = g.clock.time;
  if (p.grounded && sp > 3 && timed && steered) {
    // The heading turns toward the keys (atan2 above is clockwise-positive
    // seen from above, the rotation about up is counter-clockwise).
    const heading = v.clone().normalize().applyAxisAngle(UP, -Math.sign(turn) * Math.min(Math.abs(turn), RAIL.turn));
    const next = sp + RAIL.kick * Math.max(0, 1 - sp / RAIL.cap);
    p.velocity.x = heading.x * next; p.velocity.z = heading.z * next;
    g.vfx.ring(foot, COLOR, 0.15, 0.9, 0.25);
    g.vfx.burst(foot, 2, 'debris', 2.5, undefined, heading.clone().negate());
    g.audio.play('friction.rail', { at: foot, pitch: 0.9 + Math.min(0.4, next / 40) });
    g.mastery.gainPassive('friction', 'control', 0.002);
    return { kind: 'stride', left: RAIL.stride, potency: s.potency, glance: s.glance };
  }
  if (p.grounded && sp > 3) {
    p.velocity.x *= RAIL.brake; p.velocity.z *= RAIL.brake;
    g.audio.play('friction.stop', { at: p.position });
  }
  return FEET;
}

// ---------------------------------------------------------------- walls
// A face ahead that the soles can take: met at speed, pushed into or carried
// into by a slide or a jump. Too low a face (under the chest) is a step the
// walk's own mantle takes.
function caught(g: Game): Face | null {
  const p = g.player;
  if (spent || p.vaulting) return null;
  const v = new THREE.Vector3(p.velocity.x, 0, p.velocity.z);
  const dir = v.lengthSq() > 1 ? v.clone().normalize() : p.wish.lengthSq() > 0.01 ? p.wish.clone().normalize() : null;
  if (!dir) return null;
  const reach = PLAYER_RADIUS + WALL.reach;
  const hip = faceAt(g, p.position.clone().add(new THREE.Vector3(0, 0.8, 0)), dir, reach);
  const chest = hip && faceAt(g, p.position.clone().add(new THREE.Vector3(0, 1.5, 0)), dir, reach);
  if (!hip || !chest) return null;
  const n = hip.normal;
  if (kicked && kicked.normal.dot(n) > 0.9) return null;
  const into = -v.dot(n);
  const pushing = p.wish.dot(n) < -0.35;
  const carried = stance.kind === 'glide' || stance.kind === 'stride' || !p.grounded;
  return into >= WALL.catch && (pushing || carried) ? hip : null;
}

// The soles take the face: the speed into it becomes the run up it.
function onto(g: Game, face: Face): Stance {
  const p = g.player;
  const n = face.normal, t = tangentOf(n);
  const v = p.velocity;
  const into = Math.max(0, -(v.x * n.x + v.z * n.z));
  const along = v.x * t.x + v.z * t.z;
  const slick = wet > 0 || !!face.slick;
  const vy = slick ? Math.min(0, v.y) : (p.grounded ? WALL.runUp : WALL.leap) * into + 0.3 * Math.abs(along) + Math.max(0, v.y) * 0.5;
  const at = face.point.clone().addScaledVector(n, 0.03);
  g.vfx.ring(at.clone().setY(p.position.y + 0.3), COLOR, 0.12, 0.7, 0.3, n);
  g.audio.play(slick ? 'friction.slips' : 'friction.stop', { at });
  g.mastery.gainPassive('friction', 'control', 0.002);
  return { kind: 'wall', normal: n.clone(), vy, along: along * 0.9, age: 0, print: 0, skate: false, drop: false };
}

// Up and over the top of the face, when there is a floor up there to stand
// on and room for the body. The rails nobody can see do not stop a body
// going onto a roof, only off it.
function vaultOver(g: Game, n: THREE.Vector3): boolean {
  const p = g.player;
  const fwd = n.clone().negate();
  for (const reach of [0.75, 1.05, 1.4]) {
    const from = p.position.clone().addScaledVector(fwd, reach).add(new THREE.Vector3(0, 2.6, 0));
    const hit = g.physics.castRay(from, DOWN, 2.9, GROUP_WORLD | GROUP_PROP, p.body, true);
    if (!hit || hit.toi <= 0 || hit.normal.y < 0.7) continue;
    const rise = hit.point.y - p.position.y;
    if (rise < 0.25 || rise > 2.4) continue;
    const to = hit.point.clone().addScaledVector(fwd, 0.3);
    const shape = new RAPIER.Capsule(PLAYER_HEIGHT / 2 - PLAYER_RADIUS, PLAYER_RADIUS);
    const centre = { x: to.x, y: to.y + PLAYER_HEIGHT / 2 + 0.03, z: to.z };
    if (g.physics.world.intersectionWithShape(centre, { x: 0, y: 0, z: 0, w: 1 }, shape, undefined, groups(GROUP_PLAYER, GROUP_WORLD | GROUP_PROP), p.collider, p.body)) continue;
    p.vault(to);
    g.audio.play('friction.kick', { at: hit.point, pitch: 1.2 });
    g.vfx.ring(hit.point.clone().add(new THREE.Vector3(0, 0.04, 0)), COLOR, 0.15, 0.8, 0.3);
    return true;
  }
  return false;
}

function onWall(g: Game, w: Extract<Stance, { kind: 'wall' }>, dt: number): Stance {
  const p = g.player;
  const reach = PLAYER_RADIUS + WALL.reach + 0.1;
  const into = w.normal.clone().negate();
  const hip = faceAt(g, p.position.clone().add(new THREE.Vector3(0, 0.7, 0)), into, reach);
  const chest = faceAt(g, p.position.clone().add(new THREE.Vector3(0, 1.5, 0)), into, reach);
  const face = hip ?? chest;
  // Run off the end of the face, or down past its foot: the body is in the air.
  if (!face) return fly(g, w);
  w.normal.lerp(face.normal, 0.5).setY(0).normalize();
  const n = w.normal, t = tangentOf(n);
  const pushIn = -p.wish.dot(n), side = p.wish.dot(t), away = p.wish.dot(n);
  const slipping = slipHeld(g);
  w.age += dt;

  if (g.input.hit('jump')) return kick(g, w, face);
  const skid = wet > 0 || !!face.slick;
  if (g.techniques.resource <= 0.5 && !(palms && !skid)) return peel(g, w, face);
  if (away > 0.55 && !slipping) return fly(g, w);
  if (palms && ceilingOver(g) !== null) return HANGING();
  if (p.grounded && w.vy <= 0.05 && w.age > 0.12) return FEET;

  const perch = !!palms && !skid;
  w.skate = slipping && !skid && !perch && Math.abs(side) > 0.4;
  w.drop = slipping && !skid && !perch && !w.skate;
  if (skid) {
    w.vy = Math.max(Math.min(w.vy, 0.5) - 12 * dt, -WALL.skid);
    w.along *= Math.exp(-3 * dt);
  } else if (perch) {
    w.vy = 0; w.along = 0;
  } else if (w.drop) {
    w.vy = Math.max(w.vy - 30 * dt, -WALL.drop);
    w.along *= Math.exp(-4 * dt);
  } else if (w.skate) {
    w.vy *= Math.exp(-8 * dt);
    w.along = Math.sign(side) * Math.max(Math.abs(w.along), WALL.skate);
  } else {
    // A run up the face dies away; holding on, the keys climb it.
    const climb = pushIn > 0.2 ? pushIn * WALL.climb : 0;
    w.vy = w.vy > climb ? Math.max(climb, w.vy - WALL.fall * dt) : Math.min(climb, w.vy + 8 * dt);
    const want = side * WALL.side;
    w.along += THREE.MathUtils.clamp(want - w.along, -(Math.abs(w.along) > Math.abs(want) ? 3 : 8) * dt, (Math.abs(w.along) > Math.abs(want) ? 3 : 8) * dt);
    // Hanging at knee height with nothing asked of it, the body lets go.
    if (w.vy <= 0 && pushIn < 0.2 && Math.abs(side) < 0.2 && heightOf(g) < 0.7) return FEET;
  }
  // At the top of the face the chest is past it: over, or hang at the lip.
  if (!chest && hip && !skid && (w.vy > 0 || pushIn > 0.2)) {
    if (vaultOver(g, n)) return FEET;
    w.vy = Math.min(w.vy, 0);
  }
  if (heightOf(g) > 1.5) g.tutorial.notify('climbed');
  if (!perch) g.techniques.resource = Math.max(0, g.techniques.resource - DRAIN.wall * dt);
  // The soles leave prints as they go; wet ones streak.
  w.print -= dt;
  if (w.print <= 0 && (Math.abs(w.vy) > 0.4 || Math.abs(w.along) > 0.4)) {
    const at = face.point.clone().addScaledVector(n, 0.03).setY(p.position.y + 0.25);
    if (skid) g.vfx.trail([at.clone().add(new THREE.Vector3(0, 0.45, 0)), at], INK, 0.12, 0.8);
    else g.vfx.ring(at, INK, 0.06, 0.16, 0.9, n, 0.7);
    if (face.slick === 'dust') g.vfx.burst(at, 3, 'debris', 1.2, 0xcfc4b0, n);
    g.audio.play(skid ? 'friction.slips' : 'friction.climb', { at, pitch: w.vy > 3 ? 1.2 : 1 });
    w.print = Math.abs(w.vy) > 3 || Math.abs(w.along) > 3 ? 0.12 : 0.28;
  }
  return w;
}

// Off the face, keeping the speed it had on it.
function fly(g: Game, w: Extract<Stance, { kind: 'wall' }>): Stance {
  const p = g.player, t = tangentOf(w.normal);
  p.velocity.set(t.x * w.along + w.normal.x * 1.2, Math.min(w.vy, 4), t.z * w.along + w.normal.z * 1.2);
  return { kind: 'flight' };
}

// Jump on a wall: the soles kick off it toward the aim, and always away from the face.
function kick(g: Game, w: Extract<Stance, { kind: 'wall' }>, face: Face): Stance {
  const p = g.player, n = w.normal;
  const out = aimFlat(g);
  const d = out.dot(n);
  if (d < 0.3) out.addScaledVector(n, 0.3 - d).normalize();
  p.velocity.set(out.x * WALL.kickOut, WALL.kickUp + Math.max(0, w.vy) * 0.25, out.z * WALL.kickOut);
  kicked = { normal: n.clone(), left: 0.3 };
  const at = face.point.clone().addScaledVector(n, 0.05).setY(p.position.y + 0.3);
  g.vfx.ring(at, COLOR, 0.2, 1.1, 0.3, n);
  g.vfx.burst(at, 3, 'debris', 2.5, undefined, n);
  g.audio.play('friction.kick', { at });
  g.tutorial.notify('kicked');
  return { kind: 'flight' };
}

// Out of Skin on a wall: the soles come away, and leave some of it there.
function peel(g: Game, w: Extract<Stance, { kind: 'wall' }>, face: Face): Stance {
  spent = true;
  g.combat.hurtPlayer(4, { self: true });
  slipOff(g, face.point.clone().setY(g.player.position.y + 1), w.normal.clone().negate());
  w.vy = Math.min(w.vy, 0);
  w.along *= 0.3;
  return fly(g, w);
}

// ---------------------------------------------------------------- Open Hand
// Hanging from the palms: the body hand over hand under the ceiling, and
// only where the ceiling goes on. `move` is the velocity that carries it
// along and holds it at arm's length under the ceiling.
const HANGING = (): Stance => ({ kind: 'ceiling', move: new THREE.Vector3() });
function onCeiling(g: Game, c: Extract<Stance, { kind: 'ceiling' }>, dt: number): Stance {
  const p = g.player;
  if (!palms) return { kind: 'flight' };
  const over = ceilingOver(g);
  if (over === null) return { kind: 'flight' };
  const move = p.wish.clone().multiplyScalar(HANG.speed);
  if (move.lengthSq() > 0.01) {
    const ahead = p.position.clone().addScaledVector(p.wish.clone().normalize(), 0.45).add(new THREE.Vector3(0, PLAYER_HEIGHT - 0.05, 0));
    const hit = g.physics.castRay(ahead, UP, HANG.reach + HANG.drop + 0.3, GROUP_WORLD, p.body);
    if (!hit || hit.normal.y > -0.6) move.set(0, 0, 0);
  }
  const y = over - HANG.drop - PLAYER_HEIGHT;
  if (move.lengthSq() > 0.01) g.techniques.resource = Math.max(0, g.techniques.resource - DRAIN.hang * dt);
  if (g.techniques.resource <= 0) { palms = null; return { kind: 'flight' }; }
  c.move.set(move.x, (y - p.position.y) * 10, move.z);
  return c;
}
// ---------------------------------------------------------------- the frame
const slipHeld = (g: Game): boolean => !!slip.key && g.input.isDown(slip.key);
// Slip held through a landing or a vault: the soles stay let go on the speed the body has.
const glideOn = (): Stance => ({ kind: 'glide', age: GLIDE_MIN, potency: slip.potency, glance: slip.glance, hit: new Set() });

function step(g: Game, dt: number): Stance {
  const p = g.player;
  const s = stance;
  const sliding = slipHeld(g);
  switch (s.kind) {
    case 'feet': {
      if (p.grounded) spent = false;
      const face = caught(g);
      if (face) return onto(g, face);
      if (palms && !p.grounded && ceilingOver(g) !== null) return HANGING();
      if (sliding && p.grounded && planar(p.velocity) > 3 && !palms) return glideOn();
      return s;
    }
    case 'glide': {
      s.age += dt;
      if (palms) {
        // Fingertips and soles catch at once: the slide stops dead.
        if (planar(p.velocity) > 3) g.audio.play('friction.stop', { at: p.position });
        return FEET;
      }
      const face = caught(g);
      if (face) return onto(g, face);
      if (!sliding && s.age >= GLIDE_MIN) return release(g, s);
      // A slide that has run down to a shuffle is over: the soles catch.
      if (s.age > 0.3 && p.grounded && planar(p.velocity) < 1) return FEET;
      bowl(g, s);
      soleMarks(g, dt);
      g.techniques.resource = Math.max(0, g.techniques.resource - DRAIN.glide * dt);
      if (g.techniques.resource <= 0) return release(g, { ...s, age: 0 });
      return s;
    }
    case 'stride': {
      s.left -= dt;
      const face = caught(g);
      if (face) return onto(g, face);
      if (palms || s.left <= 0) return FEET;
      soleMarks(g, dt);
      return s;
    }
    case 'wall': return onWall(g, s, dt);
    case 'ceiling': return onCeiling(g, s, dt);
    case 'flight': {
      if (p.grounded && p.velocity.y <= 0) return sliding && planar(p.velocity) > 3 ? glideOn() : FEET;
      const face = caught(g);
      if (face) return onto(g, face);
      if (palms && ceilingOver(g) !== null) return HANGING();
      return s;
    }
    case 'dive': {
      s.t += dt;
      const e = s.e;
      const to = e.position.clone().add(new THREE.Vector3(0, 0.4, 0));
      const d = to.clone().sub(p.position);
      if (!e.alive || s.t > 0.9) return { kind: 'flight' };
      if (d.length() < 0.9 || p.grounded) {
        pinToFloor(g, e, s.potency);
        p.velocity.set(0, 0, 0);
        return FEET;
      }
      return s;
    }
  }
}

function footingOf(g: Game, s: Stance): Footing {
  const p = g.player;
  switch (s.kind) {
    case 'feet': return palms && p.grounded ? { kind: 'plant' } : WALK;
    case 'glide': return slideFooting(g);
    case 'stride': return { kind: 'slide', steer: 0, drag: DRAG[surfaceAt(p.position, p.surface)] * 0.5 };
    case 'flight': return { kind: 'slide', steer: 1.2, drag: AIR_DRAG };
    case 'ceiling': return { kind: 'cling', climb: s.move.clone() };
    case 'dive': {
      const d = s.e.position.clone().add(new THREE.Vector3(0, 0.4, 0)).sub(p.position);
      return { kind: 'cling', climb: d.setLength(Math.min(15, d.length() * 12 + 4)) };
    }
    case 'wall': {
      const t = tangentOf(s.normal);
      return { kind: 'cling', climb: new THREE.Vector3(0, s.vy, 0).addScaledVector(t, s.along).addScaledVector(s.normal, -0.6) };
    }
  }
}

// ---------------------------------------------------------------- height
// From above, a body up a wall reads only by what is under it: an ink
// shadow on the floor and a fine plumb line down to it.
let cue: { shadow: THREE.Mesh; ring: THREE.Mesh; line: THREE.Line } | null = null;
function heightCue(g: Game, on: boolean): void {
  if (!on && !cue) return;
  if (!cue) {
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 28), new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.35, depthWrite: false }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.44, 32), new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, opacity: 0.9, depthWrite: false }));
    shadow.rotation.x = ring.rotation.x = -Math.PI / 2;
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]);
    const line = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: COLOR, dashSize: 0.18, gapSize: 0.12, transparent: true, opacity: 0.9, depthWrite: false }));
    for (const m of [shadow, ring, line]) { m.renderOrder = 2; m.frustumCulled = false; g.renderer.scene.add(m); }
    cue = { shadow, ring, line };
  }
  const p = g.player;
  const hit = on ? g.physics.castRay(p.position.clone().add(new THREE.Vector3(0, 0.05, 0)), DOWN, 60, GROUP_WORLD | GROUP_PROP, p.body) : null;
  const h = hit ? p.position.y - hit.point.y : 0;
  const show = !!hit && h > 0.4 && !g.cam.isFirst;
  cue.shadow.visible = cue.ring.visible = cue.line.visible = show;
  if (!show) return;
  const floor = hit!.point.clone().add(new THREE.Vector3(0, 0.03, 0));
  const s = 0.8 + Math.min(h, 12) * 0.04;
  cue.shadow.position.copy(floor); cue.ring.position.copy(floor);
  cue.shadow.scale.setScalar(s); cue.ring.scale.setScalar(s);
  (cue.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.15, 0.38 - h * 0.015);
  cue.line.position.copy(floor);
  cue.line.scale.set(1, h, 1);
  cue.line.computeLineDistances();
  (cue.line.material as THREE.LineDashedMaterial).scale = h;
}

// ---------------------------------------------------------------- the kit
export const friction: TechniqueKit = {
  id: 'friction', name: 'Friction', glyph: '摩', color: COLOR, type: 'Bodily, Manipulation', sfx: 'キュッ',
  blurb: 'Raise or lower the grip of your own skin. A hand that cannot slip; a body that cannot stop.',
  breadth: 2,
  resource: { name: 'Skin', max: 100, regen: 11, startsFull: true, free: ['secondary'], holdDrain: 0 },
  primitive: { name: 'Friction', short: 'grab and throw', description: 'Change how hard your skin grips what it touches. Crude: the whole hand at once, and the wrist still takes the strain.' },
  parameters: ['direction', 'range', 'target', 'trigger', 'duration', 'resource', 'body'],
  shapes: {
    grip: { label: 'takes hold of a body or a prop and throws it with all your speed', short: 'seize and throw', kinds: ['primary'], description: 'A grip that cannot slip. The throw carries your own speed. A body with a wall at its back is pinned to the wall; from a wall, the grip drops you onto a body below and pins it to the floor.' },
    slip: { label: 'lets go of the ground and slides on the speed you have', short: 'slide, no brakes', kinds: ['secondary'], cooldown: 0.12, description: 'Held, the soles let go: you slide on the speed you have, with no brakes and little steering. What stands in the way is bowled over, and blows glance off. Let go and the soles catch. A slide that meets a wall carries up it; on a wall, Slip drops you down it or skates you along it.' },
    openHand: { label: 'holds both palms open to whatever they touch', short: 'stop dead, hang on', kinds: ['secondary'], description: 'Both palms open while it is held: a slide stops dead and a shove does not move you. The palms hang from a ceiling, and a wall holds you for nothing. No grip and no blows until they close.' },
    soles: { label: 'catch on any built face you run into', short: 'run up walls', kinds: [], description: 'Run into a wall and the soles catch: how fast you meet it decides how far up you run. Hang on, run along it, kick off it with Jump, go over the top. Every second on a wall costs Skin. Wet skin, or a wet face, skids.' },
  },
  behaviors: { carry: 'the throw carries all of your speed', glance: 'blows slide off you while you slide' },
  catalogue,
  gestures: {
    // Grip: the hand shoots out and closes on the collar, then hauls it in
    // across the body for the throw as the other arm swings out.
    primary: gestureSet(0.62, 0.22, [
      { t: 0, right: 'clawReady', left: 'guard', slow: true },
      { t: 0.2, right: 'collar', snap: true, camera: { fov: 4, pitch: 0.01 } },
      { t: 0.36, right: 'wrench', left: 'glideOut', snap: true, camera: { fov: 7, roll: -0.03 } },
      { t: 0.52, right: 'rest', left: 'rest' },
    ]),
    // Slip: a crouch's gather, then both arms thrown out low for balance as
    // the soles let go. Short, so it can be pressed again in a rhythm.
    secondary: gestureSet(0.24, 0.05, [
      { t: 0, right: 'chamber', left: 'chamber', slow: true },
      { t: 0.05, right: 'glideOut', left: 'glideOut', snap: true, camera: { fov: 6, roll: 0.02 } },
      { t: 0.2, right: 'glideOut', left: 'glideOut' },
      { t: 0.24, right: 'restLow', left: 'restLow' },
    ]),
    openHand: gestureSet(0.5, 0.18, [
      { t: 0, right: 'sealGather', left: 'sealGather', slow: true },
      { t: 0.16, right: 'wallPress', left: 'wallPress', snap: true, camera: { fov: -3, pitch: -0.01 } },
    ], true),
  },
  // The fingers hook into each other at the sternum and the elbows haul
  // against the lock, three times, and it does not give; on the release the
  // hands tear apart flat and splayed, and settle into a grab.
  sign: signGesture([
    { t: 0, right: 'sealGather', left: 'sealGather', slow: true },
    { t: 0.42, right: 'hookLock', left: 'hookLock', snap: true, camera: { fov: -3 }, event: 'seal' },
    { t: 0.62, right: 'hookPull', left: 'hookPull', snap: true, camera: { fov: -1, roll: 0.01 } },
    { t: 0.8, right: 'hookLock', left: 'hookLock' },
    { t: 0.98, right: 'hookPull', left: 'hookPull', snap: true, camera: { fov: -1, roll: -0.01 } },
    { t: 1.2, right: 'wallPress', left: 'wallPress', snap: true, camera: { fov: 7, pitch: -0.01 }, event: 'release' },
    { t: 1.42, right: 'clawReady', left: 'guard' },
  ]),
  // How a seized prop leaves the hand, by what it is made of. Anything else is thrown plainly.
  traits: {
    // Grain bites: wood leaves the hand as cleanly as a body does.
    wood: (prop, ctx) => fling(ctx, prop, 1),
    // Smooth and dense, it keeps going further; a wet hand cannot hold it at all (see fling).
    metal: (prop, ctx) => fling(ctx, prop, 1.2),
  },
  drill: suriashi,
  effects: {
    cast(ctx) {
      const g = ctx.game;
      if (ctx.shape === 'grip') {
        const hits = seize(ctx);
        g.mastery.gainPassive('friction', 'precision', 0.003);
        return { hits, hitStop: hits ? 0.04 : 0, cameraKick: { fov: 5 } };
      }
      if (ctx.shape === 'slip') {
        startGlide(ctx);
        return { cameraKick: { fov: 6, roll: 0.02 } };
      }
      if (ctx.shape === 'openHand') {
        const held = g.techniques.current?.held ?? false;
        palms = { left: held ? PLANT_SECONDS : 2.0, held };
        g.vfx.ring(g.player.eye().addScaledVector(aimFlat(g), 0.6), COLOR, 0.15, 0.7, 0.2, aimFlat(g));
        g.audio.play('friction.open', { at: g.player.position });
        return { cameraKick: { fov: -3 } };
      }
      return undefined;
    },
    hold(ctx) {
      if (ctx.shape === 'openHand' && palms) palms.left = Math.max(palms.left, PLANT_SECONDS);
    },
    release(ctx) {
      // Off a wall or a ceiling, a tapped Open Hand still lands its stop before the palms close.
      if (ctx.shape === 'openHand' && palms) { palms.held = false; palms.left = stance.kind === 'wall' || stance.kind === 'ceiling' ? 0 : Math.min(palms.left, PLANT_SECONDS); }
    },
    passive(game, dt) {
      const g = game, p = g.player;
      // Water and the Kuroda's fuel wet the skin, and wet skin will not grip.
      const surface = surfaceAt(p.position, p.surface);
      const fuel = g.encounters.enemies.some((e) => e.pour.some((q) => Math.hypot(q.x - p.position.x, q.z - p.position.z) < 1.2));
      wet = (p.grounded && (surface === 'water' || surface === 'wet')) || fuel ? WET_SECONDS : Math.max(0, wet - dt);
      // Open Hand that ended without its release (a clash took the cast) lets go too.
      if (palms?.held && !g.techniques.casting) palms.held = false;
      if (palms && !palms.held) { palms.left -= dt; if (palms.left <= 0) palms = null; }
      if (kicked) { kicked.left -= dt; if (kicked.left <= 0) kicked = null; }
      // Bodies already in flight first: one thrown this frame has not moved yet.
      tickThrown(g, dt);
      tickHolds(g, dt);
      tickPins(g);
      tickFlung(g, dt);
      if (p.vaulting) stance = FEET;
      else stance = step(g, dt);
      if (stance.kind !== 'glide' && stance.kind !== 'stride') marks.feet = null;
      p.footing = footingOf(g, stance);
      const w = stance.kind === 'wall' ? stance : null;
      g.avatar.glide = (stance.kind === 'glide' || stance.kind === 'stride') && p.grounded;
      g.avatar.wall = w ? { run: !w.drop && (w.vy > WALL.run || Math.abs(w.along) > WALL.run * 2 || w.skate) } : null;
      g.avatar.hands = stance.kind === 'ceiling' ? 'hang' : pins.some((q) => q.on === 'wall') ? 'press' : pins.length ? 'pin' : null;
      // On a wall the body faces it, here and on every other screen.
      if (w) g.bodyYaw = Math.atan2(w.normal.x, w.normal.z);
      heightCue(g, stance.kind !== 'feet' || !p.grounded);
      showStation(g, true);
    },
    refills() { return stance.kind !== 'wall' && stance.kind !== 'glide' && stance.kind !== 'ceiling'; },
    onStruck(game, amount, from) {
      if ((stance.kind !== 'glide' && stance.kind !== 'stride') || !game.player.grounded) return amount;
      // Slick skin: the blow glances and pushes the slider along instead.
      const away = game.player.position.clone().sub(from).setY(0).normalize();
      game.player.shove(away.multiplyScalar(4));
      game.vfx.glint(game.player.eye().add(new THREE.Vector3(0, -0.4, 0)), 0.5, 0.18);
      game.audio.play('friction.glance', { at: game.player.position });
      return amount * (stance.glance ? 0.35 : 0.55);
    },
    reset(game) {
      for (const h of holds) h.e.letGo();
      for (const pin of pins) pin.e.letGo();
      holds.length = 0; pins.length = 0; thrown.length = 0; flung.length = 0;
      stance = FEET; palms = null; slip = { key: null, potency: 1, glance: false }; wet = 0; spent = false; kicked = null; caughtAt = -Infinity;
      marks.feet = null;
      game.player.footing = WALK;
      game.avatar.glide = false;
      game.avatar.wall = null;
      game.avatar.hands = null;
      heightCue(game, false);
      showStation(game, false);
    },
  },
  audio: { primary: 'friction.cast', secondary: 'friction.slip.cast' },
};

// What the kit is doing, for the checks (through the ?debug hooks).
export function frictionView(): { stance: Stance['kind']; palms: boolean; wet: number; pins: number; spent: boolean; vy: number } {
  return { stance: stance.kind, palms: !!palms, wet, pins: pins.length, spent, vy: stance.kind === 'wall' ? stance.vy : 0 };
}

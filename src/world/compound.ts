import * as THREE from 'three';
import type { Assets } from '../app/assets';
import { Physics, RAPIER } from '../physics/world';
import { toon, toonify, emissive, paintedSign, faceted } from '../render/materials';
import type { PropSystem } from './props';
import type { LightPool } from '../render/lightPool';
import { mangaShading } from '../render/tone';
import { flagstones, planks, kawara, ashlar, boxUV } from './textures';
import { bakeStatic, mergeMeshes } from './batch';
import type { Zone } from './region';
import { dressCompound } from './dressing';
import { buildValley } from './valley';
import { heightAt, openness, FIELD, GROUNDS, GINKGO, FALLS, SHRINE, BRIDGE, TERRACES, tierY } from './valleyPlan';
import { waterMaterial } from './water';
import type { FreezableWater } from './region';

// One walled dojo compound, 48 by 40 metres inside the walls, every surface
// hand placed. North is -z. The training hall fills the north side and its
// flat roof is the rooftop trial's deck; a stair on its west side climbs to
// it. A plank bridge crosses from the hall roof to the storehouse roof on the
// east; from there a wall walk runs south along the east wall and west along
// the south wall to the gatehouse roof, and a stair comes down beside the
// gate. The courtyard holds the sparring ring, the koi pond and the crane.
// The gate stands open onto the valley around the walls (src/world/valley.ts).

export type ZoneId = 'hall' | 'courtyard' | 'ring' | 'storehouse' | 'gate' | 'roof'
  | 'valley' | 'field' | 'bridge' | 'grounds' | 'ginkgo' | 'falls' | 'terraces' | 'meadow' | 'shrine';
export type { Zone };
export interface Footprint { x: number; z: number; w: number; d: number; y: number }
export interface Plaque { id: string; title: string; body: string; position: THREE.Vector3; mesh: THREE.Object3D; found: boolean }

// Where the player can be put down. Every entry is a place the navigation
// registry and the debug teleport know by name. Out in the valley a place
// stands on the ground there.
const onGround = (x: number, z: number, y = heightAt(x, z)): THREE.Vector3 => new THREE.Vector3(x, y + 0.04, z);
export const SPAWN = {
  courtyard: new THREE.Vector3(-3, 0, 6),
  hall: new THREE.Vector3(-6, 0.3, -9),
  ring: new THREE.Vector3(-8, 0, 8),
  pond: new THREE.Vector3(11, 0, 15.5),
  roof: new THREE.Vector3(-10, 4.9, -12),
  store: new THREE.Vector3(20.6, 4.1, -5),
  gate: new THREE.Vector3(0, 0, 14),
  stairs: new THREE.Vector3(-17.0, 0, -2.6),
  // The valley. `field` is the clear, level ground beside the road where the Striking Posts stand.
  road: onGround(0, 28),
  field: onGround(FIELD.x, FIELD.z),
  bridge: onGround(BRIDGE.x, (BRIDGE.z0 + BRIDGE.z1) / 2, BRIDGE.rise - 0.02),
  grounds: onGround(GROUNDS.x, GROUNDS.z),
  ginkgo: onGround(GINKGO.x - 6, GINKGO.z + 2),
  falls: onGround(FALLS.x + 8, FALLS.z + 5),
  terraces: onGround(TERRACES.x1 - 4.5, TERRACES.cuts[1], tierY(0) + 0.14),
  shrine: onGround(SHRINE.x, SHRINE.toriiZ + 2.5),
};

// Palette. Flat fills; the ink and the light ramp do the rest.
export const PALETTE = {
  paving: 0xcdbb9c, pavingLine: 0xb7a486, sand: 0xe6d3ad, grass: 0x8fae58, grassFar: 0x6a8f52, path: 0xc8ad86,
  plaster: 0xf3e9d8, plasterShade: 0xe3d5c0, plinth: 0x6b6f72, stone: 0xa3a7a8, stoneDark: 0x7c8284,
  wood: 0x7a4b34, woodDark: 0x4e3024, woodLight: 0xc49a66, floor: 0xcfa875, deck: 0xa08a6c, deckLine: 0x7a6650,
  tile: 0x55688a, tileLight: 0x7f92b0, tileEdge: 0x33425a, gateWood: 0x5a3a2a, iron: 0x2a2528, water: 0x3f86b6, waterLight: 0x8ad0ea,
  lantern: 0xffb36b, mark: 0xff9a3c, hill: 0x6f93a4, hillFar: 0x8fb0bf,
} as const;

export interface World {
  group: THREE.Group;
  // The far plain and the painted hills: drawn from everywhere, even once the pass hides the compound.
  backdrop: THREE.Group;
  zones: Zone[];
  // Building outlines for the map.
  footprints: Footprint[];
  plaques: Plaque[];
  craneHook: THREE.Object3D;
  pond: { center: THREE.Vector3; radius: number; surfaceY: number };
  // Water beyond the pond that Rime can freeze into a floor (a region's canal).
  waters: FreezableWater[];
  // The stone lanterns' flames, in the compound and the valley: vapour that climbs to one catches.
  flames: THREE.Vector3[];
  // Meshes that may stand between the top-down camera and the player. A
  // mesh's `userData.cutaway` names the roof it belongs to: when one piece
  // is in the way the whole roof and what stands on it fade together.
  occluders: THREE.Mesh[];
  // Registers a roof-top dressing with the cut-away, so it fades with its roof.
  onRoof(mesh: THREE.Mesh, roof: string, ghost?: boolean): void;
  zoneAt(p: THREE.Vector3): Zone | null;
  indoorsAt(p: THREE.Vector3): number;
  // 0 inside the walls, 1 a few metres out of them.
  openAt(p: THREE.Vector3): number;
  // The valley's ground height (src/world/valleyPlan.ts).
  groundAt(x: number, z: number): number;
  update(time: number): void;
}

// Compound bounds.
const HX = 24, HZ = 20;
const WALL_H = 3.4, WALL_T = 0.6;
// The hall and its roof deck.
export const HALL = { x0: -14, x1: 14, z0: -19.6, z1: -4, floorY: 0.3, wallTop: 4.6, deckY: 4.9, overhang: 0.6 };
export const STORE = { x0: 17.4, x1: 24, z0: -9, z1: -1, wallTop: 3.8, deckY: 4.1 };
export const WALK_Y = 2.6;
export const GATE = { x0: -4.2, x1: 4.2, z0: 17.8, z1: 20.8, roofY: 3.9 };
// Where the pass's land and the low country beyond it lie (src/world/pass/plan.ts): no hill stands there.
const PASS_LAND = { x0: -40, x1: 180, z0: 100 } as const;
export const POND = { center: new THREE.Vector3(11, 0, 11), radius: 2.75, surfaceY: -0.15, floorY: -0.9, hole: 2.6 };
// The quench on the pond's west rim, where Heat's drill sets iron out to
// temper: the mark the student stands on, an anvil block beside it, and three
// stands on the rim stones facing it.
export const QUENCH = {
  station: new THREE.Vector3(5.6, 0, 11),
  anvil: new THREE.Vector3(5.2, 0, 9.3),
  stands: [Math.PI * 0.83, Math.PI, Math.PI * 1.17].map((a) => new THREE.Vector3(POND.center.x + Math.cos(a) * 3.3, 0.25, POND.center.z + Math.sin(a) * 3.3)),
};

export function buildCompound(assets: Assets, physics: Physics, scene: THREE.Scene, props: PropSystem, lights: LightPool): World {
  const g = new THREE.Group();
  scene.add(g);
  const zones: Zone[] = [];
  const plaques: Plaque[] = [];
  const occluders: THREE.Mesh[] = [];
  const footprints: Footprint[] = [];
  const animated: { update(time: number): void }[] = [];
  const flames: THREE.Vector3[] = [];

  const paving = toon(0xffffff, { map: flagstones(PALETTE.paving, PALETTE.pavingLine, 0xa08d70) });
  paving.map!.repeat.set(12, 10);
  const floorMat = toon(0xffffff, { map: planks(PALETTE.floor, 0xbd9765, 0x9a7a4e, 8) });
  floorMat.map!.repeat.set(7, 4);
  const deckMat = toon(0xffffff, { map: planks(PALETTE.deck, 0x958065, PALETTE.deckLine) });
  deckMat.map!.repeat.set(7, 4);
  const plaster = toon(PALETTE.plaster);
  const plinth = toon(PALETTE.plinth);
  const stone = toon(PALETTE.stone);
  const stoneDark = toon(PALETTE.stoneDark);
  const wood = toon(PALETTE.wood);
  const woodDark = toon(PALETTE.woodDark);
  const woodLight = toon(PALETTE.woodLight);
  // Roof tile reads as tile from above: channels down the slope, tiled in metres.
  const tile = toon(0xffffff, { map: kawara(PALETTE.tile, PALETTE.tileLight, PALETTE.tileEdge) });
  const tileEdge = toon(PALETTE.tileEdge);
  const gateWood = toon(PALETTE.gateWood);
  const iron = toon(PALETTE.iron);
  const sand = toon(PALETTE.sand);
  const grass = toon(PALETTE.grass);
  const grassFar = toon(PALETTE.grassFar);
  const path = toon(PALETTE.path);
  const lanternMat = emissive(PALETTE.lantern, 2.4);
  const markMat = emissive(PALETTE.mark, 1.0);

  const tag = (col: RAPIER.Collider, surface: string): RAPIER.Collider => { (col as RAPIER.Collider & { surfaceTag?: string }).surfaceTag = surface; return col; };
  // A box with a matching collider. `y` is the centre.
  const slab = (mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, opts: { rotY?: number; rotX?: number; rotZ?: number; surface?: string; shadow?: boolean; collide?: boolean; occluder?: boolean | string; ghost?: boolean; receive?: boolean; uv?: number; uvSwap?: boolean } = {}): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (opts.uv) boxUV(geo, opts.uv, opts.uvSwap);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(opts.rotX ?? 0, opts.rotY ?? 0, opts.rotZ ?? 0);
    m.receiveShadow = opts.receive ?? true;
    m.castShadow = opts.shadow ?? true;
    g.add(m);
    if (opts.collide !== false) {
      const q = (opts.rotX || opts.rotY || opts.rotZ) ? new THREE.Quaternion().setFromEuler(m.rotation) : undefined;
      tag(physics.staticBox(new THREE.Vector3(x, y, z), new THREE.Vector3(w / 2, h / 2, d / 2), q), opts.surface ?? 'stone');
    }
    // A wall in the way stays as a faint ghost; a roof slab hides outright,
    // since even a faint one over the whole room buries everyone under it.
    // A named wall (`ghost` with a name) fades whole, its boarding and posts with it.
    if (opts.occluder) onRoof(m, typeof opts.occluder === 'string' ? opts.occluder : '', opts.ghost ?? opts.occluder === true);
    return m;
  };
  // A ghost stays faintly drawn when faded; everything else hides outright.
  // The pieces of one named roof fade together, so they share one copy of
  // each material (and are merged into one mesh per material at the end);
  // an unnamed piece fades alone and gets its own.
  const roofMats = new Map<string, THREE.Material>();
  const onRoof = (m: THREE.Mesh, roof: string, ghost = false): void => {
    const src = m.material as THREE.Material;
    const key = `${roof}|${src.uuid}`;
    let mat = roof ? roofMats.get(key) : undefined;
    if (!mat) {
      mat = src.clone();
      // A clone loses the manga paint (onBeforeCompile is not copied).
      if ((mat as THREE.MeshToonMaterial).isMeshToonMaterial) mangaShading(mat as THREE.MeshToonMaterial);
      // Compiled as transparent from the start: three bakes 'opaque' into the
      // program at first draw and does not recompile when the cutaway later
      // flips the flag, so a wall compiled opaque would never fade.
      mat.transparent = true;
      if (roof) roofMats.set(key, mat);
    }
    m.material = mat;
    m.userData.cutaway = roof; m.userData.ghost = ghost; occluders.push(m);
  };
  // Collision only: the tall rails that keep everyone on the roofs and inside the walls.
  const rail = (x: number, y: number, z: number, w: number, h: number, d: number): void => { physics.unseen.add(physics.staticBox(new THREE.Vector3(x, y, z), new THREE.Vector3(w / 2, h / 2, d / 2)).handle); };
  // A box spanning two corners.
  const span = (mat: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, opts: Parameters<typeof slab>[7] = {}): THREE.Mesh => slab(mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), opts);
  const point = (color: number, intensity: number, distance: number, x: number, y: number, z: number): void => { lights.add({ kind: 'point', position: new THREE.Vector3(x, y, z), color: new THREE.Color(color), intensity, distance, decay: 2 }); };
  const place = (model: string, x: number, y: number, z: number, rot = 0, s = 1, tint?: number): THREE.Object3D => {
    const m = assets.model(model).scene.clone(true);
    m.scale.setScalar(s);
    m.position.set(x, y, z);
    m.rotation.y = rot;
    toonify(m, tint);
    m.traverse((o) => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).castShadow = true; (o as THREE.Mesh).receiveShadow = true; } });
    g.add(m);
    return m;
  };

  // ---------------------------------------------------------------- ground
  // The courtyard paving leaves a square hole for the pond. Outside the walls
  // the valley's own ground takes over (src/world/valley.ts); far beyond its
  // ridges a plain runs out to the painted hills.
  const P = POND, ph = P.hole;
  span(paving, -HX - 1, HX + 1, -0.3, 0, -HZ - 1, P.center.z - ph, { shadow: false });
  span(paving, -HX - 1, HX + 1, -0.3, 0, P.center.z + ph, HZ + 1, { shadow: false });
  span(paving, -HX - 1, P.center.x - ph, -0.3, 0, P.center.z - ph, P.center.z + ph, { shadow: false });
  span(paving, P.center.x + ph, HX + 1, -0.3, 0, P.center.z - ph, P.center.z + ph, { shadow: false });
  // The plain and the hills stand apart from the compound, so they stay
  // drawn when the compound and the valley are hidden behind the pass. The
  // pass's own land (and the low country past it) keeps them off its ground.
  const backdrop = new THREE.Group();
  backdrop.name = 'backdrop';
  scene.add(backdrop);
  const far = 260;
  const plain = new THREE.Mesh(new THREE.BoxGeometry(far * 2, 0.4, far * 2), grassFar);
  plain.position.set(0, -3.4, 0);
  plain.receiveShadow = true;
  backdrop.add(plain);
  // Hills: low flat cones in two rings, bluer the farther they stand.
  const hillNear = toon(PALETTE.hill), hillFar = toon(PALETTE.hillFar);
  const hills = new Map<THREE.Material, THREE.Mesh[]>([[hillNear, []], [hillFar, []]]);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + (i % 2) * 0.1;
    const near = i % 3 !== 0;
    const r = near ? 165 + Math.sin(i * 2.3) * 20 : 240 + Math.sin(i * 1.7) * 30;
    const h = near ? 40 + Math.abs(Math.sin(i * 1.3)) * 18 : 56 + Math.abs(Math.cos(i * 2.1)) * 30;
    const hill = new THREE.Mesh(faceted(new THREE.ConeGeometry(near ? 50 + (i % 4) * 8 : 80 + (i % 3) * 20, h, 7)), near ? hillNear : hillFar);
    hill.position.set(Math.cos(a) * r, h / 2 - 3, Math.sin(a) * r);
    hill.rotation.y = i;
    const reach = near ? 50 + (i % 4) * 8 : 80 + (i % 3) * 20;
    if (hill.position.x + reach > PASS_LAND.x0 && hill.position.x - reach < PASS_LAND.x1 && hill.position.z + reach > PASS_LAND.z0) continue;
    backdrop.add(hill);
    hills.get(hill.material as THREE.Material)!.push(hill);
  }
  backdrop.updateMatrixWorld(true);
  for (const list of hills.values()) if (list.length) mergeMeshes(list, backdrop).castShadow = false;

  // ---------------------------------------------------------------- walls
  // Plaster walls on a dark plinth, capped with tile, with a band of dark
  // boarding along the foot and a post every few metres, so a long wall
  // reads as built and not as one flat plane. An invisible rail above each
  // wall keeps a jump or a knock-back inside. `faces` are the runs of
  // boarding: which face (-1 the low side, 1 the high side) and from where
  // to where along the wall. A named wall fades whole in the cutaway.
  const wallBoard = toon(0xffffff, { map: planks(0x5b4030, 0x4d3527, 0x2e1f18, 8) });
  const wallRun = (x0: number, x1: number, z0: number, z1: number, name: string | null, faces: [number, number, number][]): void => {
    const occ = name ? { occluder: name, ghost: true } : {};
    span(plinth, x0, x1, 0, 0.55, z0, z1, { collide: false, uv: 1, ...occ });
    span(plaster, x0 + 0.05, x1 - 0.05, 0.55, WALL_H, z0 + 0.05, z1 - 0.05, occ);
    const alongX = x1 - x0 > z1 - z0;
    span(tile, x0 - (alongX ? 0 : 0.25), x1 + (alongX ? 0 : 0.25), WALL_H, WALL_H + 0.34, z0 - (alongX ? 0.25 : 0), z1 + (alongX ? 0.25 : 0), { collide: false, uv: 1.2, uvSwap: !alongX, ...occ });
    // The ridge: a narrow dark cap down the middle, so from above the tile shows either side of it.
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    span(tileEdge, alongX ? x0 : mx - 0.13, alongX ? x1 : mx + 0.13, WALL_H + 0.3, WALL_H + 0.46, alongX ? mz - 0.13 : z0, alongX ? mz + 0.13 : z1, { collide: false, shadow: false, ...occ });
    span(tileEdge, x0 - (alongX ? 0 : 0.3), x1 + (alongX ? 0 : 0.3), WALL_H, WALL_H + 0.08, z0 - (alongX ? 0.3 : 0), z1 + (alongX ? 0.3 : 0), { collide: false, shadow: false, ...occ });
    rail((x0 + x1) / 2, WALL_H + 5, (z0 + z1) / 2, x1 - x0, 10, z1 - z0);
    for (const [side, a, b] of faces) {
      const f = alongX ? (side < 0 ? z0 : z1) : (side < 0 ? x0 : x1);
      const t0 = f, t1 = f + side * 0.07, p0 = f, p1 = f + side * 0.12;
      const opts = { collide: false, shadow: false, ...occ };
      const box = (m: THREE.Material, a0: number, a1: number, y0: number, y1: number, c0: number, c1: number, uv?: number): void => {
        if (alongX) span(m, a0, a1, y0, y1, Math.min(c0, c1), Math.max(c0, c1), { ...opts, uv });
        else span(m, Math.min(c0, c1), Math.max(c0, c1), y0, y1, a0, a1, { ...opts, uv });
      };
      box(wallBoard, a, b, 0.55, 1.5, t0, t1, 1.6);
      box(woodDark, a, b, 1.5, 1.58, t0, f + side * 0.1);
      box(woodDark, a, b, WALL_H - 0.14, WALL_H, t0, f + side * 0.09);
      const n = Math.max(1, Math.round((b - a) / 3.6));
      for (let i = 0; i <= n; i++) { const c = a + ((b - a) * i) / n; box(woodDark, Math.max(a, c - 0.1), Math.min(b, c + 0.1), 0.55, WALL_H, p0, p1); }
    }
  };
  const wx0 = -HX - WALL_T, wx1 = HX + WALL_T, wz0 = -HZ - WALL_T, wz1 = HZ + WALL_T;
  // North: behind the hall, boarded on its outer face. West: the whole inner
  // face. East: inside only north of the storehouse (the wall walk covers
  // the rest). South: inside only west of the gate (the walk covers the east).
  wallRun(wx0, wx1, wz0, -HZ, 'wall-n', [[-1, wx0, wx1]]);
  wallRun(wx0, -HX, -HZ, HZ, 'wall-w', [[-1, -HZ, HZ], [1, -HZ, HZ]]);
  wallRun(HX, wx1, -HZ, HZ, 'wall-e', [[1, -HZ, HZ], [-1, -HZ, STORE.z0]]);
  wallRun(wx0, GATE.x0, HZ, wz1, 'wall-sw', [[1, wx0, GATE.x0], [-1, -HX, GATE.x0]]);
  wallRun(GATE.x1, wx1, HZ, wz1, 'wall-se', [[1, GATE.x1, wx1]]);
  // Corner posts, a little taller than the wall.
  for (const [cx, cz] of [[wx0 + 0.3, wz0 + 0.3], [wx1 - 0.3, wz0 + 0.3], [wx0 + 0.3, wz1 - 0.3], [wx1 - 0.3, wz1 - 0.3]]) {
    slab(plinth, cx!, WALL_H / 2 + 0.1, cz!, 1.0, WALL_H + 0.2, 1.0, { collide: false });
    slab(tile, cx!, WALL_H + 0.55, cz!, 1.4, 0.3, 1.4, { collide: false, uv: 1.2 });
  }

  // ---------------------------------------------------------------- gate
  // Two pillars, a lintel, double doors swung open into the yard and a tiled
  // roof over them. The road runs out through the gateway to the valley.
  const G = GATE;
  // The gateway fades with its roof (as a ghost) when the player is in or just inside it.
  const gg = { occluder: 'gate', ghost: true };
  for (const px of [G.x0 + 0.4, G.x1 - 0.4]) slab(woodDark, px, (G.roofY - 0.3) / 2, HZ + 0.3, 0.7, G.roofY - 0.3, 0.9, gg);
  slab(woodDark, 0, 3.55, HZ + 0.3, G.x1 - G.x0, 0.35, 1.0, { collide: false, ...gg });
  // Each door hangs from the inner face of its pillar and lies back along
  // the gateway's side, its studded face toward whoever walks through.
  const doorW = (G.x1 - 0.8) - 0.05, hinge = G.x1 - 0.75;
  for (const side of [-1, 1]) {
    const dx = side * (hinge - 0.11), dz = HZ + 0.4 - doorW / 2;
    const door = slab(gateWood, dx, 1.65, dz, 0.22, 3.3, doorW, { surface: 'wood', ...gg });
    door.castShadow = true;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) slab(iron, dx - side * 0.13, 0.6 + r * 1.0, dz - 1.2 + c * 1.2, 0.06, 0.14, 0.14, { collide: false, shadow: false, ...gg });
  }
  // The gate roof: a walkable tiled top (the channels run north and south,
  // down from the ridge), tile eaves hanging over the yard and the road, a
  // ridge with raised end tiles, and the whole of it one group in the cutaway.
  const gr = { occluder: 'gate' };
  span(tile, G.x0 - 0.9, G.x1 + 0.9, G.roofY - 0.3, G.roofY, G.z0 - 0.9, G.z1 + 0.9, { ...gr, uv: 1.2 });
  span(tileEdge, G.x0 - 1.0, G.x1 + 1.0, G.roofY - 0.3, G.roofY - 0.18, G.z0 - 1.0, G.z1 + 1.0, { collide: false, shadow: false, ...gr });
  // Boarded underside, for whoever stands in the gateway.
  span(deckMat, G.x0 - 0.85, G.x1 + 0.85, G.roofY - 0.34, G.roofY - 0.3, G.z0 - 0.85, G.z1 + 0.85, { collide: false, shadow: false, ...gr });
  for (const side of [-1, 1]) {
    const edgeZ = side < 0 ? G.z0 - 0.9 : G.z1 + 0.9, reach = 1.1, tilt = 0.42;
    slab(tile, 0, G.roofY - 0.3 - Math.sin(tilt) * reach / 2, edgeZ + side * Math.cos(tilt) * reach / 2, G.x1 - G.x0 + 2.0, 0.12, reach, { rotX: side * tilt, collide: false, uv: 1.2, ...gr });
    slab(tileEdge, 0, G.roofY - 0.3 - Math.sin(tilt) * reach, edgeZ + side * Math.cos(tilt) * reach, G.x1 - G.x0 + 2.0, 0.2, 0.16, { collide: false, shadow: false, ...gr });
  }
  const ridgeZ = (G.z0 + G.z1) / 2;
  slab(tileEdge, 0, G.roofY + 0.22, ridgeZ, G.x1 - G.x0 - 1.5, 0.44, 0.5, { collide: false, ...gr });
  slab(plaster, 0, G.roofY + 0.36, ridgeZ, G.x1 - G.x0 - 1.5, 0.06, 0.52, { collide: false, shadow: false, ...gr });
  for (const side of [-1, 1]) slab(tileEdge, side * (G.x1 - G.x0 - 1.5) / 2, G.roofY + 0.42, ridgeZ, 0.4, 0.84, 0.62, { collide: false, ...gr });
  // Low rail around the gate roof; the tall rail is on the outer edge only.
  for (const [x0, x1, z0, z1] of [[G.x0 - 0.9, G.x1 + 0.9, G.z0 - 0.9, G.z0 - 0.78], [G.x0 - 0.9, G.x0 - 0.78, G.z0 - 0.9, G.z1 + 0.9]] as const) span(woodDark, x0, x1, G.roofY, G.roofY + 0.9, z0, z1, gr);
  rail(0, G.roofY + 5, G.z1 + 0.9, G.x1 - G.x0 + 2, 10, 0.2);
  lanternAt(G.x0 - 1.3, 2.4, HZ - 0.9);
  lanternAt(G.x1 + 1.3, 2.4, HZ - 0.9);
  point(PALETTE.lantern, 9, 8, G.x0 - 1.3, 2.4, HZ - 1.4);
  point(PALETTE.lantern, 9, 8, G.x1 + 1.3, 2.4, HZ - 1.4);
  // Stairs down from the gate roof, west along the south wall.
  stairs(G.x0 - 0.9, G.roofY, HZ - 0.9, -1, 0, 1.3, 'inner');
  zones.push({ id: 'gate', min: new THREE.Vector3(G.x0 - 1.5, -1, G.z0 - 3), max: new THREE.Vector3(G.x1 + 1.5, 6, G.z1), label: 'The gate' });

  // ---------------------------------------------------------------- wall walk
  // A ledge along the inside of the east and south walls, chest high to the
  // courtyard, with a low wooden rail on its inner edge.
  // Dressed stone in courses, so the long faces over the pond read as built.
  const walkStone = toon(0xffffff, { map: ashlar(0x8f9596, 0x7d8486, 0x5c6264) });
  span(walkStone, HX - 1.6, HX, 0, WALK_Y, STORE.z1, HZ, { surface: 'stone', uv: 2 });
  span(walkStone, G.x1 + 0.9, HX - 1.6, 0, WALK_Y, HZ - 1.6, HZ, { surface: 'stone', uv: 2 });
  span(woodDark, HX - 1.65, HX - 1.55, WALK_Y, WALK_Y + 0.9, STORE.z1, HZ - 1.6);
  span(woodDark, G.x1 + 0.9, HX - 1.55, WALK_Y, WALK_Y + 0.9, HZ - 1.65, HZ - 1.55);
  for (let z = STORE.z1 + 1; z < HZ - 1.6; z += 2) slab(woodDark, HX - 1.6, WALK_Y + 0.45, z, 0.16, 0.9, 0.16, { collide: false });
  for (let x = G.x1 + 1.5; x < HX - 1.6; x += 2) slab(woodDark, x, WALK_Y + 0.45, HZ - 1.6, 0.16, 0.9, 0.16, { collide: false });

  // ---------------------------------------------------------------- hall
  const H = HALL;
  const hallW = H.x1 - H.x0;
  // Raised floor and the front step.
  span(floorMat, H.x0, H.x1, 0, H.floorY, H.z0, H.z1, { surface: 'wood', shadow: false });
  span(woodLight, H.x0 - 0.3, H.x1 + 0.3, 0, H.floorY / 2, H.z1, H.z1 + 0.6, { surface: 'wood' });
  span(stoneDark, H.x0 - 0.3, H.x1 + 0.3, 0, 0.08, H.z1 + 0.6, H.z1 + 1.4, { shadow: false });
  // Back and side walls, with timber framing on the inside.
  span(plaster, H.x0, H.x1, H.floorY, H.wallTop, H.z0, H.z0 + 0.3, { occluder: 'hall-back', ghost: true });
  span(plaster, H.x0, H.x0 + 0.3, H.floorY, H.wallTop, H.z0, H.z1, { occluder: true });
  span(plaster, H.x1 - 0.3, H.x1, H.floorY, H.wallTop, H.z0, H.z1, { occluder: true });
  const frame = (x0: number, x1: number, y: number, z0: number, z1: number): void => { span(woodDark, x0, x1, y - 0.06, y + 0.06, z0, z1, { collide: false, shadow: false }); };
  frame(H.x0 + 0.3, H.x1 - 0.3, H.floorY + 1.1, H.z0 + 0.3, H.z0 + 0.4);
  frame(H.x0 + 0.3, H.x1 - 0.3, H.floorY + 3.0, H.z0 + 0.3, H.z0 + 0.4);
  for (const x of [-10.5, -7, -3.5, 0, 3.5, 7, 10.5]) span(woodDark, x - 0.08, x + 0.08, H.floorY, H.wallTop, H.z0 + 0.3, H.z0 + 0.42, { collide: false, shadow: false });
  for (const side of [H.x0 + 0.3, H.x1 - 0.42]) { frame(side, side + 0.12, H.floorY + 1.1, H.z0 + 0.3, H.z1 - 0.3); frame(side, side + 0.12, H.floorY + 3.0, H.z0 + 0.3, H.z1 - 0.3); for (const z of [-16, -12, -8]) span(woodDark, side, side + 0.12, H.floorY, H.wallTop, z - 0.08, z + 0.08, { collide: false, shadow: false }); }
  // The open front: pillars every seven metres, solid bays at the ends, two
  // wide doorways in the middle with their sliding doors drawn to the sides.
  for (const x of [H.x0, -7, 0, 7, H.x1]) slab(wood, x, (H.wallTop + 0.3) / 2, H.z1 - 0.25, 0.5, H.wallTop + 0.3, 0.5);
  span(plaster, H.x0, -7, H.floorY, H.wallTop, H.z1 - 0.4, H.z1 - 0.1, { occluder: true });
  span(plaster, 7, H.x1, H.floorY, H.wallTop, H.z1 - 0.4, H.z1 - 0.1, { occluder: true });
  // Paper windows in the solid bays, seen from inside and out as a lattice over a light panel.
  const shoji = toon(0xfbf4e6, { emissive: 0xffe6c0, emissiveIntensity: 0.25 });
  for (const x of [-10.5, 10.5]) for (const [z0, z1] of [[H.z1 - 0.48, H.z1 - 0.4], [H.z1 - 0.1, H.z1 - 0.02]] as const) {
    span(shoji, x - 1.0, x + 1.0, H.floorY + 1.5, H.floorY + 2.8, z0, z1, { collide: false, shadow: false, occluder: true });
    span(woodDark, x - 1.1, x + 1.1, H.floorY + 1.44, H.floorY + 1.5, z0 - 0.02, z1 + 0.02, { collide: false, shadow: false });
    span(woodDark, x - 1.1, x + 1.1, H.floorY + 2.8, H.floorY + 2.86, z0 - 0.02, z1 + 0.02, { collide: false, shadow: false });
    for (const lx of [-1.1, -0.35, 0.35, 1.1]) span(woodDark, x + lx - 0.03, x + lx + 0.03, H.floorY + 1.44, H.floorY + 2.86, z0 - 0.02, z1 + 0.02, { collide: false, shadow: false });
    span(woodDark, x - 1.1, x + 1.1, H.floorY + 2.14, H.floorY + 2.18, z0 - 0.02, z1 + 0.02, { collide: false, shadow: false });
  }
  // The sliding doors drawn open against the pillars: a lattice panel each.
  for (const x of [-6.75, -0.25, 0.25, 6.75]) {
    span(shoji, x - 0.75, x + 0.75, H.floorY + 0.1, H.wallTop - 0.4, H.z1 - 0.34, H.z1 - 0.3, { occluder: true });
    for (const lx of [-0.75, -0.25, 0.25, 0.75]) span(woodDark, x + lx - 0.03, x + lx + 0.03, H.floorY, H.wallTop - 0.3, H.z1 - 0.37, H.z1 - 0.27, { collide: false, shadow: false });
    for (let y = H.floorY; y <= H.wallTop - 0.3; y += 0.7) span(woodDark, x - 0.78, x + 0.78, y, y + 0.05, H.z1 - 0.37, H.z1 - 0.27, { collide: false, shadow: false });
  }
  span(woodDark, H.x0, H.x1, H.wallTop - 0.3, H.wallTop + 0.3, H.z1 - 0.5, H.z1, { collide: false, occluder: true });
  // The roof deck with tile eaves on three sides (the back sits on the wall).
  const dx0 = H.x0 - H.overhang, dx1 = H.x1 + H.overhang, dz0 = H.z0 - 0.5, dz1 = H.z1 + H.overhang;
  span(deckMat, dx0, dx1, H.deckY - 0.3, H.deckY, dz0, dz1, { surface: 'wood', occluder: 'hall' });
  eaves(dx0, dx1, dz0, dz1, H.deckY - 0.3, 1.5, true, [[dx0, -13.8, -10.8]], 'hall');
  deckRail(dx0, dx1, dz0, dz1, H.deckY, [[dx0, 'x', -13.6, -11.0], [dx1, 'x', -6.9, -5.1]], 'hall');
  // Hanging lanterns and the name board over the entrance.
  for (const [lx, lz] of [[-9, -8], [9, -8], [-9, -16], [9, -16]] as const) { lanternAt(lx, H.wallTop - 0.6, lz, true); point(PALETTE.lantern, 12, 9, lx, H.wallTop - 0.9, lz); }
  const name = paintedSign('道場', { width: 2.6 });
  name.position.set(0, H.wallTop - 0.1, H.z1 + 0.15);
  g.add(name);
  // The Architect's desk (its collider; the desk itself is dressing).
  physics.staticBox(new THREE.Vector3(-10, H.floorY + 0.45, -17.6), new THREE.Vector3(0.9, 0.45, 0.5));
  for (let i = 0; i < 3; i++) props.spawn('dummy', new THREE.Vector3(5 + i * 3, H.floorY, -18));
  zones.push({ id: 'hall', min: new THREE.Vector3(H.x0, -1, H.z0), max: new THREE.Vector3(H.x1, H.wallTop, H.z1), indoors: true, label: 'Training hall' });
  footprints.push({ x: 0, z: (H.z0 + H.z1) / 2, w: hallW, d: H.z1 - H.z0, y: H.deckY });

  // ---------------------------------------------------------------- hall stair
  // Eighteen steps up the hall's west side to a landing on the deck.
  stairs(-17.0, H.deckY, -11.0, 0, 1, 1.8, 'both');
  span(deckMat, -18.2, dx0, H.deckY - 0.3, H.deckY, -13.6, -11.0, { surface: 'wood' });
  span(woodDark, -18.3, -18.15, H.deckY, H.deckY + 0.9, -13.6, -11.0);
  span(woodDark, -18.3, dx0, H.deckY, H.deckY + 0.9, -13.6, -13.45);
  span(woodDark, -16.1, dx0, H.deckY, H.deckY + 0.9, -11.05, -10.9);
  rail(-18.2, H.deckY + 5, -12.3, 0.2, 10, 2.6);
  rail(-16.4, H.deckY + 5, -13.6, 3.6, 10, 0.2);
  rail(-15.35, H.deckY + 5, -11.0, 1.5, 10, 0.2);

  // ---------------------------------------------------------------- storehouse
  const S = STORE;
  const sw = { occluder: 'store-wall', ghost: true };
  span(plinth, S.x0, S.x1, 0, 0.6, S.z0, S.z1, { collide: false, ...sw });
  span(plaster, S.x0, S.x1, 0, S.wallTop, S.z0, S.z1, sw);
  span(woodDark, S.x0 - 0.04, S.x0 + 0.04, 0.6, S.wallTop - 0.4, S.z0 + 0.3, S.z1 - 0.3, { collide: false, shadow: false });
  span(gateWood, S.x0 - 0.08, S.x0, 0.6, 2.9, -6.0, -4.0, { collide: false });
  span(iron, S.x0 - 0.1, S.x0 - 0.08, 1.2, 1.3, -5.6, -4.4, { collide: false, shadow: false });
  span(deckMat, S.x0 - 0.4, S.x1 + 0.4, S.deckY - 0.3, S.deckY, S.z0 - 0.4, S.z1 + 0.4, { surface: 'wood', occluder: 'store' });
  eaves(S.x0 - 0.4, S.x1 + 0.4, S.z0 - 0.4, S.z1 + 0.4, S.deckY - 0.3, 1.2, false, [], 'store');
  deckRail(S.x0 - 0.4, S.x1 + 0.4, S.z0 - 0.4, S.z1 + 0.4, S.deckY, [[S.x0 - 0.4, 'x', -6.9, -5.1], [S.z1 + 0.4, 'z', HX - 1.6, HX]], 'store');
  lanternAt(S.x0 - 0.6, 3.0, -6.6);
  point(PALETTE.lantern, 8, 7, S.x0 - 1.0, 3.0, -6.6);
  for (const [x, z] of [[15.2, 1.8], [16.4, 2.0], [15.8, 3.1]] as const) props.spawn('crate', new THREE.Vector3(x, 0.05, z));
  props.spawn('barrel', new THREE.Vector3(14.2, 0.05, 2.6));
  props.spawn('steamer', new THREE.Vector3(13.2, 0.05, 1.4));
  props.spawn('barrel', new THREE.Vector3(15.6, 0.05, -10.6));
  zones.push({ id: 'storehouse', min: new THREE.Vector3(S.x0 - 1, S.deckY - 1, S.z0 - 1), max: new THREE.Vector3(S.x1 + 1, S.deckY + 4, S.z1 + 1), label: 'Storehouse roof' });
  footprints.push({ x: (S.x0 + S.x1) / 2, z: (S.z0 + S.z1) / 2, w: S.x1 - S.x0, d: S.z1 - S.z0, y: S.deckY });

  // ---------------------------------------------------------------- bridge
  // Planks from the hall deck down to the storehouse roof, with rope rails.
  const bx0 = dx1 - 0.3, bx1 = S.x0 - 0.2, by0 = H.deckY, by1 = S.deckY;
  const blen = Math.hypot(bx1 - bx0, by1 - by0), bang = Math.atan2(by1 - by0, bx1 - bx0);
  slab(deckMat, (bx0 + bx1) / 2, (by0 + by1) / 2 - 0.1, -6, blen + 0.2, 0.2, 1.7, { rotZ: bang, surface: 'wood' });
  for (const side of [-1, 1]) {
    slab(woodDark, (bx0 + bx1) / 2, (by0 + by1) / 2 + 0.95, -6 + side * 0.9, blen, 0.08, 0.08, { rotZ: bang, collide: false });
    rail((bx0 + bx1) / 2, (by0 + by1) / 2 + 2.5, -6 + side * 0.95, blen, 5, 0.1);
    for (const t of [0.1, 0.5, 0.9]) slab(woodDark, bx0 + (bx1 - bx0) * t, by0 + (by1 - by0) * t + 0.5, -6 + side * 0.9, 0.1, 1.0, 0.1, { collide: false });
  }

  // ---------------------------------------------------------------- courtyard
  // The sparring ring: a raked sand circle, a stone kerb, a painted boundary.
  const R = SPAWN.ring;
  const ringFloor = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 0.08, 48), sand);
  ringFloor.position.set(R.x, 0.04, R.z);
  ringFloor.receiveShadow = true;
  g.add(ringFloor);
  for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; slab(stone, R.x + Math.cos(a) * 6.3, 0.09, R.z + Math.sin(a) * 6.3, 1.5, 0.18, 0.55, { rotY: -a, collide: false }); }
  const boundary = new THREE.Mesh(new THREE.RingGeometry(5.5, 5.62, 72), markMat);
  boundary.rotation.x = -Math.PI / 2;
  boundary.position.set(R.x, 0.095, R.z);
  g.add(boundary);
  const ringSign = paintedSign('稽古', { width: 0.6, vertical: true });
  ringSign.position.set(R.x - 7.6, 1.9, R.z + 0.0);
  ringSign.rotation.y = Math.PI / 2;
  g.add(ringSign);
  slab(woodDark, R.x - 7.65, 1.0, R.z, 0.14, 2.0, 0.14);
  zones.push({ id: 'ring', min: new THREE.Vector3(R.x - 6.5, -1, R.z - 6.5), max: new THREE.Vector3(R.x + 6.5, 2.3, R.z + 6.5), label: 'Sparring ring' });

  // The koi pond: a sunken square under a round stone rim, water a little
  // below the paving. Rime freezes it into a platform you can stand on.
  span(stoneDark, P.center.x - ph, P.center.x + ph, P.floorY - 0.3, P.floorY, P.center.z - ph, P.center.z + ph, { shadow: false });
  for (const [x0, x1, z0, z1] of [[P.center.x - ph - 0.3, P.center.x - ph, P.center.z - ph - 0.3, P.center.z + ph + 0.3], [P.center.x + ph, P.center.x + ph + 0.3, P.center.z - ph - 0.3, P.center.z + ph + 0.3], [P.center.x - ph, P.center.x + ph, P.center.z - ph - 0.3, P.center.z - ph], [P.center.x - ph, P.center.x + ph, P.center.z + ph, P.center.z + ph + 0.3]] as const) span(stoneDark, x0, x1, P.floorY, 0.25, z0, z1, { shadow: false });
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; slab(stone, P.center.x + Math.cos(a) * 3.3, 0.125, P.center.z + Math.sin(a) * 3.3, 1.5, 0.25, 1.4, { rotY: -a }); }
  const waterMat = waterMaterial(PALETTE.water, PALETTE.waterLight);
  const water = new THREE.Mesh(new THREE.CircleGeometry(P.radius + 0.5, 48), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(P.center.x, P.surfaceY, P.center.z);
  water.userData.keep = true;
  g.add(water);
  animated.push({ update: (t) => { waterMat.uniforms.time!.value = t; } });
  for (const [x, z, s] of [[P.center.x - 1.2, P.center.z + 0.6, 0.5], [P.center.x + 0.9, P.center.z - 1.1, 0.4]] as const) { const koi = new THREE.Mesh(new THREE.SphereGeometry(0.22 * s * 2, 8, 6), toon(0xff7a4a)); koi.scale.set(1.6, 0.4, 0.8); koi.position.set(x, P.surfaceY - 0.08, z); g.add(koi); }
  // The quench: an iron block on a stump by the mark, a board lettered 焼入, and
  // two iron pots left out for anyone to heat or throw.
  const Q = QUENCH;
  slab(woodDark, Q.anvil.x, 0.24, Q.anvil.z, 0.62, 0.48, 0.62);
  slab(iron, Q.anvil.x, 0.56, Q.anvil.z, 0.78, 0.16, 0.36);
  slab(iron, Q.anvil.x + 0.46, 0.6, Q.anvil.z, 0.22, 0.08, 0.2);
  const quenchSign = paintedSign('焼入', { width: 0.5, vertical: true });
  quenchSign.position.set(Q.anvil.x - 0.85, 1.55, Q.anvil.z);
  quenchSign.rotation.y = Math.PI / 2;
  g.add(quenchSign);
  slab(woodDark, Q.anvil.x - 0.9, 0.9, Q.anvil.z, 0.12, 1.8, 0.12);
  props.spawn('pot', new THREE.Vector3(Q.anvil.x + 0.2, 0.05, Q.anvil.z - 1.0));
  props.spawn('pot', new THREE.Vector3(Q.anvil.x - 0.5, 0.05, Q.anvil.z - 1.3));
  // The yard's trees fade like a wall when one stands between the camera and the player.
  tree(P.center.x + 4.8, P.center.z + 3.4, 'maple', 1.1, 3, 'tree-maple');
  tree(-20, 13.5, 'gold', 1.25, 5, 'tree-gold');
  tree(20.6, 16.2, 'pine', 1.0, 9, 'tree-pine');
  place('props/planter', -21.6, 0, -16, 0, 5);
  place('props/planter', -21.6, 0, -13.2, 0, 5);
  place('props/furn-bench', -22.6, 0, 6, Math.PI / 2, 1.2);
  place('props/furn-bench', -22.6, 0, 2, Math.PI / 2, 1.2);
  physics.staticBox(new THREE.Vector3(-22.6, 0.3, 4), new THREE.Vector3(0.5, 0.3, 3));
  for (let i = 0; i < 4; i++) props.spawn('crate', new THREE.Vector3(-21 + (i % 2) * 1.2, 0.05, 17.5 + Math.floor(i / 2) * 1.2));
  props.spawn('dummy', new THREE.Vector3(-21.5, 0, 0));
  props.spawn('dummy', new THREE.Vector3(-21.5, 0, 9.5));
  for (const [x, z] of [[-4.6, H.z1 + 2.2], [4.6, H.z1 + 2.2]] as const) { stoneLantern(x, z); point(PALETTE.lantern, 7, 7, x, 1.7, z); }
  stoneLantern(R.x + 7.4, R.z + 5.2);
  zones.push({ id: 'courtyard', min: new THREE.Vector3(-HX, -2, -HZ), max: new THREE.Vector3(HX, 2.3, HZ), label: 'Courtyard' });
  zones.push({ id: 'compound', min: new THREE.Vector3(-HX - 1, -2, -HZ - 1), max: new THREE.Vector3(HX + 1, 40, HZ + 1), label: 'The Academy', jp: '学舎', general: true, area: true });

  // ---------------------------------------------------------------- crane
  // A wooden hoist in the north-west corner for the Recoil crane drill.
  const cx = -20, cz = 3;
  for (const px of [cx - 1.6, cx + 1.6]) slab(woodDark, px, 4.5, cz, 0.4, 9, 0.4);
  slab(woodDark, cx, 9.0, cz, 3.8, 0.4, 0.4, { collide: false });
  slab(woodDark, cx, 9.0, cz + 2.4, 0.3, 0.3, 5.0, { collide: false });
  for (const px of [cx - 1.6, cx + 1.6]) slab(woodDark, px, 6.6, cz + 1.4, 0.16, 0.16, 3.6, { collide: false, rotX: -0.75 });
  const hook = new THREE.Group();
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 3, 6), iron);
  cable.position.y = 1.5;
  const hookMesh = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 16), iron);
  hook.add(cable, hookMesh);
  hook.position.set(cx, 6, cz + 4.6);
  hook.userData.keep = true;
  g.add(hook);
  for (let i = 0; i < 4; i++) props.spawn('crate', new THREE.Vector3(cx - 3.2 + (i % 2) * 1.2, 0.05, cz + 7 + Math.floor(i / 2) * 1.2));

  // ---------------------------------------------------------------- lore plaques
  const plaqueDefs: { id: string; title: string; body: string; pos: [number, number, number]; rot?: number }[] = [
    { id: 'technique', title: 'Technique', body: 'A person\'s underlying, unique supernatural capability. Everyone has one, usually exactly one. Most are weak, narrow, or useful only outside combat.', pos: [-5.5, 0, 1.5], rot: 0.3 },
    { id: 'pact', title: 'Pact', body: 'Every application of a Technique is formulated through a Pact, down to "if I will activation, activate." A Pact is how an Ability exists at all.', pos: [-12.6, H.floorY, -8.6], rot: Math.PI / 2 },
    { id: 'resolve', title: 'Resolve', body: 'The real capability surrendered, not emotional intensity. The same sacrifice cannot be counted twice.', pos: [R.x + 2, 0, R.z + 7.4], rot: Math.PI },
    { id: 'wager', title: 'Wager', body: 'Declare an uncertain outcome. Success grants an enlarged reward; failure applies the forfeit.', pos: [6.8, 0, 16.2], rot: Math.PI },
    { id: 'aura', title: 'Aurabending', body: 'A separate universal faculty, formalized only twenty years ago despite five thousand years of Technique history. Aura does not fuel Techniques.', pos: [19.6, S.deckY, -2.4], rot: Math.PI },
    { id: 'kuroda', title: 'The Kuroda', body: 'A fighting lineage that keeps doors for the underworld houses. Their Technique manifests a volatile liquid and sets it alight.', pos: [-2.4, G.roofY, 18.8], rot: 0 },
    { id: 'eyes', title: 'Eyes', body: 'Five finite physical artifacts. Installing one permanently replaces a natural eye. They are not Techniques, and most people do not know they exist.', pos: [-12.6, H.deckY, -18.2], rot: 0.7 },
  ];
  for (const p of plaqueDefs) {
    const stand = new THREE.Group();
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.12), woodDark);
    post.position.y = 0.55;
    post.castShadow = true;
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.46, 0.05), woodLight);
    board.position.set(0, 1.28, 0);
    board.rotation.x = -0.4;
    board.castShadow = true;
    const glyph = paintedSign('書', { width: 0.3, vertical: true, wood: PALETTE.woodLight });
    glyph.scale.set(0.3, 0.3, 1);
    glyph.position.set(0, 1.28, 0.035);
    glyph.rotation.x = -0.4;
    stand.add(post, board, glyph);
    stand.position.set(...p.pos);
    stand.rotation.y = p.rot ?? 0;
    stand.userData.keep = true;
    g.add(stand);
    plaques.push({ id: p.id, title: p.title, body: p.body, position: new THREE.Vector3(...p.pos), mesh: stand, found: false });
  }

  // ---------------------------------------------------------------- helpers
  function lanternAt(x: number, y: number, z: number, hanging = false): void {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.5, 10), lanternMat);
    body.position.set(x, y, z);
    g.add(body);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.3, 0.14, 10), woodDark);
    cap.position.set(x, y + 0.32, z);
    g.add(cap);
    if (hanging) { const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 4), iron); cord.position.set(x, y + 0.64, z); g.add(cord); }
    else { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.7), woodDark); arm.position.set(x, y + 0.42, z + 0.3); g.add(arm); }
  }
  function stoneLantern(x: number, z: number): void {
    const add = (geo: THREE.BufferGeometry, y: number, mat: THREE.Material = stone): void => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); };
    add(new THREE.CylinderGeometry(0.5, 0.6, 0.22, 8), 0.11);
    add(new THREE.CylinderGeometry(0.16, 0.22, 0.9, 8), 0.67);
    add(new THREE.CylinderGeometry(0.4, 0.4, 0.12, 6), 1.18);
    add(new THREE.CylinderGeometry(0.26, 0.26, 0.42, 6), 1.45, lanternMat);
    add(new THREE.ConeGeometry(0.62, 0.4, 6), 1.86, stoneDark);
    flames.push(new THREE.Vector3(x, 1.45, z));
    physics.staticBox(new THREE.Vector3(x, 1, z), new THREE.Vector3(0.4, 1, 0.4));
  }
  // A flight of 0.28 m steps from (x, y, z) along `dx`/`dz` (one of them ±1)
  // down to the ground, with a handrail on the open side.
  function stairs(x: number, y: number, z: number, dx: number, dz: number, width: number, sides: 'inner' | 'both'): void {
    const rise = 0.28, run = 0.42;
    const n = Math.round(y / rise);
    for (let i = 0; i < n; i++) {
      const top = y - i * rise;
      const cx2 = x + dx * (run * (i + 0.5)), cz2 = z + dz * (run * (i + 0.5));
      slab(woodLight, cx2, top / 2, cz2, dx ? run + 0.02 : width, top, dz ? run + 0.02 : width, { surface: 'wood' });
    }
    const len = n * run;
    const mx = x + dx * len / 2, mz = z + dz * len / 2;
    const side = dz ? width / 2 + 0.08 : 0, sidez = dx ? width / 2 + 0.08 : 0;
    const ang = Math.atan2(y, len);
    const railLen = Math.hypot(len, y);
    const railY = y / 2 + 1.0;
    const flanks = sides === 'both' ? [-1, 1] : [-1];
    for (const f of flanks) {
      if (dz) { slab(woodDark, mx + f * side, railY, mz, 0.08, 0.08, railLen, { rotX: dz * ang, collide: false }); physics.staticBox(new THREE.Vector3(mx + f * side, railY + 1, mz), new THREE.Vector3(0.05, 2.5, railLen / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(dz * ang, 0, 0))); for (let i = 0; i <= n; i += 4) slab(woodDark, mx + f * side, (y - i * rise) / 2 + 0.5, z + dz * run * i, 0.1, (y - i * rise) + 1.0, 0.1, { collide: false }); }
      else { slab(woodDark, mx, railY, mz + f * sidez, railLen, 0.08, 0.08, { rotZ: -dx * ang, collide: false }); physics.staticBox(new THREE.Vector3(mx, railY + 1, mz + f * sidez), new THREE.Vector3(railLen / 2, 2.5, 0.05), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -dx * ang))); for (let i = 0; i <= n; i += 4) slab(woodDark, x + dx * run * i, (y - i * rise) / 2 + 0.5, mz + f * sidez, 0.1, (y - i * rise) + 1.0, 0.1, { collide: false }); }
    }
  }
  // Sloped tile eaves around a deck, hanging from its edge.
  function eaves(x0: number, x1: number, z0: number, z1: number, y: number, reach: number, openBack: boolean, gaps: [number, number, number][] = [], roof = ''): void {
    const tilt = 0.5, drop = Math.sin(tilt) * reach, out = Math.cos(tilt) * reach;
    const e = (cx2: number, cz2: number, len: number, alongX: boolean, sign: number): void => {
      if (len < 0.05) return;
      const m = new THREE.Mesh(boxUV(new THREE.BoxGeometry(alongX ? len : reach, 0.14, alongX ? reach : len), 1.2, !alongX), tile);
      m.position.set(cx2, y - drop / 2 + 0.02, cz2);
      if (alongX) m.rotation.x = sign * tilt; else m.rotation.z = -sign * tilt;
      m.castShadow = true;
      g.add(m);
      onRoof(m, roof);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(alongX ? len : 0.18, 0.22, alongX ? 0.18 : len), tileEdge);
      edge.position.set(alongX ? cx2 : cx2 + sign * out, y - drop + 0.02, alongX ? cz2 + sign * out : cz2);
      g.add(edge);
      onRoof(edge, roof);
    };
    e((x0 + x1) / 2, z1 + out / 2, x1 - x0 + reach * 2, true, 1);
    if (!openBack) e((x0 + x1) / 2, z0 - out / 2, x1 - x0 + reach * 2, true, -1);
    for (const [fixed, sign] of [[x0 - out / 2, -1], [x1 + out / 2, 1]] as const) {
      const edgeX = sign < 0 ? x0 : x1;
      const cuts = [z0, ...gaps.filter((gp) => Math.abs(gp[0] - edgeX) < 0.01).flatMap((gp) => [gp[1], gp[2]]).sort((p, q) => p - q), z1];
      for (let i = 0; i < cuts.length; i += 2) e(fixed, (cuts[i]! + cuts[i + 1]!) / 2, cuts[i + 1]! - cuts[i]!, false, sign);
    }
  }
  // A knee-high wooden rail at a deck's edge with a tall invisible rail
  // above it. `gaps` are [edge coordinate, axis of the edge, from, to] runs
  // left open for a stair or a bridge.
  function deckRail(x0: number, x1: number, z0: number, z1: number, y: number, gaps: [number, 'x' | 'z', number, number][], roof = ''): void {
    const post = (x: number, z: number): void => { slab(woodDark, x, y + 0.45, z, 0.14, 0.9, 0.14, { collide: false, occluder: roof }); };
    const edges: { fixed: number; axis: 'x' | 'z'; a: number; b: number }[] = [{ fixed: z0, axis: 'z', a: x0, b: x1 }, { fixed: z1, axis: 'z', a: x0, b: x1 }, { fixed: x0, axis: 'x', a: z0, b: z1 }, { fixed: x1, axis: 'x', a: z0, b: z1 }];
    for (const ed of edges) {
      const mine = gaps.filter((gp) => gp[1] === ed.axis && Math.abs(gp[0] - ed.fixed) < 0.01);
      const cuts = [ed.a, ...mine.flatMap((gp) => [gp[2], gp[3]]).sort((p, q) => p - q), ed.b];
      for (let i = 0; i < cuts.length; i += 2) {
        const a = cuts[i]!, b = cuts[i + 1]!;
        if (b - a < 0.05) continue;
        if (ed.axis === 'z') { span(woodDark, a, b, y + 0.84, y + 0.92, ed.fixed - 0.05, ed.fixed + 0.05, { collide: false, occluder: roof }); rail((a + b) / 2, y + 5, ed.fixed, b - a, 10, 0.12); for (let p = a + 0.07; p <= b - 0.07; p += Math.max(1.5, (b - a) / Math.ceil((b - a) / 2.2))) post(p, ed.fixed); post(b - 0.07, ed.fixed); }
        else { span(woodDark, ed.fixed - 0.05, ed.fixed + 0.05, y + 0.84, y + 0.92, a, b, { collide: false, occluder: roof }); rail(ed.fixed, y + 5, (a + b) / 2, 0.12, 10, b - a); for (let p = a + 0.07; p <= b - 0.07; p += Math.max(1.5, (b - a) / Math.ceil((b - a) / 2.2))) post(ed.fixed, p); post(ed.fixed, b - 0.07); }
      }
    }
  }

  // A stylized tree: a trunk and a faceted crown. Maples are orange, golds
  // yellow, pines a stack of green cones. `seed` varies the lean and the crown.
  function tree(x: number, z: number, kind: 'maple' | 'gold' | 'pine', scale: number, seed: number, cutaway?: string): void {
    const t = new THREE.Group();
    const trunkH = (kind === 'pine' ? 1.6 : 2.4) * scale;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.26 * scale, trunkH, 7), woodDark);
    trunk.position.y = trunkH / 2;
    trunk.castShadow = true;
    t.add(trunk);
    if (kind === 'pine') {
      const green = toon(0x3e7d4a);
      for (let i = 0; i < 3; i++) {
        const c = new THREE.Mesh(faceted(new THREE.ConeGeometry((2.0 - i * 0.45) * scale, 2.2 * scale, 7)), green);
        c.position.y = trunkH + (0.6 + i * 1.3) * scale;
        c.rotation.y = seed + i;
        c.castShadow = true;
        t.add(c);
      }
    } else {
      const crown = toon(kind === 'maple' ? 0xe8713a : 0xe6b83c);
      for (let i = 0; i < 4; i++) {
        const r = (1.5 + ((seed * 7 + i * 3) % 4) * 0.2) * scale;
        const c = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), crown);
        const a = seed * 1.3 + i * 1.7;
        c.position.set(Math.cos(a) * 0.9 * scale, trunkH + (0.6 + (i % 2) * 0.9) * scale, Math.sin(a) * 0.9 * scale);
        c.castShadow = true;
        t.add(c);
      }
    }
    t.position.set(x, 0, z);
    t.rotation.set(0, seed, (seed % 3 - 1) * 0.03);
    g.add(t);
    if (cutaway) for (const c of t.children) onRoof(c as THREE.Mesh, cutaway, true);
    physics.staticBox(new THREE.Vector3(x, trunkH / 2, z), new THREE.Vector3(0.3 * scale, trunkH / 2, 0.3 * scale));
  }

  dressCompound({ g, physics, lights, onRoof, mats: { wood, woodDark, woodLight, stone, stoneDark, plaster, iron, tile, tileEdge, lantern: lanternMat } });
  const valley = buildValley({ g, physics, lights, onRoof, tag, flames, mats: { woodDark, woodLight, stone, stoneDark, iron, tile, tileEdge, lantern: lanternMat } });
  zones.push(...valley.zones);
  footprints.push(...valley.footprints);
  animated.push(valley);

  // Bake: each named roof (and named wall) into one mesh per material, then
  // everything else that never moves into one mesh per material.
  const roofGroups = new Map<string, THREE.Mesh[]>();
  for (const m of occluders) {
    if (!m.userData.cutaway) continue;
    const key = `${m.userData.cutaway}|${(m.material as THREE.Material).uuid}|${m.castShadow ? 1 : 0}|${m.userData.ghost ? 1 : 0}`;
    const list = roofGroups.get(key);
    if (list) list.push(m); else roofGroups.set(key, [m]);
  }
  g.updateMatrixWorld(true);
  const merged = [...occluders.filter((m) => !m.userData.cutaway), ...[...roofGroups.values()].map((list) => mergeMeshes(list, g))];
  occluders.splice(0, occluders.length, ...merged);
  bakeStatic(g, new Set(occluders));

  const roofZone: Zone = { id: 'roof', min: new THREE.Vector3(-HX - 2, 2.3, -HZ - 2), max: new THREE.Vector3(HX + 2, 40, HZ + 2), label: 'Rooftops' };
  zones.push(roofZone);
  const general = new Set<string>(['courtyard', 'roof', 'valley', 'compound']);
  Object.assign(zones.find((z) => z.id === 'valley')!, { general: true, area: true, jp: '谷' });
  return {
    group: g, backdrop, zones, footprints, plaques, craneHook: hook, occluders, onRoof,
    pond: { center: P.center, radius: P.radius, surfaceY: P.surfaceY },
    waters: [],
    flames,
    zoneAt(p) {
      // Specific places first, the roofs by height, the courtyard as the
      // ground floor's default inside the walls, the valley outside them.
      for (const z of zones) if (!general.has(z.id) && inside(z, p)) return z;
      if (inside(roofZone, p)) return roofZone;
      const yard = zones.find((z) => z.id === 'courtyard')!;
      if (inside(yard, p)) return yard;
      const open = zones.find((z) => z.id === 'valley')!;
      return inside(open, p) ? open : null;
    },
    indoorsAt(p) {
      for (const z of zones) if (z.indoors && inside(z, p)) {
        const edge = Math.min(p.x - z.min.x, z.max.x - p.x, p.z - z.min.z, z.max.z - p.z);
        return THREE.MathUtils.clamp(edge / 2, 0, 1);
      }
      return 0;
    },
    openAt(p) { return openness(p.x, p.z); },
    groundAt: heightAt,
    update(time) { for (const a of animated) a.update(time); },
  };
}

function inside(z: Zone, p: THREE.Vector3): boolean {
  return p.x >= z.min.x && p.x <= z.max.x && p.y >= z.min.y && p.y <= z.max.y && p.z >= z.min.z && p.z <= z.max.z;
}

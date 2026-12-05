import * as THREE from 'three';
import { signal } from '@preact/signals';
import type { Game } from '../app/game';
import { Enemy } from './enemies';
import type { BlowLog } from './fight';
import { FIGHT, type Timing } from './rules';

// The test dummy in the yard's training corner (issue #114): a body that
// takes every bare-hand blow and never falls, with a card beside it giving
// the frame data of the last blow thrown at it. It stands whenever the
// compound does, apart from the fights' own lists, so a fight starting or
// ending never takes it down.

export const DUMMY_AT = new THREE.Vector3(-17.5, 0, 6.8);
// The card shows while the player stands this close.
const NEAR = 7;
// How far past the dummy, in fractions of the screen's width, the player
// must cross on screen before the card moves to its other side.
const SWAP = 0.03;
// The dummy goes up within this many metres of the player, and down past `FAR`.
const BUILD = 45;
const FAR = 60;

export interface FrameCard {
  // Where it sits on the screen, in percent: the dummy's head.
  x: number;
  y: number;
  // The side of the head it stands on: away from the player, so it never covers them.
  side: 'left' | 'right';
  move: string | null;
  startup: number;
  active: number;
  recovery: number;
  // Frames ahead once the blow ends, if it hit; null on a whiff.
  onHit: number | null;
  hits: number;
  scale: number;
  stun: number;
  cap: number;
  burst: boolean;
}

export const yardUi = { card: signal<FrameCard | null>(null) };

type Reading = Omit<FrameCard, 'x' | 'y' | 'side'>;
const EMPTY: Reading = { move: null, startup: 0, active: 0, recovery: 0, onHit: null, hits: 0, scale: 1, stun: 0, cap: FIGHT.comboStunCap, burst: false };

export class Yard {
  dummy: Enemy | null = null;
  private reading: Reading = EMPTY;
  private head = new THREE.Vector3();
  private body = new THREE.Vector3();
  private side: FrameCard['side'] = 'right';

  constructor(private game: Game) {}

  reset(): void { this.reading = EMPTY; }

  // A blow just connected or whiffed. Read it if it was thrown at the dummy.
  observe(line: BlowLog, target: Enemy | null, tm: Timing): void {
    const d = this.dummy;
    if (!d || (target !== d && (target || !this.near()))) return;
    const hit = target === d;
    this.reading = {
      move: FIGHT.moves[line.blow].label, startup: tm.startup, active: tm.active, recovery: tm.recovery,
      onHit: hit ? line.adv : null, hits: hit ? (line.burst ? 0 : line.hits + 1) : 0, scale: line.scale,
      stun: hit ? d.combo.stun : 0, cap: FIGHT.comboStunCap, burst: line.burst,
    };
  }

  private near(): boolean { return !!this.dummy && this.dummy.position.distanceTo(this.game.player.position) < NEAR; }

  update(dt: number): void {
    const g = this.game;
    const d2 = DUMMY_AT.distanceTo(g.player.position);
    if (!this.dummy && g.world.isStanding('home') && d2 < BUILD) {
      this.dummy = new Enemy(g, 'dummy', DUMMY_AT.clone());
      this.dummy.yaw = -Math.PI / 2;
    } else if (this.dummy && (!g.world.isStanding('home') || d2 > FAR)) {
      this.dummy.dispose();
      this.dummy = null;
      this.reading = EMPTY;
    }
    const d = this.dummy;
    if (d) {
      // It stands where it was put, whatever pushes it.
      d.position.x = DUMMY_AT.x; d.position.z = DUMMY_AT.z;
      d.update(dt);
    }
    let card: FrameCard | null = null;
    if (d && this.near()) {
      const cam = g.renderer.camera;
      this.head.copy(d.position).add(new THREE.Vector3(0, d.height + 0.25, 0)).project(cam);
      if (this.head.z < 1 && Math.abs(this.head.x) < 1.1 && Math.abs(this.head.y) < 1.1) {
        this.body.copy(g.player.position).project(cam);
        // Screen x runs -1 to 1, so SWAP of the width is twice that in these units.
        const past = this.body.x - this.head.x;
        if (past > 2 * SWAP) this.side = 'left';
        else if (past < -2 * SWAP) this.side = 'right';
        card = { ...this.reading, x: (this.head.x * 0.5 + 0.5) * 100, y: (-this.head.y * 0.5 + 0.5) * 100, side: this.side };
      }
    }
    if (card || yardUi.card.value) yardUi.card.value = card;
  }
}

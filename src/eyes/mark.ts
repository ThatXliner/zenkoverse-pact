import * as THREE from 'three';
import type { Avatar } from '../character/avatar';
import { EYES, EYE_SIDE, type EyeId } from './registry';

// The Eye as others see it on a body: a large iris of the Eye's colour in
// the socket it took, ruled round in ink and lit by a faint glow, and a
// glint trailing back from it, as a panel draws an eye that is not a
// natural one. The glint stands off the side of the head, so it reads from
// the top-down camera as a tick on that side.

// Authored in the body's frame at the point between the eyes, in metres:
// +X right, +Y up, -Z forward.
function glint(side: number): THREE.BufferGeometry {
  const pts: number[] = [];
  const idx: number[] = [];
  const N = 8;
  // A tapering stroke from the eye back past the ear, in two crossed
  // ribbons (one flat, one upright) so it keeps its width from any angle.
  for (const upright of [false, true]) {
    const base = pts.length / 3;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const x = side * (0.05 + t * 0.1), y = 0.006 + t * 0.018, z = -0.01 + t * 0.1;
      const w = 0.011 * (1 - t) ** 1.3 + 0.001;
      if (upright) pts.push(x, y - w, z, x, y + w, z);
      else pts.push(x - side * w * 0.4, y, z - w, x + side * w * 0.4, y, z + w);
      if (i < N) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setIndex(idx);
  return g;
}

const IRIS = new THREE.CircleGeometry(0.021, 24);
const PUPIL = new THREE.CircleGeometry(0.007, 16);
const RIM = new THREE.RingGeometry(0.021, 0.026, 24);
const GLOW = new THREE.CircleGeometry(0.055, 24);
// From afar (the top-down camera) the iris is a few pixels, so a diamond of
// the Eye's colour, ruled in ink, stands beside the head on its side at a
// fixed size on screen. Up close the iris itself reads and the diamond fades.
let diamond: THREE.CanvasTexture | null = null;
function diamondTexture(): THREE.CanvasTexture {
  if (diamond) return diamond;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d')!;
  x.beginPath(); x.moveTo(16, 2); x.lineTo(28, 16); x.lineTo(16, 30); x.lineTo(4, 16); x.closePath();
  x.fillStyle = '#ffffff'; x.fill();
  x.lineWidth = 3; x.strokeStyle = '#14110f'; x.stroke();
  diamond = new THREE.CanvasTexture(c);
  diamond.colorSpace = THREE.SRGBColorSpace;
  return diamond;
}
const FAR = 7;
const seen = new THREE.Vector3();
const GLINT = { left: glint(-1), right: glint(1) };

export class EyeMark {
  private group = new THREE.Group();
  private iris: THREE.Mesh;
  private glow: THREE.Mesh;
  private trail: THREE.Mesh;
  private irisMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private inkMat = new THREE.MeshBasicMaterial({ color: 0x14110f });
  private tickMat = new THREE.SpriteMaterial({ map: diamondTexture(), color: 0xffffff, depthTest: false, depthWrite: false, sizeAttenuation: false });
  private glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false });
  private trailMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  id: EyeId | null = null;

  constructor(private avatar: Avatar) {
    const s = EYE_SIDE === 'right' ? 1 : -1;
    this.iris = new THREE.Mesh(IRIS, this.irisMat);
    this.iris.position.set(s * 0.031, 0.003, -0.018);
    this.iris.rotation.y = Math.PI;
    const pupil = new THREE.Mesh(PUPIL, this.inkMat);
    pupil.position.z = 0.0006;
    const rim = new THREE.Mesh(RIM, this.inkMat);
    rim.position.z = -0.0003;
    this.glow = new THREE.Mesh(GLOW, this.glowMat);
    this.glow.position.z = -0.001;
    this.glow.renderOrder = 3;
    this.iris.add(pupil, rim, this.glow);
    for (const m of [pupil, rim, this.glow]) { m.castShadow = false; m.frustumCulled = false; }
    this.trail = new THREE.Mesh(GLINT[EYE_SIDE], this.trailMat);
    this.trail.renderOrder = 4;
    const tick = new THREE.Sprite(this.tickMat);
    tick.scale.set(0.012, 0.012, 1);
    tick.position.set(s * 0.24, 0.06, 0.04);
    tick.renderOrder = 5;
    tick.frustumCulled = false;
    tick.onBeforeRender = (_r, _s, cam) => { tick.getWorldPosition(seen); this.tickMat.opacity = THREE.MathUtils.smoothstep(cam.position.distanceTo(seen), FAR - 2, FAR); };
    this.group.add(tick);
    for (const m of [this.iris, this.trail]) { m.castShadow = false; m.frustumCulled = false; this.group.add(m); }
    this.group.matrixAutoUpdate = false;
    this.group.matrix.copy(avatar.eyeFrame);
    this.group.visible = false;
    avatar.bones.get('Head')?.add(this.group);
  }

  set(id: EyeId | null): void {
    if (id === this.id) return;
    this.id = id;
    this.group.visible = id !== null;
    if (!id) return;
    this.irisMat.color.set(EYES[id].color);
    this.trailMat.color.set(EYES[id].color);
    this.glowMat.color.set(EYES[id].color);
    this.tickMat.color.set(EYES[id].color);
  }

  dispose(): void { this.group.removeFromParent(); this.irisMat.dispose(); this.inkMat.dispose(); this.glowMat.dispose(); this.tickMat.dispose(); this.trailMat.dispose(); }
}

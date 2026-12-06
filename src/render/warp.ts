import * as THREE from 'three';
import { Effect } from 'postprocessing';

// Space bent round a point on the screen: the frame is pulled in toward it
// (a positive pinch) or thrown out from it (negative), and turned about it.
// Dark Dimension's seams draw the world in as they take something and push
// it aside as they let something out. Up to four at once.
const MAX = 4;

const frag = /* glsl */ `
uniform vec4 warps[${MAX}];
uniform float twists[${MAX}];
uniform float aspect;

void mainUv(inout vec2 uv) {
  for (int i = 0; i < ${MAX}; i++) {
    vec4 w = warps[i];
    if (w.w == 0.0 && twists[i] == 0.0) continue;
    vec2 d = uv - w.xy;
    d.x *= aspect;
    float r = length(d);
    if (r >= w.z || r < 1e-5) continue;
    float k = 1.0 - r / w.z;
    k = k * k * (3.0 - 2.0 * k);
    // Pinch: each point samples from further out, so the world is pulled in.
    vec2 n = d / r;
    d += n * w.w * k * r;
    float a = twists[i] * k * k;
    float c = cos(a), s = sin(a);
    d = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
    d.x /= aspect;
    uv = w.xy + d;
  }
}
`;

interface Warp { at: THREE.Vector3; radius: number; pinch: number; twist: number; t: number; max: number }

export class WarpEffect extends Effect {
  private list: Warp[] = [];
  private v = new THREE.Vector3();
  private side = new THREE.Vector3();

  constructor() {
    super('WarpEffect', frag, {
      uniforms: new Map<string, THREE.Uniform>([
        ['warps', new THREE.Uniform(Array.from({ length: MAX }, () => new THREE.Vector4()))],
        ['twists', new THREE.Uniform(new Array(MAX).fill(0))],
        ['aspect', new THREE.Uniform(1)],
      ]),
    });
  }

  // Bends space round `at` for `seconds`, out to `radius` metres there. It
  // comes on fast and lets go slowly.
  add(at: THREE.Vector3, radius: number, pinch: number, twist: number, seconds: number): void {
    if (this.list.length >= MAX) this.list.shift();
    this.list.push({ at: at.clone(), radius, pinch, twist, t: 0, max: seconds });
  }

  clear(): void { this.list.length = 0; }

  get active(): boolean { return this.list.length > 0; }

  stage(cam: THREE.PerspectiveCamera, dt: number): void {
    const warps = this.uniforms.get('warps')!.value as THREE.Vector4[];
    const twists = this.uniforms.get('twists')!.value as number[];
    this.uniforms.get('aspect')!.value = cam.aspect;
    this.list = this.list.filter((w) => (w.t += dt) < w.max);
    this.side.set(1, 0, 0).applyQuaternion(cam.quaternion);
    for (let i = 0; i < MAX; i++) {
      const w = this.list[i];
      const behind = w ? this.v.copy(w.at).sub(cam.position).dot(cam.getWorldDirection(new THREE.Vector3())) < 0.2 : true;
      if (!w || behind) { warps[i]!.set(0, 0, 0, 0); twists[i] = 0; continue; }
      const u = w.t / w.max;
      const env = u < 0.18 ? Math.sin((u / 0.18) * Math.PI * 0.5) : Math.pow(1 - (u - 0.18) / 0.82, 2);
      this.v.copy(w.at).project(cam);
      const x = this.v.x * 0.5 + 0.5, y = this.v.y * 0.5 + 0.5;
      this.v.copy(w.at).addScaledVector(this.side, w.radius).project(cam);
      // Radius in screen heights, as the shader measures it.
      const r = Math.min(0.6, Math.abs(this.v.x * 0.5 + 0.5 - x) * cam.aspect);
      warps[i]!.set(x, y, r, w.pinch * env);
      twists[i] = w.twist * env;
    }
  }
}

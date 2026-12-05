import * as THREE from 'three';

export interface Environment {
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  // The light as it stands this frame, blended from the stages round the player.
  readonly mood: Mood;
  update(camera: THREE.Camera, time: number, stages: readonly StageWeight[]): void;
}

// How much of a stage's light reaches where the player stands (src/world/regions.ts).
// A stage that sits inside another (`over`) is laid on top of the blend by its weight;
// the others' weights sum to 1.
export interface StageWeight { readonly id: string; readonly over: boolean; readonly w: number }

// The light of one stage of the journey: where the sun stands and its colour,
// the sky's fill and the ground's bounce, the haze and the painted sky.
export interface Mood {
  sun: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  sky: THREE.Color;
  ground: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  horizon: THREE.Color;
  mid: THREE.Color;
  zenith: THREE.Color;
}

// Light colours as sRGB hex; the painted sky's bands as the linear values its shader mixes.
type Rgb = [number, number, number];
const mood = (m: { sun: Rgb; sunColor: number; sunIntensity: number; sky: number; ground: number; fogColor: number; fogDensity: number; horizon: Rgb; mid: Rgb; zenith: Rgb }): Mood => ({
  sun: new THREE.Vector3(...m.sun).normalize(), sunColor: new THREE.Color(m.sunColor), sunIntensity: m.sunIntensity,
  sky: new THREE.Color(m.sky), ground: new THREE.Color(m.ground), fogColor: new THREE.Color(m.fogColor), fogDensity: m.fogDensity,
  horizon: new THREE.Color().setRGB(...m.horizon), mid: new THREE.Color().setRGB(...m.mid), zenith: new THREE.Color().setRGB(...m.zenith),
});

// One late afternoon along the journey, a little different at each stage.
// The Academy is the page as it was drawn: the sun low in the west, so every
// wall throws a long shadow across the courtyard; the shade is blue, the lit
// side is warm. The valley opens out and the haze thins. Up on the pass the
// air is cool and clear: a whiter sun a little higher, a deeper sky, a grey
// haze. The outskirts are later and warmer, the sun lower and amber. Over
// Shinonome the sun is lowest and rose, the haze rose-grey. Each is a nudge
// to the light and the haze, never a grade over the page: the paper and the
// ink are the page's own (src/render/manga.ts).
export const MOODS: Readonly<Record<string, Mood>> = {
  compound: mood({ sun: [-0.72, 0.42, 0.26], sunColor: 0xffd9a6, sunIntensity: 3.1, sky: 0x9fb8e6, ground: 0xb08a66, fogColor: 0xe9c2a0, fogDensity: 0.0032, horizon: [0.98, 0.78, 0.58], mid: [0.62, 0.72, 0.86], zenith: [0.3, 0.47, 0.78] }),
  valley: mood({ sun: [-0.84, 0.469, 0.273], sunColor: 0xffd59c, sunIntensity: 3.2, sky: 0xa0b9e6, ground: 0xb28c64, fogColor: 0xeac6a2, fogDensity: 0.0027, horizon: [0.98, 0.79, 0.57], mid: [0.62, 0.73, 0.86], zenith: [0.3, 0.48, 0.79] }),
  pass: mood({ sun: [-0.786, 0.53, 0.318], sunColor: 0xffeed6, sunIntensity: 2.75, sky: 0x9cbcec, ground: 0xa48c72, fogColor: 0xdcd4cc, fogDensity: 0.0024, horizon: [0.93, 0.84, 0.72], mid: [0.58, 0.71, 0.88], zenith: [0.26, 0.44, 0.8] }),
  outskirts: mood({ sun: [-0.85, 0.454, 0.268], sunColor: 0xffcf94, sunIntensity: 3.35, sky: 0xa4b6e0, ground: 0xb6896a, fogColor: 0xedbf98, fogDensity: 0.0034, horizon: [0.99, 0.76, 0.54], mid: [0.65, 0.71, 0.84], zenith: [0.31, 0.46, 0.76] }),
  city: mood({ sun: [-0.862, 0.438, 0.255], sunColor: 0xffc99e, sunIntensity: 3.45, sky: 0xa8b2de, ground: 0xb2876e, fogColor: 0xe7bcaa, fogDensity: 0.0035, horizon: [0.98, 0.74, 0.61], mid: [0.67, 0.7, 0.85], zenith: [0.32, 0.43, 0.74] }),
};

// The sky is a painted gradient with a few flat cloud bands and a soft sun
// glow, drawn on a dome behind everything.
function skyDome(): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { time: { value: 0 }, sunDir: { value: new THREE.Vector3() }, horizon: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, zenith: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: `varying vec3 vDir; uniform float time; uniform vec3 sunDir; uniform vec3 horizon; uniform vec3 mid; uniform vec3 zenith;
      float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
      void main(){
        float y = clamp(vDir.y, -0.05, 1.0);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, y));
        col = mix(col, zenith, smoothstep(0.2, 0.75, y));
        // Sun: a hard disc and a warm bloom around it.
        float s = dot(normalize(vDir), sunDir);
        col += vec3(1.0, 0.72, 0.42) * smoothstep(0.988, 0.995, s) * 0.55;
        col += vec3(1.0, 0.62, 0.3) * pow(max(0.0, s), 14.0) * 0.3;
        // Cloud bands: flat shapes with a lit top edge and a lilac underside.
        vec2 uv = vDir.xz / max(0.1, vDir.y + 0.18);
        float c = n2(uv * 1.5 + vec2(time * 0.006, 0.0)) * 0.6 + n2(uv * 3.2 + vec2(time * 0.011, 7.0)) * 0.4;
        float cloud = smoothstep(0.56, 0.6, c) * smoothstep(0.02, 0.2, y) * (1.0 - smoothstep(0.55, 0.9, y));
        float lit = smoothstep(0.6, 0.66, c + 0.03 * sunDir.y);
        vec3 cloudCol = mix(vec3(0.74, 0.66, 0.82), vec3(1.0, 0.95, 0.9), lit);
        col = mix(col, cloudCol, cloud * 0.92);
        gl_FragColor = vec4(min(col, vec3(1.0)), 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  return { mesh: m, mat };
}

export function setupEnvironment(scene: THREE.Scene): Environment {
  scene.background = new THREE.Color(0xf1c79b);
  const dome = skyDome();
  scene.add(dome.mesh);
  // A little warm haze, enough to lift the far hills off the sky.
  const fog = new THREE.FogExp2(0xe9c2a0, 0.0032);
  scene.fog = fog;

  const sun = new THREE.DirectionalLight(0xffd9a6, 3.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 160;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  const sc = sun.shadow.camera;
  sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40;
  scene.add(sun, sun.target);

  // Sky blue from above, warm ground bounce from below: the shade reads cool.
  const hemi = new THREE.HemisphereLight(0x9fb8e6, 0xb08a66, 1.15);
  scene.add(hemi);

  // The light this frame, blended in place; the lights and the dome share its objects.
  const now = mood({ sun: [0, 1, 0], sunColor: 0, sunIntensity: 0, sky: 0, ground: 0, fogColor: 0, fogDensity: 0, horizon: [0, 0, 0], mid: [0, 0, 0], zenith: [0, 0, 0] });
  const u = dome.mat.uniforms;
  u.sunDir!.value = now.sun; u.horizon!.value = now.horizon; u.mid!.value = now.mid; u.zenith!.value = now.zenith;
  sun.color = now.sunColor; hemi.color = now.sky; hemi.groundColor = now.ground; fog.color = now.fogColor;

  return {
    sun, hemi, mood: now,
    update(camera, time, stages) {
      blend(now, stages);
      sun.intensity = now.sunIntensity;
      fog.density = now.fogDensity;
      u.time!.value = time;
      // The compound is small enough for one shadow frustum; it follows the
      // camera in steps so the shadow texels never swim.
      const p = camera.position;
      sun.target.position.set(Math.round(p.x / 4) * 4, 0, Math.round(p.z / 4) * 4);
      sun.position.copy(sun.target.position).addScaledVector(now.sun, 70);
      sun.target.updateMatrixWorld();
    },
  };
}

// Mixes the stages' moods into `out` by their weights: the open stages
// summed, then each stage inside another laid over them.
function blend(out: Mood, stages: readonly StageWeight[]): void {
  out.sun.set(0, 0, 0); out.sunColor.setRGB(0, 0, 0); out.sunIntensity = 0;
  out.sky.setRGB(0, 0, 0); out.ground.setRGB(0, 0, 0); out.fogColor.setRGB(0, 0, 0); out.fogDensity = 0;
  out.horizon.setRGB(0, 0, 0); out.mid.setRGB(0, 0, 0); out.zenith.setRGB(0, 0, 0);
  for (const s of stages) if (!s.over) add(out, moodOf(s.id), s.w);
  for (const s of stages) if (s.over) { scale(out, 1 - s.w); add(out, moodOf(s.id), s.w); }
  out.sun.normalize();
}

function moodOf(id: string): Mood {
  const m = MOODS[id];
  if (!m) throw new Error(`no mood for the stage ${id}`);
  return m;
}

function add(out: Mood, m: Mood, w: number): void {
  out.sun.addScaledVector(m.sun, w);
  addColor(out.sunColor, m.sunColor, w); out.sunIntensity += m.sunIntensity * w;
  addColor(out.sky, m.sky, w); addColor(out.ground, m.ground, w);
  addColor(out.fogColor, m.fogColor, w); out.fogDensity += m.fogDensity * w;
  addColor(out.horizon, m.horizon, w); addColor(out.mid, m.mid, w); addColor(out.zenith, m.zenith, w);
}

function scale(out: Mood, k: number): void {
  out.sun.multiplyScalar(k); out.sunColor.multiplyScalar(k); out.sunIntensity *= k;
  out.sky.multiplyScalar(k); out.ground.multiplyScalar(k); out.fogColor.multiplyScalar(k); out.fogDensity *= k;
  out.horizon.multiplyScalar(k); out.mid.multiplyScalar(k); out.zenith.multiplyScalar(k);
}

function addColor(out: THREE.Color, c: THREE.Color, w: number): void { out.r += c.r * w; out.g += c.g * w; out.b += c.b * w; }

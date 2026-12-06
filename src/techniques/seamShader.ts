import * as THREE from 'three';

// The seam Dark Dimension cuts in space, drawn in one pass on a quad that
// faces the camera. In metres on the quad (x along the cut, y across it):
//   the cut: an almond `len` long and `wide` across, its edge torn and
//     crawling, and cracks running on past both tips like a split in glass;
//   the rim: a white-hot line that blooms, a band of the Technique's colour,
//     and a brush-ink border that throws out spikes;
//   inside: the timeless space, a black that turns slowly, washed in bands
//     of deep colour, with motes streaming in (something taken) or out
//     (something let out);
//   after it shuts, the crack it left, fading.
// Hard steps, not soft gradients, so it sits on the manga page.

// Every point of the quad sits at the depth of its centre, a little toward
// the eye, so a floor or wall it crosses does not cut it off, while a body
// standing in front of it still does.
const vert = /* glsl */ `
uniform float uLift;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  view.z = centre.z + uLift;
  gl_Position = projectionMatrix * view;
}
`;

const frag = /* glsl */ `
uniform vec2 uHalf;
uniform float uLen;
uniform float uWide;
uniform float uTime;
uniform float uFlow;
uniform float uScar;
uniform float uFade;
uniform float uSeed;
uniform vec3 uColor;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return v;
}

// The cracks past the tips: a jagged line along x, out to reach, thinning.
float crack(vec2 p, float from, float reach, float s) {
  float ax = abs(p.x);
  if (ax < from * 0.8 || ax > reach) return 0.0;
  float t = (ax - from) / max(reach - from, 1e-3);
  float y = (noise(vec2(p.x * 9.0, s)) - 0.5) * 0.16 * (0.4 + t) + (noise(vec2(p.x * 31.0, s + 3.0)) - 0.5) * 0.04;
  float w = mix(0.022, 0.004, clamp(t, 0.0, 1.0));
  return step(abs(p.y - y), w);
}

void main() {
  vec2 p = (vUv * 2.0 - 1.0) * uHalf;
  vec3 ink = vec3(0.09, 0.066, 0.047);
  vec4 outc = vec4(0.0);

  float L = max(uLen, 1e-3);
  float t = p.x / L;
  float prof = pow(max(0.0, 1.0 - t * t), 0.72);
  // A torn, crawling edge, rougher while it is opening uWide.
  float tear = (fbm(vec2(p.x * 6.0 + uSeed, uTime * 3.5)) - 0.5) * 0.16 * (0.35 + uWide) + (noise(vec2(p.x * 22.0, uTime * 9.0 + uSeed)) - 0.5) * 0.035;
  float hw = uWide * prof + tear * prof;
  float d = abs(p.y) - hw;
  float inside = step(abs(t), 1.0);

  // Ink spikes thrown off the border.
  float spikeN = noise(vec2(p.x * 13.0 + uSeed, sign(p.y) * 5.0 + floor(uTime * 14.0) * 0.37));
  float spike = smoothstep(0.62, 0.95, spikeN) * 0.22 * prof * min(1.0, uWide * 5.0);
  float inkW = 0.035 + 0.025 * prof + spike;
  float rimW = 0.03 + uWide * 0.06;

  if (inside > 0.5 && uLen > 0.0) {
    if (d < -rimW) {
      // The space inside: polar about the centre, the angle wound by the
      // radius so the bands turn in a spiral, drawn in or thrown out.
      vec2 q = vec2(p.x / L, p.y / max(uWide, 0.02));
      float r = length(q);
      float a = atan(q.y, q.x);
      float swirl = fbm(vec2(a * 1.6 + r * 3.0 + uTime * 1.4 * uFlow, r * 4.0 - uTime * 2.2 * uFlow + uSeed));
      float band = floor(smoothstep(0.38, 0.78, swirl) * 3.0) / 3.0;
      vec3 deep = mix(vec3(0.0, 0.0, 0.012), uColor * 0.42, band * (0.35 + 0.65 * r));
      // Motes on rings, streaming along the radius.
      vec2 g = vec2(a * 5.0, log(r + 0.04) * 6.0 + uTime * 7.0 * uFlow);
      vec2 cell = floor(g);
      vec2 f = fract(g) - 0.5;
      float h = hash(cell + uSeed);
      float mote = step(0.82, h) * step(length(f * vec2(1.0, 0.35)), 0.11 + 0.08 * h);
      deep = mix(deep, mix(uColor * 1.6, vec3(1.6), h), mote * smoothstep(0.05, 0.4, r));
      // Darkest at the heart.
      deep *= smoothstep(0.0, 0.5, r) * 0.8 + 0.2;
      outc = vec4(deep, 1.0);
    } else if (d < -0.012) {
      outc = vec4(uColor * 1.7, 1.0);
    } else if (d < 0.006) {
      outc = vec4(vec3(2.4) + uColor * 0.6, 1.0);
    } else if (d < inkW) {
      outc = vec4(ink, 1.0);
    }
  }
  // Cracks past the tips, and the uScar the seam leaves when it shuts.
  float c = crack(p, uLen, uLen * 1.32 + 0.08, uSeed) * min(1.0, uLen * 4.0);
  float scarLine = uScar * crack(vec2(p.x, p.y), 0.0, uHalf.x * 0.82, uSeed);
  float core = max(c, scarLine);
  if (outc.a == 0.0 && core > 0.0) {
    float hot = step(abs(p.x), uHalf.x * 0.5) * uScar;
    outc = vec4(mix(ink, uColor * 1.6, hot * 0.6), 1.0);
  }
  if (outc.a == 0.0) discard;
  gl_FragColor = vec4(outc.rgb, outc.a * uFade);
}
`;

export function seamMaterial(color: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: {
      uHalf: { value: new THREE.Vector2(1, 1) },
      uLift: { value: 0.3 },
      uLen: { value: 0 },
      uWide: { value: 0 },
      uTime: { value: 0 },
      uFlow: { value: 1 },
      uScar: { value: 0 },
      uFade: { value: 1 },
      uSeed: { value: Math.random() * 50 },
      uColor: { value: new THREE.Color(color) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

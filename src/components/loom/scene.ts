/**
 * The Temporal Loom scene, adapted from design/references/temporal-loom.txt for the landing hero: loose threads are drawn
 * into a lattice, converge on one point and leave as a braid. The thread field, ribbons, sparks, lattice, core and bloom
 * are the supplied ones; what changed is
 * - colour: plum and lavender threads, a rose lattice, a small pink-to-ivory core,
 * - output: transparent (premultiplied alpha) instead of a nebula backdrop, with the starfield and lens effects removed,
 * - camera: fixed per layout (see FRAMES), with the convergence point pinned to a set place in the canvas,
 * - input: none. No orbit, pointer, wheel, keyboard or intro code, so it can't take focus, clicks or scrolling,
 * - pulse: a softened surge on a fixed beat of the scene's own clock (see pulseAge).
 *
 * Browser-only and heavy (three.js): Loom.tsx imports it on demand.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";

// ----------------------------------------------------------------------------
// config
// ----------------------------------------------------------------------------

/**
 * World layout of the loom. Everything runs along the +X axis:
 *
 *   X_START ── chaotic intake plume ── X_MOUTH ═ cone ═ X_NECK ═ barrels ═ X_B2 ── rods ── X_FLANGE ── braided cable ── X_END
 *
 * The same numbers are injected into every shader through GLSL_DEFINES so the
 * CPU-built lattice and the GPU-evaluated threads always agree.
 */

const X_START = -15.5;
const X_MOUTH = -2.6;
const X_NECK = -0.55;
const X_B1 = 0.75;
const X_B2 = 2.05;
const X_FLANGE = 3.15;
const X_END = 19.0;

/** Breakpoints of the thread parameter s∈[0,1]: more samples where threads curl. */
const S_MOUTH = 0.56;
const S_FLANGE = 0.78;

/** Lattice radii. */
const R_MOUTH = 1.62;
const R_NECK = 0.66;
const BARREL_PINCH = 0.1;

/** Thread envelope radii. */
const T_R_MOUTH = 1.16;
const T_R_CORE = 0.29;
const T_R_SPREAD = 7.6;

/** The white-hot point where every timeline is pulled together. */
const CORE_X = X_NECK - 0.3;

/** The pulse: where its front starts (just inside the left fade) and how fast it runs along X, in units per second. */
const PULSE_START = -10.5;
const PULSE_SPEED = 5.5;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Radius of the lattice skin at x (matches latticeR() in GLSL). */
function latticeRadius(x: number): number {
  if (x <= X_NECK) {
    const t = clamp01((x - X_MOUTH) / (X_NECK - X_MOUTH));
    return R_NECK + (R_MOUTH - R_NECK) * Math.pow(1 - t, 1.7);
  }
  if (x <= X_B2) {
    const [a, b] = x <= X_B1 ? [X_NECK, X_B1] : [X_B1, X_B2];
    const t = (x - a) / (b - a);
    return R_NECK - BARREL_PINCH * Math.sin(Math.PI * t);
  }
  return R_NECK;
}

type QualityName = "low" | "medium" | "high";

interface QualityProfile {
  threads: number;
  heroes: number;
  samples: number;
  sparks: number;
  dust: number;
  embers: number;
  msaa: number;
}

const QUALITY: Record<QualityName, QualityProfile> = {
  low: { threads: 1500, heroes: 220, samples: 160, sparks: 900, dust: 1800, embers: 380, msaa: 2 },
  medium: { threads: 2600, heroes: 330, samples: 192, sparks: 1600, dust: 3200, embers: 650, msaa: 4 },
  high: { threads: 3800, heroes: 440, samples: 256, sparks: 2400, dust: 4800, embers: 900, msaa: 4 },
};

const g = (n: number) => `(${Number.isInteger(n) ? n.toFixed(1) : String(n)})`;

const GLSL_DEFINES = /* glsl */ `
#define X_START ${g(X_START)}
#define X_MOUTH ${g(X_MOUTH)}
#define X_NECK ${g(X_NECK)}
#define X_B1 ${g(X_B1)}
#define X_B2 ${g(X_B2)}
#define X_FLANGE ${g(X_FLANGE)}
#define X_END ${g(X_END)}
#define S_MOUTH ${g(S_MOUTH)}
#define S_FLANGE ${g(S_FLANGE)}
#define R_MOUTH ${g(R_MOUTH)}
#define R_NECK ${g(R_NECK)}
#define T_R_MOUTH ${g(T_R_MOUTH)}
#define T_R_CORE ${g(T_R_CORE)}
#define T_R_SPREAD ${g(T_R_SPREAD)}
#define CORE_X ${g(CORE_X)}
#define PULSE_START ${g(PULSE_START)}
#define PULSE_SPEED ${g(PULSE_SPEED)}
#ifndef PI
#define PI 3.141592653589793
#endif
#ifndef TAU
#define TAU 6.283185307179586
#endif
#ifndef sq
#define sq(x) ((x) * (x))
#endif
`;

// ----------------------------------------------------------------------------
// util
// ----------------------------------------------------------------------------

const TAU = Math.PI * 2;

/** Small, fast, seedable PRNG so the loom looks identical on every load. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal sample (Box–Muller). */
function gaussian(rand: () => number): number {
  let u = 0;
  while (u === 0) u = rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

const easeInOutCubic = (t: number) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const easeInOutSine = (t: number) => -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2;

/** Frame-rate independent exponential smoothing factor. */
const damp = (lambda: number, dt: number) => 1 - Math.exp(-lambda * dt);

// ----------------------------------------------------------------------------
// shared
// ----------------------------------------------------------------------------

/**
 * Uniform objects shared by reference between every material, so one write per
 * frame updates the whole scene.
 */
interface SharedUniforms {
  uTime: THREE.IUniform<number>;
  uFlow: THREE.IUniform<number>;
  uPixelRatio: THREE.IUniform<number>;
  uResolution: THREE.IUniform<THREE.Vector2>;
  uFocus: THREE.IUniform<number>;
  uAperture: THREE.IUniform<number>;
  /** Seconds since the last pulse left PULSE_START (large when idle). */
  uSurge: THREE.IUniform<number>;
}

function createShared(): SharedUniforms {
  return {
    uTime: { value: 0 },
    uFlow: { value: 1 },
    uPixelRatio: { value: 1 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uFocus: { value: 16 },
    uAperture: { value: 0.0035 },
    uSurge: { value: 100 },
  };
}

// ----------------------------------------------------------------------------
// palette
// ----------------------------------------------------------------------------

/**
 * Thread colours: smoked plum through muted lavender, with a little dusty rose. Hue values in the thread params index
 * into this strip (it wraps), so neighbouring threads blend.
 */
const STOPS: Array<[number, string]> = [
  [0.0, "#6b4678"],
  [0.12, "#7d5c96"],
  [0.26, "#9a86c8"],
  [0.38, "#b3a3df"],
  [0.5, "#8d74b4"],
  [0.6, "#74507f"],
  [0.72, "#95587f"],
  [0.82, "#b87b9f"],
  [0.91, "#7d4a72"],
  [1.0, "#6b4678"],
];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function createPaletteTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * 4);
  const stops = STOPS.map(([t, hex]) => [t, ...hexToRgb(hex)] as const);
  for (let i = 0; i < size; i++) {
    const t = (i + 0.5) / size;
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1]![0]) k++;
    const a = stops[k]!;
    const b = stops[k + 1]!;
    const f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
    const s = f * f * (3 - 2 * f);
    data[i * 4 + 0] = Math.round(a[1] + (b[1] - a[1]) * s);
    data[i * 4 + 1] = Math.round(a[2] + (b[2] - a[2]) * s);
    data[i * 4 + 2] = Math.round(a[3] + (b[3] - a[3]) * s);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

// ----------------------------------------------------------------------------
// glsl/noise
// ----------------------------------------------------------------------------

/**
 * 3D simplex noise (Ian McEwan / Stefan Gustavson, MIT) plus small hash helpers.
 */
const NOISE_GLSL = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
            i.z + vec4(0.0, i1.z, i2.z, 1.0))
          + i.y + vec4(0.0, i1.y, i2.y, 1.0))
          + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

vec3 snoise3(vec3 p) {
  return vec3(
    snoise(p),
    snoise(p + vec3(31.416, -47.853, 12.793)),
    snoise(p + vec3(-23.721, 19.137, 61.423))
  );
}

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
`;

// ----------------------------------------------------------------------------
// glsl/path
// ----------------------------------------------------------------------------

/**
 * Shared description of the thread "envelope" — the shape every timeline is
 * pulled into. Requires GLSL_DEFINES.
 */
const PATH_GLSL = /* glsl */ `
float sToX(float s) {
  if (s < S_MOUTH) return mix(X_START, X_MOUTH, s / S_MOUTH);
  if (s < S_FLANGE) return mix(X_MOUTH, X_FLANGE, (s - S_MOUTH) / (S_FLANGE - S_MOUTH));
  return mix(X_FLANGE, X_END, (s - S_FLANGE) / (1.0 - S_FLANGE));
}

// 0 at the mouth, 1 at the far-left origin of the plume
float intakeU(float x) {
  return clamp((X_MOUTH - x) / (X_MOUTH - X_START), 0.0, 1.0);
}

// radius of the bundle of timelines at x (a trumpet bell, then a tight cable)
float envelope(float x) {
  if (x < X_MOUTH) return mix(T_R_MOUTH, T_R_SPREAD, pow(intakeU(x), 1.35));
  float r = mix(T_R_MOUTH, T_R_CORE, smoothstep(X_MOUTH, X_NECK, x));
  float o = max(x - X_FLANGE, 0.0);
  return r + o * 0.010 + o * o * 0.0009;
}

// how "white-hot" a timeline is at x (peaks inside the loom)
float heatAt(float x) {
  return smoothstep(X_MOUTH - 3.2, X_MOUTH + 0.4, x) * (1.0 - smoothstep(X_FLANGE - 0.4, X_FLANGE + 3.5, x));
}

float latticeR(float x) {
  if (x <= X_NECK) {
    float t = clamp((x - X_MOUTH) / (X_NECK - X_MOUTH), 0.0, 1.0);
    return R_NECK + (R_MOUTH - R_NECK) * pow(1.0 - t, 1.7);
  }
  return R_NECK;
}
`;

// ----------------------------------------------------------------------------
// atmosphere/Environment
// ----------------------------------------------------------------------------

const ENVIRONMENT_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const ENVIRONMENT_FRAG = /* glsl */ `
varying vec3 vDir;
${NOISE_GLSL}

float fbm(vec3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 6; i++) {
    s += a * snoise(p);
    p = p * 2.03 + vec3(1.7, -2.3, 0.9);
    a *= 0.5;
  }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 q = d * 1.9;
  vec3 w = vec3(fbm(q + vec3(1.7, 9.2, 3.1)), fbm(q + vec3(8.3, 2.8, 5.5)), fbm(q + vec3(4.1, 6.3, 1.2)));
  float n = fbm(q + w * 1.5);
  float n2 = fbm(q * 2.1 + w * 2.2 + vec3(7.0));
  float clouds = smoothstep(-0.1, 0.85, n);
  float wisps = smoothstep(0.1, 0.85, n2);

  // warm side in front of the camera, lavender to the right, plum everywhere else
  float c = max(dot(d, normalize(vec3(-0.06, -0.04, -1.0))), 0.0);
  float side = d.x / max(-d.z, 0.25);
  float left = smoothstep(0.05, -0.75, side);
  float right = smoothstep(-0.05, 0.75, side);

  vec3 col = vec3(0.020, 0.006, 0.018);
  col += vec3(0.040, 0.012, 0.034) * clouds;
  col += vec3(0.090, 0.022, 0.070) * wisps * clouds * (0.25 + left);
  col += vec3(0.050, 0.036, 0.095) * clouds * (0.2 + right);
  col += vec3(0.34, 0.12, 0.22) * clouds * pow(c, 14.0) * 0.55;
  col += vec3(0.60, 0.30, 0.42) * pow(c, 70.0) * (0.35 + clouds);
  // a soft overhead strip, so the rose metal has an edge to catch
  col += vec3(0.62, 0.36, 0.50) * smoothstep(0.55, 0.9, d.y);
  gl_FragColor = vec4(col, 1.0);
}
`;

/** Renders the plum studio once into a prefiltered cubemap: the reflection environment of the metal. Never seen directly. */
function bakeEnvironment(renderer: THREE.WebGLRenderer, size = 256): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const material = new THREE.ShaderMaterial({
    vertexShader: ENVIRONMENT_VERT,
    fragmentShader: ENVIRONMENT_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(10, 96, 48), material);
  scene.add(sphere);

  const cubeTarget = new THREE.WebGLCubeRenderTarget(size, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const cubeCamera = new THREE.CubeCamera(0.1, 100, cubeTarget);
  cubeCamera.update(renderer, scene);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromCubemap(cubeTarget.texture);
  pmrem.dispose();

  sphere.geometry.dispose();
  material.dispose();
  cubeTarget.dispose();
  return envTarget;
}

// ----------------------------------------------------------------------------
// atmosphere/Particles
// ----------------------------------------------------------------------------

/**
 * Additive light that leaves the target's alpha untouched. Only the lattice writes alpha, so the composite knows what is
 * solid (hides the hero) and what is light (adds to it).
 */
const LIGHT_BLENDING = {
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

const DOF_GLSL = /* glsl */ `
float cocPx(float viewZ) {
  return min(uAperture * abs(viewZ - uFocus) / viewZ * uResolution.y, 28.0 * uPixelRatio);
}
`;

const BOKEH_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vBokeh;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = length(c);
  if (r > 1.0) discard;
  float soft = exp(-r * r * 4.0);
  float disc = smoothstep(1.0, 0.8, r) * (0.7 + 0.3 * smoothstep(0.45, 0.95, r));
  float a = mix(soft, disc * 0.55, vBokeh);
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

function makePoints(
  count: number,
  attrs: Record<string, { array: Float32Array; size: number }>,
  material: THREE.ShaderMaterial,
): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  for (const [name, { array, size }] of Object.entries(attrs)) {
    geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

// ----------------------------------------------------------------- dust

const DUST_VERT = /* glsl */ `
${GLSL_DEFINES}
attribute vec4 aSeed;
uniform float uTime;
uniform float uFlow;
uniform float uPixelRatio;
uniform vec2 uResolution;
uniform float uFocus;
uniform float uAperture;
uniform float uIntensity;
uniform vec3 uBoxMin;
uniform vec3 uBoxSize;
varying vec3 vColor;
varying float vBokeh;
${NOISE_GLSL}
${DOF_GLSL}
void main() {
  vec3 p = uBoxMin + aSeed.xyz * uBoxSize;
  float drift = uTime * uFlow * (0.08 + aSeed.w * 0.12);
  p.x = uBoxMin.x + mod(p.x - uBoxMin.x + drift, uBoxSize.x);
  p += snoise3(p * 0.13 + vec3(0.0, uTime * 0.02, uTime * 0.015)) * 0.7;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float viewZ = max(-mv.z, 0.1);
  float coc = cocPx(viewZ);
  float size = mix(0.8, 2.0, aSeed.w) * uPixelRatio * clamp(uFocus / viewZ, 0.6, 2.5);
  float total = size + coc;
  gl_PointSize = max(total, 1.0) * 2.0;

  float dCore = length(p - vec3(CORE_X, 0.0, 0.0));
  float lit = 0.035 + 3.2 / (1.0 + dCore * dCore * 0.32);
  float edge = smoothstep(0.0, 1.5, p.x - uBoxMin.x) * smoothstep(0.0, 1.5, uBoxMin.x + uBoxSize.x - p.x);
  vec3 warm = vec3(1.0, 0.60, 0.80);
  vec3 cool = vec3(0.62, 0.52, 0.86);
  vec3 col = mix(cool, warm, clamp(2.2 / (1.0 + dCore * 0.35), 0.0, 1.0));
  float energy = (size * size) / max(total * total, 1e-3);
  vColor = col * lit * uIntensity * edge * max(energy, 0.03) * (0.5 + 0.5 * sin(uTime * (0.5 + aSeed.w) + aSeed.x * 50.0) * 0.6 + 0.3);
  vBokeh = smoothstep(4.0, 16.0, coc);
}
`;

class Dust {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms = { uIntensity: { value: 1 } };

  constructor(count: number, shared: SharedUniforms) {
    const rand = mulberry32(11);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seed.set([rand(), rand(), rand(), rand()], i * 4);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        uTime: shared.uTime,
        uFlow: shared.uFlow,
        uPixelRatio: shared.uPixelRatio,
        uResolution: shared.uResolution,
        uFocus: shared.uFocus,
        uAperture: shared.uAperture,
        uBoxMin: { value: new THREE.Vector3(-15, -7.5, -11) },
        uBoxSize: { value: new THREE.Vector3(32, 15, 20.5) },
      },
      vertexShader: DUST_VERT,
      fragmentShader: BOKEH_FRAG,
      transparent: true,
      depthWrite: false,
      ...LIGHT_BLENDING,
    });
    this.points = makePoints(count, { aSeed: { array: seed, size: 4 } }, material);
    this.points.renderOrder = 4;
  }
}

// ----------------------------------------------------------------- embers

const EMBER_VERT = /* glsl */ `
${GLSL_DEFINES}
attribute vec4 aSeed;
uniform float uTime;
uniform float uPixelRatio;
uniform vec2 uResolution;
uniform float uFocus;
uniform float uAperture;
uniform float uIntensity;
uniform float uBurst;
varying vec3 vColor;
varying float vBokeh;
${NOISE_GLSL}
${PATH_GLSL}
${DOF_GLSL}
void main() {
  float life = mix(2.6, 6.5, aSeed.x);
  float t = uTime / life + aSeed.y;
  float age = fract(t);
  float cycle = floor(t);
  float h1 = hash11(aSeed.z * 91.7 + cycle * 1.37);
  float h2 = hash11(aSeed.w * 53.1 + cycle * 2.11);
  float h3 = hash11(aSeed.x * 17.9 + cycle * 0.73);

  float sx = mix(X_MOUTH - 0.9, X_NECK + 1.4, h1 * h1);
  float ang = h2 * TAU;
  float rad = latticeR(sx) * mix(0.55, 1.05, h3);
  vec3 p0 = vec3(sx, sin(ang) * rad, cos(ang) * rad);
  vec3 radialDir = normalize(vec3(0.0, p0.y, p0.z) + 1e-4);
  vec3 vel = radialDir * mix(0.2, 1.05, h3) * (1.0 + uBurst * 2.0) + vec3(mix(-0.45, 0.15, h1), 0.3, 0.0);
  vec3 p = p0 + vel * age * life * 0.5;
  p += snoise3(p * 0.6 + vec3(0.0, uTime * 0.25, 0.0)) * 0.45 * age;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float viewZ = max(-mv.z, 0.1);
  float coc = cocPx(viewZ);
  float size = mix(0.9, 2.6, h3) * (1.0 - age * 0.6) * uPixelRatio * clamp(uFocus / viewZ, 0.6, 2.0);
  float total = size + coc;
  gl_PointSize = max(total, 1.0) * 2.0;

  float flicker = 0.65 + 0.35 * sin(uTime * (8.0 + h1 * 18.0) + h2 * 50.0);
  vec3 col = mix(vec3(1.0, 0.86, 0.90), vec3(0.86, 0.30, 0.56), smoothstep(0.0, 0.7, age));
  float fade = smoothstep(0.0, 0.06, age) * pow(1.0 - age, 1.6);
  float energy = (size * size) / max(total * total, 1e-3);
  vColor = col * fade * flicker * uIntensity * energy * 2.4;
  vBokeh = smoothstep(4.0, 16.0, coc);
}
`;

class Embers {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms = { uIntensity: { value: 1 }, uBurst: { value: 0 } };

  constructor(count: number, shared: SharedUniforms) {
    const rand = mulberry32(17);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seed.set([rand(), rand(), rand(), rand()], i * 4);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        uTime: shared.uTime,
        uPixelRatio: shared.uPixelRatio,
        uResolution: shared.uResolution,
        uFocus: shared.uFocus,
        uAperture: shared.uAperture,
      },
      vertexShader: EMBER_VERT,
      fragmentShader: BOKEH_FRAG,
      transparent: true,
      depthWrite: false,
      ...LIGHT_BLENDING,
    });
    this.points = makePoints(count, { aSeed: { array: seed, size: 4 } }, material);
    this.points.renderOrder = 4;
  }
}

// ----------------------------------------------------------------------------
// threads/ThreadField
// ----------------------------------------------------------------------------

interface ThreadFieldOptions {
  count: number;
  heroes: number;
  samples: number;
  seed?: number;
}

/** [weight, hueMin, hueMax]: mostly plum and lavender, some rose. */
const HUE_BANDS: Array<[number, number, number]> = [
  [0.3, 0.0, 0.14],
  [0.32, 0.22, 0.44],
  [0.2, 0.5, 0.64],
  [0.18, 0.74, 0.88],
];
const HUE_TOTAL = HUE_BANDS.reduce((s, b) => s + b[0], 0);

function pickHue(rand: () => number): number {
  let r = rand() * HUE_TOTAL;
  for (const [w, a, b] of HUE_BANDS) {
    if (r < w) return a + rand() * (b - a);
    r -= w;
  }
  return rand();
}

/**
 * Per-thread parameters, 4 RGBA texels per thread:
 *  0: theta, rho, seedA, seedB          — lane on the loom axis + noise seeds
 *  1: hue, intensity, widthPx, sStart   — look
 *  2: loopX, loopHalfW, loopR, loopPlane — optional curl
 *  3: fray, pulseSpeed, pulsePhase, cableVis
 */
function buildParams(count: number, heroes: number, seed: number): Float32Array {
  const rand = mulberry32(seed);
  const data = new Float32Array(count * 16);

  const clusterCount = Math.max(24, Math.round(count / 15));
  const clusters = Array.from({ length: clusterCount }, () => ({
    theta: rand() * TAU,
    rho: Math.sqrt(rand()) * 0.97,
    hue: pickHue(rand),
    spread: 0.025 + rand() * 0.075,
  }));

  for (let i = 0; i < count; i++) {
    const hero = i < heroes;
    const c = clusters[Math.floor(rand() * clusterCount)]!;
    let lx = Math.cos(c.theta) * c.rho + gaussian(rand) * c.spread;
    let ly = Math.sin(c.theta) * c.rho + gaussian(rand) * c.spread;
    const lr = Math.hypot(lx, ly);
    if (lr > 1) {
      lx /= lr;
      ly /= lr;
    }
    const theta = Math.atan2(ly, lx);
    const rho = Math.min(1, Math.hypot(lx, ly));

    const hue = (c.hue + gaussian(rand) * 0.022 + 1) % 1;
    const intensity = hero ? 0.1 + Math.pow(rand(), 2) * 0.32 : 0.016 + Math.pow(rand(), 3) * 0.09;
    const width = hero ? 1.4 + rand() * 2.0 : 0.6 + rand() * 0.5;
    const sStart = hero ? (rand() < 0.86 ? 0 : rand() * 0.28) : rand() < 0.6 ? 0 : rand() * 0.42;

    const isLoop = sStart < 0.12 && rand() < (hero ? 0.07 : 0.025);
    const loopX = -10.5 + rand() * 6.0;
    const loopHW = 0.85 + rand() * 0.7;
    const loopR = isLoop ? 0.22 + rand() * 0.36 : 0;
    const loopPlane = (rand() < 0.5 ? 0 : Math.PI) + gaussian(rand) * 0.45;

    const fray = rand() < 0.14 ? 0.45 + rand() * 0.85 : 0.03 + rand() * 0.1;
    const pulseSpeed = 1.5 + rand() * 2.4;
    const pulsePhase = rand();
    const cableVis = (hero && rand() < 0.55) || rand() < 0.04 ? 1 : 0;

    data.set(
      [
        theta,
        rho,
        rand(),
        rand(),
        hue,
        intensity,
        width,
        sStart,
        loopX,
        loopHW,
        loopR,
        loopPlane,
        fray,
        pulseSpeed,
        pulsePhase,
        cableVis,
      ],
      i * 16,
    );
  }
  return data;
}

const COMPUTE_VERT = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const COMPUTE_FRAG = /* glsl */ `
${GLSL_DEFINES}
uniform sampler2D uParams;
uniform float uTime;
uniform float uFlow;
uniform float uChaos;
uniform float uSpin;
uniform float uSamples;
uniform float uSurge;

${NOISE_GLSL}
${PATH_GLSL}

void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  int ti = id.y;
  float s = float(id.x) / (uSamples - 1.0);

  vec4 pa = texelFetch(uParams, ivec2(0, ti), 0); // theta, rho, seedA, seedB
  vec4 pl = texelFetch(uParams, ivec2(2, ti), 0); // loop
  vec4 pf = texelFetch(uParams, ivec2(3, ti), 0); // fray, pulse..., cableVis

  float x = sToX(s);
  float u = intakeU(x);
  float tf = uTime * uFlow;

  // ---- lane on the loom axis, wound into a helix as it passes the loom
  float wind = smoothstep(X_MOUTH - 1.6, X_NECK + 0.8, x);
  float outX = max(x - X_FLANGE, 0.0);
  float ang = pa.x + wind * (2.6 + uSpin) + outX * 0.32;
  float r = envelope(x) * pa.y;

  // the pulse swells the plume slightly as it passes
  float front = PULSE_START + uSurge * PULSE_SPEED;
  r *= 1.0 + exp(-sq((x - front) / 1.3)) * u * 0.1;

  vec3 pos = vec3(x, sin(ang) * r, cos(ang) * r);

  // ---- coherent turbulence in the intake: bundles drift together, then fray
  if (u > 0.0) {
    vec2 lane = vec2(cos(pa.x), sin(pa.x)) * pa.y;
    float A = uChaos * 2.45 * pow(u, 1.05);
    vec3 q = vec3(x * 0.21 - tf * 0.055, lane * 1.3);
    vec3 w = snoise3(q * 0.55 + vec3(3.1, 7.7, 1.9 + tf * 0.015));
    vec3 n = snoise3(q + w * 0.65);
    pos += vec3(n.x * 0.32, n.y + 0.22 * sin(x * 0.27 + 1.3), n.z) * A;

    float fa = uChaos * 0.7 * pow(u, 1.55);
    vec3 n2 = snoise3(vec3(x * 0.6 - tf * 0.16, pa.z * 17.0, pa.w * 11.0));
    pos += vec3(n2.x * 0.25, n2.y, n2.z) * fa;

    // a few timelines curl back on themselves before being drawn in
    if (pl.z > 0.0) {
      float lt = clamp((x - (pl.x - pl.y)) / (2.0 * pl.y), 0.0, 1.0);
      float e = lt * lt * (3.0 - 2.0 * lt);
      float la = e * TAU;
      float R = pl.z * (0.82 + 0.18 * sin(tf * 0.45 + pa.z * TAU));
      vec2 lo = vec2(-sin(la) * R, (1.0 - cos(la)) * R);
      pos.x += lo.x;
      pos.y += lo.y * cos(pl.w);
      pos.z += lo.y * sin(pl.w);
    }
  }

  // ---- far downstream the braided cable lets a few wisps go
  float o = smoothstep(X_FLANGE + 1.5, X_END - 2.5, x);
  if (o > 0.0) {
    vec3 n3 = snoise3(vec3(x * 0.32 - tf * 0.4, pa.z * 9.1, pa.w * 3.3));
    pos.yz += n3.yz * o * pf.x * 1.6;
  }
  pos.y += sin(x * 0.9 + tf * 0.8 + pa.z * TAU) * 0.01;

  gl_FragColor = vec4(pos, 1.0);
}
`;

/**
 * GPGPU pass: evaluates every sample of every timeline once per frame into a
 * float texture (x = sample, y = thread). Ribbons and sparks just read it.
 */
class ThreadField {
  readonly count: number;
  readonly heroes: number;
  readonly samples: number;
  readonly paramsTexture: THREE.DataTexture;
  readonly target: THREE.WebGLRenderTarget;
  readonly uniforms: {
    uParams: THREE.IUniform<THREE.Texture>;
    uSamples: THREE.IUniform<number>;
    uChaos: THREE.IUniform<number>;
    uSpin: THREE.IUniform<number>;
  };

  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;

  constructor(renderer: THREE.WebGLRenderer, opts: ThreadFieldOptions, shared: SharedUniforms) {
    this.count = opts.count;
    this.heroes = Math.min(opts.heroes, opts.count);
    this.samples = opts.samples;

    const params = buildParams(this.count, this.heroes, opts.seed ?? 20261126);
    this.paramsTexture = new THREE.DataTexture(params, 4, this.count, THREE.RGBAFormat, THREE.FloatType);
    this.paramsTexture.minFilter = THREE.NearestFilter;
    this.paramsTexture.magFilter = THREE.NearestFilter;
    this.paramsTexture.generateMipmaps = false;
    this.paramsTexture.needsUpdate = true;

    const floatRenderable = renderer.extensions.has("EXT_color_buffer_float");
    this.target = new THREE.WebGLRenderTarget(this.samples, this.count, {
      type: floatRenderable ? THREE.FloatType : THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });

    this.uniforms = {
      uParams: { value: this.paramsTexture },
      uSamples: { value: this.samples },
      uChaos: { value: 1 },
      uSpin: { value: 0 },
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        uTime: shared.uTime,
        uFlow: shared.uFlow,
        uSurge: shared.uSurge,
      },
      vertexShader: COMPUTE_VERT,
      fragmentShader: COMPUTE_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  get texture(): THREE.Texture {
    return this.target.texture;
  }

  compute(renderer: THREE.WebGLRenderer): void {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(prev);
  }

  dispose(): void {
    this.target.dispose();
    this.paramsTexture.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}

// ----------------------------------------------------------------------------
// threads/ThreadRibbons
// ----------------------------------------------------------------------------

const THREADRIBBONS_VERT = /* glsl */ `
${GLSL_DEFINES}
uniform sampler2D uPath;
uniform sampler2D uParams;
uniform sampler2D uPalette;
uniform float uSamples;
uniform vec2 uResolution;
uniform float uPixelRatio;
uniform float uTime;
uniform float uFlow;
uniform float uFocus;
uniform float uAperture;
uniform float uSurge;
uniform float uIntensity;
uniform float uWidth;

varying vec3 vColor;
varying float vOffset;
varying float vSigma;

${PATH_GLSL}

void main() {
  int ti = gl_InstanceID;
  int last = int(uSamples) - 1;
  int si = int(position.x + 0.5);
  float side = position.y;

  vec4 P = texelFetch(uPath, ivec2(si, ti), 0);
  vec3 pA = texelFetch(uPath, ivec2(max(si - 1, 0), ti), 0).xyz;
  vec3 pB = texelFetch(uPath, ivec2(min(si + 1, last), ti), 0).xyz;

  vec4 mv = modelViewMatrix * vec4(P.xyz, 1.0);
  vec4 clip = projectionMatrix * mv;
  vec4 cA = projectionMatrix * (modelViewMatrix * vec4(pA, 1.0));
  vec4 cB = projectionMatrix * (modelViewMatrix * vec4(pB, 1.0));
  vec2 hres = uResolution * 0.5;
  vec2 dir = (cB.xy / cB.w - cA.xy / cA.w) * hres;
  float dl = length(dir);
  dir = dl > 1e-4 ? dir / dl : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);

  vec4 p0 = texelFetch(uParams, ivec2(0, ti), 0);
  vec4 p1 = texelFetch(uParams, ivec2(1, ti), 0); // hue, intensity, width, sStart
  vec4 p3 = texelFetch(uParams, ivec2(3, ti), 0); // fray, pulseSpeed, pulsePhase, cableVis

  float s = float(si) / float(last);
  float xs = sToX(s);

  // ---- width: perspective + a cheap depth-of-field (circle of confusion)
  float viewZ = max(-mv.z, 0.1);
  float persp = clamp(uFocus / viewZ, 0.55, 1.8);
  float w = p1.z * uWidth * uPixelRatio * persp;
  float coc = min(uAperture * abs(viewZ - uFocus) / viewZ * uResolution.y, 16.0 * uPixelRatio);
  float wDraw = max(w + coc, 1.5);
  float sigma = wDraw * 0.5;
  float halfW = sigma * 1.9 + 0.75;
  clip.xy += nrm * side * halfW / hres * clip.w;
  gl_Position = clip;
  vOffset = side * halfW;
  vSigma = sigma;

  // ---- colour: plum and lavender strands that warm to pink inside the loom
  float hue = p1.x + 0.06 * sin(xs * 0.42 + p0.z * TAU + uTime * 0.2);
  vec3 base = textureLod(uPalette, vec2(hue, 0.5), 0.0).rgb;
  float heat = heatAt(xs);
  vec3 col = mix(base, vec3(1.0, 0.58, 0.76), heat * 0.5);

  float env = envelope(xs);
  float density = clamp(env / T_R_MOUTH, 0.12, 1.0);
  float I = p1.y * uIntensity * density * mix(1.0, 0.07 + 0.22 * exp(-sq((xs - CORE_X) / 0.8)), heat);

  // only marked strands stay vivid in the braided cable, the rest become its glow
  float cable = smoothstep(X_FLANGE - 0.2, X_FLANGE + 2.2, xs);
  I *= mix(1.0, mix(0.07, 1.25, p3.w), cable);
  col = mix(col, base * 1.1, cable * p3.w * 0.65);

  // data pulses flowing into and out of the loom
  float ph = xs * 0.85 - uTime * uFlow * p3.y + p3.z * TAU;
  float pulse = pow(max(0.5 + 0.5 * sin(ph), 0.0), 28.0);
  I *= 1.0 + pulse * 3.2;

  // fade the ends + distance haze far upstream
  I *= smoothstep(p1.w, p1.w + 0.05, s) * (1.0 - smoothstep(0.93, 1.0, s));
  I *= mix(0.45, 1.0, smoothstep(X_START, X_START + 6.5, xs));

  // the pulse: a short pink front. About a third of the threads carry it, each a little early or late, so it reads as
  // light running along strands rather than a wall; inside the loom they have merged and all of them do.
  float front = PULSE_START + uSurge * PULSE_SPEED;
  float carries = max(step(0.66, p0.z), heat);
  float sg = carries * exp(-sq((xs - front + (p0.w - 0.5) * 1.6 * (1.0 - heat)) / 0.7)) * smoothstep(0.0, 0.5, uSurge);
  I *= 1.0 + sg * mix(1.6, 4.0, heat) * mix(1.0, 0.4, cable);
  col = mix(col, vec3(1.0, 0.16, 0.5), sg * 0.9);

  vColor = col * I * (w / wDraw);
}
`;

const THREADRIBBONS_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vOffset;
varying float vSigma;

void main() {
  float d = vOffset / vSigma;
  float a = exp(-d * d * 1.1);
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

/**
 * Every timeline as a screen-space ribbon (instanced: one instance per thread).
 * Width is in device pixels with analytic AA and defocus widening.
 */
class ThreadRibbons {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms: {
    uIntensity: THREE.IUniform<number>;
    uWidth: THREE.IUniform<number>;
  };

  constructor(field: ThreadField, shared: SharedUniforms, palette: THREE.Texture) {
    const S = field.samples;
    const positions = new Float32Array(S * 2 * 3);
    for (let i = 0; i < S; i++) {
      positions.set([i, -1, 0, i, 1, 0], i * 6);
    }
    // counter-clockwise relative to the path direction (side -1 is the right edge);
    // the material is double-sided anyway because loops can flip the strip on screen
    const index: number[] = [];
    for (let i = 0; i < S - 1; i++) {
      const a = i * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(index);
    geometry.instanceCount = field.count;

    this.uniforms = {
      uIntensity: { value: 1 },
      uWidth: { value: 1 },
    };

    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        uPath: { value: field.texture },
        uParams: { value: field.paramsTexture },
        uPalette: { value: palette },
        uSamples: { value: S },
        uResolution: shared.uResolution,
        uPixelRatio: shared.uPixelRatio,
        uTime: shared.uTime,
        uFlow: shared.uFlow,
        uFocus: shared.uFocus,
        uAperture: shared.uAperture,
        uSurge: shared.uSurge,
      },
      vertexShader: THREADRIBBONS_VERT,
      fragmentShader: THREADRIBBONS_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      ...LIGHT_BLENDING,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

// ----------------------------------------------------------------------------
// threads/ThreadSparks
// ----------------------------------------------------------------------------

const THREADSPARKS_VERT = /* glsl */ `
${GLSL_DEFINES}
attribute vec4 aSpark; // thread, speed, offset, size
uniform sampler2D uPath;
uniform sampler2D uParams;
uniform sampler2D uPalette;
uniform float uSamples;
uniform vec2 uResolution;
uniform float uPixelRatio;
uniform float uTime;
uniform float uFlow;
uniform float uFocus;
uniform float uAperture;
uniform float uIntensity;

varying vec3 vColor;

${PATH_GLSL}

void main() {
  int ti = int(aSpark.x + 0.5);
  float s = fract(aSpark.z + uTime * uFlow * aSpark.y);
  float fs = s * (uSamples - 1.0);
  int i0 = int(floor(fs));
  int i1 = min(i0 + 1, int(uSamples) - 1);
  vec3 p = mix(texelFetch(uPath, ivec2(i0, ti), 0).xyz, texelFetch(uPath, ivec2(i1, ti), 0).xyz, fract(fs));

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  float viewZ = max(-mv.z, 0.1);
  float coc = min(uAperture * abs(viewZ - uFocus) / viewZ * uResolution.y, 20.0 * uPixelRatio);
  float size = aSpark.w * uPixelRatio * clamp(uFocus / viewZ, 0.5, 2.0);
  float total = max(size + coc, 1.5);
  gl_PointSize = total * 2.5;

  vec4 p1 = texelFetch(uParams, ivec2(1, ti), 0);
  float xs = sToX(s);
  float heat = heatAt(xs);
  vec3 base = textureLod(uPalette, vec2(p1.x, 0.5), 0.0).rgb;
  vec3 col = mix(base, vec3(1.0, 0.80, 0.88), 0.3 + heat * 0.55);

  float fade = smoothstep(p1.w, p1.w + 0.05, s) * (1.0 - smoothstep(0.9, 1.0, s));
  float density = clamp(envelope(xs) / T_R_MOUTH, 0.25, 1.0);
  float energy = (size * size) / (total * total);
  vColor = col * uIntensity * fade * density * energy * mix(1.0, 0.5, heat);
}
`;

const THREADSPARKS_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 5.0;
  float a = exp(-d * d * 2.0) + exp(-d * 1.7) * 0.12;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

/** Bright packets riding the timelines into the loom. */
class ThreadSparks {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms: { uIntensity: THREE.IUniform<number> };

  constructor(field: ThreadField, count: number, shared: SharedUniforms, palette: THREE.Texture) {
    const rand = mulberry32(7);
    const spark = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const onHero = rand() < 0.6;
      const thread = onHero
        ? Math.floor(rand() * field.heroes)
        : field.heroes + Math.floor(rand() * Math.max(1, field.count - field.heroes));
      spark[i * 4 + 0] = Math.min(field.count - 1, thread);
      spark[i * 4 + 1] = 0.035 + rand() * 0.055; // s per second
      spark[i * 4 + 2] = rand();
      spark[i * 4 + 3] = onHero ? 1.4 + rand() * 1.8 : 0.9 + rand() * 1.0;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute("aSpark", new THREE.BufferAttribute(spark, 4));

    this.uniforms = { uIntensity: { value: 1.6 } };

    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        uPath: { value: field.texture },
        uParams: { value: field.paramsTexture },
        uPalette: { value: palette },
        uSamples: { value: field.samples },
        uResolution: shared.uResolution,
        uPixelRatio: shared.uPixelRatio,
        uTime: shared.uTime,
        uFlow: shared.uFlow,
        uFocus: shared.uFocus,
        uAperture: shared.uAperture,
      },
      vertexShader: THREADSPARKS_VERT,
      fragmentShader: THREADSPARKS_FRAG,
      transparent: true,
      depthWrite: false,
      ...LIGHT_BLENDING,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

// ----------------------------------------------------------------------------
// structure/geometry
// ----------------------------------------------------------------------------

type V3 = THREE.Vector3;

const AX = new THREE.Vector3(1, 0, 0);
const radial = (phi: number) => new THREE.Vector3(0, Math.sin(phi), Math.cos(phi));
const tangent = (phi: number) => new THREE.Vector3(0, Math.cos(phi), -Math.sin(phi));
const onAxis = (x: number, r: number, phi: number) => new THREE.Vector3(x, Math.sin(phi) * r, Math.cos(phi) * r);

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _cr = new THREE.Vector3();

/** Flip a triangle list if it winds against the vertex normals. */
function orient(idx: number[], pos: number[], nor: number[]): void {
  for (let t = 0; t < idx.length; t += 3) {
    _a.fromArray(pos, idx[t]! * 3);
    _b.fromArray(pos, idx[t + 1]! * 3);
    _c.fromArray(pos, idx[t + 2]! * 3);
    _cr.subVectors(_b, _a).cross(_c.sub(_a));
    if (_cr.lengthSq() < 1e-16) continue;
    _n.fromArray(nor, idx[t]! * 3);
    if (_cr.dot(_n) < 0) {
      for (let k = 0; k < idx.length; k += 3) {
        const tmp = idx[k + 1]!;
        idx[k + 1] = idx[k + 2]!;
        idx[k + 2] = tmp;
      }
    }
    return;
  }
}

/**
 * Sweeps a rectangular cross-section along a polyline. Faces keep hard edges
 * (machined look); `ups` orients the profile (its height axis).
 */
function sweep(points: V3[], ups: V3[], width: number, height: number, closed = false): THREE.BufferGeometry {
  const n = points.length;
  const T = new THREE.Vector3();
  const frames: Array<{ p: V3; N: V3; B: V3; T: V3 }> = [];
  for (let i = 0; i < n; i++) {
    const a = closed ? points[(i - 1 + n) % n]! : points[Math.max(0, i - 1)]!;
    const b = closed ? points[(i + 1) % n]! : points[Math.min(n - 1, i + 1)]!;
    T.subVectors(b, a).normalize();
    const up = ups[Math.min(i, ups.length - 1)]!;
    const N = up.clone().addScaledVector(T, -up.dot(T)).normalize();
    const B = new THREE.Vector3().crossVectors(T, N).normalize();
    frames.push({ p: points[i]!, N, B, T: T.clone() });
  }
  if (closed) frames.push(frames[0]!);

  const hw = width / 2;
  const hh = height / 2;
  const corners: Array<[number, number]> = [
    [hh, hw],
    [hh, -hw],
    [-hh, -hw],
    [-hh, hw],
  ];
  const faceNormal: Array<[number, number]> = [
    [1, 0],
    [0, -1],
    [-1, 0],
    [0, 1],
  ];

  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const tmp = new THREE.Vector3();
  const nn = new THREE.Vector3();
  const push = (p: V3, nrm: V3) => {
    pos.push(p.x, p.y, p.z);
    nor.push(nrm.x, nrm.y, nrm.z);
    return pos.length / 3 - 1;
  };

  for (let f = 0; f < 4; f++) {
    const c0 = corners[f]!;
    const c1 = corners[(f + 1) % 4]!;
    const fn = faceNormal[f]!;
    const base = pos.length / 3;
    for (const fr of frames) {
      nn.copy(fr.N).multiplyScalar(fn[0]).addScaledVector(fr.B, fn[1]);
      for (const c of [c0, c1]) {
        tmp.copy(fr.p).addScaledVector(fr.N, c[0]).addScaledVector(fr.B, c[1]);
        push(tmp, nn);
      }
    }
    const face: number[] = [];
    for (let j = 0; j < frames.length - 1; j++) {
      const a = base + j * 2;
      face.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    orient(face, pos, nor);
    for (const v of face) idx.push(v);
  }

  if (!closed) {
    for (const end of [0, frames.length - 1]) {
      const fr = frames[end]!;
      const capN = fr.T.clone().multiplyScalar(end === 0 ? -1 : 1);
      const ids = corners.map((c) => {
        tmp.copy(fr.p).addScaledVector(fr.N, c[0]).addScaledVector(fr.B, c[1]);
        return push(tmp, capN);
      });
      const cap = [ids[0]!, ids[1]!, ids[2]!, ids[0]!, ids[2]!, ids[3]!];
      orient(cap, pos, nor);
      for (const v of cap) idx.push(v);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** A ring around the X axis with a rectangular (axial × radial) section. */
function ring(x: number, r: number, axial: number, thickness: number, segments = 128): THREE.BufferGeometry {
  const pts: V3[] = [];
  const ups: V3[] = [];
  for (let i = 0; i < segments; i++) {
    const phi = (i / segments) * Math.PI * 2;
    pts.push(onAxis(x, r, phi));
    ups.push(radial(phi));
  }
  return sweep(pts, ups, axial, thickness, true);
}

/** Straight beam between two points. */
function beam(a: V3, b: V3, up: V3, width: number, height: number): THREE.BufferGeometry {
  return sweep([a, b], [up, up], width, height, false);
}

/** A rib that follows the radius profile `radiusAt` at angle phi. */
function rib(
  x0: number,
  x1: number,
  phi: number,
  radiusAt: (x: number) => number,
  steps: number,
  width: number,
  height: number,
): THREE.BufferGeometry {
  const pts: V3[] = [];
  const ups: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps;
    pts.push(onAxis(x, radiusAt(x), phi));
    ups.push(radial(phi));
  }
  return sweep(pts, ups, width, height, false);
}

/** Places a unit-height Y-aligned geometry (cone, cylinder) between a and b. */
function between(geo: THREE.BufferGeometry, a: V3, b: V3): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, len, 1));
  return geo.applyMatrix4(m);
}

/** Built-in geometries carry uvs; strip them so everything merges cleanly. */
function plain(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.deleteAttribute("uv");
  return geo;
}

/** Matrix for a box sitting on the loom: local X = axial, Y = tangential, Z = radial. */
function loomBasis(x: number, r: number, phi: number, size: V3): THREE.Matrix4 {
  const m = new THREE.Matrix4().makeBasis(AX, tangent(phi), radial(phi));
  m.setPosition(onAxis(x, r, phi));
  return m.scale(size);
}

// ----------------------------------------------------------------------------
// structure/LoomStructure
// ----------------------------------------------------------------------------

type MatKey = "dark" | "mid" | "bright" | "glow" | "glowCool";
type Parts = Record<MatKey, THREE.BufferGeometry[]>;
const newParts = (): Parts => ({ dark: [], mid: [], bright: [], glow: [], glowCool: [] });

interface ChaseSet {
  mesh: THREE.InstancedMesh;
  count: number;
  color: THREE.Color;
  speed: number;
  waves: number;
  offset: number;
}

const ROSE_GLOW = new THREE.Color(2.6, 0.9, 1.6);
const LAVENDER_GLOW = new THREE.Color(1.1, 0.85, 1.9);

/**
 * The loom itself: a horn-shaped intake cone, two pinched barrels and a heavy
 * flange, all built from hard-edged swept beams. Three sections counter-rotate.
 */
class LoomStructure {
  readonly group = new THREE.Group();
  private readonly mouthGroup = new THREE.Group();
  private readonly barrelGroup = new THREE.Group();
  private readonly flangeGroup = new THREE.Group();
  private readonly materials: Record<MatKey, THREE.Material> & { light: THREE.MeshBasicMaterial };
  private readonly glowMats: THREE.MeshBasicMaterial[];
  private readonly chase: ChaseSet[] = [];
  private windows!: { mesh: THREE.InstancedMesh; base: Float32Array; rate: Float32Array; colors: THREE.Color[] };
  private readonly lights: Array<{ light: THREE.PointLight; base: number }> = [];
  private readonly tmpColor = new THREE.Color();

  constructor() {
    const glow = new THREE.MeshBasicMaterial({ color: ROSE_GLOW.clone() });
    const glowCool = new THREE.MeshBasicMaterial({ color: LAVENDER_GLOW.clone() });
    this.glowMats = [glow, glowCool];
    this.materials = {
      dark: new THREE.MeshStandardMaterial({ color: 0x8a4a6a, metalness: 0.8, roughness: 0.42 }),
      mid: new THREE.MeshStandardMaterial({ color: 0xb0688a, metalness: 0.9, roughness: 0.32 }),
      bright: new THREE.MeshStandardMaterial({ color: 0xf0c3d4, metalness: 1, roughness: 0.17 }),
      glow,
      glowCool,
      light: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    };

    const mouth = newParts();
    const barrel = newParts();
    const flange = newParts();
    this.buildMouth(mouth);
    this.buildBarrels(barrel);
    this.buildFlange(flange);

    this.addParts(this.mouthGroup, mouth);
    this.addParts(this.barrelGroup, barrel);
    this.addParts(this.flangeGroup, flange);

    this.addChase(this.mouthGroup, X_MOUTH, R_MOUTH + 0.092, 56, new THREE.Color(2.0, 0.8, 1.3), 0.55, 4, 0);
    for (const [i, x] of [X_NECK, X_B1, X_B2].entries()) {
      this.addChase(this.barrelGroup, x - 0.075, R_NECK + 0.122, 28, new THREE.Color(2.0, 0.9, 1.4), -0.8, 2, i * 0.33);
      this.addChase(this.barrelGroup, x + 0.075, R_NECK + 0.122, 28, new THREE.Color(0.9, 0.7, 1.6), 0.6, 3, i * 0.21);
    }
    this.addFlangeDetail();

    this.group.add(this.mouthGroup, this.barrelGroup, this.flangeGroup);
    this.addLights();
  }

  // ---------------------------------------------------------------- mouth + cone
  private buildMouth(P: Parts): void {
    P.dark.push(ring(X_MOUTH, R_MOUTH, 0.16, 0.17, 192));
    P.mid.push(ring(X_MOUTH - 0.13, R_MOUTH + 0.07, 0.06, 0.09, 192));
    P.mid.push(ring(X_MOUTH + 0.15, R_MOUTH - 0.06, 0.06, 0.07, 192));
    P.bright.push(ring(X_MOUTH - 0.05, R_MOUTH + 0.095, 0.022, 0.02, 192));
    P.bright.push(ring(X_MOUTH + 0.05, R_MOUTH + 0.095, 0.022, 0.02, 192));
    P.glow.push(ring(X_MOUTH + 0.09, R_MOUTH - 0.1, 0.014, 0.012, 192));

    // reed: fine comb teeth the timelines are drawn through
    for (let i = 0; i < 84; i++) {
      const phi = (i / 84) * TAU;
      P.mid.push(
        beam(onAxis(X_MOUTH + 0.02, R_MOUTH - 0.08, phi), onAxis(X_MOUTH + 0.08, R_MOUTH - 0.28, phi), AX, 0.011, 0.03),
      );
    }

    // prongs reaching back into the plume
    for (let i = 0; i < 20; i++) {
      const phi = ((i + 0.5) / 20) * TAU;
      const len = i % 2 === 0 ? 0.85 : 0.6;
      const a = onAxis(X_MOUTH - 0.06, R_MOUTH + 0.05, phi);
      const b = onAxis(X_MOUTH - len, R_MOUTH + len * 0.55, phi);
      P.mid.push(between(plain(new THREE.ConeGeometry(0.034, 1, 6)), a, b));
      P.glow.push(plain(new THREE.SphereGeometry(0.024, 10, 8)).translate(b.x, b.y, b.z));
      P.dark.push(
        beam(
          onAxis(X_MOUTH - 0.12, R_MOUTH + 0.03, phi),
          onAxis(X_MOUTH + 0.1, R_MOUTH + 0.03, phi),
          radial(phi),
          0.07,
          0.05,
        ),
      );
    }

    // horn-shaped cone lattice
    const x0 = X_MOUTH + 0.08;
    const x1 = X_NECK - 0.05;
    const hoops = [0, 0.3, 0.58, 0.82, 1].map((t) => x0 + (x1 - x0) * t);
    const RIBS = 18;
    for (let k = 0; k < RIBS; k++) {
      const phi = (k / RIBS) * TAU;
      P.dark.push(rib(x0, x1, phi, latticeRadius, 30, 0.05, 0.066));
      P.bright.push(rib(x0, x1, phi, (x) => latticeRadius(x) + 0.037, 30, 0.012, 0.008));
    }
    for (const x of hoops.slice(1, -1)) P.mid.push(ring(x, latticeRadius(x), 0.04, 0.05, 144));
    for (let h = 0; h < hoops.length - 1; h++) {
      const xa = hoops[h]!;
      const xb = hoops[h + 1]!;
      for (let k = 0; k < RIBS; k++) {
        const p0 = (k / RIBS) * TAU;
        const p1 = ((k + 1) / RIBS) * TAU;
        const up = radial((p0 + p1) / 2);
        const ra = latticeRadius(xa) - 0.006;
        const rb = latticeRadius(xb) - 0.006;
        P.mid.push(beam(onAxis(xa, ra, p0), onAxis(xb, rb, p1), up, 0.017, 0.02));
        P.mid.push(beam(onAxis(xa, ra, p1), onAxis(xb, rb, p0), up, 0.017, 0.02));
      }
    }
  }

  // ---------------------------------------------------------------- barrels
  private buildBarrels(P: Parts): void {
    for (const x of [X_NECK, X_B1, X_B2]) {
      P.dark.push(ring(x, R_NECK + 0.05, 0.2, 0.13, 144));
      P.mid.push(ring(x - 0.13, R_NECK + 0.08, 0.04, 0.07, 144));
      P.mid.push(ring(x + 0.13, R_NECK + 0.08, 0.04, 0.07, 144));
      P.bright.push(ring(x, R_NECK + 0.118, 0.05, 0.012, 144));
      P.glow.push(ring(x, R_NECK - 0.03, 0.03, 0.01, 144));
    }
    const RIBS = 12;
    for (const [a, b] of [
      [X_NECK, X_B1],
      [X_B1, X_B2],
    ] as const) {
      const x0 = a + 0.1;
      const x1 = b - 0.1;
      const xm = (a + b) / 2;
      for (let k = 0; k < RIBS; k++) {
        const phi = ((k + 0.5) / RIBS) * TAU;
        const heavy = k % 3 === 0;
        P.dark.push(rib(x0, x1, phi, latticeRadius, 18, heavy ? 0.075 : 0.045, heavy ? 0.085 : 0.055));
        if (heavy) P.bright.push(rib(x0, x1, phi, (x) => latticeRadius(x) + 0.045, 18, 0.014, 0.008));
      }
      P.mid.push(ring(xm, latticeRadius(xm), 0.035, 0.045, 128));
      for (const [xa, xb] of [
        [x0, xm],
        [xm, x1],
      ] as const) {
        for (let k = 0; k < RIBS; k++) {
          const p0 = ((k + 0.5) / RIBS) * TAU;
          const p1 = ((k + 1.5) / RIBS) * TAU;
          const up = radial((p0 + p1) / 2);
          const ra = latticeRadius(xa) - 0.006;
          const rb = latticeRadius(xb) - 0.006;
          P.mid.push(beam(onAxis(xa, ra, p0), onAxis(xb, rb, p1), up, 0.016, 0.02));
          P.mid.push(beam(onAxis(xa, ra, p1), onAxis(xb, rb, p0), up, 0.016, 0.02));
        }
      }
    }
  }

  // ---------------------------------------------------------------- flange
  private buildFlange(P: Parts): void {
    const xf = X_FLANGE;
    P.dark.push(ring(xf, 0.56, 0.34, 0.24, 144)); // hub
    P.dark.push(ring(xf, 1.12, 0.075, 1.0, 224)); // web
    P.dark.push(ring(xf, 1.73, 0.26, 0.24, 224)); // rim
    P.mid.push(ring(xf - 0.15, 1.87, 0.035, 0.05, 224));
    P.mid.push(ring(xf + 0.15, 1.87, 0.035, 0.05, 224));
    P.bright.push(ring(xf - 0.135, 1.6, 0.012, 0.018, 224));
    P.bright.push(ring(xf - 0.175, 0.62, 0.012, 0.03, 144));
    P.glow.push(ring(xf - 0.05, 0.45, 0.02, 0.012, 128));
    P.glowCool.push(ring(xf - 0.135, 1.68, 0.006, 0.006, 224));

    for (let i = 0; i < 28; i++) {
      const phi = (i / 28) * TAU;
      P.mid.push(beam(onAxis(xf - 0.072, 0.66, phi), onAxis(xf - 0.072, 1.6, phi), AX, 0.03, 0.07));
      P.mid.push(beam(onAxis(xf + 0.072, 0.66, phi), onAxis(xf + 0.072, 1.6, phi), AX, 0.03, 0.07));
    }

    // tie rods from the last collar out to the flange
    for (let i = 0; i < 8; i++) {
      const phi = (i / 8) * TAU;
      for (const sgn of [-1, 1]) {
        P.mid.push(
          beam(
            onAxis(X_B2 + 0.12, R_NECK + 0.07, phi),
            onAxis(xf - 0.2, 1.3, phi + sgn * 0.28),
            radial(phi),
            0.03,
            0.03,
          ),
        );
      }
    }
    P.mid.push(ring(xf - 0.2, 1.3, 0.05, 0.06, 192));

    // rear sleeve where the braided cable leaves
    P.dark.push(ring(xf + 0.42, 0.47, 0.5, 0.07, 128));
    P.mid.push(ring(xf + 0.3, 0.53, 0.05, 0.06, 128));
    P.bright.push(ring(xf + 0.62, 0.52, 0.04, 0.04, 128));

    // antennas
    for (let i = 0; i < 6; i++) {
      const phi = (i / 6) * TAU + 0.3;
      const len = 0.7 + (i % 3) * 0.38;
      const tip = onAxis(xf, 1.84 + len, phi);
      P.mid.push(beam(onAxis(xf, 1.84, phi), tip, AX, 0.022, 0.022));
      P.mid.push(
        beam(
          onAxis(xf - 0.12, 1.84 + len * 0.6, phi),
          onAxis(xf + 0.12, 1.84 + len * 0.6, phi),
          radial(phi),
          0.015,
          0.015,
        ),
      );
      (i % 2 === 0 ? P.glow : P.glowCool).push(
        plain(new THREE.SphereGeometry(0.028, 10, 8)).translate(tip.x, tip.y, tip.z),
      );
    }
  }

  private addFlangeDetail(): void {
    const rand = mulberry32(99);
    const xf = X_FLANGE;
    const faceX = xf - 0.0375;
    const box = new THREE.BoxGeometry(1, 1, 1);

    // greebles between the radial ribs
    const greebleCount = 190;
    const greebles = new THREE.InstancedMesh(box, this.materials.mid, greebleCount);
    const size = new THREE.Vector3();
    for (let i = 0; i < greebleCount; i++) {
      const slot = Math.floor(rand() * 28);
      const phi = ((slot + 0.5) / 28) * TAU + (rand() - 0.5) * (TAU / 28) * 0.45;
      const r = 0.72 + rand() * 0.84;
      const depth = 0.012 + rand() * 0.035;
      size.set(depth, 0.03 + rand() * 0.07, 0.03 + rand() * 0.12);
      greebles.setMatrixAt(i, loomBasis(faceX - depth / 2, r, phi, size));
    }
    greebles.instanceMatrix.needsUpdate = true;
    this.flangeGroup.add(greebles);

    // bolts around the rim
    const boltGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8).rotateZ(Math.PI / 2);
    const bolts = new THREE.InstancedMesh(boltGeo, this.materials.bright, 64);
    for (let i = 0; i < 64; i++) {
      const phi = (i / 64) * TAU;
      bolts.setMatrixAt(i, loomBasis(xf - 0.14, 1.73, phi, size.set(0.03, 0.03, 0.03)));
    }
    bolts.instanceMatrix.needsUpdate = true;
    this.flangeGroup.add(bolts);

    // lit windows
    const winCount = 132;
    const windows = new THREE.InstancedMesh(box, this.materials.light, winCount);
    const base = new Float32Array(winCount);
    const rate = new Float32Array(winCount);
    const colors: THREE.Color[] = [];
    const bands = [0.8, 0.98, 1.2, 1.44];
    for (let i = 0; i < winCount; i++) {
      const slot = Math.floor(rand() * 28);
      const phi = ((slot + 0.5) / 28) * TAU + (rand() - 0.5) * 0.06;
      const r = bands[i % bands.length]! + (rand() - 0.5) * 0.04;
      windows.setMatrixAt(i, loomBasis(faceX - 0.004, r, phi, size.set(0.01, 0.035 + rand() * 0.05, 0.016)));
      base[i] = rand() < 0.18 ? 0 : 0.5 + rand() * 1.5;
      rate[i] = 0.3 + rand() * 2.5;
      colors.push(rand() < 0.22 ? new THREE.Color(0.9, 0.75, 1.5) : new THREE.Color(1.7, 0.8, 1.15));
      windows.setColorAt(i, colors[i]!);
    }
    windows.instanceMatrix.needsUpdate = true;
    this.flangeGroup.add(windows);
    this.windows = { mesh: windows, base, rate, colors };
  }

  private addChase(
    group: THREE.Group,
    x: number,
    r: number,
    count: number,
    color: THREE.Color,
    speed: number,
    waves: number,
    offset: number,
  ): void {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.materials.light, count);
    const size = new THREE.Vector3(0.03, 0.045, 0.012);
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, loomBasis(x, r, (i / count) * TAU, size));
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    this.chase.push({ mesh, count, color, speed, waves, offset });
  }

  private addParts(group: THREE.Group, parts: Parts): void {
    (Object.keys(parts) as MatKey[]).forEach((key) => {
      const list = parts[key];
      if (!list.length) return;
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, this.materials[key]);
      group.add(mesh);
    });
  }

  private addLights(): void {
    const specs: Array<[number, number, number]> = [
      [X_MOUTH + 0.35, 0xff9cc8, 22],
      [CORE_X, 0xffd6e2, 36],
      [(X_NECK + X_B2) / 2, 0xffb4d2, 7],
      [X_FLANGE - 0.35, 0xffd9e6, 10],
    ];
    for (const [x, color, base] of specs) {
      const light = new THREE.PointLight(color, base, 0, 2);
      light.position.set(x, 0, 0);
      this.group.add(light);
      this.lights.push({ light, base });
    }
  }

  update(time: number, dt: number, glow: number, spinSpeed: number): void {
    this.mouthGroup.rotation.x += dt * 0.07 * spinSpeed;
    this.barrelGroup.rotation.x -= dt * 0.11 * spinSpeed;
    this.flangeGroup.rotation.x += dt * 0.04 * spinSpeed;

    const flicker = 1 + Math.sin(time * 9.1) * 0.025 + Math.sin(time * 23.7) * 0.015;
    for (const { light, base } of this.lights) light.intensity = base * glow * flicker;

    this.glowMats[0]!.color.copy(ROSE_GLOW).multiplyScalar(glow);
    this.glowMats[1]!.color.copy(LAVENDER_GLOW).multiplyScalar(glow);

    for (const c of this.chase) {
      for (let i = 0; i < c.count; i++) {
        const ph = (i / c.count) * c.waves - time * c.speed + c.offset;
        const wave = Math.pow(0.5 + 0.5 * Math.cos(ph * TAU), 14);
        this.tmpColor.copy(c.color).multiplyScalar((0.1 + wave * 1.6) * glow);
        c.mesh.setColorAt(i, this.tmpColor);
      }
      if (c.mesh.instanceColor) c.mesh.instanceColor.needsUpdate = true;
    }

    const w = this.windows;
    for (let i = 0; i < w.base.length; i++) {
      const f = 0.72 + 0.28 * Math.sin(time * w.rate[i]! + i * 1.7);
      this.tmpColor.copy(w.colors[i]!).multiplyScalar(w.base[i]! * f * glow);
      w.mesh.setColorAt(i, this.tmpColor);
    }
    if (w.mesh.instanceColor) w.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    Object.values(this.materials).forEach((m) => m.dispose());
  }
}

// ----------------------------------------------------------------------------
// structure/LoomCore
// ----------------------------------------------------------------------------

const PLASMA_VERT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const PLASMA_FRAG = /* glsl */ `
${GLSL_DEFINES}
uniform float uTime;
uniform float uFlow;
uniform float uIntensity;
varying vec3 vWorld;
varying vec3 vNormalW;
${NOISE_GLSL}
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = abs(dot(normalize(vNormalW), V));
  float fres = pow(1.0 - ndv, 2.5);
  float x = vWorld.x;
  vec2 around = normalize(vWorld.yz + 1e-5);
  float t = uTime * uFlow;
  float n = snoise(vec3(x * 2.2 - t * 2.8, around * 1.4 + vec2(0.0, t * 0.15)));
  float n2 = snoise(vec3(x * 5.5 - t * 5.2, around * 3.1 - vec2(t * 0.2, 0.0)));
  float streak = smoothstep(0.1, 0.95, n * 0.65 + n2 * 0.35);
  float axial = smoothstep(X_MOUTH - 0.3, X_MOUTH + 0.9, x) * (1.0 - smoothstep(X_FLANGE + 0.1, X_FLANGE + 1.3, x));
  float throat = exp(-sq((x - CORE_X) / 0.9));
  vec3 col = mix(vec3(0.86, 0.26, 0.54), vec3(1.0, 0.84, 0.86), clamp(streak * 0.6 + throat * 0.45, 0.0, 1.0));
  float I = (0.09 + fres * 0.38 + streak * 0.32) * axial * (0.3 + throat * 1.6) * uIntensity;
  gl_FragColor = vec4(col * I, 1.0);
}
`;

const SPRITE_VERT = /* glsl */ `
uniform float uSize;
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
}
`;

const GLOW_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uFalloff;
uniform float uStretch;
varying vec2 vUv;
void main() {
  vec2 p = vUv * vec2(1.0, uStretch);
  float r2 = dot(p, p);
  float g = max(exp(-r2 * uFalloff) - exp(-uFalloff), 0.0);
  gl_FragColor = vec4(uColor * g * uIntensity, 1.0);
}
`;

const CORONA_FRAG = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  vec2 d = vUv / max(r, 1e-4);
  float n = snoise(vec3(d * 2.3, r * 3.2 + uTime * 0.85));
  float n2 = snoise(vec3(d * 5.2 + 3.7, r * 6.5 + uTime * 1.55));
  float flame = smoothstep(-0.05, 0.95, n * 0.68 + n2 * 0.32);
  float fall = exp(-r * 3.4) * smoothstep(1.0, 0.5, r);
  vec3 col = mix(vec3(0.70, 0.20, 0.46), vec3(1.0, 0.56, 0.76), flame);
  gl_FragColor = vec4(col * flame * fall * uIntensity, 1.0);
}
`;

interface SpriteUniforms {
  [k: string]: THREE.IUniform;
  uSize: THREE.IUniform<number>;
  uIntensity: THREE.IUniform<number>;
}

/**
 * The energy inside the loom: a streaming sheath around the braided threads, a small bright core with a soft halo, and a
 * corona drawn inward at the mouth.
 */
class LoomCore {
  readonly group = new THREE.Group();
  /** World position of the convergence point: the light shafts' origin and the point the framing pins. */
  readonly corePosition = new THREE.Vector3(CORE_X, 0, 0);
  private readonly plasma: THREE.ShaderMaterial;
  private readonly sprites: Array<{ uniforms: SpriteUniforms; base: number }> = [];

  constructor(shared: SharedUniforms) {
    // plasma sheath follows the thread envelope through the loom
    const pts: THREE.Vector2[] = [];
    const x0 = X_MOUTH - 0.2;
    const x1 = X_FLANGE + 1.4;
    for (let i = 0; i <= 140; i++) {
      const x = x0 + ((x1 - x0) * i) / 140;
      const k = smoothstep(X_MOUTH, X_NECK, x);
      const r = (T_R_MOUTH + (T_R_CORE - T_R_MOUTH) * k) * 1.22 + 0.02;
      pts.push(new THREE.Vector2(r, x));
    }
    const lathe = new THREE.LatheGeometry(pts, 96).rotateZ(-Math.PI / 2);
    this.plasma = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uFlow: shared.uFlow, uIntensity: { value: 1 } },
      vertexShader: PLASMA_VERT,
      fragmentShader: PLASMA_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      ...LIGHT_BLENDING,
    });
    const sheath = new THREE.Mesh(lathe, this.plasma);
    sheath.renderOrder = 1;
    this.group.add(sheath);

    const quad = new THREE.PlaneGeometry(1, 1);
    const addSprite = (
      frag: string,
      pos: THREE.Vector3,
      size: number,
      base: number,
      extra: Record<string, THREE.IUniform>,
      depthTest = true,
    ) => {
      const uniforms: SpriteUniforms = { uSize: { value: size }, uIntensity: { value: base }, ...extra };
      const mat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: SPRITE_VERT,
        fragmentShader: frag,
        transparent: true,
        depthWrite: false,
        depthTest,
        ...LIGHT_BLENDING,
      });
      const mesh = new THREE.Mesh(quad, mat);
      mesh.position.copy(pos);
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      this.group.add(mesh);
      this.sprites.push({ uniforms, base });
    };

    // the pink-to-ivory core, kept small so the page's pink button stays the loudest thing on it
    addSprite(GLOW_FRAG, this.corePosition, 1.9, 7.5, {
      uColor: { value: new THREE.Color(1.0, 0.82, 0.8) },
      uFalloff: { value: 9.0 },
      uStretch: { value: 1.0 },
    });
    // a soft rose halo (a lens effect, so nothing occludes it)
    addSprite(
      GLOW_FRAG,
      this.corePosition,
      6.5,
      0.16,
      {
        uColor: { value: new THREE.Color(1.0, 0.4, 0.7) },
        uFalloff: { value: 4.0 },
        uStretch: { value: 1.25 },
      },
      false,
    );
    // corona at the mouth
    addSprite(CORONA_FRAG, new THREE.Vector3(X_MOUTH + 0.55, 0, 0), 4.6, 0.8, { uTime: shared.uTime });
  }

  /** `pulse` is 0 at rest and 1 while the pulse front passes through the loom. */
  update(intensity: number, pulse: number, time: number): void {
    const breathe = 1 + Math.sin(time * 1.3) * 0.04;
    const k = intensity * breathe;
    this.plasma.uniforms.uIntensity!.value = k * (1 + pulse * 0.7);
    this.sprites.forEach((s, i) => {
      s.uniforms.uIntensity.value = s.base * k * (1 + pulse * (i === 0 ? 1.5 : 0.8));
    });
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
  }
}

// ----------------------------------------------------------------------------
// post/CinematicPass
// ----------------------------------------------------------------------------

const CINEMATICPASS_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** Soft-knee threshold + Karis average (kills fireflies from tiny specular hits). */
const PREFILTER_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;
vec3 tap(vec2 o, inout float wsum) {
  vec3 c = min(texture2D(tInput, vUv + o * uTexel).rgb, vec3(80.0));
  float w = 1.0 / (1.0 + max(max(c.r, c.g), c.b));
  wsum += w;
  return c * w;
}
void main() {
  float wsum = 0.0;
  vec3 c = tap(vec2(-1.0, -1.0), wsum) + tap(vec2(1.0, -1.0), wsum) + tap(vec2(-1.0, 1.0), wsum) + tap(vec2(1.0, 1.0), wsum);
  c /= wsum;
  float l = max(max(c.r, c.g), c.b);
  float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float w = max(soft, l - uThreshold) / max(l, 1e-4);
  gl_FragColor = vec4(c * w, 1.0);
}
`;

/** 13-tap downsample (Jimenez, "Next Generation Post Processing in Call of Duty"). */
const DOWN_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 s(float x, float y) { return texture2D(tInput, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 a = s(-2.0, 2.0), b = s(0.0, 2.0), c = s(2.0, 2.0);
  vec3 d = s(-2.0, 0.0), e = s(0.0, 0.0), f = s(2.0, 0.0);
  vec3 g = s(-2.0, -2.0), h = s(0.0, -2.0), i = s(2.0, -2.0);
  vec3 j = s(-1.0, 1.0), k = s(1.0, 1.0), l = s(-1.0, -1.0), m = s(1.0, -1.0);
  vec3 col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  gl_FragColor = vec4(col, 1.0);
}
`;

/** 9-tap tent upsample, added onto the next larger mip. */
const UP_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
uniform float uWeight;
varying vec2 vUv;
vec3 s(float x, float y) { return texture2D(tInput, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 col = s(-1.0, 1.0) + s(0.0, 1.0) * 2.0 + s(1.0, 1.0)
           + s(-1.0, 0.0) * 2.0 + s(0.0, 0.0) * 4.0 + s(1.0, 0.0) * 2.0
           + s(-1.0, -1.0) + s(0.0, -1.0) * 2.0 + s(1.0, -1.0);
  gl_FragColor = vec4(col / 16.0 * uWeight, 1.0);
}
`;

const RAYS_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uLight;
uniform float uAspect;
uniform float uDensity;
uniform float uDecay;
uniform float uWeight;
uniform float uMaskRadius;
varying vec2 vUv;
#define SAMPLES 48
void main() {
  vec2 uv = vUv;
  vec2 delta = (uv - uLight) * uDensity / float(SAMPLES);
  float illum = 1.0;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < SAMPLES; i++) {
    uv -= delta;
    vec2 d = (uv - uLight) * vec2(uAspect, 1.0);
    float mask = exp(-dot(d, d) / (uMaskRadius * uMaskRadius));
    acc += texture2D(tInput, uv).rgb * mask * illum;
    illum *= uDecay;
  }
  gl_FragColor = vec4(acc * uWeight, 1.0);
}
`;

/**
 * Grades the scene and writes premultiplied alpha, so the hero shows through everywhere the loom is not: no backdrop, no
 * panel. Alpha is the lattice's coverage, or the brightness of the light where there is no lattice (a screen blend).
 * uFade dissolves the edges of the canvas that sit inside the page.
 */
const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tRays;
uniform float uTime;
uniform float uExposure;
uniform float uBloom;
uniform float uRays;
uniform float uGrain;
uniform vec4 uFade; // left, top, right, bottom: share of the canvas each edge fades over
varying vec2 vUv;

const mat3 ACESInputMat = mat3(
  vec3(0.59719, 0.07600, 0.02840),
  vec3(0.35458, 0.90834, 0.13383),
  vec3(0.04823, 0.01566, 0.83777)
);
const mat3 ACESOutputMat = mat3(
  vec3(1.60475, -0.10208, -0.00327),
  vec3(-0.53108, 1.10813, -0.07276),
  vec3(-0.07367, -0.00605, 1.07602)
);
vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 acesFitted(vec3 c) {
  c = ACESInputMat * c;
  c = RRTAndODTFit(c);
  c = ACESOutputMat * c;
  return clamp(c, 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float edge(float d, float width) {
  return width > 0.0 ? smoothstep(0.0, width, d) : 1.0;
}

void main() {
  vec4 scene = texture2D(tScene, vUv);
  vec3 col = scene.rgb;
  col += texture2D(tBloom, vUv).rgb * uBloom;
  col += texture2D(tRays, vUv).rgb * uRays * vec3(1.0, 0.62, 0.82);
  col = toSRGB(acesFitted(col * uExposure));

  // grain only where there is something to dither
  float n = hash12(gl_FragCoord.xy + fract(uTime * 13.7) * 431.0) - 0.5;
  col = clamp(col + n * uGrain * min(1.0, dot(col, vec3(0.2126, 0.7152, 0.0722)) * 8.0), 0.0, 1.0);
  // never less than the brightest channel: colour above alpha can't be stored in an image, and the poster must match
  float a = max(clamp(scene.a, 0.0, 1.0), max(max(col.r, col.g), col.b));

  float left = edge(vUv.x, uFade.x);
  float fade = left * left * edge(1.0 - vUv.y, uFade.y) * edge(1.0 - vUv.x, uFade.z) * edge(vUv.y, uFade.w);
  gl_FragColor = vec4(col, a) * fade;
}
`;

interface CinematicSettings {
  exposure: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  rays: number;
  grain: number;
}

const MIPS = 6;

const rt = () =>
  new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    stencilBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });

const mat = (
  fragmentShader: string,
  uniforms: Record<string, THREE.IUniform>,
  blending: THREE.Blending = THREE.NoBlending,
) =>
  new THREE.ShaderMaterial({
    uniforms,
    vertexShader: CINEMATICPASS_VERT,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    blending,
  });

/** HDR post: soft-knee mip-chain bloom, light shafts from the core, ACES and the alpha composite. Outputs sRGB. */
class CinematicPass extends Pass {
  readonly lightUv = new THREE.Vector2(0.5, 0.5);
  /** Edge fades: left, top, right, bottom. */
  readonly fade = new THREE.Vector4();
  time = 0;
  settings: CinematicSettings;

  private readonly mips: THREE.WebGLRenderTarget[] = Array.from({ length: MIPS }, rt);
  private readonly rtRaysA = rt();
  private readonly rtRaysB = rt();
  private readonly prefilterMat: THREE.ShaderMaterial;
  private readonly downMat: THREE.ShaderMaterial;
  private readonly upMat: THREE.ShaderMaterial;
  private readonly raysMat: THREE.ShaderMaterial;
  private readonly compositeMat: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private aspect = 1;
  private size = new THREE.Vector2(1, 1);

  constructor(settings: CinematicSettings) {
    super();
    this.settings = settings;
    this.prefilterMat = mat(PREFILTER_FRAG, {
      tInput: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uThreshold: { value: 1 },
      uKnee: { value: 0.5 },
    });
    this.downMat = mat(DOWN_FRAG, { tInput: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.upMat = mat(
      UP_FRAG,
      { tInput: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 } },
      THREE.AdditiveBlending,
    );
    this.raysMat = mat(RAYS_FRAG, {
      tInput: { value: null },
      uLight: { value: this.lightUv },
      uAspect: { value: 1 },
      uDensity: { value: 0.95 },
      uDecay: { value: 0.958 },
      uWeight: { value: 0.05 },
      uMaskRadius: { value: 0.32 },
    });
    this.compositeMat = mat(COMPOSITE_FRAG, {
      tScene: { value: null },
      tBloom: { value: this.mips[0]!.texture },
      tRays: { value: this.rtRaysB.texture },
      uTime: { value: 0 },
      uExposure: { value: 1 },
      uBloom: { value: 0.2 },
      uRays: { value: 1 },
      uGrain: { value: 0.02 },
      uFade: { value: this.fade },
    });
  }

  setSize(width: number, height: number): void {
    this.size.set(width, height);
    let w = width;
    let h = height;
    for (const m of this.mips) {
      w = Math.max(1, Math.round(w / 2));
      h = Math.max(1, Math.round(h / 2));
      m.setSize(w, h);
    }
    const qw = Math.max(1, Math.round(width / 4));
    const qh = Math.max(1, Math.round(height / 4));
    this.rtRaysA.setSize(qw, qh);
    this.rtRaysB.setSize(qw, qh);
    this.aspect = width / Math.max(1, height);
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const s = this.settings;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;

    // 1. bloom: prefilter → 13-tap downsample chain → tent upsample (additive)
    const pf = this.prefilterMat.uniforms;
    pf.tInput!.value = readBuffer.texture;
    pf.uTexel!.value.set(1 / this.size.x, 1 / this.size.y);
    pf.uThreshold!.value = s.bloomThreshold;
    pf.uKnee!.value = Math.max(0.05, s.bloomThreshold * 0.5);
    this.draw(renderer, this.prefilterMat, this.mips[0]!);

    const dn = this.downMat.uniforms;
    for (let i = 1; i < MIPS; i++) {
      const src = this.mips[i - 1]!;
      dn.tInput!.value = src.texture;
      dn.uTexel!.value.set(1 / src.width, 1 / src.height);
      this.draw(renderer, this.downMat, this.mips[i]!);
    }

    // 2. light shafts from the quarter-res prefiltered mip
    const ru = this.raysMat.uniforms;
    ru.uAspect!.value = this.aspect;
    ru.tInput!.value = this.mips[1]!.texture;
    ru.uDensity!.value = 0.95;
    ru.uDecay!.value = 0.958;
    ru.uWeight!.value = 0.055;
    ru.uMaskRadius!.value = 0.26;
    this.draw(renderer, this.raysMat, this.rtRaysA);
    ru.tInput!.value = this.rtRaysA.texture;
    ru.uDensity!.value = 0.22;
    ru.uDecay!.value = 0.99;
    ru.uWeight!.value = 1 / 36;
    ru.uMaskRadius!.value = 10.0;
    this.draw(renderer, this.raysMat, this.rtRaysB);

    // upsample after the rays have read the clean mip 1
    const up = this.upMat.uniforms;
    up.uWeight!.value = s.bloomRadius;
    for (let i = MIPS - 1; i > 0; i--) {
      const src = this.mips[i]!;
      up.tInput!.value = src.texture;
      up.uTexel!.value.set(1 / src.width, 1 / src.height);
      this.draw(renderer, this.upMat, this.mips[i - 1]!);
    }

    // 3. composite + grade
    const cu = this.compositeMat.uniforms;
    cu.tScene!.value = readBuffer.texture;
    cu.uTime!.value = this.time;
    cu.uExposure!.value = s.exposure;
    cu.uBloom!.value = s.bloomStrength;
    cu.uRays!.value = s.rays;
    cu.uGrain!.value = s.grain;
    this.draw(renderer, this.compositeMat, this.renderToScreen ? null : writeBuffer);

    renderer.autoClear = autoClear;
  }

  dispose(): void {
    [...this.mips, this.rtRaysA, this.rtRaysB].forEach((t) => t.dispose());
    [this.prefilterMat, this.downMat, this.upMat, this.raysMat, this.compositeMat].forEach((m) => m.dispose());
    this.quad.dispose();
  }
}

// ----------------------------------------------------------------------------
// LoomEngine
// ----------------------------------------------------------------------------

const LOOK = {
  exposure: 0.9,
  bloomStrength: 0.12,
  bloomRadius: 0.8,
  bloomThreshold: 1.5,
  rays: 0.12,
  grain: 0.02,
  aperture: 0.0032,
  threadIntensity: 1.6,
  threadWidth: 1.0,
  sparkIntensity: 0.9,
  chaos: 0.85,
  /** Thread and spark speed, and the lattice's counter-rotation: both well under the original's 1. */
  flow: 0.5,
  spin: 0.7,
  coreIntensity: 0.5,
  dust: 0.12,
  embers: 0.25,
};

/**
 * One still camera per layout. `core` is where the convergence point lands in the canvas (share of width, height from the
 * top) and `across` is how many world units span its width, so the crop depends only on the canvas's shape, which
 * Loom.tsx fixes to match the posters. Keep `core` in step with the positions there.
 */
const FRAMES = {
  desktop: {
    quality: "medium",
    maxDpr: 1.6,
    threads: 1,
    core: [0.65, 0.5],
    across: 17,
    yaw: 13,
    pitch: 6,
    fade: [0.6, 0.2, 0, 0.26],
  },
  // the phone crop is small enough to afford more than the low profile's 1.25x, which aliases the lattice
  mobile: {
    quality: "low",
    maxDpr: 2,
    threads: 0.7,
    core: [0.66, 0.52],
    across: 12.5,
    yaw: 15,
    pitch: 6,
    fade: [0.4, 0.2, 0, 0.26],
  },
} as const satisfies Record<
  string,
  {
    quality: QualityName;
    maxDpr: number;
    /** Thread brightness: the tighter phone crop packs them closer together. */
    threads: number;
    core: readonly [number, number];
    across: number;
    yaw: number;
    pitch: number;
    /** Left, top, right, bottom. The right edge is the edge of the viewport, so the braid runs off it uncut. */
    fade: readonly [number, number, number, number];
  }
>;
export type LoomLayout = keyof typeof FRAMES;

const CAMERA_DISTANCE = 17;

/** Scene clock at the first frame. The posters are captured at this moment, so the hand-over from poster to canvas holds. */
const START_TIME = 20;
/** The pulse's beat, in scene seconds: the first one leaves after FIRST, then one every EVERY. */
const PULSE = { first: 2.5, every: 8 };

/**
 * Seconds since the current pulse set off. Derived from the scene clock rather than a timer, so it pauses and resumes
 * with the scene and leaves nothing to clean up.
 */
function pulseAge(time: number): number {
  const t = time - START_TIME - PULSE.first;
  return t < 0 ? 100 : t % PULSE.every;
}

class LoomEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(33, 1, 0.1, 100);
  private readonly frameSpec: (typeof FRAMES)[LoomLayout];
  private readonly profile: QualityProfile;
  private readonly shared: SharedUniforms = createShared();
  private readonly composer: EffectComposer;
  private readonly cinematic: CinematicPass;
  private readonly field: ThreadField;
  private readonly ribbons: ThreadRibbons;
  private readonly sparks: ThreadSparks;
  private readonly structure: LoomStructure;
  private readonly core: LoomCore;
  private readonly dust: Dust;
  private readonly embers: Embers;
  private readonly environment: THREE.WebGLRenderTarget;
  private readonly palette: THREE.DataTexture;
  private readonly resizeObserver: ResizeObserver;

  private raf = 0;
  private running = false;
  private time = START_TIME;
  private last = 0;
  private dpr = 1;
  private width = 1;
  private height = 1;
  private spinAngle = 0;
  private readonly perf = { ema: 1 / 60, frames: 0, lastAdapt: 0, ceiling: Infinity };

  constructor(
    private readonly container: HTMLElement,
    renderer: THREE.WebGLRenderer,
    layout: LoomLayout,
  ) {
    this.renderer = renderer;
    this.frameSpec = FRAMES[layout];
    this.profile = QUALITY[this.frameSpec.quality];
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 0);

    this.dpr = Math.min(window.devicePixelRatio || 1, this.frameSpec.maxDpr);
    renderer.setPixelRatio(this.dpr);

    // --- world
    this.palette = createPaletteTexture();
    this.environment = bakeEnvironment(renderer);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 2.2;

    this.field = new ThreadField(
      renderer,
      { count: this.profile.threads, heroes: this.profile.heroes, samples: this.profile.samples },
      this.shared,
    );
    this.ribbons = new ThreadRibbons(this.field, this.shared, this.palette);
    this.sparks = new ThreadSparks(this.field, this.profile.sparks, this.shared, this.palette);
    this.structure = new LoomStructure();
    this.core = new LoomCore(this.shared);
    this.dust = new Dust(this.profile.dust, this.shared);
    this.embers = new Embers(this.profile.embers, this.shared);

    const hemi = new THREE.HemisphereLight(0x9a7fc0, 0x3a1430, 0.7);
    const rim = new THREE.DirectionalLight(0xb9a6ff, 0.9);
    rim.position.set(-6, 5, -8);
    const roseFill = new THREE.DirectionalLight(0xff9cc8, 0.7);
    roseFill.position.set(-8, 1, 5);
    const lavenderFill = new THREE.DirectionalLight(0xb9a6ff, 0.4);
    lavenderFill.position.set(8, -3, 4);

    this.scene.add(
      hemi,
      rim,
      roseFill,
      lavenderFill,
      this.structure.group,
      this.core.group,
      this.ribbons.mesh,
      this.sparks.points,
      this.dust.points,
      this.embers.points,
    );

    // --- post
    // high-DPR screens already resolve the thin lattice well; 2× MSAA saves a lot of bandwidth there
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: this.dpr >= 1.75 ? Math.min(2, this.profile.msaa) : this.profile.msaa,
    });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.cinematic = new CinematicPass(LOOK);
    this.cinematic.fade.fromArray(this.frameSpec.fade);
    this.composer.addPass(this.cinematic);

    this.placeCamera();
    this.resize();
    this.resizeObserver = new ResizeObserver(() => {
      if (container.clientWidth === this.width && container.clientHeight === this.height) return;
      this.resize();
      if (!this.running) this.frame(0);
    });
    this.resizeObserver.observe(container);
    this.frame(0);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const raw = Math.max(0, (now - this.last) / 1000);
      if (raw < 1 / 75) return; // 60 fps is plenty for something this slow, even on a 120 Hz screen
      this.last = now;
      this.frame(Math.min(0.05, raw));
      this.measure(raw);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose(): void {
    this.stop();
    this.resizeObserver.disconnect();
    this.field.dispose();
    this.ribbons.dispose();
    this.sparks.dispose();
    this.structure.dispose();
    this.core.dispose();
    this.cinematic.dispose();
    this.composer.dispose();
    this.environment.dispose();
    this.palette.dispose();
    for (const p of [this.dust.points, this.embers.points]) {
      p.geometry.dispose();
      p.material.dispose();
    }
  }

  private frame(dt: number): void {
    this.time += dt;
    const t = this.time;

    // 1 while the pulse front is inside the loom, 0 otherwise
    const age = pulseAge(t);
    const pulse = Math.exp(-Math.pow((PULSE_START + age * PULSE_SPEED - CORE_X) / 1.8, 2));

    const sh = this.shared;
    sh.uTime.value = t;
    sh.uFlow.value = LOOK.flow;
    sh.uSurge.value = age;
    sh.uAperture.value = LOOK.aperture;

    const fu = this.field.uniforms;
    fu.uChaos.value = LOOK.chaos;
    this.spinAngle += dt * 0.16 * LOOK.spin * LOOK.flow;
    fu.uSpin.value = this.spinAngle;
    this.field.compute(this.renderer);

    this.ribbons.uniforms.uIntensity.value = LOOK.threadIntensity * this.frameSpec.threads;
    this.ribbons.uniforms.uWidth.value = LOOK.threadWidth;
    this.sparks.uniforms.uIntensity.value = LOOK.sparkIntensity;
    this.dust.uniforms.uIntensity.value = LOOK.dust;
    this.embers.uniforms.uIntensity.value = LOOK.embers;
    // the lattice's own lights stay steady: only the threads and the core carry the pulse
    this.structure.update(t, dt, 1, LOOK.spin);
    this.core.update(LOOK.coreIntensity, pulse, t);

    this.cinematic.time = t;
    this.composer.render(dt);
  }

  /** Aim at the convergence point from a fixed angle; resize() then slides the picture so it lands on `core`. */
  private placeCamera(): void {
    const yaw = THREE.MathUtils.degToRad(this.frameSpec.yaw);
    const pitch = THREE.MathUtils.degToRad(this.frameSpec.pitch);
    const c = this.core.corePosition;
    this.camera.position.set(
      c.x + Math.sin(yaw) * Math.cos(pitch) * CAMERA_DISTANCE,
      c.y + Math.sin(pitch) * CAMERA_DISTANCE,
      c.z + Math.cos(yaw) * Math.cos(pitch) * CAMERA_DISTANCE,
    );
    this.camera.lookAt(c);
    this.shared.uFocus.value = CAMERA_DISTANCE;
    const [x, y] = this.frameSpec.core;
    this.cinematic.lightUv.set(x, 1 - y);
  }

  private resize(): void {
    const w = (this.width = Math.max(1, this.container.clientWidth));
    const h = (this.height = Math.max(1, this.container.clientHeight));
    const { across, core } = this.frameSpec;
    this.camera.aspect = w / h;
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((across * h) / w / 2 / CAMERA_DISTANCE));
    // also updates the projection matrix
    this.camera.setViewOffset(w, h, (0.5 - core[0]) * w, (0.5 - core[1]) * h, w, h);
    this.applyPixelRatio();
  }

  private applyPixelRatio(): void {
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(this.dpr);
    this.composer.setSize(this.width, this.height);
    this.shared.uPixelRatio.value = this.dpr;
    this.shared.uResolution.value.set(this.width * this.dpr, this.height * this.dpr);
  }

  /**
   * Adaptive resolution. Frames from a hidden or throttled page (long gaps) are ignored, so a background tab never
   * downgrades the image; the resolution steps back up once there is headroom.
   */
  private measure(raw: number): void {
    const pf = this.perf;
    if (document.visibilityState !== "visible" || raw > 0.1) {
      pf.frames = 0;
      return;
    }
    pf.ema += (raw - pf.ema) * 0.05;
    pf.frames++;
    if (pf.frames < 90 || this.time - pf.lastAdapt < 3) return;
    const maxDpr = Math.min(window.devicePixelRatio || 1, this.frameSpec.maxDpr, pf.ceiling);
    if (pf.ema > 1 / 45 && this.dpr > 0.75) {
      pf.ceiling = this.dpr - 0.25; // never climb back to a level that was too slow
      this.dpr = Math.max(0.75, this.dpr - 0.25);
    } else if (pf.ema < 1 / 58 && this.dpr < maxDpr && this.time - pf.lastAdapt > 8) {
      this.dpr = Math.min(maxDpr, this.dpr + 0.25);
    } else {
      return;
    }
    pf.lastAdapt = this.time;
    pf.frames = 0;
    this.applyPixelRatio();
  }
}

/** CPU rasterisers (remote desktops, CI, blocklisted drivers) only manage a few frames a second. */
function isSoftware(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return info !== null && /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
}

/**
 * Builds the loom inside `container` and runs it while it is on screen. Returns a function that tears all of it down.
 * Throws if WebGL2 or a shader is unavailable, or rendering would fall back to the CPU; `onLost` reports a GPU context
 * lost later. In every case nothing is left in the container, and the caller keeps showing its poster.
 */
export function mountLoom(container: HTMLElement, layout: LoomLayout, onLost: () => void): () => void {
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, stencil: false });
  const canvas = renderer.domElement;
  let engine: LoomEngine | undefined;
  let visibility: IntersectionObserver | undefined;

  const dispose = () => {
    canvas.removeEventListener("webglcontextlost", lost);
    visibility?.disconnect();
    engine?.dispose();
    renderer.dispose();
    // frees the GPU memory now rather than at the next garbage collection
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    canvas.remove();
  };
  const lost = () => {
    dispose();
    onLost();
  };

  try {
    if (isSoftware(renderer)) throw new Error("No GPU for the loom");
    let shaderFailed = false;
    renderer.debug.onShaderError = () => {
      shaderFailed = true;
    };
    container.appendChild(canvas);
    engine = new LoomEngine(container, renderer, layout); // renders its first frame
    if (shaderFailed) throw new Error("A loom shader failed to compile");
  } catch (error) {
    dispose();
    throw error;
  }

  canvas.addEventListener("webglcontextlost", lost);
  const running = engine;
  visibility = new IntersectionObserver((entries) => {
    if (entries.at(-1)?.isIntersecting) running.start();
    else running.stop();
  });
  visibility.observe(container);
  return dispose;
}

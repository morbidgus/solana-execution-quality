// Export the report header's looping clip from the landing page's loom (src/components/loom/scene.ts).
//
//   node scripts/loom/export-loop.mjs public/art/loom-report.mp4
//
// Run from the repo root. It replaces the file it is given, so pass another path to compare first. Needs:
//   - `yarn install` (three, vite)
//   - Google Chrome and a GPU. CHROME_PATH=/path/to/chrome if it isn't found
//   - ffmpeg with libx264 on the PATH, or FFMPEG_PATH=/path/to/ffmpeg
// No dev server: it bundles the scene itself, renders it in headless Chrome and pipes the frames to ffmpeg.
//
// The clip is periodic by construction, with no crossfade. Each thread runs on its own staggered clock for one loop
// and wraps while it is invisible; noise fields blend with themselves one loop earlier; embers live a whole number of
// lives. The lattice, the core's brightness and the camera hold still. This works by patching lines of scene.ts (PATCHES
// below), so it stops with an error if one of them has changed: update the patch to match.
//
// The header's still, public/art/loom-report.webp, shares this camera, look and mask. If the loom's look changes, it has
// to be exported again too, or the clip won't line up with it.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, renameSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SECONDS = 8;
const FPS = 30;
/** Rendered at 3x the header's largest size, then scaled to 2x. */
const CSS_SIZE = 340;
const SCALE = 3;
const OUT_SIZE = 680;
/** Scene seconds per second of video. */
const SPEED = 1.3;
/** The scene clock at which the still was taken (START_TIME in scene.ts). */
const T0 = 20;
const LOOP = SECONDS * SPEED;
const FRAMES = SECONDS * FPS;

const out = process.argv[2];
if (!out?.endsWith(".mp4")) {
  console.error("Usage: node scripts/loom/export-loop.mjs <output.mp4>");
  process.exit(2);
}

/* ---------- the scene, made periodic ---------- */

const L = LOOP.toFixed(4);
/** A thread's own clock, offset by its phase: one loop of steady motion, faded out around the wrap. */
const clock = (phase) =>
  ` float lp = fract((uTime - 20.0) / ${L} + fract(${phase} * 7.13 + 0.31));` +
  ` float tLoc = 20.0 + (lp - 0.5) * ${L};` +
  ` float life_ = smoothstep(0.0, 0.25, lp) * (1.0 - smoothstep(0.75, 1.0, lp)) / 0.75;`;
/** Noise at the current time and one loop earlier, blended without losing contrast halfway. */
const BLEND =
  `float k_ = smoothstep(0.0, 1.0, (uTime - 20.0) / ${L});` + ` float m_ = sqrt((1.0 - k_) * (1.0 - k_) + k_ * k_);`;
const blend = (name, noise) =>
  `float ${name} = (${noise("uTime")} * (1.0 - k_) + ${noise(`(uTime - ${L})`)} * k_) / m_;`;
const after = (line, code) => [line, line + code];

const PATCHES = [
  // look: less white in the threads, no pulse, and a lattice, core and lens that stay at the still's moment
  ["mix(base, vec3(1.0, 0.58, 0.76), heat * 0.5)", "mix(base, vec3(1.0, 0.58, 0.76), heat * 0.08)"],
  ["const age = pulseAge(t);", "const age = 100;"],
  ["this.structure.update(t, dt, 1, LOOK.spin);", `this.structure.update(${T0}, 0, 1, LOOK.spin);`],
  ["this.core.update(LOOK.coreIntensity, pulse, t);", `this.core.update(LOOK.coreIntensity, pulse, ${T0});`],
  ["this.cinematic.time = t;", `this.cinematic.time = ${T0};`],
  // threads: position, color and brightness
  after("vec4 pf = texelFetch(uParams, ivec2(3, ti), 0);", clock("pf.z")),
  ["float tf = uTime * uFlow;", "float tf = tLoc * uFlow;"],
  ["wind * (2.6 + uSpin)", "wind * (2.6 + (tLoc - 20.0) * 0.056)"], // 0.16 * LOOK.spin * LOOK.flow
  after("vec4 p3 = texelFetch(uParams, ivec2(3, ti), 0);", clock("p3.z")),
  ["p0.z * TAU + uTime * 0.2)", "p0.z * TAU + tLoc * 0.2)"],
  ["uTime * uFlow * p3.y", "tLoc * uFlow * p3.y"],
  ["I *= 1.0 + pulse * 3.2;", "I *= (1.0 + pulse * 3.2) * life_;"],
  // sparks ride their thread's clock
  [
    "float s = fract(aSpark.z + uTime * uFlow * aSpark.y);",
    `float pz_ = texelFetch(uParams, ivec2(3, ti), 0).z;${clock("pz_")} float s = fract(aSpark.z + tLoc * uFlow * aSpark.y);`,
  ],
  ["uIntensity * fade * density * energy", "uIntensity * life_ * fade * density * energy"],
  // plasma and corona noise
  ["float t = uTime * uFlow;", BLEND],
  [
    "float n = snoise(vec3(x * 2.2 - t * 2.8, around * 1.4 + vec2(0.0, t * 0.15)));",
    blend("n", (t) => `snoise(vec3(x * 2.2 - ${t} * uFlow * 2.8, around * 1.4 + vec2(0.0, ${t} * uFlow * 0.15)))`),
  ],
  [
    "float n2 = snoise(vec3(x * 5.5 - t * 5.2, around * 3.1 - vec2(t * 0.2, 0.0)));",
    blend("n2", (t) => `snoise(vec3(x * 5.5 - ${t} * uFlow * 5.2, around * 3.1 - vec2(${t} * uFlow * 0.2, 0.0)))`),
  ],
  [
    "float n = snoise(vec3(d * 2.3, r * 3.2 + uTime * 0.85));",
    BLEND + blend("n", (t) => `snoise(vec3(d * 2.3, r * 3.2 + ${t} * 0.85))`),
  ],
  [
    "float n2 = snoise(vec3(d * 5.2 + 3.7, r * 6.5 + uTime * 1.55));",
    blend("n2", (t) => `snoise(vec3(d * 5.2 + 3.7, r * 6.5 + ${t} * 1.55))`),
  ],
  // embers: a whole number of lives per loop, the same ones each time
  [
    "float t = uTime / life + aSeed.y;",
    `float lives = max(1.0, floor(${L} / life + 0.5)); life = ${L} / lives; float t = (uTime - 20.0) / life + aSeed.y;`,
  ],
  ["float cycle = floor(t);", "float cycle = mod(floor(t), lives);"],
  ["vec3(0.0, uTime * 0.25, 0.0)", "vec3(0.0, age * life * 0.25, 0.0)"],
  [
    "sin(uTime * (8.0 + h1 * 18.0) + h2 * 50.0)",
    `sin((uTime - 20.0) * floor((8.0 + h1 * 18.0) * ${L} / TAU + 0.5) * TAU / ${L} + h2 * 50.0)`,
  ],
];

function patch(source) {
  for (const [from, to] of PATCHES) {
    const found = source.split(from).length - 1;
    if (found !== 1) throw new Error(`scene.ts changed: expected this once, found it ${found} times:\n  ${from}`);
    source = source.replace(from, () => to);
  }
  return `${source}\nexport { FRAMES, LOOK, LoomEngine };\n`;
}

/* ---------- in the browser: render, mask, flatten, send ---------- */

const PAGE = `
import * as THREE from "three";
import { FRAMES, LOOK, LoomEngine } from "/src/components/loom/scene.ts";

const N = ${CSS_SIZE * SCALE};
const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// The close-up's camera and a calmer look. Keep in step with the still.
Object.assign(FRAMES.desktop, {
  quality: "high", maxDpr: ${SCALE}, threads: 1, core: [0.56, 0.5], across: 4, yaw: 15, pitch: 6, fade: [0, 0, 0, 0],
});
Object.assign(LOOK, { coreIntensity: 0.24, dust: 0, embers: 0.06 });

function engine(exposure, lattice) {
  const box = document.createElement("div");
  box.style.cssText = "width:${CSS_SIZE}px;height:${CSS_SIZE}px";
  document.body.append(box);
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, stencil: false, preserveDrawingBuffer: true });
  let shaderError = false;
  renderer.debug.onShaderError = () => { shaderError = true; };
  box.append(renderer.domElement);
  const e = new LoomEngine(box, renderer, "desktop");
  if (shaderError) throw new Error("A patched shader failed to compile");
  if (renderer.domElement.width !== N) throw new Error("Unexpected canvas size " + renderer.domElement.width);
  e.structure.group.visible = lattice;
  const flat = document.createElement("canvas");
  flat.width = flat.height = N;
  const ctx = flat.getContext("2d", { willReadFrequently: true });
  return (time) => {
    LOOK.exposure = exposure; // shared by both engines and read on every frame
    e.time = time;
    e.frame(0);
    ctx.clearRect(0, 0, N, N);
    ctx.drawImage(renderer.domElement, 0, 0);
    return ctx.getImageData(0, 0, N, N).data;
  };
}

async function main() {
  // Two renders: the loom, and the threads alone, brighter, which carry the fade on the left past the lattice.
  const loom = engine(0.56, true);
  const threads = engine(1, false);
  const loomMask = new Float32Array(N * N);
  const threadMask = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = x / (N - 1), v = y / (N - 1), edge = ramp(0, 0.24, v) * ramp(0, 0.24, 1 - v);
      loomMask[y * N + x] = ramp(0.12, 0.52, u) * edge;
      threadMask[y * N + x] = ramp(0.02, 0.3, u) * (1 - ramp(0.3, 0.5, u)) * edge * 0.9;
    }
  const HERO = [0x33, 0x0e, 0x30]; // --hero, the band behind it
  for (let i = 0; i < ${FRAMES}; i++) {
    const time = ${T0} + (i / ${FRAMES}) * ${LOOP};
    const a = loom(time), b = threads(time);
    const rgb = new Uint8Array(N * N * 3);
    for (let p = 0; p < N * N; p++) {
      const wb = (b[p * 4 + 3] / 255) * threadMask[p], wa = (a[p * 4 + 3] / 255) * loomMask[p];
      for (let c = 0; c < 3; c++) {
        const under = HERO[c] * (1 - wb) + b[p * 4 + c] * wb;
        rgb[p * 3 + c] = Math.round(under * (1 - wa) + a[p * 4 + c] * wa);
      }
    }
    const res = await fetch("/frame", { method: "POST", body: rgb });
    if (!res.ok) throw new Error("Frame " + i + " was refused");
  }
  await fetch("/done", { method: "POST" });
}
main().catch((e) => fetch("/failed", { method: "POST", body: String(e?.stack ?? e) }));
`;

async function bundle() {
  const ENTRY = "virtual:loom-export";
  const result = await build({
    root: ROOT,
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    build: { write: false, minify: false, target: "esnext", rollupOptions: { input: ENTRY } },
    plugins: [
      {
        name: "loom-export",
        enforce: "pre",
        resolveId: (id) => {
          if (id === ENTRY) return join(ROOT, "loom-export.js"); // inside the repo, so `three` resolves
          if (id === "/src/components/loom/scene.ts") return join(ROOT, id);
        },
        load: (id) => (id === join(ROOT, "loom-export.js") ? PAGE : undefined),
        transform: (code, id) => (id.endsWith("/src/components/loom/scene.ts") ? patch(code) : undefined),
      },
    ],
  });
  return result.output.find((o) => o.type === "chunk" && o.isEntry).code;
}

/* ---------- chrome and ffmpeg ---------- */

function findChrome() {
  const found = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ].find((p) => p && existsSync(p));
  if (!found) throw new Error("Google Chrome not found. Set CHROME_PATH.");
  return found;
}

/** Resolves when the program exits cleanly. */
const finished = (child, name) =>
  new Promise((ok, fail) => {
    child.on("error", (e) => fail(new Error(`${name} didn't start: ${e.message}`)));
    child.on("exit", (code) => (code === 0 ? ok() : fail(new Error(`${name} exited with code ${code}`))));
  });

const target = resolve(out);
const partial = target.replace(/\.mp4$/, ".partial.mp4");
const profile = mkdtempSync(join(tmpdir(), "loom-export-"));
let chrome, ffmpeg, server;
try {
  const script = await bundle();
  // psy=0 and a single keyframe keep the compression's texture steady, so nothing pops where the clip wraps. The sRGB
  // transfer tag matters: with BT.709, browsers shift the background away from --hero.
  // prettier-ignore
  ffmpeg = spawn(process.env.FFMPEG_PATH || "ffmpeg", [
    "-y", "-loglevel", "error",
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${CSS_SIZE * SCALE}x${CSS_SIZE * SCALE}`, "-framerate", `${FPS}`, "-i", "-",
    "-vf", `scale=${OUT_SIZE}:${OUT_SIZE}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p`,
    "-c:v", "libx264", "-preset", "veryslow", "-profile:v", "high", "-crf", "18",
    "-x264-params", "keyint=400:min-keyint=400:scenecut=0:psy=0",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "iec61966-2-1", "-color_range", "tv",
    "-movflags", "+faststart", "-an", partial,
  ], { stdio: ["pipe", "inherit", "inherit"] });
  ffmpeg.stdin.on("error", () => {}); // its exit code reports the reason
  const encoded = finished(ffmpeg, "ffmpeg");

  let count = 0;
  const rendered = new Promise((ok, fail) => {
    server = createServer(async (req, res) => {
      if (req.method === "GET") {
        const js = req.url === "/export.js";
        res.setHeader("content-type", js ? "text/javascript" : "text/html");
        res.end(
          js ? script : '<!doctype html><meta charset="utf-8"><body><script type="module" src="/export.js"></script>',
        );
        return;
      }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks);
      if (req.url === "/frame") {
        if (!ffmpeg.stdin.write(body)) await new Promise((r) => ffmpeg.stdin.once("drain", r));
        if (++count % FPS === 0) console.log(`${count}/${FRAMES} frames`);
      }
      res.end();
      if (req.url === "/done") ok();
      if (req.url === "/failed") fail(new Error(body.toString()));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  // prettier-ignore
  chrome = spawn(findChrome(), [
    "--headless=new", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`,
    `--force-device-scale-factor=${SCALE}`, "--force-color-profile=srgb", "--window-size=1440,900",
    ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
    `http://127.0.0.1:${server.address().port}/`,
  ], { stdio: "ignore" });
  const gone = finished(chrome, "Chrome").then(() => {
    throw new Error("Chrome closed before the export finished");
  });
  // ffmpeg can only end early by failing
  await Promise.race([rendered, gone, encoded]);
  gone.catch(() => {});
  ffmpeg.stdin.end();
  await encoded;
  renameSync(partial, target);
  console.log(`${out}: ${count} frames, ${statSync(target).size} bytes`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  ffmpeg?.kill();
  rmSync(partial, { force: true });
  process.exitCode = 1;
} finally {
  server?.closeAllConnections();
  server?.close();
  if (chrome && chrome.exitCode === null) {
    const closed = new Promise((r) => chrome.once("exit", r));
    chrome.kill();
    await closed;
  }
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

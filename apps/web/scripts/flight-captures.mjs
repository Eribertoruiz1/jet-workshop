/**
 * Captures and measurements of the 3D flight page (briefs 008 and 009, "Verificación").
 *
 *   pnpm check:flight3d                                             the whole set
 *   node apps/web/scripts/flight-captures.mjs --shots=a,b [--browser=software]   named photos only, to look at them
 *   node apps/web/scripts/flight-captures.mjs --set=risk            the risk test of the brief
 *   node apps/web/scripts/flight-captures.mjs --set=page            the page as a player sees it
 *   ... --set=flyby | failures | times                              the fly-by strip, the failures flown in the page, or the frame times alone
 *   ... --no-weight                                                 skips the two builds of the weight check
 *
 * It serves the page with Vite's development server (photo mode exists only
 * in development), opens it with Playwright and writes PNG files and one
 * JSON report under `.cache/flight3d/` (never committed). The whole set also
 * writes the pictures of the checkpoint to `docs/cp/img/009/`, as JPEG, at
 * most 20 of them and 8 MB; those of brief 008 in `docs/cp/img/008/` stay as
 * they are: they are the before. Two browsers:
 * - software: headless Chromium drawing WebGL with SwiftShader, the renderer
 *   every machine has, used for the determinism check (and for the photos
 *   too with `--photos=software`, which takes many minutes);
 * - gpu: Chromium on the machine's real GPU, used for the photos, the page
 *   itself, the frame times and the memory check.
 * Each reports the renderer it actually got (UNMASKED_RENDERER_WEBGL).
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import { createServer } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const repoRoot = resolve(appRoot, "..", "..");
const args = new Map(process.argv.slice(2).map((a) => [a.replace(/^--/, "").split("=")[0], a.includes("=") ? a.slice(a.indexOf("=") + 1) : "true"]));
const shots = args.has("shots") ? args.get("shots").split(",") : null;
const set = shots ? "look" : (args.get("set") ?? "all");
const outDir = resolve(repoRoot, args.get("out") ?? ".cache/flight3d", set);
const docDir = resolve(repoRoot, "docs/cp/img/009");
mkdirSync(outDir, { recursive: true });

const SIZE = { width: 1920, height: 1080 };
// The software renderer takes many seconds over some frames: the watchdog that restarts a graphics process that does not answer is off.
const SOFTWARE_ARGS = ["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-watchdog"];
const GPU_ARGS = ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"];
/** For the frame times: no waiting for the screen's refresh, so a frame takes what it costs. */
const UNTHROTTLED_ARGS = ["--disable-gpu-vsync", "--disable-frame-rate-limit"];
const NO_WEBGL_ARGS = ["--disable-3d-apis"];
/** Written by the graphics driver when a capture reads the frame back from the software renderer: caused by the capture, not by the page. */
const CAPTURE_NOISE = /GPU stall due to ReadPixels/;
const MAX_IMAGES = 20;
const MAX_BYTES = 8 * 1024 * 1024;

const report = { set, started: new Date().toISOString(), browsers: {}, shots: [], comparisons: [], flights: [], checks: {}, console: [] };
const relative = (path) => path.replace(repoRoot, "").replace(/\\/g, "/").replace(/^\//, "");

const open = new Set();
async function launch(kind, extra = [], viewport = SIZE) {
  const browser =
    kind === "gpu"
      ? await chromium.launch({ headless: true, channel: "chromium", args: [...GPU_ARGS, ...extra] })
      : kind === "no-webgl"
        ? await chromium.launch({ headless: true, args: [...NO_WEBGL_ARGS, ...extra] })
        : await chromium.launch({ headless: true, args: [...SOFTWARE_ARGS, ...extra] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: "es-ES" });
  const page = await context.newPage();
  const messages = [];
  page.on("console", (m) => {
    if ((m.type() === "warning" || m.type() === "error") && !CAPTURE_NOISE.test(m.text())) messages.push(`${kind} ${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => messages.push(`${kind} pageerror: ${e.message}`));
  const b = { kind, browser, context, page, messages };
  open.add(b);
  return b;
}

async function close(b) {
  open.delete(b);
  report.console.push(...b.messages);
  await b.browser.close();
}

/** Opens a photo, waits for the frame to be on screen, saves it and returns what the page said. */
async function photo(b, base, name, query = "", file = `${name}${query.replace(/[^a-z0-9.]+/gi, "-")}`) {
  await b.page.goto(`${base}flight.html?photo=${name}${query}`, { waitUntil: "load" });
  await b.page.waitForFunction(() => document.documentElement.dataset.scene !== undefined, null, { timeout: 180000 });
  const said = await b.page.evaluate(() => ({ scene: document.documentElement.dataset.scene, ...window.__flight3d }));
  if (said.scene !== "ready") throw new Error(`${name}: the page said ${JSON.stringify(said)}`);
  await b.page.evaluate(() => document.fonts.ready);
  const path = join(outDir, `${b.kind}-${file}.png`);
  const png = await b.page.screenshot({ path, type: "png" });
  if (!report.browsers[b.kind]) report.browsers[b.kind] = said.info;
  report.shots.push({ browser: b.kind, name, query, file: relative(path), renderer: said.info?.renderer, depth: said.info?.depth, calls: said.stats?.calls, triangles: said.stats?.triangles, ms: said.ms, state: said.state });
  return { png, said, path };
}

/** Largest and mean absolute difference between two PNG images, per channel, measured in a page. */
async function difference(b, a, c) {
  return b.page.evaluate(
    async ([pa, pb]) => {
      const load = async (b64) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height).data;
      };
      const [da, db] = [await load(pa), await load(pb)];
      let max = 0;
      let sum = 0;
      let changed = 0;
      for (let i = 0; i < da.length; i += 4) {
        const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
        if (d > max) max = d;
        if (d > 0) changed++;
        sum += d;
      }
      return { max, mean: sum / (da.length / 4), changedPixels: changed, pixels: da.length / 4 };
    },
    [a.toString("base64"), c.toString("base64")],
  );
}

/** Tiles pictures into one, each scaled to a cell (or cropped from its middle), and returns it as a JPEG. */
async function sheet(b, pngs, columns, cell, quality = 0.82, crop = null) {
  await b.page.goto("about:blank");
  const data = await b.page.evaluate(
    async ([list, cols, w, h, q, cr]) => {
      const rows = Math.ceil(list.length / cols);
      const canvas = document.createElement("canvas");
      canvas.width = cols * w;
      canvas.height = rows * h;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      for (let i = 0; i < list.length; i++) {
        const img = new Image();
        img.src = `data:image/png;base64,${list[i]}`;
        await img.decode();
        const src = cr ?? [0, 0, img.width, img.height];
        ctx.drawImage(img, src[0], src[1], src[2], src[3], (i % cols) * w, Math.floor(i / cols) * h, w, h);
      }
      return canvas.toDataURL("image/jpeg", q).split(",")[1];
    },
    [pngs.map((p) => p.toString("base64")), columns, cell.width, cell.height, quality, crop],
  );
  return Buffer.from(data, "base64");
}

/**
 * The fly-by camera's motion strip: five frames of one pass, `span_s` from the first to the last, the middle one abeam.
 * Returns the pictures, how far the middle of the aircraft travelled across the picture (a fraction of its width) and whether the camera stood still.
 */
async function flybyStrip(b, base, name, t0, span_s) {
  const first = (await photo(b, base, name, `&t=${t0}`, `${name}-probe`)).said;
  const abeam = t0 + (first.flyby.position[0] - first.state.x) / first.velocity[0];
  const pngs = [];
  const seen = [];
  for (let k = 0; k < 5; k++) {
    const t = abeam + span_s * (k / 4 - 0.5);
    const { png, said } = await photo(b, base, name, `&t=${t.toFixed(4)}`, `${name}-strip-${k}`);
    pngs.push(png);
    if (!said.centre.front) throw new Error(`${name}: the aircraft is behind the camera`);
    seen.push({ t: said.state.t, x: said.centre.x, y: said.centre.y, speed_m_s: said.state.speed_m_s, height_m: said.state.h, camera: said.flyby.position });
  }
  // Only what is inside the picture counts.
  const xs = seen.map((s) => Math.min(1, Math.max(0, s.x)));
  const stood = seen.every((s) => JSON.stringify(s.camera) === JSON.stringify(seen[0].camera));
  return { pngs, measured: { shot: name, frames: seen, travelled: Math.round((Math.max(...xs) - Math.min(...xs)) * 1000) / 1000, limit: 0.4, cameraStoodStill: stood } };
}

const committed = [];
/** Writes a picture of the checkpoint. */
function commit(name, jpeg) {
  mkdirSync(docDir, { recursive: true });
  const path = join(docDir, `${name}.jpg`);
  writeFileSync(path, jpeg);
  committed.push({ file: relative(path), bytes: jpeg.length });
}

async function riskSet(base) {
  const sw = await launch("software");
  // Floating origin: the same view on the first runway and on the second, 60 km away, must be the same picture.
  const near = await photo(sw, base, "risk-far", "&x=100&plain=1&bare=1");
  const far = await photo(sw, base, "risk-far", "&x=60100&plain=1&bare=1");
  report.comparisons.push({ what: "x = 100 m against x = 60100 m, same view, plain ground", ...(await difference(sw, near.png, far.png)) });
  // One millimetre at a time, 60 km out: the picture must change smoothly, and the aircraft not at all.
  const steps = [];
  for (const dx of [0, 0.001, 0.002, 0.003, 0.004]) steps.push(await photo(sw, base, "risk-far", `&x=60100&dx=${dx}&bare=1`));
  for (let i = 1; i < steps.length; i++) report.comparisons.push({ what: `x = 60100 m, ${i - 1} mm against ${i} mm, whole frame`, ...(await difference(sw, steps[i - 1].png, steps[i].png)) });
  // Depth buffer: reversed floating point against the ordinary one, from 2 m, from 3 km and from 12 km.
  for (const depth of ["reversed", "standard"]) {
    await photo(sw, base, "risk-low", `&depth=${depth}&bare=1`);
    await photo(sw, base, "risk-high", `&depth=${depth}&bare=1`);
    await photo(sw, base, "risk-horizon", `&depth=${depth}&bare=1`);
  }
  await close(sw);
  const gpu = await launch("gpu");
  await photo(gpu, base, "flight-start");
  // The real loop: the scripted flight of gate 1, flown inside the page in real time.
  await gpu.page.goto(`${base}flight.html?script=gate1`, { waitUntil: "load" });
  for (const mark of ["t30", "t60", "t120"]) {
    await gpu.page.waitForFunction((m) => window.__flight3d?.[m] !== undefined, mark, { timeout: 180000 });
    await gpu.page.screenshot({ path: join(outDir, `gpu-loop-${mark}.png`) });
  }
  const said = await gpu.page.evaluate(() => window.__flight3d);
  report.flights.push({ script: "gate1", renderer: said.info?.renderer, t60: said.t60, t120: said.t120 });
  await close(gpu);
}

/** The page itself, as a player sees it: the hangar, then a scripted flight with its readouts, layers, cameras, side view and pause. */
async function pageSet(base, kind) {
  const b = await launch(kind);
  const taken = {};
  const shot = async (name) => {
    await b.page.waitForTimeout(350);
    const path = join(outDir, `${kind}-page-${name}.png`);
    taken[name] = await b.page.screenshot({ path });
    report.shots.push({ browser: kind, name: `page-${name}`, file: relative(path) });
  };
  await b.page.goto(`${base}flight.html`, { waitUntil: "load" });
  await b.page.waitForSelector(".flight-hangar-scene canvas", { timeout: 180000 });
  await b.page.waitForTimeout(900);
  report.browsers[kind] = await b.page.evaluate(() => window.__flight3d?.info);
  await shot("hangar");
  await b.page.getByRole("button", { name: "Qué calcula el modelo", exact: true }).click();
  await shot("hangar-model");
  await b.page.getByRole("button", { name: "Ala con 47° de flecha", exact: true }).click();
  await b.page.getByRole("button", { name: "Qué calcula el modelo", exact: true }).click();
  const box = await b.page.locator(".flight-hangar-scene").boundingBox();
  await b.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await b.page.mouse.down();
  await b.page.mouse.move(box.x + box.width / 2 + 260, box.y + box.height / 2 - 60, { steps: 8 });
  await b.page.mouse.up();
  await shot("hangar-47-turned");
  // A flight flown by the autopilot inside the page.
  await b.page.goto(`${base}flight.html?script=crossing`, { waitUntil: "load" });
  await b.page.waitForFunction(() => window.__flight3d?.t4 !== undefined, null, { timeout: 180000 });
  await shot("flight-roll");
  await b.page.waitForFunction(() => window.__flight3d?.t34 !== undefined, null, { timeout: 180000 });
  await b.page.keyboard.press("f");
  await shot("flight-forces");
  await b.page.keyboard.press("m");
  await shot("flight-model");
  await b.page.keyboard.press("m");
  await b.page.keyboard.press("c");
  await shot("flight-flyby");
  await b.page.keyboard.press("c");
  await shot("flight-tower");
  await b.page.keyboard.press("c");
  await b.page.keyboard.press("f");
  await b.page.keyboard.press("v");
  await shot("flight-side");
  await b.page.keyboard.press("v");
  await b.page.keyboard.press("p");
  await shot("flight-paused");
  await close(b);
  return taken;
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];

/** The figures of a list of frame times, ms. */
function figures(times) {
  const sorted = [...times].sort((x, y) => x - y);
  return { frames: sorted.length, median_ms: percentile(sorted, 0.5), p95_ms: percentile(sorted, 0.95), p99_ms: percentile(sorted, 0.99), longest_ms: sorted[sorted.length - 1] };
}

/** Flies a script in the page with the frame rate uncapped, so a frame takes what it costs, and returns what the page kept of each frame after the first second (which holds the compilation of the shaders). */
async function timedFlight(base, script, mark) {
  const b = await launch("gpu", UNTHROTTLED_ARGS);
  await b.page.goto(`${base}flight.html?script=${script}`, { waitUntil: "load" });
  await b.page.waitForFunction((m) => window.__flight3d?.[m] !== undefined, mark, { timeout: 600000 });
  const said = await b.page.evaluate((m) => ({ info: window.__flight3d.info, times: window.__flight3d.frameTimes, heights: window.__flight3d.frameHeights, stats: window.__flight3d.frame?.stats, at: window.__flight3d[m] }), mark);
  await close(b);
  let skipped = 0;
  let i = 0;
  while (i < said.times.length && skipped < 1000) skipped += said.times[i++];
  const frames = [];
  let clock = 0;
  for (; i < said.times.length; i++) {
    clock += said.times[i];
    frames.push({ ms: said.times[i], clock, h: said.heights[i] });
  }
  return { said, frames };
}

/**
 * Frame times at 1920 x 1080 on the real GPU (check 10 of brief 008, 11 of 009): the scripted flight of 60 s, and the flight that climbs
 * to 10 km and cruises there between the wisps.
 */
async function frameTimes(base) {
  const first = await timedFlight(base, "gate1", "t60");
  const second = await timedFlight(base, "cruise", "t280");
  const flight = figures(first.frames.filter((f) => f.clock <= 59000).map((f) => f.ms));
  const wisps = figures(second.frames.filter((f) => f.h >= 9000).map((f) => f.ms));
  const climb = figures(second.frames.filter((f) => f.h < 9000).map((f) => f.ms));
  const software = /swiftshader|llvmpipe|basic render/i.test(first.said.info?.renderer ?? "");
  const limit = 16.7;
  return { renderer: first.said.info?.renderer, measured: !software, size: `${SIZE.width} x ${SIZE.height}`, limit_ms: limit, flight, climbTo9km: climb, betweenTheWisps: wisps, pass: !software && wisps.frames > 0 && [flight, climb, wisps].every((x) => x.p95_ms <= limit), lastFrame: second.said.stats, flownTo: { gate1: first.said.at, cruise: second.said.at } };
}

/** Check 11: three flights in a row, back to the hangar between them; what is alive on the GPU must not grow. */
async function memory(base) {
  const b = await launch("gpu");
  await b.page.goto(`${base}flight.html`, { waitUntil: "load" });
  await b.page.waitForSelector(".flight-hangar-scene canvas", { timeout: 180000 });
  await b.page.waitForTimeout(600);
  const rounds = [];
  for (let k = 1; k <= 3; k++) {
    await b.page.getByRole("button", { name: "Al avión", exact: true }).click();
    await b.page.waitForSelector(".flight-scene3d canvas", { timeout: 60000 });
    await b.page.keyboard.down("w");
    await b.page.waitForTimeout(2500);
    await b.page.keyboard.up("w");
    // The three cameras first: what only one of them sees is sent to the GPU the first time it is seen.
    for (let c = 0; c < 3; c++) {
      await b.page.keyboard.press("c");
      await b.page.waitForTimeout(500);
    }
    const stats = await b.page.evaluate(() => window.__flight3d.frame?.stats);
    rounds.push({ flight: k, geometries: stats?.geometries, textures: stats?.textures, programs: stats?.programs });
    await b.page.keyboard.press("p");
    await b.page.getByRole("button", { name: "Volver al hangar", exact: true }).click();
    await b.page.waitForSelector(".flight-hangar-scene canvas", { timeout: 60000 });
    await b.page.getByRole("button", { name: k === 1 ? "Ala con 47° de flecha" : "Ala con 10.8° de flecha", exact: true }).click();
    await b.page.waitForTimeout(400);
  }
  await close(b);
  return { rounds, pass: rounds.every((r) => r.geometries > 0 && r.geometries === rounds[0].geometries && r.textures === rounds[0].textures) };
}

/**
 * Check 4 of brief 009, in the page itself: three flights that end in a failure, flown by the page's own loop. Each shows its title and
 * the moment its readings belong to, holds the picture no more than four seconds and hands the report the very state the model stopped at.
 * The first is flown again, and a key ends the picture.
 */
async function failures(base) {
  const b = await launch("gpu");
  const flights = [];
  for (const [script, key] of [
    ["drop", false],
    ["drop", true],
    ["dive", false],
    ["snap", false],
  ]) {
    await b.page.goto(`${base}flight.html?script=${script}`, { waitUntil: "load" });
    await b.page.waitForSelector('.flight-hud[data-ended="1"]', { timeout: 180000 });
    const seen = await b.page.evaluate(() => ({ title: document.querySelector(".flight-hud-ended-title")?.textContent, label: document.querySelector(".flight-hud-ended")?.textContent, labelShown: getComputedStyle(document.querySelector(".flight-hud-ended")).display !== "none" }));
    if (key) {
      await b.page.waitForTimeout(900);
      await b.page.keyboard.press("x");
    } else {
      await b.page.waitForTimeout(1100);
      await b.page.screenshot({ path: join(outDir, `gpu-page-failure-${script}.png`) });
    }
    await b.page.waitForSelector(".flight-report", { timeout: 20000 });
    const said = await b.page.evaluate(() => ({ stoppedAt: window.__flight3d.stoppedAt, reportedAt: window.__flight3d.reportedAt, heldFor_s: window.__flight3d.heldFor_s, outcome: window.__flight3d.outcome }));
    flights.push({ script, outcome: said.outcome, ...seen, skippedWithKey: key, heldFor_s: said.heldFor_s, sameState: said.stoppedAt !== undefined && said.reportedAt !== undefined && JSON.stringify(said.stoppedAt) === JSON.stringify(said.reportedAt), state: said.stoppedAt });
  }
  await close(b);
  return { flights, pass: flights.every((f) => f.sameState && f.labelShown && f.title && f.label === "En el momento del fallo" && f.heldFor_s <= 4.2 && (!f.skippedWithKey || f.heldFor_s < 2)) };
}

/** Check 12: without WebGL the page loads clean and flies in the side view, with its message; at 390 px it loads clean. */
async function fallback(base) {
  const none = await launch("no-webgl");
  await none.page.goto(`${base}flight.html`, { waitUntil: "load" });
  await none.page.getByRole("button", { name: "Al avión", exact: true }).click();
  await none.page.waitForSelector(".flight-scene canvas", { timeout: 30000 });
  const message = await none.page.getByText("Este navegador no puede mostrar la vista 3D. Se muestra la vista de perfil.", { exact: true }).count();
  const has3d = await none.page.locator(".flight-scene3d").count();
  const sideShot = await none.page.screenshot({ path: join(outDir, "no-webgl-flight.png") });
  const withoutWebgl = { message: message === 1, sideView: has3d === 0, console: [...none.messages] };
  await close(none);
  const narrow = await launch("software", [], { width: 390, height: 844 });
  await narrow.page.goto(`${base}flight.html`, { waitUntil: "load" });
  await narrow.page.waitForSelector(".flight-hangar-scene canvas", { timeout: 180000 });
  await narrow.page.waitForTimeout(500);
  const scrolls = await narrow.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  await narrow.page.screenshot({ path: join(outDir, "narrow-hangar.png") });
  const at390 = { loads: true, horizontalScroll: scrolls, console: [...narrow.messages] };
  await close(narrow);
  return { withoutWebgl, at390, pass: withoutWebgl.message && withoutWebgl.sideView && withoutWebgl.console.length === 0 && at390.console.length === 0, sideShot };
}

/** JavaScript a built page loads at once: the files its HTML names. */
function pageScripts(dist, html) {
  const text = readFileSync(join(dist, html), "utf8");
  const files = [...text.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map((m) => m[1].replace(/^\.?\//, ""));
  const sizes = files.map((f) => {
    const bytes = readFileSync(join(dist, f));
    return { file: f.replace(/-[\w-]{8}\.js$/, ".js"), bytes: bytes.length, gzip: gzipSync(bytes).length };
  });
  return { files: sizes, bytes: sizes.reduce((a, f) => a + f.bytes, 0), gzip: sizes.reduce((a, f) => a + f.gzip, 0) };
}

/** Check 13: the lesson page must not load three. Builds this branch and origin/main, and compares what each page loads. */
function weight() {
  const run = (cmd, argv, cwd) => {
    const r = spawnSync(cmd, argv, { cwd, shell: true, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`${cmd} ${argv.join(" ")} failed in ${cwd}:\n${r.stdout}\n${r.stderr}`);
    return r.stdout;
  };
  const build = (root) => {
    run("corepack", ["pnpm", "--filter", "@jet-workshop/web", "build"], root);
    const dist = join(root, "apps", "web", "dist");
    const three = readdirSync(join(dist, "assets")).some((f) => f.endsWith(".js") && readFileSync(join(dist, "assets", f), "utf8").includes("WebGLRenderer"));
    return { lesson: pageScripts(dist, "index.html"), flight: pageScripts(dist, "flight.html"), buildHasThree: three };
  };
  const here_ = build(repoRoot);
  const mainRoot = resolve(repoRoot, ".cache", "flight3d", "main-build");
  if (existsSync(mainRoot)) {
    spawnSync("git", ["worktree", "remove", "--force", mainRoot], { cwd: repoRoot, shell: true });
    rmSync(mainRoot, { recursive: true, force: true });
  }
  run("git", ["worktree", "add", "--detach", `"${mainRoot}"`, "origin/main"], repoRoot);
  let main;
  try {
    run("corepack", ["pnpm", "install", "--frozen-lockfile"], mainRoot);
    main = build(mainRoot);
  } finally {
    spawnSync("git", ["worktree", "remove", "--force", `"${mainRoot}"`], { cwd: repoRoot, shell: true });
  }
  const growth = here_.lesson.bytes / main.lesson.bytes - 1;
  const dist = join(repoRoot, "apps", "web", "dist");
  const lessonLoadsThree = here_.lesson.files.length > 0 && [...readFileSync(join(dist, "index.html"), "utf8").matchAll(/(?:src|href)="([^"]+\.js)"/g)].some((m) => readFileSync(join(dist, m[1].replace(/^\.?\//, "")), "utf8").includes("WebGLRenderer"));
  return {
    lesson: { main_bytes: main.lesson.bytes, branch_bytes: here_.lesson.bytes, growth_percent: Math.round(growth * 10000) / 100, main_gzip: main.lesson.gzip, branch_gzip: here_.lesson.gzip, loadsThree: lessonLoadsThree },
    flight: { main_bytes: main.flight.bytes, branch_bytes: here_.flight.bytes, main_gzip: main.flight.gzip, branch_gzip: here_.flight.gzip, files: here_.flight.files },
    pass: growth <= 0.01 && !lessonLoadsThree,
  };
}

/** The whole set: the pictures of brief 008 again, and those of brief 009. */
async function allSet(base) {
  // Named for what it was in brief 008; the photos are the real GPU's now unless asked otherwise.
  const sw = await launch(args.get("photos") === "software" ? "software" : "gpu");
  const hangar = ["hangar-10-front", "hangar-10-side", "hangar-10-rear", "hangar-35-front", "hangar-35-side", "hangar-35-rear", "hangar-47-front", "hangar-47-side", "hangar-47-rear"];
  const taken = {};
  const single = ["hangar-model", "flight-start", "flight-roll", "flight-liftoff", "flight-climb", "flight-cruise", "flight-mach1", "flight-mach13", "flight-approach", "flight-touchdown", "flight-tower", "flight-tower-roll", "flight-tower-climb", "flight-failure", "flight-wing-failure", "flight-hard-landing", "wing-above", "wing-behind", "wing-below", "wisps-cruise", "wisps-among", "apron-above"];
  for (const name of [...hangar, ...single]) taken[name] = (await photo(sw, base, name)).png;
  // Motion: five frames half a second apart, low over the runway and in the cruise at 10 km.
  const strips = {};
  for (const [name, shotName, t0] of [
    ["strip-low", "flight-liftoff", 31],
    ["strip-cruise", "flight-cruise-chase", 240],
  ]) {
    strips[name] = [];
    for (let k = 0; k < 5; k++) strips[name].push((await photo(sw, base, shotName, `&t=${t0 + 0.5 * k}`, `${name}-${k}`)).png);
    report.comparisons.push({ what: `${name}: first frame against the one half a second later`, ...(await difference(sw, strips[name][0], strips[name][1])) });
  }
  // The fly-by camera in the cruise at 10 km: one pass, and how far the aircraft travels across the picture (brief 009, check 3).
  const pass = await flybyStrip(sw, base, "flyby-cruise", 240, 1);
  report.checks.flyby = { ...pass.measured, pass: pass.measured.travelled >= pass.measured.limit && pass.measured.cameraStoodStill };
  // A crash, as it unfolds.
  const crash = [];
  for (const after of [0.25, 1, 2.2, 4]) crash.push((await photo(sw, base, "flight-failure", `&after=${after}`)).png);
  // Check 9: the same capture twice with the software renderer gives the same picture, pixel for pixel. And a crash, which is all drawing.
  const soft = await launch("software");
  const once = { climb: (await photo(soft, base, "flight-climb", "", "flight-climb-1")).png, failure: (await photo(soft, base, "flight-failure", "", "flight-failure-1")).png };
  const again = { climb: (await photo(soft, base, "flight-climb", "", "flight-climb-2")).png, failure: (await photo(soft, base, "flight-failure", "", "flight-failure-2")).png };
  const climb = await difference(soft, once.climb, again.climb);
  const failure = await difference(soft, once.failure, again.failure);
  report.checks.determinism = { shots: ["flight-climb", "flight-failure"], renderer: report.browsers.software?.renderer, identicalBytes: Buffer.compare(once.climb, again.climb) === 0 && Buffer.compare(once.failure, again.failure) === 0, climb, failure, pass: climb.max === 0 && failure.max === 0 };
  await close(soft);
  // The depth buffer of the risk test, side by side: ordinary 24-bit on the left, reversed floating point on the right.
  const depth = [];
  for (const mode of ["standard", "reversed"]) depth.push((await photo(sw, base, "risk-horizon", `&depth=${mode}&bare=1`)).png);

  commit("hangar-three-wings", await sheet(sw, hangar.map((n) => taken[n]), 3, { width: 640, height: 360 }, 0.92));
  for (const name of ["flight-start", "flight-liftoff", "flight-climb", "flight-cruise", "flight-mach1", "flight-mach13", "flight-approach", "flight-tower", "flight-tower-roll", "flight-failure", "flight-wing-failure", "flight-hard-landing", "wing-above", "wing-behind", "wing-below", "wisps-cruise"]) commit(name, await sheet(sw, [taken[name]], 1, SIZE, 0.88));
  commit("strip-flyby", await sheet(sw, pass.pngs, 5, { width: 640, height: 360 }, 0.92));
  commit("strip-crash", await sheet(sw, crash, 4, { width: 800, height: 450 }, 0.9));
  // Not committed: the two strips of brief 008 and the depth buffers side by side, kept to look at.
  writeFileSync(join(outDir, "strip-low.jpg"), await sheet(sw, strips["strip-low"], 5, { width: 640, height: 360 }, 0.92));
  writeFileSync(join(outDir, "strip-cruise.jpg"), await sheet(sw, strips["strip-cruise"], 5, { width: 640, height: 360 }, 0.92));
  writeFileSync(join(outDir, "risk-depth.jpg"), await sheet(sw, depth, 2, { width: 960, height: 400 }, 0.92, [480, 300, 960, 400]));
  await close(sw);

  // The page itself, on the real GPU.
  const page = await pageSet(base, "gpu");
  const composer = await launch("software");
  commit("page-hangar", await sheet(composer, [page.hangar], 1, SIZE, 0.9));
  await close(composer);

  report.checks.failures = await failures(base);
  report.checks.frameTimes = await frameTimes(base);
  report.checks.memory = await memory(base);
  const fb = await fallback(base);
  delete fb.sideShot;
  report.checks.fallback = fb;
}

const server = await createServer({ root: appRoot, configFile: join(appRoot, "vite.config.ts"), logLevel: "warn", server: { port: 5183, strictPort: false, host: "127.0.0.1" } });
await server.listen();
const base = server.resolvedUrls.local[0];
let failed = false;

try {
  if (shots) {
    const b = await launch(args.get("browser") ?? "gpu");
    for (const s of shots) {
      const [name, ...query] = s.split("&");
      await photo(b, base, name, query.length ? `&${query.join("&")}` : "");
    }
    await close(b);
  } else if (set === "times") {
    report.checks.frameTimes = await frameTimes(base);
  } else if (set === "failures") {
    report.checks.failures = await failures(base);
  } else if (set === "flyby") {
    const b = await launch(args.get("browser") ?? "gpu");
    const { pngs, measured } = await flybyStrip(b, base, args.get("name") ?? "flyby-cruise", Number(args.get("t0") ?? 240), Number(args.get("span") ?? 1));
    report.checks.flyby = { ...measured, pass: measured.travelled >= measured.limit && measured.cameraStoodStill };
    writeFileSync(join(outDir, "strip.jpg"), await sheet(b, pngs, 1, { width: 1280, height: 720 }, 0.9));
    await close(b);
  } else if (set === "risk") {
    await riskSet(base);
  } else if (set === "page") {
    await pageSet(base, args.get("browser") ?? "gpu");
  } else if (set === "all") {
    await allSet(base);
  } else {
    throw new Error(`no set named ${set}`);
  }
} catch (e) {
  failed = true;
  report.error = e instanceof Error ? `${e.message}\n${e.stack ?? ""}` : String(e);
} finally {
  // After an error some browser may still be open, and would keep the script alive.
  for (const b of open) await close(b).catch(() => {});
  await server.close();
}

if (set === "all" && !failed && !args.has("no-weight")) {
  try {
    report.checks.weight = weight();
  } catch (e) {
    failed = true;
    report.checks.weight = { pass: false, error: e instanceof Error ? e.message : String(e) };
  }
}

if (set === "all") {
  // What is in the folder, not what this run wrote: a picture left from an earlier list counts too.
  const files = existsSync(docDir) ? readdirSync(docDir).map((f) => ({ file: relative(join(docDir, f)), bytes: statSync(join(docDir, f)).size })) : [];
  const bytes = files.reduce((a, f) => a + f.bytes, 0);
  report.checks.pictures = { count: files.length, writtenNow: committed.length, bytes, megabytes: Math.round((bytes / 1048576) * 100) / 100, limit: `${MAX_IMAGES} pictures, 8 MB`, pass: files.length <= MAX_IMAGES && files.length === committed.length && bytes <= MAX_BYTES, files };
  report.checks.console = { messages: report.console.length, pass: report.console.length === 0 };
}
report.finished = new Date().toISOString();
writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n");

const failing = Object.entries(report.checks).filter(([, c]) => c.pass === false).map(([name]) => name);
const summary = {
  browsers: Object.fromEntries(Object.entries(report.browsers).map(([k, v]) => [k, v?.renderer])),
  comparisons: report.comparisons,
  flights: report.flights,
  checks: report.checks,
  console: report.console,
  shots: report.shots.map((s) => `${s.file} calls ${s.calls ?? "-"} triangles ${s.triangles ?? "-"}${s.ms ? ` stage ${s.ms.stage} ms, first frame ${s.ms.firstFrame} ms` : ""}`),
  ...(report.error ? { error: report.error } : {}),
};
process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
// A frame-time check that could not reach the GPU is "not measured", not a failure of the script (brief 008, check 10).
const hard = failing.filter((name) => !(name === "frameTimes" && report.checks.frameTimes?.measured === false));
if (set === "all") process.stdout.write(hard.length || failed ? `\ncheck:flight3d FAILED: ${[...hard, ...(failed ? ["error"] : [])].join(", ")}\n` : "\ncheck:flight3d passed\n");
process.exitCode = failed || report.console.length || hard.length ? 1 : 0;

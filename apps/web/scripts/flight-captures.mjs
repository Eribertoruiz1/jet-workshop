/**
 * Captures and measurements of the 3D flight page (brief 008, "Verificación").
 *
 *   node apps/web/scripts/flight-captures.mjs                      the whole set (pnpm check:flight3d)
 *   node apps/web/scripts/flight-captures.mjs --shots=a,b [--browser=gpu]   named photos only, to look at them
 *   node apps/web/scripts/flight-captures.mjs --set=risk           the risk test of the brief
 *
 * It serves the page with Vite's development server (photo mode exists only
 * in development), opens it with Playwright and writes PNG files and one
 * JSON report under `.cache/flight3d/` (never committed). Two browsers:
 * - software: headless Chromium drawing WebGL with SwiftShader, the renderer
 *   every machine has, used for the pictures and for the determinism check;
 * - gpu: Chromium on the machine's real GPU, used for the frame times.
 * Each reports the renderer it actually got (UNMASKED_RENDERER_WEBGL).
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const repoRoot = resolve(appRoot, "..", "..");
const args = new Map(process.argv.slice(2).map((a) => [a.replace(/^--/, "").split("=")[0], a.includes("=") ? a.slice(a.indexOf("=") + 1) : "true"]));
const shots = args.has("shots") ? args.get("shots").split(",") : null;
const set = shots ? "look" : (args.get("set") ?? "all");
const outDir = resolve(repoRoot, args.get("out") ?? ".cache/flight3d", set);
mkdirSync(outDir, { recursive: true });

const SIZE = { width: 1920, height: 1080 };
const SOFTWARE_ARGS = ["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const GPU_ARGS = ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"];
/** Written by the graphics driver when a capture reads the frame back from the software renderer: caused by the capture, not by the page. */
const CAPTURE_NOISE = /GPU stall due to ReadPixels/;

const report = { set, started: new Date().toISOString(), browsers: {}, shots: [], comparisons: [], flights: [], console: [] };
const relative = (path) => path.replace(repoRoot, "").replace(/\\/g, "/").replace(/^\//, "");

async function launch(kind) {
  const browser = kind === "gpu" ? await chromium.launch({ headless: true, channel: "chromium", args: GPU_ARGS }) : await chromium.launch({ headless: true, args: SOFTWARE_ARGS });
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, locale: "es-ES" });
  const page = await context.newPage();
  page.on("console", (m) => {
    if ((m.type() === "warning" || m.type() === "error") && !CAPTURE_NOISE.test(m.text())) report.console.push(`${kind} ${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => report.console.push(`${kind} pageerror: ${e.message}`));
  return { kind, browser, context, page };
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
  report.shots.push({ browser: b.kind, name, query, file: relative(path), renderer: said.info?.renderer, depth: said.info?.depth, stats: said.stats, state: said.state });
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

async function riskSet(base) {
  const sw = await launch("software");
  // Floating origin: the same view on the first runway and on the second, 60 km away, must be the same picture.
  const near = await photo(sw, base, "risk-far", "&x=100&plain=1");
  const far = await photo(sw, base, "risk-far", "&x=60100&plain=1");
  report.comparisons.push({ what: "x = 100 m against x = 60100 m, same view, plain ground", ...(await difference(sw, near.png, far.png)) });
  // One millimetre at a time, 60 km out: the picture must change smoothly, and the aircraft not at all.
  const steps = [];
  for (const dx of [0, 0.001, 0.002, 0.003, 0.004]) steps.push(await photo(sw, base, "risk-far", `&x=60100&dx=${dx}`));
  for (let i = 1; i < steps.length; i++) report.comparisons.push({ what: `x = 60100 m, ${i - 1} mm against ${i} mm, whole frame`, ...(await difference(sw, steps[i - 1].png, steps[i].png)) });
  // Depth buffer: reversed floating point against the ordinary one, from 2 m, from 3 km and from 12 km.
  for (const depth of ["reversed", "standard"]) {
    await photo(sw, base, "risk-low", `&depth=${depth}`);
    await photo(sw, base, "risk-high", `&depth=${depth}`);
    await photo(sw, base, "risk-horizon", `&depth=${depth}`);
  }
  // Determinism: the same photo twice.
  const once = await photo(sw, base, "flight-climb");
  const again = await photo(sw, base, "flight-climb", "", "flight-climb-again");
  report.comparisons.push({ what: "flight-climb twice, software", identicalBytes: Buffer.compare(readFileSync(once.path), readFileSync(again.path)) === 0 });
  await sw.browser.close();

  const gpu = await launch("gpu");
  await photo(gpu, base, "flight-start");
  // The real loop: the scripted flight of gate 1, flown inside the page in real time.
  await gpu.page.goto(`${base}flight.html?script=gate1`, { waitUntil: "load" });
  for (const mark of ["t30", "t60", "t120"]) {
    await gpu.page.waitForFunction((m) => window.__flight3d?.[m] !== undefined, mark, { timeout: 120000 });
    await gpu.page.screenshot({ path: join(outDir, `gpu-loop-${mark}.png`) });
  }
  const said = await gpu.page.evaluate(() => window.__flight3d);
  report.flights.push({ script: "gate1", renderer: said.info?.renderer, t60: said.t60, t120: said.t120, lastFrame: said.frame });
  await gpu.browser.close();
}

/** The page itself, as a player sees it: the hangar, then a scripted flight with its readouts, layers, cameras, side view and pause. */
async function pageSet(base, kind) {
  const b = await launch(kind);
  const shot = async (name) => {
    await b.page.waitForTimeout(350);
    const path = join(outDir, `${kind}-page-${name}.png`);
    await b.page.screenshot({ path });
    report.shots.push({ browser: kind, name: `page-${name}`, file: relative(path) });
  };
  await b.page.goto(`${base}flight.html`, { waitUntil: "load" });
  await b.page.waitForSelector(".flight-hangar-scene canvas", { timeout: 120000 });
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
  await b.page.waitForFunction(() => window.__flight3d?.t4 !== undefined, null, { timeout: 120000 });
  await shot("flight-roll");
  await b.page.waitForFunction(() => window.__flight3d?.t34 !== undefined, null, { timeout: 120000 });
  await b.page.keyboard.press("f");
  await shot("flight-forces");
  await b.page.keyboard.press("m");
  await shot("flight-model");
  await b.page.keyboard.press("m");
  await b.page.keyboard.press("c");
  await shot("flight-tower");
  await b.page.keyboard.press("c");
  await b.page.keyboard.press("f");
  await b.page.keyboard.press("v");
  await shot("flight-side");
  await b.page.keyboard.press("v");
  await b.page.keyboard.press("p");
  await shot("flight-paused");
  await b.browser.close();
}

const server = await createServer({ root: appRoot, configFile: join(appRoot, "vite.config.ts"), logLevel: "warn", server: { port: 5183, strictPort: false, host: "127.0.0.1" } });
await server.listen();
const base = server.resolvedUrls.local[0];

try {
  if (shots) {
    const b = await launch(args.get("browser") ?? "gpu");
    for (const s of shots) {
      const [name, ...query] = s.split("&");
      await photo(b, base, name, query.length ? `&${query.join("&")}` : "");
    }
    await b.browser.close();
  } else if (set === "risk") {
    await riskSet(base);
  } else if (set === "page") {
    await pageSet(base, args.get("browser") ?? "gpu");
  }
} finally {
  await server.close();
  report.finished = new Date().toISOString();
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n");
}

process.stdout.write(JSON.stringify({ browsers: report.browsers, comparisons: report.comparisons, flights: report.flights, console: report.console, shots: report.shots.map((s) => `${s.file} ${JSON.stringify(s.stats)}`) }, null, 2) + "\n");
process.exitCode = report.console.length ? 1 : 0;

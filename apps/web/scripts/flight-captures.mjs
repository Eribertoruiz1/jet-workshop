/**
 * Captures and measurements of the 3D flight page (brief 008, "Verificación").
 *
 *   node apps/web/scripts/flight-captures.mjs [--set=risk] [--no-gpu] [--no-software]
 *
 * It serves the page with Vite's development server (photo mode exists only
 * in development), opens it with Playwright and writes PNG files and one
 * JSON report under `.cache/flight3d/` (never committed). Two browsers:
 * - software: headless Chromium drawing WebGL with SwiftShader, the renderer
 *   every machine has, used for the pictures and for the determinism check;
 * - gpu: Chromium on the machine's real GPU, used for the frame times.
 * Each reports the renderer it actually got (UNMASKED_RENDERER_WEBGL).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const repoRoot = resolve(appRoot, "..", "..");
const args = new Map(process.argv.slice(2).map((a) => [a.replace(/^--/, "").split("=")[0], a.includes("=") ? a.slice(a.indexOf("=") + 1) : "true"]));
const set = args.get("set") ?? "risk";
const outDir = resolve(repoRoot, args.get("out") ?? ".cache/flight3d", set);
mkdirSync(outDir, { recursive: true });

const SIZE = { width: 1920, height: 1080 };
const SOFTWARE_ARGS = ["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const GPU_ARGS = ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11", "--enable-features=Vulkan"];

const report = { set, started: new Date().toISOString(), browsers: {}, shots: [], comparisons: [], flights: [], console: [] };

async function open(browser, label) {
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, locale: "es-ES" });
  const page = await context.newPage();
  page.on("console", (m) => {
    if (m.type() === "warning" || m.type() === "error") report.console.push(`${label} ${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => report.console.push(`${label} pageerror: ${e.message}`));
  return { context, page };
}

/** Opens a photo, waits for the frame to be on screen, saves it and returns what the page said. */
async function photo(page, base, label, name, query = "", file = `${name}${query.replace(/[^a-z0-9.]+/gi, "-")}`) {
  await page.goto(`${base}flight.html?photo=${name}${query}`, { waitUntil: "load" });
  await page.waitForFunction(() => document.documentElement.dataset.scene !== undefined, null, { timeout: 120000 });
  const said = await page.evaluate(() => ({ scene: document.documentElement.dataset.scene, ...window.__flight3d }));
  if (said.scene !== "ready") throw new Error(`${name}: the page said ${JSON.stringify(said)}`);
  await page.evaluate(() => document.fonts.ready);
  const path = join(outDir, `${label}-${file}.png`);
  const png = await page.screenshot({ path, type: "png" });
  report.shots.push({ browser: label, name, query, file: path.replace(repoRoot, "").replace(/\\/g, "/"), renderer: said.info?.renderer, depth: said.info?.depth, stats: said.stats, state: said.state });
  return { png, said };
}

/** Largest and mean absolute difference between two PNG images, per channel, measured in a page. */
async function difference(page, a, b, box) {
  return page.evaluate(
    async ([pa, pb, crop]) => {
      const load = async (b64) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const r = crop ?? [0, 0, img.width, img.height];
        return ctx.getImageData(r[0], r[1], r[2], r[3]).data;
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
    [a.toString("base64"), b.toString("base64"), box ?? null],
  );
}

const server = await createServer({ root: appRoot, configFile: join(appRoot, "vite.config.ts"), logLevel: "warn", server: { port: 5183, strictPort: false, host: "127.0.0.1" } });
await server.listen();
const base = server.resolvedUrls.local[0];

try {
  if (!args.has("no-software")) {
    const browser = await chromium.launch({ headless: true, args: SOFTWARE_ARGS });
    const { context, page } = await open(browser, "software");
    if (set === "depth") {
      for (const depth of ["reversed", "standard"]) await photo(page, base, "software", "risk-high", `&depth=${depth}`);
    }
    if (set === "risk") {
      const start = await photo(page, base, "software", "risk-start");
      report.browsers.software = start.said.info;
      await photo(page, base, "software", "risk-climb");
      // Floating origin: the same view on the first runway and on the second, 60 km away, must be the same picture.
      const near = await photo(page, base, "software", "risk-far", "&x=100&plain=1");
      const far = await photo(page, base, "software", "risk-far", "&x=60100&plain=1");
      report.comparisons.push({ what: "x = 100 m against x = 60100 m, same view, plain ground", ...(await difference(page, near.png, far.png)) });
      // One millimetre at a time, 60 km out: the picture must change smoothly, and the aircraft not at all.
      const steps = [];
      for (const dx of [0, 0.001, 0.002, 0.003, 0.004]) steps.push(await photo(page, base, "software", "risk-far", `&x=60100&dx=${dx}`));
      for (let i = 1; i < steps.length; i++) report.comparisons.push({ what: `x = 60100 m, ${i - 1} mm against ${i} mm, whole frame`, ...(await difference(page, steps[i - 1].png, steps[i].png)) });
      // Depth buffer: reversed floating point against the ordinary one, from 2 m and from 12 km.
      for (const depth of ["reversed", "standard"]) {
        await photo(page, base, "software", "risk-low", `&depth=${depth}`);
        await photo(page, base, "software", "risk-high", `&depth=${depth}`);
        await photo(page, base, "software", "risk-horizon", `&depth=${depth}`);
      }
      // Determinism: the same photo twice.
      const again = await photo(page, base, "software", "risk-climb", "", "risk-climb-again");
      const first = report.shots.find((s) => s.browser === "software" && s.name === "risk-climb");
      report.comparisons.push({ what: "risk-climb twice, software", identicalBytes: first !== undefined && Buffer.compare(again.png, (await import("node:fs")).readFileSync(join(repoRoot, first.file))) === 0 });
    }
    await context.close();
    await browser.close();
  }

  if (!args.has("no-gpu")) {
    let browser = await chromium.launch({ headless: true, channel: "chromium", args: GPU_ARGS });
    let { context, page } = await open(browser, "gpu");
    let start = await photo(page, base, "gpu", "risk-start");
    if (/swiftshader|llvmpipe|basic render/i.test(start.said.info?.renderer ?? "")) {
      // Headless did not get the GPU: a visible window does.
      await context.close();
      await browser.close();
      browser = await chromium.launch({ headless: false, args: GPU_ARGS });
      ({ context, page } = await open(browser, "gpu"));
      start = await photo(page, base, "gpu", "risk-start", "", "risk-start-window");
    }
    report.browsers.gpu = start.said.info;
    if (set === "risk") {
      for (const depth of ["reversed", "standard"]) {
        await photo(page, base, "gpu", "risk-low", `&depth=${depth}`);
        await photo(page, base, "gpu", "risk-high", `&depth=${depth}`);
        await photo(page, base, "gpu", "risk-horizon", `&depth=${depth}`);
      }
      // The real loop: the scripted flight of gate 1, flown inside the page in real time.
      await page.goto(`${base}flight.html?script=gate1`, { waitUntil: "load" });
      await page.waitForFunction(() => window.__flight3d?.t30 !== undefined, null, { timeout: 90000 });
      await page.screenshot({ path: join(outDir, "gpu-loop-30s.png") });
      await page.waitForFunction(() => window.__flight3d?.t60 !== undefined, null, { timeout: 90000 });
      await page.screenshot({ path: join(outDir, "gpu-loop-60s.png") });
      await page.waitForFunction(() => window.__flight3d?.t120 !== undefined, null, { timeout: 120000 });
      await page.screenshot({ path: join(outDir, "gpu-loop-120s.png") });
      const said = await page.evaluate(() => window.__flight3d);
      report.flights.push({ script: "gate1", renderer: said.info?.renderer, t60: said.t60, t120: said.t120, lastFrame: said.frame });
    }
    await context.close();
    await browser.close();
  }
} finally {
  await server.close();
  report.finished = new Date().toISOString();
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n");
}

process.stdout.write(JSON.stringify({ browsers: report.browsers, comparisons: report.comparisons, flights: report.flights, console: report.console, shots: report.shots.length }, null, 2) + "\n");
process.exitCode = report.console.length ? 1 : 0;

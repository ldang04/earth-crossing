// Usage: node scripts/views.mjs <views.json> <outDir> [siteUrl]
// Photographs each view from an exact world position, so two versions of the generator can be compared pixel for pixel.
// views.json: [{ "name", "place", "eye": [x, height, z], "look": [x, height, z], "fov"?, "mode"? }]. Metres from the
// searched address, +x east, +z south, heights above the ground there. A place given twice is loaded once.
// Instead of eye and look, "street": h stands a step behind the arrival point at eye height and looks at the address,
// h metres up. The report records where each camera ended up, so two runs can be checked for identical cameras.
// "place" is an alias looked up in places.local.json next to views.json, so addresses stay out of shared files; a
// "query" may be given instead. "mode" is final (default), shaded (no colour, same light) or silhouette.
// The report counts evidence over the four chunks that meet at the address, a fixed 2 km square, so tallies do not
// depend on where streaming happened to be.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";

const [file, out, site = "http://localhost:5173/"] = process.argv.slice(2);
const views = JSON.parse(readFileSync(file, "utf8"));
const aliases = join(dirname(file), "places.local.json");
const places = existsSync(aliases) ? JSON.parse(readFileSync(aliases, "utf8")) : {};
const generator = Number(/GENERATOR_VERSION = (\d+)/.exec(readFileSync(new URL("../../../packages/scenes/src/chunkBuild.ts", import.meta.url), "utf8"))?.[1]);
mkdirSync(out, { recursive: true });
const byPlace = new Map();
for (const v of views) {
  const query = v.query ?? places[v.place];
  if (!query) throw new Error(`No query for place "${v.place}". Add it to ${aliases}.`);
  byPlace.set(query, [...(byPlace.get(query) ?? []), v]);
}
/** Eye height, a step back from where visitors arrive, facing the searched spot. Arrival is always on open ground. */
function streetView(v, [sx, sz]) {
  const d = Math.hypot(sx, sz);
  const [ux, uz] = d > 1 ? [sx / d, sz / d] : [0, 1];
  const back = v.back ?? 6;
  return { ...v, eye: [sx + ux * back, 1.7, sz + uz * back], look: [0, v.street, 0], fov: v.fov ?? 60 };
}
const report = [];
const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const [query, shots] of byPlace) {
  const place = shots[0].place ?? query;
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  page.on("console", (m) => m.type() === "error" && console.log(m.text().slice(0, 600)));
  try {
    await page.goto(site);
    await page.getByRole("combobox").fill(query);
    const first = page.locator(".matches button").first();
    await first.waitFor({ timeout: 25000 });
    const from = Date.now();
    await first.click();
    await page.waitForFunction(() => window.__game?.ready, null, { timeout: 90000 });
    const ready = Date.now() - from;
    await page.waitForFunction(() => {
      const s = window.__game?.streamer;
      if (!s) return false;
      for (let x = -1; x <= 0; x++) for (let z = -1; z <= 0; z++) if (![...s.chunks.values()].some((c) => c.cx === x && c.cz === z)) return false;
      return s.chunks.size >= 9;
    }, null, { timeout: 120000 });
    const spawn = await page.evaluate(() => [window.__game.state.x, window.__game.state.z]);
    const cameras = {};
    await page.addStyleTag({ content: ".hud, .markers, .play > :not(:has(canvas)):not(canvas) { visibility: hidden !important }" });
    for (const shot of shots) {
      const v = shot.street ? streetView(shot, spawn) : shot;
      cameras[v.name] = { eye: v.eye.map((n) => +n.toFixed(2)), look: v.look.map((n) => +n.toFixed(2)) };
      await page.evaluate((view) => {
        const g = window.__game;
        const w = g.streamer.collision;
        const at = ([x, h, z]) => [x, w.height(x, z) + h, z];
        const eye = at(view.eye);
        const look = at(view.look);
        g.arrival = null;
        g.doll.root.visible = false;
        for (const s of [g.state, g.prev]) Object.assign(s, { x: view.look[0], z: view.look[2], vx: 0, vz: 0 });
        g.rig.update = (_, camera) => {
          g.doll.root.visible = false;
          g.rig.focus.set(...look);
          camera.position.set(...eye);
          camera.lookAt(...look);
          camera.fov = view.fov ?? 45;
          camera.updateProjectionMatrix();
        };
        g.__draw ??= g.diorama.update.bind(g.diorama);
        g.diorama.update = (dt, focus, camera, _reach, _high) => g.__draw(dt, focus, camera, 120, false, 12000);
        window.__mode?.(view.mode ?? "final");
      }, v);
      await page.waitForTimeout(2500);
      await page.screenshot({ path: `${out}/${v.name}.png` });
    }
    const info = await page.evaluate(() => {
      const s = window.__game.streamer;
      const near = [...s.chunks.values()].filter((c) => c.cx >= -1 && c.cx <= 0 && c.cz >= -1 && c.cz <= 0);
      const tally = {};
      const evidence = {};
      let buildings = 0;
      for (const c of near) {
        buildings += c.buildingCount;
        for (const [k, p] of Object.entries(c.placements)) tally[k] = (tally[k] ?? 0) + p.data.length / 12;
        for (const [field, counts] of Object.entries(c.evidence ?? {})) for (const [basis, n] of Object.entries(counts)) {
          evidence[field] ??= {};
          evidence[field][basis] = (evidence[field][basis] ?? 0) + n;
        }
      }
      return { origin: [s.origin.lat, s.origin.lon], pins: { template: !!s.pins.template, footprints: !!s.pins.footprints, enrich: s.pins.enrich ?? null, study: s.pins.study ?? null }, frameMs: +window.__game.frameMs.toFixed(1), chunks: near.length, buildings, tally, evidence };
    });
    report.push({ place, generator, ready, spawn: spawn.map((n) => +n.toFixed(2)), cameras, ...info });
    console.log(place, "| ready", ready, "ms | frame", info.frameMs, "ms | buildings", info.buildings);
  } catch (e) {
    console.log(place, "FAILED", String(e).slice(0, 300));
  }
  await page.close();
}
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
await browser.close();

// Usage: node scripts/cost.mjs <place> [on|off] [siteUrl]
// Time to first walk, triangles by kind and frame time at a place, with and without the added footprints. "place" is
// an alias in fixtures/places.local.json (or a query); only the alias is printed.
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
const [place, off = "on", site = "http://localhost:5173/"] = process.argv.slice(2);
const aliases = new URL("./fixtures/places.local.json", import.meta.url);
const q = (existsSync(aliases) ? JSON.parse(readFileSync(aliases, "utf8")) : {})[place] ?? place;
const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"] });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
if (off === "off") await page.route("**/api/footprints/**", (r) => r.fulfill({ status: 204 }));
await page.goto(site);
await page.getByRole("combobox").fill(q);
await page.locator(".matches button").first().click({ timeout: 25000 });
const t0 = Date.now();
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 90000 });
const ready = Date.now() - t0;
await page.waitForFunction(() => window.__game.streamer.chunks.size >= 9, null, { timeout: 90000 });
const all = Date.now() - t0;
await page.waitForTimeout(4000);
console.log(place, off, JSON.stringify({ ready, all }), JSON.stringify(await page.evaluate(async () => {
  const g = window.__game, D = g.diorama, gl = g.gl;
  const tri = (m) => Math.round((m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3 * (m.geometry.instanceCount !== undefined && Number.isFinite(m.geometry.instanceCount) ? m.geometry.instanceCount : 1));
  const out = { ms: +g.frameMs.toFixed(1), kinds: {}, wall: 0, street: 0, water: 0, low: {} };
  for (const [k, p] of D.pools) out.kinds[k] = tri(p.mesh);
  for (const v of D.views.values()) for (const m of v.group.children) {
    if (m.material === D.wall) out.wall += tri(m); else if (m.material === D.street) out.street += tri(m); else if (m.material === D.water) out.water += tri(m);
    else for (const [k, mat] of D.speckMaterial) if (mat === m.material) out.low[k] = (out.low[k] ?? 0) + tri(m);
  }
  gl.info.autoReset = false; gl.info.reset();
  const FRAMES = 300, gaps = [];
  let last = performance.now();
  await new Promise((r) => { const f = (t) => { gaps.push(t - last); last = t; gaps.length === FRAMES ? r() : requestAnimationFrame(f); }; requestAnimationFrame(f); });
  const sorted = [...gaps.slice(10)].sort((a, b) => a - b), at = (p) => +sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))].toFixed(2);
  out.p50 = at(0.5); out.p95 = at(0.95); out.fps = +(1000 / (sorted.reduce((a, b) => a + b, 0) / sorted.length)).toFixed(1);
  out.calls = Math.round(gl.info.render.calls / FRAMES); out.trisPerFrame = Math.round(gl.info.render.triangles / FRAMES);
  out.kinds = Object.fromEntries(Object.entries(out.kinds).filter(([, v]) => v > 20000));
  return out;
})));
await browser.close();

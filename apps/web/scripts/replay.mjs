// Usage: node scripts/replay.mjs <outDir> [siteUrl] ["query" ...]
// Does everyone in a room stand in the same street? A host opens a room on a clean connection; friends then join it
// through broken ones, and one comes late. Every chunk two people both finished is compared bit for bit: placements,
// walls, doors, trunks and posts, ground, and drawn geometry. Chunks only one of them has are counted, not compared.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const [out, site = "http://localhost:5173/", ...asked] = process.argv.slice(2);
const queries = asked.length ? asked : ["Mariscal Sucre, Quito", "Alfama, Lisbon"];
mkdirSync(out, { recursive: true });

const MAP = /openfreemap\.org\/planet\/.+\.pbf/;
const DEM = /elevation-tiles-prod/;
const EXTRA = /\/api\/footprints\//;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Each fault gets the request's own count, so "the first two tries fail" means exactly that. */
const first = (n, act) => (route, tries) => (tries <= n ? act(route) : route.continue());
const slow = (ms) => async (route) => { await wait(ms * (0.3 + Math.random())); await route.continue(); };
const FAULTS = {
  "slow everything": [[/openfreemap|elevation-tiles|api\/footprints/, slow(2500)]],
  "map tiles fail then recover": [[MAP, first(3, (r) => r.abort())]],
  "map tiles answer 503 then recover": [[MAP, first(2, (r) => r.fulfill({ status: 503 }))]],
  "map tiles come back empty once": [[MAP, first(1, (r) => r.fulfill({ status: 200, body: "" }))]],
  "terrain fails then recovers": [[DEM, first(3, (r) => r.abort())]],
  "terrain arrives last": [[DEM, slow(4000)]],
  "extra footprints fail then recover": [[EXTRA, first(3, (r) => r.abort())]],
  "late, clean": [],
};

const digest = (page) => page.evaluate(async () => {
  const hex = async (parts) => {
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  const out = {};
  for (const [key, c] of window.__game.streamer.chunks) {
    const kinds = {};
    for (const k of Object.keys(c.placements).sort()) kinds[k] = `${c.placements[k].data.length / 12}:${await hex([c.placements[k].data])}`;
    out[key] = {
      placements: kinds,
      walls: await hex(c.buildings.flatMap((b) => [b.ring, new Float32Array([b.height, b.top, b.id])])),
      doors: await hex([c.doors]), posts: await hex([c.circles]), ground: await hex([c.heights]), bridges: await hex([c.bridges]),
      drawn: await hex([c.buildingMesh.positions, c.roadMesh.positions, c.waterMesh.positions]),
      n: Object.values(c.placements).reduce((s, p) => s + p.data.length / 12, 0),
    };
  }
  return out;
});
const settled = (page) => page.waitForFunction(() => window.__game?.ready && window.__game.streamer.chunks.size >= 9, null, { timeout: 180000 });

const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const report = [];
let bad = 0;
for (const query of queries) {
  const host = await (await browser.newContext({ viewport: { width: 640, height: 400 } })).newPage();
  await host.goto(site);
  await host.getByRole("combobox").fill(query);
  await host.locator(".matches button").first().click({ timeout: 25000 });
  await settled(host);
  const code = await host.getByTestId("code").innerText();
  const truth = await digest(host);
  for (const [name, rules] of Object.entries(FAULTS)) {
    // Four to a room, so each friend leaves before the next arrives.
    const context = await browser.newContext({ viewport: { width: 640, height: 400 } });
    const tries = new Map();
    let faults = 0;
    for (const [pattern, act] of rules) await context.route(pattern, (route) => {
      const url = route.request().url();
      tries.set(url, (tries.get(url) ?? 0) + 1);
      faults++;
      return Promise.resolve(act(route, tries.get(url))).catch(() => {});
    });
    const page = await context.newPage();
    const from = Date.now();
    const row = { query, fault: name, compared: 0, onlyOne: 0, objects: 0, differ: [] };
    try {
      await page.goto(`${site}#join=${code}`);
      await page.getByRole("button", { name: "Join them" }).click();
      await page.waitForFunction(() => window.__game?.ready, null, { timeout: 180000 });
      row.walkMs = Date.now() - from;
      await settled(page);
      const mine = await digest(page);
      row.requestsTouched = faults;
      for (const key of new Set([...Object.keys(truth), ...Object.keys(mine)])) {
        const [a, b] = [truth[key], mine[key]];
        if (!a || !b) { row.onlyOne++; continue; }
        row.compared++;
        row.objects += a.n;
        for (const part of Object.keys(a)) if (JSON.stringify(a[part]) !== JSON.stringify(b[part])) row.differ.push(`${key} ${part}`);
      }
    } catch (e) {
      row.differ.push(`did not finish: ${String(e).slice(0, 160)}`);
    }
    if (row.differ.length || !row.compared || (rules.length && !faults)) bad++;
    report.push(row);
    console.log(`${row.differ.length ? "DIFFERS" : row.compared ? "same   " : "NOTHING COMPARED"} | ${query} | ${name} | ${row.compared} chunks, ${row.objects} objects | ${faults} requests touched | walking after ${row.walkMs} ms${row.differ.length ? ` | ${row.differ.slice(0, 6).join("; ")}` : ""}`);
    if (await page.locator(".play").count()) await page.evaluate(() => window.__game?.room?.leave?.()).catch(() => {});
    await context.close();
  }
  // Nothing the host is standing in may have moved while friends came and went.
  const after = await digest(host);
  if (JSON.stringify(after) !== JSON.stringify(truth)) { bad++; console.log(`DIFFERS | ${query} | the host's own street changed during the visit`); }
  await host.context().close();
}
writeFileSync(`${out}/replay.json`, JSON.stringify(report, null, 1));
await browser.close();
console.log(bad ? `${bad} runs disagreed or proved nothing` : "every shared chunk is identical for everyone");
process.exit(bad ? 1 : 0);

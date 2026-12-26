// Opens a real world and prints what the generator decided near the arrival point: each building's record with the
// source, basis and confidence of every attribute, the design drawn from it, and the boundary pieces and gates.
// Usage: npx tsx scripts/inspect.mts "<search>" [radius metres = 40]
import { chromium } from "@playwright/test";
import { pinFootprints, pinTileTemplate } from "@somewhere/scenes";
import { collectChunk } from "../../../packages/scenes/src/context.ts";

const [q, r = "40"] = process.argv.slice(2);
const radius = Number(r);
const browser = await chromium.launch({ channel: "chromium" });
const page = await browser.newPage();
await page.goto("http://localhost:5173/");
await page.getByRole("combobox").fill(q);
await page.locator(".matches button").first().click({ timeout: 25000 });
await page.waitForFunction(() => (window as any).__game?.streamer?.pins, null, { timeout: 120000 });
const live = await page.evaluate(() => {
  const s = (window as any).__game.streamer;
  return { origin: s.origin, pins: s.pins };
});
await browser.close();
pinTileTemplate(live.pins.template);
pinFootprints(live.pins.footprints && `http://localhost:8787/api/footprints/${live.pins.footprints}`, live.pins.enrich, live.pins.study ?? null);

const ctx = await collectChunk(0, 0, live.origin);
const near = (x: number, z: number) => Math.hypot(x, z) <= radius;
const fact = (f: any) => (f ? `${typeof f.value === "number" ? +f.value.toFixed(2) : f.value} (${f.basis} ${f.confidence} ${f.source})${f.note ? ` [${f.note}]` : ""}` : "-");
for (const b of ctx.buildings) {
  const { minX, maxX, minZ, maxZ } = b.footprint;
  if (!b.owned || !near((minX + maxX) / 2, (minZ + maxZ) / 2)) continue;
  const d = b.design;
  console.log(`#${b.id} at ${((minX + maxX) / 2).toFixed(1)},${((minZ + maxZ) / 2).toFixed(1)} area ${b.area.toFixed(0)} m²${b.added ? " (detector)" : ""}`);
  console.log(`   drawn: ${d.floors} floors, eaves ${d.eaves.toFixed(1)} m, roof ${d.roof.form}${d.roof.recorded ? " (recorded)" : ""} rise ${d.roof.rise.toFixed(1)}`);
  for (const [k, f] of Object.entries(b.record)) console.log(`   ${k.padEnd(14)} ${fact(f)}`);
}
for (const p of ctx.boundaries.pieces) {
  const mx = (p.a.x + p.b.x) / 2, mz = (p.a.z + p.b.z) / 2;
  if (p.owned && near(mx, mz)) console.log(`${p.cls} ${Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z).toFixed(1)} m at ${mx.toFixed(1)},${mz.toFixed(1)} height ${p.height} (${p.heightBasis}) ${p.material ?? ""}`);
}
for (const g of ctx.boundaries.gates) if (g.owned && near(g.x, g.z)) console.log(`gate ${g.cls} ${g.width.toFixed(1)} m at ${g.x.toFixed(1)},${g.z.toFixed(1)} (${g.basis})`);

// Opens a real world, rebuilds its nine chunks the way the room server does, and checks the added buildings
// by sampling points: against roads, against every other building (also across chunk seams), and against the client.
import { createHash } from "node:crypto";
import { chromium } from "@playwright/test";
import { buildCollision, pinFootprints, pinTileTemplate } from "@somewhere/scenes";
import { collectChunk } from "../../../packages/scenes/src/context.ts";

const inside = (x: number, z: number, r: ArrayLike<number>) => {
  let odd = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) odd = !odd;
  return odd;
};
const digest = (c: any) => createHash("sha1").update(JSON.stringify([c.buildings.map((b: any) => [b.id, b.top, b.height, [...b.ring]]), [...c.circles], [...c.doors]])).digest("hex").slice(0, 12);

const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const q of process.argv.slice(2)) {
  const page = await browser.newPage();
  await page.goto("http://localhost:5173/");
  await page.getByRole("combobox").fill(q);
  await page.locator(".matches button").first().click({ timeout: 25000 });
  await page.waitForFunction(() => (window as any).__game?.ready && (window as any).__game.streamer.chunks.size >= 9, null, { timeout: 120000 });
  const live = await page.evaluate(() => {
    const s = (window as any).__game.streamer;
    return { origin: s.origin, pins: s.pins, chunks: [...s.chunks.values()].map((c: any) => ({ cx: c.cx, cz: c.cz, added: c.supplement.added, rejected: c.supplement.rejected, buildings: c.buildings.map((b: any) => ({ id: b.id, top: b.top, height: b.height, ring: [...b.ring] })), circles: [...c.circles], doors: [...c.doors] })) };
  });
  pinTileTemplate(live.pins.template);
  pinFootprints(live.pins.footprints && `http://localhost:8787/api/footprints/${live.pins.footprints}`, live.pins.enrich, live.pins.study ?? null);
  let same = 0, drift = 0;
  const gaps: string[] = [];
  const all: any[] = [];
  const roads: any[] = [];
  const rejected: Record<string, number> = {};
  for (const c of live.chunks) {
    const mine: any = await buildCollision(c.cx, c.cz, live.origin);
    if (digest(mine) === digest(c)) same++;
    // Different JS engines may round the last digit differently, so also report the largest real difference.
    for (const key of ["circles", "doors"] as const) {
      if (mine[key].length !== c[key].length) gaps.push(`${key} ${c.cx},${c.cz}: ${mine[key].length} vs ${c[key].length}`);
      else for (let i = 0; i < c[key].length; i++) drift = Math.max(drift, Math.abs(mine[key][i] - c[key][i]));
    }
    if (mine.buildings.length !== c.buildings.length) gaps.push(`buildings ${c.cx},${c.cz}: ${mine.buildings.length} vs ${c.buildings.length}`);
    else mine.buildings.forEach((b: any, i: number) => {
      const o = c.buildings[i];
      if (b.id !== o.id || b.ring.length !== o.ring.length) gaps.push(`building ${b.id} vs ${o.id}`);
      else { b.ring.forEach((v: number, k: number) => { drift = Math.max(drift, Math.abs(v - o.ring[k])); }); drift = Math.max(drift, Math.abs(b.top - o.top)); }
    });
    const ctx = await collectChunk(c.cx, c.cz, live.origin);
    for (const b of ctx.buildings) if (b.owned && b.minHeight < 2.2) all.push({ ...b.footprint, added: b.added, area: b.area, chunk: `${c.cx},${c.cz}`, h: b.height });
    for (const r of ctx.roads) roads.push(r);
    for (const [k, v] of Object.entries(c.rejected)) rejected[k] = (rejected[k] ?? 0) + (v as number);
  }
  const cells = new Map<string, any[]>();
  const put = (o: any, x0: number, x1: number, z0: number, z1: number) => { for (let i = Math.floor(x0 / 50); i <= Math.floor(x1 / 50); i++) for (let j = Math.floor(z0 / 50); j <= Math.floor(z1 / 50); j++) { const k = `${i},${j}`; cells.get(k)?.push(o) ?? cells.set(k, [o]); } };
  for (const b of all) put(b, b.minX, b.maxX, b.minZ, b.maxZ);
  const segs = new Map<string, any[]>();
  for (const r of roads) for (let i = 1; i < r.line.length; i++) {
    const a = r.line[i - 1], b = r.line[i], h = r.half;
    const s = { ax: a.x, az: a.z, dx: b.x - a.x, dz: b.z - a.z, h, l2: (b.x - a.x) ** 2 + (b.z - a.z) ** 2 || 1 };
    for (let x = Math.floor((Math.min(a.x, b.x) - h) / 50); x <= Math.floor((Math.max(a.x, b.x) + h) / 50); x++) for (let z = Math.floor((Math.min(a.z, b.z) - h) / 50); z <= Math.floor((Math.max(a.z, b.z) + h) / 50); z++) { const k = `${x},${z}`; segs.get(k)?.push(s) ?? segs.set(k, [s]); }
  }
  const odd: any[] = [];
  let onRoad = 0, onOther = 0, seam = 0, worst = 0;
  const added = all.filter((b) => b.added);
  for (const b of added) {
    let n = 0, road = 0, other = 0, cross = false;
    for (let x = b.minX; x <= b.maxX; x += 0.4) for (let z = b.minZ; z <= b.maxZ; z += 0.4) {
      if (!inside(x, z, b.ring)) continue;
      n++;
      const k = `${Math.floor(x / 50)},${Math.floor(z / 50)}`;
      if (segs.get(k)?.some((s) => { const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2)); return Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t) < s.h; })) road++;
      const hit = cells.get(k)?.find((o) => o !== b && x > o.minX && x < o.maxX && z > o.minZ && z < o.maxZ && inside(x, z, o.ring));
      if (hit) { other++; if (hit.chunk !== b.chunk) cross = true; }
    }
    if (road) onRoad++;
    if (other) { onOther++; if (cross) seam++; worst = Math.max(worst, other / n); if (odd.length < 4) odd.push([b.chunk, +(other * 0.16).toFixed(2), +b.area.toFixed(0)]); }
  }
  const heights = added.map((b) => b.h).sort((a, b) => a - b);
  console.log(q, JSON.stringify({ mapped: all.length - added.length, added: added.length, rejected, identical: `${same}/${live.chunks.length}`, largestDifference: drift, gaps: gaps.slice(0, 6), onRoad, onOther, acrossSeams: seam, odd, worstShare: +worst.toFixed(3), heights: [0.1, 0.5, 0.9].map((p) => heights[Math.floor(heights.length * p)]) }));
  await page.close();
}
await browser.close();

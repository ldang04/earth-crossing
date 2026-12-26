// Usage: npx tsx scripts/doors.mts <alias>... (aliases from scripts/fixtures/places.local.json)
// Rebuilds a real place's collision exactly as the room server does, then walks out of every front door within
// 400 m of the address: a doll of the real radius, on a 20 cm grid. A door is shut in when no route reaches a street
// or open ground 40 m away. Prints aliases and metres only, never the searched address.
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { buildCollision, pinFootprints, pinTileTemplate } from "@somewhere/scenes";
import { collectChunk } from "../../../packages/scenes/src/context.ts";
import { PLAYER_RADIUS } from "@somewhere/shared";

const CELL = 0.2;
const NEAR = 400;
const ESCAPE = 40;
const STREET = 3;
const HALF = NEAR + ESCAPE + 4;
const N = Math.ceil((HALF * 2) / CELL);

const places = JSON.parse(readFileSync(new URL("./fixtures/places.local.json", import.meta.url), "utf8"));
const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const site = process.env.SITE ?? "http://localhost:5173/";
const api = process.env.API ?? "http://localhost:8787";

const segDist = (x: number, z: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
const inside = (x: number, z: number, r: ArrayLike<number>) => {
  let odd = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) odd = !odd;
  return odd;
};

for (const alias of process.argv.slice(2)) {
  const query = places[alias];
  if (!query) throw new Error(`no place "${alias}"`);
  const page = await browser.newPage();
  await page.goto(site);
  await page.getByRole("combobox").fill(query);
  await page.locator(".matches button").first().click({ timeout: 25000 });
  await page.waitForFunction(() => (window as any).__game?.ready, null, { timeout: 120000 });
  const live = await page.evaluate(() => ({ origin: (window as any).__game.streamer.origin, pins: (window as any).__game.streamer.pins }));
  pinTileTemplate(live.pins.template);
  pinFootprints(live.pins.footprints && `${api}/api/footprints/${live.pins.footprints}`, live.pins.enrich, live.pins.study ?? null);

  // 1 a building, 2 a wall or fence (boundary pieces are thin boxes), 3 street furniture.
  const blocked = new Uint8Array(N * N);
  const street = new Uint8Array(N * N);
  const cell = (v: number) => Math.floor((v + HALF) / CELL);
  const doors: Array<[number, number]> = [];
  for (const [cx, cz] of [[-1, -1], [-1, 0], [0, -1], [0, 0]]) {
    const c = await buildCollision(cx, cz, live.origin);
    for (const b of c.buildings) {
      if (b.maxX < -HALF || b.minX > HALF || b.maxZ < -HALF || b.minZ > HALF) continue;
      const r = b.ring;
      let area = 0, around = 0;
      for (let a = 0, p = r.length - 2; a < r.length; p = a, a += 2) {
        area += r[p] * r[a + 1] - r[a] * r[p + 1];
        around += Math.hypot(r[a] - r[p], r[a + 1] - r[p + 1]);
      }
      const mark = Math.abs(area) / 2 / (around / 2) < 0.6 ? 2 : 1;
      for (let i = Math.max(0, cell(b.minX - PLAYER_RADIUS)); i <= Math.min(N - 1, cell(b.maxX + PLAYER_RADIUS)); i++) {
        for (let k = Math.max(0, cell(b.minZ - PLAYER_RADIUS)); k <= Math.min(N - 1, cell(b.maxZ + PLAYER_RADIUS)); k++) {
          const x = (i + 0.5) * CELL - HALF, z = (k + 0.5) * CELL - HALF;
          let hit = inside(x, z, r);
          for (let a = 0, p = r.length - 2; !hit && a < r.length; p = a, a += 2) hit = segDist(x, z, r[p], r[p + 1], r[a], r[a + 1]) < PLAYER_RADIUS;
          if (hit && blocked[k * N + i] !== 1) blocked[k * N + i] = mark;
        }
      }
    }
    for (let j = 0; j + 2 < c.circles.length; j += 3) {
      const [x0, z0, rr] = [c.circles[j], c.circles[j + 1], c.circles[j + 2] + PLAYER_RADIUS];
      for (let i = Math.max(0, cell(x0 - rr)); i <= Math.min(N - 1, cell(x0 + rr)); i++)
        for (let k = Math.max(0, cell(z0 - rr)); k <= Math.min(N - 1, cell(z0 + rr)); k++)
          if (Math.hypot((i + 0.5) * CELL - HALF - x0, (k + 0.5) * CELL - HALF - z0) < rr && !blocked[k * N + i]) blocked[k * N + i] = 3;
    }
    for (const s of c.roads) {
      for (let i = Math.max(0, cell(s.x - STREET)); i <= Math.min(N - 1, cell(s.x + STREET)); i++)
        for (let k = Math.max(0, cell(s.z - STREET)); k <= Math.min(N - 1, cell(s.z + STREET)); k++)
          if (Math.hypot((i + 0.5) * CELL - HALF - s.x, (k + 0.5) * CELL - HALF - s.z) < STREET) street[k * N + i] = 1;
    }
    for (let j = 0; j + 1 < c.doors.length; j += 2) if (Math.hypot(c.doors[j], c.doors[j + 1]) < NEAR) doors.push([c.doors[j], c.doors[j + 1]]);
  }

  const seen = new Int32Array(N * N);
  const queue = new Int32Array(N * N);
  const shut: Array<[number, number]> = [];
  let stuck = 0, byWalls = 0, byThings = 0;
  let stamp = 0;
  const escapes = (dx: number, dz: number, walls: boolean, things = true) => {
    stamp++;
    const stop = (c: number) => blocked[c] === 1 || (walls && blocked[c] === 2) || (things && blocked[c] === 3);
    let start = -1;
    for (let r = 0; start < 0 && r <= 3; r++)
      for (let i = cell(dx) - r; start < 0 && i <= cell(dx) + r; i++)
        for (let k = cell(dz) - r; start < 0 && k <= cell(dz) + r; k++) if (!stop(k * N + i)) start = k * N + i;
    if (start < 0) return null;
    let head = 0, tail = 0, out = false;
    queue[tail++] = start;
    seen[start] = stamp;
    while (head < tail && !out) {
      const at = queue[head++];
      const i = at % N, k = (at / N) | 0;
      if (street[at] || Math.hypot((i + 0.5) * CELL - HALF - dx, (k + 0.5) * CELL - HALF - dz) > ESCAPE) out = true;
      for (const next of [at - 1, at + 1, at - N, at + N]) {
        if (next < 0 || next >= N * N || seen[next] === stamp || stop(next)) continue;
        seen[next] = stamp;
        queue[tail++] = next;
      }
    }
    return out;
  };
  for (const [dx, dz] of doors) {
    const out = escapes(dx, dz, true);
    if (out === null) stuck++;
    else if (!out) {
      shut.push([Math.round(dx), Math.round(dz)]);
      if (escapes(dx, dz, false)) byWalls++;
      if (escapes(dx, dz, true, false)) byThings++;
    }
  }
  if (process.env.DETAIL) {
    for (const [cx, cz] of [[-1, -1], [-1, 0], [0, -1], [0, 0]]) {
      const ctx = await collectChunk(cx, cz, live.origin);
      for (const b of ctx.buildings) {
        if (!b.owned || b.minHeight >= 2.2) continue;
        const f = ctx.frontOf(b);
        if (!f.door || !shut.some(([x, z]) => Math.abs(x - f.door!.x) < 1 && Math.abs(z - f.door!.z) < 1)) continue;
        const gates = ctx.boundaries.gates.filter((g) => Math.hypot(g.x - f.door!.x, g.z - f.door!.z) < 20).map((g) => `${g.why}@${Math.hypot(g.x - f.door!.x, g.z - f.door!.z).toFixed(0)}`);
        const near = ctx.roadIndex.edgeDistance(f.door.x, f.door.z, 60, true);
        const road = near.seg ? { cls: near.seg.cls, d: near.d } : null;
        console.log(" ", JSON.stringify({ at: [Math.round(b.cx), Math.round(b.cz)], area: Math.round(b.area), sides: f.walls.map((w) => w.side[0] + (w.access ? "+" : "")).join(""), gates, added: b.added, road: road ? [road.cls, +road.d.toFixed(1)] : null }));
      }
    }
  }
  console.log(alias, JSON.stringify({ doors: doors.length, shutIn: shut.length, byWalls, byThings, noRoomAtDoor: stuck, examples: shut.slice(0, 6) }));
  await page.close();
}
await browser.close();

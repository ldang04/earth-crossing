// What the room knows around each extracted place besides heights: its streets, its water, and each building's
// recorded class, gathered with the room's own chunk code so the evaluation judges the rule the room runs.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { ATTRIBUTES, collectChunk, discoverTileTemplate, pinFootprints, pinTileTemplate, type FootprintTile, type LocalStreet } from "@somewhere/scenes";
import { CHUNK_SIZE, createOrigin, type WaterCollider } from "@somewhere/shared";
import { currentTile } from "../footprints.ts";
import type { Stats } from "./heights.ts";

export type Around = { alias: string; streets: LocalStreet[]; waters: Array<{ rings: number[][]; minX: number; maxX: number; minZ: number; maxZ: number }>; cls: Record<string, string> };

export const toColliders = (a: Around): WaterCollider[] => a.waters.map((w) => ({ ...w, rings: w.rings.map((r) => Float32Array.from(r)) }));

export async function gather(stats: Stats, query: string, geocode: (q: string) => Promise<{ lat: number; lon: number }>, root: string) {
  const { lat, lon } = await geocode(query);
  const origin = createOrigin(lat, lon, "");
  pinTileTemplate(await discoverTileTemplate());
  pinFootprints(null);
  const xs = stats.buildings.map((b) => b.x);
  const zs = stats.buildings.map((b) => b.z);
  const from = (v: number[]) => Math.floor(Math.min(...v) / CHUNK_SIZE);
  const to = (v: number[]) => Math.floor(Math.max(...v) / CHUNK_SIZE);
  const streets = new Map<string, LocalStreet>();
  const waters = new Map<string, Around["waters"][number]>();
  for (let cx = from(xs); cx <= to(xs); cx++) {
    for (let cz = from(zs); cz <= to(zs); cz++) {
      const ctx = await collectChunk(cx, cz, origin);
      // Neighbouring chunks share tiles, so the same tile line arrives once per chunk and is kept once.
      for (const r of ctx.roads) streets.set(r.line.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`).join(";") + r.cls, { line: r.line, cls: r.cls, foot: r.foot, rail: r.rail });
      for (const w of ctx.waterColliders) {
        const rings = w.rings.map((r) => [...r].map((v) => Math.round(v * 100) / 100));
        waters.set(JSON.stringify(rings[0].slice(0, 8)) + rings[0].length, { rings, minX: w.minX, maxX: w.maxX, minZ: w.minZ, maxZ: w.maxZ });
      }
    }
  }
  const tiles = new Set(stats.buildings.flatMap((b) => b.tiles.map(([x, y]) => `${x}-${y}`)));
  const cls: Record<string, string> = {};
  const wanted = new Set(stats.buildings.map((b) => b.id));
  for (const key of tiles) {
    const [x, y] = key.split("-").map(Number);
    const tile = JSON.parse(gunzipSync((await currentTile("buildings", x, y)).bytes).toString()) as FootprintTile;
    for (const [id, part, , , , , facts] of tile.items) {
      if (part || !wanted.has(id.split(".")[0])) continue;
      for (const [k, value] of facts) if (ATTRIBUTES[k] === "class" && typeof value === "string") cls[id.split(".")[0]] = value;
    }
  }
  const around: Around = { alias: stats.alias, streets: [...streets.values()], waters: [...waters.values()], cls };
  await mkdir(`${root}/context`, { recursive: true });
  await writeFile(`${root}/context/${stats.alias}.json`, JSON.stringify(around));
  console.log(stats.alias, "| streets", around.streets.length, "| waters", around.waters.length, "| classed", Object.keys(cls).length, "of", stats.buildings.length);
}

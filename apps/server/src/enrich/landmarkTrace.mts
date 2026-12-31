// Usage: pnpm trace <place id | lat,lon> [radius m]
// RING=<overture id> also prints that outline as [east, south] metres from the point asked about, ready for a record.
// What the pinned sources really hold around a landmark, and what the generator makes of it. Reads only.
import { gunzipSync } from "node:zlib";
import { collectChunk, discoverTileTemplate, sampleElevation } from "@somewhere/scenes";
import { fetchTileFeatures } from "@somewhere/scenes";
import { TILE_ZOOM, chunkCoord, createOrigin, destinationById, lonLatToTile } from "@somewhere/shared";
import { currentTile } from "../footprints.ts";

const [who, far = "60"] = process.argv.slice(2);
const d = destinationById(who);
const [lat, lon] = d ? [d.locator.lat, d.locator.lon] : who.split(",").map(Number);
const R = Number(far);
const origin = createOrigin(lat, lon, "", 0);
const { x, y } = lonLatToTile(lon, lat, TILE_ZOOM);
console.log(`# ${who}: tile ${TILE_ZOOM}/${x}/${y}, edition ${(await discoverTileTemplate()).split("/")[4]}`);
console.log(`# ground here is ${(await sampleElevation(lat, lon)).toFixed(1)} m above the sea, which is where a record's datum starts from`);
const size = (ring: { x: number; z: number }[]) => { const xs = ring.map((p) => p.x), zs = ring.map((p) => p.z); return { d: Math.hypot((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...zs) - Math.min(...zs), inside: Math.min(...xs) <= 0 && Math.max(...xs) >= 0 && Math.min(...zs) <= 0 && Math.max(...zs) >= 0 }; };
for (const f of await fetchTileFeatures(x, y, origin)) {
  const p = JSON.stringify(f.properties);
  if (f.layer === "poi") for (const q of f.points) if (Math.hypot(q.x, q.z) < R) console.log(`basemap poi ${Math.hypot(q.x, q.z).toFixed(0)} m ${p}`);
  if (f.layer === "building") for (const g of f.polygons) { const s = size(g.outer); if (s.d < R || s.inside) console.log(`basemap building ${s.d.toFixed(0)} m, ${s.w.toFixed(0)}x${s.h.toFixed(0)} m, ${g.outer.length} pts, ${g.holes.length} holes ${p}`); }
}
const { release, bytes } = await currentTile("buildings", x, y);
const tile = JSON.parse(gunzipSync(bytes).toString());
const ex = tile.extent;
const n = 2 ** TILE_ZOOM;
const here = [((lon + 180) / 360) * n - x, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n - y];
const metres = (40075016.7 * Math.cos((lat * Math.PI) / 180)) / n;
for (const [id, part, of, src, , , facts, ring] of tile.items) {
  const pts = Array.from({ length: ring.length / 2 }, (_, i) => ({ x: (ring[i * 2] / ex - here[0]) * metres, z: (ring[i * 2 + 1] / ex - here[1]) * metres }));
  const s = size(pts);
  if (s.d < R || s.inside) console.log(`overture ${part ? "part" : "building"} ${id}${of ? ` of ${of}` : ""} ${s.d.toFixed(0)} m, ${s.w.toFixed(0)}x${s.h.toFixed(0)} m, ${pts.length} pts [${tile.sources[src]?.[0]}] ${JSON.stringify(facts)}`);
  if (process.env.RING && String(id).startsWith(process.env.RING)) console.log(`ring ${JSON.stringify(pts.map((q) => [+q.x.toFixed(2), +q.z.toFixed(2)]))}`);
}
console.log(`# overture ${release}`);
const c = await collectChunk(chunkCoord(0), chunkCoord(0), origin);
for (const b of c.buildings) if (Math.hypot(b.cx, b.cz) < R) console.log(`DRAWN id ${b.id} at ${b.cx.toFixed(1)},${b.cz.toFixed(1)} area ${b.area.toFixed(0)} height ${b.height.toFixed(1)} from ${b.minHeight} [${b.record.height?.basis}: ${b.record.height?.source}] class ${b.record.class?.value ?? "-"} roof ${JSON.stringify(b.design.roof.form ?? b.design.roof)} ${b.added ? "added" : "basemap"}`);
process.exit(0);

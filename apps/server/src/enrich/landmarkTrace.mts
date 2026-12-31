// Usage: pnpm trace <place id | lat,lon> [radius m]
// Every distance is [east, south] in metres from the point asked about, so it can go straight into a record anchored there.
// RING=<id,id…> also prints those outlines. FIND=<word> keeps only lines that mention it. HEIGHTS=1 prints a grid of ground
// heights instead. A place more than a kilometre or so across can reach past the one map tile read here: ask again further along.
// What the pinned sources really hold around a landmark, and what the generator makes of it. Reads only.
import { gunzipSync } from "node:zlib";
import { collectChunk, discoverTileTemplate, sampleElevation } from "@somewhere/scenes";
import { fetchTileFeatures } from "@somewhere/scenes";
import { TILE_ZOOM, chunkCoord, createOrigin, destinationById, lonLatToTile, unproject } from "@somewhere/shared";
import { currentTile } from "../footprints.ts";

const [who, far = "60"] = process.argv.slice(2);
if (!who) {
  console.log('Usage: pnpm trace <place id | "lat,lon"> [radius m]\n  RING=<id,id…>  print these outlines   FIND=<word>  only lines with this word   HEIGHTS=1  a grid of ground heights');
  process.exit(1);
}
const find = process.env.FIND?.toLowerCase();
const rings = (process.env.RING ?? "").split(",").filter(Boolean);
const tell = (line: string) => (!find || line.toLowerCase().includes(find)) && console.log(line);
const d = destinationById(who);
const [lat, lon] = d ? [d.locator.lat, d.locator.lon] : who.split(",").map(Number);
if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error(`"${who}" is neither a place in packages/places nor "lat,lon"`);
const R = Number(far);
const origin = createOrigin(lat, lon, "", 0);
if (process.env.HEIGHTS) {
  // The elevation data often holds the monument as well as the ground, so one reading in the middle says little.
  const line = Array.from({ length: 9 }, (_, i) => Math.round(((i - 4) / 4) * R));
  console.log(`metres above the sea; columns go east, rows go south\n${"".padStart(8)}${line.map((e) => String(e).padStart(8)).join("")}`);
  for (const s of line) {
    const row = await Promise.all(line.map((e) => { const p = unproject(origin, e, s); return sampleElevation(p.lat, p.lon); }));
    console.log(String(s).padStart(8) + row.map((h) => h.toFixed(1).padStart(8)).join(""));
  }
  process.exit(0);
}
const { x, y } = lonLatToTile(lon, lat, TILE_ZOOM);
console.log(`# ${who}: tile ${TILE_ZOOM}/${x}/${y}, edition ${(await discoverTileTemplate()).split("/")[4]}`);
console.log(`# ground here is ${(await sampleElevation(lat, lon)).toFixed(1)} m above the sea. If something tall stands here, that reading includes it: use HEIGHTS=1 before choosing a datum`);
const size = (ring: { x: number; z: number }[]) => { const xs = ring.map((p) => p.x), zs = ring.map((p) => p.z); return { at: `at ${((Math.min(...xs) + Math.max(...xs)) / 2).toFixed(0)},${((Math.min(...zs) + Math.max(...zs)) / 2).toFixed(0)}`, d: Math.hypot((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...zs) - Math.min(...zs), inside: Math.min(...xs) <= 0 && Math.max(...xs) >= 0 && Math.min(...zs) <= 0 && Math.max(...zs) >= 0 }; };
for (const f of await fetchTileFeatures(x, y, origin)) {
  const p = JSON.stringify(f.properties);
  if (f.layer === "poi") for (const q of f.points) if (Math.hypot(q.x, q.z) < R) tell(`basemap poi at ${q.x.toFixed(0)},${q.z.toFixed(0)} ${p}`);
  if (f.layer === "building") for (const g of f.polygons) { const s = size(g.outer); if (s.d < R || s.inside) tell(`basemap building ${s.at}, ${s.w.toFixed(0)}x${s.h.toFixed(0)} m, ${g.outer.length} pts, ${g.holes.length} holes ${p}`); }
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
  if (s.d < R || s.inside) tell(`overture ${part ? "part" : "building"} ${id}${of ? ` of ${of}` : ""} ${s.at}, ${s.w.toFixed(0)}x${s.h.toFixed(0)} m, ${pts.length} pts [${tile.sources[src]?.[0]}] ${JSON.stringify(facts)}`);
  if (rings.some((r) => String(id).startsWith(r))) console.log(`ring ${id} ${JSON.stringify(pts.map((q) => [+q.x.toFixed(2), +q.z.toFixed(2)]))}`);
}
console.log(`# overture ${release}`);
const c = await collectChunk(chunkCoord(0), chunkCoord(0), origin);
for (const b of c.buildings) if (Math.hypot(b.cx, b.cz) < R) tell(`DRAWN id ${b.id} at ${b.cx.toFixed(1)},${b.cz.toFixed(1)} area ${b.area.toFixed(0)} height ${b.height.toFixed(1)} from ${b.minHeight} [${b.record.height?.basis}: ${b.record.height?.source}] class ${b.record.class?.value ?? "-"} roof ${JSON.stringify(b.design.roof.form ?? b.design.roof)} ${b.added ? "added" : "basemap"}`);
process.exit(0);

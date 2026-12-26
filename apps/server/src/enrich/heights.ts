// Offline height enrichment from Google Open Buildings 2.5D Temporal (CC BY 4.0). Never runs inside a room.
//
//   npx tsx src/enrich/heights.ts extract <alias> <places.local.json> [radius=1500]
//       Estimates every Overture building around a place and writes .cache/enrich/stats/<alias>.json.
//   npx tsx src/enrich/heights.ts context <alias,...> <places.local.json>
//       Gathers the streets, water and building classes around extracted places, with the room's own chunk code.
//   npx tsx src/enrich/heights.ts evaluate <calibration alias,...> <development alias,...> [fresh alias,...]
//       Masks known heights and compares the Phase 1 fallback, the estimator, measured neighbours and the hybrid.
//       The neighbour rule is chosen on development places and judged once on fresh ones. Writes a report.
//   npx tsx src/enrich/heights.ts publish <alias,...>
//       Writes the heights tiles rooms serve, aligned to the buildings tiles, once the held-out check has passed.
//
// The room server must be running (pnpm dev): the geocoder and Overture cache are the room's own.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import { ATTRIBUTES, BASES, HEIGHT_RULE, orderOf, tilesForBounds, trust, type FootprintTile, type HeightsTile } from "@somewhere/scenes";
import { TILE_ZOOM, createOrigin, project, tilePointToLonLat } from "@somewhere/shared";
import { currentTile } from "../footprints.ts";
import { estimate, withdrawBeside, type Estimate, type Placed } from "./estimate.ts";
import { DATASET, LICENCE, coverage, pixelsIn, toUtm } from "./openBuildings.ts";
import { utmEpsg, utmZone } from "./utm.ts";
import { confidenceOf, evaluate, type Calibration, type Verdict } from "./evaluate.ts";
import { gather, type Around } from "./streets.ts";
import { ENRICH_ROOT, EXTRACTOR, YEAR, enrichVersion } from "./store.ts";

const ROOT = ENRICH_ROOT;

/** What a known height is: a surveyed or tagged measurement, or a floor count turned into metres. */
export type Reference = { kind: "measured" | "floors"; value: number; source: string };
export type Found = {
  id: string;
  tiles: Array<[number, number]>;
  /** Metres east and south of the place, for density and neighbour rules only. */
  x: number;
  z: number;
  area: number;
  width: number;
  est: Estimate;
  ref: Reference | null;
  /** Height the record already has from anywhere, which the runtime uses as a neighbour. */
  known: number | null;
};
export type Stats = { alias: string; release: string; epsg: number; year: number; extractor: number; covered: boolean; buildings: Found[] };

async function geocode(query: string): Promise<{ lat: number; lon: number }> {
  const res = await fetch(`http://localhost:8787/api/geocode?q=${encodeURIComponent(query)}`);
  const hit = ((await res.json()) as { results?: Array<{ lat: number; lon: number }> }).results?.[0];
  if (!hit) throw new Error("Place not found");
  return hit;
}

const shoelace = (r: Array<{ x: number; y: number }>) => r.reduce((s, p, i) => s + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0) / 2;

/** The narrower side of the plan's bounding rectangle along its longest wall. */
function widthOf(r: Array<{ x: number; y: number }>) {
  let best = 0;
  let along = { x: 1, y: 0 };
  for (let i = 0; i < r.length; i++) {
    const a = r[i];
    const b = r[(i + 1) % r.length];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l > best) [best, along] = [l, { x: (b.x - a.x) / l, y: (b.y - a.y) / l }];
  }
  const across = r.map((p) => -p.x * along.y + p.y * along.x);
  return Math.max(...across) - Math.min(...across);
}

async function extract(alias: string, placesFile: string, radius: number) {
  const places = JSON.parse(await readFile(placesFile, "utf8")) as Record<string, string>;
  if (!places[alias]) throw new Error(`No place "${alias}" in ${placesFile}`);
  const { lat, lon } = await geocode(places[alias]);
  const origin = createOrigin(lat, lon, "");
  const epsg = utmEpsg(lat, lon);
  const zone = utmZone(lon);
  const cov = await coverage(epsg, YEAR);
  type Shape = { tiles: Array<[number, number]>; rings: Array<Array<{ lat: number; lon: number }>>; clipped: boolean; facts: FootprintTile["items"][number][6]; sources: FootprintTile["sources"] };
  const shapes = new Map<string, Shape>();
  let release = "";
  for (const t of tilesForBounds(origin, -radius, radius, -radius, radius)) {
    const got = await currentTile("buildings", t.x, t.y);
    release = got.release;
    const tile = JSON.parse(gunzipSync(got.bytes).toString()) as FootprintTile;
    for (const [id, part, , , , clipped, facts, ring] of tile.items) {
      if (part) continue;
      const key = id.split(".")[0];
      const pts: Array<{ lat: number; lon: number }> = [];
      for (let i = 0; i + 1 < ring.length; i += 2) {
        const ll = tilePointToLonLat(t.x, t.y, TILE_ZOOM, ring[i], ring[i + 1], tile.extent);
        pts.push({ lat: ll.lat, lon: ll.lon });
      }
      const had = shapes.get(key);
      if (!had || (had.clipped && !clipped)) shapes.set(key, { tiles: [[t.x, t.y]], rings: [pts], clipped: clipped === 1, facts, sources: tile.sources });
      else if (had.clipped === (clipped === 1)) {
        if (!had.tiles.some(([x, y]) => x === t.x && y === t.y)) had.tiles.push([t.x, t.y]);
        if (id.includes(".")) had.rings.push(pts);
      } else had.tiles.push([t.x, t.y]);
    }
  }

  const found: Found[] = [];
  const placed: Placed[] = [];
  const ids = [...shapes.keys()].sort();
  let next = 0;
  const work = async () => {
    for (let i = next++; i < ids.length; i = next++) {
      const s = shapes.get(ids[i])!;
      const utm = s.rings.map((r) => r.map((p) => toUtm(p.lat, p.lon, zone)));
      const area = Math.abs(utm.reduce((a, r) => a + shoelace(r), 0));
      const xs = utm.flat().map((p) => p.x);
      const ys = utm.flat().map((p) => p.y);
      const px = cov.sources.length ? await pixelsIn(cov, Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1) : null;
      const est: Estimate = px ? estimate(utm, px) : { median: 0, q25: 0, q75: 0, presence: 0, looks: 0, narrow: false, reason: "nodata" };
      const facts = new Map<string, { value: number; source: string; observed: boolean }>();
      for (const [k, value, basis, from] of s.facts) {
        const name = ATTRIBUTES[k];
        if ((name === "height" || name === "floors") && typeof value === "number") facts.set(name, { value, source: s.sources[from]?.[0] ?? "", observed: BASES[basis] === "observed" && trust(s.sources[from]?.[0] ?? "").basis === "observed" });
      }
      const h = facts.get("height");
      const f = facts.get("floors");
      const ref: Reference | null = h?.observed ? { kind: "measured", value: h.value, source: h.source } : f?.observed ? { kind: "floors", value: f.value * 3.1, source: f.source } : null;
      const c = s.rings[0].reduce((a, p) => ({ lat: a.lat + p.lat / s.rings[0].length, lon: a.lon + p.lon / s.rings[0].length }), { lat: 0, lon: 0 });
      const local = project(origin, c.lat, c.lon);
      const b: Found = { id: ids[i], tiles: s.tiles, x: Math.round(local.x * 10) / 10, z: Math.round(local.z * 10) / 10, area: Math.round(area * 10) / 10, width: Math.round(widthOf(utm[0]) * 10) / 10, est, ref, known: h?.value ?? (f ? f.value * 3.1 : null) };
      found.push(b);
      placed.push({ id: b.id, x: b.x, y: b.z, area, est });
    }
  };
  await Promise.all(Array.from({ length: 8 }, work));
  withdrawBeside(placed);
  const byId = new Map(placed.map((p) => [p.id, p.est]));
  for (const b of found) b.est = byId.get(b.id)!;
  found.sort((a, b) => (a.id < b.id ? -1 : 1));
  const stats: Stats = { alias, release, epsg, year: YEAR, extractor: EXTRACTOR, covered: found.some((b) => b.est.reason !== "nodata"), buildings: found };
  await mkdir(`${ROOT}/stats`, { recursive: true });
  await writeFile(`${ROOT}/stats/${alias}.json`, JSON.stringify(stats));
  const reasons: Record<string, number> = {};
  for (const b of found) reasons[b.est.reason ?? "accepted"] = (reasons[b.est.reason ?? "accepted"] ?? 0) + 1;
  console.log(alias, "| covered", stats.covered, "| buildings", found.length, "| measured", found.filter((b) => b.ref?.kind === "measured").length, "| floors only", found.filter((b) => b.ref?.kind === "floors").length, "|", JSON.stringify(reasons));
}

const load = async (alias: string) => JSON.parse(await readFile(`${ROOT}/stats/${alias}.json`, "utf8")) as Stats;

async function publish(aliases: string[]) {
  const calibration = JSON.parse(await readFile(`${ROOT}/calibration.json`, "utf8")) as Calibration;
  const { verdict } = JSON.parse(await readFile(`${ROOT}/evaluation.json`, "utf8")) as { verdict?: Verdict };
  if (!verdict?.passed || verdict.fittedOn.join() !== calibration.fittedOn.join()) throw new Error(`Held-out check has not passed for this calibration: ${verdict?.why.join("; ") ?? "no verdict"}`);
  if (JSON.stringify(verdict.rule) !== JSON.stringify(HEIGHT_RULE)) throw new Error("The evaluation judged a different neighbour rule from the one rooms run; evaluate again");
  const failed = aliases.filter((a) => verdict.places?.[a] === "failed");
  if (failed.length) throw new Error(`Held-out check failed for ${failed.join(", ")} on its own measurements`);
  const evaluated = aliases.filter((a) => verdict.heldOut.includes(a) || calibration.fittedOn.includes(a));
  if (evaluated.length < aliases.length) console.log("not in the evaluation, published on its calibration:", aliases.filter((a) => !evaluated.includes(a)).join(", "));
  for (const alias of aliases) {
    const s = await load(alias);
    if (!s.covered) continue;
    const dir = `${ROOT}/${enrichVersion(s.release)}/heights`;
    await mkdir(dir, { recursive: true });
    const mine = new Map(s.buildings.map((b) => [b.id, b]));
    const keys = new Set(s.buildings.flatMap((b) => b.tiles.map(([x, y]) => `${x}-${y}`)));
    for (const key of keys) {
      const [x, y] = key.split("-").map(Number);
      const got = await currentTile("buildings", x, y);
      if (got.release !== s.release) throw new Error(`Overture moved on to ${got.release}; extract ${alias} again`);
      const items = (JSON.parse(gunzipSync(got.bytes).toString()) as FootprintTile).items;
      const ids = items.map((item) => item[0]);
      const order = orderOf(ids);
      // Places near each other share tiles. What an earlier place published stays unless this one has the building.
      const before = await readFile(`${dir}/${key}.json.gz`).then((b) => JSON.parse(gunzipSync(b).toString()) as HeightsTile, () => null);
      const tile: HeightsTile = before?.v === 2 && before.order === order ? before : { v: 2, dataset: `${DATASET} ${YEAR}`, licence: LICENCE, year: YEAR, overture: s.release, extractor: EXTRACTOR, order, dm: ids.map(() => 0), pct: ids.map(() => 0) };
      ids.forEach((id, i) => {
        const b = items[i][1] ? undefined : mine.get(id.split(".")[0]);
        if (!b) return;
        const confidence = confidenceOf(calibration, b);
        tile.dm[i] = confidence > 0 ? Math.round(b.est.median * calibration.scale * 10) : 0;
        tile.pct[i] = confidence > 0 ? Math.round(confidence * 100) : 0;
      });
      await writeFile(`${dir}/${key}.json.gz`, gzipSync(JSON.stringify(tile)));
    }
    console.log(alias, "| tiles", keys.size, "| version", enrichVersion(s.release));
  }
}

const [command, ...args] = process.argv.slice(2);
if (command === "extract") await extract(args[0], args[1], Number(args[2] ?? 1500));
else if (command === "context") {
  const places = JSON.parse(await readFile(args[1], "utf8")) as Record<string, string>;
  for (const alias of args[0].split(",")) await gather(await load(alias), places[alias], geocode, ROOT);
} else if (command === "evaluate") {
  const many = (list?: string) => Promise.all((list ? list.split(",") : []).map(load));
  const around = (alias: string) => readFile(`${ROOT}/context/${alias}.json`, "utf8").then((b) => JSON.parse(b) as Around, () => null);
  await evaluate(await many(args[0]), await many(args[1]), await many(args[2]), around, ROOT);
}
else if (command === "publish") await publish(args[0].split(","));
else if (command) throw new Error(`Unknown command ${command}`);

import { VectorTile, type VectorTileLayer } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { ATTRIBUTES, BASES, trust, type Attribute } from "./evidence.ts";

/** attribute, value, basis, source, confidence. Indexes point into ATTRIBUTES, BASES and the tile's own source list. */
export type PackedFact = [attribute: number, value: string | number, basis: number, source: number, confidence: number];
/** id, building or part, id of the building a part belongs to, source of the outline, its confidence %, clipped, facts, x y pairs. */
export type PackedFootprint = [id: string, part: 0 | 1, of: string, source: number, confidence: number, clipped: 0 | 1, facts: PackedFact[], ring: number[]];
/** Where facts came from. The licence travels with them. */
export type PackedSource = [dataset: string, licence: string];
export type FootprintTile = { extent: number; sources: PackedSource[]; items: PackedFootprint[] };

/** class, height (0 unknown), material, x y pairs along the line. */
export type PackedLine = [cls: string, height: number, material: string, line: number[]];
export type PackedPoint = [cls: string, x: number, y: number];
/** Walls and gates, and the street's mapped trees, tree rows, lamps and benches. Points are x y pairs. */
/**
 * Offline heights for one buildings tile, aligned to its items: decimetres and confidence in percent, 0 where there
 * is no estimate. `order` fingerprints the items they were aligned to, so a different packing is never misread.
 */
export type HeightsTile = { v: 2; dataset: string; licence: string; year: number; overture: string; extractor: number; order: string; dm: number[]; pct: number[] };

export function orderOf(ids: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const id of ids) {
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ 0x2c, 0x01000193);
  }
  return `${(h >>> 0).toString(16)}:${ids.length}`;
}

export type BoundaryTile = { extent: number; lines: PackedLine[]; points: PackedPoint[]; trees: number[]; rows: number[][]; things: PackedPoint[] };

const FIELDS: Array<[Attribute, string, "number" | "bearing" | "text"]> = [
  ["height", "height", "number"], ["floors", "num_floors", "number"], ["minHeight", "min_height", "number"], ["minFloor", "min_floor", "number"],
  ["roofShape", "roof_shape", "text"], ["roofHeight", "roof_height", "number"], ["roofDirection", "roof_direction", "bearing"], ["roofOrientation", "roof_orientation", "text"],
  ["roofMaterial", "roof_material", "text"], ["roofColour", "roof_color", "text"], ["wallMaterial", "facade_material", "text"], ["wallColour", "facade_color", "text"],
  ["class", "class", "text"], ["subtype", "subtype", "text"],
];

type Origin = { dataset?: string; license?: string; property?: string; confidence?: number };
const parse = <T>(v: unknown, fallback: T): T => {
  try {
    return typeof v === "string" ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const shortId = (v: unknown) => String(v ?? "").replaceAll("-", "").slice(0, 12);
const signed = (r: Array<{ x: number; y: number }>) => r.reduce((s, p, i) => s + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0);

/** Reduces an Overture building tile to outlines and facts, each fact tied to the dataset that supplied it. */
export function packFootprints(bytes: Uint8Array | null): FootprintTile {
  const layers = bytes ? new VectorTile(new PbfReader(bytes)).layers : {};
  const tile: FootprintTile = { extent: layers.building?.extent ?? layers.building_part?.extent ?? 4096, sources: [], items: [] };
  const known = new Map<string, number>();
  const sourceOf = (o: Origin) => {
    const key = `${o.dataset ?? "unknown"}|${o.license ?? ""}`;
    let i = known.get(key);
    if (i === undefined) {
      known.set(key, (i = tile.sources.length));
      tile.sources.push([o.dataset ?? "unknown", o.license ?? ""]);
    }
    return i;
  };

  const read = (layer: VectorTileLayer | undefined, part: 0 | 1) => {
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const f = layer!.feature(i);
      const p = f.properties;
      if (f.type !== 3 || p.is_underground === true) continue;
      const origins = parse<Origin[]>(p.sources, []);
      const outline = origins.find((o) => !o.property) ?? origins[0] ?? {};
      const facts: PackedFact[] = [];
      for (const [key, field, type] of FIELDS) {
        const raw = p[field];
        const value = type === "text" ? (raw ? String(raw).toLowerCase() : null) : Number.isFinite(Number(raw ?? NaN)) && (type === "bearing" || Number(raw) > 0) ? Math.round(Number(raw) * 10) / 10 : null;
        if (value === null) continue;
        const from = origins.find((o) => o.property?.endsWith(`/${field}`)) ?? outline;
        const t = trust(from.dataset ?? "");
        facts.push([ATTRIBUTES.indexOf(key), value, BASES.indexOf(t.basis), sourceOf(from), t.confidence]);
      }
      const rings = f.loadGeometry();
      const solid = Math.sign(signed(rings[0] ?? []));
      // Cut by the tile's outer margin: the neighbouring tile usually has the whole of it.
      const reach = rings.flat().flatMap((q) => [q.x, q.y]);
      const clipped = Math.min(...reach) <= -64 || Math.max(...reach) >= layer!.extent + 64 ? 1 : 0;
      rings.forEach((ring, k) => {
        if (Math.sign(signed(ring)) !== solid || ring.length < 4) return;
        tile.items.push([
          shortId(p.id ?? i) + (k ? `.${k}` : ""), part, shortId(p.building_id), sourceOf(outline), Math.round((outline.confidence ?? 0) * 100), clipped, facts,
          ring.slice(0, -1).flatMap((q) => [q.x, q.y]),
        ]);
      });
    }
  };
  read(layers.building, 0);
  read(layers.building_part, 1);
  return tile;
}

const LINES = new Set(["wall", "fence", "hedge", "city_wall", "retaining_wall", "guard_rail", "jersey_barrier"]);
const POINTS = new Set(["gate", "lift_gate", "swing_gate", "entrance", "sally_port", "kissing_gate"]);
const THINGS = new Set(["street_lamp", "bench"]);

/**
 * Walls, fences and hedges for one tile, read from the coarser tile around it. `scale` is how many tiles wide the
 * parent is, `ox` and `oy` which of them this is. Lines are cut at the tile's edge, so neighbours never repeat them.
 */
export function packBoundaries(bytes: Uint8Array | null, scale: number, ox: number, oy: number): BoundaryTile {
  const layers = bytes ? new VectorTile(new PbfReader(bytes)).layers : {};
  const layer = layers.infrastructure;
  const extent = layer?.extent ?? layers.land?.extent ?? 4096;
  const out: BoundaryTile = { extent, lines: [], points: [], trees: [], rows: [], things: [] };
  const inside = (q: { x: number; y: number }) => q.x >= 0 && q.y >= 0 && q.x < extent && q.y < extent;
  const localOf = (f: ReturnType<VectorTileLayer["feature"]>, from = extent) =>
    f.loadGeometry().map((r) => r.map((q) => ({ x: ((q.x * extent) / from) * scale - ox * extent, y: ((q.y * extent) / from) * scale - oy * extent })));
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const f = layer!.feature(i);
    const p = f.properties;
    const cls = String(p.class ?? "");
    if (f.type === 1 && THINGS.has(cls)) {
      for (const q of localOf(f).flat()) if (inside(q)) out.things.push([cls, q.x, q.y]);
      continue;
    }
    if (p.subtype !== "barrier") continue;
    const local = localOf(f);
    if (f.type === 1) {
      if (POINTS.has(cls)) for (const q of local.flat()) if (inside(q)) out.points.push([cls, q.x, q.y]);
      continue;
    }
    if (!LINES.has(cls)) continue;
    const tags = parse<Record<string, string>>(p.source_tags, {});
    const height = Number(p.height) || parseFloat(tags.height ?? "") || 0;
    const material = String(tags.material ?? tags.fence_type ?? "").toLowerCase();
    for (const line of local) runs(line, (run) => out.lines.push([cls, height > 0 && height < 30 ? height : 0, material, run]));
  }
  const land = layers.land;
  for (let i = 0; i < (land?.length ?? 0); i++) {
    const f = land!.feature(i);
    if (f.properties.subtype !== "tree") continue;
    if (f.type === 1 && f.properties.class === "tree") for (const q of localOf(f, land!.extent).flat()) if (inside(q)) out.trees.push(q.x, q.y);
    if (f.type === 2 && f.properties.class === "tree_row") for (const line of localOf(f, land!.extent)) runs(line, (run) => out.rows.push(run));
  }
  return out;

  /** Cuts a line to this tile, dropping stretches along the parent tile's margin, and hands on each piece. */
  function runs(line: Array<{ x: number; y: number }>, emit: (run: number[]) => void) {
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 4) emit(run);
      run = [];
    };
    for (let k = 0; k + 1 < line.length; k++) {
      const a = line[k];
      const b = line[k + 1];
      const cut = clip(a.x, a.y, b.x, b.y, extent);
      // A polygon cut by the parent tile's margin runs along that margin. Nobody built that stretch.
      const seam = (v: "x" | "y") => a[v] === b[v] && (a[v] + (v === "x" ? ox : oy) * extent < 0 || a[v] + (v === "x" ? ox : oy) * extent > extent * scale);
      if (!cut || seam("x") || seam("y")) {
        flush();
        continue;
      }
      const n = run.length;
      if (n === 0 || run[n - 2] !== cut[0] || run[n - 1] !== cut[1]) {
        flush();
        run.push(cut[0], cut[1]);
      }
      run.push(cut[2], cut[3]);
    }
    flush();
  }
}

/** The stretch of a line inside the tile, or null. */
function clip(ax: number, ay: number, bx: number, by: number, extent: number): [number, number, number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  for (const [p, q] of [[-dx, ax], [dx, extent - ax], [-dy, ay], [dy, extent - ay]]) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
  }
  if (t0 >= t1) return null;
  const r = (v: number) => Math.round(v * 100) / 100;
  return [r(ax + dx * t0), r(ay + dy * t0), r(ax + dx * t1), r(ay + dy * t1)];
}

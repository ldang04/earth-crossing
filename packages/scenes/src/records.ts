import { pointInRing, span } from "@somewhere/shared";
import { addFact, best, settleFacts, type Attribute, type Attributes, type BuildingRecord, type Fact, type Facts } from "./evidence.ts";
import { Grid, type Footprint } from "./spatial.ts";
import type { FoundFootprint } from "./tiles.ts";

type Candidate = { found: FoundFootprint; shape: Footprint; area: number };

/** Below this overlap two outlines are different buildings, and their facts must not be mixed. */
const SAME = 0.6;

const boxShare = (a: Footprint, b: Footprint) => {
  const w = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const h = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (w <= 0 || h <= 0) return 0;
  const both = w * h;
  return both / ((a.maxX - a.minX) * (a.maxZ - a.minZ) + (b.maxX - b.minX) * (b.maxZ - b.minZ) - both);
};

/** Shared area over combined area, by sampling. */
function overlap(a: Footprint, b: Footprint): number {
  const n = 12;
  const minX = Math.min(a.minX, b.minX);
  const minZ = Math.min(a.minZ, b.minZ);
  const w = Math.max(a.maxX, b.maxX) - minX;
  const h = Math.max(a.maxZ, b.maxZ) - minZ;
  let either = 0;
  let both = 0;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < n; k++) {
      const x = minX + ((i + 0.5) / n) * w;
      const z = minZ + ((k + 0.5) / n) * h;
      const p = pointInRing(x, z, a.ring);
      const q = pointInRing(x, z, b.ring);
      if (p || q) either++;
      if (p && q) both++;
    }
  }
  return either ? both / either : 0;
}

/** Finds which surveyed building or part a drawn outline is, so its recorded facts can be used. */
export class RecordIndex {
  private grid = new Grid<Candidate>(30);
  private owners = new Map<string, FoundFootprint>();
  private extra = new Map<string, Facts>();
  /** Recorded fields a study hides. What enrichment and reference records add is never hidden. */
  constructor(private hide: ReadonlySet<Attribute> = new Set()) {}
  /** A fact from a pinned enrichment tile, kept apart so the shared tile cache is never written to. */
  enrich<K extends Attribute>(id: string, key: K, fact: Fact<Attributes[K]>) {
    let facts = this.extra.get(id);
    if (!facts) this.extra.set(id, (facts = {}));
    addFact(facts, key, fact);
  }
  add(found: FoundFootprint, shape: Footprint, area: number) {
    this.grid.insert(shape.minX, shape.minZ, shape.maxX, shape.maxZ, { found, shape, area });
    if (!found.part) this.owners.set(found.id, found);
  }
  match(shape: Footprint, area: number): FoundFootprint | null {
    let top: FoundFootprint | null = null;
    let score = SAME;
    const reach = Math.max(shape.maxX - shape.minX, shape.maxZ - shape.minZ) / 2;
    for (const c of this.grid.query((shape.minX + shape.maxX) / 2, (shape.minZ + shape.maxZ) / 2, reach)) {
      const near = Math.min(area, c.area) / Math.max(area, c.area, 1e-6);
      const box = boxShare(shape, c.shape);
      if (near < SAME || box < 0.5) continue;
      // Both maps usually carry the very same outline, and then the boxes already say so.
      const s = near > 0.97 && box > 0.94 ? near * box : overlap(shape, c.shape);
      if (s > score || (s === score && top && c.found.id < top.id)) {
        score = s;
        top = c.found;
      }
    }
    return top;
  }
  /** A part's own facts, then what is only recorded for the building it belongs to. */
  factsOf(found: FoundFootprint | null): Facts {
    const facts: Facts = {};
    if (!found) return facts;
    for (const [key, list] of Object.entries(found.facts)) if (!this.hide.has(key as Attribute)) (facts as Record<string, unknown>)[key] = [...list];
    const added = found.part ? undefined : this.extra.get(found.id.split(".")[0]);
    for (const [key, list] of Object.entries(added ?? {})) for (const f of list) addFact(facts, key as Attribute, f as Fact<never>);
    const owner = found.part ? this.owners.get(found.of) : undefined;
    for (const key of ["roofMaterial", "roofColour", "wallMaterial", "wallColour", "class", "subtype"] as const) {
      const from = owner?.facts[key];
      if (from && !facts[key] && !this.hide.has(key)) (facts as Record<string, unknown>)[key] = [...from];
    }
    return facts;
  }
}

export type Neighbour = { x: number; z: number; area: number; height: number };

/**
 * An unrecorded height borrowed from the houses around it. It speaks only when they agree, and never claims a
 * tower: a small plan between high-rises is far more often a house than another high-rise.
 */
export function usualHeight(x: number, z: number, area: number, around: Iterable<Neighbour>): Fact<number> {
  const like: number[] = [];
  for (const t of around) if (t.area > area * 0.4 && t.area < area * 2.5 && span(t.x - x, t.z - z) < 120) like.push(t.height);
  like.sort((a, b) => a - b);
  const mid = like[like.length >> 1];
  const agree = like.length >= 3 && like[Math.floor(like.length * 0.75)] - like[Math.floor(like.length * 0.25)] <= mid * 0.4;
  if (agree && mid <= Math.min(15, Math.sqrt(area) * 1.2)) return { value: mid, basis: "inferred", source: "similar buildings nearby", confidence: 0.35 };
  return { value: area < 30 ? 3.2 : 6, basis: "default", source: "none", confidence: 0 };
}

/** The record a building is drawn from. `extra` are facts from the basemap itself. */
export function recordOf(facts: Facts, extra: Array<[Attribute, Fact<never>]>): BuildingRecord {
  for (const [key, fact] of extra) addFact(facts, key, fact);
  return settleFacts(facts);
}

export { best };

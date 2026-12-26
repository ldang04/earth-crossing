/**
 * What is known about a building, and how it is known. Facts are gathered from sources and never edited; a
 * record is the best fact per attribute. The shape is plain JSON so the same records can later live in a database.
 *
 * observed   somebody or something measured or saw this building: a survey, lidar, a map editor
 * estimated  computed for this building from other evidence about it: a model reading imagery, floors to metres
 * inferred   borrowed from the buildings around it
 * default    nothing is known
 */
export const BASES = ["observed", "estimated", "inferred", "default"] as const;
export type Basis = (typeof BASES)[number];

export type Attributes = {
  /** Metres from the ground to the highest point, roof included. */
  height: number;
  floors: number;
  minHeight: number;
  minFloor: number;
  roofShape: string;
  roofHeight: number;
  /** Compass bearing the main slope faces. */
  roofDirection: number;
  roofOrientation: string;
  roofMaterial: string;
  roofColour: string;
  wallMaterial: string;
  wallColour: string;
  class: string;
  subtype: string;
};
export type Attribute = keyof Attributes;
export const ATTRIBUTES: readonly Attribute[] = [
  "height", "floors", "minHeight", "minFloor", "roofShape", "roofHeight", "roofDirection", "roofOrientation", "roofMaterial", "roofColour", "wallMaterial", "wallColour", "class", "subtype",
];

export type Fact<T> = {
  value: T;
  basis: Basis;
  source: string;
  /** 0 to 1. */
  confidence: number;
  /** Why this fact stands where another was set aside, when that matters to someone checking the record. */
  note?: string;
};
export type Facts = { [K in Attribute]?: Array<Fact<Attributes[K]>> };
export type BuildingRecord = { [K in Attribute]?: Fact<Attributes[K]> };

export function addFact<K extends Attribute>(facts: Facts, key: K, fact: Fact<Attributes[K]>) {
  const list = facts[key] as Array<Fact<Attributes[K]>> | undefined;
  if (list) list.push(fact);
  else (facts as Record<string, unknown>)[key] = [fact];
}

/** Better evidence first; between equals, the more confident. Ties fall to the source name, so order never matters. */
export function best<T>(list: Array<Fact<T>> | undefined): Fact<T> | undefined {
  let top: Fact<T> | undefined;
  for (const f of list ?? []) {
    if (!top) top = f;
    else {
      const d = BASES.indexOf(f.basis) - BASES.indexOf(top.basis) || top.confidence - f.confidence;
      if (d < 0 || (d === 0 && f.source < top.source)) top = f;
    }
  }
  return top;
}

export function settleFacts(facts: Facts): BuildingRecord {
  const out: Record<string, unknown> = {};
  for (const key of ATTRIBUTES) {
    const fact = best(facts[key] as Array<Fact<unknown>> | undefined);
    if (fact) out[key] = fact;
  }
  return out as BuildingRecord;
}

/** How sure to be of a fact that arrives without its own score. */
export function trust(dataset: string): { basis: Basis; confidence: number } {
  if (/lidar/i.test(dataset)) return { basis: "observed", confidence: 0.95 };
  if (/\bML\b|microsoft|google/i.test(dataset)) return { basis: "estimated", confidence: 0.6 };
  return { basis: "observed", confidence: 0.85 };
}

/** Per attribute, how many buildings rest on each kind of evidence. */
export type EvidenceTally = { [K in Attribute]?: Partial<Record<Basis, number>> };
export function tally(records: Iterable<BuildingRecord>): EvidenceTally {
  const out: EvidenceTally = {};
  for (const r of records) {
    for (const key of ATTRIBUTES) {
      const basis = r[key]?.basis;
      if (!basis) continue;
      const row = (out[key] ??= {});
      row[basis] = (row[basis] ?? 0) + 1;
    }
  }
  return out;
}

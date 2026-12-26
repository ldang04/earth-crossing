import { Rng, hash32, span } from "@somewhere/shared";
import type { Attribute, BuildingRecord, Fact } from "./evidence.ts";
import type { Region } from "./region.ts";
import { Grid } from "./spatial.ts";
import type { LocalPoint } from "./tiles.ts";

/**
 * Answers what a building's own record leaves open, one field at a time, from the nearest evidence that is really
 * about buildings like it: first the same side of the same street, then the blocks around, never across a main road,
 * a railway or water. Where nothing nearby was recorded either, the answer is a default and says so.
 *
 * Walls are sampled whole from one comparable building, so a street keeps its groups and its exceptions. Roof colour
 * and roof shape take the most common value, so one changed record changes that building and nothing else. A roof
 * colour is only borrowed between roofs of the same kind, flat or pitched; with none to borrow, the roof's own form
 * decides, since tiles are no colour for a terrace.
 */
export type LocalInput = { cx: number; cz: number; area: number; seed: number; record: BuildingRecord };
export type LocalStreet = { line: LocalPoint[]; cls: string; foot: boolean; rail: boolean };
/** Choices nobody records, made once per side of a street so a terrace reads as one, with the odd exception. */
export type Style = { shutters: boolean; balconies: "none" | "some" | "all"; boxes: boolean; climbers: boolean; accent: string; /** Picks an unrecorded roof form from the regional mix. */ roofRoll: number; /** Picks an unrecorded pitched roof's colour. */ roofTone: number };
export type Resolved = { facts: Array<[Attribute, Fact<never>]>; style: Style };

/** Same side of the same street, within this distance. */
const FACE_REACH = 120;
/** The blocks around. Stays inside the chunk padding, so every chunk sees all of them. */
const AREA_REACH = 120;
const FACE_MIN = 3;
const AREA_MIN = 8;
/** A building takes its street side from a road this close. */
const FACE_ROAD = 30;
const BARRIERS = new Set(["motorway", "trunk", "primary"]);
/** How often a building departs from its street's style. */
const EXCEPTION = 0.15;

const heightClass = (r: BuildingRecord) => {
  const h = r.height?.value ?? 6;
  return h < 7.5 ? 0 : h < 16 ? 1 : h < 40 ? 2 : 3;
};
const pitched = (shape: string | undefined) => (shape === undefined ? undefined : shape !== "flat");
const comparable = (a: LocalInput, b: LocalInput) =>
  b.area / a.area >= 0.4 && b.area / a.area <= 2.5 && heightClass(a.record) === heightClass(b.record) && (a.record.class?.value ?? "") === (b.record.class?.value ?? "");

type Seg = { a: LocalPoint; b: LocalPoint; road: number };
type Place = { cx: number; cz: number };
type Face = { road: number; side: number; key: string } | null;

/** Which side of which street each place faces, and whether a main road, a railway or water lies between two places. */
function streetsAround(places: Place[], streets: LocalStreet[], wet: (x: number, z: number) => boolean) {
  const segs = new Grid<Seg>(40);
  const walls = new Grid<Seg>(60);
  streets.forEach((s, road) => {
    for (let i = 0; i + 1 < s.line.length; i++) {
      const seg = { a: s.line[i], b: s.line[i + 1], road };
      const box = [Math.min(seg.a.x, seg.b.x), Math.min(seg.a.z, seg.b.z), Math.max(seg.a.x, seg.b.x), Math.max(seg.a.z, seg.b.z)] as const;
      if (!s.foot && !s.rail) segs.insert(...box, seg);
      if (s.rail || BARRIERS.has(s.cls)) walls.insert(...box, seg);
    }
  });
  const faces: Face[] = places.map((b) => {
    let best: Seg | null = null;
    let d = FACE_ROAD;
    let side = 0;
    for (const s of segs.query(b.cx, b.cz, FACE_ROAD)) {
      const dx = s.b.x - s.a.x;
      const dz = s.b.z - s.a.z;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((b.cx - s.a.x) * dx + (b.cz - s.a.z) * dz) / l2));
      const e = span(b.cx - s.a.x - dx * t, b.cz - s.a.z - dz * t);
      if (e < d - 1e-9 || (Math.abs(e - d) <= 1e-9 && best && s.road < best.road)) {
        d = e;
        best = s;
        side = Math.sign(dx * (b.cz - s.a.z) - dz * (b.cx - s.a.x)) || 1;
      }
    }
    return best ? { road: best.road, side, key: `${best.road}:${side}` } : null;
  });
  const crosses = (p: Place, q: Place) => {
    const minX = Math.min(p.cx, q.cx);
    const minZ = Math.min(p.cz, q.cz);
    for (const s of walls.query((p.cx + q.cx) / 2, (p.cz + q.cz) / 2, span(p.cx - q.cx, p.cz - q.cz) / 2 + 1)) {
      if (Math.max(s.a.x, s.b.x) < minX || Math.max(s.a.z, s.b.z) < minZ) continue;
      if (intersects(p.cx, p.cz, q.cx, q.cz, s.a.x, s.a.z, s.b.x, s.b.z)) return true;
    }
    return wet((p.cx + q.cx) / 2, (p.cz + q.cz) / 2);
  };
  return { faces, crosses };
}

export function resolveLocal(buildings: LocalInput[], streets: LocalStreet[], region: Region, wet: (x: number, z: number) => boolean): Resolved[] {
  const { faces, crosses } = streetsAround(buildings, streets, wet);

  /** Only buildings that recorded a field can lend it, so each field gets its own index of them. */
  const recorded = new Map<Attribute, Grid<number>>();
  const indexOf = (key: Attribute) => {
    let grid = recorded.get(key);
    if (!grid) {
      grid = new Grid<number>(30);
      for (const [i, b] of buildings.entries()) if (b.record[key]?.basis === "observed") grid.insert(b.cx, b.cz, b.cx, b.cz, i);
      recorded.set(key, grid);
    }
    return grid;
  };
  /** Comparable buildings that recorded `key`: first on the same street side, then around, nearest first. */
  const donors = (i: number, key: Attribute, also = (_k: number) => true): { from: number[]; where: "street" | "area" } | null => {
    const b = buildings[i];
    const has = (k: number) => k !== i && buildings[k].record[key]?.basis === "observed" && comparable(b, buildings[k]) && also(k);
    const near = [...indexOf(key).query(b.cx, b.cz, AREA_REACH)]
      .filter((k) => has(k) && span(buildings[k].cx - b.cx, buildings[k].cz - b.cz) <= AREA_REACH && !crosses(b, buildings[k]))
      .sort((p, q) => span(buildings[p].cx - b.cx, buildings[p].cz - b.cz) - span(buildings[q].cx - b.cx, buildings[q].cz - b.cz) || p - q);
    const face = faces[i];
    const street = face ? near.filter((k) => faces[k]?.key === face.key && span(buildings[k].cx - b.cx, buildings[k].cz - b.cz) <= FACE_REACH) : [];
    if (street.length >= FACE_MIN) return { from: street, where: "street" };
    if (near.length >= AREA_MIN) return { from: near, where: "area" };
    return null;
  };

  const mode = (list: number[], key: Attribute) => {
    const counts = new Map<string, number>();
    for (const k of list) {
      const v = String(buildings[k].record[key]!.value);
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    return [...counts.entries()].sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1))[0][0];
  };

  return buildings.map((b, i) => {
    const facts: Array<[Attribute, Fact<never>]> = [];
    const face = faces[i];
    // A street side's own seed, so every building along it makes the same unrecorded choices.
    const faceRng = new Rng(face ? hash32(face.road, face.side, 31) ^ hash32(Math.round(streets[face.road].line[0].x), Math.round(streets[face.road].line[0].z), 7) : b.seed ^ 0x51ed27);
    const own = new Rng((b.seed ^ 0x7f4a7c15) >>> 0);
    const odd = own.chance(EXCEPTION);
    const say = (key: Attribute, value: unknown, basis: Fact<unknown>["basis"], source: string, confidence: number) =>
      facts.push([key, { value, basis, source, confidence } as Fact<never>]);

    if (!b.record.wallColour) {
      const d = donors(i, "wallColour");
      if (d) {
        const k = d.from[Math.floor(own.next() * d.from.length)];
        say("wallColour", buildings[k].record.wallColour!.value, "inferred", `${d.where === "street" ? "same street side" : "buildings around"}, ${d.from.length} recorded`, d.where === "street" ? 0.4 : 0.3);
      } else {
        const pair = [faceRng.pick(region.walls), faceRng.pick(region.walls)];
        say("wallColour", odd ? own.pick(region.walls) : own.pick(pair), "default", "regional palette, by street side", 0);
      }
    }
    let shape = b.record.roofShape?.value;
    if (!shape) {
      const d = donors(i, "roofShape");
      if (d) say("roofShape", (shape = mode(d.from, "roofShape")), "inferred", `${d.where === "street" ? "same street side" : "buildings around"}, ${d.from.length} recorded`, d.where === "street" ? 0.4 : 0.3);
    }
    const kind = pitched(shape);
    if (!b.record.roofColour && kind !== undefined) {
      const d = donors(i, "roofColour", (k) => pitched(buildings[k].record.roofShape?.value) === kind);
      if (d) say("roofColour", mode(d.from, "roofColour"), "inferred", `${d.where === "street" ? "same street side" : "buildings around"}, ${d.from.length} recorded`, d.where === "street" ? 0.4 : 0.3);
    }
    const pick = (r: Rng) => {
      const balconied = r.chance(region.balconies);
      return {
        shutters: r.chance(region.shutters),
        balconies: balconied ? (r.chance(0.4) ? "all" : "some") : "none",
        boxes: r.chance(region.flowerBoxes),
        climbers: r.chance(region.climbers),
        accent: r.pick(region.accents),
        roofRoll: r.next(),
        roofTone: r.next(),
      } satisfies Style;
    };
    const style = pick(odd ? own : faceRng);
    return { facts, style };
  });
}

/** A building for the height rule: where it is, how big, what kind, and its own measured height if it has one. */
export type HeightSite = { cx: number; cz: number; area: number; cls: string; measured: number | null };
/** What comparable measured neighbours agree on, and how much of the comparable street or block they cover. */
export type Alike = { value: number; n: number; spread: number; share: number; where: "street" | "area" };
export type HeightRule = {
  /** Neighbours within this distance, never across a main road, a railway or water. */
  reach: number;
  /** Largest footprint ratio between comparable buildings, either way. */
  ratio: number;
  /** Measured comparable neighbours needed on the same street side, or else in the blocks around. */
  street: number;
  area: number;
  /** Share of the comparable buildings around that must be measured, so a few tagged landmarks do not speak for the rest. */
  share: number;
  /** Agreement: the middle half of their heights within this share of the median, and never tighter than `floor` metres. */
  spread: number;
  floor: number;
  /** An accepted estimate this far from what the neighbours agree on is kept: in metres, and as a share of the median. */
  veto: { metres: number; share: number } | null;
};
export const HEIGHT_RULE: HeightRule = { reach: 80, ratio: 2, street: 4, area: 6, share: 0.3, spread: 0.25, floor: 1.5, veto: { metres: 6, share: 0.5 } };

/**
 * For each building, the height that genuinely comparable measured neighbours agree on: similar footprint, same
 * recorded class, close by, same street side first, never across a barrier, and only where measurements cover a fair
 * share of those buildings. Only measured heights take part; estimates and borrowed heights never do. A building's own
 * measurement is not counted for itself, so the same function serves the room and the held-out evaluation.
 */
export function alikeHeights(sites: HeightSite[], streets: LocalStreet[], wet: (x: number, z: number) => boolean, rule: HeightRule = HEIGHT_RULE): Array<Alike | null> {
  const { faces, crosses } = streetsAround(sites, streets, wet);
  const all = new Grid<number>(30);
  const measured = new Grid<number>(30);
  sites.forEach((b, i) => {
    all.insert(b.cx, b.cz, b.cx, b.cz, i);
    if (b.measured !== null) measured.insert(b.cx, b.cz, b.cx, b.cz, i);
  });
  const alike = (a: HeightSite, b: HeightSite) => b.area <= a.area * rule.ratio && b.area * rule.ratio >= a.area && a.cls === b.cls;
  const quantile = (v: number[], q: number) => v[Math.min(v.length - 1, Math.floor(q * v.length))];
  return sites.map((b, i) => {
    const near = (k: number) => k !== i && span(sites[k].cx - b.cx, sites[k].cz - b.cz) <= rule.reach && alike(b, sites[k]);
    // Most buildings have too few measured neighbours to say anything; those are settled without the costlier checks.
    const voices = [...measured.query(b.cx, b.cz, rule.reach)].filter(near);
    if (voices.length < Math.min(rule.street, rule.area)) return null;
    const pool = [...all.query(b.cx, b.cz, rule.reach)].filter((k) => near(k) && !crosses(b, sites[k])).sort((p, q) => p - q);
    const face = faces[i];
    const street = face ? pool.filter((k) => faces[k]?.key === face.key) : [];
    const pick = (group: number[], least: number, where: Alike["where"]): Alike | null => {
      const heights = group.filter((k) => sites[k].measured !== null).map((k) => sites[k].measured!).sort((p, q) => p - q);
      if (heights.length < least || heights.length < rule.share * group.length) return null;
      const value = quantile(heights, 0.5);
      const spread = quantile(heights, 0.75) - quantile(heights, 0.25);
      if (spread > Math.max(rule.floor, rule.spread * value)) return null;
      return { value, n: heights.length, spread, share: heights.length / group.length, where };
    };
    return pick(street, rule.street, "street") ?? pick(pool, rule.area, "area");
  });
}

/** Whether agreeing neighbours outrank a building's accepted estimate. They do, unless a veto says the estimate saw something else. */
export function neighboursWin(alike: Alike, estimate: number | null, rule: HeightRule = HEIGHT_RULE) {
  if (estimate === null || !rule.veto) return true;
  return Math.abs(estimate - alike.value) <= Math.max(rule.veto.metres, rule.veto.share * alike.value);
}

function intersects(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) {
  const d1 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx);
  const d2 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
  const d3 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  const d4 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

import { describe, expect, it } from "vitest";
import type { BuildingRecord } from "./evidence.ts";
import { HEIGHT_RULE, alikeHeights, neighboursWin, resolveLocal, type HeightSite, type LocalInput, type LocalStreet } from "./neighbourhood.ts";
import { regionFor } from "./region.ts";

const region = regionFor(45, 10, 50);
const seen = (value: string) => ({ value, basis: "observed" as const, source: "survey", confidence: 0.9 });
const house = (cx: number, cz: number, seed: number, record: BuildingRecord = {}): LocalInput => ({
  cx, cz, area: 90, seed, record: { height: { value: 7, basis: "observed", source: "survey", confidence: 0.9 }, ...record },
});
const street = (z: number, cls = "residential"): LocalStreet => ({ line: [{ x: -300, z }, { x: 300, z }], cls, foot: false, rail: false });
const dry = () => false;
const fact = (r: ReturnType<typeof resolveLocal>[number], key: string) => r.facts.find(([k]) => k === key)?.[1];

describe("local evidence", () => {
  it("keeps a uniform terrace uniform", () => {
    const row = Array.from({ length: 8 }, (_, i) => house(i * 7, 10, i + 1, i % 3 === 2 ? {} : { wallColour: seen("#d9c7a4") }));
    const out = resolveLocal(row, [street(0)], region, dry);
    for (const [i, r] of out.entries()) if (i % 3 === 2) expect(fact(r, "wallColour")).toMatchObject({ value: "#d9c7a4", basis: "inferred" });
  });

  it("changes only the roof whose record changed", () => {
    const town = (first: string) =>
      Array.from({ length: 9 }, (_, i) => house(i * 7, 10, i + 1, i === 8 ? {} : { roofShape: seen("gabled"), roofColour: seen(i === 0 ? first : "#b5563a") }));
    const a = resolveLocal(town("#b5563a"), [street(0)], region, dry);
    const b = resolveLocal(town("#44546a"), [street(0)], region, dry);
    expect(b).toEqual(a);
    expect(fact(b[8], "roofColour")).toMatchObject({ value: "#b5563a" });
  });

  it("never lends a tiled roof's colour to a flat one, and leaves an unknown roof's colour to its form", () => {
    const row = Array.from({ length: 10 }, (_, i) => house(i * 7, 10, i + 1, i >= 8 ? { roofShape: seen(i === 8 ? "flat" : "gabled") } : { roofShape: seen("gabled"), roofColour: seen("#b5563a") }));
    const out = resolveLocal(row, [street(0)], region, dry);
    expect(fact(out[8], "roofColour")).toBeUndefined();
    expect(fact(out[9], "roofColour")).toMatchObject({ value: "#b5563a", basis: "inferred" });
    const bare = resolveLocal(Array.from({ length: 6 }, (_, i) => house(i * 7, 10, i + 1)), [street(0)], region, dry);
    expect(bare.every((r) => fact(r, "roofColour") === undefined)).toBe(true);
  });

  it("keeps two blocks of one city distinct across a main road", () => {
    const north = Array.from({ length: 10 }, (_, i) => house((i % 5) * 9, -45 - Math.floor(i / 5) * 9, i + 1, { wallColour: seen("#f4f1ea") }));
    const south = Array.from({ length: 10 }, (_, i) => house((i % 5) * 9, 45 + Math.floor(i / 5) * 9, i + 21, { wallColour: seen("#e8c766") }));
    const open = [house(18, -36, 99), house(18, 36, 98)];
    const out = resolveLocal([...north, ...south, ...open], [street(0, "primary")], region, dry);
    expect(fact(out[20], "wallColour")).toMatchObject({ value: "#f4f1ea" });
    expect(fact(out[21], "wallColour")).toMatchObject({ value: "#e8c766" });
  });

  it("labels a street side's style as a default where nothing nearby was recorded, and keeps it along the side", () => {
    const row = Array.from({ length: 12 }, (_, i) => house(i * 7, 10, i + 1));
    const out = resolveLocal(row, [street(0)], region, dry);
    expect(out.every((r) => fact(r, "wallColour")?.basis === "default")).toBe(true);
    const styles = out.map((r) => JSON.stringify(r.style));
    const common = styles.filter((s) => s === styles.sort((p, q) => styles.filter((x) => x === q).length - styles.filter((x) => x === p).length)[0]).length;
    expect(common).toBeGreaterThanOrEqual(8);
  });

  describe("measured neighbours", () => {
    const site = (cx: number, cz: number, measured: number | null, more: Partial<HeightSite> = {}): HeightSite => ({ cx, cz, area: 90, cls: "", measured, ...more });
    const terrace = (cz: number, h: (i: number) => number | null) => Array.from({ length: 8 }, (_, i) => site(i * 8, cz, h(i)));

    it("lends what a measured terrace agrees on, and never counts a building's own measurement", () => {
      const row = terrace(10, (i) => (i === 3 ? null : 9 + (i % 2) * 0.5));
      const out = alikeHeights(row, [street(0)], dry);
      expect(out[3]).toMatchObject({ where: "street", n: 7 });
      expect(out[3]!.value).toBe(9);
      const alone = alikeHeights([site(0, 10, 30), ...terrace(10, () => null).slice(1)], [street(0)], dry);
      expect(alone[0]).toBeNull();
    });

    it("never reaches across a main road, or to another kind or size of building", () => {
      const south = terrace(10, () => 9);
      expect(alikeHeights([site(28, -10, null), ...south], [street(0, "primary")], dry)[0]).toBeNull();
      expect(alikeHeights([site(28, 3, null, { cls: "commercial" }), ...south], [street(0)], dry)[0]).toBeNull();
      expect(alikeHeights([site(28, 3, null, { area: 400 }), ...south], [street(0)], dry)[0]).toBeNull();
    });

    it("stays quiet where a few measured buildings stand among many unmeasured ones, or where they disagree", () => {
      const sparse = Array.from({ length: 24 }, (_, i) => site((i % 12) * 8, 10 + Math.floor(i / 12) * 12, i % 4 === 0 ? 9 : null));
      expect(alikeHeights([site(40, 4, null), ...sparse], [street(0)], dry)[0]).toBeNull();
      const mixed = terrace(10, (i) => (i === 3 ? null : [6, 14, 7, 0, 20, 9, 30, 12][i]));
      expect(alikeHeights(mixed, [street(0)], dry)[3]).toBeNull();
    });

    it("keeps an estimate that saw something very different, and only then", () => {
      const a = { value: 9, n: 7, spread: 0.5, share: 1, where: "street" as const };
      expect(neighboursWin(a, 40)).toBe(false);
      expect(neighboursWin(a, 11)).toBe(true);
      expect(neighboursWin(a, null)).toBe(true);
      expect(neighboursWin(a, 40, { ...HEIGHT_RULE, veto: null })).toBe(true);
    });
  });
});

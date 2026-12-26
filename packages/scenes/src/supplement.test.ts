import { describe, expect, it } from "vitest";
import { pointInRing, ringBounds } from "@somewhere/shared";
import { supplement, touches, type Way } from "./supplement.ts";
import type { FoundFootprint } from "./tiles.ts";

const box = (x: number, z: number, w: number, d: number) => [{ x, z }, { x: x + w, z }, { x: x + w, z: z + d }, { x, z: z + d }];
const print = (pts: Array<{ x: number; z: number }>) => {
  const ring = new Float32Array(pts.flatMap((p) => [p.x, p.z]));
  return { ring, ...ringBounds(ring) };
};
const seen = (id: string, outer: Array<{ x: number; z: number }>, more: Partial<FoundFootprint> = {}): FoundFootprint => ({ id, part: false, of: "", source: 1, confidence: 0, clipped: false, facts: {}, outer, ...more });
const run = (found: FoundFootprint[], existing: ReturnType<typeof print>[] = [], ways: Way[] = []) => supplement(found, existing, ways, [], () => true);
const street: Way = { line: [{ x: -50, z: 0 }, { x: 50, z: 0 }], reach: 3 };

describe("supplementary footprints", () => {
  it("adds a building the basemap lacks, exactly as recorded", () => {
    const { accepted } = run([seen("a", box(0, 10, 8, 12))], [print(box(20, 10, 8, 12))]);
    expect(accepted).toHaveLength(1);
    expect(accepted[0].ring).toHaveLength(4);
    expect(print(accepted[0].ring)).toMatchObject({ minX: 0, maxX: 8, minZ: 10, maxZ: 22 });
  });

  it("never doubles a building that is already mapped, even when the outlines disagree a little", () => {
    const { accepted, rejected } = run([seen("a", box(1, 11, 8, 12)), seen("b", box(-10, 0, 60, 60))], [print(box(0, 10, 8, 12))]);
    expect(accepted).toHaveLength(0);
    expect(rejected).toEqual({ "already mapped": 2 });
  });

  it("draws in a neighbour that leans over by a hand's width, and leaves the mapped one alone", () => {
    const mapped = print(box(0, 10, 8, 12));
    const { accepted } = run([seen("a", box(7.6, 10, 8, 12))], [mapped]);
    expect(accepted).toHaveLength(1);
    expect(touches(print(accepted[0].ring), mapped)).toBe(false);
  });

  it("keeps roads open: trims a small intrusion, turns away a house standing on the street", () => {
    const { accepted, rejected } = run([seen("a", box(0, 2, 8, 12)), seen("b", box(20, -5, 8, 10))], [], [street]);
    expect(accepted.map((a) => a.from.id)).toEqual(["a"]);
    expect(print(accepted[0].ring).minZ).toBeCloseTo(3, 1);
    expect(rejected).toEqual({ road: 1 });
  });

  it("does not let a dead end cut the house behind it in half", () => {
    const { accepted } = run([seen("a", box(-6, 52, 12, 10))], [], [{ line: [{ x: 0, z: 0 }, { x: 0, z: 50 }], reach: 3 }]);
    expect(accepted).toHaveLength(1);
    expect(print(accepted[0].ring)).toMatchObject({ minX: -6, maxX: 6 });
  });

  it("draws a building recorded in parts as its parts, never twice", () => {
    const parent = seen("p0000000000a.k", box(0, 10, 20, 12));
    const parts = [seen("q1", box(0, 10, 10, 12), { part: true, of: "p0000000000a" }), seen("q2", box(10, 10, 10, 12), { part: true, of: "p0000000000a" })];
    const { accepted, rejected } = run([parent, ...parts]);
    expect(accepted.map((a) => a.from.id).sort()).toEqual(["q1", "q2"]);
    expect(rejected).toEqual({ "drawn as parts": 1 });
  });

  it("keeps a building around a part that covers only some of it, and says so", () => {
    const parent = seen("p0000000000b.k", box(0, 10, 30, 20));
    const tower = seen("t1", box(5, 15, 8, 8), { part: true, of: "p0000000000b" });
    const { accepted } = run([parent, tower]);
    expect(accepted.map((a) => [a.from.id, a.parts]).sort()).toEqual([["p0000000000b.k", 1], ["t1", 0]]);
  });

  it("turns away doubtful detections and specks", () => {
    expect(run([seen("a", box(0, 0, 8, 8), { confidence: 66 }), seen("b", box(20, 0, 3, 3)), seen("c", box(40, 0, 30, 1.5))]).rejected).toEqual({ unsure: 1, tiny: 2 });
  });

  it("settles two surveys the same way in any order, preferring people over detectors", () => {
    const found = [
      seen("a", box(0, 0, 10, 10)), seen("b", box(2, 1, 10, 10), { source: 0 }), seen("c", box(30, 0, 10, 10)), seen("d", box(39.8, 0, 6, 10)),
      seen("e", box(60, 0, 5, 10), { clipped: true }), seen("e", box(60, 0, 12, 10)),
    ];
    const town = (list: FoundFootprint[]) => run(list).accepted.map((a) => [a.from.id, a.ring] as const).sort((p, q) => (p[0] < q[0] ? -1 : 1));
    const one = town(found);
    expect(one.map(([id]) => id)).toEqual(["b", "c", "d", "e"]);
    expect(print(one[3][1]).maxX).toBe(72);
    expect(town([...found].reverse())).toEqual(one);
    const rings = one.map(([, r]) => print(r));
    for (const a of rings) for (const b of rings) if (a !== b) expect(touches(a, b)).toBe(false);
    expect(pointInRing(5, 5, rings[0].ring)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { frontage } from "./frontage.ts";
import { FootprintIndex, RoadIndex } from "./spatial.ts";
import type { LocalPoint } from "./tiles.ts";

const box = (x: number, z: number, w: number, d: number): LocalPoint[] => [{ x, z }, { x: x + w, z }, { x: x + w, z: z + d }, { x, z: z + d }];
const shape = (ring: LocalPoint[]) => ({
  ring: new Float32Array(ring.flatMap((p) => [p.x, p.z])),
  minX: Math.min(...ring.map((p) => p.x)), maxX: Math.max(...ring.map((p) => p.x)),
  minZ: Math.min(...ring.map((p) => p.z)), maxZ: Math.max(...ring.map((p) => p.z)),
});
const road = (a: LocalPoint, b: LocalPoint, foot = false) => ({ a, b, half: foot ? 1 : 3, cls: foot ? "path" : "minor", foot });

function classify(outer: LocalPoint[], others: LocalPoint[][], roads: ReturnType<typeof road>[], entrances: LocalPoint[] = []) {
  const footprints = new FootprintIndex();
  const own = shape(outer);
  footprints.add(own);
  for (const o of others) footprints.add(shape(o));
  const roadIndex = new RoadIndex();
  for (const r of roads) roadIndex.add(r);
  const design = { eaves: 9, floors: 3, storey: 3, roof: { form: "flat" as const, rise: 0, quad: null, recorded: false } };
  const b = { seed: 11, outer, minHeight: 0, height: 9, area: 75, footprint: own, design };
  return frontage({ footprints, roadIndex, entrances }, b);
}

describe("street frontage", () => {
  it("gives an attached narrow home one street face, two party walls and a back", () => {
    const f = classify(box(0, 0, 5, 15), [box(-5, 0, 5, 15), box(5, 0, 5, 15)], [road({ x: -40, z: -6 }, { x: 40, z: -6 })]);
    expect(f.walls.map((w) => w.side)).toEqual(["street", "party", "rear", "party"]);
    expect(f.door).not.toBeNull();
    expect(f.door!.z).toBeLessThan(0);
  });

  it("gives a corner plot two street faces", () => {
    const f = classify(box(0, 0, 10, 10), [], [road({ x: -40, z: -6 }, { x: 40, z: -6 }), road({ x: -6, z: -40 }, { x: -6, z: 40 })]);
    expect(f.walls.filter((w) => w.side === "street")).toHaveLength(2);
    expect(f.walls.filter((w) => w.side === "street").map((w) => [w.nx, w.nz])).toEqual(expect.arrayContaining([[-0, -1], [-1, 0]].map(([x, z]) => [expect.closeTo(x), expect.closeTo(z)])));
  });

  it("puts the door in line with a mapped gate in front of it", () => {
    const street = [road({ x: -40, z: -12 }, { x: 40, z: -12 })];
    const plain = classify(box(0, 0, 14, 10), [], street);
    const usual = plain.door!.x;
    const gated = classify(box(0, 0, 14, 10), [], street, [{ x: usual + 2.5, z: -6 }]);
    expect(Math.abs(gated.door!.x - (usual + 2.5))).toBeLessThan(Math.abs(plain.door!.x - (usual + 2.5)));
    const far = classify(box(0, 0, 14, 10), [], street, [{ x: usual + 6, z: -6 }]);
    expect(far.door).toEqual(plain.door);
  });

  it("never lets a house behind another see the street through it", () => {
    const street = road({ x: -40, z: -6 }, { x: 40, z: -6 });
    const behind = classify(box(0, 0, 10, 8), [box(-2, -4, 14, 3)], [street]);
    expect(behind.walls.filter((w) => w.side === "street")).toHaveLength(0);
    const lane = road({ x: 19, z: -40 }, { x: 19, z: 40 });
    const turned = classify(box(0, 0, 10, 8), [box(-2, -4, 14, 3)], [street, lane]);
    expect(turned.walls[turned.front].nx).toBeCloseTo(1);
  });

  it("finds a footway along the back, and never fronts a building onto it when a street is near", () => {
    const f = classify(box(0, 0, 5, 15), [box(-5, 0, 5, 15), box(5, 0, 5, 15)], [road({ x: -40, z: -6 }, { x: 40, z: -6 }), road({ x: -40, z: 16.5 }, { x: 40, z: 16.5 }, true)]);
    const back = f.walls.find((w) => w.side === "rear")!;
    expect(back.access).toBe(true);
    expect(f.walls[f.front].nz).toBeCloseTo(-1);
  });
});

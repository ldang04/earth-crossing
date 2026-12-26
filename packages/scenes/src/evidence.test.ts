import { describe, expect, it } from "vitest";
import { best, settleFacts, type Facts } from "./evidence.ts";
import { RecordIndex, usualHeight } from "./records.ts";
import { readStudy, type FoundFootprint } from "./tiles.ts";
import { BASEMAP, complete, designOf } from "./design.ts";
import { regionFor } from "./region.ts";
import { planBoundaries, type BoundaryInput } from "./boundaries.ts";
import { FootprintIndex, RoadIndex } from "./spatial.ts";
import type { FoundLine } from "./tiles.ts";

const region = regionFor(45, 10, 50);
const box = (x: number, z: number, w: number, d: number) => [{ x, z }, { x: x + w, z }, { x: x + w, z: z + d }, { x, z: z + d }];
const plan = { ring: box(0, 0, 10, 14), area: 140, holes: 0, seed: 7, minHeight: 0 };

describe("building records", () => {
  it("prefers what somebody observed over a confident estimate", () => {
    const fact = best([
      { value: 30, basis: "estimated", source: "model", confidence: 0.9 },
      { value: 12, basis: "observed", source: "survey", confidence: 0.6 },
    ]);
    expect(fact?.value).toBe(12);
  });

  it("draws a recorded floor count and roof shape, whatever the basemap's height says", () => {
    const facts: Facts = { floors: [{ value: 3, basis: "observed", source: "OpenStreetMap", confidence: 0.85 }], roofShape: [{ value: "hipped", basis: "observed", source: "OpenStreetMap", confidence: 0.85 }] };
    facts.height = [{ value: 15, basis: "estimated", source: BASEMAP, confidence: 0.6 }];
    const record = settleFacts(facts);
    const design = designOf(plan, record, region);
    expect(design.floors).toBe(3);
    expect(design.eaves).toBeCloseTo(9.3);
    expect(design.roof).toMatchObject({ form: "hipped", recorded: true });
    const done = complete(record, design);
    expect(done.height).toMatchObject({ basis: "estimated", value: Math.round((design.eaves + design.roof.rise) * 10) / 10 });
    expect(done.floors?.basis).toBe("observed");
  });

  it("keeps a surveyed height to the ridge", () => {
    const record = settleFacts({ height: [{ value: 20, basis: "observed", source: "survey", confidence: 0.95 }], roofShape: [{ value: "gabled", basis: "observed", source: "survey", confidence: 0.9 }] });
    const design = designOf(plan, record, region);
    expect(design.eaves + design.roof.rise).toBeCloseTo(20);
  });

  it("draws a recorded floor count over an imagery estimate, and notes the estimate it set aside", () => {
    const record = settleFacts({
      floors: [{ value: 2, basis: "observed", source: "OpenStreetMap", confidence: 0.85 }],
      height: [{ value: 18, basis: "estimated", source: "Open Buildings", confidence: 0.5 }],
    });
    const design = designOf(plan, record, region);
    expect(design.floors).toBe(2);
    expect(design.eaves).toBeCloseTo(6.2);
    expect(complete(record, design).height?.note).toMatch(/set aside 18 m from Open Buildings/);
  });

  it("uses an imagery estimate where nothing better is known, and a tagged height over it", () => {
    const outer = box(0, 0, 10, 14);
    const shape = { ring: new Float32Array(outer.flatMap((p) => [p.x, p.z])), minX: 0, maxX: 10, minZ: 0, maxZ: 14 };
    const found: FoundFootprint = { id: "0123456789ab.k", part: false, of: "", source: 0, confidence: 0, clipped: false, facts: {}, outer };
    const records = new RecordIndex();
    records.add(found, shape, 140);
    records.enrich("0123456789ab", "height", { value: 11, basis: "estimated", source: "Open Buildings", confidence: 0.45 });
    expect(settleFacts(records.factsOf(found)).height).toMatchObject({ value: 11, source: "Open Buildings" });
    expect(found.facts).toEqual({});
    const tagged = settleFacts({ ...records.factsOf(found), height: [...records.factsOf(found).height!, { value: 9, basis: "estimated", source: BASEMAP, confidence: 0.6 }] });
    expect(tagged.height?.source).toBe(BASEMAP);
  });

  it("hides only the recorded fields a study names, and keeps what reference records add", () => {
    const outer = box(0, 0, 10, 14);
    const shape = { ring: new Float32Array(outer.flatMap((p) => [p.x, p.z])), minX: 0, maxX: 10, minZ: 0, maxZ: 14 };
    const facts = { roofShape: [{ value: "gabled", basis: "observed" as const, source: "OpenStreetMap", confidence: 0.85 }], floors: [{ value: 3, basis: "observed" as const, source: "OpenStreetMap", confidence: 0.85 }] };
    const found: FoundFootprint = { id: "0123456789ab.k", part: false, of: "", source: 0, confidence: 0, clipped: false, facts, outer };
    const study = readStudy("hide=roofShape, nonsense; records=street")!;
    expect([...study.hide]).toEqual(["roofShape"]);
    expect(study.records).toBe(true);
    const records = new RecordIndex(study.hide);
    records.add(found, shape, 140);
    expect(settleFacts(records.factsOf(found))).toMatchObject({ floors: { value: 3 } });
    expect(settleFacts(records.factsOf(found)).roofShape).toBeUndefined();
    records.enrich("0123456789ab", "roofShape", { value: "hipped", basis: "observed", source: "study record", confidence: 1 });
    expect(settleFacts(records.factsOf(found)).roofShape?.value).toBe("hipped");
    expect(readStudy(null)).toBeNull();
  });

  it("borrows a height only from similar neighbours that agree, and never a tower's", () => {
    const houses = [7, 7.5, 6.8, 7.2].map((height, i) => ({ x: i * 12, z: 20, area: 120, height }));
    expect(usualHeight(0, 0, 110, houses)).toMatchObject({ value: 7.2, basis: "inferred" });
    const towers = [60, 62, 58, 61].map((height, i) => ({ x: i * 12, z: 20, area: 120, height }));
    expect(usualHeight(0, 0, 110, towers)).toMatchObject({ value: 6, basis: "default" });
    const mixed = [4, 30, 9, 50].map((height, i) => ({ x: i * 12, z: 20, area: 120, height }));
    expect(usualHeight(0, 0, 110, mixed).basis).toBe("default");
  });
});

describe("property boundaries", () => {
  const wall = (pts: Array<{ x: number; z: number }>): FoundLine => ({ cls: "wall", height: 0, material: "", line: [...pts, pts[0]] });
  const plot = (lines: FoundLine[], roads = new RoadIndex(), footprints = new FootprintIndex(), more: Partial<BoundaryInput> = {}) =>
    planBoundaries({ lines, gates: [], doors: [], driveEnds: [], roads, footprints, waters: [], inChunk: () => true, seed: () => 1, firstId: 100, ...more });
  const length = (b: ReturnType<typeof plot>) => b.pieces.reduce((n, p) => n + Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z), 0);

  it("draws a wall two plots share only once", () => {
    const shared = plot([wall(box(0, 0, 20, 20)), wall(box(20, 0, 20, 20))]);
    const alone = plot([wall(box(0, 0, 20, 20))]);
    expect(Math.abs(length(shared) - length(alone) * 1.75)).toBeLessThan(1);
  });

  it("opens a wall where a road crosses it", () => {
    const roads = new RoadIndex();
    roads.add({ a: { x: 10, z: -10 }, b: { x: 10, z: 30 }, half: 2, cls: "residential", foot: false });
    const b = plot([wall(box(0, 0, 20, 20))], roads);
    expect(b.gates.filter((g) => g.basis === "inferred")).toHaveLength(0);
    expect(b.pieces.some((p) => Math.min(p.a.x, p.b.x) < 10 && Math.max(p.a.x, p.b.x) > 10)).toBe(false);
  });

  it("gives a plot closed all round one inferred gate, on the side nearest a road", () => {
    const roads = new RoadIndex();
    roads.add({ a: { x: -10, z: -6 }, b: { x: 30, z: -6 }, half: 3, cls: "residential", foot: false });
    const b = plot([wall(box(0, 0, 20, 20))], roads);
    const gates = b.gates.filter((g) => g.basis === "inferred");
    expect(gates).toHaveLength(1);
    expect(gates[0].z).toBeCloseTo(0, 1);
    expect(length(b)).toBeCloseTo(80 - gates[0].width, 0);
  });

  it("opens a closed plot in front of the door, and the walk from the door to the street is clear", () => {
    const roads = new RoadIndex();
    roads.add({ a: { x: 26, z: -30 }, b: { x: 26, z: 50 }, half: 3, cls: "residential", foot: false });
    roads.add({ a: { x: -30, z: -16 }, b: { x: 50, z: -16 }, half: 3, cls: "residential", foot: false });
    const door = { x: 6, z: 6, nx: 0, nz: -1 };
    const b = plot([wall(box(0, 0, 20, 20))], roads, new FootprintIndex(), { doors: [door] });
    const gates = b.gates.filter((g) => g.basis === "inferred");
    expect(gates).toMatchObject([{ why: "door" }]);
    expect(gates[0].z).toBeCloseTo(0, 1);
    expect(Math.abs(gates[0].x - door.x)).toBeLessThan(0.5);
    for (let z = door.z; z > -13; z -= 0.1) expect(b.index.hits(door.x, z, 0.3)).toBe(false);
  });

  it("opens the wall for a driveway that ends just outside it, and tells it apart", () => {
    const roads = new RoadIndex();
    roads.add({ a: { x: -10, z: -6 }, b: { x: 30, z: -6 }, half: 3, cls: "residential", foot: false });
    const b = plot([wall(box(0, 0, 20, 20))], roads, new FootprintIndex(), { driveEnds: [{ x: -2, z: 12 }] });
    expect(b.gates.map((g) => g.why)).toEqual(["driveway"]);
    expect(b.gates[0].x).toBeCloseTo(0, 1);
  });

  it("stops at a building instead of running through it", () => {
    const footprints = new FootprintIndex();
    const ring = new Float32Array([5, 15, 15, 15, 15, 25, 5, 25]);
    footprints.add({ ring, minX: 5, maxX: 15, minZ: 15, maxZ: 25 });
    const roads = new RoadIndex();
    roads.add({ a: { x: -10, z: -6 }, b: { x: 30, z: -6 }, half: 3, cls: "residential", foot: false });
    const b = plot([wall(box(0, 0, 20, 20))], roads, footprints);
    expect(b.pieces.some((p) => p.a.z > 19 && p.b.z > 19 && Math.min(p.a.x, p.b.x) < 14 && Math.max(p.a.x, p.b.x) > 6)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { createOrigin, parseCoordinateQuery, project, unproject, span } from "./geo.ts";
import { findSpawn } from "./spawn.ts";
import { CollisionWorld } from "./collisionWorld.ts";
import { GROUND_SEGS } from "./ground.ts";
import { quantizeInput, stepMovement } from "./movement.ts";
import type { CollisionPayload } from "./types.ts";

const square = (x: number, z: number, r: number) => ({
  ring: new Float32Array([x - r, z - r, x + r, z - r, x + r, z + r, x - r, z + r]),
  minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, height: 8, top: 8, id: 1,
});

function world(patch: Partial<CollisionPayload> = {}) {
  const w = new CollisionWorld();
  w.add({
    cx: 0, cz: 0, heights: new Float32Array((GROUND_SEGS + 1) ** 2), waterHeights: null, buildings: [square(20, 20, 2)], waters: [],
    circles: new Float32Array([40, 40, 0.2]), doors: new Float32Array(), bridges: new Float32Array(), decks: new Float32Array(), maxSlope: 0, roads: [], ...patch,
  });
  return w;
}

describe("projection", () => {
  it("uses +X east and -Z north", () => {
    const origin = createOrigin(46.5, 12.1, "test");
    expect(project(origin, 46.501, 12.1).z).toBeLessThan(0);
    const east = project(origin, 46.5, 12.101);
    expect(east.x).toBeGreaterThan(0);
    expect(unproject(origin, east.x, 0).lon).toBeCloseTo(12.101, 6);
  });
  it("parses coordinate queries", () => {
    expect(parseCoordinateQuery("35.6595, 139.7005")).toEqual({ lat: 35.6595, lon: 139.7005 });
    expect(parseCoordinateQuery("Cortina")).toBeNull();
  });
});

describe("collision world", () => {
  it("pushes the walker out of buildings and trunks", () => {
    const w = world();
    const a = w.resolve(20.5, 21.6, 0.28);
    expect(w.blocked(a.x, a.z, 0.27)).toBe(false);
    const b = w.resolve(40.1, 40, 0.28);
    expect(span(b.x - 40, b.z - 40)).toBeGreaterThanOrEqual(0.479);
  });
  it("starts at the nearest open street, facing along it", () => {
    const spawn = findSpawn(world({ buildings: [square(1, 1, 3)] }), [
      { x: 1, z: 1, dx: 1, dz: 0, walk: 1 },
      { x: 9, z: 1, dx: 1, dz: 0, walk: 1 },
    ]);
    expect(spawn.x).toBe(9);
    expect(spawn.yaw).toBeCloseTo(Math.PI / 2);
  });
  it("blocks water but lets a deck carry the walker over it", () => {
    const water = { rings: [square(60, 60, 10).ring], minX: 50, maxX: 70, minZ: 50, maxZ: 70 };
    expect(world({ waters: [water] }).inWater(60, 60)).toBe(true);
    expect(world({ waters: [water], bridges: new Float32Array([45, 60, 75, 60, 2]) }).inWater(60, 60)).toBe(false);
  });
});

describe("movement", () => {
  const run = () => {
    const w = world();
    const s = { x: 10, z: 20, vx: 0, vz: 0, yaw: 0 };
    for (let i = 0; i < 600; i++) stepMovement(s, quantizeInput(1, 0.03, i > 200), w);
    return s;
  };
  it("replays identically, so prediction and the server agree", () => {
    expect(run()).toEqual(run());
  });
  it("never passes through a wall", () => {
    const w = world();
    const s = { x: 10, z: 20, vx: 0, vz: 0, yaw: 0 };
    for (let i = 0; i < 900; i++) stepMovement(s, quantizeInput(1, 0, true), w);
    expect(s.x).toBeLessThan(18);
  });
});

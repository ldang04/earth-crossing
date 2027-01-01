import { describe, expect, it } from "vitest";
import { CollisionWorld, GROUND_SEGS, JOG_SPEED, RIDES, RIDE_KINDS, parkedCircles, quantizeInput, standing, stepMovement, type CollisionPayload, type MoveState, type Ride } from "./index.ts";

const world = (patch: (cx: number, cz: number) => Partial<CollisionPayload> = () => ({})) => {
  const w = new CollisionWorld();
  for (const cx of [-1, 0]) for (const cz of [-1, 0]) w.add({ cx, cz, heights: new Float32Array((GROUND_SEGS + 1) ** 2), waterHeights: null, buildings: [], waters: [], circles: new Float32Array(), doors: new Float32Array(), bridges: new Float32Array(), decks: new Float32Array(), maxSlope: 0, roads: [], ...patch(cx, cz) });
  return w;
};
const run = (w: CollisionWorld, s: MoveState, seconds: number, mx: number, mz: number, jog: boolean, kind: keyof typeof RIDES, each?: () => void, extra: Array<[number, number, number]> = []) => {
  const input = quantizeInput(mx, mz, jog);
  for (let i = 0; i < seconds * 60; i++) {
    stepMovement(s, input, w, extra, RIDES[kind]);
    each?.();
  }
  return s;
};
const speed = (s: MoveState) => Math.hypot(s.vx, s.vz);

describe("rides", () => {
  it.each(RIDE_KINDS)("a %s is quicker than running, and glides to a stop", (kind) => {
    const w = world();
    const s = run(w, standing(w, 0, 0), 4, 0, 1, false, kind);
    expect(speed(s)).toBeCloseTo(RIDES[kind].cruise, 0);
    run(w, s, 4, 0, 1, true, kind);
    expect(speed(s)).toBeCloseTo(RIDES[kind].fast, 0);
    expect(RIDES[kind].cruise).toBeGreaterThan(JOG_SPEED);
    const z = s.z;
    run(w, s, 0.3, 0, 0, false, kind);
    expect(speed(s)).toBeGreaterThan(3);
    run(w, s, 5, 0, 0, false, kind);
    expect(speed(s)).toBe(0);
    expect(s.z - z).toBeGreaterThan(4);
    expect(s.z - z).toBeLessThan(16);
  });

  it.each(RIDE_KINDS)("a %s only ever goes the way it points, and comes right about without getting lost", (kind) => {
    const w = world();
    const s = run(w, standing(w, 0, 0), 2, 0, 1, false, kind);
    let wide = 0;
    run(w, s, 2.5, 0, -1, false, kind, () => {
      wide = Math.max(wide, Math.abs(s.x));
      expect(Math.abs(s.vx * Math.cos(s.yaw) - s.vz * Math.sin(s.yaw))).toBeLessThan(1e-6);
    });
    expect(s.vz).toBeLessThan(-7);
    expect(wide).toBeGreaterThan(0.3);
    expect(wide).toBeLessThan(6);
  });

  it.each(RIDE_KINDS)("a %s keeps its front wheel out of things, and can always turn away from them", (kind) => {
    const w = world();
    const post: Array<[number, number, number]> = [-3, -2, -1, 0, 1, 2, 3].map((x) => [x, 10, 0.6]);
    const s = standing(w, 0, 0);
    run(w, s, 4, 0, 1, true, kind, () => {
      const nose = { x: s.x + Math.sin(s.yaw) * RIDES[kind].reach, z: s.z + Math.cos(s.yaw) * RIDES[kind].reach };
      for (const [x, z, r] of post) expect(Math.hypot(nose.x - x, nose.z - z)).toBeGreaterThan(r - 0.1);
    }, post);
    expect(s.z).toBeLessThan(10);
    run(w, s, 3, 0, -1, false, kind, undefined, post);
    expect(s.z).toBeLessThan(0);
  });

  it("rides off an edge, falls, and rolls on", () => {
    const heights = (_: number, cz: number) => {
      const h = new Float32Array((GROUND_SEGS + 1) ** 2);
      if (cz < 0) h.fill(4);
      return { heights: h };
    };
    const w = world(heights);
    const s = standing(w, -500, -40);
    let aloft = 0;
    run(w, s, 8, 0, 1, false, "bike", () => void (aloft += s.vy !== 0 ? 1 : 0));
    expect(aloft).toBeGreaterThan(5);
    expect(s.vy).toBe(0);
    expect(s.y).toBeCloseTo(0, 1);
    expect(s.z).toBeGreaterThan(20);
    expect(Math.abs(s.yaw)).toBeLessThan(0.01);
  });

  it("is only in the way while nobody is on it", () => {
    const ride: Ride = { id: "a", kind: "tandem", by: "x", x: 0, z: 0, yaw: 0, riders: [null, null] };
    expect(parkedCircles([ride])).toHaveLength(3);
    expect(parkedCircles([{ ...ride, riders: ["x", null] }])).toHaveLength(0);
  });
});

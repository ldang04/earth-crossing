import { describe, expect, it } from "vitest";
import { CollisionWorld, GROUND_SEGS, GROUND_STEP, PLAYER_RADIUS, WALK_SPEED, quantizeInput, standing, stepMovement, type CollisionPayload, type MoveState } from "./index.ts";

const N = GROUND_SEGS + 1;
const ground = (h: (x: number, z: number) => number) => new Float32Array(N * N).map((_, i) => h((i % N) * GROUND_STEP, Math.floor(i / N) * GROUND_STEP));
const worldOf = (patch: Partial<CollisionPayload>) => {
  const w = new CollisionWorld();
  w.add({
    cx: 0, cz: 0, heights: new Float32Array(N * N), waterHeights: null, buildings: [], waters: [], circles: new Float32Array(), doors: new Float32Array(), bridges: new Float32Array(), decks: new Float32Array(), maxSlope: 0, roads: [], ...patch,
  });
  return w;
};
/** A level strip from x0 to x1, twenty metres either side of z = 100. */
const deck = (x0: number, x1: number, y0: number, y1 = y0) => [x0, 100, x1, 100, 20, y0, y1];
const box = (x0: number, x1: number, top: number) => ({ ring: new Float32Array([x0, 80, x1, 80, x1, 120, x0, 120]), minX: x0, maxX: x1, minZ: 80, maxZ: 120, height: top, top, id: 1 });
type Keys = [mx: number, mz: number, jog?: boolean];
const run = (w: CollisionWorld, s: MoveState, ticks: number, keys: Keys | ((s: MoveState) => Keys), each?: (s: MoveState) => void) => {
  for (let i = 0; i < ticks; i++) {
    const [mx, mz, jog = false] = typeof keys === "function" ? keys(s) : keys;
    stepMovement(s, quantizeInput(mx, mz, jog), w);
    each?.(s);
  }
  return s;
};

describe("walking off things", () => {
  it("lands on the ground below, as far out as the walk carried them", () => {
    const w = worldOf({ decks: new Float32Array(deck(80, 100, 4)) });
    const s = standing(w, 97, 100);
    const heights: number[] = [];
    let edge = 0;
    // Keys are let go at the edge: momentum alone does the rest.
    run(w, s, 120, (q) => [q.vy === 0 && q.y > 0 ? 1 : 0, 0], (q) => {
      if (q.vy < 0) { edge ||= q.x; heights.push(q.y); }
    });
    expect(s).toMatchObject({ y: 0, vy: 0 });
    // Four metres down takes a little over 0.6 s, at walking pace, and a last step to come to rest.
    expect(s.x - edge).toBeGreaterThan(WALK_SPEED * 0.6);
    expect(s.x - edge).toBeLessThan(WALK_SPEED * 0.6 + 1);
    expect(heights.length / 60).toBeCloseTo(Math.sqrt((2 * 4) / 20), 1);
    expect(heights.every((y, i) => i === 0 || y < heights[i - 1]), "down all the way").toBe(true);
  });

  it("refuses the way back up, and slides along the wall instead", () => {
    const w = worldOf({ decks: new Float32Array(deck(80, 100, 0.7)) });
    const s = run(w, standing(w, 103, 100), 240, [-1, 0.4]);
    expect(s.x).toBeGreaterThan(100);
    expect(s.y).toBe(0);
    expect(s.z).toBeGreaterThan(105);
  });

  it("still steps up and down what a foot can manage", () => {
    const w = worldOf({ decks: new Float32Array(deck(80, 100, 0.5)) });
    const s = run(w, standing(w, 103, 100), 120, [-1, 0], (q) => expect(q.vy).toBe(0));
    expect(s.y).toBe(0.5);
    run(w, s, 180, [1, 0], (q) => expect(q.vy).toBe(0));
    expect(s.y).toBe(0);
  });

  it("never leaves the ground on stairs or hills, at a jog", () => {
    // Steps as steep as any here, between two landings that only just touch.
    const stairs = worldOf({ decks: new Float32Array([...deck(80, 100, 6), ...deck(100, 108, 6, 0)]) });
    const s = run(stairs, standing(stairs, 90, 100), 200, [1, 0.1, true], (q) => {
      expect(q.vy).toBe(0);
      expect(q.y).toBe(stairs.height(q.x, q.z));
    });
    expect(s.y).toBe(0);
    for (const maxSlope of [0, 0.75]) {
      const hill = worldOf({ heights: ground((x) => Math.max(0, 300 - x) * 0.7), maxSlope });
      const t = run(hill, standing(hill, 200, 100), 600, [1, 0, true], (q) => expect(q.vy).toBe(0));
      expect(t.x).toBeGreaterThan(290);
      expect(run(hill, t, 300, [-1, 0, true]).y, "and back up").toBeGreaterThan(5);
    }
  });

  it("slides down a cliff to the bottom, from a standstill or a run, and cannot climb it", () => {
    const top = Math.round(300 / GROUND_STEP) * GROUND_STEP;
    const w = worldOf({ heights: ground((x) => 75 - Math.max(0, Math.min(75, (x - top) * 1.6))), maxSlope: 0.75 });
    for (const jog of [false, true]) {
      let fastest = 0;
      const s = run(w, standing(w, top - 6, 100), 1200, (q) => [q.x < top + 3 ? 1 : 0, 0, jog], (q) => (fastest = Math.max(fastest, -q.vy)));
      expect(s.vy).toBe(0);
      expect(s.y).toBe(w.height(s.x, s.z));
      expect(s.y, "all the way down").toBeLessThan(3);
      expect(fastest).toBeLessThan(25);
      const low = run(w, s, 900, [-1, 0.2, true]);
      expect(low.y, "and no way back").toBeLessThan(6);
    }
  });

  it("meets walls in the air, and the side of any deck above its feet", () => {
    const wall = worldOf({ decks: new Float32Array(deck(80, 100, 8)), buildings: [box(102, 104, 3)] });
    const s = run(wall, standing(wall, 96, 100), 200, [1, 0, true], (q) => expect(q.x).toBeLessThanOrEqual(102 - PLAYER_RADIUS + 1e-6));
    expect(s.y).toBe(0);

    // Across a gap stands a deck a little lower than the one they left, but higher than their feet by the time they reach it.
    const gap = worldOf({ decks: new Float32Array([...deck(80, 100, 8), ...deck(101.5, 120, 7.5)]) });
    const t = run(gap, standing(gap, 96, 100), 200, [1, 0], (q) => { if (q.y < 7.3) expect(q.x).toBeLessThan(101.5); });
    expect(t.y).toBe(0);
    expect(run(gap, standing(gap, 90, 100), 150, [1, 0, true]).y, "a run clears it").toBe(7.5);
  });

  it("stays out of the water, however high the quay", () => {
    const w = worldOf({ decks: new Float32Array(deck(80, 100, 3)), waters: [{ rings: [box(100, 200, 0).ring], minX: 100, maxX: 200, minZ: 80, maxZ: 120 }] });
    const s = run(w, standing(w, 96, 100), 200, [1, 0, true]);
    expect(s.x).toBeLessThan(100);
    expect(s).toMatchObject({ y: 3, vy: 0 });
  });

  it("never leaves the loaded world", () => {
    const w = worldOf({ decks: new Float32Array([0, 100, 8, 100, 20, 5, 5]) });
    const s = run(w, standing(w, 4, 100), 300, [-1, 0, true]);
    expect(s.x).toBeGreaterThanOrEqual(0);
    expect(s.y).toBe(5);
  });

  it("does the same twice, and after a trip through the wire in mid-air", () => {
    const w = worldOf({ decks: new Float32Array(deck(80, 100, 9)), buildings: [box(103, 105, 3)], heights: ground((x, z) => Math.sin(x / 40) + Math.cos(z / 30)), maxSlope: 0.75 });
    const go = (post: boolean) => {
      let s = standing(w, 96, 100);
      for (let i = 0; i < 300; i++) {
        stepMovement(s, quantizeInput(Math.sin(i / 20), 0.4, i % 90 > 40), w);
        if (post) s = JSON.parse(JSON.stringify(s)) as MoveState;
      }
      return s;
    };
    expect(go(false)).toEqual(go(false));
    expect(go(true)).toEqual(go(false));
  });
});

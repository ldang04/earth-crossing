import { describe, expect, it } from "vitest";
import { bayRhythm, opening, sunny } from "./facade.ts";
import type { Side } from "./frontage.ts";

const windows = (side: Side, count: number, floors: number) => {
  let n = 0;
  for (let j = 0; j < floors; j++) for (let k = 0; k < count; k++) if (opening(side, count, j, k)) n++;
  return n;
};

describe("facades from evidence", () => {
  it("divides a wall by its width and storey height, not by a regional constant", () => {
    expect(bayRhythm(4.2, 3.1, 0)).toBe(1);
    expect(bayRhythm(7, 3.1, 0)).toBe(2);
    expect(bayRhythm(30, 3.1, 0)).toBe(9);
    expect(bayRhythm(30, 4.2, 0)).toBeLessThan(bayRhythm(30, 3.1, 0));
  });

  it("gives an attached narrow home a full front, a quieter back and blank party walls", () => {
    const count = bayRhythm(4.5, 3, 0);
    expect(windows("street", count, 3)).toBe(3 * count);
    expect(windows("party", 4, 3)).toBe(0);
    expect(windows("rear", 1, 3)).toBe(3);
  });

  it("gives a detached house fewer windows on its sides than on its front, laid out symmetrically", () => {
    const count = bayRhythm(12, 3, 0);
    expect(windows("side", count, 2)).toBeLessThan(windows("street", count, 2) / 2);
    expect(windows("rear", count, 2)).toBeLessThan(windows("street", count, 2));
    const row = Array.from({ length: count }, (_, k) => opening("side", count, 1, k));
    expect(row).toEqual([...row].reverse());
    expect(Array.from({ length: count }, (_, k) => opening("side", count, 0, k)).some(Boolean)).toBe(false);
  });

  it("only shades walls the sun reaches", () => {
    expect(sunny(0, 1, 48)).toBe(true);
    expect(sunny(0, -1, 48)).toBe(false);
    expect(sunny(0, -1, -33)).toBe(true);
    expect(sunny(0, -1, 10)).toBe(true);
  });
});

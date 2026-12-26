import { describe, expect, it } from "vitest";
import { estimate, withdrawBeside, type Placed } from "./estimate.ts";
import { unpredict } from "./geotiff.ts";
import type { Pixels } from "./openBuildings.ts";

/** A 0.5 m grid over [0, w) × [0, h) metres, with y up. `f` gives [height, presence] at a pixel centre. */
function grid(w: number, h: number, f: (x: number, y: number) => [number, number]): Pixels {
  const cols = w * 2;
  const rows = h * 2;
  const height = new Float32Array(cols * rows);
  const presence = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [hh, p] = f((c + 0.5) / 2, h - (r + 0.5) / 2);
      height[r * cols + c] = hh;
      presence[r * cols + c] = p;
    }
  }
  return { scale: 0.5, col0: 0, row0: 0, cols, rows, x0: 0, y0: h, height, presence };
}
const box = (x: number, y: number, w: number, d: number) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + d }, { x, y: y + d }];
const within = (x: number, y: number, b: Array<{ x: number; y: number }>) => x > b[0].x && x < b[2].x && y > b[0].y && y < b[2].y;

describe("height estimates from a building raster", () => {
  it("reads the middle of a house and ignores the blurred edge", () => {
    const house = box(5, 5, 10, 12);
    const px = grid(20, 22, (x, y) => (within(x, y, house) ? [Math.min(x - 5, 15 - x, y - 5, 17 - y) < 1.5 ? 3 : 7.2, 0.9] : [0, 0.05]));
    const e = estimate([house], px);
    expect(e.reason).toBeNull();
    expect(e.median).toBeCloseTo(7.2);
    expect(e.looks).toBeCloseTo((7 * 9) / 16, 1);
    expect(e.narrow).toBe(false);
  });

  it("reads a lot too narrow for the margin along its middle, and says so", () => {
    const lot = box(5, 2, 2.6, 16);
    const px = grid(12, 20, (x, y) => (within(x, y, lot) ? [9, 0.8] : [0, 0]));
    const e = estimate([lot], px);
    expect(e.narrow).toBe(true);
    expect(e.median).toBeCloseTo(9);
    expect(e.reason).toBeNull();
  });

  it("abstains where pixels are missing or the model sees no building", () => {
    const house = box(4, 4, 8, 8);
    expect(estimate([house], grid(16, 16, () => [NaN, NaN])).reason).toBe("nodata");
    expect(estimate([house], grid(16, 16, () => [6, 0.1])).reason).toBe("low-presence");
  });

  it("abstains when the inside disagrees with itself", () => {
    const house = box(2, 2, 16, 16);
    const e = estimate([house], grid(20, 20, (x) => [x < 10 ? 4 : 20, 0.9]));
    expect(e.reason).toBe("spread");
  });

  it("withdraws a small house's estimate beside a tower", () => {
    const at = (id: string, x: number, area: number, median: number): Placed => ({ id, x, y: 0, area, est: { median, q25: median, q75: median, presence: 0.9, looks: 4, narrow: false, reason: null } });
    const all = [at("house", 0, 90, 11), at("tower", 14, 900, 60), at("far", 80, 90, 7)];
    withdrawBeside(all);
    expect(all.map((b) => b.est.reason)).toEqual(["adjacent-tall", null, null]);
  });
});

describe("floating-point predictor", () => {
  it("restores floats stored as differenced byte planes", () => {
    const tile = 4;
    const values = Float32Array.from({ length: tile * tile }, (_, i) => (i % 3 === 0 ? -99 : i * 1.37));
    const raw = new Uint8Array(values.buffer);
    const enc = Buffer.alloc(raw.length);
    for (let r = 0; r < tile; r++) {
      const planes = new Uint8Array(tile * 4);
      for (let k = 0; k < tile; k++) for (let b = 0; b < 4; b++) planes[(3 - b) * tile + k] = raw[(r * tile + k) * 4 + b];
      for (let i = planes.length - 1; i > 0; i--) planes[i] = (planes[i] - planes[i - 1]) & 255;
      enc.set(planes, r * tile * 4);
    }
    expect([...unpredict(enc, tile)]).toEqual([...values]);
  });
});

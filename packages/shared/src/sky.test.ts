import { describe, expect, it } from "vitest";
import { starTurn } from "./sky.ts";

const rad = Math.PI / 180;
const seen = (ra: number, dec: number, lat: number, ms: number) => {
  const v = [Math.cos(dec * rad) * Math.cos(ra * rad), Math.cos(dec * rad) * Math.sin(ra * rad), Math.sin(dec * rad)];
  const m = starTurn(lat, ms);
  const [east, up, south] = [0, 3, 6].map((r) => m[r] * v[0] + m[r + 1] * v[1] + m[r + 2] * v[2]);
  return { up: Math.asin(up) / rad, bearing: ((Math.atan2(east, -south) / rad) + 360) % 360 };
};

describe("the night sky", () => {
  it("keeps Polaris due north, as high as the latitude", () => {
    for (const lat of [10, 41.9, 55.75]) {
      const p = seen(37.95, 89.26, lat, Date.UTC(2026, 11, 29));
      expect(Math.abs(p.up - lat)).toBeLessThan(0.8);
      expect(Math.min(p.bearing, 360 - p.bearing)).toBeLessThan(1.5);
    }
  });
  it("puts Orion high in the south on a December evening in Rome, and out of sight in June", () => {
    const winter = seen(83.8, -1.2, 41.9, Date.UTC(2026, 11, 29));
    expect(winter.up).toBeGreaterThan(38);
    expect(winter.bearing).toBeGreaterThan(130);
    expect(winter.bearing).toBeLessThan(200);
    expect(seen(83.8, -1.2, 41.9, Date.UTC(2026, 5, 29)).up).toBeLessThan(0);
  });
  it("shows the Southern Cross from Rio and never from Moscow", () => {
    const up = (lat: number) => Array.from({ length: 12 }, (_, m) => seen(187, -60, lat, Date.UTC(2026, m, 15)).up);
    expect(Math.max(...up(-22.95))).toBeGreaterThan(45);
    expect(Math.max(...up(55.75))).toBeLessThan(0);
  });
});

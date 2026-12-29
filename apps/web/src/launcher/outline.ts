import type { Silhouette } from "@somewhere/shared";

/** Points round the outline. Enough that the curve follows every hill and hollow, few enough to morph for free. */
const STEPS = 54;
/** How deep the hollows are cut, against how they are authored. Lower is rounder. */
const DEPTH = 0.95;

/**
 * A silhouette as a closed smooth path, centred on the origin. `sway` 0 is the outline at rest; at 1 its hills lean
 * round a little and trade height with the hollows. Every sway has the same curves in the same order, so any value
 * between is a clean in-between.
 */
export function outline({ w, h, lobes }: Silhouette, sway = 0): string {
  const n = lobes.length;
  const keys = lobes.map(([deg, reach], i) => ({
    deg: deg + sway * 5 * Math.sin(i * 1.9),
    r: (100 - (100 - reach) * DEPTH + sway * ((i % 2 ? 2.8 : -2.4) + 1.2 * Math.cos(i * 2.3))) / 100,
  }));
  /** The reach at any angle eases from one lobe to the next, which is what makes a hill round instead of pointed. */
  const reach = (deg: number) => {
    let i = keys.findIndex((k) => k.deg > deg);
    if (i < 0) i = n;
    const a = i === 0 ? { deg: keys[n - 1].deg - 360, r: keys[n - 1].r } : keys[i - 1];
    const b = i === n ? { deg: keys[0].deg + 360, r: keys[0].r } : keys[i];
    const t = (deg - a.deg) / (b.deg - a.deg);
    return a.r + ((b.r - a.r) * (1 - Math.cos(Math.PI * t))) / 2;
  };
  const points = Array.from({ length: STEPS }, (_, i) => {
    const deg = (i / STEPS) * 360;
    const c = Math.cos((deg * Math.PI) / 180);
    const s = Math.sin((deg * Math.PI) / 180);
    // A slightly squared ellipse keeps more picture in the corners and reads less like a circle.
    const r = reach(deg) * (Math.abs(c) ** 2.1 + Math.abs(s) ** 2.1) ** (-1 / 2.1);
    return [(c * r * w) / 2, (s * r * h) / 2];
  });
  const at = (i: number) => points[(i + STEPS) % STEPS];
  const f = (v: number) => v.toFixed(2);
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 0; i < STEPS; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d}Z`;
}

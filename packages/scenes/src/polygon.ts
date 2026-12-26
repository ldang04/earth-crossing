import { span } from "@somewhere/shared";
import type { LocalPoint } from "./tiles.ts";

export function shoelace(ring: LocalPoint[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    s += a.x * b.z - b.x * a.z;
  }
  return s / 2;
}

/** Drop duplicate and collinear points, then orient so (dz, -dx) points out of solid ground. */
export function cleanRing(ring: LocalPoint[], positive: boolean): LocalPoint[] {
  const pts: LocalPoint[] = [];
  for (const p of ring) {
    const last = pts[pts.length - 1];
    if (!last || span(p.x - last.x, p.z - last.z) > 0.25) pts.push({ x: p.x, z: p.z });
  }
  while (pts.length > 1 && span(pts[0].x - pts[pts.length - 1].x, pts[0].z - pts[pts.length - 1].z) <= 0.25) pts.pop();
  for (let i = pts.length - 1; i >= 0 && pts.length > 3; i--) {
    const a = pts[(i + pts.length - 1) % pts.length];
    const b = pts[i];
    const c = pts[(i + 1) % pts.length];
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (Math.abs(cross) < 0.06 * span(c.x - a.x, c.z - a.z)) pts.splice(i, 1);
  }
  if (pts.length >= 3 && shoelace(pts) > 0 !== positive) pts.reverse();
  return pts;
}

/** Mitred offset. Positive grows a solid ring. Null when the shape folds over itself. */
export function offsetRing(ring: LocalPoint[], d: number): LocalPoint[] | null {
  const n = ring.length;
  const out: LocalPoint[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[(i + n - 1) % n];
    const b = ring[i];
    const c = ring[(i + 1) % n];
    const l1 = span(b.x - a.x, b.z - a.z) || 1;
    const l2 = span(c.x - b.x, c.z - b.z) || 1;
    const n1x = (b.z - a.z) / l1;
    const n1z = -(b.x - a.x) / l1;
    const n2x = (c.z - b.z) / l2;
    const n2z = -(c.x - b.x) / l2;
    const k = 1 + n1x * n2x + n1z * n2z;
    const m = Math.min(2.5, 1 / Math.max(0.2, k));
    out.push({ x: b.x + (n1x + n2x) * d * m, z: b.z + (n1z + n2z) * d * m });
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if ((ring[j].x - ring[i].x) * (out[j].x - out[i].x) + (ring[j].z - ring[i].z) * (out[j].z - out[i].z) <= 0) return null;
  }
  return out;
}

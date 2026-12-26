// Turns the raster pixels under one footprint into a height estimate, or into a reason not to give one.
import type { Pixels } from "./openBuildings.ts";

/** Pixels this close to the outline see the neighbours too: the model's effective resolution is about 4 m. */
export const SHRINK = 1.5;
/** One independent look per 4 m × 4 m cell, however many 0.5 m pixels it is drawn with. */
export const CELL = 16;
const MIN_LOOKS = 1;
const MIN_PRESENCE = 0.4;
const MAX_SPREAD = 0.4;

export type Abstain = "nodata" | "few-samples" | "low-presence" | "spread" | "adjacent-tall";
export type Estimate = {
  median: number;
  q25: number;
  q75: number;
  presence: number;
  /** Independent looks, not pixels. */
  looks: number;
  narrow: boolean;
  reason: Abstain | null;
};

type Pt = { x: number; y: number };

function inside(x: number, y: number, ring: Pt[]) {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}

function edgeDistance(x: number, y: number, ring: Pt[]) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j];
    const b = ring[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
    best = Math.min(best, Math.hypot(x - a.x - dx * t, y - a.y - dy * t));
  }
  return best;
}

const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * q)))];

/**
 * The pixels well inside the outline, kept only where the model sees a building. A plan too narrow to keep any
 * pixel 1.5 m from its walls is read along its middle instead, and marked narrow.
 */
export function estimate(rings: Pt[][], px: Pixels): Estimate {
  type Hit = { d: number; h: number; p: number };
  const hits: Hit[] = [];
  let deepest = 0;
  let area = 0;
  for (let r = 0; r < px.rows; r++) {
    const y = px.y0 - (r + 0.5) * px.scale;
    for (let c = 0; c < px.cols; c++) {
      const x = px.x0 + (c + 0.5) * px.scale;
      const ring = rings.find((g) => inside(x, y, g));
      if (!ring) continue;
      area += px.scale * px.scale;
      const d = edgeDistance(x, y, ring);
      deepest = Math.max(deepest, d);
      hits.push({ d, h: px.height[r * px.cols + c], p: px.presence[r * px.cols + c] });
    }
  }
  const empty: Estimate = { median: 0, q25: 0, q75: 0, presence: 0, looks: 0, narrow: false, reason: "nodata" };
  if (!hits.length) return empty;
  const narrow = deepest < SHRINK + px.scale / 2;
  const depth = narrow ? deepest * 0.6 : SHRINK;
  const core = hits.filter((h) => h.d >= depth);
  const valid = core.filter((h) => Number.isFinite(h.h) && Number.isFinite(h.p));
  if (valid.length < core.length * 0.5 || !valid.length) return { ...empty, narrow };
  const presence = valid.reduce((s, h) => s + h.p, 0) / valid.length;
  const built = valid.filter((h) => h.p >= 0.5).map((h) => h.h).sort((a, b) => a - b);
  const looks = narrow ? Math.max(0, area / CELL) : (core.length * px.scale * px.scale) / CELL;
  const out: Estimate = { median: 0, q25: 0, q75: 0, presence, looks, narrow, reason: null };
  if (built.length) Object.assign(out, { median: quantile(built, 0.5), q25: quantile(built, 0.25), q75: quantile(built, 0.75) });
  if (presence < MIN_PRESENCE || built.length < valid.length * 0.5) out.reason = "low-presence";
  else if (looks < MIN_LOOKS) out.reason = "few-samples";
  else if (out.q75 - out.q25 > Math.max(2, out.median * MAX_SPREAD)) out.reason = "spread";
  return out;
}

export type Placed = { id: string; x: number; y: number; area: number; est: Estimate };

/**
 * A small building beside a much taller one borrows its blur: at 4 m resolution the tower's edge spills over the
 * roof next door. Such estimates are withdrawn rather than trusted.
 */
export function withdrawBeside(all: Placed[], reach = 6) {
  const tall = all.filter((b) => b.est.reason === null);
  for (const b of all) {
    if (b.est.reason !== null || b.area > 400) continue;
    const radius = Math.sqrt(b.area / Math.PI) + reach;
    for (const t of tall) {
      if (t === b || Math.hypot(t.x - b.x, t.y - b.y) > radius + Math.sqrt(t.area / Math.PI)) continue;
      if (t.est.median > Math.max(2 * b.est.median, b.est.median + 10)) {
        b.est = { ...b.est, reason: "adjacent-tall" };
        break;
      }
    }
  }
}

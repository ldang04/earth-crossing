import { pointInRing, pointInWater, ringBounds, type WaterCollider, span } from "@somewhere/shared";
import { cleanRing, offsetRing, shoelace } from "./polygon.ts";
import { Grid, type Footprint } from "./spatial.ts";
import type { FoundFootprint, LocalPoint } from "./tiles.ts";

export type Way = { line: LocalPoint[]; /** Half the width to keep clear. */ reach: number };
type Shape = Footprint & { pts: LocalPoint[] };

/** Below this, the detector itself is unsure it saw a building. */
const SURE = 70;
const MIN_AREA = 12;
/** Anything slimmer is a wall, a fence or a shadow. */
const MIN_WIDTH = 1.5;
/** Trimming corrects a metre of drift. A footprint that needs more was in the wrong place. */
const KEEP_SHARE = 0.7;
/** Parts covering this much of their building replace it, as a mapped outline with parts is never drawn itself. */
const WHOLLY = 0.85;

const shapeOf = (pts: LocalPoint[]): Shape => {
  const ring = new Float32Array(pts.flatMap((p) => [p.x, p.z]));
  return { pts, ring, ...ringBounds(ring) };
};
const boxes = (a: Footprint, b: Footprint) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

function crosses(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) {
  const side = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  return side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 && side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0;
}

export function touches(a: Footprint, b: Footprint): boolean {
  if (!boxes(a, b)) return false;
  const A = a.ring;
  const B = b.ring;
  for (let i = 0; i < A.length; i += 2) if (pointInRing(A[i], A[i + 1], B)) return true;
  for (let i = 0; i < B.length; i += 2) if (pointInRing(B[i], B[i + 1], A)) return true;
  for (let i = 0; i < A.length; i += 2) {
    const j = (i + 2) % A.length;
    for (let k = 0; k < B.length; k += 2) {
      const l = (k + 2) % B.length;
      if (crosses(A[i], A[i + 1], A[j], A[j + 1], B[k], B[k + 1], B[l], B[l + 1])) return true;
    }
  }
  return false;
}

/** Share of `a` that lies inside any of `others`. */
function covered(a: Footprint, others: Footprint[]): number {
  const n = 14;
  let inA = 0;
  let both = 0;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < n; k++) {
      const x = a.minX + ((i + 0.5) / n) * (a.maxX - a.minX);
      const z = a.minZ + ((k + 0.5) / n) * (a.maxZ - a.minZ);
      if (!pointInRing(x, z, a.ring)) continue;
      inA++;
      if (others.some((o) => pointInRing(x, z, o.ring))) both++;
    }
  }
  return inA ? both / inA : 0;
}

function simple(p: LocalPoint[]): boolean {
  const n = p.length;
  for (let i = 0; i < n; i++) {
    for (let k = i + 2; k < n; k++) {
      if (i === 0 && k === n - 1) continue;
      const a = p[i];
      const b = p[(i + 1) % n];
      const c = p[k];
      const d = p[(k + 1) % n];
      if (crosses(a.x, a.z, b.x, b.z, c.x, c.z, d.x, d.z)) return false;
    }
  }
  return true;
}

/** Keeps the part of a ring at least `at` along n from q. */
function cutBy(pts: LocalPoint[], q: LocalPoint, nx: number, nz: number, at: number): LocalPoint[] {
  const out: LocalPoint[] = [];
  const d = (p: LocalPoint) => (p.x - q.x) * nx + (p.z - q.z) * nz - at;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const da = d(a);
    const db = d(b);
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) out.push({ x: a.x + ((b.x - a.x) * da) / (da - db), z: a.z + ((b.z - a.z) * da) / (da - db) });
  }
  return out;
}

type Segment = { a: LocalPoint; b: LocalPoint; reach: number };

/** Pulls a footprint back from one stretch of road. Null when nothing sensible is left. */
function pullBack(pts: LocalPoint[], s: Segment): LocalPoint[] | null {
  const dx = s.b.x - s.a.x;
  const dz = s.b.z - s.a.z;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-4) return pts;
  let near = false;
  let along = false;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const steps = Math.max(1, Math.ceil(span(q.x - p.x, q.z - p.z) / 0.8));
    for (let k = 0; k < steps; k++) {
      const x = p.x + ((q.x - p.x) * k) / steps;
      const z = p.z + ((q.z - p.z) * k) / steps;
      const t = ((x - s.a.x) * dx + (z - s.a.z) * dz) / l2;
      const c = Math.max(0, Math.min(1, t));
      if (span(x - s.a.x - dx * c, z - s.a.z - dz * c) >= s.reach - 0.01) continue;
      near = true;
      if (t > 0 && t < 1) along = true;
    }
  }
  let cx = 0;
  let cz = 0;
  for (const p of pts) {
    cx += p.x / pts.length;
    cz += p.z / pts.length;
  }
  if (!near) {
    // A road wholly inside a footprint never comes near its walls.
    const ring = new Float32Array(pts.flatMap((p) => [p.x, p.z]));
    return pointInRing(s.a.x, s.a.z, ring) || pointInRing(s.b.x, s.b.z, ring) ? null : pts;
  }
  const t = Math.max(0, Math.min(1, ((cx - s.a.x) * dx + (cz - s.a.z) * dz) / l2));
  const l = Math.sqrt(l2);
  if (along) {
    const side = Math.sign((cx - s.a.x) * -dz + (cz - s.a.z) * dx) || 1;
    return cutBy(pts, s.a, (-dz / l) * side, (dx / l) * side, s.reach);
  }
  const q = { x: s.a.x + dx * t, z: s.a.z + dz * t };
  const d = span(cx - q.x, cz - q.z);
  return d < 0.1 ? null : cutBy(pts, q, (cx - q.x) / d, (cz - q.z) / d, s.reach);
}

/** The shape itself when it is clear of `others`, or slightly drawn in. Null when a metre is not enough. */
function drawnIn(shape: Shape, others: Footprint[]): Shape | null {
  // Terraces share a wall line, so a centimetre of contact is not an overlap.
  for (const d of [0.01, 0.1, 0.5, 1]) {
    const inner = offsetRing(shape.pts, -d);
    if (!inner) return null;
    const s = shapeOf(inner);
    if (!others.some((o) => touches(s, o))) return d === 0.01 ? shape : s;
  }
  return null;
}

/**
 * Decides which independently recorded footprints join the basemap. Each verdict depends only on what lies
 * around that footprint, never on load order, so every client and the room server reach the same town.
 */
export function supplement(found: FoundFootprint[], existing: Footprint[], ways: Way[], waters: WaterCollider[], count: (x: number, z: number) => boolean) {
  const rejected: Record<string, number> = {};
  const solid = new Grid<Footprint>(30);
  for (const f of existing) solid.insert(f.minX, f.minZ, f.maxX, f.maxZ, f);
  const roads = new Grid<Segment>(30);
  for (const w of ways) {
    for (let i = 0; i + 1 < w.line.length; i++) {
      const a = w.line[i];
      const b = w.line[i + 1];
      roads.insert(Math.min(a.x, b.x) - w.reach, Math.min(a.z, b.z) - w.reach, Math.max(a.x, b.x) + w.reach, Math.max(a.z, b.z) + w.reach, { a, b, reach: w.reach });
    }
  }
  const around = <T>(g: Grid<T>, s: Footprint) => g.query((s.minX + s.maxX) / 2, (s.minZ + s.maxZ) / 2, Math.max(s.maxX - s.minX, s.maxZ - s.minZ) / 2);

  // A building near a tile edge arrives twice. Prefer the whole one.
  const whole = new Map<string, FoundFootprint>();
  const size = (f: FoundFootprint) => Math.abs(shoelace(f.outer));
  for (const f of found) {
    const other = whole.get(f.id);
    if (!other || (other.clipped && (!f.clipped || size(f) > size(other)))) whole.set(f.id, f);
  }

  type Candidate = { from: FoundFootprint; shape: Shape; area: number };
  const kept: Candidate[] = [];
  for (const from of whole.values()) {
    const verdict = consider(from);
    if (typeof verdict !== "string") kept.push(verdict);
    else no(verdict, from.outer);
  }

  function no(why: string, ring: LocalPoint[]) {
    const s = shapeOf(ring);
    if (count((s.minX + s.maxX) / 2, (s.minZ + s.maxZ) / 2)) rejected[why] = (rejected[why] ?? 0) + 1;
  }

  function consider(from: FoundFootprint): Candidate | string {
    if (from.confidence > 0 && from.confidence < SURE) return "unsure";
    let pts = cleanRing(from.outer, true);
    if (pts.length < 3 || !simple(pts)) return "broken";
    const area = Math.abs(shoelace(pts));
    const round = pts.reduce((s, p, i) => s + span(pts[(i + 1) % pts.length].x - p.x, pts[(i + 1) % pts.length].z - p.z), 0);
    if (area < MIN_AREA || (2 * area) / round < MIN_WIDTH) return "tiny";
    let shape = shapeOf(pts);
    const neighbours = [...around(solid, shape)].filter((o) => boxes(o, shape));
    if (covered(shape, neighbours) > 0.15 || neighbours.some((o) => covered(o, [shape]) > 0.5)) return "already mapped";
    if (waters.length && pts.filter((p) => pointInWater(p.x, p.z, waters)).length * 2 >= pts.length) return "water";
    for (const s of around(roads, shape)) {
      const next = pullBack(pts, s);
      if (!next || next.length < 3) return "road";
      pts = next;
    }
    if (pts !== shape.pts) {
      pts = cleanRing(pts, true);
      if (pts.length < 3 || !simple(pts) || Math.abs(shoelace(pts)) < Math.max(MIN_AREA, area * KEEP_SHARE)) return "road";
      shape = shapeOf(pts);
    }
    const clear = drawnIn(shape, neighbours);
    if (!clear || Math.abs(shoelace(clear.pts)) < Math.max(MIN_AREA, area * KEEP_SHARE)) return "overlap";
    return { from, shape: clear, area };
  }

  // Two surveys may both have seen it. People outrank detectors, then the larger outline stands.
  const first = (a: Candidate, b: Candidate) => a.from.source - b.from.source || b.area - a.area || (a.from.id < b.from.id ? -1 : 1);
  const rivals = new Grid<Candidate>(30);
  for (const c of kept) rivals.insert(c.shape.minX, c.shape.minZ, c.shape.maxX, c.shape.maxZ, c);
  // A building recorded in parts is drawn as its parts. They stand inside their own outline, so neither turns the other away.
  const family = (a: Candidate, b: Candidate) => (a.from.part && a.from.of === b.from.id.split(".")[0]) || (b.from.part && b.from.of === a.from.id.split(".")[0]);
  const partsOf = new Map<Candidate, Candidate[]>();
  for (const c of kept) if (!c.from.part) partsOf.set(c, [...around(rivals, c.shape)].filter((o) => o.from.part && family(o, c)));
  const accepted: Array<{ from: FoundFootprint; ring: LocalPoint[]; parts: number }> = [];
  for (const c of kept) {
    const parts = partsOf.get(c) ?? [];
    if (parts.length && covered(c.shape, parts.map((p) => p.shape)) >= WHOLLY) {
      no("drawn as parts", c.shape.pts);
      continue;
    }
    const above = [...around(rivals, c.shape)].filter((o) => o !== c && !family(o, c) && boxes(o.shape, c.shape) && first(o, c) < 0).map((o) => o.shape);
    const clear = covered(c.shape, above) > 0.15 ? null : drawnIn(c.shape, above);
    if (clear && Math.abs(shoelace(clear.pts)) >= MIN_AREA) accepted.push({ from: c.from, ring: clear.pts, parts: parts.length });
    else no("seen twice", c.shape.pts);
  }
  return { accepted, rejected };
}

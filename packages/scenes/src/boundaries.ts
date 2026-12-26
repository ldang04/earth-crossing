import { Rng, pointInRing, pointInWater, ringBounds, span, type WaterCollider } from "@somewhere/shared";
import type { Basis } from "./evidence.ts";
import { shoelace } from "./polygon.ts";
import { FootprintIndex, Grid, type Footprint, type RoadIndex } from "./spatial.ts";
import type { Region } from "./region.ts";
import { KIND, hexToRgb, mix, shade, type P, type RGB, type SurfaceAccum } from "./surface.ts";
import type { FoundLine, LocalPoint } from "./tiles.ts";

/** Typical heights when nothing is recorded. */
const USUAL: Record<string, number> = { wall: 1.7, city_wall: 4, retaining_wall: 1, fence: 1.3, hedge: 1.3, guard_rail: 0.75, jersey_barrier: 0.8 };
const THICK: Record<string, number> = { wall: 0.22, city_wall: 1.2, retaining_wall: 0.35, fence: 0.06, hedge: 0.7, guard_rail: 0.08, jersey_barrier: 0.5 };
/** Half the clear width a mapped gate leaves. */
export const GATE: Record<string, number> = { gate: 1.5, lift_gate: 1.6, swing_gate: 1.5, sally_port: 1.2, entrance: 0.7, kissing_gate: 0.6 };
const STEP = 0.25;
/** Line ends closer than this are one corner that a tile edge cut in two. */
const JOIN = 0.3;
/** A gate nobody mapped, given to a closed plot that would otherwise have no way in. */
const INFERRED_HALF = 1.4;
/** A sample this close to one already planned stands on the same wall. */
const SHARED = 0.3;
/** A door whose line passes this close to a wall sample is reached through it. */
const AXIS = 3;
/** How far in front of a door a line standing across its way is opened. */
const DOORWAY = 15;
/** An opening this near on the same line already serves the door. */
const SERVED = 6;
/** A service road ending this near a closed plot is its driveway. */
const DRIVE = 3;
const DRIVE_HALF = 1.6;

export type Piece = {
  a: LocalPoint;
  b: LocalPoint;
  cls: string;
  height: number;
  heightBasis: Basis;
  material: string;
  thickness: number;
  footprint: Footprint;
  owned: boolean;
  id: number;
  seed: number;
};
/** dx, dz run along the wall. Why: mapped, or inferred in line with a door, at the nearest road, or for a driveway. */
export type Gate = { x: number; z: number; dx: number; dz: number; width: number; basis: Basis; cls: string; owned: boolean; why: "mapped" | "door" | "road" | "driveway" };
/** A building's front door and the way its front wall faces. */
export type Door = LocalPoint & { nx: number; nz: number };
export type Boundaries = { pieces: Piece[]; gates: Gate[]; index: FootprintIndex };

type Seg = { a: LocalPoint; b: LocalPoint; line: FoundLine };
type Sample = { seg: number; t0: number; t1: number; at: number; x: number; z: number; draw: boolean; pass: boolean };
type Run = { chain: Seg[]; samples: Sample[]; along: number; minX: number; maxX: number; minZ: number; maxZ: number };

export type BoundaryInput = {
  lines: FoundLine[];
  gates: Array<LocalPoint & { cls: string }>;
  doors: Door[];
  /** Where service roads end. */
  driveEnds: LocalPoint[];
  roads: RoadIndex;
  footprints: FootprintIndex;
  waters: WaterCollider[];
  inChunk: (x: number, z: number) => boolean;
  seed: (x: number, z: number) => number;
  /** Ids count down from here, so they never meet the buildings counting up. */
  firstId: number;
};

/** Joins lines that meet end to end, so a plot cut by a tile edge is whole again. Order never depends on input order. */
function chains(lines: FoundLine[]): Seg[][] {
  const sorted = lines.filter((l) => l.line.length >= 2).sort((p, q) => p.line[0].x - q.line[0].x || p.line[0].z - q.line[0].z || p.line.length - q.line.length || (p.cls < q.cls ? -1 : p.cls > q.cls ? 1 : 0));
  const ends = new Grid<number>(1);
  sorted.forEach((l, i) => {
    for (const p of [l.line[0], l.line[l.line.length - 1]]) ends.insert(p.x, p.z, p.x, p.z, i);
  });
  const used = new Array<boolean>(sorted.length).fill(false);
  const segsOf = (l: FoundLine, reverse: boolean): Seg[] => {
    const pts = reverse ? [...l.line].reverse() : l.line;
    const out: Seg[] = [];
    for (let i = 0; i + 1 < pts.length; i++) if (span(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z) > 0.02) out.push({ a: pts[i], b: pts[i + 1], line: l });
    return out;
  };
  const near = (p: LocalPoint, q: LocalPoint) => span(p.x - q.x, p.z - q.z) < JOIN;
  const out: Seg[][] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    let chain = segsOf(sorted[i], false);
    for (let grow = 0; grow < 2; grow++) {
      for (;;) {
        if (chain.length === 0) break;
        const end = chain[chain.length - 1].b;
        if (near(end, chain[0].a) && chain.length > 2) break;
        let next = -1;
        for (const k of [...ends.query(end.x, end.z, JOIN)].sort((p, q) => p - q)) {
          if (used[k]) continue;
          const l = sorted[k].line;
          if (near(l[0], end) || near(l[l.length - 1], end)) {
            next = k;
            break;
          }
        }
        if (next < 0) break;
        used[next] = true;
        chain = chain.concat(segsOf(sorted[next], !near(sorted[next].line[0], end)));
      }
      chain = chain.reverse().map((s) => ({ a: s.b, b: s.a, line: s.line }));
    }
    if (chain.length) out.push(chain);
  }
  return out;
}

/**
 * Walls, fences and hedges where somebody mapped them. They open where a road or a mapped gate crosses them, and stop
 * at buildings. A plot closed all round with no way in gets one gate on the side nearest a road, marked inferred.
 */
export function planBoundaries(input: BoundaryInput): Boundaries {
  const { roads, footprints, waters, inChunk } = input;
  const pieces: Piece[] = [];
  const gates: Gate[] = [];
  const index = new FootprintIndex();
  const usedGates = new Set<number>();
  const gateGrid = new Grid<number>(10);
  input.gates.forEach((g, i) => gateGrid.insert(g.x, g.z, g.x, g.z, i));
  const taken = new Grid<number>(2);
  const spots: LocalPoint[] = [];
  let nextId = input.firstId;
  const runs: Run[] = [];
  const opening = (run: Run, c: Sample, half: number, why: Gate["why"]) => {
    const s = run.chain[c.seg];
    const l = span(s.b.x - s.a.x, s.b.z - s.a.z);
    const near = (q: Sample) => Math.abs(q.at - c.at) < half || Math.abs(Math.abs(q.at - c.at) - run.along) < half;
    for (const q of run.samples) if (near(q)) q.draw = false;
    for (const q of run.samples) if (!q.draw && near(q)) q.pass = true;
    gates.push({ x: c.x, z: c.z, dx: (s.b.x - s.a.x) / l, dz: (s.b.z - s.a.z) / l, width: half * 2, basis: "inferred", cls: s.line.cls, owned: inChunk(c.x, c.z), why });
  };

  for (const chain of chains(input.lines)) {
    const samples: Sample[] = [];
    let along = 0;
    chain.forEach((s, k) => {
      const len = span(s.b.x - s.a.x, s.b.z - s.a.z);
      const dx = (s.b.x - s.a.x) / len;
      const dz = (s.b.z - s.a.z) / len;
      const n = Math.max(1, Math.ceil(len / STEP));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const x = s.a.x + (s.b.x - s.a.x) * t;
        const z = s.a.z + (s.b.z - s.a.z) * t;
        let draw = true;
        let pass = false;
        const road = roads.edgeDistance(x, z, 3);
        if (road.seg) {
          const rl = span(road.seg.b.x - road.seg.a.x, road.seg.b.z - road.seg.a.z) || 1;
          const parallel = Math.abs((dx * (road.seg.b.x - road.seg.a.x) + dz * (road.seg.b.z - road.seg.a.z)) / rl) > 0.87;
          // A wall across a road opens to its full width. One alongside it only gives way if it stands well inside.
          if (road.d < (parallel ? -0.6 : 0.3)) draw = !(pass = true);
        }
        if (draw) {
          for (const g of gateGrid.query(x, z, 2)) {
            const gate = input.gates[g];
            if (span(gate.x - x, gate.z - z) < (GATE[gate.cls] ?? 1)) {
              draw = false;
              pass = true;
              if (!usedGates.has(g)) {
                usedGates.add(g);
                gates.push({ x: gate.x, z: gate.z, dx, dz, width: (GATE[gate.cls] ?? 1) * 2, basis: "observed", cls: s.line.cls, owned: inChunk(gate.x, gate.z), why: "mapped" });
              }
            }
          }
        }
        if (draw && (footprints.hits(x, z, 0) || (waters.length > 0 && pointInWater(x, z, waters)))) draw = false;
        samples.push({ seg: k, t0: i / n, t1: (i + 1) / n, at: along + len * t, x, z, draw, pass });
      }
      along += len;
    });
    const run: Run = { chain, samples, along, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (const q of samples) {
      run.minX = Math.min(run.minX, q.x);
      run.maxX = Math.max(run.maxX, q.x);
      run.minZ = Math.min(run.minZ, q.z);
      run.maxZ = Math.max(run.maxZ, q.z);
    }
    runs.push(run);

    const first = chain[0].a;
    const last = chain[chain.length - 1].b;
    const ring = chain.map((s) => s.a);
    const area = Math.abs(shoelace(ring));
    const box = ringBounds(new Float32Array(ring.flatMap((p) => [p.x, p.z])));
    const closed = chain.length > 2 && span(first.x - last.x, first.z - last.z) < JOIN && area > 30 && Math.max(box.maxX - box.minX, box.maxZ - box.minZ) < 250;
    if (closed) {
      const plot = new Float32Array(ring.flatMap((p) => [p.x, p.z]));
      // A service road that stops just short of the wall is the plot's driveway.
      for (const end of input.driveEnds) {
        if (end.x < box.minX - DRIVE || end.x > box.maxX + DRIVE || end.z < box.minZ - DRIVE || end.z > box.maxZ + DRIVE || pointInRing(end.x, end.z, plot)) continue;
        const c = nearest(samples, end.x, end.z, DRIVE, (q) => q.draw);
        if (c) opening(run, c, DRIVE_HALF, "driveway");
      }
      let open = 0;
      let longest = 0;
      for (const s of samples) longest = Math.max(longest, (open = s.pass ? open + STEP : 0));
      if (longest < 1) {
        // The way in is in front of the door, where one stands inside; else on the side nearest a road.
        let best: Sample | null = null;
        let bestD = AXIS;
        for (const d of input.doors) {
          if (!pointInRing(d.x, d.z, plot)) continue;
          for (const q of samples) {
            if (!q.draw) continue;
            const ahead = (q.x - d.x) * d.nx + (q.z - d.z) * d.nz;
            const off = Math.abs((q.x - d.x) * d.nz - (q.z - d.z) * d.nx);
            if (ahead > 0 && off < bestD - 1e-6) {
              bestD = off;
              best = q;
            }
          }
        }
        if (best) opening(run, best, INFERRED_HALF, "door");
        else {
          let bestRoad = 80;
          for (const q of samples) {
            if (!q.draw) continue;
            const d = roads.edgeDistance(q.x, q.z, 80).d;
            if (d < bestRoad - 1e-6) {
              bestRoad = d;
              best = q;
            }
          }
          if (best) opening(run, best, INFERRED_HALF, "road");
        }
      }
    }
  }

  // Whatever line stands across a door's way to the street opens in front of it, unless an opening near by serves.
  for (const d of input.doors) {
    const reachX = d.x + d.nx * DOORWAY;
    const reachZ = d.z + d.nz * DOORWAY;
    for (const run of runs) {
      if (run.maxX < Math.min(d.x, reachX) - 1 || run.minX > Math.max(d.x, reachX) + 1 || run.maxZ < Math.min(d.z, reachZ) - 1 || run.minZ > Math.max(d.z, reachZ) + 1) continue;
      let cross: Sample | null = null;
      let off = 0.5;
      for (const q of run.samples) {
        const ahead = (q.x - d.x) * d.nx + (q.z - d.z) * d.nz;
        const side = Math.abs((q.x - d.x) * d.nz - (q.z - d.z) * d.nx);
        if (ahead > 0 && ahead < DOORWAY && side < off - 1e-6) {
          off = side;
          cross = q;
        }
      }
      if (!cross || !cross.draw) continue;
      const c = cross;
      if (run.samples.some((q) => q.pass && span(q.x - c.x, q.z - c.z) < SERVED)) continue;
      opening(run, c, INFERRED_HALF, "door");
    }
  }

  // A gap made on one side of a shared wall is a gap in the wall.
  const gaps = new Grid<{ run: Run; q: Sample }>(2);
  for (const run of runs) for (const q of run.samples) if (q.pass) gaps.insert(q.x, q.z, q.x, q.z, { run, q });
  for (const run of runs) {
    for (const q of run.samples) if (q.draw) for (const g of gaps.query(q.x, q.z, SHARED)) if (g.run !== run && span(g.q.x - q.x, g.q.z - q.z) < SHARED) q.draw = false;
  }

  for (const { chain, samples } of runs) {
    // Neighbouring plots each mapped whole share their common wall: the first chain to reach it builds it, gaps included.
    for (const s of samples) {
      if (s.draw) for (const k of taken.query(s.x, s.z, SHARED)) if (span(spots[k].x - s.x, spots[k].z - s.z) < SHARED) s.draw = false;
    }
    for (const s of samples) {
      taken.insert(s.x, s.z, s.x, s.z, spots.length);
      spots.push(s);
    }

    // Straight runs of drawn samples become pieces.
    for (let i = 0; i < samples.length; ) {
      if (!samples[i].draw) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < samples.length && samples[j + 1].draw && samples[j + 1].seg === samples[i].seg) j++;
      const s = chain[samples[i].seg];
      const at = (t: number) => ({ x: s.a.x + (s.b.x - s.a.x) * t, z: s.a.z + (s.b.z - s.a.z) * t });
      const a = at(samples[i].t0);
      const b = at(samples[j].t1);
      const len = span(b.x - a.x, b.z - a.z);
      i = j + 1;
      if (len < 0.15) continue;
      const cls = s.line.cls;
      const thickness = THICK[cls] ?? 0.2;
      const half = Math.max(thickness / 2, 0.12);
      const nx = (-(b.z - a.z) / len) * half;
      const nz = ((b.x - a.x) / len) * half;
      const ring = new Float32Array([a.x + nx, a.z + nz, b.x + nx, b.z + nz, b.x - nx, b.z - nz, a.x - nx, a.z - nz]);
      const footprint = { ring, ...ringBounds(ring) };
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      const owned = inChunk(mx, mz);
      const recorded = s.line.height > 0;
      pieces.push({
        a, b, cls, thickness, footprint, owned,
        height: recorded ? s.line.height : USUAL[cls] ?? 1.5,
        heightBasis: recorded ? "observed" : "default",
        material: s.line.material,
        id: owned ? nextId-- : 0,
        seed: input.seed(mx, mz),
      });
      index.add(footprint);
    }
  }
  return { pieces, gates, index };
}

function nearest(samples: Sample[], x: number, z: number, within: number, ok: (s: Sample) => boolean): Sample | null {
  let best: Sample | null = null;
  let d = within;
  for (const s of samples) {
    const e = span(s.x - x, s.z - z);
    if (ok(s) && e < d - 1e-6) {
      d = e;
      best = s;
    }
  }
  return best;
}

const MATERIAL: Array<[RegExp, string]> = [
  [/brick/, "#B4644C"], [/stone|rock/, "#ADA294"], [/concrete|cement|block/, "#BAB6AC"], [/wood|timber|plank|bamboo/, "#9C7A55"], [/metal|steel|iron|chain|wire|rail/, "#7D8487"],
];

/** Draws the owned pieces and gate posts. Colour follows a recorded material, else the street's own palette. */
export function buildBoundaries(b: Boundaries, groundAt: (x: number, z: number) => number, region: Region, mesh: SurfaceAccum) {
  const box = (a: LocalPoint, c: LocalPoint, half: number, ya: number, yc: number, bottom: number, color: RGB, kind: number, seed: number, bid: number) => {
    const len = span(c.x - a.x, c.z - a.z) || 1;
    const nx = -(c.z - a.z) / len;
    const nz = (c.x - a.x) / len;
    const at = (p: LocalPoint, side: number, y: number): P => ({ x: p.x + nx * half * side, y, z: p.z + nz * half * side, u: (p === a ? 0 : len) * 0.5, v: y * 0.5 });
    for (const side of [1, -1]) mesh.face([at(a, side, bottom), at(c, side, bottom), at(c, side, yc), at(a, side, ya)], [nx * side, 0, nz * side], color, kind, seed, bid);
    mesh.face([at(a, 1, ya), at(c, 1, yc), at(c, -1, yc), at(a, -1, ya)], [0, 1, 0], shade(color, 1.06), kind, seed, bid);
    for (const [p, dir] of [[a, -1], [c, 1]] as const) {
      mesh.face([at(p, 1, bottom), at(p, -1, bottom), at(p, -1, p === a ? ya : yc), at(p, 1, p === a ? ya : yc)], [((c.x - a.x) / len) * dir, 0, ((c.z - a.z) / len) * dir], color, kind, seed, bid);
    }
  };
  for (const piece of b.pieces) {
    if (!piece.owned) continue;
    const rng = new Rng(piece.seed);
    const ga = groundAt(piece.a.x, piece.a.z);
    const gc = groundAt(piece.b.x, piece.b.z);
    const bottom = Math.min(ga, gc) - 0.3;
    const named = MATERIAL.find(([re]) => re.test(piece.material))?.[1];
    if (piece.cls === "hedge") {
      box(piece.a, piece.b, piece.thickness / 2, ga + piece.height, gc + piece.height, bottom, shade(hexToRgb(rng.pick(region.leaf)), 0.85), KIND.trim, piece.seed, piece.id);
    } else if (piece.cls === "fence" || piece.cls === "guard_rail") {
      const color = hexToRgb(named ?? rng.pick(region.accents));
      box(piece.a, piece.b, piece.thickness / 2, ga + piece.height, gc + piece.height, bottom, color, /wood|timber/.test(piece.material) ? KIND.timber : KIND.trim, piece.seed, piece.id);
    } else {
      const color = named ? hexToRgb(named) : mix(hexToRgb(rng.pick(region.walls)), hexToRgb("#F3ECDF"), 0.25);
      const half = piece.thickness / 2;
      box(piece.a, piece.b, half, ga + piece.height, gc + piece.height, bottom, color, KIND.trim, piece.seed, piece.id);
      box(piece.a, piece.b, half + 0.04, ga + piece.height + 0.07, gc + piece.height + 0.07, Math.min(ga, gc) + piece.height - 0.01, shade(color, 1.1), KIND.trim, piece.seed, piece.id);
    }
  }
  for (const g of b.gates) {
    if (!g.owned || (g.cls !== "wall" && g.cls !== "city_wall")) continue;
    const near = b.pieces.find((p) => p.cls === g.cls && Math.min(span(p.a.x - g.x, p.a.z - g.z), span(p.b.x - g.x, p.b.z - g.z)) < g.width);
    // Mapped gates get proud capped piers. An opening only inferred gets plain slim posts, so the two can be told apart.
    const mapped = g.basis === "observed";
    const h = (near?.height ?? USUAL.wall) + (mapped ? 0.25 : 0.05);
    const post = mapped ? 0.2 : 0.12;
    const color = shade(near ? hexToRgb(MATERIAL.find(([re]) => re.test(near.material))?.[1] ?? "#E9E2D4") : hexToRgb("#E9E2D4"), mapped ? 1.04 : 0.97);
    for (const side of [-1, 1]) {
      const cx = g.x + g.dx * (g.width / 2 + post) * side;
      const cz = g.z + g.dz * (g.width / 2 + post) * side;
      const y = groundAt(cx, cz);
      box({ x: cx - g.dx * post, z: cz - g.dz * post }, { x: cx + g.dx * post, z: cz + g.dz * post }, post, y + h, y + h, y - 0.3, color, KIND.trim, 0, near?.id ?? 0);
      if (mapped) box({ x: cx - g.dx * (post + 0.05), z: cz - g.dz * (post + 0.05) }, { x: cx + g.dx * (post + 0.05), z: cz + g.dz * (post + 0.05) }, post + 0.05, y + h + 0.1, y + h + 0.1, y + h - 0.02, shade(color, 1.08), KIND.trim, 0, near?.id ?? 0);
    }
  }
}

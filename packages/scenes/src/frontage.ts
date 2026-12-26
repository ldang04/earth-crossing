import { Rng, span } from "@somewhere/shared";
import type { Building, ChunkContext } from "./context.ts";
import { bayRhythm } from "./facade.ts";
import type { RoadSegment } from "./spatial.ts";
import type { LocalPoint } from "./tiles.ts";

/**
 * What each outer wall looks onto. street: a road a visitor could walk up from. party: another building, so it is
 * blank. rear: the back, facing away from the front. side: everything else. Courtyard walls are the holes'.
 */
export type Side = "street" | "side" | "rear" | "party";
export type Wall = {
  a: LocalPoint;
  b: LocalPoint;
  nx: number;
  nz: number;
  len: number;
  /** How well this wall faces a road. Lower is better; Infinity when it cannot. */
  street: number;
  party: boolean;
  side: Side;
  road: RoadSegment | null;
  /** A footway or alley runs within 3 m of this wall, so a back or side door is plausible. */
  access: boolean;
};
export type Frontage = {
  walls: Wall[];
  front: number;
  frontScore: number;
  facade: number;
  bays: (len: number) => number;
  doorBay: number;
  door: LocalPoint | null;
};

type World = Pick<ChunkContext, "footprints" | "roadIndex" | "entrances">;
type Body = Pick<Building, "seed" | "outer" | "minHeight" | "height" | "area" | "footprint" | "design">;

/** A road straight out from a wall within this many metres means the wall looks onto it: the second face of a corner. */
const FACING = 10;
/** No wall further than this from a road is a front. */
const FRONT = 26;
/** A mapped gate this close to the door's line pulls the door in line with it. */
const ALIGN = 3;
/** How deep a front garden may be for its gate still to belong to the door. */
const YARD = 15;
/** Roads nobody would give as an address. */
const minor = (s: RoadSegment | null) => (!s ? 0 : s.foot ? 2 : s.cls === "service" ? 3 : s.cls === "track" ? 4 : 0);

export const isTall = (b: Pick<Building, "height">) => b.height > 24;

/** Shared with the room server, which keeps doorways clear, so both always agree on where the door is. */
export function frontage(ctx: World, b: Body): Frontage {
  const rng = new Rng((b.seed ^ 0x5bd1e995) >>> 0);
  const ring = b.outer;
  const n = ring.length;
  const floating = b.minHeight >= 2.2;
  const tall = isTall(b);
  const facade = tall ? (rng.chance(0.45) ? 1 : 0) : b.area > 1500 ? 2 : 0;
  const bays = (len: number) => bayRhythm(len, b.design.storey, facade);
  const walls: Wall[] = [];
  let front = -1;
  let frontScore = FRONT;
  let facing = -1;
  let facingScore = FRONT;
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    const len = span(q.x - p.x, q.z - p.z);
    const nx = (q.z - p.z) / len;
    const nz = -(q.x - p.x) / len;
    const mx = (p.x + q.x) / 2;
    const mz = (p.z + q.z) / 2;
    const party = len > 0.5 && ctx.footprints.hits(mx + nx * 0.7, mz + nz * 0.7, 0, b.footprint);
    let street = Infinity;
    let road: RoadSegment | null = null;
    if (len > 2.2 && !party && !floating) {
      const probe = ctx.roadIndex.edgeDistance(mx + nx * 3, mz + nz * 3, 24);
      road = probe.seg;
      street = probe.d + minor(probe.seg) - Math.min(6, len) * 0.25;
      if (street < frontScore) {
        frontScore = street;
        front = i;
      }
    }
    const back = party || len < 1.2 ? null : ctx.roadIndex.edgeDistance(mx + nx * 1.5, mz + nz * 1.5, 3);
    const access = !!back?.seg && back.d < 1.5 && (back.seg.foot || back.seg.cls === "service");
    let faces = false;
    for (let k = 2; k <= FACING && street < Infinity && !faces; k += 2) {
      if (ctx.footprints.hits(mx + nx * k, mz + nz * k, 0, b.footprint)) break;
      faces = ctx.roadIndex.edgeDistance(mx + nx * k, mz + nz * k, 2, false).d < 0.3;
    }
    if (faces && street < facingScore) {
      facingScore = street;
      facing = i;
    }
    walls.push({ a: p, b: q, nx, nz, len, street, party, side: faces ? "street" : "side", road, access });
  }
  // A wall that sees the street outranks one merely nearer to it, behind another building.
  if (facing >= 0) {
    front = facing;
    frontScore = facingScore;
  }
  const f = front >= 0 ? walls[front] : null;
  let hidden = false;
  if (f && facing < 0) {
    const mx = (f.a.x + f.b.x) / 2;
    const mz = (f.a.z + f.b.z) / 2;
    for (let k = 2; k <= FRONT && !hidden; k += 2) {
      if (ctx.roadIndex.edgeDistance(mx + f.nx * k, mz + f.nz * k, 2).d < 0.3) break;
      hidden = ctx.footprints.hits(mx + f.nx * k, mz + f.nz * k, 0, b.footprint);
    }
  }
  for (const [i, w] of walls.entries()) {
    if (w.party) w.side = "party";
    else if ((i === front && !hidden) || (f && w.side === "street")) w.side = "street";
    else if (f && w.nx * f.nx + w.nz * f.nz < -0.5) w.side = "rear";
  }
  let doorBay = -1;
  let door: LocalPoint | null = null;
  if (f) {
    const count = bays(f.len);
    doorBay = Math.max(0, Math.min(count - 1, Math.floor(count / 2 + rng.range(-0.8, 0.8))));
    const ux = (f.b.x - f.a.x) / f.len;
    const uz = (f.b.z - f.a.z) / f.len;
    const usual = ((doorBay + 0.5) / count) * f.len;
    let near = ALIGN;
    let gateAt = -1;
    for (const g of ctx.entrances) {
      const along = (g.x - f.a.x) * ux + (g.z - f.a.z) * uz;
      const out = (g.x - f.a.x) * f.nx + (g.z - f.a.z) * f.nz;
      const off = Math.abs(along - usual);
      if (out > 0 && out <= YARD && along >= 0 && along <= f.len && (off < near || (off === near && along < gateAt))) {
        near = off;
        gateAt = along;
      }
    }
    if (gateAt >= 0) doorBay = Math.min(count - 1, Math.floor((gateAt / f.len) * count));
    const t = (doorBay + 0.5) / count;
    door = { x: f.a.x + (f.b.x - f.a.x) * t + f.nx * 0.6, z: f.a.z + (f.b.z - f.a.z) * t + f.nz * 0.6 };
  }
  return { walls, front, frontScore, facade, bays, doorBay, door };
}

import { hash32, project, ringBounds, type BuildingCollider, type WorldOrigin, type chunkBounds } from "@somewhere/shared";
import { KIND, hexToRgb, type PlacementAccum, type SurfaceAccum } from "../surface.ts";
import { centreOf, inside, meshOf, solidsOf } from "./parts.ts";
import { LANDSCAPES, RECORDS } from "./records/index.ts";
import type { LandmarkRecord, Landscape, XZ, Zone } from "./types.ts";

type Bounds = ReturnType<typeof chunkBounds>;

/** Landmark collider ids start above every id an ordinary chunk can hand out. */
const FIRST_ID = 2_000_000;

/** Records filed by whole degrees, so finding what stands near a chunk never means reading the whole collection. */
const shelf = new Map<string, LandmarkRecord[]>();
for (const r of RECORDS) {
  const key = `${Math.floor(r.anchor.lat)},${Math.floor(r.anchor.lon)}`;
  shelf.set(key, [...(shelf.get(key) ?? []), r]);
}

export function recordsNear(lat: number, lon: number): LandmarkRecord[] {
  const out: LandmarkRecord[] = [];
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) out.push(...(shelf.get(`${Math.floor(lat) + y},${((Math.floor(lon) + x + 540) % 360) - 180}`) ?? []));
  return out;
}

/** One record standing in a particular room: its own frame, carried into the room's. */
export class Placed {
  readonly ox: number;
  readonly oz: number;
  /** World height of the record's y = 0. */
  readonly y: number;
  private c: number;
  private s: number;
  constructor(readonly record: LandmarkRecord, origin: WorldOrigin) {
    const at = project(origin, record.anchor.lat, record.anchor.lon);
    this.ox = at.x;
    this.oz = at.z;
    this.y = record.datum - origin.elevation0;
    const t = (record.turnDeg * Math.PI) / 180;
    this.c = Math.cos(t);
    this.s = Math.sin(t);
  }
  turn = (x: number, z: number): [number, number] => [x * this.c - z * this.s, x * this.s + z * this.c];
  world = (x: number, z: number): [number, number] => {
    const [a, b] = this.turn(x, z);
    return [a + this.ox, b + this.oz];
  };
  local(x: number, z: number): [number, number] {
    const dx = x - this.ox;
    const dz = z - this.oz;
    return [dx * this.c + dz * this.s, -dx * this.s + dz * this.c];
  }
  near(b: Bounds, pad: number) {
    const r = this.record.radius + pad;
    return this.ox > b.minX - r && this.ox < b.maxX + r && this.oz > b.minZ - r && this.oz < b.maxZ + r;
  }
}

const edgeDistance = (ring: readonly XZ[], x: number, z: number) => {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, (x - a[0] - dx * t) ** 2 + (z - a[1] - dz * t) ** 2);
  }
  return Math.sqrt(best);
};

/** How far a point is from a climbing walk, and how high the walk is beside it. */
const beside = (line: ReadonlyArray<readonly [number, number, number]>, x: number, z: number) => {
  let best = { d2: Infinity, y: 0 };
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1)));
    const d2 = (x - a[0] - dx * t) ** 2 + (z - a[2] - dz * t) ** 2;
    if (d2 < best.d2) best = { d2, y: a[1] + (b[1] - a[1]) * t };
  }
  return { d: Math.sqrt(best.d2), y: best.y };
};
/** The ground lies this far under a graded walk, so coarse terrain never breaks through the paving. */
const UNDER = 0.22;

export type SiteSolids = { colliders: BuildingCollider[]; circles: number[]; decks: number[]; covers: number[]; beds: number[] };

/** Everything authored that reaches into one chunk. Null almost everywhere on Earth. */
export class Site {
  constructor(readonly placed: Placed[], private bounds: Bounds, readonly landscape: Landscape | null) {}

  /** Whether an ordinary building gives way to an authored one here. */
  replaces(x: number, z: number, id?: string): boolean {
    return this.placed.some((p) => {
      const { ids, within } = p.record.replaces;
      if (id !== undefined && ids.includes(id)) return true;
      const [lx, lz] = p.local(x, z);
      return within.some((ring) => inside(ring, lx, lz));
    });
  }

  keepsOut(what: Zone["no"][number], x: number, z: number): boolean {
    return this.placed.some((p) => {
      const [lx, lz] = p.local(x, z);
      return p.record.zones.some((zone) => zone.no.includes(what) && inside(zone.ring, lx, lz));
    });
  }

  /** The authored woodland over a point, if any. */
  forestAt(x: number, z: number): NonNullable<LandmarkRecord["forests"]>[number] | null {
    for (const p of this.placed) {
      if (!p.record.forests) continue;
      const [lx, lz] = p.local(x, z);
      for (const f of p.record.forests) if (inside(f.ring, lx, lz)) return f;
    }
    return null;
  }

  /** The parts of a line that stay when paths or walls give way. */
  trim<T extends { x: number; z: number }>(line: T[], what: "paths" | "walls"): Array<Array<{ x: number; z: number }>> {
    if (!this.placed.some((p) => p.record.zones.some((zone) => zone.no.includes(what)))) return [line];
    const out: Array<Array<{ x: number; z: number }>> = [];
    let run: Array<{ x: number; z: number }> = [];
    const close = () => {
      if (run.length > 1) out.push(run);
      run = [];
    };
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]];
      const n = Math.max(1, Math.ceil(Math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2) / 2));
      for (let k = 0; k <= n; k++) {
        const p = k === 0 ? a : k === n ? b : { x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n };
        if (this.keepsOut(what, p.x, p.z)) close();
        else if (k === 0 || k === n || run.length === 0 || this.keepsOut(what, a.x + ((b.x - a.x) * (k + 1)) / n, a.z + ((b.z - a.z) * (k + 1)) / n)) run.push(p);
      }
    }
    close();
    return out;
  }

  /** Terrain height after authored levelling. */
  level(x: number, z: number, h: number): number {
    for (const p of this.placed) {
      for (const l of p.record.levels) {
        const [lx, lz] = p.local(x, z);
        if (inside(l.ring, lx, lz)) h = l.y + p.y;
        else {
          const d = edgeDistance(l.ring, lx, lz) / l.ease;
          if (d < 1) h += (l.y + p.y - h) * (1 - d * d * (3 - 2 * d));
        }
      }
      if (p.record.grades) {
        const [lx, lz] = p.local(x, z);
        // Between two walks the ground keeps to the lower, so neither paving is broken by the other's bank.
        const near = p.record.grades.map((g) => { const b = beside(g.line, lx, lz); return { y: b.y, d: Math.max(0, b.d - g.half) / g.ease, w: b.d }; }).sort((a, b) => a.d - b.d || a.y - b.y || a.w - b.w)[0];
        if (near.d < 1) h += (near.y - UNDER + p.y - h) * (1 - near.d * near.d * (3 - 2 * near.d));
      }
    }
    return h;
  }

  paints() {
    return this.placed.flatMap((p) => p.record.paint.map(({ ring, ground }) => ({ ground, ring: ring.map(([x, z]) => { const w = p.world(x, z); return { x: w[0], z: w[1] }; }) })));
  }

  /** Walls, posts and walkable levels. Every chunk a piece reaches into carries it, under one id, so nothing opens at a seam. */
  solids(): SiteSolids {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    const out: SiteSolids = { colliders: [], circles: [], decks: [], covers: [], beds: [] };
    for (const p of this.placed) {
      const base = FIRST_ID + (hash32(p.record.id.length, [...p.record.id].reduce((h, c) => hash32(h, c.charCodeAt(0)), 7)) % 4096) * 1024;
      let n = 0;
      for (const part of p.record.parts) {
        const s = solidsOf(part);
        for (const { ring, y1, h } of s.rings) {
          const id = base + n++;
          const flat = new Float32Array(ring.flatMap(([x, z]) => p.world(x, z)));
          const b = ringBounds(flat);
          if (b.maxX >= minX && b.minX < maxX && b.maxZ >= minZ && b.minZ < maxZ) out.colliders.push({ ring: flat, ...b, height: h, top: p.y + y1, id });
        }
        for (const [x, z, r] of s.circles) {
          const w = p.world(x, z);
          if (w[0] >= minX && w[0] < maxX && w[1] >= minZ && w[1] < maxZ) out.circles.push(w[0], w[1], r);
        }
        for (const [into, strips] of [[out.decks, s.decks], [out.covers, s.covers], [out.beds, s.beds ?? []]] as const) for (const d of strips) {
          const [a, b] = [p.world(...d.from), p.world(...d.to)];
          const reach = d.half + 1;
          if (Math.max(a[0], b[0]) + reach >= minX && Math.min(a[0], b[0]) - reach < maxX && Math.max(a[1], b[1]) + reach >= minZ && Math.min(a[1], b[1]) - reach < maxZ) into.push(...a, ...b, d.half, d.y0 + p.y, d.y1 + p.y);
        }
      }
    }
    return out;
  }

  /** World height of the still water drawn in this chunk, if it has any. */
  still(): number | undefined {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    for (const p of this.placed) for (const part of p.record.parts) {
      if (part.shape !== "pool") continue;
      const [x, z] = p.world(...centreOf(part));
      if (x >= minX && x < maxX && z >= minZ && z < maxZ) return part.y + p.y;
    }
    return undefined;
  }

  /** Draws the parts whose middle lies in this chunk. */
  build(mesh: SurfaceAccum, place: PlacementAccum, water: SurfaceAccum) {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    for (const p of this.placed) {
      for (const part of p.record.parts) {
        const [x, z] = p.world(...centreOf(part));
        if (x < minX || x >= maxX || z < minZ || z >= maxZ) continue;
        if (part.shape === "pool") {
          // Kind 20 with variant 1 is water that lies still and mirrors.
          const ring = part.ring.map((q) => { const w = p.world(...q); return { x: w[0], y: part.y + p.y, z: w[1] }; });
          water.face(ring, [0, 1, 0], hexToRgb("#6FB3C4"), KIND.water, 1.37);
        }
        if (part.shape === "props") {
          const c = part.color ? hexToRgb(part.color) : undefined;
          for (const [i, [px, py, pz, s = 1, yaw = 0]] of part.at.entries()) {
            const w = p.world(px, pz);
            place.add(part.kind, { x: w[0], y: py + p.y, z: w[1], s, yaw: ((yaw - p.record.turnDeg) * Math.PI) / 180, c, phase: (hash32(i, 3) % 100) / 100 });
          }
        } else meshOf(part).into(mesh, p.world, p.turn, p.y, 0);
      }
    }
  }
}

/** Finds what is authored around a chunk, purely from where the chunk is. */
export function siteFor(origin: WorldOrigin, lat: number, lon: number, bounds: Bounds, pad: number): Site | null {
  const near = recordsNear(lat, lon);
  if (near.length === 0) return null;
  const placed = near.map((r) => new Placed(r, origin)).filter((p) => p.near(bounds, pad));
  const landscape = landscapeAt(lat, lon);
  return placed.length > 0 || landscape ? new Site(placed, bounds, landscape) : null;
}

export function landscapeAt(lat: number, lon: number): Landscape | null {
  for (const l of LANDSCAPES) if (lat >= l.bounds.south && lat <= l.bounds.north && lon >= l.bounds.west && lon <= l.bounds.east) return l;
  return null;
}
/** The light and air a room opens under, when a record nearby asks for its own. */
export function lightAt(lat: number, lon: number): Pick<LandmarkRecord, "sun" | "haze"> {
  let best: LandmarkRecord | null = null;
  let d = Infinity;
  for (const r of recordsNear(lat, lon)) {
    const dy = (r.anchor.lat - lat) * 111_000;
    const dx = (r.anchor.lon - lon) * 111_000 * Math.cos((lat * Math.PI) / 180);
    const far = Math.sqrt(dx * dx + dy * dy);
    if (far < Math.min(d, r.radius + 400)) {
      best = r;
      d = far;
    }
  }
  return { sun: best?.sun, haze: best?.haze };
}

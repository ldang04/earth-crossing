import { pointInRing, closestOnRing, span } from "@somewhere/shared";
import type { LocalPoint } from "./tiles.ts";

const key = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);

export class Grid<T> {
  private cells = new Map<number, T[]>();
  constructor(readonly size: number) {}
  insert(minX: number, minZ: number, maxX: number, maxZ: number, item: T) {
    for (let ix = Math.floor(minX / this.size); ix <= Math.floor(maxX / this.size); ix++) {
      for (let iz = Math.floor(minZ / this.size); iz <= Math.floor(maxZ / this.size); iz++) {
        const k = key(ix, iz);
        const list = this.cells.get(k);
        if (list) list.push(item);
        else this.cells.set(k, [item]);
      }
    }
  }
  query(x: number, z: number, r: number): Set<T> {
    const out = new Set<T>();
    for (let ix = Math.floor((x - r) / this.size); ix <= Math.floor((x + r) / this.size); ix++) {
      for (let iz = Math.floor((z - r) / this.size); iz <= Math.floor((z + r) / this.size); iz++) {
        for (const item of this.cells.get(key(ix, iz)) ?? []) out.add(item);
      }
    }
    return out;
  }
}

export type Footprint = { ring: Float32Array; minX: number; maxX: number; minZ: number; maxZ: number };

export class FootprintIndex {
  private grid = new Grid<Footprint>(30);
  add(f: Footprint) {
    this.grid.insert(f.minX, f.minZ, f.maxX, f.maxZ, f);
  }
  /** True when a point is inside, or within pad of, any building except `skip`. */
  hits(x: number, z: number, pad: number, skip?: Footprint): boolean {
    for (const f of this.grid.query(x, z, pad)) {
      if (f === skip || x < f.minX - pad || x > f.maxX + pad || z < f.minZ - pad || z > f.maxZ + pad) continue;
      if (pointInRing(x, z, f.ring)) return true;
      if (pad > 0 && closestOnRing(x, z, f.ring).d2 < pad * pad) return true;
    }
    return false;
  }
}

export type RoadSegment = { a: LocalPoint; b: LocalPoint; half: number; cls: string; foot: boolean };

export class RoadIndex {
  private grid = new Grid<RoadSegment>(30);
  add(s: RoadSegment) {
    const h = s.half;
    this.grid.insert(Math.min(s.a.x, s.b.x) - h, Math.min(s.a.z, s.b.z) - h, Math.max(s.a.x, s.b.x) + h, Math.max(s.a.z, s.b.z) + h, s);
  }
  /** Distance from a point to the nearest road edge. Negative means standing on the road. */
  edgeDistance(x: number, z: number, max: number, includeFoot = true): { d: number; seg: RoadSegment | null } {
    let d = max;
    let seg: RoadSegment | null = null;
    for (const s of this.grid.query(x, z, max)) {
      if (!includeFoot && s.foot) continue;
      const dx = s.b.x - s.a.x;
      const dz = s.b.z - s.a.z;
      const l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / l2)) : 0;
      const dist = span(x - s.a.x - dx * t, z - s.a.z - dz * t) - s.half;
      if (dist < d) {
        d = dist;
        seg = s;
      }
    }
    return { d, seg };
  }
}

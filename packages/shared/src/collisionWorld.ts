import { circleHitsCollider, closestOnRing, pointInRing, pointInWater } from "./collision.ts";
import { CHUNK_SIZE, chunkCoord, chunkKey, span } from "./geo.ts";
import { GROUND_SEGS, GROUND_STEP, sampleHeightGrid } from "./ground.ts";
import type { BuildingCollider, CollisionPayload } from "./types.ts";

const CELL = 25;
const cellKey = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);

type Indexed = {
  payload: CollisionPayload;
  buildings: Map<number, BuildingCollider[]>;
  circles: Map<number, number[]>;
};

function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return span(x - ax - dx * t, z - az - dz * t);
}

/** Chunked, grid-indexed collision. The browser and the room server run this same class. */
export class CollisionWorld {
  private chunks = new Map<string, Indexed>();

  has(cx: number, cz: number) {
    return this.chunks.has(chunkKey(cx, cz));
  }
  hasAt(x: number, z: number) {
    return this.has(chunkCoord(x), chunkCoord(z));
  }
  clear() {
    this.chunks.clear();
  }
  remove(cx: number, cz: number) {
    this.chunks.delete(chunkKey(cx, cz));
  }
  keys() {
    return [...this.chunks.keys()];
  }

  add(payload: CollisionPayload) {
    const buildings = new Map<number, BuildingCollider[]>();
    for (const b of payload.buildings) {
      for (let ix = Math.floor(b.minX / CELL); ix <= Math.floor(b.maxX / CELL); ix++) {
        for (let iz = Math.floor(b.minZ / CELL); iz <= Math.floor(b.maxZ / CELL); iz++) {
          const key = cellKey(ix, iz);
          const list = buildings.get(key);
          if (list) list.push(b);
          else buildings.set(key, [b]);
        }
      }
    }
    const circles = new Map<number, number[]>();
    for (let i = 0; i < payload.circles.length; i += 3) {
      const key = cellKey(Math.floor(payload.circles[i] / CELL), Math.floor(payload.circles[i + 1] / CELL));
      const list = circles.get(key);
      const c = [payload.circles[i], payload.circles[i + 1], payload.circles[i + 2]];
      if (list) list.push(...c);
      else circles.set(key, c);
    }
    this.chunks.set(chunkKey(payload.cx, payload.cz), { payload, buildings, circles });
  }

  private *around(x: number, z: number): Generator<Indexed> {
    // Buildings can lean over a chunk edge, so look at neighbours too.
    const seen = new Set<string>();
    for (const ox of [-60, 0, 60]) {
      for (const oz of [-60, 0, 60]) {
        const key = chunkKey(chunkCoord(x + ox), chunkCoord(z + oz));
        if (seen.has(key)) continue;
        seen.add(key);
        const chunk = this.chunks.get(key);
        if (chunk) yield chunk;
      }
    }
  }

  buildingsNear(x: number, z: number, radius: number): BuildingCollider[] {
    const out = new Map<number, BuildingCollider>();
    for (const chunk of this.around(x, z)) {
      for (let ix = Math.floor((x - radius) / CELL); ix <= Math.floor((x + radius) / CELL); ix++) {
        for (let iz = Math.floor((z - radius) / CELL); iz <= Math.floor((z + radius) / CELL); iz++) {
          for (const b of chunk.buildings.get(cellKey(ix, iz)) ?? []) out.set(b.id, b);
        }
      }
    }
    return [...out.values()];
  }

  height(x: number, z: number): number {
    const cx = chunkCoord(x);
    const cz = chunkCoord(z);
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk) return 0;
    const gx = (x - cx * CHUNK_SIZE) / GROUND_STEP;
    const gz = (z - cz * CHUNK_SIZE) / GROUND_STEP;
    const ground = sampleHeightGrid(chunk.payload.heights, GROUND_SEGS + 1, gx, gz);
    const water = chunk.payload.waterHeights;
    if (!water || !this.onBridge(x, z)) return ground;
    return Math.max(ground, sampleHeightGrid(water, GROUND_SEGS + 1, gx, gz) + 0.4);
  }

  /** Steepest rise per metre around a point. */
  slope(x: number, z: number, r = 0.5): number {
    const dx = (this.height(x + r, z) - this.height(x - r, z)) / (2 * r);
    const dz = (this.height(x, z + r) - this.height(x, z - r)) / (2 * r);
    return span(dx, dz);
  }

  onBridge(x: number, z: number): boolean {
    for (const chunk of this.around(x, z)) {
      const b = chunk.payload.bridges;
      for (let i = 0; i < b.length; i += 5) {
        if (segmentDistance(x, z, b[i], b[i + 1], b[i + 2], b[i + 3]) < b[i + 4]) return true;
      }
    }
    return false;
  }

  inWater(x: number, z: number): boolean {
    const chunk = this.chunks.get(chunkKey(chunkCoord(x), chunkCoord(z)));
    if (!chunk || !pointInWater(x, z, chunk.payload.waters)) return false;
    return !this.onBridge(x, z);
  }

  blocked(x: number, z: number, radius: number): boolean {
    if (this.inWater(x, z)) return true;
    if (this.buildingsNear(x, z, radius).some((b) => circleHitsCollider(x, z, radius, b))) return true;
    return this.hitCircle(x, z, radius) !== null;
  }

  nearDoor(x: number, z: number, radius: number): boolean {
    for (const chunk of this.around(x, z)) {
      const d = chunk.payload.doors;
      for (let i = 0; i < d.length; i += 2) if (Math.abs(d[i] - x) < radius && span(d[i] - x, d[i + 1] - z) < radius) return true;
    }
    return false;
  }

  private hitCircle(x: number, z: number, radius: number): [number, number, number] | null {
    for (const chunk of this.around(x, z)) {
      for (let ix = Math.floor((x - 1.5) / CELL); ix <= Math.floor((x + 1.5) / CELL); ix++) {
        for (let iz = Math.floor((z - 1.5) / CELL); iz <= Math.floor((z + 1.5) / CELL); iz++) {
          const list = chunk.circles.get(cellKey(ix, iz));
          if (!list) continue;
          for (let i = 0; i < list.length; i += 3) {
            if (span(x - list[i], z - list[i + 1]) < radius + list[i + 2]) return [list[i], list[i + 1], list[i + 2]];
          }
        }
      }
    }
    return null;
  }

  /** Push a circle out of walls and furniture. Extra circles are placed decorations. */
  resolve(x: number, z: number, radius: number, extra: ReadonlyArray<readonly [number, number, number]> = []): { x: number; z: number } {
    let px = x;
    let pz = z;
    const near = this.buildingsNear(x, z, radius + 1);
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      for (const b of near) {
        if (!circleHitsCollider(px, pz, radius, b)) continue;
        const c = closestOnRing(px, pz, b.ring);
        const d = Math.sqrt(c.d2) || 1e-6;
        const inside = pointInRing(px, pz, b.ring);
        const sign = inside ? 1 : -1;
        const push = inside ? d + radius : radius - d;
        px += ((c.x - px) / d) * sign * push;
        pz += ((c.z - pz) / d) * sign * push;
        moved = true;
      }
      const hit = this.hitCircle(px, pz, radius) ?? extra.find((c) => span(px - c[0], pz - c[1]) < radius + c[2]);
      if (hit) {
        const d = span(px - hit[0], pz - hit[1]) || 1e-6;
        const push = radius + hit[2] - d + 1e-4;
        px += ((px - hit[0]) / d) * push;
        pz += ((pz - hit[1]) / d) * push;
        moved = true;
      }
      if (!moved) break;
    }
    return { x: px, z: pz };
  }
}

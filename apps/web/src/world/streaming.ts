import { FAR_SIZE, landscapeAt } from "@somewhere/scenes";
import { CollisionWorld, chunkCoord, chunkKey, type ChunkPayload, type WorldOrigin, type WorldPins } from "@somewhere/shared";
import type { WorkerRequest } from "./chunkWorker.ts";

type Reply =
  | { type: "chunk"; id: number; payload: ChunkPayload }
  | { type: "relief"; id: number; ring: "far" | "mid"; x: number; z: number; size: number; heights: Float32Array }
  | { type: "error"; id: number; error: string };

const WORKERS = 2;
const RADIUS = 1;
/** Keep a chunk a little beyond the load radius, so pacing along an edge does not thrash. */
const KEEP = 2;

/** Streams chunks around the local walker. Each player runs their own, so friends can wander apart. */
export class ChunkStreamer {
  readonly chunks = new Map<string, ChunkPayload>();
  readonly collision = new CollisionWorld();
  error: string | null = null;
  onChunk: (payload: ChunkPayload) => void = () => {};
  onDrop: (key: string) => void = () => {};
  onRelief: (ring: "far" | "mid", x: number, z: number, size: number, heights: Float32Array) => void = () => {};

  private workers: Array<{ w: Worker; busy: boolean }> = [];
  private nextId = 1;
  private jobs = new Map<number, { key: string | null; slot: number; ring?: string }>();
  private pending = new Set<string>();
  private retryAt = new Map<string, number>();
  /** Rings of terrain beyond the streets, each rebuilt once the walker is well away from where it was centred. */
  private rings: Array<{ ring: "far" | "mid"; size: number; zoom: number; stray: number; at: { x: number; z: number } | null }> = [];

  constructor(readonly origin: WorldOrigin, readonly pins: WorldPins) {
    this.rings.push({ ring: "far", size: FAR_SIZE, zoom: 10, stray: 4000, at: null });
    if (landscapeAt(origin.lat, origin.lon)) this.rings.push({ ring: "mid", size: 12000, zoom: 12, stray: 2500, at: null });
    for (let i = 0; i < WORKERS; i++) {
      const w = new Worker(new URL("./chunkWorker.ts", import.meta.url), { type: "module" });
      w.onmessage = (event: MessageEvent<Reply>) => this.receive(event.data);
      this.workers.push({ w, busy: false });
    }
  }

  private receive(m: Reply) {
    const job = this.jobs.get(m.id);
    this.jobs.delete(m.id);
    if (!job) return;
    this.workers[job.slot].busy = false;
    if (job.key) this.pending.delete(job.key);
    if (m.type === "chunk") {
      this.error = null;
      this.chunks.set(chunkKey(m.payload.cx, m.payload.cz), m.payload);
      this.collision.add(m.payload);
      this.onChunk(m.payload);
    } else if (m.type === "relief") this.onRelief(m.ring, m.x, m.z, m.size, m.heights);
    else {
      this.error = m.error;
      if (job.key) this.retryAt.set(job.key, performance.now() + 4000);
      else for (const r of this.rings) if (r.ring === job.ring) r.at = null;
    }
  }

  private post(slot: number, key: string | null, request: WorkerRequest) {
    this.workers[slot].busy = true;
    this.jobs.set(request.id, { key, slot, ring: request.type === "relief" ? request.ring : undefined });
    this.workers[slot].w.postMessage(request);
  }

  update(x: number, z: number) {
    const cx = chunkCoord(x);
    const cz = chunkCoord(z);
    const wanted: Array<{ ix: number; iz: number; d: number }> = [];
    for (let ix = cx - RADIUS; ix <= cx + RADIUS; ix++) {
      for (let iz = cz - RADIUS; iz <= cz + RADIUS; iz++) {
        const key = chunkKey(ix, iz);
        if (this.chunks.has(key) || this.pending.has(key) || (this.retryAt.get(key) ?? 0) > performance.now()) continue;
        wanted.push({ ix, iz, d: Math.hypot((ix + 0.5) * 1000 - x, (iz + 0.5) * 1000 - z) });
      }
    }
    wanted.sort((a, b) => a.d - b.d);
    for (let slot = 0; slot < this.workers.length; slot++) {
      if (this.workers[slot].busy) continue;
      const next = wanted.shift();
      if (next) {
        const key = chunkKey(next.ix, next.iz);
        this.pending.add(key);
        this.post(slot, key, { type: "chunk", id: this.nextId++, cx: next.ix, cz: next.iz, origin: this.origin, pins: this.pins });
      } else if (this.chunks.size > 0) {
        const r = this.rings.find((q) => !q.at || Math.hypot(q.at.x - x, q.at.z - z) > q.stray);
        if (!r) continue;
        r.at = { x: cx * 1000 + 500, z: cz * 1000 + 500 };
        this.post(slot, null, { type: "relief", id: this.nextId++, ring: r.ring, size: r.size, zoom: r.zoom, ...r.at, origin: this.origin });
      }
    }
    for (const [key, chunk] of this.chunks) {
      if (Math.max(Math.abs(chunk.cx - cx), Math.abs(chunk.cz - cz)) < KEEP) continue;
      this.chunks.delete(key);
      this.collision.remove(chunk.cx, chunk.cz);
      this.onDrop(key);
    }
  }

  coverage() {
    let buildings = 0;
    let roads = 0;
    for (const c of this.chunks.values()) {
      buildings += c.buildingCount;
      roads += c.roadCount;
    }
    return { buildings, roads };
  }

  /** Name of the closest mapped street, for the place pill. */
  streetAt(x: number, z: number): string | null {
    let best: string | null = null;
    let d = 32;
    for (let ix = -1; ix <= 1; ix++) {
      const chunk = this.chunks.get(chunkKey(chunkCoord(x + ix * 30), chunkCoord(z)));
      for (const s of chunk?.streets ?? []) {
        const p = s.points;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const dx = p[i + 2] - p[i];
          const dz = p[i + 3] - p[i + 1];
          const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
          const dist = Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t);
          if (dist < d) {
            d = dist;
            best = s.name;
          }
        }
      }
    }
    return best;
  }

  dispose() {
    for (const { w } of this.workers) w.terminate();
  }
}

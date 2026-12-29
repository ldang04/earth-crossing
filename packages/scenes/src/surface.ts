import { CHUNK_SIZE, PLACEMENT_CELLS, type PlacementBuffer, type SurfaceBuffers, span } from "@somewhere/shared";

export type RGB = [number, number, number];

/** Surface kinds understood by the miniature shader. Keep in sync with apps/web/src/world/materials.ts. */
export const KIND = {
  wall: 0,
  barrelTile: 1,
  flatRoof: 2,
  trim: 3,
  slate: 4,
  metal: 5,
  masonry: 6,
  rock: 7,
  bronze: 8,
  marble: 9,
  sidewalk: 10,
  curb: 11,
  asphalt: 12,
  marking: 13,
  trail: 14,
  ballast: 15,
  bank: 16,
  cobble: 17,
  timber: 18,
  lacquer: 19,
  water: 20,
} as const;

const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

export function hexToRgb(hex: string): RGB {
  const n = hex.replace("#", "");
  const f = n.length === 3 ? [...n].map((c) => c + c).join("") : n;
  return [0, 2, 4].map((i) => srgbToLinear(parseInt(f.slice(i, i + 2), 16) / 255)) as RGB;
}
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const shade = (c: RGB, k: number): RGB => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];

class Grow {
  arr = new Float32Array(4096);
  n = 0;
  reserve(extra: number) {
    if (this.n + extra <= this.arr.length) return;
    const next = new Float32Array(Math.max(this.arr.length * 2, this.n + extra));
    next.set(this.arr);
    this.arr = next;
  }
  done() {
    return this.arr.slice(0, this.n);
  }
}

export type P = { x: number; y: number; z: number; u?: number; v?: number; nx?: number; ny?: number; nz?: number };

export class SurfaceAccum {
  private pos = new Grow();
  private nor = new Grow();
  private col = new Grow();
  private aux = new Grow();
  private bid = new Grow();
  private idx: number[] = [];
  count = 0;

  /** Vertices are stored relative to the chunk corner so far-away places keep full precision. */
  constructor(private ox: number, private oz: number) {}

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: RGB, u: number, v: number, kind: number, seed: number, bid: number) {
    for (const [g, n] of [[this.pos, 3], [this.nor, 3], [this.col, 3], [this.aux, 4], [this.bid, 1]] as const) g.reserve(n);
    const p = this.pos;
    p.arr[p.n++] = x - this.ox;
    p.arr[p.n++] = y;
    p.arr[p.n++] = z - this.oz;
    const n = this.nor;
    n.arr[n.n++] = nx;
    n.arr[n.n++] = ny;
    n.arr[n.n++] = nz;
    const k = this.col;
    k.arr[k.n++] = c[0];
    k.arr[k.n++] = c[1];
    k.arr[k.n++] = c[2];
    const a = this.aux;
    a.arr[a.n++] = u;
    a.arr[a.n++] = v;
    a.arr[a.n++] = kind;
    a.arr[a.n++] = seed;
    this.bid.arr[this.bid.n++] = bid;
    return this.count++;
  }

  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  /** Convex polygon facing `n`. Winding is fixed up here so callers only think about shape. */
  face(pts: P[], n: [number, number, number], c: RGB, kind: number, seed = 0, bid = 0) {
    if (pts.length < 3) return;
    let gx = 0;
    let gy = 0;
    let gz = 0;
    for (let i = 1; i + 1 < pts.length; i++) {
      const ax = pts[i].x - pts[0].x;
      const ay = pts[i].y - pts[0].y;
      const az = pts[i].z - pts[0].z;
      const bx = pts[i + 1].x - pts[0].x;
      const by = pts[i + 1].y - pts[0].y;
      const bz = pts[i + 1].z - pts[0].z;
      gx += ay * bz - az * by;
      gy += az * bx - ax * bz;
      gz += ax * by - ay * bx;
    }
    const flip = gx * n[0] + gy * n[1] + gz * n[2] < 0;
    const base = this.count;
    for (const p of pts) this.vertex(p.x, p.y, p.z, p.nx ?? n[0], p.ny ?? n[1], p.nz ?? n[2], c, p.u ?? 0, p.v ?? 0, kind, seed, bid);
    for (let i = 1; i + 1 < pts.length; i++) {
      if (flip) this.tri(base, base + i + 1, base + i);
      else this.tri(base, base + i, base + i + 1);
    }
  }

  /** Rounded bar between two points: ridge caps, rakes, rails, wires. */
  tube(a: P, b: P, r: number, c: RGB, kind: number, seed = 0, bid = 0, sides = 6) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const len = span(dx, dy, dz);
    if (len < 0.05) return;
    const d = [dx / len, dy / len, dz / len];
    const ref = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let sx = d[1] * ref[2] - d[2] * ref[1];
    let sy = d[2] * ref[0] - d[0] * ref[2];
    let sz = d[0] * ref[1] - d[1] * ref[0];
    const sl = span(sx, sy, sz);
    sx /= sl;
    sy /= sl;
    sz /= sl;
    const tx = sy * d[2] - sz * d[1];
    const ty = sz * d[0] - sx * d[2];
    const tz = sx * d[1] - sy * d[0];
    const base = this.count;
    for (let i = 0; i < sides; i++) {
      const ang = (i / sides) * Math.PI * 2;
      const nx = sx * Math.cos(ang) + tx * Math.sin(ang);
      const ny = sy * Math.cos(ang) + ty * Math.sin(ang);
      const nz = sz * Math.cos(ang) + tz * Math.sin(ang);
      this.vertex(a.x + nx * r, a.y + ny * r, a.z + nz * r, nx, ny, nz, c, 0, i, kind, seed, bid);
      this.vertex(b.x + nx * r, b.y + ny * r, b.z + nz * r, nx, ny, nz, c, len, i, kind, seed, bid);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.tri(base + i * 2, base + j * 2, base + i * 2 + 1);
      this.tri(base + i * 2 + 1, base + j * 2, base + j * 2 + 1);
    }
  }

  /** Packed to 36 bytes per vertex: dense old towns reach a million vertices per square kilometre. */
  toBuffers(): SurfaceBuffers {
    const n = this.count;
    const normals = new Int8Array(n * 4);
    const colors = new Uint8Array(n * 4);
    const uv = new Float32Array(n * 2);
    const kinds = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        normals[i * 4 + k] = Math.round(Math.max(-1, Math.min(1, this.nor.arr[i * 3 + k])) * 127);
        // Square-root encoding keeps dark tones smooth in 8 bits. The shader squares it back.
        colors[i * 4 + k] = Math.round(Math.sqrt(Math.max(0, Math.min(1, this.col.arr[i * 3 + k]))) * 255);
      }
      colors[i * 4 + 3] = 255;
      uv[i * 2] = this.aux.arr[i * 4];
      uv[i * 2 + 1] = this.aux.arr[i * 4 + 1];
      const style = Math.floor(this.aux.arr[i * 4 + 3]);
      kinds[i * 4] = this.aux.arr[i * 4 + 2];
      kinds[i * 4 + 1] = style;
      kinds[i * 4 + 2] = Math.round((this.aux.arr[i * 4 + 3] - style) * 255);
    }
    return { positions: this.pos.done(), normals, colors, uv, kinds, bid: this.bid.done(), indices: new Uint32Array(this.idx) };
  }
}

export type Place = { x: number; y: number; z: number; yaw?: number; s?: number; sx?: number; sy?: number; sz?: number; bid?: number; c?: RGB; phase?: number };

export class PlacementAccum {
  private kinds = new Map<string, number[]>();
  constructor(private ox: number, private oz: number) {}
  add(kind: string, p: Place) {
    let list = this.kinds.get(kind);
    if (!list) this.kinds.set(kind, (list = []));
    const s = p.s ?? 1;
    const c = p.c ?? [1, 1, 1];
    list.push(p.x - this.ox, p.y, p.z - this.oz, p.yaw ?? 0, (p.sx ?? 1) * s, (p.sy ?? 1) * s, (p.sz ?? 1) * s, p.bid ?? 0, c[0], c[1], c[2], p.phase ?? 0);
  }
  /** Bucket by cell so the client can gather only what is near the walker. */
  toBuffers(): Record<string, PlacementBuffer> {
    const n = PLACEMENT_CELLS;
    const size = CHUNK_SIZE / n;
    const out: Record<string, PlacementBuffer> = {};
    for (const [kind, list] of this.kinds) {
      const total = list.length / 12;
      const cellOf = (i: number) => {
        const ix = Math.max(0, Math.min(n - 1, Math.floor(list[i * 12] / size)));
        const iz = Math.max(0, Math.min(n - 1, Math.floor(list[i * 12 + 2] / size)));
        return iz * n + ix;
      };
      const cells = new Uint32Array(n * n + 1);
      for (let i = 0; i < total; i++) cells[cellOf(i) + 1]++;
      for (let i = 0; i < n * n; i++) cells[i + 1] += cells[i];
      const cursor = cells.slice();
      const data = new Float32Array(list.length);
      for (let i = 0; i < total; i++) {
        const at = cursor[cellOf(i)]++ * 12;
        for (let k = 0; k < 12; k++) data[at + k] = list[i * 12 + k];
      }
      out[kind] = { data, cells };
    }
    return out;
  }
}

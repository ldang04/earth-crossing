import earcut from "earcut";
import { KIND, hexToRgb, shade, type RGB, type SurfaceAccum } from "../surface.ts";
import type { Finish, Skin, XZ } from "./types.ts";

type V = [number, number, number];

/** Surface kind and its variant for every finish. The variant travels in the facade-style channel. */
const FINISH: Record<Finish, [kind: number, variant: number]> = {
  plain: [KIND.trim, 0],
  ashlar: [KIND.masonry, 0],
  blocks: [KIND.masonry, 1],
  rubble: [KIND.masonry, 2],
  rock: [KIND.rock, 0],
  marble: [KIND.marble, 0],
  bronze: [KIND.bronze, 0],
  paving: [KIND.sidewalk, 0],
  lawn: [KIND.rock, 1],
  slate: [KIND.slate, 0],
  metal: [KIND.metal, 0],
  tile: [KIND.barrelTile, 0],
  roof: [KIND.flatRoof, 0],
  lacquer: [KIND.lacquer, 0],
  inscribed: [KIND.lacquer, 1],
  brick: [KIND.masonry, 3],
  setts: [KIND.cobble, 1],
};

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => {
  const l = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A part being modelled, in its record's frame. Windings are settled when it is handed over, so shapes only think about form. */
export class Shape {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private aux: number[] = [];
  private idx: number[] = [];
  private c: RGB = [1, 1, 1];
  private kind = 0;
  private seed = 0;

  skin(s: Skin, k = 1) {
    const [kind, variant] = FINISH[s.finish];
    this.c = shade(hexToRgb(s.color), k);
    this.kind = kind;
    this.seed = variant + 0.37;
    return this;
  }
  get count() {
    return this.pos.length / 3;
  }

  vertex(p: V, n: V, u: number, v: number, k = 1, c = this.c) {
    this.pos.push(...p);
    this.nor.push(...n);
    this.col.push(c[0] * k, c[1] * k, c[2] * k);
    this.aux.push(u, v, this.kind, this.seed);
    return this.count - 1;
  }
  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  /** Flat convex face looking toward `out`. Texture runs in metres: along the wall and up it, or across the floor. */
  face(pts: V[], out: V, k: number | number[] = 1) {
    const n = unit(out);
    const flat = Math.abs(n[1]) > 0.75;
    const tl = Math.sqrt(n[0] * n[0] + n[2] * n[2]) || 1;
    const base = this.count;
    pts.forEach((p, i) => this.vertex(p, n, flat ? p[0] : (p[0] * n[2] - p[2] * n[0]) / tl, flat ? p[2] : p[1], typeof k === "number" ? k : k[i]));
    for (let i = 1; i + 1 < pts.length; i++) this.tri(base, base + i, base + i + 1);
  }

  /** Flat polygon of any outline at one height. */
  cap(ring: readonly XZ[], y: number, up: boolean, k = 1, holes: Array<readonly XZ[]> = []) {
    const all = [...ring, ...holes.flat()];
    const starts: number[] = [];
    let at = ring.length;
    for (const h of holes) {
      starts.push(at);
      at += h.length;
    }
    const base = this.count;
    for (const [x, z] of all) this.vertex([x, y, z], [0, up ? 1 : -1, 0], x, z, k);
    const t = earcut(all.flat() as number[], starts);
    for (let i = 0; i < t.length; i += 3) this.tri(base + t[i], base + t[i + 1], base + t[i + 2]);
  }

  /** Upright walls around an outline, facing out. */
  wall(ring: readonly XZ[], y0: number, y1: number, k0 = 1, k1 = 1, top: readonly XZ[] = ring) {
    let area = 0;
    for (let i = 0; i < ring.length; i++) {
      const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const s = area > 0 ? 1 : -1;
    let run = 0;
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      const [a, b, ta, tb] = [ring[i], ring[j], top[i], top[j]];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.sqrt(dx * dx + dz * dz);
      if (len < 1e-4) continue;
      const lean = y1 !== y0 ? (((a[0] - ta[0]) * dz - (a[1] - ta[1]) * dx) * s) / len / (y1 - y0) : 0;
      const n = unit([(dz / len) * s, lean, (-dx / len) * s]);
      const base = this.count;
      this.vertex([a[0], y0, a[1]], n, run, y0, k0);
      this.vertex([b[0], y0, b[1]], n, run + len, y0, k0);
      this.vertex([tb[0], y1, tb[1]], n, run + len, y1, k1);
      this.vertex([ta[0], y1, ta[1]], n, run, y1, k1);
      this.tri(base, base + 1, base + 2);
      this.tri(base, base + 2, base + 3);
      run += len;
    }
  }

  /** A box standing at `y0`, turned by `yaw` radians. */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, yaw = 0, k0 = 1) {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const ring = ([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]] as const).map(([x, z]) => [cx + x * c - z * s, cz + x * s + z * c] as XZ);
    this.wall(ring, y0, y0 + h, k0, 1);
    this.cap(ring, y0 + h, true);
    this.cap(ring, y0, false, 0.7);
  }

  /** Turned round an upright axis. Smooth around, crisp between the profile's own corners. */
  turned(cx: number, cz: number, profile: ReadonlyArray<readonly [number, number]>, sides: number, opts: { flute?: number; k?: (t: number) => number; from?: number; to?: number; squash?: number } = {}) {
    const { flute = 0, from = 0, to = Math.PI * 2, squash = 1 } = opts;
    const k = opts.k ?? (() => 1);
    const y0 = profile[0][1];
    const y1 = profile[profile.length - 1][1];
    for (let p = 0; p + 1 < profile.length; p++) {
      const [ra, ya] = profile[p];
      const [rb, yb] = profile[p + 1];
      const dr = rb - ra;
      const dy = yb - ya;
      const l = Math.sqrt(dr * dr + dy * dy);
      if (l < 1e-5) continue;
      const base = this.count;
      for (let i = 0; i <= sides; i++) {
        const a = from + ((to - from) * i) / sides;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const groove = flute && i % 2 ? 1 - flute : 1;
        const n = unit([(c * dy) / l, -dr / l, (s * dy) / l / squash]);
        for (const [r, y] of [[ra, ya], [rb, yb]]) this.vertex([cx + c * r * groove, y, cz + s * r * groove * squash], n, a * Math.max(ra, rb), y, k((y - y0) / (y1 - y0 || 1)) * (flute && i % 2 ? 0.72 : 1));
      }
      for (let i = 0; i < sides; i++) {
        const j = base + i * 2;
        this.tri(j, j + 2, j + 1);
        this.tri(j + 1, j + 2, j + 3);
      }
    }
  }

  /** A round bar through points. */
  bar(path: V[], r: number, sides = 6) {
    for (let i = 0; i + 1 < path.length; i++) {
      const d = unit(sub(path[i + 1], path[i]));
      const s = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      const t = cross(s, d);
      const base = this.count;
      for (let j = 0; j <= sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        const n: V = [s[0] * Math.cos(a) + t[0] * Math.sin(a), s[1] * Math.cos(a) + t[1] * Math.sin(a), s[2] * Math.cos(a) + t[2] * Math.sin(a)];
        for (const p of [path[i], path[i + 1]]) this.vertex([p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r], n, a * r, p[1]);
      }
      for (let j = 0; j < sides; j++) {
        const q = base + j * 2;
        this.tri(q, q + 2, q + 1);
        this.tri(q + 1, q + 2, q + 3);
      }
    }
  }

  /** Darkens or lightens everything modelled since `from`. */
  tone(from: number, k: number) {
    for (let i = from * 3; i < this.col.length; i++) this.col[i] *= k;
  }

  /** Moves everything modelled since `from`, turning normals with it. */
  move(from: number, place: (p: V) => V, turn: (n: V) => V) {
    for (let i = from * 3; i < this.pos.length; i += 3) {
      const p = place([this.pos[i], this.pos[i + 1], this.pos[i + 2]]);
      const n = turn([this.nor[i], this.nor[i + 1], this.nor[i + 2]]);
      for (let j = 0; j < 3; j++) {
        this.pos[i + j] = p[j];
        this.nor[i + j] = n[j];
      }
    }
  }

  /** Hands the finished form to the chunk, in world space. */
  into(accum: SurfaceAccum, world: (x: number, z: number) => [number, number], turn: (x: number, z: number) => [number, number], y: number, bid: number) {
    const base = accum.count;
    const { pos, nor, col, aux, idx } = this;
    for (let i = 0, a = 0; i < pos.length; i += 3, a += 4) {
      const [x, z] = world(pos[i], pos[i + 2]);
      const [nx, nz] = turn(nor[i], nor[i + 2]);
      accum.vertex(x, pos[i + 1] + y, z, nx, nor[i + 1], nz, [col[i], col[i + 1], col[i + 2]], aux[a], aux[a + 1], aux[a + 2], aux[a + 3], bid);
    }
    const at = (i: number): V => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
      const g = cross(sub(at(b), at(a)), sub(at(c), at(a)));
      const facing = g[0] * (nor[a * 3] + nor[b * 3] + nor[c * 3]) + g[1] * (nor[a * 3 + 1] + nor[b * 3 + 1] + nor[c * 3 + 1]) + g[2] * (nor[a * 3 + 2] + nor[b * 3 + 2] + nor[c * 3 + 2]);
      if (facing < 0) accum.tri(base + a, base + c, base + b);
      else accum.tri(base + a, base + b, base + c);
    }
  }
}

import type { Shape } from "./shape.ts";
import type { Maker } from "./parts.ts";
import type { OvalStorey, Skin, XZ } from "./types.ts";

type V = [number, number, number];
const TAU = Math.PI * 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** The same scatter every time, from whole numbers. 0..1. */
const chance = (a: number, b: number) => {
  let h = (Math.imul(a + 101, 374761393) + Math.imul(b + 57, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** An oval divided into bays of equal width along its curve. Bay 0 is centred on +x and they run toward +z. */
export function oval(at: XZ, rx: number, rz: number, bays: number) {
  const N = 1440;
  const run = [0];
  for (let i = 0; i < N; i++) {
    const [a, b] = [(i / N) * TAU, ((i + 1) / N) * TAU];
    const [dx, dz] = [(Math.cos(b) - Math.cos(a)) * rx, (Math.sin(b) - Math.sin(a)) * rz];
    run.push(run[i] + Math.sqrt(dx * dx + dz * dz));
  }
  const total = run[N];
  const angle = (bay: number) => {
    const turns = Math.floor(bay / bays);
    const s = (bay / bays - turns) * total;
    let [lo, hi] = [0, N];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (run[m] <= s) lo = m; else hi = m; }
    return ((lo + (s - run[lo]) / (run[hi] - run[lo] || 1)) / N + turns) * TAU;
  };
  const out = (bay: number): XZ => {
    const a = angle(bay);
    const [nx, nz] = [Math.cos(a) / rx, Math.sin(a) / rz];
    const l = Math.sqrt(nx * nx + nz * nz);
    return [nx / l, nz / l];
  };
  /** A point beside the curve, `d` metres outside it. */
  const point = (bay: number, d: number): XZ => {
    const a = angle(bay);
    const n = out(bay);
    return [at[0] + Math.cos(a) * rx + n[0] * d, at[1] + Math.sin(a) * rz + n[1] * d];
  };
  return { pitch: total / bays, angle, out, point };
}

/** Straight between the given points, level beyond them. */
const profile = (line: ReadonlyArray<readonly [number, number]> | undefined, x: number) => {
  if (!line || line.length === 0) return Infinity;
  if (x <= line[0][0]) return line[0][1];
  for (let i = 0; i + 1 < line.length; i++) if (x <= line[i + 1][0]) return lerp(line[i][1], line[i + 1][1], (x - line[i][0]) / (line[i + 1][0] - line[i][0] || 1));
  return line[line.length - 1][1];
};

/** Height of a round arch's underside, `u` from -1 to 1 across the opening. */
const curve = (u: number) => Math.sqrt(Math.max(0, 1 - u * u));

export const ovalwall: Maker<"ovalwall"> = {
  mesh(p, s) {
    const o = oval(p.at, p.r[0], p.r[1], p.bays);
    const sg = p.inward ? -1 : 1;
    const top = p.storeys[p.storeys.length - 1].y1;
    const whole = p.to - p.from + 1 >= p.bays;
    const pt = (b: number, d: number, y: number): V => { const [x, z] = o.point(b, d * sg); return [x, y, z]; };
    const facing = (b: number, k = 1): V => { const n = o.out(b); return [n[0] * k * sg, 0, n[1] * k * sg]; };
    const sideways = (b: number, k = 1): V => { const n = o.out(b); return [-n[1] * k, 0, n[0] * k]; };
    /** Where the masonry ends. Broken stone is uneven, but every face that meets there agrees on it. */
    const edge = (b: number) => {
      const y = profile(p.cut, b);
      if (y >= top) return top;
      const q = b * 4;
      const i = Math.floor(q);
      return Math.min(top, y + (lerp(chance(i, 9), chance(i + 1, 9), q - i) - 0.5) * (p.ragged ?? 0));
    };
    /** Upright strip between two bays, never higher than what still stands. */
    const strip = (b0: number, b1: number, d: number, lo: [number, number], hi: number, k: number, dir: 1 | -1 = 1) => {
      const [h0, h1] = [Math.max(lo[0], Math.min(hi, edge(b0))), Math.max(lo[1], Math.min(hi, edge(b1)))];
      if (h0 - lo[0] < 0.02 && h1 - lo[1] < 0.02) return;
      s.face([pt(b0, d, lo[0]), pt(b1, d, lo[1]), pt(b1, d, h1), pt(b0, d, h0)], facing((b0 + b1) / 2, dir), k);
    };
    const quarters = (b0: number, b1: number, each: (a: number, b: number) => void) => {
      const cuts = [b0, ...[-0.25, 0, 0.25].map((q) => Math.round((b0 + b1) / 2) + q).filter((q) => q > b0 + 1e-3 && q < b1 - 1e-3), b1];
      for (let i = 0; i + 1 < cuts.length; i++) each(cuts[i], cuts[i + 1]);
    };

    const storey = (st: OvalStorey, level: number, b: number) => {
      const h = st.y1 - st.y0;
      const cornice = st.cornice ?? 0;
      const head = st.y1 - cornice;
      const open = st.open && (b - (st.open.first ?? 0)) % (st.open.every ?? 1) === 0 ? st.open : undefined;
      const [b0, b1] = [b - 0.5, b + 0.5];
      const front = level === 0 && p.doors?.includes(b) ? undefined : st.back;
      const back = front === undefined;
      const deep = front?.depth ?? p.thick;
      s.skin(p.skin);
      if (!open) {
        quarters(b0, b1, (x, y) => { strip(x, y, 0, [st.y0, st.y0], st.y1, 1); strip(x, y, -p.thick, [st.y0, st.y0], st.y1, 0.8, -1); });
      } else {
        const half = open.w / 2 / o.pitch;
        const [l, r] = [b - half, b + half];
        const rise = open.square ? 0 : open.w / 2;
        const [sill, spring] = [st.y0 + (open.sill ?? 0), st.y0 + open.spring];
        const n = open.square ? 2 : 10;
        const at = (i: number) => l + (r - l) * (i / n);
        const under = (i: number) => spring + rise * curve((2 * i) / n - 1);
        const faces: Array<[number, number, 1 | -1]> = back ? [[0, 1, 1], [-p.thick, 0.76, -1]] : [[0, 1, 1], [-p.thick, 0.8, -1]];
        for (const [d, k, dir] of faces) {
          if (dir === -1 && !back) { quarters(b0, b1, (x, y) => strip(x, y, d, [st.y0, st.y0], st.y1, k, dir)); continue; }
          strip(b0, l, d, [st.y0, st.y0], st.y1, k, dir);
          strip(r, b1, d, [st.y0, st.y0], st.y1, k, dir);
          for (let i = 0; i < n; i++) strip(at(i), at(i + 1), d, [under(i), under(i + 1)], st.y1, k, dir);
          if (sill > st.y0 + 0.02) strip(l, r, d, [st.y0, st.y0], sill, k, dir);
        }
        // The thickness of the wall seen through the opening, darker the further in.
        const stands = Math.min(edge(l), edge(b), edge(r));
        for (let i = 0; i < n; i++) {
          if (Math.min(edge(at(i)), edge(at(i + 1))) < Math.max(under(i), under(i + 1))) continue;
          const lean = ((i + 0.5) / n - 0.5) * -2;
          const side = sideways(b, lean);
          s.face([pt(at(i), -deep, under(i)), pt(at(i + 1), -deep, under(i + 1)), pt(at(i + 1), 0, under(i + 1)), pt(at(i), 0, under(i))], open.square ? [0, -1, 0] : [side[0], -0.8, side[2]], [0.44, 0.44, 0.72, 0.72]);
        }
        for (const [e, turn] of [[l, 1], [r, -1]] as const) {
          const y = Math.min(spring, edge(e));
          if (y > sill + 0.05) s.face([pt(e, -deep, sill), pt(e, 0, sill), pt(e, 0, y), pt(e, -deep, y)], sideways(e, turn), [0.46, 0.8, 0.8, 0.46]);
        }
        if (stands > sill) s.face([pt(l, -deep, sill), pt(r, -deep, sill), pt(r, 0, sill), pt(l, 0, sill)], [0, 1, 0], [0.5, 0.5, 0.86, 0.86]);
        if (front) {
          s.skin(front.skin);
          for (let i = 0; i < n; i++) {
            const [ya, yb] = [Math.min(under(i), edge(at(i))), Math.min(under(i + 1), edge(at(i + 1)))];
            if (Math.min(ya, yb) > sill) s.face([pt(at(i), -deep, sill), pt(at(i + 1), -deep, sill), pt(at(i + 1), -deep, yb), pt(at(i), -deep, ya)], facing(b), [0.95, 0.95, 0.7, 0.7]);
          }
          s.skin(p.skin);
        }
        // Impost blocks where the arch springs, and the raised band that follows it round.
        if (open.trim && stands > spring + rise) {
          s.skin(p.trim ?? p.skin);
          const w = open.trim / o.pitch;
          for (let i = 0; i < n; i++) {
            const lift = (j: number, by: number): V => { const u = (2 * j) / n - 1; return pt(b + u * (half + by / o.pitch), 0.09, spring + (rise + by) * curve(u)); };
            s.face([lift(i, 0), lift(i + 1, 0), lift(i + 1, open.trim), lift(i, open.trim)], facing(b), 1.04);
          }
          for (const [x0, x1] of [[l - w * 1.7, l], [r, r + w * 1.7]]) {
            s.face([pt(x0, 0.14, spring - 0.38), pt(x1, 0.14, spring - 0.38), pt(x1, 0.14, spring), pt(x0, 0.14, spring)], facing(b), 1);
            s.face([pt(x0, 0, spring - 0.38), pt(x1, 0, spring - 0.38), pt(x1, 0.14, spring - 0.38), pt(x0, 0.14, spring - 0.38)], [0, -1, 0], 0.5);
            s.face([pt(x0, 0, spring), pt(x1, 0, spring), pt(x1, 0.14, spring), pt(x0, 0.14, spring)], [0, 1, 0], 1);
          }
          s.skin(p.skin);
        }
      }
      if (st.order) for (const e of b === p.to && !whole ? [b0, b1] : [b0]) {
        const y1 = Math.min(head, edge(e) - 0.4);
        if (y1 < st.y0 + 1.5) continue;
        s.skin(p.trim ?? p.skin);
        const [r, broken] = [st.order.r, y1 < head];
        const [n, t] = [o.out(e), sideways(e)];
        const w: XZ = [n[0] * sg, n[1] * sg];
        const c = o.point(e, 0);
        const put = (x: number, d: number, y: number): V => [c[0] + t[0] * x + w[0] * d, y, c[1] + t[2] * x + w[1] * d];
        const block = (half: number, d: number, a: number, z: number, k = 1) => {
          s.face([put(-half, d, a), put(half, d, a), put(half, d, z), put(-half, d, z)], [w[0], 0, w[1]], k);
          for (const q of [-1, 1]) s.face([put(half * q, 0, a), put(half * q, d, a), put(half * q, d, z), put(half * q, 0, z)], [t[0] * q, 0, t[2] * q], k * 0.86);
          s.face([put(-half, 0, z), put(half, 0, z), put(half, d, z), put(-half, d, z)], [0, 1, 0], k);
          s.face([put(-half, 0, a), put(half, 0, a), put(half, d, a), put(-half, d, a)], [0, -1, 0], 0.5);
        };
        const base = st.y0 + (st.order.plinth ?? 0.9);
        block(r * 1.5, r * 1.35, st.y0, base);
        const cap = broken ? y1 : y1 - r * (st.order.style === "corinthian" ? 2 : 1.1);
        if (st.order.style === "pilaster") block(r * 0.95, r * 0.42, base, cap);
        else {
          const sides = 7;
          const ring = (i: number, k: number): [number, number, V] => {
            const a = (i / sides) * Math.PI;
            const [x, d] = [-Math.cos(a), Math.sin(a)];
            return [x * r * k, d * r * k, [t[0] * x + w[0] * d, 0, t[2] * x + w[1] * d]];
          };
          for (let i = 0; i < sides; i++) {
            const [a, z] = [ring(i, 1), ring(i + 1, 1)];
            const [ta, tz] = [ring(i, 0.88), ring(i + 1, 0.88)];
            const at = s.count;
            [[a, base], [z, base], [tz, cap], [ta, cap]].forEach(([q, y]) => { const g = q as [number, number, V]; s.vertex(put(g[0], g[1], y as number), g[2], g[0], y as number, y === base ? 0.9 : 1); });
            s.tri(at, at + 1, at + 2);
            s.tri(at, at + 2, at + 3);
          }
        }
        if (broken) continue;
        if (st.order.style === "corinthian") { block(r * 1.02, r * 1.05, cap, cap + r * 0.9, 0.84); block(r * 1.28, r * 1.3, cap + r * 0.9, y1 - 0.16, 0.92); block(r * 1.5, r * 1.45, y1 - 0.16, y1); }
        else if (st.order.style === "ionic") { block(r * 1.5, r * 1.15, cap + r * 0.2, y1 - 0.2, 0.88); block(r * 1.35, r * 1.35, y1 - 0.2, y1); }
        else block(r * 1.4, r * 1.35, cap + r * 0.3, y1);
      }
      if (cornice) {
        s.skin(p.trim ?? p.skin);
        const lip = st.lip ?? Math.min(0.7, cornice * 0.45);
        // Architrave, frieze and the ledge above them.
        const steps: Array<[number, number, number]> = [[0.2, head, head + cornice * 0.3], [0.12, head + cornice * 0.3, head + cornice * 0.66], [lip, head + cornice * 0.66, st.y1]];
        quarters(b0, b1, (x, y) => {
          if (Math.min(edge(x), edge(y)) < st.y1 - 0.01) return;
          for (const [d, lo, hi] of steps) {
            s.face([pt(x, d, lo), pt(y, d, lo), pt(y, d, hi), pt(x, d, hi)], facing(b), d === lip ? 1.06 : 0.96);
            s.face([pt(x, 0, lo), pt(y, 0, lo), pt(y, d, lo), pt(x, d, lo)], [0, -1, 0], 0.5);
          }
          s.face([pt(x, 0, st.y1), pt(y, 0, st.y1), pt(y, lip, st.y1), pt(x, lip, st.y1)], [0, 1, 0], 1);
        });
      }
      if (st.brackets) {
        const { y, count, size } = st.brackets;
        s.skin(p.trim ?? p.skin);
        for (let i = 0; i < count; i++) {
          const e = b0 + (i + 0.5) / count;
          if (edge(e) < st.y0 + y + 1) continue;
          const [x, , z] = pt(e, size * 0.45, 0);
          const n = o.out(e);
          s.box(x, st.y0 + y, z, size * 0.8, size, size * 1.1, Math.atan2(n[1], n[0]) - Math.PI / 2, 0.8);
        }
      }
      if (st.holes) {
        // Where the iron clamps were prised out for their metal, the stone is pocked all over.
        s.skin({ color: st.holes.color, finish: "plain" });
        const clear = open ? open.w / 2 + (open.trim ?? 0) + 0.15 : 0;
        for (let i = 0; i < st.holes.count; i++) {
          const [u, v] = [chance(b * 64 + i, level * 7 + 1), chance(b * 64 + i, level * 7 + 2)];
          const y = st.y0 + 0.5 + v * (head - st.y0 - 1);
          const x = (u - 0.5) * o.pitch;
          if (open && y < st.y0 + open.spring + clear && Math.abs(x) < clear) continue;
          const [e, w] = [b + x / o.pitch, 0.07 + chance(i, b) * 0.09];
          if (edge(e) < y + 0.6 || h < 3) continue;
          s.face([pt(e - w / o.pitch, 0.02, y - w), pt(e + w / o.pitch, 0.02, y - w), pt(e + w / o.pitch, 0.02, y + w * 1.2), pt(e - w / o.pitch, 0.02, y + w * 1.2)], facing(e));
        }
      }
    };

    for (let b = p.from; b <= p.to; b++) {
      p.storeys.forEach((st, i) => storey(st, i, b));
      s.skin(p.broken ?? p.skin);
      quarters(b - 0.5, b + 0.5, (x, y) => {
        const [h0, h1] = [edge(x), edge(y)];
        s.face([pt(x, 0, h0), pt(y, 0, h1), pt(y, -p.thick, h1), pt(x, -p.thick, h0)], [0, 1, 0], 0.98);
      });
      // Floors of the passage behind the wall, one over each storey that still has its vault.
      if (p.passage) for (const st of p.storeys.slice(0, p.passage.floors)) {
        const d = p.thick + p.passage.w;
        if (Math.min(edge(b - 0.5), edge(b + 0.5)) < st.y1) continue;
        s.skin(p.skin);
        s.face([pt(b - 0.5, -p.thick, st.y1), pt(b + 0.5, -p.thick, st.y1), pt(b + 0.5, -d, st.y1), pt(b - 0.5, -d, st.y1)], [0, 1, 0], 0.7);
        s.face([pt(b - 0.5, -p.thick, st.y1 - 1), pt(b + 0.5, -p.thick, st.y1 - 1), pt(b + 0.5, -d, st.y1 - 1), pt(b - 0.5, -d, st.y1 - 1)], [0, -1, 0], 0.42);
      }
    }
    if (whole) return;
    s.skin(p.broken ?? p.skin);
    for (const [e, turn] of [[p.from - 0.5, -1], [p.to + 0.5, 1]] as const) {
      const d = p.ends ?? p.thick;
      s.face([pt(e, 0, p.storeys[0].y0), pt(e, -d, p.storeys[0].y0), pt(e, -d, edge(e)), pt(e, 0, edge(e))], sideways(e, turn), 0.9);
    }
  },
  solids: (p) => {
    const out = { rings: [] as Array<{ ring: XZ[]; y1: number; h: number }>, circles: [], decks: [], covers: [] };
    if (p.solid === false) return out;
    const o = oval(p.at, p.r[0], p.r[1], p.bays);
    const sg = p.inward ? -1 : 1;
    const y0 = p.storeys[0].y0;
    const top = p.storeys[p.storeys.length - 1].y1;
    const add = (b0: number, b1: number) => {
      const y1 = Math.min(top, profile(p.cut, (b0 + b1) / 2));
      out.rings.push({ ring: [o.point(b0, 0.2 * sg), o.point(b1, 0.2 * sg), o.point(b1, -p.thick * sg), o.point(b0, -p.thick * sg)], y1, h: y1 - y0 });
    };
    for (let b = p.from; b <= p.to; b++) {
      const open = p.storeys[0].open;
      if (p.doors?.includes(b) && open) { const half = open.w / 2 / o.pitch; add(b - 0.5, b - half); add(b + half, b + 0.5); }
      else add(b - 0.5, b + 0.5);
    }
    return out;
  },
};

export const bowl: Maker<"bowl"> = {
  mesh(p, s) {
    const o = oval(p.at, p.outer[0], p.outer[1], p.bays);
    const pt = (b: number, t: number, y: number): V => {
      const a = o.angle(b);
      return [p.at[0] + Math.cos(a) * lerp(p.inner[0], p.outer[0], t), y, p.at[1] + Math.sin(a) * lerp(p.inner[1], p.outer[1], t)];
    };
    const missing = (b: number) => p.gaps?.includes(((b % p.bays) + p.bays) % p.bays) ?? false;
    const last = p.rows.length - 1;
    const height = (b: number, i: number) => p.rows[i][1] + (i === 0 || i === last ? 0 : (chance(b, 31 + (i >> 1)) - 0.5) * (p.rough ?? 0));
    for (let b = 0; b < p.bays; b++) {
      if (missing(b)) continue;
      const n = o.out(b);
      for (let i = 0; i < last; i++) {
        const [[t0], [t1]] = [p.rows[i], p.rows[i + 1]];
        const [y0, y1] = [height(b, i), height(b, i + 1)];
        const upright = t1 - t0 < 1e-3;
        s.skin(upright ? p.wall : p.skin);
        const run = Math.max(0.01, (t1 - t0) * (p.outer[0] - p.inner[0]));
        s.face([pt(b - 0.5, t0, y0), pt(b + 0.5, t0, y0), pt(b + 0.5, t1, y1), pt(b - 0.5, t1, y1)], upright ? [-n[0], 0, -n[1]] : [(-n[0] * (y1 - y0)) / run, 1, (-n[1] * (y1 - y0)) / run], upright ? [0.74, 0.74, 1, 1] : (0.9 + chance(b, i) * 0.14));
        if (upright) continue;
        s.skin(p.wall);
        for (const q of [-1, 1]) s.face([pt(b + q * 0.5, t0, p.foot), pt(b + q * 0.5, t1, p.foot), pt(b + q * 0.5, t1, y1), pt(b + q * 0.5, t0, y0)], [-n[1] * q, 0, n[0] * q], 0.82);
      }
    }
    // Walls that once carried the seats, standing like spokes now that the seats are gone.
    for (const f of p.fins ?? []) for (let b = 0; b < p.bays; b += f.every ?? 1) {
      if (missing(b) || missing(b + 1)) continue;
      const e = b + 0.5;
      const drop = (chance(b, 77) - 0.4) * f.rough;
      const [i0, i1] = [pt(e, f.from[0], f.from[1]), pt(e, f.to[0], f.to[1] - Math.max(0, drop))];
      const l = Math.sqrt((i1[0] - i0[0]) ** 2 + (i1[2] - i0[2]) ** 2);
      const side: V = [-(i1[2] - i0[2]) / l, 0, (i1[0] - i0[0]) / l];
      const off = (q: V, w: number, y = q[1]): V => [q[0] + side[0] * w, y, q[2] + side[2] * w];
      const w = f.thick / 2;
      s.skin(f.skin);
      for (const k of [-1, 1]) s.face([off(i0, w * k, f.foot), off(i1, w * k, f.foot), off(i1, w * k), off(i0, w * k)], [side[0] * k, 0, side[2] * k], [0.72, 0.72, 1, 1]);
      s.face([off(i0, -w), off(i0, w), off(i1, w), off(i1, -w)], [0, 1, 0], 1.06);
      s.face([off(i0, -w, f.foot), off(i0, w, f.foot), off(i0, w), off(i0, -w)], [side[2], 0, -side[0]].map((v, i) => (i === 1 ? 0 : v * Math.sign(side[2] * (i0[0] - i1[0]) - side[0] * (i0[2] - i1[2])) || 0)) as V, 0.9);
    }
  },
  solids: (p) => {
    const o = oval(p.at, p.outer[0], p.outer[1], p.bays);
    const y1 = Math.max(...p.rows.map(([, y]) => y));
    const pt = (b: number, t: number): XZ => { const a = o.angle(b); return [p.at[0] + Math.cos(a) * lerp(p.inner[0], p.outer[0], t), p.at[1] + Math.sin(a) * lerp(p.inner[1], p.outer[1], t)]; };
    // Three rows, so whoever stands inside sees over the low seats in front.
    const tiers = 3;
    const rings = Array.from({ length: p.bays }, (_, b) => b).filter((b) => !p.gaps?.includes(b)).flatMap((b) => Array.from({ length: tiers }, (_, i) => {
      const [t0, t1] = [i / tiers, (i + 1) / tiers];
      const y = Math.min(y1, Math.max(...p.rows.filter(([t]) => t <= t1 + 1e-6).map(([, h]) => h)));
      return { ring: [pt(b - 0.5, t0), pt(b + 0.5, t0), pt(b + 0.5, t1), pt(b - 0.5, t1)], y1: y, h: y - p.foot };
    }));
    return { rings, circles: [], decks: [], covers: [] };
  },
};

export const gateway: Maker<"gateway"> = {
  mesh(p, s: Shape) {
    const l = Math.sqrt((p.to[0] - p.from[0]) ** 2 + (p.to[1] - p.from[1]) ** 2);
    const d: XZ = [(p.to[0] - p.from[0]) / l, (p.to[1] - p.from[1]) / l];
    const n: XZ = [-d[1], d[0]];
    const half = p.thick / 2;
    const at = (x: number, y: number, z: number): V => [p.from[0] + d[0] * x + n[0] * z, y, p.from[1] + d[1] * x + n[1] * z];
    const skins = (inner: boolean): Skin => (inner ? p.inner ?? p.skin : p.skin);
    const openings = [...p.openings].sort((a, b) => a.at - b.at);
    const steps = 14;
    for (const k of [-1, 1]) {
      const out: V = [n[0] * k, 0, n[1] * k];
      s.skin(p.skin);
      let x = 0;
      for (const o of [...openings, { at: l, w: 0, spring: 0 }]) {
        s.face([at(x, p.y0, half * k), at(o.at - o.w / 2, p.y0, half * k), at(o.at - o.w / 2, p.y1, half * k), at(x, p.y1, half * k)], out);
        x = o.at + o.w / 2;
        if (!o.w) continue;
        const arc = (i: number) => { const u = (2 * i) / steps - 1; return [o.at + (u * o.w) / 2, p.y0 + o.spring + (o.w / 2) * curve(u)] as const; };
        for (let i = 0; i < steps; i++) {
          const [a, b] = [arc(i), arc(i + 1)];
          s.face([at(a[0], a[1], half * k), at(b[0], b[1], half * k), at(b[0], p.y1, half * k), at(a[0], p.y1, half * k)], out);
        }
      }
    }
    for (const [x, k] of [[0, -1], [l, 1]]) s.face([at(x, p.y0, -half), at(x, p.y0, half), at(x, p.y1, half), at(x, p.y1, -half)], [d[0] * k, 0, d[1] * k], 0.94);
    s.face([at(0, p.y1, -half), at(l, p.y1, -half), at(l, p.y1, half), at(0, p.y1, half)], [0, 1, 0]);
    s.skin(skins(true));
    for (const o of openings) {
      const y = p.y0 + o.spring;
      for (const k of [-1, 1]) s.face([at(o.at + (o.w / 2) * k, p.y0, -half), at(o.at + (o.w / 2) * k, p.y0, half), at(o.at + (o.w / 2) * k, y, half), at(o.at + (o.w / 2) * k, y, -half)], [-d[0] * k, 0, -d[1] * k], 0.7);
      for (let i = 0; i < steps; i++) {
        const [u, v] = [(2 * i) / steps - 1, (2 * (i + 1)) / steps - 1];
        const m = (u + v) / 2;
        s.face([at(o.at + (u * o.w) / 2, y + (o.w / 2) * curve(u), -half), at(o.at + (v * o.w) / 2, y + (o.w / 2) * curve(v), -half), at(o.at + (v * o.w) / 2, y + (o.w / 2) * curve(v), half), at(o.at + (u * o.w) / 2, y + (o.w / 2) * curve(u), half)], [-d[0] * m, -curve(m), -d[1] * m], 0.6);
      }
    }
  },
  solids: (p) => {
    const l = Math.sqrt((p.to[0] - p.from[0]) ** 2 + (p.to[1] - p.from[1]) ** 2);
    const d: XZ = [(p.to[0] - p.from[0]) / l, (p.to[1] - p.from[1]) / l];
    const at = (x: number, z: number): XZ => [p.from[0] + d[0] * x - d[1] * z, p.from[1] + d[1] * x + d[0] * z];
    const rings: Array<{ ring: XZ[]; y1: number; h: number }> = [];
    let x = 0;
    for (const o of [...p.openings].sort((a, b) => a.at - b.at).concat({ at: l, w: 0, spring: 0 })) {
      const end = o.at - o.w / 2;
      if (end > x + 0.05) rings.push({ ring: [at(x, -p.thick / 2), at(end, -p.thick / 2), at(end, p.thick / 2), at(x, p.thick / 2)], y1: p.y1, h: p.y1 - p.y0 });
      x = o.at + o.w / 2;
    }
    return { rings, circles: [], decks: [], covers: [] };
  },
};

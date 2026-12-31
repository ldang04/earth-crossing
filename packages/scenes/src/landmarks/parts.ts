import { Rng } from "@somewhere/shared";
import { bowl, gateway, ovalwall } from "./ovals.ts";
import { hexToRgb } from "../surface.ts";
import { skin as sculptSkin } from "./sculpt.ts";
import { Shape } from "./shape.ts";
import type { ArcadeStorey, Part, XZ } from "./types.ts";

type V = [number, number, number];
type Of<K extends Part["shape"]> = Extract<Part, { shape: K }>;

/** What a part does to a walker, in the record's frame. */
export type Solids = {
  rings: Array<{ ring: XZ[]; y1: number; h: number }>;
  circles: Array<readonly [x: number, z: number, r: number]>;
  decks: Array<{ from: XZ; to: XZ; half: number; y0: number; y1: number }>;
  /** Undersides of low roofs, laid out like decks. */
  covers: Array<{ from: XZ; to: XZ; half: number; y0: number; y1: number }>;
  /** Grass laid on a raised level, laid out like decks. Nothing stands on it differently, it only sounds softer. */
  beds?: Array<{ from: XZ; to: XZ; half: number; y0: number; y1: number }>;
};
const none = (): Solids => ({ rings: [], circles: [], decks: [], covers: [] });

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const dist = (a: XZ, b: XZ) => Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
/** Unit direction from a to b, and the side facing the viewer when walking along +x. */
function along(a: XZ, b: XZ) {
  const l = dist(a, b) || 1;
  const d: XZ = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  return { l, d, n: [-d[1], d[0]] as XZ };
}
const rect = (from: XZ, to: XZ): XZ[] => {
  const [x0, x1, z0, z1] = [Math.min(from[0], to[0]), Math.max(from[0], to[0]), Math.min(from[1], to[1]), Math.max(from[1], to[1])];
  return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
};
const strip = (a: XZ, b: XZ, half: number): XZ[] => {
  const { n } = along(a, b);
  return [[a[0] - n[0] * half, a[1] - n[1] * half], [b[0] - n[0] * half, b[1] - n[1] * half], [b[0] + n[0] * half, b[1] + n[1] * half], [a[0] + n[0] * half, a[1] + n[1] * half]];
};
export const circle = (cx: number, cz: number, r: number, sides = 20, squash = 1): XZ[] => Array.from({ length: sides }, (_, i) => [cx + Math.cos((i / sides) * Math.PI * 2) * r, cz + Math.sin((i / sides) * Math.PI * 2) * r * squash] as XZ);

/** The outline pushed out by `d` metres, corners kept square. */
export function grow(ring: readonly XZ[], d: number | ((i: number) => number)): XZ[] {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const s = area > 0 ? 1 : -1;
  return ring.map((p, i) => {
    const a = along(ring[(i + ring.length - 1) % ring.length], p);
    const b = along(p, ring[(i + 1) % ring.length]);
    const nx = -(a.n[0] + b.n[0]) * s;
    const nz = -(a.n[1] + b.n[1]) * s;
    const l2 = nx * nx + nz * nz;
    const by = (typeof d === "number" ? d : d(i)) * Math.min(2 / Math.max(l2, 0.5), 2.4);
    return [p[0] + nx * by, p[1] + nz * by];
  });
}

/** A bend instead of a corner, ends kept where they are. */
export function smooth(line: ReadonlyArray<Readonly<V>>, rounds = 3): V[] {
  let out = line.map((p) => [...p] as V);
  for (let k = 0; k < rounds && out.length > 2; k++) {
    const next: V[] = [out[0]];
    for (let i = 0; i + 1 < out.length; i++) {
      const at = (t: number) => out[i].map((v, j) => lerp(v, out[i + 1][j], t)) as V;
      if (i > 0) next.push(at(0.25));
      if (i + 2 < out.length) next.push(at(0.75));
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}
/** Evenly spaced stations along a line, each with the way it is heading. */
function stations(line: readonly V[], count: number): Array<{ p: V; d: XZ }> {
  const runs = line.slice(1).map((b, i) => dist([line[i][0], line[i][2]], [b[0], b[2]]));
  const total = runs.reduce((a, b) => a + b, 0);
  let [i, before] = [0, 0];
  return Array.from({ length: count }, (_, k) => {
    const s = count > 1 ? (k / (count - 1)) * total : total / 2;
    while (i + 1 < runs.length && before + runs[i] < s) before += runs[i++];
    const [a, b] = [line[i], line[i + 1]];
    const t = Math.min(1, (s - before) / (runs[i] || 1));
    return { p: a.map((v, j) => lerp(v, b[j], t)) as V, d: along([a[0], a[2]], [b[0], b[2]]).d };
  });
}
const sideways = ({ p, d }: { p: V; d: XZ }, by: number): XZ => [p[0] - d[1] * by, p[2] + d[0] * by];

/** Extra corners so that no side is longer than `step`. */
function dense(ring: readonly XZ[], step: number): XZ[] {
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.round(dist(a, b) / step));
    return Array.from({ length: n }, (_, k) => [lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)] as XZ);
  });
}

function column(s: Shape, x: number, z: number, y0: number, y1: number, r: number, order: "ionic" | "plain", dir: XZ, fluted = false) {
  const h = y1 - y0;
  const base = Math.min(r * 1.1, h * 0.12);
  const cap = Math.min(r * (order === "ionic" ? 1.25 : 1.1), h * 0.16);
  s.turned(x, z, [[r * 1.42, y0], [r * 1.42, y0 + base * 0.35], [r * 1.18, y0 + base * 0.6], [r * 1.24, y0 + base * 0.8], [r, y0 + base]], 16, { k: (t) => 0.75 + t * 0.25 });
  s.turned(x, z, [[r, y0 + base], [r * 0.99, y0 + h * 0.4], [r * 0.86, y1 - cap]], fluted ? 40 : 14, { flute: fluted ? 0.07 : 0 });
  if (order === "ionic") {
    s.turned(x, z, [[r * 0.86, y1 - cap], [r * 1.12, y1 - cap * 0.5]], 14, { k: () => 0.85 });
    // The scrolls either side, their eyes facing front and back.
    for (const side of [-1, 1]) {
      const cx = x + dir[0] * r * 1.08 * side;
      const cz = z + dir[1] * r * 1.08 * side;
      const n: XZ = [-dir[1], dir[0]];
      s.bar([[cx - n[0] * r * 1.05, y1 - cap * 0.58, cz - n[1] * r * 1.05], [cx + n[0] * r * 1.05, y1 - cap * 0.58, cz + n[1] * r * 1.05]], cap * 0.36, 12);
      for (const end of [-1, 1]) {
        const at: V = [cx + n[0] * r * 1.05 * end, y1 - cap * 0.58, cz + n[1] * r * 1.05 * end];
        const disc = Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2;
          return [at[0] + dir[0] * Math.cos(a) * cap * 0.36, at[1] + Math.sin(a) * cap * 0.36, at[2] + dir[1] * Math.cos(a) * cap * 0.36] as V;
        });
        s.face(disc, [n[0] * end, 0, n[1] * end], 0.88);
      }
    }
  } else s.turned(x, z, [[r * 0.86, y1 - cap], [r * 0.95, y1 - cap * 0.75], [r * 1.35, y1 - cap * 0.2]], 14, { k: (t) => 0.7 + 0.3 * t });
  s.box(x, y1 - cap * 0.2, z, r * 2.7, cap * 0.2, r * 2.7, Math.atan2(dir[1], dir[0]));
}

function storey(s: Shape, p: Of<"arcade">, st: ArcadeStorey) {
  const [cx, cz] = p.at;
  const squash = p.squash ?? 1;
  const at = (a: number, r: number, y: number): V => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r * squash];
  const out = (a: number, k = 1): V => {
    const n = [Math.cos(a) * squash, Math.sin(a)];
    const l = Math.sqrt(n[0] ** 2 + n[1] ** 2);
    return [(n[0] / l) * k, 0, (n[1] / l) * k];
  };
  const cornice = st.cornice ?? 0.45;
  const top = st.y1 - cornice;
  const bay = (Math.PI * 2) / st.bays;
  const inner = st.r - st.depth;
  const wide = (bay * st.open * st.r) / 2;
  const rise = st.square ? 0 : wide;
  const spring = Math.max(st.y0 + 0.5, top - rise - Math.min(0.55, (st.y1 - st.y0) * 0.09));
  const sill = st.y0 + (st.sill ?? 0);
  const arcs = st.square ? 2 : Math.max(6, Math.min(14, Math.round(wide * 5)));
  const free = st.columns === "free";
  for (let b = 0; b < st.bays; b++) {
    const a0 = b * bay;
    const mid = a0 + bay / 2;
    const half = (bay * st.open) / 2;
    s.skin(p.skin);
    const faces: Array<[r: number, dir: number, k: number]> = st.core === undefined ? [[st.r, 1, 1], [inner, -1, 0.74]] : [[st.r, 1, 1]];
    for (const [r, dir, k] of faces) {
      for (const [from, to] of [[a0, mid - half], [mid + half, a0 + bay]]) {
        const y = free ? spring : st.y0;
        s.face([at(from, r, y), at(to, r, y), at(to, r, top), at(from, r, top)], out((from + to) / 2, dir), k);
      }
      for (let i = 0; i < arcs; i++) {
        const ts = [i / arcs, (i + 1) / arcs];
        const as = ts.map((t) => mid - half + half * 2 * t);
        const ys = ts.map((t) => spring + rise * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)));
        s.face([at(as[0], r, ys[0]), at(as[1], r, ys[1]), at(as[1], r, top), at(as[0], r, top)], out((as[0] + as[1]) / 2, dir), k);
      }
      if (sill > st.y0 + 0.02) s.face([at(mid - half, r, st.y0), at(mid + half, r, st.y0), at(mid + half, r, sill), at(mid - half, r, sill)], out(mid, dir), k);
    }
    // The thickness of the arch, in its own shadow.
    for (let i = 0; i < arcs && rise > 0; i++) {
      const as = [i / arcs, (i + 1) / arcs].map((t) => mid - half + half * 2 * t);
      const ys = [i / arcs, (i + 1) / arcs].map((t) => spring + rise * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)));
      const lean = (i + 0.5) / arcs - 0.5;
      s.face([at(as[0], inner, ys[0]), at(as[1], inner, ys[1]), at(as[1], st.r, ys[1]), at(as[0], st.r, ys[0])], [-Math.sin(mid) * -lean * 2, -1, Math.cos(mid) * -lean * 2], [0.5, 0.5, 0.72, 0.72]);
    }
    if (st.square) s.face([at(mid - half, inner, spring), at(mid + half, inner, spring), at(mid + half, st.r, spring), at(mid - half, st.r, spring)], [0, -1, 0], 0.55);
    if (!free) {
      for (const [a, turn] of [[mid - half, 1], [mid + half, -1]]) s.face([at(a, inner, sill), at(a, st.r, sill), at(a, st.r, spring), at(a, inner, spring)], [-Math.sin(a) * turn, 0, Math.cos(a) * turn], [0.52, 0.78, 0.78, 0.52]);
      if (sill > st.y0 + 0.02) s.face([at(mid - half, inner, sill), at(mid + half, inner, sill), at(mid + half, st.r, sill), at(mid - half, st.r, sill)], [0, 1, 0], 0.7);
    }
    if (st.columns !== "none") {
      const r = st.columnR ?? 0.25;
      const [x, , z] = at(a0, free ? st.r - st.depth / 2 : st.r + r * 0.15, 0);
      s.skin(p.column ?? p.skin);
      column(s, x, z, st.y0, free ? spring : top, r, "plain", [-Math.sin(a0), Math.cos(a0)]);
    }
  }
  const sides = Math.max(48, st.bays * 2);
  if (st.core !== undefined) {
    s.skin({ color: p.shade, finish: p.skin.finish });
    s.turned(cx, cz, [[st.core, st.y0], [st.core, top]], sides, { k: (t) => 0.86 - t * 0.3, squash });
  }
  s.skin(p.skin);
  const back = st.core ?? inner;
  const lip = Math.min(0.42, cornice * 0.8);
  s.turned(cx, cz, [[back, top], [st.r + 0.06, top]], sides, { k: () => 0.55, squash });
  s.turned(cx, cz, [[st.r + 0.06, top], [st.r + 0.1, top + cornice * 0.35], [st.r + lip, top + cornice * 0.7], [st.r + lip, st.y1]], sides, { squash });
  s.turned(cx, cz, [[st.r + lip, st.y1], [back - 0.5, st.y1]], sides, { squash, k: () => 0.92 });
  if (st.core === undefined) s.turned(cx, cz, [[inner, st.y1], [inner, top]], sides, { k: () => 0.7, squash });
}

export type Maker<K extends Part["shape"]> = { mesh: (p: Of<K>, s: Shape) => void; solids: (p: Of<K>) => Solids };

/** Every shape the generator can build. They describe form and nothing else: which landmark uses one is up to its record. */
export const MAKERS: { [K in Part["shape"]]: Maker<K> } = {
  terrace: {
    mesh(p, s) {
      const ring = rect(p.from, p.to);
      s.skin(p.side).wall(ring, p.y0, p.y1, 0.82, 1);
      // A coping stone, so the edge catches the light.
      const cope = grow(ring, 0.12);
      s.wall(cope, p.y1 - 0.18, p.y1);
      s.cap(cope, p.y1 - 0.18, false, 0.6);
      s.skin(p.top).cap(cope, p.y1, true);
      for (const bed of p.beds ?? []) {
        const b = rect(bed.from, bed.to);
        s.skin(p.side).wall(b, p.y1, p.y1 + 0.16);
        s.cap(b, p.y1 + 0.16, true, 1, [grow(b, -0.22)]);
        s.skin({ color: "#8FB653", finish: "lawn" }).cap(grow(b, -0.22), p.y1 + 0.15, true);
      }
    },
    solids: (p) => {
      if (p.walk === false) return { ...none(), rings: [{ ring: rect(p.from, p.to), y1: p.y1, h: p.y1 - p.y0 }] };
      const strip = ({ from, to }: { from: XZ; to: XZ }) => {
        const x = (from[0] + to[0]) / 2;
        return { from: [x, from[1]] as XZ, to: [x, to[1]] as XZ, half: Math.abs(to[0] - from[0]) / 2, y0: p.y1, y1: p.y1 };
      };
      return { ...none(), decks: [strip(p)], beds: p.beds?.map(strip) };
    },
  },

  flight: {
    mesh(p, s) {
      const { l, d, n } = along(p.foot, p.head);
      const [run, rise] = [l / p.steps, (p.y1 - p.y0) / p.steps];
      const at = (t: number, side: number, y: number): V => [p.foot[0] + d[0] * t + n[0] * side, y, p.foot[1] + d[1] * t + n[1] * side];
      const nose = Math.min(0.03, run * 0.1);
      s.skin(p.skin);
      for (let i = 0; i < p.steps; i++) {
        const [t, y] = [i * run, p.y0 + i * rise];
        s.face([at(t, -p.half, y), at(t, p.half, y), at(t, p.half, y + rise), at(t, -p.half, y + rise)], [-d[0], 0, -d[1]], [0.68, 0.68, 0.92, 0.92]);
        s.face([at(t - nose, -p.half, y + rise), at(t - nose, p.half, y + rise), at(t + run, p.half, y + rise), at(t + run, -p.half, y + rise)], [0, 1, 0], [1.05, 1.05, 0.86, 0.86]);
        for (const side of [-1, 1]) s.face([at(t, p.half * side, p.y0 - 0.4), at(t + run, p.half * side, p.y0 - 0.4), at(t + run, p.half * side, y + rise), at(t, p.half * side, y + rise)], [n[0] * side, 0, n[1] * side], 0.9);
      }
    },
    // Feet follow the slope of the steps, so nobody bounces up a staircase.
    solids: (p) => ({ ...none(), decks: [{ from: p.foot, to: p.head, half: p.half, y0: p.y0, y1: p.y1 }] }),
  },

  prism: {
    mesh(p, s) {
      let top: readonly XZ[] = p.ring;
      if (p.taper) {
        const c = p.ring.reduce((m, q) => [m[0] + q[0] / p.ring.length, m[1] + q[1] / p.ring.length], [0, 0]);
        top = p.ring.map((q) => [lerp(q[0], c[0], p.taper!), lerp(q[1], c[1], p.taper!)] as XZ);
      }
      s.skin(p.side).wall(p.ring, p.y0, p.y1, 0.86, 1, top);
      s.skin(p.top ?? p.side).cap(top, p.y1, true);
      for (const b of p.bands ?? []) {
        const ring = grow(p.ring, b.out);
        s.skin(b.skin ?? p.side).wall(ring, b.y, b.y + b.h);
        s.cap(ring, b.y, false, 0.55, []);
        s.cap(ring, b.y + b.h, true);
      }
    },
    solids: (p) => (p.solid === false ? none() : { ...none(), rings: [{ ring: p.ring, y1: p.y1, h: p.y1 - p.y0 }] }),
  },

  colonnade: {
    mesh(p, s) {
      const { d, l } = along(p.from, p.to);
      s.skin(p.skin);
      for (let i = 0; i < p.count; i++) {
        const t = p.count > 1 ? (i / (p.count - 1)) * l : 0;
        column(s, p.from[0] + d[0] * t, p.from[1] + d[1] * t, p.y0, p.y1, p.r, p.order, d, p.fluted);
      }
      if (!p.beam) return;
      const { h, d: deep } = p.beam;
      const mid: XZ = [(p.from[0] + p.to[0]) / 2, (p.from[1] + p.to[1]) / 2];
      const yaw = Math.atan2(d[1], d[0]);
      const w = l + p.r * 2.7;
      // Architrave in two steps, a plain frieze, then the cornice throwing its shadow.
      s.box(mid[0], p.y1, mid[1], w, h * 0.16, deep, yaw, 0.9);
      s.box(mid[0], p.y1 + h * 0.16, mid[1], w + 0.14, h * 0.18, deep + 0.14, yaw);
      s.box(mid[0], p.y1 + h * 0.34, mid[1], w, h * 0.36, deep, yaw, 0.92);
      s.box(mid[0], p.y1 + h * 0.7, mid[1], w + 0.5, h * 0.1, deep + 0.5, yaw, 0.8);
      s.box(mid[0], p.y1 + h * 0.8, mid[1], w + 1.3, h * 0.2, deep + 1.3, yaw, 0.85);
    },
    solids: (p) => {
      const { d, l } = along(p.from, p.to);
      return { ...none(), circles: Array.from({ length: p.count }, (_, i) => {
        const t = p.count > 1 ? (i / (p.count - 1)) * l : 0;
        return [p.from[0] + d[0] * t, p.from[1] + d[1] * t, p.r * 1.3] as const;
      }) };
    },
  },

  turned: {
    mesh(p, s) {
      s.skin(p.skin).turned(p.at[0], p.at[1], p.profile, p.sides ?? 40);
      if (!p.ribs) return;
      s.skin({ color: p.ribColor ?? p.skin.color, finish: "plain" });
      for (let i = 0; i < p.ribs; i++) {
        const a = (i / p.ribs) * Math.PI * 2;
        s.bar(p.profile.map(([r, y]) => [p.at[0] + Math.cos(a) * r, y, p.at[1] + Math.sin(a) * r] as V), 0.16, 5);
      }
    },
    solids: (p) => (p.solid ? { ...none(), rings: [{ ring: circle(p.at[0], p.at[1], p.solid), y1: p.profile[p.profile.length - 1][1], h: p.profile[p.profile.length - 1][1] - p.profile[0][1] }] } : none()),
  },

  arcade: {
    mesh(p, s) {
      const from = s.count;
      for (const st of p.storeys) storey(s, p, st);
      const last = p.storeys[p.storeys.length - 1];
      if (p.crown !== undefined) s.skin(p.skin).cap(circle(p.at[0], p.at[1], last.r - 0.3, 48, p.squash), p.crown, true, 0.9);
      if (!p.lean) return;
      const { deg, toward, pivotY } = p.lean;
      const l = Math.sqrt(toward[0] ** 2 + toward[1] ** 2);
      const [dx, dz] = [toward[0] / l, toward[1] / l];
      const [c, sn] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
      const tip = (x: number, y: number, z: number): V => {
        const u = x * dx + z * dz;
        const du = u * c + y * sn - u;
        return [x + dx * du, y * c - u * sn, z + dz * du];
      };
      s.move(from, ([x, y, z]) => {
        const q = tip(x - p.at[0], y - pivotY, z - p.at[1]);
        return [q[0] + p.at[0], q[1] + pivotY, q[2] + p.at[1]];
      }, ([x, y, z]) => tip(x, y, z));
    },
    solids: (p) => {
      const last = p.storeys[p.storeys.length - 1];
      return { ...none(), rings: [{ ring: circle(p.at[0], p.at[1], p.solid, 28, p.squash), y1: last.y1, h: last.y1 - p.storeys[0].y0 }] };
    },
  },

  ovalwall,
  bowl,
  gateway,

  bays: {
    mesh(p, s) {
      const { l, d, n } = along(p.from, p.to);
      const o = p.out ?? 0.03;
      const at = (t: number, y: number, z: number): V => [p.from[0] + d[0] * t + n[0] * z, y, p.from[1] + d[1] * t + n[1] * z];
      const fw = Math.min(0.42, p.w * 0.16);
      const fd = p.depth ?? 0.2;
      for (let i = 0; i < p.count; i++) {
        const c = ((i + 0.5) / p.count) * l;
        const y1 = p.y0 + p.h - (p.arch ? p.w / 2 : 0);
        const outline: Array<[number, number]> = [[-p.w / 2, p.y0], [p.w / 2, p.y0], [p.w / 2, y1]];
        if (p.arch) for (let k = 1; k < 10; k++) outline.push([(Math.cos((k / 10) * Math.PI) * p.w) / 2, y1 + (Math.sin((k / 10) * Math.PI) * p.w) / 2]);
        outline.push([-p.w / 2, y1]);
        s.skin({ color: p.glass, finish: "plain" }).face(outline.map(([x, y]) => at(c + x, y, o)), [n[0], 0, n[1]], outline.map(([, y]) => 1.25 - (0.5 * (y - p.y0)) / p.h));
        s.skin(p.frame);
        // The surround stands proud all the way round.
        const outer = outline.map(([x, y]) => {
          const up = y > p.y0 + 0.01;
          if (!p.arch || y <= y1 + 1e-6) return [x + Math.sign(x) * fw, up ? y + (p.arch ? 0 : fw) : y] as [number, number];
          const k = 1 + fw / (p.w / 2);
          return [x * k, y1 + (y - y1) * k] as [number, number];
        });
        for (let k = 1; k < outline.length; k++) {
          const j = (k + 1) % outline.length;
          const [a, b, oa, ob] = [outline[k], outline[j], outer[k], outer[j]];
          s.face([at(c + a[0], a[1], o + fd), at(c + b[0], b[1], o + fd), at(c + ob[0], ob[1], o + fd), at(c + oa[0], oa[1], o + fd)], [n[0], 0, n[1]]);
          const mx = (a[0] + b[0]) / 2;
          const my = (a[1] + b[1]) / 2 - (p.y0 + p.h * 0.5);
          s.face([at(c + a[0], a[1], o), at(c + b[0], b[1], o), at(c + b[0], b[1], o + fd), at(c + a[0], a[1], o + fd)], [-d[0] * mx, -my, -d[1] * mx], [0.5, 0.5, 0.8, 0.8]);
          s.face([at(c + oa[0], oa[1], 0), at(c + ob[0], ob[1], 0), at(c + ob[0], ob[1], o + fd), at(c + oa[0], oa[1], o + fd)], [d[0] * mx, my, d[1] * mx], 0.9);
        }
      }
    },
    solids: none,
  },

  gable: {
    mesh(p, s) {
      const { l, d, n } = along(p.from, p.to);
      const at = (t: number, side: number, y: number): V => [p.from[0] + d[0] * t + n[0] * side, y, p.from[1] + d[1] * t + n[1] * side];
      const over = 0.35;
      for (const side of [-1, 1]) {
        s.skin(p.skin);
        const slope = Math.sqrt(p.half ** 2 + p.rise ** 2);
        const base = s.count;
        const nn: V = [(n[0] * side * p.rise) / slope, p.half / slope, (n[1] * side * p.rise) / slope];
        const drop = (over * p.rise) / p.half;
        s.vertex(at(-over, (p.half + over) * side, p.y0 - drop), nn, 0, slope);
        s.vertex(at(l + over, (p.half + over) * side, p.y0 - drop), nn, l, slope);
        s.vertex(at(l + over, 0, p.y0 + p.rise), nn, l, 0);
        s.vertex(at(-over, 0, p.y0 + p.rise), nn, 0, 0);
        s.tri(base, base + 1, base + 2);
        s.tri(base, base + 2, base + 3);
      }
      s.skin(p.end);
      for (const [t, dir] of [[0, -1], [l, 1]]) s.face([at(t, -p.half, p.y0), at(t, p.half, p.y0), at(t, 0, p.y0 + p.rise)], [d[0] * dir, 0, d[1] * dir]);
    },
    solids: none,
  },

  sculpt: {
    mesh(p, s) {
      const m = sculptSkin(p.ops, p.cell);
      const a = ((p.turnDeg ?? 0) * Math.PI) / 180;
      const [c, sn] = [Math.cos(a), Math.sin(a)];
      s.skin({ color: "#FFFFFF", finish: p.finish });
      const colors = m.colors.map(hexToRgb);
      const base = s.count;
      const seed = p.seed ?? 0;
      for (let i = 0; i < m.shade.length; i++) {
        const [x, y, z] = [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]];
        const [nx, ny, nz] = [m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2]];
        s.vertex([p.at[0] + x * c - z * sn, p.at[1] + y, p.at[2] + x * sn + z * c], [nx * c - nz * sn, ny, nx * sn + nz * c], x + seed * 7.3, y, m.shade[i], colors[m.colorOf[i]]);
      }
      for (let i = 0; i < m.indices.length; i += 3) s.tri(base + m.indices[i], base + m.indices[i + 1], base + m.indices[i + 2]);
    },
    solids: (p) => {
      if (!p.solid) return none();
      if ("r" in p.solid) return { ...none(), rings: [{ ring: circle(p.at[0], p.at[2], p.solid.r, 12), y1: p.at[1] + 3, h: 3 }] };
      return { ...none(), rings: [{ ring: p.solid.ring, y1: p.at[1] + 3, h: 3 }] };
    },
  },

  strata: {
    mesh(p, s) {
      const ring = dense(p.ring, 1.7);
      const rng = new Rng(p.seed);
      // Joints run down through every course, so the face reads as cracked blocks and not as a stack of plates.
      const joint = ring.map(() => rng.range(-0.5, 0.5));
      let y = p.top;
      let first = true;
      for (const c of p.courses) {
        const edge = grow(ring, (i) => c.out + (joint[i] * 0.7 + rng.range(-0.5, 0.5)) * p.rough);
        s.skin({ color: c.color, finish: "rock" });
        s.wall(edge, y - c.h, y, 0.62, 1.04);
        if (first) s.skin(p.cap);
        s.cap(edge, y, true);
        first = false;
        y -= c.h;
      }
    },
    solids: none,
  },

  guard: {
    mesh(p, s) {
      s.skin(p.skin);
      for (let i = 0; i + 1 < p.line.length; i++) {
        const [a, b, ya, yb] = [p.line[i], p.line[i + 1], p.y[i], p.y[i + 1]];
        const { l, d } = along(a, b);
        if (p.style === "wall") {
          const n = Math.max(1, Math.round(l / 1.6));
          for (let k = 0; k < n; k++) {
            const t = (k + 0.5) / n;
            const y = lerp(ya, yb, t);
            s.box(a[0] + d[0] * l * t, y - 0.3, a[1] + d[1] * l * t, l / n + 0.04, p.h + 0.3 + ((k * 7) % 3) * 0.035, p.thick ?? 0.5, Math.atan2(d[1], d[0]), 0.8);
          }
          continue;
        }
        const n = Math.max(1, Math.round(l / (p.every ?? 2)));
        for (let k = 0; k <= n; k++) {
          const t = k / n;
          const [x, z, y] = [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(ya, yb, t)];
          s.bar([[x, y - 0.4, z], [x, y + p.h, z]], 0.035, 7);
        }
        for (const h of [1, 0.66, 0.33]) s.bar([[a[0], ya + p.h * h, a[1]], [b[0], yb + p.h * h, b[1]]], h === 1 ? 0.035 : 0.022, 7);
      }
    },
    solids: (p) => ({ ...none(), rings: p.line.slice(1).map((b, i) => ({ ring: strip(p.line[i], b, (p.thick ?? 0.16) / 2), y1: Math.max(p.y[i], p.y[i + 1]) + p.h, h: p.h })) }),
  },

  deck: {
    mesh: () => {},
    solids: (p) => ({ ...none(), decks: [{ from: p.from, to: p.to, half: p.half, y0: p.y0, y1: p.y1 }] }),
  },

  bank: {
    mesh(p, s) {
      s.skin(p.skin);
      for (let i = 0; i + 1 < p.foot.length; i++) {
        const [a, b, c, d] = [p.foot[i], p.foot[i + 1], p.head[i + 1], p.head[i]];
        const back: XZ = [d[0] - a[0], d[1] - a[1]];
        const l = Math.sqrt(back[0] ** 2 + back[1] ** 2) || 1;
        s.face([[a[0], p.y0, a[1]], [b[0], p.y0, b[1]], [c[0], p.y1, c[1]], [d[0], p.y1, d[1]]], [(-back[0] / l) * (p.y1 - p.y0), l, (-back[1] / l) * (p.y1 - p.y0)], [0.85, 0.85, 1, 1]);
      }
    },
    solids: (p) => (p.solid ? { ...none(), rings: [{ ring: [...p.foot, ...[...p.head].reverse()], y1: p.y1, h: p.y1 - p.y0 }] } : none()),
  },

  scatter: {
    mesh(p, s) {
      s.skin(p.skin);
      for (const [x, z, r, rng] of stones(p)) {
        const sides = 7 + rng.int(0, 2);
        const lift = rng.range(0.45, 0.85);
        const from = s.count;
        s.turned(0, 0, [[r * 0.8, -r * 0.3], [r, r * lift * 0.35], [r * 0.72, r * lift * 0.85], [0.01, r * lift]], sides, { k: (t) => 0.62 + 0.42 * t });
        const [yaw, squash] = [rng.range(0, 6.28), rng.range(0.6, 0.95)];
        const [c, sn] = [Math.cos(yaw), Math.sin(yaw)];
        s.move(from, ([a, y, b]) => [x + a * c - b * squash * sn, p.y + y, z + a * sn + b * squash * c], ([a, y, b]) => [a * c - b * sn, y, a * sn + b * c]);
      }
    },
    solids: (p) => ({ ...none(), circles: stones(p).filter(([, , r]) => r > 0.45).map(([x, z, r]) => [x, z, Math.min(1.1, r * 0.85)] as const) }),
  },

  gates: {
    mesh(p, s) {
      const rng = new Rng(p.seed);
      stations(smooth(p.line), p.count).forEach((st, id) => {
        const { p: [x, y, z], d } = st;
        const [half, h, r] = [p.half * rng.range(0.98, 1.03), p.h * rng.range(0.97, 1.03), p.r * rng.range(0.9, 1.14)];
        const color = rng.pick(p.colors);
        const worn = rng.range(0.8, 1.06);
        // Across the walk, up, and along it.
        const at = (a: number, up: number, f: number): V => [x - d[1] * a + d[0] * f, y + up, z + d[0] * a + d[1] * f];
        const lintel = h * 0.052;
        const under = h - lintel * 2.1;
        const post = (side: number, r0: number, y0: number, y1: number, k0: number, k1: number, sides: number) => {
          const base = s.count;
          for (let i = 0; i <= sides; i++) {
            const t = (i / sides) * Math.PI * 2 - Math.PI;
            const [c, sn] = [Math.cos(t), Math.sin(t)];
            // Where the next gate stands a hand away, little light reaches between the posts.
            const lit = p.closed ? 1.08 - 0.5 * Math.abs(c) ** 1.6 * (sn * side < 0.25 ? 1 : 1.3) : 1;
            const n: V = [d[0] * c - d[1] * sn, 0, d[1] * c + d[0] * sn];
            // Around the post from the face that carries the writing. The whole part of u says which post it is.
            for (const [up, k] of [[y0, k0], [y1, k1]]) s.vertex([...at(half * side + sn * r0, up, c * r0)] as V, n, (id * 2 + (side > 0 ? 1 : 0) + 1) * 10 + t * r0, up, k * lit);
          }
          for (let i = 0; i < sides; i++) {
            const j = base + i * 2;
            s.tri(j, j + 2, j + 1);
            s.tri(j + 1, j + 2, j + 3);
          }
        };
        const big = p.r > 0.15;
        for (const side of [-1, 1]) {
          s.skin({ color, finish: p.written ? "inscribed" : "lacquer" }, worn);
          post(side, r, p.foot, under, 0.86, 1, big ? 16 : 10);
          s.skin({ color: p.dark, finish: "lacquer" });
          post(side, r * 1.16, -0.5, p.foot, 0.8, 1, big ? 16 : 10);
          s.cap(circle(at(half * side, 0, 0)[0], at(half * side, 0, 0)[2], r * 1.16, 10), y + p.foot, true);
        }
        /** A beam across, its ends lifting by `lift`. */
        const beam = (w: number, y0: number, tall: number, deep: number, lift: number, flare: number) => {
          const n = lift > 0 ? 6 : 1;
          const up = (t: number) => lift * Math.abs(t) ** 2.4;
          for (let i = 0; i < n; i++) {
            const [a, b] = [-1 + (2 * i) / n, -1 + (2 * (i + 1)) / n];
            const wide = (t: number, top: number) => t * (w + (Math.abs(t) > 0.99 ? flare * top : 0));
            for (const f of [-1, 1]) s.face([at(wide(a, 0), y0 + up(a), (f * deep) / 2), at(wide(b, 0), y0 + up(b), (f * deep) / 2), at(wide(b, 1), y0 + tall + up(b), (f * deep) / 2), at(wide(a, 1), y0 + tall + up(a), (f * deep) / 2)], [d[0] * f, 0, d[1] * f]);
            for (const [top, dir, k] of [[0, -1, 0.7], [1, 1, 1]]) s.face([at(wide(a, top), y0 + top * tall + up(a), -deep / 2), at(wide(b, top), y0 + top * tall + up(b), -deep / 2), at(wide(b, top), y0 + top * tall + up(b), deep / 2), at(wide(a, top), y0 + top * tall + up(a), deep / 2)], [0, dir, 0], k);
          }
          for (const e of [-1, 1]) s.face([at(e * w, y0 + up(e), -deep / 2), at(e * w, y0 + up(e), deep / 2), at(e * (w + flare), y0 + tall + up(e), deep / 2), at(e * (w + flare), y0 + tall + up(e), -deep / 2)], [-d[1] * e, 0, d[0] * e], 0.92);
        };
        const w = half + r + p.over;
        const lift = p.over * 0.34;
        s.skin({ color, finish: "lacquer" }, worn);
        beam(half + r + p.over * 0.45, h * 0.8, h * 0.05, r * 1.05, 0, 0);
        beam(w * 0.97, under, lintel * 1.25, r * 1.9, lift, 0.02);
        s.skin({ color: p.dark, finish: "lacquer" });
        beam(w, under + lintel * 1.25, lintel * 0.85, r * 2.3, lift, 0.05);
        if (!p.plaque) return;
        // The strut between the beams, and the framed name board hung on it.
        s.box(x, y + h * 0.85, z, r * 0.9, under - h * 0.85, h * 0.07, Math.atan2(d[1], d[0]));
        for (const f of [-1, 1]) {
          const board = (a: number, y0: number, y1: number, out: number) => s.face([at(-a, y0, f * out), at(a, y0, f * out), at(a, y1, f * out), at(-a, y1, f * out)], [d[0] * f, 0, d[1] * f]);
          s.skin({ color: p.dark, finish: "lacquer" });
          board(h * 0.045, h * 0.79, h * 0.915, r * 1.25);
          s.skin({ color: "#C9A24E", finish: "metal" });
          board(h * 0.031, h * 0.805, h * 0.9, r * 1.3);
        }
      });
    },
    solids: (p) => {
      if (!p.closed) return { ...none(), circles: stations(smooth(p.line), p.count).flatMap((st) => [-1, 1].map((side) => [...sideways(st, p.half * side), Math.max(0.12, p.r * 1.16)] as const)) };
      const line = stations(smooth(p.line), Math.max(2, Math.round(p.count / 9)));
      // The lower beam of the shortest gate is what a head or a lens meets first.
      const beam = p.h * 0.97 * 0.8;
      const covers = line.slice(1).map((b, i) => ({ from: [line[i].p[0], line[i].p[2]] as XZ, to: [b.p[0], b.p[2]] as XZ, half: p.half + p.r, y0: line[i].p[1] + beam, y1: b.p[1] + beam }));
      return { ...none(), covers, rings: [-1, 1].flatMap((side) => line.slice(1).map((b, i) => {
        const a = line[i];
        const top = Math.max(a.p[1], b.p[1]) + p.h;
        return { ring: [sideways(a, (p.half - p.r) * side), sideways(b, (p.half - p.r) * side), sideways(b, (p.half + p.r) * side), sideways(a, (p.half + p.r) * side)], y1: top, h: p.h };
      })) };
    },
  },

  path: {
    mesh(p, s) {
      const line = smooth(p.line);
      const at = stations(line, line.length * 2);
      s.skin(p.skin);
      for (let i = 0; i + 1 < at.length; i++) {
        const [a, b] = [at[i], at[i + 1]];
        const edge = (st: typeof a, by: number, y: number): V => { const [x, z] = sideways(st, by); return [x, st.p[1] + y, z]; };
        s.face([edge(a, -p.half, 0), edge(b, -p.half, 0), edge(b, p.half, 0), edge(a, p.half, 0)], [0, 1, 0], 1);
        for (const side of [-1, 1]) s.face([edge(a, p.half * side, -0.7), edge(b, p.half * side, -0.7), edge(b, p.half * side, 0), edge(a, p.half * side, 0)], [-a.d[1] * side, 0, a.d[0] * side], 0.75);
      }
    },
    solids: (p) => {
      const line = smooth(p.line);
      return { ...none(), decks: line.slice(1).map((b, i) => {
        const a = line[i];
        const { d, l } = along([a[0], a[2]], [b[0], b[2]]);
        // Each length reaches a little into the next, so a bend has no gap on its outside.
        const [lap, rise] = [0.35, (b[1] - a[1]) / (l || 1)];
        return { from: [a[0] - d[0] * lap, a[2] - d[1] * lap] as XZ, to: [b[0] + d[0] * lap, b[2] + d[1] * lap] as XZ, half: p.half, y0: a[1] - rise * lap, y1: b[1] + rise * lap };
      }) };
    },
  },

  ironwork: {
    mesh(p, s) {
      const [cx, cz] = p.at;
      const first = p.legs[0][0];
      const last = p.legs[p.legs.length - 1][0];
      const at = (y: number) => {
        let i = 0;
        while (i + 2 < p.legs.length && p.legs[i + 1][0] < y) i++;
        const [a, b] = [p.legs[i], p.legs[i + 1]];
        const t = (y - a[0]) / (b[0] - a[0]);
        // Widths shrink by a steady share of themselves, which is what gives the tower its curve.
        return { out: a[1] * (b[1] / a[1]) ** t, leg: a[2] * (b[2] / a[2]) ** t };
      };
      const stay = (a: V, b: V, r: number, k = 1) => {
        const from = s.count;
        s.bar([a, b], r, 4);
        if (k !== 1) s.tone(from, k);
      };
      s.skin(p.skin);
      const floors = [first];
      for (let y = first; y < last - 0.5; ) {
        const { out, leg } = at(y);
        const whole = leg > out * 0.9;
        let next = y + Math.max(2.4, (whole ? out : leg) * 0.86);
        // A panel always ends at a gallery, never half way through one.
        for (const d of p.decks) if (y < d.y - 0.1 && next > d.y - 2.2) next = d.y;
        if (next > last - 1.6) next = last;
        floors.push(next);
        y = next;
      }
      for (let i = 0; i + 1 < floors.length; i++) {
        const [y0, y1] = [floors[i], floors[i + 1]];
        const [a, b] = [at(y0), at(y1)];
        const whole = a.leg > a.out * 0.9;
        const thick = p.bar * (0.34 + 0.66 * Math.sqrt(a.out / p.legs[0][1]));
        /** One face of a leg: from `u` and `v` at the bottom to the same edges at the top. */
        const panel = (bl: XZ, br: XZ, tl: XZ, tr: XZ, k: number, fine: boolean) => {
          const q = (u: number, v: number): V => {
            const [x0, z0, x1, z1] = [lerp(bl[0], br[0], u), lerp(bl[1], br[1], u), lerp(tl[0], tr[0], u), lerp(tl[1], tr[1], u)];
            return [cx + lerp(x0, x1, v), lerp(y0, y1, v), cz + lerp(z0, z1, v)];
          };
          stay(q(0, 0), q(1, 1), thick * 0.5, k);
          stay(q(1, 0), q(0, 1), thick * 0.5, k);
          stay(q(0, 1), q(1, 1), thick * 0.62, k);
          if (!fine) return;
          // The lighter web inside every big cross.
          for (const [u0, v0, u1, v1] of [[0, 0.5, 0.5, 0], [0.5, 0, 1, 0.5], [1, 0.5, 0.5, 1], [0.5, 1, 0, 0.5], [0, 0.5, 1, 0.5], [0.5, 0, 0.5, 1]] as const) stay(q(u0, v0), q(u1, v1), thick * 0.24, k * 0.94);
        };
        const square = (o: number, w: number, sx: number, sz: number): XZ[] => [[sx * o, sz * o], [sx * (o - w), sz * o], [sx * (o - w), sz * (o - w)], [sx * o, sz * (o - w)]];
        if (whole) {
          const [lo, hi] = [square(a.out, a.out * 2, 1, 1), square(b.out, b.out * 2, 1, 1)];
          for (let c = 0; c < 4; c++) {
            const d = (c + 1) % 4;
            stay([cx + lo[c][0], y0, cz + lo[c][1]], [cx + hi[c][0], y1, cz + hi[c][1]], thick);
            // One shaft now, but each face keeps the two halves the legs brought up with them.
            const [ml, mh] = [lo, hi].map((r) => [(r[c][0] + r[d][0]) / 2, (r[c][1] + r[d][1]) / 2] as XZ);
            stay([cx + ml[0], y0, cz + ml[1]], [cx + mh[0], y1, cz + mh[1]], thick * 0.7);
            panel(lo[c], ml, hi[c], mh, 1, a.out > 6);
            panel(ml, lo[d], mh, hi[d], 1, a.out > 6);
          }
          continue;
        }
        for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) {
          const [lo, hi] = [square(a.out, a.leg, sx, sz), square(b.out, b.leg, sx, sz)];
          for (let c = 0; c < 4; c++) {
            const d = (c + 1) % 4;
            stay([cx + lo[c][0], y0, cz + lo[c][1]], [cx + hi[c][0], y1, cz + hi[c][1]], c === 2 ? thick * 0.85 : thick, c === 2 ? 0.82 : 1);
            panel(lo[c], lo[d], hi[c], hi[d], c === 0 || c === 3 ? 1 : 0.76, true);
          }
        }
        // Above the upper gallery the legs draw together, tied to each other at every panel.
        if (p.decks.length > 1 && y0 >= p.decks[1].y - 0.1) for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
          const gap = (o: { out: number; leg: number }, side: number, y: number): V => [cx + dx * o.out + dz * side * (o.out - o.leg), y, cz + dz * o.out + dx * side * (o.out - o.leg)];
          stay(gap(b, -1, y1), gap(b, 1, y1), thick * 0.6);
          stay(gap(a, -1, y0), gap(b, 1, y1), thick * 0.4);
          stay(gap(a, 1, y0), gap(b, -1, y1), thick * 0.4);
        }
      }
      if (p.arch) {
        const { r, y: yc, band, top } = p.arch;
        const n = 34;
        for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) for (const back of [0, 1]) {
          const k = back ? 0.72 : 1;
          const on = (x: number, y: number): V => { const o = at(Math.max(first, y)).out - 0.6 - back * 4.2; return [cx + dx * o + dz * x, y, cz + dz * o + dx * x]; };
          const curve = (rad: number, i: number): [number, number] => { const t = (i / n - 0.5) * Math.PI * 0.86; return [Math.sin(t) * rad, yc + Math.cos(t) * rad]; };
          /** Nothing of the arch is drawn where a leg already stands. */
          const clear = ([x, y]: [number, number]) => { const o = at(Math.max(first, y)); return Math.abs(x) < o.out - o.leg + 2.5; };
          for (let i = 0; i < n; i++) {
            const [a, b, c, d] = [curve(r, i), curve(r, i + 1), curve(r + band, i), curve(r + band, i + 1)];
            if (!clear(a) && !clear(b)) continue;
            stay(on(...a), on(...b), p.bar * 0.62, k);
            stay(on(...c), on(...d), p.bar * 0.62, k);
            stay(on(...a), on(...c), p.bar * 0.3, k);
            stay(on(...a), on(...d), p.bar * 0.24, k);
            stay(on(...b), on(...c), p.bar * 0.24, k);
            // Uprights carry the girder on the back of the arch.
            if (d[1] < top - 0.6 && clear(d)) stay(on(...d), on(d[0], top), p.bar * 0.26, k * 0.95);
            if (!back && i % 2 === 0) { const [q, w] = [on(...a), at(Math.max(first, a[1])).out - 4.8]; stay(q, [cx + dx * w + dz * a[0], a[1], cz + dz * w + dx * a[0]], p.bar * 0.3, 0.7); }
          }
          // The deep girder right across, under the first gallery.
          const under = p.decks[0].y;
          const wide = at(top).out - at(top).leg + 1.5;
          const m = 18;
          for (const y of [top, (top + under) / 2, under - 0.4]) stay(on(-wide, y), on(wide, y), p.bar * 0.55, k);
          for (let i = 0; i < m; i++) {
            const [x0, x1] = [lerp(-wide, wide, i / m), lerp(-wide, wide, (i + 1) / m)];
            for (const [y0, y1] of [[top, (top + under) / 2], [(top + under) / 2, under - 0.4]]) {
              stay(on(x0, y0), on(x1, y1), p.bar * 0.26, k);
              stay(on(x1, y0), on(x0, y1), p.bar * 0.26, k);
            }
          }
        }
      }
      for (const d of p.decks) {
        const box = (h: number): XZ[] => rect([cx - h, cz - h], [cx + h, cz + h]);
        const [edge, well] = [box(d.half), box(d.well)];
        // A coved underside, the frieze, then a slim arcade under the handrail.
        s.wall(box(d.half - 1.1), d.y - d.h, d.y - d.h * 0.62, 0.62, 0.8, edge);
        s.wall(edge, d.y - d.h * 0.62, d.y, 0.92, 1.06);
        s.wall(grow(edge, 0.28), d.y - 0.22, d.y + 0.12);
        s.cap(grow(edge, 0.28), d.y + 0.12, true, 0.95, [well]);
        s.cap(box(d.half - 1.1), d.y - d.h, false, 0.5, [well]);
        const inner = [...well].reverse();
        for (let i = 0; i < 4; i++) {
          const [a, b] = [inner[i], inner[(i + 1) % 4]];
          s.face([[a[0], d.y - d.h, a[1]], [b[0], d.y - d.h, b[1]], [b[0], d.y + 0.12, b[1]], [a[0], d.y + 0.12, a[1]]], [cx - (a[0] + b[0]) / 2, 0, cz - (a[1] + b[1]) / 2], 0.6);
        }
        const rim = edge;
        const posts = Math.round((d.half * 2) / 2.2);
        for (let i = 0; i < 4; i++) {
          const [a, b] = [rim[i], rim[(i + 1) % 4]];
          for (const h of [1, 0.45]) stay([a[0], d.y + d.rail * h, a[1]], [b[0], d.y + d.rail * h, b[1]], h === 1 ? 0.16 : 0.08);
          for (let k = 0; k < posts; k++) stay([lerp(a[0], b[0], k / posts), d.y, lerp(a[1], b[1], k / posts)], [lerp(a[0], b[0], k / posts), d.y + d.rail, lerp(a[1], b[1], k / posts)], 0.1);
        }
      }
    },
    solids: none,
  },

  iwan: {
    mesh(p, s) {
      const { l, d, n } = along(p.from, p.to);
      const mid = l / 2;
      const at = (x: number, y: number, z: number): V => [p.from[0] + d[0] * (mid + x) + n[0] * z, y, p.from[1] + d[1] * (mid + x) + n[1] * z];
      const [half, sill] = [p.w / 2, p.y0 + (p.sill ?? 0)];
      const spring = p.y0 + p.spring;
      const front: V = [n[0], 0, n[1]];
      const steps = Math.max(12, Math.min(28, Math.round(p.w * 1.6)));
      /** A pointed arch: nearly round where it springs, drawn up to a point at the crown. */
      const crown = (u: number) => 0.7 * Math.sqrt(Math.max(0, 1 - u * u)) + 0.3 * (1 - Math.abs(u));
      const arcs: Array<[number, number]> = Array.from({ length: steps + 1 }, (_, i) => { const u = -Math.cos((i / steps) * Math.PI); return [u * half, spring + p.rise * crown(u)]; });
      s.skin(p.skin);
      for (const [x0, x1] of [[-mid, -half], [half, mid]]) s.face([at(x0, p.y0, 0), at(x1, p.y0, 0), at(x1, p.y1, 0), at(x0, p.y1, 0)], front);
      for (let i = 0; i < steps; i++) {
        const [a, b] = [arcs[i], arcs[i + 1]];
        s.face([at(a[0], a[1], 0), at(b[0], b[1], 0), at(b[0], p.y1, 0), at(a[0], p.y1, 0)], front);
      }
      if (sill > p.y0 + 0.01) s.face([at(-half, p.y0, 0), at(half, p.y0, 0), at(half, sill, 0), at(-half, sill, 0)], front);
      // The niche itself: the same outline drawn in and down as it goes back, like a half vault.
      const outline: Array<[number, number]> = [[-half, sill], ...arcs, [half, sill]];
      const rings = 5;
      const ringAt = (k: number): V[] => {
        const t = k / rings;
        const [narrow, low] = [1 - 0.42 * t ** 1.5, 1 - 0.3 * t ** 1.7];
        return outline.map(([x, y]) => at(x * narrow, sill + (y - sill) * low, -p.depth * Math.sin((t * Math.PI) / 2)));
      };
      s.skin(p.inner);
      for (let k = 0; k < rings; k++) {
        const [a, b] = [ringAt(k), ringAt(k + 1)];
        const [ka, kb] = [k, k + 1].map((v) => 0.94 - 0.34 * (v / rings));
        for (let i = 0; i + 1 < outline.length; i++) {
          const mx = (outline[i][0] + outline[i + 1][0]) / 2;
          const my = (outline[i][1] + outline[i + 1][1]) / 2 - (sill + (spring - sill) * 0.8);
          const up = i === 0 || i === outline.length - 2 ? 0 : Math.max(0, my);
          s.face([a[i], a[i + 1], b[i + 1], b[i]], [-d[0] * mx + n[0] * 0.4 * half, -up, -d[1] * mx + n[1] * 0.4 * half], [ka, ka, kb, kb]);
        }
      }
      const back = ringAt(rings);
      s.face(back, front, 0.62);
      const floor = [at(-half, sill, 0), at(half, sill, 0), back[back.length - 1], back[0]];
      s.face(floor, [0, 1, 0], [0.95, 0.95, 0.6, 0.6]);
      if (p.door) {
        // A tall screen of dark pierced stone in the back wall, and a doorway below it.
        const [hw, h] = [half * 0.58, (spring + p.rise - sill) * 0.7];
        const z = -p.depth + 0.06;
        const leaf = (w: number, y0: number, y1: number, rise: number, out: number) => s.face([at(-w, y0, z + out), at(w, y0, z + out), ...Array.from({ length: 13 }, (_, i) => { const u = Math.cos((i / 12) * Math.PI); return at(u * w, y1 + rise * crown(u), z + out); })], front);
        s.skin(p.skin);
        leaf(hw * 0.8, sill, sill + h * 0.62, h * 0.24, 0.03);
        s.skin({ color: p.door, finish: "plain" });
        leaf(hw * 0.44, sill, sill + h * 0.3, h * 0.1, 0.08);
        leaf(hw * 0.44, sill + h * 0.47, sill + h * 0.62, h * 0.12, 0.08);
      }
      if (!p.border) return;
      s.skin({ color: p.border, finish: "plain" });
      const band = (x0: number, y0: number, x1: number, y1: number) => s.face([at(x0, y0, 0.05), at(x1, y0, 0.05), at(x1, y1, 0.05), at(x0, y1, 0.05)], front);
      const w = Math.min(0.55, p.w * 0.05);
      const [bx, by] = [Math.min(mid - w * 1.4, half + (mid - half) * 0.42), p.y1 - Math.max(w * 1.4, (p.y1 - spring - p.rise) * 0.42)];
      band(-bx - w, p.y0 + 0.4, -bx, by + w);
      band(bx, p.y0 + 0.4, bx + w, by + w);
      band(-bx, by, bx, by + w);
      for (let i = 0; i < steps; i++) {
        const [a, b] = [arcs[i], arcs[i + 1]];
        const o = w * 0.55;
        const lift = ([x, y]: [number, number], by_: number): V => at(x * (1 + by_ / half), y + by_ * 1.1, 0.05);
        s.face([lift(a, o * 0.4), lift(b, o * 0.4), lift(b, o * 1.3), lift(a, o * 1.3)], front);
      }
    },
    solids: none,
  },

  pool: {
    mesh(p, s) {
      const rim = grow(p.ring, 0.45);
      s.skin(p.skin).wall(rim, p.y - 1, p.y + p.kerb, 0.8, 1);
      s.cap(rim, p.y + p.kerb, true, 1, [p.ring]);
      for (let i = 0; i < p.ring.length; i++) {
        const [a, b] = [p.ring[i], p.ring[(i + 1) % p.ring.length]];
        const c = mean(p.ring);
        s.face([[a[0], p.y - 0.2, a[1]], [b[0], p.y - 0.2, b[1]], [b[0], p.y + p.kerb, b[1]], [a[0], p.y + p.kerb, a[1]]], [c[0] - (a[0] + b[0]) / 2, 0, c[1] - (a[1] + b[1]) / 2], 0.7);
      }
    },
    solids: (p) => ({ ...none(), rings: [{ ring: grow(p.ring, 0.3), y1: p.y + p.kerb, h: p.kerb + 0.3 }] }),
  },

  rampart: {
    mesh(p, s) {
      const { l, d, n } = along(p.from, p.to);
      const half = p.thick / 2;
      const top = (t: number) => lerp(p.top[0], p.top[1], t / l);
      const at = (t: number, side: number, y: number): V => [p.from[0] + d[0] * t + n[0] * side, y, p.from[1] + d[1] * t + n[1] * side];
      const [front, back]: V[] = [[n[0], 0, n[1]], [-n[0], 0, -n[1]]];
      const slab = (y0: (t: number) => number, y1: (t: number) => number, out: number, k0 = 1) => {
        for (const [side, dir] of [[half + out, front], [-half - out, back]] as const) s.face([at(0, side, y0(0)), at(l, side, y0(l)), at(l, side, y1(l)), at(0, side, y1(0))], dir, [k0, k0, 1, 1]);
        s.face([at(0, half + out, y1(0)), at(l, half + out, y1(l)), at(l, -half - out, y1(l)), at(0, -half - out, y1(0))], [0, 1, 0]);
        if (out > 0) for (const [a, b, dir] of [[half, half + out, 0], [-half - out, -half, 0]] as const) s.face([at(0, a, y0(0)), at(l, a, y0(l)), at(l, b, y0(l)), at(0, b, y0(0))], [dir, -1, 0], 0.55);
      };
      s.skin(p.skin);
      slab(() => p.y0, top, 0, 0.84);
      s.skin(p.trim);
      slab((t) => top(t) - 0.42, (t) => top(t) - 0.1, 0.14);
      const { w, h, gap, thick } = p.merlon;
      const count = Math.max(1, Math.round(l / (w + gap)));
      const step = l / count;
      const [zf, zb] = [half - 0.05, half - 0.05 - thick];
      for (let i = 0; i < count; i++) {
        const c = (i + 0.5) * step;
        const y = top(c) - 0.1;
        // Two horns with a notch between them, capped in pale stone.
        for (const e of [-1, 1]) {
          const [a, b] = [c, c + (e * w) / 2];
          const [low, high] = [y + h * 0.7, y + h];
          s.skin(p.skin);
          s.face([at(a, zf, y), at(b, zf, y), at(b, zf, high), at(a, zf, low)], front);
          s.face([at(a, zb, y), at(b, zb, y), at(b, zb, high), at(a, zb, low)], back, 0.9);
          s.face([at(b, zf, y), at(b, zb, y), at(b, zb, high), at(b, zf, high)], [d[0] * e, 0, d[1] * e], 0.82);
          s.skin(p.trim).face([at(a, zf + 0.05, low + 0.02), at(b, zf + 0.05, high + 0.02), at(b, zb - 0.05, high + 0.02), at(a, zb - 0.05, low + 0.02)], [-d[0] * e * 0.5, 1, -d[1] * e * 0.5]);
          s.face([at(a, zf + 0.05, low - 0.1), at(b, zf + 0.05, high - 0.1), at(b, zf + 0.05, high + 0.02), at(a, zf + 0.05, low + 0.02)], front, 0.96);
        }
        // A slit to shoot through in every other one.
        if (i % 2 === 0) s.skin({ color: "#4A2C28", finish: "plain" }).face([at(c - 0.09, zf + 0.02, y + h * 0.18), at(c + 0.09, zf + 0.02, y + h * 0.18), at(c + 0.09, zf + 0.02, y + h * 0.5), at(c - 0.09, zf + 0.02, y + h * 0.5)], front);
      }
    },
    solids: (p) => {
      const y1 = Math.max(...p.top);
      return { ...none(), rings: [{ ring: strip(p.from, p.to, p.thick / 2), y1, h: y1 - p.y0 }] };
    },
  },

  onion: {
    mesh(p, s) {
      const runs = p.profile.slice(1).map((b, i) => dist(p.profile[i], b));
      const total = runs.reduce((a, b) => a + b, 0);
      /** Radius and height a share of the way along the curve. */
      const on = (v: number): XZ => {
        let left = Math.max(0, Math.min(1, v)) * total;
        let i = 0;
        while (i + 1 < runs.length && left > runs[i]) left -= runs[i++];
        const t = Math.min(1, left / (runs[i] || 1));
        return [lerp(p.profile[i][0], p.profile[i + 1][0], t), lerp(p.profile[i][1], p.profile[i + 1][1], t)];
      };
      const turns = p.turns ?? 0;
      const widest = Math.max(...p.profile.map(([r]) => r));
      const spot = (u: number, v: number, out = 0): V => {
        const [r, y] = on(v);
        const a = (u + turns * v) * Math.PI * 2;
        // Relief dies away toward the tip, where the gores run together.
        const q = Math.max(0.01, r + out * Math.min(1, r / widest + 0.1));
        return [p.at[0] + Math.cos(a) * q, y, p.at[1] + Math.sin(a) * q];
      };
      const normal = (u: number, v: number): V => {
        const [a, b] = [on(v - 0.01), on(v + 0.01)];
        const l = dist(a, b) || 1;
        const t = (u + turns * v) * Math.PI * 2;
        return [(Math.cos(t) * (b[1] - a[1])) / l, -(b[0] - a[0]) / l, (Math.sin(t) * (b[1] - a[1])) / l];
      };
      const paint = (i: number) => s.skin({ color: p.colors[((i % p.colors.length) + p.colors.length) % p.colors.length], finish: "plain" });
      const g = p.gores;
      if (p.pattern === "studs") {
        // A net of diamonds, every one a small pyramid.
        const rows = Math.max(6, Math.round(total / ((widest * Math.PI * 2) / g) * 1.5));
        for (let j = -1; j < rows; j++) for (let i = 0; i < g; i++) {
          const [cu, cv] = [(i + (j & 1 ? 0.5 : 0)) / g, (j + 1) / rows];
          const [e, f, tip] = [0.5 / g, 1 / rows, spot(cu, Math.min(1, cv), p.relief)];
          const clamp = (v: number) => Math.max(0, Math.min(1, v));
          const ring = [spot(cu, clamp(cv - f)), spot(cu + e, clamp(cv)), spot(cu, clamp(cv + f)), spot(cu - e, clamp(cv))];
          paint(j + 2);
          for (let k = 0; k < 4; k++) {
            const [a, b] = [ring[k], ring[(k + 1) % 4]];
            const m = normal(cu, clamp(cv));
            const [x, y] = [[a[0] - tip[0], a[1] - tip[1], a[2] - tip[2]], [b[0] - tip[0], b[1] - tip[1], b[2] - tip[2]]];
            const c: V = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
            const side = c[0] * m[0] + c[1] * m[1] + c[2] * m[2] < 0 ? -1 : 1;
            if (c[0] * c[0] + c[1] * c[1] + c[2] * c[2] < 1e-12) continue;
            s.face([a, b, tip], [c[0] * side, c[1] * side, c[2] * side], [0.9, 0.9, 1.08]);
          }
        }
        return;
      }
      const zig = p.pattern === "zigzag";
      const per = zig ? 2 : 5;
      const rows = zig ? Math.max(9, Math.round((total / widest) * 5)) : 30;
      const wave = zig ? 0.75 / rows : 0;
      for (let i = 0; i < g; i++) for (let c = 0; c < per; c++) for (let j = zig ? -1 : 0; j < rows; j++) {
        const [u0, u1] = [(i + c / per) / g, (i + (c + 1) / per) / g];
        const dip = (k: number) => (zig ? (k % 2 ? wave : 0) : 0);
        const v = (r: number, k: number) => Math.max(0, Math.min(1, r / rows + dip(k)));
        const swell = (k: number, r: number) => (zig ? p.relief * ((r + 200) % 2) : p.relief * Math.sin((Math.PI * k) / per));
        paint(zig ? j + 1 : i);
        const base = s.count;
        for (const [u, k, r] of [[u0, c, j], [u1, c + 1, j], [u1, c + 1, j + 1], [u0, c, j + 1]] as const) {
          const m = normal(u, v(r, k));
          const lean = zig ? 0 : (k / per - 0.5) * 1.1;
          const t = (u + turns * v(r, k)) * Math.PI * 2;
          const q: V = [m[0] - Math.sin(t) * lean, m[1], m[2] + Math.cos(t) * lean];
          const ql = Math.sqrt(q[0] ** 2 + q[1] ** 2 + q[2] ** 2) || 1;
          s.vertex(spot(u, v(r, k), swell(k, r)), [q[0] / ql, q[1] / ql, q[2] / ql], 0, 0, zig ? 1 : 0.8 + 0.24 * Math.sin((Math.PI * k) / per));
        }
        s.tri(base, base + 1, base + 2);
        s.tri(base, base + 2, base + 3);
      }
    },
    solids: none,
  },

  gablets: {
    mesh(p, s) {
      const n = 12;
      const arch = Array.from({ length: n + 1 }, (_, i): [number, number] => {
        const u = -Math.cos((i / n) * Math.PI);
        const round = Math.sqrt(Math.max(0, 1 - u * u));
        return [u, p.keel ? round * 0.8 + 0.2 * Math.max(0, 1 - Math.abs(u) * 3.2) : round];
      });
      for (let g = 0; g < p.count; g++) {
        const a = ((g + 0.5) / p.count) * Math.PI * 2 + ((p.turnDeg ?? 0) * Math.PI) / 180;
        const [ox, oz] = [Math.cos(a), Math.sin(a)];
        const at = (x: number, y: number, z: number): V => [p.at[0] + ox * (p.r + z) - oz * x, p.y + y, p.at[1] + oz * (p.r + z) + ox * x];
        const out: V = [ox, 0, oz];
        const line = (k: number): Array<[number, number]> => arch.map(([x, y]) => [(x * p.w * k) / 2, y * p.h * k]);
        const steps: Array<[number, number]> = [[1, 0], [0.8, -p.depth * 0.22], [0.6, -p.depth * 0.42]];
        s.skin(p.skin);
        const edge = line(1);
        for (let i = 0; i < n; i++) {
          const mx = (edge[i][0] + edge[i + 1][0]) / 2;
          const my = (edge[i][1] + edge[i + 1][1]) / 2;
          s.face([at(...edge[i], 0), at(...edge[i + 1], 0), at(...edge[i + 1], -p.depth), at(...edge[i], -p.depth)], [-oz * mx, my + 0.01, ox * mx], 0.9);
        }
        steps.forEach(([k, z], j) => {
          const next = steps[j + 1];
          if (!next) {
            s.skin(p.field).face([...line(k).map(([x, y]) => at(x, y, z))], out, 0.86);
            return;
          }
          s.skin(p.skin);
          const [o, q] = [line(k), line((k + next[0]) / 2)];
          for (let i = 0; i < n; i++) {
            s.face([at(...o[i], z), at(...o[i + 1], z), at(...q[i + 1], z), at(...q[i], z)], out);
            s.face([at(...q[i], z), at(...q[i + 1], z), at(...q[i + 1], next[1]), at(...q[i], next[1])], [oz * q[i][0], -q[i][1] - 0.01, -ox * q[i][0]], 0.62);
          }
          s.skin(p.field);
          const r = line(next[0]);
          for (let i = 0; i < n; i++) s.face([at(...q[i], next[1]), at(...q[i + 1], next[1]), at(...r[i + 1], next[1]), at(...r[i], next[1])], out, 0.95);
        });
      }
    },
    solids: none,
  },

  clock: {
    mesh(p, s) {
      const l = Math.sqrt(p.toward[0] ** 2 + p.toward[1] ** 2) || 1;
      const n: XZ = [p.toward[0] / l, p.toward[1] / l];
      // Right and up as somebody reading the clock sees them.
      const at = (x: number, y: number, z: number): V => [p.at[0] + n[1] * x + n[0] * z, p.at[1] + y, p.at[2] - n[0] * x + n[1] * z];
      const out: V = [n[0], 0, n[1]];
      const round = (r: number, z: number) => Array.from({ length: 48 }, (_, i) => at(Math.cos((i / 48) * Math.PI * 2) * r, Math.sin((i / 48) * Math.PI * 2) * r, z));
      const hoop = (r0: number, r1: number, z: number) => {
        const [a, b] = [round(r0, z), round(r1, z)];
        for (let i = 0; i < 48; i++) s.face([a[i], a[(i + 1) % 48], b[(i + 1) % 48], b[i]], out);
      };
      /** A straight stroke on the dial. */
      const stroke = (a: XZ, b: XZ, w0: number, w1: number, z: number) => {
        const { n: m } = along(a, b);
        s.face([at(a[0] - m[0] * w0, a[1] - m[1] * w0, z), at(b[0] - m[0] * w1, b[1] - m[1] * w1, z), at(b[0] + m[0] * w1, b[1] + m[1] * w1, z), at(a[0] + m[0] * w0, a[1] + m[1] * w0, z)], out);
      };
      const { r } = p;
      s.skin({ color: p.dial, finish: "plain" }).face(round(r, 0), out);
      s.skin({ color: p.gilt, finish: "metal" });
      const [rim, lip] = [round(r, 0.24), round(r, 0)];
      for (let i = 0; i < 48; i++) { const a = ((i + 0.5) / 48) * Math.PI * 2; s.face([lip[i], lip[(i + 1) % 48], rim[(i + 1) % 48], rim[i]], [-n[1] * Math.cos(a), -Math.sin(a), n[0] * Math.cos(a)], 0.7); }
      const outer = round(r * 1.07, 0);
      const crest = round(r * 1.07, 0.24);
      for (let i = 0; i < 48; i++) { const a = ((i + 0.5) / 48) * Math.PI * 2; s.face([outer[i], outer[(i + 1) % 48], crest[(i + 1) % 48], crest[i]], [n[1] * Math.cos(a), Math.sin(a), -n[0] * Math.cos(a)], 0.85); }
      hoop(r, r * 1.07, 0.24);
      hoop(r * 0.6, r * 0.62, 0.03);
      const NUMERALS = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
      const [tall, wide] = [r * 0.25, r * 0.075];
      NUMERALS.forEach((text, hour) => {
        const a = (hour / 12) * Math.PI * 2;
        const size = (ch: string) => (ch === "I" ? 0.8 : 2);
        const total = [...text].reduce((w, ch) => w + size(ch), 0);
        // Each numeral stands on the middle of the dial and is read from there.
        const put = (x: number, y: number): XZ => { const q = r * 0.78 + y * tall; return [Math.sin(a) * q + Math.cos(a) * x * wide, Math.cos(a) * q - Math.sin(a) * x * wide]; };
        let x = -total / 2;
        for (const ch of text) {
          const w = size(ch);
          const m = x + w / 2;
          const bold = r * 0.017;
          if (ch === "I") stroke(put(m, -0.5), put(m, 0.5), bold, bold, 0.03);
          if (ch === "V") { stroke(put(m, -0.5), put(m - 0.75, 0.5), bold * 0.7, bold, 0.03); stroke(put(m, -0.5), put(m + 0.75, 0.5), bold * 0.7, bold, 0.03); }
          if (ch === "X") { stroke(put(m - 0.75, -0.5), put(m + 0.75, 0.5), bold, bold, 0.03); stroke(put(m + 0.75, -0.5), put(m - 0.75, 0.5), bold, bold, 0.035); }
          x += w;
        }
      });
      for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2; stroke([Math.sin(a) * r * 0.93, Math.cos(a) * r * 0.93], [Math.sin(a) * r * 0.97, Math.cos(a) * r * 0.97], r * (i % 5 ? 0.006 : 0.014), r * (i % 5 ? 0.006 : 0.014), 0.03); }
      const [h, m] = p.time;
      for (const [turn, reach, w, z] of [[((h % 12) + m / 60) / 12, 0.52, 0.045, 0.1], [m / 60, 0.8, 0.032, 0.14]] as const) {
        const a = turn * Math.PI * 2;
        const on = (q: number): XZ => [Math.sin(a) * r * q, Math.cos(a) * r * q];
        stroke(on(-0.16), on(reach * 0.72), r * w, r * w, z);
        stroke(on(reach * 0.72), on(reach), r * w * 2, 0.005, z);
      }
      s.face(round(r * 0.07, 0.17), out);
    },
    solids: none,
  },

  star: {
    mesh(p, s) {
      const l = Math.sqrt(p.toward[0] ** 2 + p.toward[1] ** 2) || 1;
      const n: XZ = [p.toward[0] / l, p.toward[1] / l];
      const at = (x: number, y: number, z: number): V => [p.at[0] + n[1] * x + n[0] * z, p.at[1] + y, p.at[2] - n[0] * x + n[1] * z];
      const rim = Array.from({ length: 10 }, (_, i): XZ => { const [a, r] = [(i / 10) * Math.PI * 2, i % 2 ? p.r * 0.42 : p.r]; return [Math.sin(a) * r, Math.cos(a) * r]; });
      for (let i = 0; i < 10; i++) {
        const [a, b] = [rim[i], rim[(i + 1) % 10]];
        const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const m = Math.sqrt(mx * mx + my * my) || 1;
        for (const f of [-1, 1]) s.skin({ color: p.color, finish: "plain" }).face([at(...a, 0), at(...b, 0), at(0, 0, f * p.depth)], [(n[1] * mx * 0.5) / m + n[0] * f, (my * 0.5) / m, (-n[0] * mx * 0.5) / m + n[1] * f], i % 2 ? 1.12 : 0.88);
        s.skin(p.edge).bar([at(...a, 0), at(...b, 0)], p.r * 0.035, 5);
      }
    },
    solids: none,
  },

  props: {
    mesh: () => {},
    solids: (p) => (p.solid ? { ...none(), circles: p.at.map(([x, , z]) => [x, z, p.solid!] as const) } : none()),
  },
};

function stones(p: Of<"scatter">): Array<[number, number, number, Rng]> {
  const rng = new Rng(p.seed);
  const xs = p.ring.map((q) => q[0]);
  const zs = p.ring.map((q) => q[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const out: Array<[number, number, number, Rng]> = [];
  for (let i = 0; i < p.count * 6 && out.length < p.count; i++) {
    const [x, z] = [rng.range(x0, x1), rng.range(z0, z1)];
    const r = lerp(p.size[0], p.size[1], rng.next() ** 2.2);
    if (inside(p.ring, x, z)) out.push([x, z, r, new Rng(p.seed * 31 + i)]);
  }
  return out;
}

export function inside(ring: readonly XZ[], x: number, z: number): boolean {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i], ring[j]];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) yes = !yes;
  }
  return yes;
}

export function solidsOf(p: Part): Solids {
  return (MAKERS[p.shape] as Maker<typeof p.shape>).solids(p as never);
}
export function meshOf(p: Part): Shape {
  const s = new Shape();
  (MAKERS[p.shape] as Maker<typeof p.shape>).mesh(p as never, s);
  return s;
}

/** Where a part stands, which decides the one chunk that draws it. */
export function centreOf(p: Part): XZ {
  switch (p.shape) {
    case "flight": return [(p.foot[0] + p.head[0]) / 2, (p.foot[1] + p.head[1]) / 2];
    case "ironwork":
    case "turned":
    case "onion":
    case "gablets":
    case "ovalwall":
    case "bowl":
    case "arcade": return p.at;
    case "clock":
    case "star":
    case "sculpt": return [p.at[0], p.at[2]];
    case "pool":
    case "prism":
    case "strata":
    case "scatter": return mean(p.ring);
    case "guard": return mean(p.line);
    case "gates":
    case "path": return mean(p.line.map(([x, , z]) => [x, z] as XZ));
    case "bank": return mean(p.foot);
    case "props": return mean(p.at.map(([x, , z]) => [x, z] as XZ));
    default: return [(p.from[0] + p.to[0]) / 2, (p.from[1] + p.to[1]) / 2];
  }
}
const mean = (ring: readonly XZ[]): XZ => {
  const m = ring.reduce((s, q) => [s[0] + q[0], s[1] + q[1]], [0, 0]);
  return [m[0] / ring.length, m[1] / ring.length];
};

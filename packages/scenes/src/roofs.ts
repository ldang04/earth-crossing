import earcut from "earcut";
import { span } from "@somewhere/shared";
import type { Design } from "./design.ts";
import { offsetRing, shoelace } from "./polygon.ts";
import type { LocalPoint } from "./tiles.ts";
import { KIND, shade, type P, type RGB, type SurfaceAccum } from "./surface.ts";

export function cap(mesh: SurfaceAccum, ring: LocalPoint[], holes: LocalPoint[][], y: number, c: RGB, kind: number, seed: number, bid: number) {
  const pts = [...ring, ...holes.flat()];
  const starts: number[] = [];
  let at = ring.length;
  for (const h of holes) {
    starts.push(at);
    at += h.length;
  }
  const idx = earcut(pts.flatMap((p) => [p.x, p.z]), starts, 2);
  for (let i = 0; i < idx.length; i += 3) {
    mesh.face([idx[i], idx[i + 1], idx[i + 2]].map((k) => ({ x: pts[k].x, y, z: pts[k].z, u: pts[k].x, v: pts[k].z })), [0, 1, 0], c, kind, seed, bid);
  }
}

function normalOf(a: P, b: P, c: P): [number, number, number] {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = c.z - a.z;
  let n: [number, number, number] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const l = span(...n) || 1;
  n = [n[0] / l, n[1] / l, n[2] / l];
  return n[1] < 0 ? [-n[0], -n[1], -n[2]] : n;
}

export type RoofArgs = { mesh: SurfaceAccum; top: number; color: RGB; trim: RGB; wall: RGB; kind: number; seed: number; bid: number };

/** Sloped sheet with thickness. `u` runs along the eave and `v` climbs the slope, which is what the tile shader expects. */
function slope(r: RoofArgs, eaveA: P, eaveB: P, rest: P[]) {
  const n = normalOf(eaveA, eaveB, rest[0]);
  const l = span(eaveB.x - eaveA.x, eaveB.z - eaveA.z) || 1;
  const ux = (eaveB.x - eaveA.x) / l;
  const uz = (eaveB.z - eaveA.z) / l;
  const uv = (p: P): P => {
    const u = (p.x - eaveA.x) * ux + (p.z - eaveA.z) * uz;
    const v = span(p.x - eaveA.x - ux * u, p.y - eaveA.y, p.z - eaveA.z - uz * u);
    return { x: p.x, y: p.y, z: p.z, u, v };
  };
  const pts = [eaveA, eaveB, ...rest].map(uv);
  r.mesh.face(pts, n, r.color, r.kind, r.seed, r.bid);
  r.mesh.face(pts.map((p) => ({ ...p, y: p.y - 0.16 })), [-n[0], -n[1], -n[2]], shade(r.trim, 0.8), KIND.trim, r.seed, r.bid);
}

function fascia(r: RoofArgs, a: P, b: P, cx: number, cz: number) {
  const l = span(b.x - a.x, b.z - a.z) || 1;
  let nx = (b.z - a.z) / l;
  let nz = -(b.x - a.x) / l;
  if (nx * ((a.x + b.x) / 2 - cx) + nz * ((a.z + b.z) / 2 - cz) < 0) {
    nx = -nx;
    nz = -nz;
  }
  r.mesh.face([{ ...a, y: a.y - 0.16 }, { ...b, y: b.y - 0.16 }, b, a], [nx, 0, nz], r.trim, KIND.trim, r.seed, r.bid);
}

/** Ridge along the first edge. `hip` is how far each end slopes in: 0 upright, 1 as steep as the sides. */
function ridgedRoof(r: RoofArgs, q: LocalPoint[], hip: number, rise: number): [P, P] {
  const width = (span(q[2].x - q[1].x, q[2].z - q[1].z) + span(q[0].x - q[3].x, q[0].z - q[3].z)) / 2;
  const length = (span(q[1].x - q[0].x, q[1].z - q[0].z) + span(q[3].x - q[2].x, q[3].z - q[2].z)) / 2;
  const over = Math.min(0.5, width * 0.09);
  const eaveY = r.top + 0.12 - (over * rise) / (width / 2);
  const ridgeY = r.top + 0.12 + rise;
  const e = (offsetRing(q, over) ?? q).map((p) => ({ x: p.x, y: eaveY, z: p.z }));
  const mid = (a: LocalPoint, b: LocalPoint, y: number): P => ({ x: (a.x + b.x) / 2, y, z: (a.z + b.z) / 2 });
  let r0 = mid(e[3], e[0], ridgeY);
  let r1 = mid(e[1], e[2], ridgeY);
  if (hip) {
    const k = Math.min(0.48, ((width / 2 + over) / (length + over * 2)) * hip);
    const a = { ...r0 };
    r0 = { x: r0.x + (r1.x - r0.x) * k, y: ridgeY, z: r0.z + (r1.z - r0.z) * k };
    r1 = { x: r1.x + (a.x - r1.x) * k, y: ridgeY, z: r1.z + (a.z - r1.z) * k };
  }
  const cx = (q[0].x + q[2].x) / 2;
  const cz = (q[0].z + q[2].z) / 2;
  slope(r, e[0], e[1], [r1, r0]);
  slope(r, e[2], e[3], [r0, r1]);
  fascia(r, e[0], e[1], cx, cz);
  fascia(r, e[2], e[3], cx, cz);
  const capColor = shade(r.color, 0.9);
  r.mesh.tube(r0, r1, 0.13, capColor, KIND.trim, r.seed, r.bid);
  if (hip) {
    slope(r, e[1], e[2], [r1]);
    slope(r, e[3], e[0], [r0]);
    fascia(r, e[1], e[2], cx, cz);
    fascia(r, e[3], e[0], cx, cz);
    for (const [a, b] of [[e[1], r1], [e[2], r1], [e[3], r0], [e[0], r0]] as const) r.mesh.tube(a, b, 0.1, capColor, KIND.trim, r.seed, r.bid, 5);
  } else {
    for (const [a, b, rr] of [[1, 2, r1], [3, 0, r0]] as const) {
      const dir = [e[b].z - e[a].z, -(e[b].x - e[a].x)];
      const l = span(dir[0], dir[1]) || 1;
      r.mesh.face([{ ...q[a], y: r.top }, { ...q[b], y: r.top }, mid(q[a], q[b], ridgeY - 0.12)], [dir[0] / l, 0, dir[1] / l], r.wall, KIND.trim, r.seed, r.bid);
      fascia(r, e[a], rr, cx, cz);
      fascia(r, rr, e[b], cx, cz);
      r.mesh.tube(e[a], rr, 0.085, capColor, KIND.trim, r.seed, r.bid, 5);
      r.mesh.tube(rr, e[b], 0.085, capColor, KIND.trim, r.seed, r.bid, 5);
    }
  }
  return [r0, r1];
}

/** A hipped skirt that follows any footprint, for L-shapes and other irregular houses. */
function skirtRoof(r: RoofArgs, ring: LocalPoint[], inset: number, rise: number, area: number): boolean {
  const pitch = rise / inset;
  const inner = offsetRing(ring, -inset);
  const over = Math.min(0.38, 0.5 / pitch);
  const outer = offsetRing(ring, over);
  if (!inner || !outer || shoelace(inner) < area * 0.08) return false;
  const eaveY = r.top + 0.12 - over * pitch;
  const topY = r.top + 0.12 + rise;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = { ...outer[i], y: eaveY };
    const b = { ...outer[j], y: eaveY };
    slope(r, a, b, [{ ...inner[j], y: topY }, { ...inner[i], y: topY }]);
    const l = span(b.x - a.x, b.z - a.z) || 1;
    r.mesh.face([{ ...a, y: a.y - 0.16 }, { ...b, y: b.y - 0.16 }, b, a], [(b.z - a.z) / l, 0, -(b.x - a.x) / l], r.trim, KIND.trim, r.seed, r.bid);
    r.mesh.tube(a, { ...inner[i], y: topY }, 0.09, shade(r.color, 0.9), KIND.trim, r.seed, r.bid, 5);
    r.mesh.tube({ ...inner[i], y: topY }, { ...inner[j], y: topY }, 0.1, shade(r.color, 0.9), KIND.trim, r.seed, r.bid, 5);
  }
  cap(r.mesh, inner, [], topY, shade(r.color, 0.95), KIND.flatRoof, r.seed, r.bid);
  return true;
}

export function flatRoof(r: RoofArgs, ring: LocalPoint[], holes: LocalPoint[][], parapet: number) {
  const inner = offsetRing(ring, -0.28);
  const lip = offsetRing(ring, 0.1);
  if (!inner || !lip) {
    cap(r.mesh, ring, holes, r.top, r.color, KIND.flatRoof, r.seed, r.bid);
    return;
  }
  const n = ring.length;
  const y = r.top + parapet;
  cap(r.mesh, inner, holes, r.top, r.color, KIND.flatRoof, r.seed, r.bid);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const l = span(ring[j].x - ring[i].x, ring[j].z - ring[i].z) || 1;
    const nx = (ring[j].z - ring[i].z) / l;
    const nz = -(ring[j].x - ring[i].x) / l;
    const at = (p: LocalPoint, py: number): P => ({ x: p.x, y: py, z: p.z });
    r.mesh.face([at(ring[i], r.top), at(ring[j], r.top), at(ring[j], y), at(ring[i], y)], [nx, 0, nz], r.wall, KIND.trim, r.seed, r.bid);
    r.mesh.face([at(inner[i], r.top), at(inner[j], r.top), at(inner[j], y), at(inner[i], y)], [-nx, 0, -nz], shade(r.wall, 0.92), KIND.trim, r.seed, r.bid);
    // Rounded coping: the outer and inner lips share tilted normals.
    const co = shade(r.trim, 1.02);
    const o = (p: LocalPoint, py: number): P => ({ ...at(p, py), nx: nx * 0.75, ny: 0.66, nz: nz * 0.75 });
    const inn = (p: LocalPoint, py: number): P => ({ ...at(p, py), nx: -nx * 0.6, ny: 0.8, nz: -nz * 0.6 });
    r.mesh.face([o(lip[i], y + 0.12), o(lip[j], y + 0.12), inn(inner[j], y + 0.14), inn(inner[i], y + 0.14)], [0, 1, 0], co, KIND.trim, r.seed, r.bid);
    r.mesh.face([at(lip[i], y - 0.06), at(lip[j], y - 0.06), o(lip[j], y + 0.12), o(lip[i], y + 0.12)], [nx, 0, nz], co, KIND.trim, r.seed, r.bid);
    r.mesh.face([at(inner[i], y), at(inner[j], y), inn(inner[j], y + 0.14), inn(inner[i], y + 0.14)], [-nx, 0, -nz], co, KIND.trim, r.seed, r.bid);
  }
}

/** Height across the span, from one eave to the other. */
const PROFILES: Partial<Record<Design["roof"]["form"], Array<[number, number]>>> = {
  skillion: [[0, 0], [1, 1]],
  saltbox: [[0, 0], [0.32, 1], [1, 0]],
  gambrel: [[0, 0], [0.2, 0.64], [0.5, 1], [0.8, 0.64], [1, 0]],
  round: [[0, 0], [0.05, 0.44], [0.15, 0.71], [0.3, 0.92], [0.5, 1], [0.7, 0.92], [0.85, 0.71], [0.95, 0.44], [1, 0]],
};
/** Share of the plan left at each share of the height, for roofs that close over a point. */
const DOMES: Partial<Record<Design["roof"]["form"], Array<[number, number]>>> = {
  pyramidal: [[1, 0], [0, 1]],
  dome: [[1, 0], [0.97, 0.24], [0.87, 0.5], [0.71, 0.71], [0.5, 0.87], [0.26, 0.97], [0, 1]],
  onion: [[0.8, 0], [1.08, 0.14], [1.14, 0.26], [1, 0.42], [0.66, 0.58], [0.3, 0.72], [0.1, 0.86], [0, 1]],
};

/** One cross-section drawn out along the ridge. */
function profiledRoof(r: RoofArgs, q: LocalPoint[], profile: Array<[number, number]>, rise: number) {
  const over = 0.3;
  const e = offsetRing(q, over) ?? q;
  const y = (h: number) => r.top + 0.12 + h * rise;
  const at = (c: LocalPoint[], end: 0 | 1, s: number, h: number): P => {
    const [a, b] = end ? [c[1], c[2]] : [c[0], c[3]];
    return { x: a.x + (b.x - a.x) * s, y: y(h), z: a.z + (b.z - a.z) * s };
  };
  for (let i = 0; i + 1 < profile.length; i++) {
    const [s0, h0] = profile[i];
    const [s1, h1] = profile[i + 1];
    if (h1 >= h0) slope(r, at(e, 0, s0, h0), at(e, 1, s0, h0), [at(e, 1, s1, h1), at(e, 0, s1, h1)]);
    else slope(r, at(e, 0, s1, h1), at(e, 1, s1, h1), [at(e, 1, s0, h0), at(e, 0, s0, h0)]);
  }
  const l = span(q[1].x - q[0].x, q[1].z - q[0].z) || 1;
  const along = [(q[1].x - q[0].x) / l, (q[1].z - q[0].z) / l];
  const last = profile[profile.length - 1];
  for (const end of [0, 1] as const) {
    const sign = end ? 1 : -1;
    const pts = profile.map(([s, h]) => ({ ...at(q, end, s, h), y: Math.max(r.top, y(h) - 0.12) }));
    if (last[1] > 0) pts.push({ ...at(q, end, 1, 0), y: r.top });
    r.mesh.face(pts, [along[0] * sign, 0, along[1] * sign], r.wall, KIND.trim, r.seed, r.bid);
    for (let i = 0; i + 1 < profile.length; i++) r.mesh.tube(at(e, end, ...profile[i]), at(e, end, ...profile[i + 1]), 0.085, shade(r.color, 0.9), KIND.trim, r.seed, r.bid, 5);
  }
  if (last[1] > 0) {
    const n: [number, number, number] = [-along[1], 0, along[0]];
    const a = at(q, 0, 1, last[1]);
    const b = at(q, 1, 1, last[1]);
    r.mesh.face([{ ...a, y: r.top }, { ...b, y: r.top }, b, a], n, r.wall, KIND.trim, r.seed, r.bid);
  }
}

/** Rings shrinking toward a point: pyramids, spires, domes. */
function closedRoof(r: RoofArgs, ring: LocalPoint[], steps: Array<[number, number]>, rise: number, smooth: boolean) {
  const n = ring.length;
  const area = shoelace(ring) * 6;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const w = a.x * b.z - b.x * a.z;
    cx += ((a.x + b.x) * w) / area;
    cz += ((a.z + b.z) * w) / area;
  }
  const at = (p: LocalPoint, [f, h]: [number, number]): P => ({ x: cx + (p.x - cx) * f, y: r.top + 0.06 + h * rise, z: cz + (p.z - cz) * f });
  cap(r.mesh, ring, [], r.top + 0.04, r.trim, KIND.trim, r.seed, r.bid);
  for (let k = 0; k + 1 < steps.length; k++) {
    for (let i = 0; i < n; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % n];
      const pts = [at(p, steps[k]), at(q, steps[k])];
      if (steps[k + 1][0] > 0) pts.push(at(q, steps[k + 1]));
      pts.push(at(p, steps[k + 1]));
      const l = span(q.x - p.x, q.z - p.z) || 1;
      const run = (steps[k][0] - steps[k + 1][0]) * Math.abs(((p.x - cx) * (q.z - p.z) - (p.z - cz) * (q.x - p.x)) / l);
      const up = (steps[k + 1][1] - steps[k][1]) * rise;
      const m = span(run, up) || 1;
      const face: [number, number, number] = [(((q.z - p.z) / l) * up) / m, run / m, ((-(q.x - p.x) / l) * up) / m];
      if (smooth) {
        for (const v of pts) {
          const d = span(v.x - cx, v.z - cz);
          const o = d > 0.01 ? [(v.x - cx) / d, (v.z - cz) / d] : [0, 0];
          Object.assign(v, d > 0.01 ? { nx: (o[0] * up) / m, ny: run / m, nz: (o[1] * up) / m } : { nx: 0, ny: 1, nz: 0 });
        }
        r.mesh.face(pts, face, r.color, KIND.trim, r.seed, r.bid);
      } else slope(r, pts[0], pts[1], pts.slice(2));
    }
  }
}

/** Puts the designed roof on. Returns the ridge, where there is one, or null when only a flat roof fits. */
export function buildRoof(r: RoofArgs, ring: LocalPoint[], area: number, roof: Design["roof"]): { ridge: [P, P] | null } | null {
  const { form, rise, quad } = roof;
  if (form === "flat" || rise < 0.15) return null;
  const dome = DOMES[form];
  if (dome) {
    closedRoof(r, ring, dome, rise, form !== "pyramidal");
    return { ridge: null };
  }
  if (form === "mansard") return skirtRoof(r, ring, Math.min(1.3, Math.sqrt(area) * 0.12), rise, area) ? { ridge: null } : null;
  if (form === "skirt" || !quad) return skirtRoof(r, ring, Math.min(2.8, Math.sqrt(area) * 0.2), rise, area) ? { ridge: null } : null;
  const profile = PROFILES[form];
  if (profile) {
    profiledRoof(r, quad, profile, rise);
    return { ridge: null };
  }
  return { ridge: ridgedRoof(r, quad, form === "hipped" ? 1 : form === "half_hipped" ? 0.4 : 0, rise) };
}

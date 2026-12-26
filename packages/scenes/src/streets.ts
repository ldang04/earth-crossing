import earcut from "earcut";
import { GROUND_STEP, Rng, geoSeed, span } from "@somewhere/shared";
import type { ChunkContext, Road } from "./context.ts";
import { KIND, SurfaceAccum, hexToRgb, mix, shade, type RGB } from "./surface.ts";
import type { LocalPoint, TilePoint } from "./tiles.ts";

type D = { x: number; z: number; u: number; v: number };

function split(poly: D[], f: (p: D) => number, k: number): [D[], D[]] {
  const lo: D[] = [];
  const hi: D[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const fa = f(a) - k;
    const fb = f(b) - k;
    if (fa <= 0) lo.push(a);
    if (fa >= 0) hi.push(a);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) {
      const t = fa / (fa - fb);
      const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t };
      lo.push(p);
      hi.push(p);
    }
  }
  return [lo, hi];
}

/**
 * Lay a flat polygon on the terrain by cutting it along the exact terrain triangles.
 * Nothing floats or sinks on hills, and cutting at chunk borders means each piece has one owner.
 */
export function drape(ctx: ChunkContext, mesh: SurfaceAccum, poly: D[], lift: number, color: RGB, kind: number, seed = 0, height?: (x: number, z: number) => number) {
  const { bounds, ground } = ctx;
  let pieces = [poly];
  const families: Array<(p: D) => number> = [(p) => (p.x - bounds.minX) / GROUND_STEP, (p) => (p.z - bounds.minZ) / GROUND_STEP, (p) => (p.x - bounds.minX + p.z - bounds.minZ) / GROUND_STEP];
  for (const f of families) {
    const next: D[][] = [];
    for (let piece of pieces) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const p of piece) {
        const v = f(p);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      for (let k = Math.floor(lo + 1e-6) + 1; k < hi - 1e-6; k++) {
        const [a, b] = split(piece, f, k);
        if (a.length >= 3) next.push(a);
        piece = b;
        if (piece.length < 3) break;
      }
      if (piece.length >= 3) next.push(piece);
    }
    pieces = next;
  }
  const y = height ?? ((x: number, z: number) => ground.at(x, z));
  for (const piece of pieces) {
    let cx = 0;
    let cz = 0;
    for (const p of piece) {
      cx += p.x / piece.length;
      cz += p.z / piece.length;
    }
    if (!ctx.inChunk(cx, cz)) continue;
    const e = 1;
    const nx = y(cx - e, cz) - y(cx + e, cz);
    const nz = y(cx, cz - e) - y(cx, cz + e);
    const l = span(nx, 2 * e, nz);
    mesh.face(piece.map((p) => ({ x: p.x, y: y(p.x, p.z) + lift, z: p.z, u: p.u, v: p.v })), [nx / l, (2 * e) / l, nz / l], color, kind, seed, 0);
  }
}

function ribbon(ctx: ChunkContext, mesh: SurfaceAccum, line: LocalPoint[], half: number, lift: number, color: RGB, kind: number, height?: (x: number, z: number) => number, caps = true) {
  let v = 0;
  const n = line.length;
  const side = line.map((p, i) => {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(n - 1, i + 1)];
    const l1 = span(p.x - a.x, p.z - a.z);
    const l2 = span(b.x - p.x, b.z - p.z);
    const d1 = l1 > 0 ? { x: (p.x - a.x) / l1, z: (p.z - a.z) / l1 } : null;
    const d2 = l2 > 0 ? { x: (b.x - p.x) / l2, z: (b.z - p.z) / l2 } : null;
    const s = d1 ?? d2 ?? { x: 1, z: 0 };
    const e = d2 ?? s;
    const k = 1 + s.x * e.x + s.z * e.z;
    const m = k > 0.6 ? 1 / k : 0.5;
    return { x: -(s.z + e.z) * m, z: (s.x + e.x) * m, sharp: k < 1.9 };
  });
  for (let i = 0; i + 1 < n; i++) {
    const a = line[i];
    const b = line[i + 1];
    const len = span(b.x - a.x, b.z - a.z);
    if (len < 0.05) continue;
    const s0 = side[i];
    const s1 = side[i + 1];
    drape(ctx, mesh, [
      { x: a.x + s0.x * half, z: a.z + s0.z * half, u: -half, v },
      { x: b.x + s1.x * half, z: b.z + s1.z * half, u: -half, v: v + len },
      { x: b.x - s1.x * half, z: b.z - s1.z * half, u: half, v: v + len },
      { x: a.x - s0.x * half, z: a.z - s0.z * half, u: half, v },
    ], lift, color, kind, 0, height);
    v += len;
  }
  if (!caps) return;
  line.forEach((p, i) => {
    if (i !== 0 && i !== n - 1 && !side[i].sharp) return;
    const sides = half > 3 ? 14 : 9;
    drape(ctx, mesh, Array.from({ length: sides }, (_, k) => {
      const ang = (k / sides) * Math.PI * 2;
      return { x: p.x + Math.cos(ang) * half, z: p.z + Math.sin(ang) * half, u: Math.cos(ang) * half, v: Math.sin(ang) * half };
    }), lift, color, kind, 0, height);
  });
}

const MOTOR = new Set(["primary", "secondary", "tertiary", "minor", "trunk", "busway"]);

export function buildStreets(ctx: ChunkContext, mesh: SurfaceAccum): number {
  const { region } = ctx;
  const asphalt = hexToRgb(region.asphalt);
  const paving = hexToRgb(region.paving);
  const curb = mix(paving, hexToRgb("#E9DFD0"), 0.35);
  const dirt = hexToRgb("#B89A72");
  const cobble = mix(paving, hexToRgb("#C9A98C"), 0.35);
  const marking = hexToRgb("#F1E8D6");
  const roads = ctx.roads;

  const asphaltFor = (r: Road) => (r.cls === "service" ? mix(asphalt, paving, 0.3) : asphalt);

  // Painted in layers, like a map: every sidewalk first, then curbs, then carriageways. Junctions merge cleanly.
  for (const r of roads) {
    if (r.rail) {
      ribbon(ctx, mesh, r.line, 1.9, 0.03, hexToRgb("#A3968A"), KIND.ballast);
      continue;
    }
    if (r.cls === "trail" || r.cls === "track") ribbon(ctx, mesh, r.line, r.half, 0.03, dirt, KIND.trail);
    else if (r.cls === "pier") ribbon(ctx, mesh, r.line, r.half, 0.25, hexToRgb("#B08A62"), KIND.timber);
    else if (r.cls === "path") ribbon(ctx, mesh, r.line, r.half, 0.034, paving, KIND.sidewalk);
    else if (r.cls === "pedestrian") ribbon(ctx, mesh, r.line, r.half + 0.8, 0.032, cobble, KIND.cobble);
    else if (r.cls !== "motorway" && r.cls !== "service") ribbon(ctx, mesh, r.line, r.half + (r.cls === "minor" ? 1.5 : 2.4), 0.028, paving, KIND.sidewalk);
  }
  for (const r of roads) if (!r.foot && !r.rail) ribbon(ctx, mesh, r.line, r.half + 0.17, 0.045, curb, KIND.curb);
  for (const r of roads) if (!r.foot && !r.rail) ribbon(ctx, mesh, r.line, r.half, 0.06, asphaltFor(r), KIND.asphalt);

  for (const r of roads) {
    if (!r.rail) continue;
    for (const off of [-0.72, 0.72]) {
      for (let i = 0; i + 1 < r.line.length; i++) {
        const a = r.line[i];
        const b = r.line[i + 1];
        const len = span(b.x - a.x, b.z - a.z) || 1;
        const sx = (-(b.z - a.z) / len) * off;
        const sz = ((b.x - a.x) / len) * off;
        ribbon(ctx, mesh, [{ x: a.x + sx, z: a.z + sz }, { x: b.x + sx, z: b.z + sz }], 0.06, 0.12, hexToRgb("#7D7A78"), KIND.trim, undefined, false);
      }
    }
  }

  // Junctions, found from shared OSM vertices.
  type Arm = { dx: number; dz: number; road: Road; len: number };
  const nodes = new Map<string, { x: number; z: number; arms: Arm[] }>();
  for (const r of roads) {
    if (!MOTOR.has(r.cls)) continue;
    r.line.forEach((p, i) => {
      const k = `${Math.round(p.x * 2)},${Math.round(p.z * 2)}`;
      const node = nodes.get(k) ?? { x: p.x, z: p.z, arms: [] };
      nodes.set(k, node);
      for (const q of [r.line[i - 1], r.line[i + 1]]) {
        if (!q) continue;
        const len = span(q.x - p.x, q.z - p.z);
        if (len < 0.3) continue;
        const dx = (q.x - p.x) / len;
        const dz = (q.z - p.z) / len;
        if (!node.arms.some((a) => a.dx * dx + a.dz * dz > 0.94)) node.arms.push({ dx, dz, road: r, len });
      }
    });
  }
  const junctions = [...nodes.values()].filter((n) => n.arms.length >= 3);
  for (const j of junctions) {
    const urban = ctx.landAt(j.x, j.z)[3];
    const widest = Math.max(...j.arms.map((a) => a.road.half));
    if (!ctx.inChunk(j.x, j.z) || urban < 0.45) continue;
    for (const arm of j.arms) {
      const start = widest + 1.3;
      if (arm.road.half < 2.8 || arm.len < start + 4) continue;
      const depth = arm.road.half > 4 ? 2.6 : 1.9;
      for (let o = -arm.road.half + 0.55; o < arm.road.half - 0.3; o += 0.95) {
        const corner = (t: number, w: number): D => ({ x: j.x + arm.dx * t - arm.dz * w, z: j.z + arm.dz * t + arm.dx * w, u: w, v: t });
        drape(ctx, mesh, [corner(start, o), corner(start + depth, o), corner(start + depth, o + 0.48), corner(start, o + 0.48)], 0.07, marking, KIND.marking);
      }
    }
  }

  for (const r of roads) {
    const two = r.half >= 5.4 && r.cls !== "busway";
    if (!two) continue;
    let carry = 0;
    for (let i = 0; i + 1 < r.line.length; i++) {
      const a = r.line[i];
      const b = r.line[i + 1];
      const len = span(b.x - a.x, b.z - a.z);
      const dx = (b.x - a.x) / (len || 1);
      const dz = (b.z - a.z) / (len || 1);
      for (let t = carry; t < len - 1.8; t += 5) {
        const mx = a.x + dx * (t + 0.9);
        const mz = a.z + dz * (t + 0.9);
        if (junctions.some((j) => Math.abs(j.x - mx) < 12 && Math.abs(j.z - mz) < 12)) continue;
        const c = (s: number, w: number): D => ({ x: a.x + dx * s - dz * w, z: a.z + dz * s + dx * w, u: w, v: s });
        drape(ctx, mesh, [c(t, -0.07), c(t + 1.8, -0.07), c(t + 1.8, 0.07), c(t, 0.07)], 0.068, marking, KIND.marking);
      }
      carry = (carry - len) % 5;
      if (carry < 0) carry += 5;
    }
  }

  // Utility covers: a small, quiet detail for the feet to pass over.
  for (const r of roads) {
    if (!MOTOR.has(r.cls)) continue;
    for (let i = 0; i + 1 < r.line.length; i++) {
      const a = r.line[i];
      const b = r.line[i + 1];
      const len = span(b.x - a.x, b.z - a.z);
      for (let t = 9; t < len - 4; t += 34) {
        const x = a.x + ((b.x - a.x) * t) / len;
        const z = a.z + ((b.z - a.z) * t) / len;
        const rng = new Rng(geoSeed(ctx.origin, x, z, 3));
        const off = rng.range(-0.5, 0.5) * r.half;
        const px = x - ((b.z - a.z) / len) * off;
        const pz = z + ((b.x - a.x) / len) * off;
        const ringAt = (rad: number) => Array.from({ length: 12 }, (_, k) => ({ x: px + Math.cos((k / 12) * Math.PI * 2) * rad, z: pz + Math.sin((k / 12) * Math.PI * 2) * rad, u: 0, v: 0 }));
        drape(ctx, mesh, ringAt(0.42), 0.066, shade(asphalt, 0.72), KIND.trim);
        drape(ctx, mesh, ringAt(0.34), 0.07, shade(asphalt, 0.88), KIND.marking);
      }
    }
  }
  return roads.length;
}

export function buildWater(ctx: ChunkContext, mesh: SurfaceAccum, streets: SurfaceAccum): number {
  const color = hexToRgb("#6FB3C4");
  const level = (x: number, z: number) => ctx.ground.waterAt(x, z);
  const bank = hexToRgb("#D8C7A6");
  for (const w of ctx.waters) {
    if (w.cls === "swimming_pool" && w.polygon.outer.length < 3) continue;
    const rings = [w.polygon.outer, ...w.polygon.holes];
    const pts = rings.flat();
    const starts: number[] = [];
    let at = rings[0].length;
    for (const h of rings.slice(1)) {
      starts.push(at);
      at += h.length;
    }
    const idx = earcut(pts.flatMap((p) => [p.x, p.z]), starts, 2);
    for (let i = 0; i < idx.length; i += 3) {
      const tri = [pts[idx[i]], pts[idx[i + 1]], pts[idx[i + 2]]];
      const { bounds: b } = ctx;
      if (Math.max(...tri.map((p) => p.x)) < b.minX || Math.min(...tri.map((p) => p.x)) > b.maxX) continue;
      if (Math.max(...tri.map((p) => p.z)) < b.minZ || Math.min(...tri.map((p) => p.z)) > b.maxZ) continue;
      drape(ctx, mesh, clipToBox(tri, b), 0, color, KIND.water, 0, level);
    }
    // Stone bank around natural shorelines, skipping edges that only exist because the tile was cut there.
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a: TilePoint = ring[i];
        const c: TilePoint = ring[(i + 1) % ring.length];
        if ((a.edge ?? 0) & (c.edge ?? 0)) continue;
        const { bounds: b } = ctx;
        if (Math.max(a.x, c.x) < b.minX - 2 || Math.min(a.x, c.x) > b.maxX + 2 || Math.max(a.z, c.z) < b.minZ - 2 || Math.min(a.z, c.z) > b.maxZ + 2) continue;
        ribbon(ctx, streets, [a, c], 0.7, 0.1, bank, KIND.bank, (x, z) => Math.max(ctx.ground.at(x, z), level(x, z)), true);
      }
    }
  }
  // Decks over water, with low walls.
  const b = ctx.bridges;
  for (let i = 0; i < b.length; i += 5) {
    const line = [{ x: b[i], z: b[i + 1] }, { x: b[i + 2], z: b[i + 3] }];
    const deck = (x: number, z: number) => Math.max(ctx.ground.at(x, z), level(x, z) + 0.35);
    ribbon(ctx, streets, line, b[i + 4], 0.02, hexToRgb(ctx.region.paving), KIND.sidewalk, deck, false);
    ribbon(ctx, streets, line, Math.max(0.6, b[i + 4] - 1.2), 0.05, hexToRgb(ctx.region.asphalt), KIND.asphalt, deck, false);
  }
  return ctx.waters.length;
}

function clipToBox(tri: LocalPoint[], b: ChunkContext["bounds"]): D[] {
  let poly: D[] = tri.map((p) => ({ x: p.x, z: p.z, u: p.x, v: p.z }));
  poly = split(poly, (p) => p.x, b.minX)[1];
  poly = split(poly, (p) => p.x, b.maxX)[0];
  poly = split(poly, (p) => p.z, b.minZ)[1];
  return split(poly, (p) => p.z, b.maxZ)[0];
}

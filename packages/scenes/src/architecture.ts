import { Rng, span } from "@somewhere/shared";
import type { Building, ChunkContext } from "./context.ts";
import { opening, sunny } from "./facade.ts";
import { isTall } from "./frontage.ts";
import { buildRoof, flatRoof, type RoofArgs } from "./roofs.ts";
import type { LocalPoint } from "./tiles.ts";
import { KIND, SurfaceAccum, hexToRgb, mix, shade, type P, type PlacementAccum, type RGB } from "./surface.ts";

const SHOPS = new Set([
  "shop", "grocery", "fast_food", "clothing_store", "bar", "cafe", "restaurant", "pharmacy", "bakery", "beer", "ice_cream",
  "art_gallery", "post", "bank", "laundry", "alcohol_shop", "music", "hairdresser", "butcher", "florist", "book", "library",
]);
const EATING = new Set(["cafe", "restaurant", "bar", "fast_food", "beer", "ice_cream", "bakery"]);

/** The colour words people actually tag buildings with. */
const NAMED: Record<string, string> = {
  white: "#F4F1EA", black: "#3A3634", grey: "#9C9C98", gray: "#9C9C98", silver: "#C2C4C3", red: "#B5483A", maroon: "#7E3A33", brown: "#8A5E44",
  tan: "#C9A980", beige: "#DDCBA8", cream: "#EFE3C5", ivory: "#F2ECD8", yellow: "#E8C766", orange: "#DC8A4A", pink: "#E3A6A6", green: "#7FA06A",
  blue: "#7194B5", lightgrey: "#C8C8C3", lightgray: "#C8C8C3", darkgrey: "#6B6B68", darkgray: "#6B6B68", sandybrown: "#E0A466", terracotta: "#C0643F",
};
function parseColour(value: string | undefined): RGB | null {
  if (!value) return null;
  const v = value.trim().toLowerCase().replaceAll(" ", "");
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(v)) return hexToRgb(v);
  return NAMED[v] ? hexToRgb(NAMED[v]) : null;
}

export function buildBuilding(ctx: ChunkContext, b: Building, mesh: SurfaceAccum, place: PlacementAccum) {
  const { region, ground } = ctx;
  const rng = new Rng(b.seed);
  const bid = b.id;
  const seed = rng.next() * 0.98;
  const ring = b.outer;
  const n = ring.length;
  const floating = b.minHeight >= 2.2;
  const tall = isTall(b);
  const { design, record } = b;

  const { walls, front, facade, bays, doorBay: frontBay } = ctx.frontOf(b);

  let lowGround = Infinity;
  let meanGround = 0;
  for (const p of ring) {
    const g = ground.at(p.x, p.z);
    lowGround = Math.min(lowGround, g);
    meanGround += g / n;
  }
  const f = front >= 0 ? walls[front] : null;
  const base = f ? ground.at((f.a.x + f.b.x) / 2 + f.nx * 0.5, (f.a.z + f.b.z) / 2 + f.nz * 0.5) : meanGround;
  const top = Math.max(base, meanGround) + b.height;
  const bottom = floating ? base + b.minHeight : lowGround - 0.5;
  const floors = design.floors;
  const storey = (top - base - (floating ? b.minHeight : 0)) / floors;

  // A recorded colour is the building's own. Only a breath of the regional palette keeps the miniature look.
  // Otherwise the colour is what the street around it recorded, or its street side's default.
  const regional = hexToRgb(rng.pick(region.walls));
  const wallSeen = record.wallColour?.basis === "observed";
  let wallColor = parseColour(record.wallColour?.value) ?? regional;
  if (tall && !wallSeen) wallColor = mix(wallColor, hexToRgb(rng.pick(["#D8D0C2", "#C4CBCB", "#B9A892", "#CDBBA2", "#AEBBC0"])), 0.62);
  if (wallSeen) wallColor = mix(wallColor, regional, 0.15);
  wallColor = shade(wallColor, rng.range(0.93, 1.05));
  const trim = mix(wallColor, hexToRgb("#F6ECD9"), 0.62);
  const accent = hexToRgb(b.style.accent);
  const roofRegional = hexToRgb(region.roofs[Math.floor(b.style.roofTone * region.roofs.length)]);
  const roofTagged = parseColour(record.roofColour?.value);
  let roofColor = shade(roofTagged ?? roofRegional, rng.range(0.9, 1.08));
  if (roofTagged && record.roofColour?.basis === "observed") roofColor = mix(roofTagged, roofRegional, 0.15);
  const vAt = (y: number) => (y - base) / storey;
  const ringWalls = (loop: LocalPoint[], isOuter: boolean) => {
    const m = loop.length;
    const L = (i: number) => span(loop[(i + 1) % m].x - loop[i].x, loop[(i + 1) % m].z - loop[i].z);
    const round = m <= 28;
    const cut = (i: number) => {
      const p = loop[(i + m - 1) % m];
      const q = loop[i];
      const s = loop[(i + 1) % m];
      const convex = (q.x - p.x) * (s.z - q.z) - (q.z - p.z) * (s.x - q.x) > 0;
      return round && convex ? Math.min(0.24, L((i + m - 1) % m) * 0.2, L(i) * 0.2) : 0;
    };
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const len = L(i);
      const dx = (loop[j].x - loop[i].x) / len;
      const dz = (loop[j].z - loop[i].z) / len;
      const nx = dz;
      const nz = -dx;
      const c0 = cut(i);
      const c1 = cut(j);
      const blank = isOuter && (walls[i].len < 1.7 || (walls[i].party && !tall));
      const count = bays(len);
      const at = (t: number, y: number): P => ({ x: loop[i].x + dx * t, y, z: loop[i].z + dz * t, u: (t / len) * count, v: vAt(y) });
      const kind = blank ? KIND.trim : KIND.wall;
      mesh.face([at(c0, bottom), at(len - c1, bottom), at(len - c1, top), at(c0, top)], [nx, 0, nz], wallColor, kind, facade + seed, bid);
      if (c1 > 0) {
        // Softened corner: two facets with blended normals.
        const next = loop[(j + 1) % m];
        const l2 = L(j);
        const ex = (next.x - loop[j].x) / l2;
        const ez = (next.z - loop[j].z) / l2;
        const p0 = { x: loop[j].x - dx * c1, z: loop[j].z - dz * c1 };
        const p2 = { x: loop[j].x + ex * c1, z: loop[j].z + ez * c1 };
        const mx = nx + ez;
        const mz = nz - ex;
        const ml = span(mx, mz) || 1;
        const pm = { x: (p0.x + p2.x) / 2 * 0.55 + loop[j].x * 0.45, z: (p0.z + p2.z) / 2 * 0.55 + loop[j].z * 0.45 };
        const strip = (a: LocalPoint, an: number[], c: LocalPoint, cn: number[]) =>
          mesh.face(
            [[a, an, bottom], [c, cn, bottom], [c, cn, top], [a, an, top]].map(([p, nn, y]) => ({
              x: (p as LocalPoint).x, y: y as number, z: (p as LocalPoint).z, nx: (nn as number[])[0], ny: 0, nz: (nn as number[])[1], v: vAt(y as number),
            })),
            [mx / ml, 0, mz / ml], wallColor, KIND.trim, seed, bid,
          );
        strip(p0, [nx, nz], pm, [mx / ml, mz / ml]);
        strip(pm, [mx / ml, mz / ml], p2, [ez, -ex]);
      }
    }
  };
  ringWalls(ring, true);
  for (const hole of b.holes) ringWalls(hole, false);

  const roofArgs: RoofArgs = { mesh, top, color: roofColor, trim, wall: wallColor, kind: KIND[region.roofKind === "barrel" ? "barrelTile" : region.roofKind], seed, bid };
  const built = buildRoof(roofArgs, ring, b.area, design.roof);
  if (built?.ridge && rng.chance(region.chimneys)) {
    const [r0, r1] = built.ridge;
    const t = rng.range(0.2, 0.8);
    place.add("chimney", { x: r0.x + (r1.x - r0.x) * t, y: r0.y - 0.7, z: r0.z + (r1.z - r0.z) * t, yaw: Math.atan2(r1.x - r0.x, r1.z - r0.z), s: rng.range(0.85, 1.1), c: mix(wallColor, hexToRgb("#B5735A"), 0.5), bid });
  }
  if (!built) {
    // A colour borrowed for a pitched roof that came out flat would paint a terrace in tiles.
    const flatTagged = record.roofColour?.basis === "observed" || record.roofShape?.value === "flat" ? roofTagged : null;
    const flatColor = flatTagged ?? mix(hexToRgb(rng.pick(["#CFC2AE", "#C3BBAF", "#D3B9A0", "#BFC2BC"])), wallColor, 0.25);
    const parapet = tall ? rng.range(0.7, 1.2) : rng.range(0.45, 0.8);
    flatRoof({ ...roofArgs, color: flatColor }, ring, b.holes, parapet);
    rooftop();
  }
  if (!floating) facadeDetails();

  function rooftop() {
    const spots: LocalPoint[] = [];
    const want = Math.min(7, 1 + Math.floor(b.area / 90));
    for (let k = 0; k < 24 && spots.length < want; k++) {
      const x = rng.range(b.footprint.minX, b.footprint.maxX);
      const z = rng.range(b.footprint.minZ, b.footprint.maxZ);
      if (inside(x, z, 1.3) && spots.every((s) => span(s.x - x, s.z - z) > 2.6)) spots.push({ x, z });
    }
    const yaw = f ? Math.atan2(f.nx, f.nz) : 0;
    spots.forEach((s, k) => {
      if (k === 0 && rng.chance(region.waterTanks) && b.height < 70) {
        place.add("waterTank", { ...s, y: top, yaw, s: rng.range(0.85, 1.1) * (tall ? 1.7 : 1), bid, c: region.id === "north-america" ? hexToRgb("#A67B58") : hexToRgb("#D7DADA") });
      } else if (b.area > 160 && rng.chance(0.55)) {
        place.add("roofUnit", { ...s, y: top, yaw: yaw + (rng.chance(0.5) ? Math.PI / 2 : 0), s: rng.range(0.9, 1.4), bid });
      } else if (!tall && rng.chance(0.6)) {
        place.add(rng.chance(0.5) ? "potPlant" : "shrub", { ...s, y: top, yaw: rng.range(0, 6), s: rng.range(0.8, 1.15), bid, c: hexToRgb(rng.pick(region.leaf)), phase: rng.next() });
      }
    });
  }

  function inside(x: number, z: number, pad: number) {
    let odd = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const p = ring[i];
      const q = ring[j];
      if (p.z > z !== q.z > z && x < ((q.x - p.x) * (z - p.z)) / (q.z - p.z) + p.x) odd = !odd;
      const l2 = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
      const t = Math.max(0, Math.min(1, ((x - p.x) * (q.x - p.x) + (z - p.z) * (q.z - p.z)) / (l2 || 1)));
      if (span(x - p.x - (q.x - p.x) * t, z - p.z - (q.z - p.z) * t) < pad) return false;
    }
    return odd;
  }

  function facadeDetails() {
    let shop: string | null = null;
    for (const poi of ctx.pois) {
      if (!SHOPS.has(poi.cls)) continue;
      const fp = b.footprint;
      if (poi.x > fp.minX - 4 && poi.x < fp.maxX + 4 && poi.z > fp.minZ - 4 && poi.z < fp.maxZ + 4) {
        shop = poi.cls;
        if (EATING.has(shop)) break;
      }
    }

    const shuttered = b.style.shutters;
    const shutterColor = accent;
    const frame = rng.chance(0.6) ? trim : mix(accent, trim, 0.3);
    const boxed = b.style.boxes;
    const flower = hexToRgb(rng.pick(["#E8628F", "#E9785A", "#F0B441", "#D86FB0", "#F3E9DC", "#C94F55"]));
    const leaf = hexToRgb(rng.pick(region.leaf));

    walls.forEach((w, i) => {
      if (w.party || w.len < 1.7) return;
      const yaw = Math.atan2(w.nx, w.nz);
      const dx = (w.b.x - w.a.x) / w.len;
      const dz = (w.b.z - w.a.z) / w.len;
      const count = bays(w.len);
      const bw = w.len / count;
      const isFront = i === front;
      const at = (t: number, out: number) => ({ x: w.a.x + dx * t + w.nx * out, z: w.a.z + dz * t + w.nz * out });
      const facesStreet = w.side === "street";
      const bright = sunny(w.nx, w.nz, ctx.origin.lat);
      const detailFloors = facade === 1 ? 1 : Math.min(floors, facesStreet ? 5 : 4);
      const doorBay = isFront ? frontBay : -1;
      const winW = 0.46 * bw;
      const winH = 0.52 * storey;
      const balconyBays = facesStreet ? b.style.balconies : "none";

      for (let j = 0; j < detailFloors; j++) {
        for (let k = 0; k < count; k++) {
          const mid = (k + 0.5) * bw;
          if (j === 0 && facesStreet) {
            const p = at(mid, 0);
            const gy = ground.at(p.x + w.nx * 0.4, p.z + w.nz * 0.4);
            if (k === doorBay) {
              const h = Math.min(2.25, storey * 0.8);
              const wide = shop ? Math.min(1.7, bw * 0.7) : Math.min(1.15, bw * 0.6);
              place.add("door", { ...p, y: Math.max(base, gy), yaw, sx: wide, sy: h, bid, c: accent });
              if (!shop) {
                const s = at(mid, 0.3);
                place.add("stoop", { ...s, y: gy, yaw, sx: wide * 1.5, bid, c: trim });
                if (b.style.climbers) {
                  const v = at(mid, 0.05);
                  place.add("climber", { ...v, y: Math.max(base, gy) + h, yaw, s: rng.range(0.85, 1.2) * Math.min(1.25, storey / 2.7), bid, c: flower, phase: rng.next() });
                } else if (rng.chance(0.5)) {
                  place.add("doorHood", { ...p, y: Math.max(base, gy) + h + 0.22, yaw, sx: wide * 1.5, bid, c: rng.chance(0.5) ? roofColor : accent });
                }
                for (const side of [-1, 1]) {
                  if (!rng.chance(0.55)) continue;
                  const s2 = at(mid + side * (wide * 0.5 + 0.42), 0.42);
                  place.add("potPlant", { ...s2, y: ground.at(s2.x, s2.z), yaw: rng.range(0, 6), s: rng.range(0.75, 1.15), bid, c: leaf, phase: rng.next() });
                }
              }
              continue;
            }
            if (shop && isFront) {
              place.add("shopfront", { ...p, y: Math.max(base, gy) + 0.05, yaw, sx: bw * 0.84, sy: Math.min(2.35, storey * 0.8), bid, c: accent });
              continue;
            }
          }
          if (!opening(w.side, count, j, k)) continue;
          const y = base + (j + 0.54) * storey;
          const p = at(mid, 0);
          if (y - winH / 2 < ground.at(p.x, p.z) + 0.3) continue;
          place.add("window", { ...p, y, yaw, sx: winW, sy: winH, bid, c: frame, phase: rng.next() });
          if (shuttered && bw > 1.6) place.add("shutters", { ...p, y, yaw, sx: winW, sy: winH, bid, c: shutterColor, phase: rng.next() });
          if (!facesStreet) {
            if (rng.chance(region.acUnits)) place.add("acUnit", { ...at(mid + winW * 0.3, 0), y: y - winH * 0.75, yaw, bid });
            continue;
          }
          const hasBalcony = j > 0 && (balconyBays === "all" || (balconyBays === "some" && (k + j) % 2 === 0));
          if (hasBalcony) {
            place.add("balcony", { ...p, y: base + j * storey + 0.08, yaw, sx: Math.min(bw * 0.92, 2.6), bid, c: rng.chance(0.5) ? trim : accent });
            if (rng.chance(0.4)) place.add("windowBox", { ...at(mid, 0.72), y: base + j * storey + 0.95, yaw, sx: winW * 1.2, bid, c: flower, phase: rng.next() });
          } else if (boxed && rng.chance(0.6)) {
            place.add("windowBox", { ...p, y: y - winH / 2 - 0.02, yaw, sx: winW * 1.12, bid, c: flower, phase: rng.next() });
          } else if (j > 0 && rng.chance(region.acUnits)) {
            place.add("acUnit", { ...at(mid + bw * 0.36, 0), y: y - winH * 0.3, yaw, bid });
          } else if (bright && rng.chance(region.awnings * 0.22)) {
            place.add("awning", { ...p, y: y + winH / 2 + 0.16, yaw, sx: winW * 1.4, sy: 0.7, sz: 0.7, bid, c: hexToRgb(rng.pick(region.awningColors)) });
          }
        }
      }

      if (isFront && shop && bright) {
        const c = hexToRgb(rng.pick(region.awningColors));
        const y = base + Math.min(2.75, storey * 0.92);
        const parts = Math.max(1, Math.round(w.len / 4.2));
        for (let k = 0; k < parts; k++) {
          if (!shop && k > 0) break;
          place.add("awning", { ...at(((k + 0.5) * w.len) / parts, 0), y, yaw, sx: (w.len / parts) * 0.9, sz: rng.range(1, 1.35), bid, c });
        }
        if (shop) {
          if (storey > 2.8) place.add("signBoard", { ...at(w.len / 2, 0), y: y + 0.42, yaw, sx: Math.min(w.len * 0.7, 4.5), bid, c: accent });
          const sitting = EATING.has(shop) || rng.chance(0.25);
          for (let k = 0; k < Math.min(3, Math.floor(w.len / 2.6)); k++) {
            const s = at((k + 0.5) * 2.6, 1.7);
            if (ctx.roadIndex.edgeDistance(s.x, s.z, 6, false).d < 0.5 || ctx.blocked(s.x, s.z, 0.6)) continue;
            if (sitting && rng.chance(0.75)) {
              const set = region.street.some(([kind]) => kind === "stoolSet") ? "stoolSet" : "cafeSet";
              place.add(set, { ...s, y: ground.at(s.x, s.z), yaw: rng.range(0, 6), bid: 0, c: hexToRgb(rng.pick(["#4E79C4", "#D6483C", "#E0A33E", "#4F9A78"])) });
            } else {
              place.add("crates", { ...at((k + 0.5) * 2.6, 0.6), y: ground.at(s.x, s.z), yaw, bid, c: accent });
            }
          }
        }
      }
    });
  }
}

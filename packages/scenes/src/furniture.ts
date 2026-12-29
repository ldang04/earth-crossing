import { CHUNK_SIZE, Rng, geoSeed, hash32, span } from "@somewhere/shared";
import type { ChunkContext } from "./context.ts";
import type { TreeKind } from "./region.ts";
import { Grid } from "./spatial.ts";
import type { LocalPoint } from "./tiles.ts";
import { hexToRgb, shade, type PlacementAccum, type RGB } from "./surface.ts";

/** Generated trees, lamps and benches keep this far from mapped ones. */
const TREE_GAP = 6;
const LAMP_GAP = 20;
const BENCH_GAP = 10;
/** The clear way in front of a door or through a gate: this long, and twice this wide. */
const SIGHT = 8;
const SIGHT_HALF = 1.25;

const TREE_RADIUS: Record<TreeKind, number> = { broad: 1.7, round: 1.4, palm: 0.9, conifer: 1.2, cypress: 0.6, blossom: 1.6 };

/**
 * Trees, lamps, poles, benches and parked things. Runs on both the client and the room server,
 * because trunks and lamp posts block the walker and everyone has to agree where they are.
 */
export function planFurniture(ctx: ChunkContext, place: PlacementAccum | null): { circles: Float32Array; wires: Array<[number[], number[]]> } {
  const { region, bounds, ground } = ctx;
  const circles: number[] = [];
  const wires: Array<[number[], number[]]> = [];
  const taken = new Grid<[number, number, number]>(8);
  const leaves = region.leaf.map(hexToRgb);

  const free = (x: number, z: number, r: number) => {
    for (const t of taken.query(x, z, r + 2.5)) if (span(t[0] - x, t[1] - z) < r + t[2]) return false;
    return true;
  };
  const claim = (x: number, z: number, r: number) => taken.insert(x - r, z - r, x + r, z + r, [x, z, r]);
  const wet = (x: number, z: number) => ctx.waterColliders.length > 0 && ctx.ground.waterAt(x, z) > ground.at(x, z) - 0.05;
  /** Bare rock faces, where a record says how steep the country gets. */
  const sheer = (x: number, z: number) => {
    const max = ctx.site?.landscape?.maxSlope;
    return max !== undefined && span(ground.at(x + 4, z) - ground.at(x - 4, z), ground.at(x, z + 4) - ground.at(x, z - 4)) / 8 > max * 0.8;
  };
  const solid = (x: number, z: number, r: number) => circles.push(x, z, r);

  const pickTree = (rng: Rng): TreeKind => {
    let t = rng.next() * region.trees.reduce((s, [, w]) => s + w, 0);
    for (const [kind, w] of region.trees) if ((t -= w) <= 0) return kind;
    return region.trees[0][0];
  };
  // Mapped things stand where they were recorded. Generated ones keep their distance from them.
  const near = <T extends LocalPoint>(list: T[]) => {
    const g = new Grid<T>(10);
    for (const p of list) g.insert(p.x, p.z, p.x, p.z, p);
    return (x: number, z: number, r: number) => [...g.query(x, z, r)].some((p) => span(p.x - x, p.z - z) < r);
  };
  const nearTree = near(ctx.mapped.trees);
  const nearLamp = near(ctx.mapped.lamps);
  const nearBench = near(ctx.mapped.benches);

  // Nothing tall stands in the way between a door or gate and the street.
  type Way = { x: number; z: number; nx: number; nz: number; back: number };
  const ways = new Grid<Way>(12);
  const addWay = (w: Way) => ways.insert(w.x - SIGHT, w.z - SIGHT, w.x + SIGHT, w.z + SIGHT, w);
  for (const b of ctx.buildings) {
    const f = ctx.frontOf(b);
    if (f.door) addWay({ ...f.door, nx: f.walls[f.front].nx, nz: f.walls[f.front].nz, back: 0.3 });
  }
  for (const g of ctx.boundaries.gates) addWay({ x: g.x, z: g.z, nx: -g.dz, nz: g.dx, back: SIGHT });
  const inSight = (x: number, z: number) => {
    for (const w of ways.query(x, z, 0)) {
      const ahead = (x - w.x) * w.nx + (z - w.z) * w.nz;
      if (ahead > -w.back && ahead < SIGHT && Math.abs((x - w.x) * w.nz - (z - w.z) * w.nx) < SIGHT_HALF) return true;
    }
    return false;
  };

  const tree = (rng: Rng, x: number, z: number, kind: TreeKind, size: number, leaf?: string[]) => {
    if (ctx.site?.keepsOut("trees", x, z)) return;
    const c: RGB = leaf ? hexToRgb(rng.pick(leaf)) : kind === "blossom" ? hexToRgb(rng.pick(["#F2A9BF", "#F6C1CE", "#EE98B4"])) : kind === "conifer" ? hexToRgb(rng.pick(["#4F8A52", "#5A9655", "#468056"])) : kind === "cypress" ? hexToRgb("#5F9150") : rng.pick(leaves);
    place?.add(`tree_${kind}`, { x, y: ground.at(x, z) - 0.05, z, yaw: rng.range(0, 6.28), s: size, sy: rng.range(0.9, 1.12), c: shade(c, rng.range(0.9, 1.1)), phase: rng.next() });
    solid(x, z, 0.17 * size);
  };

  for (const p of ctx.mapped.trees) {
    if (!ctx.inChunk(p.x, p.z) || ctx.blocked(p.x, p.z, 0.3) || ctx.roadIndex.edgeDistance(p.x, p.z, 2, false).d < 0.2 || wet(p.x, p.z)) continue;
    const rng = new Rng(geoSeed(ctx.origin, p.x, p.z, 13));
    tree(rng, p.x, p.z, pickTree(rng), rng.range(0.8, 1.15));
    claim(p.x, p.z, 1.2);
  }
  for (const [list, lamp] of [[ctx.mapped.lamps, true], [ctx.mapped.benches, false]] as const) {
    for (const p of list) {
      if (!ctx.inChunk(p.x, p.z) || ctx.blocked(p.x, p.z, 0.3) || ctx.roadIndex.edgeDistance(p.x, p.z, 2, false).d < 0.2) continue;
      // Facing the street, which is what a lamp lights and a bench looks onto.
      const road = ctx.roadIndex.edgeDistance(p.x, p.z, 20).seg;
      const yaw = road ? Math.atan2(road.b.x - road.a.x, road.b.z - road.a.z) + Math.PI / 2 : 0;
      const y = ground.at(p.x, p.z) + 0.03;
      if (lamp) place?.add(region.lamp, { x: p.x, y, z: p.z, yaw, s: 1 });
      else place?.add("bench", { x: p.x, y, z: p.z, yaw, s: 1, c: hexToRgb("#4F9A78"), phase: 0 });
      solid(p.x, p.z, lamp ? 0.12 : 0.3);
      claim(p.x, p.z, 0.5);
    }
  }

  // Along the streets.
  for (const road of ctx.roads) {
    if (road.rail || (road.foot && road.cls !== "pedestrian") || road.cls === "motorway" || road.bridge) continue;
    const small = road.cls === "service";
    const walk = road.half + (road.cls === "minor" ? 0.85 : 1.35);
    let travelled = 0;
    let lastPole: { p: number[]; at: number } | null = null;
    for (let i = 0; i + 1 < road.line.length; i++) {
      const a = road.line[i];
      const b = road.line[i + 1];
      const len = span(b.x - a.x, b.z - a.z);
      if (len < 0.2) continue;
      const dx = (b.x - a.x) / len;
      const dz = (b.z - a.z) / len;
      for (let slot = Math.ceil(travelled / 4.5); slot * 4.5 < travelled + len; slot++) {
        const t = slot * 4.5 - travelled;
        const mx = a.x + dx * t;
        const mz = a.z + dz * t;
        const urban = ctx.landAt(mx, mz)[3];
        for (const side of [-1, 1]) {
          const ox = -dz * side;
          const oz = dx * side;
          const x = mx + ox * walk;
          const z = mz + oz * walk;
          if (!ctx.inChunk(x, z)) continue;
          const rng = new Rng(geoSeed(ctx.origin, x, z, 11));
          const lane = ctx.roadIndex.edgeDistance(x, z, 4, false).d;
          if (lane < 0.35 || wet(x, z)) continue;
          const inward = Math.atan2(-ox, -oz);
          const y = ground.at(x, z) + 0.03;
          const roomy = !ctx.blocked(x, z, 1.15);
          const clear = !ctx.blocked(x, z, 0.3);
          if (!clear) continue;

          if (inSight(x, z)) continue;
          if (region.poles && side === 1 && !small && slot % 6 === 0 && free(x, z, 0.4)) {
            place?.add("pole", { x, y, z, yaw: inward, c: [1, 1, 1] });
            solid(x, z, 0.16);
            claim(x, z, 0.5);
            const p = [x, y, z, Math.sin(inward), Math.cos(inward)];
            if (lastPole && slot - lastPole.at <= 6) wires.push([lastPole.p, p]);
            lastPole = { p, at: slot };
            continue;
          }
          if (slot % 6 === (side === 1 ? 3 : 0) && !small && urban > 0.2 && !nearLamp(x, z, LAMP_GAP) && free(x, z, 0.4)) {
            place?.add(region.lamp, { x, y, z, yaw: inward, s: rng.range(0.97, 1.03) });
            solid(x, z, 0.12);
            claim(x, z, 0.4);
            continue;
          }
          if (slot % 2 === 0 && !small && roomy && !ctx.onPlaza(x, z) && rng.chance(region.streetTrees * (0.6 + urban * 0.4))) {
            // Planted trees are never quite on a grid.
            const slide = rng.range(-1.2, 1.2);
            const tx = x + dx * slide;
            const tz = z + dz * slide;
            const kind = pickTree(rng);
            if ((kind !== "conifer" || urban < 0.5) && !nearTree(tx, tz, TREE_GAP) && !inSight(tx, tz) && !ctx.blocked(tx, tz, 1.15) && free(tx, tz, 1.9)) {
              tree(rng, tx, tz, kind, rng.range(0.78, 1.06));
              claim(tx, tz, 1.9);
              if (urban > 0.3) place?.add("treeGrate", { x: tx, y: ground.at(tx, tz) + 0.03, z: tz, yaw: inward });
              continue;
            }
          }
          if (urban < 0.15) continue;
          if (!small && rng.chance(0.68)) {
            const pick = region.street[Math.floor(rng.next() * region.street.length)];
            if (rng.chance(pick[1]) && !(pick[0] === "bench" && nearBench(x, z, BENCH_GAP)) && free(x, z, 0.8)) {
              const kind = pick[0] === "planter" ? (rng.chance(0.5) ? "planter" : "potPlant") : pick[0];
              place?.add(kind, { x, y, z, yaw: inward + (kind === "bench" ? 0 : rng.range(-0.2, 0.2)), s: rng.range(0.94, 1.06), c: kind === "planter" || kind === "potPlant" ? rng.pick(leaves) : hexToRgb(rng.pick(["#4E79C4", "#D6483C", "#E0A33E", "#4F9A78"])), phase: rng.next() });
              claim(x, z, 0.8);
              if (kind === "stoolSet" || kind === "cafeSet") solid(x, z, 0.32);
              else if (kind === "bench") {
                solid(x + dx * 0.5, z + dz * 0.5, 0.24);
                solid(x - dx * 0.5, z - dz * 0.5, 0.24);
              } else if (kind !== "potPlant") solid(x, z, 0.24);
              continue;
            }
          }
          if (road.foot) continue;
          // Parked just inside the kerb.
          for (const [kind, p] of region.parked) {
            const two = kind === "scooter" || kind === "bicycle";
            const inset = two ? walk - 0.1 : road.half - 1;
            if (!two && (road.half < 2.7 || slot % 2 === 1)) continue;
            if (!rng.chance(p * (two ? 0.42 : 0.42))) continue;
            const px = mx + ox * inset;
            const pz = mz + oz * inset;
            const r = two ? 0.7 : 2.3;
            if (!free(px, pz, r) || ctx.blocked(px, pz, two ? 0.4 : 1) || nearJunction(px, pz, road.half)) continue;
            const heading = Math.atan2(dx, dz) + (two ? rng.range(0.9, 1.4) * side : side > 0 ? 0 : Math.PI);
            const palette = kind === "taxi" ? ["#EDB92E"] : kind === "bicycle" ? ["#3F6F78", "#C9563F", "#E9DFCB"] : ["#D25A48", "#EFE6D4", "#5E8C9C", "#E0AE4A", "#7C9A78", "#C9C4BC", "#48586A"];
            place?.add(kind === "taxi" ? "car" : kind, { x: px, y: ground.at(px, pz) + 0.05, z: pz, yaw: heading, s: rng.range(0.96, 1.03), c: hexToRgb(rng.pick(palette)) });
            claim(px, pz, r);
            if (two) solid(px, pz, 0.3);
            else for (const o of [-1.1, 0, 1.1]) solid(px + dx * o, pz + dz * o, 0.75);
            break;
          }
        }
      }
      travelled += len;
    }
  }

  function nearJunction(x: number, z: number, half: number) {
    // Two different centre lines close by means a corner: leave it open.
    const here = ctx.roadIndex.edgeDistance(x, z, 7, false).seg;
    if (!here) return false;
    const hx = here.b.x - here.a.x;
    const hz = here.b.z - here.a.z;
    const hl = span(hx, hz) || 1;
    for (const [ox, oz] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) {
      const s = ctx.roadIndex.edgeDistance(x + ox, z + oz, half, false).seg;
      if (!s || s === here) continue;
      const l = span(s.b.x - s.a.x, s.b.z - s.a.z) || 1;
      if (Math.abs(((s.b.x - s.a.x) * hx + (s.b.z - s.a.z) * hz) / (l * hl)) < 0.8) return true;
    }
    return false;
  }

  // Woods, parks, gardens and leftover ground, walked on a fixed lattice.
  const step = 5.2;
  if (ctx.site?.placed.some((p) => p.record.forests)) {
    const close = 3.7;
    for (let iz = Math.floor(bounds.minZ / close); iz * close < bounds.minZ + CHUNK_SIZE; iz++) {
      for (let ix = Math.floor(bounds.minX / close); ix * close < bounds.minX + CHUNK_SIZE; ix++) {
        const rng = new Rng(hash32(ix, iz, 79));
        const x = (ix + rng.range(0.05, 0.95)) * close;
        const z = (iz + rng.range(0.05, 0.95)) * close;
        const wood = ctx.inChunk(x, z) ? ctx.site.forestAt(x, z) : null;
        if (!wood || ctx.site.keepsOut("trees", x, z) || ctx.roadIndex.edgeDistance(x, z, 4).d < 0.9 || wet(x, z) || sheer(x, z)) continue;
        let t = rng.next();
        const kind = (wood.trees.find(([, share]) => (t -= share) <= 0) ?? wood.trees[0])[0];
        if (rng.chance(0.2)) shrub(rng, x, ground.at(x, z), z);
        else if (free(x, z, 1.5) && !ctx.blocked(x, z, 1.8)) {
          tree(rng, x, z, kind, rng.range(1.05, 1.75), wood.leaf);
          claim(x, z, 1.1);
        }
      }
    }
  }
  let woodCells = 0;
  for (let i = 1; i < ctx.groundTex.length; i += 64) if (ctx.groundTex[i] > 128) woodCells++;
  const woodShare = woodCells / (ctx.groundTex.length / 64);
  const woodKeep = Math.min(0.85, 0.16 / Math.max(0.01, woodShare) / 1.6);
  for (let iz = Math.floor(bounds.minZ / step); iz * step < bounds.minZ + CHUNK_SIZE; iz++) {
    for (let ix = Math.floor(bounds.minX / step); ix * step < bounds.minX + CHUNK_SIZE; ix++) {
      const rng = new Rng(hash32(ix, iz, 77));
      const x = (ix + rng.range(0.08, 0.92)) * step;
      const z = (iz + rng.range(0.08, 0.92)) * step;
      if (!ctx.inChunk(x, z)) continue;
      const [lawn, wood, sand, paved] = ctx.landAt(x, z);
      const y = ground.at(x, z);
      const road = ctx.roadIndex.edgeDistance(x, z, 4);
      if (road.d < 0.7 || wet(x, z) || ctx.site?.keepsOut("plants", x, z) || ctx.site?.forestAt(x, z) || sheer(x, z)) continue;
      const roll = rng.next();
      if (wood > 0.5) {
        const kind = region.trees[0][0] === "conifer" || rng.chance(0.25) ? (rng.chance(0.8) ? "conifer" : "broad") : pickTree(rng);
        const allowed = Math.abs(ctx.origin.lat) < 28 && kind === "conifer" ? "broad" : kind;
        if (roll < woodKeep && !nearTree(x, z, TREE_GAP) && free(x, z, TREE_RADIUS[allowed]) && !ctx.blocked(x, z, 1.6)) {
          tree(rng, x, z, allowed, rng.range(0.85, 1.45));
          claim(x, z, 1.2);
        } else if (roll > 0.72) shrub(rng, x, y, z);
        continue;
      }
      if (lawn > 0.3) {
        if (roll < 0.16 && road.d > 1.4 && !nearTree(x, z, TREE_GAP) && !inSight(x, z) && free(x, z, 2) && !ctx.blocked(x, z, 2)) {
          tree(rng, x, z, pickTree(rng), rng.range(0.85, 1.25));
          claim(x, z, 1.7);
        } else if (roll < 0.27) shrub(rng, x, y, z);
        else if (roll < 0.38 && free(x, z, 0.9) && !ctx.blocked(x, z, 0.8) && !ctx.site?.keepsOut("trees", x, z)) {
          place?.add("flowerBed", { x, y, z, yaw: rng.range(0, 6), s: rng.range(0.8, 1.3), c: hexToRgb(rng.pick(["#E8628F", "#F0B441", "#F6EFE2", "#D86FB0", "#E9785A", "#9A86D6"])), phase: rng.next() });
        } else if (roll < 0.86) place?.add("grass", { x, y, z, yaw: rng.range(0, 6), s: rng.range(0.7, 1.3), c: shade(hexToRgb(region.lawn), rng.range(0.88, 1.1)), phase: rng.next() });
        continue;
      }
      if (sand > 0.5) {
        if (roll < 0.35) place?.add("grass", { x, y, z, yaw: rng.range(0, 6), s: rng.range(0.8, 1.5), c: hexToRgb(region.dry), phase: rng.next() });
        else if (roll > 0.985) place?.add("rock", { x, y, z, yaw: rng.range(0, 6), s: rng.range(0.5, 1.4) });
        continue;
      }
      if (paved > 0.5) {
        // A mapped square is open ground. Trees we cannot vouch for stay out of it.
        if (ctx.onPlaza(x, z)) continue;
        // Courtyards and gaps between houses.
        const wall = ctx.blocked(x, z, 1.7);
        if (ctx.blocked(x, z, 0.55)) continue;
        if (!wall && roll < 0.34 && road.d > 1.3 && !nearTree(x, z, TREE_GAP) && !inSight(x, z) && free(x, z, 1.6)) {
          tree(rng, x, z, pickTree(rng), rng.range(0.7, 1.05));
          claim(x, z, 1.6);
        } else if (roll < 0.58 && road.d > 1) {
          const pick = rng.next();
          if (pick < 0.42) shrub(rng, x, y, z);
          else if (pick < 0.6 && free(x, z, 0.9) && !wall) {
            place?.add("planter", { x, y, z, yaw: rng.pick([0, Math.PI / 2]), s: rng.range(0.9, 1.2), c: rng.pick(leaves), phase: rng.next() });
            claim(x, z, 0.8);
            solid(x, z, 0.4);
          }
          else place?.add("potPlant", { x, y, z, yaw: rng.range(0, 6), s: rng.range(0.8, 1.25), c: rng.pick(leaves), phase: rng.next() });
        }
        continue;
      }
      const arid = region.id === "arid";
      if (roll < (arid ? 0.012 : 0.05) && road.d > 1.4 && !nearTree(x, z, TREE_GAP) && !inSight(x, z) && free(x, z, 2) && !ctx.blocked(x, z, 2)) {
        tree(rng, x, z, pickTree(rng), rng.range(0.8, 1.2));
        claim(x, z, 1.6);
      } else if (roll < 0.12) shrub(rng, x, y, z);
      else if (roll < 0.15) place?.add("rock", { x, y, z, yaw: rng.range(0, 6), s: rng.range(0.4, 1) });
      else if (roll < 0.6) place?.add("grass", { x, y, z, yaw: rng.range(0, 6), s: rng.range(0.7, 1.4), c: hexToRgb(arid ? region.dry : region.lawn), phase: rng.next() });
    }
  }

  // Small growth on a finer lattice. Purely decorative, so the room server skips it.
  if (place) {
    const fine = 2.9;
    for (let iz = Math.floor(bounds.minZ / fine); iz * fine < bounds.minZ + CHUNK_SIZE; iz++) {
      for (let ix = Math.floor(bounds.minX / fine); ix * fine < bounds.minX + CHUNK_SIZE; ix++) {
        const rng = new Rng(hash32(ix, iz, 78));
        const x = (ix + rng.next()) * fine;
        const z = (iz + rng.next()) * fine;
        if (!ctx.inChunk(x, z) || sheer(x, z)) continue;
        const [lawn, wood, sand, paved] = ctx.landAt(x, z);
        const roll = rng.next();
        if (roll > (sand > 0.5 ? 0.12 : paved > 0.5 ? 0.05 : wood > 0.5 ? 0.35 : 0.8) || ctx.roadIndex.edgeDistance(x, z, 3).d < 0.4 || wet(x, z) || ctx.blocked(x, z, 0.2)) continue;
        const y = ground.at(x, z);
        if (!ctx.site?.keepsOut("trees", x, z) && paved < 0.5 && sand < 0.5 && !ctx.site?.forestAt(x, z) && rng.chance(lawn > 0.3 ? 0.4 : 0.24)) place.add("flowers", { x, y, z, yaw: rng.range(0, 6), s: rng.range(0.8, 1.4), c: hexToRgb(rng.pick(["#F7F1E4", "#F3C54E", "#EE8FAE", "#B79BE0", "#F7F1E4"])), phase: rng.next() });
        else place.add("grass", { x, y, z, yaw: rng.range(0, 6), s: rng.range(0.9, 1.7), c: shade(hexToRgb(sand > 0.5 ? region.dry : region.lawn), rng.range(0.82, 1.05)), phase: rng.next() });
      }
    }
  }

  function shrub(rng: Rng, x: number, y: number, z: number) {
    if (!free(x, z, 0.6) || ctx.blocked(x, z, 0.5) || ctx.site?.keepsOut("trees", x, z)) return;
    place?.add("shrub", { x, y, z, yaw: rng.range(0, 6), s: rng.range(0.75, 1.35), c: shade(rng.pick(leaves), rng.range(0.85, 1.05)), phase: rng.next() });
  }

  return { circles: new Float32Array(circles), wires };
}

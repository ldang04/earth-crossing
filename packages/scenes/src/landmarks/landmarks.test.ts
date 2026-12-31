// What must hold for any authored landmark: it is found by where it stands, looks the same from every chunk and room,
// leaves the rest of the world alone, and can be walked the way its builder meant.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHUNK_SIZE, CollisionWorld, DESTINATIONS, FAMILIES, GROUND_SEGS, GROUND_STEP, chunkBounds, chunkCoord, createOrigin, project, quantizeInput, standing, stepMovement, unproject, type WorldOrigin } from "@somewhere/shared";
import { meshOf, smooth, solidsOf } from "./parts.ts";
import { RECORDS, recordOf } from "./records.ts";
import { Placed, landscapeAt, lightAt, recordsNear, siteFor } from "./site.ts";
import type { LandmarkRecord, XZ } from "./types.ts";

const PAD = 60;
const siteAt = (origin: WorldOrigin, cx: number, cz: number) => {
  const mid = unproject(origin, (cx + 0.5) * CHUNK_SIZE, (cz + 0.5) * CHUNK_SIZE);
  return siteFor(origin, mid.lat, mid.lon, chunkBounds(cx, cz), PAD);
};
const originBy = (r: LandmarkRecord, eastM = 0, northM = 0) => {
  const o = createOrigin(r.anchor.lat, r.anchor.lon, "");
  const p = unproject(o, eastM, -northM);
  return createOrigin(p.lat, p.lon, "", r.datum);
};
/** The landmark's own solids on level ground at its datum, in whichever chunks a room at `origin` puts them. */
const flatWorld = (origin: WorldOrigin, r: LandmarkRecord, wild?: (x: number, z: number) => number) => {
  const w = new CollisionWorld();
  const at = project(origin, r.anchor.lat, r.anchor.lon);
  for (let cx = chunkCoord(at.x) - 1; cx <= chunkCoord(at.x) + 1; cx++) for (let cz = chunkCoord(at.z) - 1; cz <= chunkCoord(at.z) + 1; cz++) {
    const site = siteAt(origin, cx, cz);
    const s = site?.solids();
    const heights = new Float32Array((GROUND_SEGS + 1) ** 2);
    if (wild) heights.forEach((_, i) => { const [x, z] = [cx * CHUNK_SIZE + (i % (GROUND_SEGS + 1)) * GROUND_STEP, cz * CHUNK_SIZE + Math.floor(i / (GROUND_SEGS + 1)) * GROUND_STEP]; heights[i] = site ? site.level(x, z, wild(x, z)) : wild(x, z); });
    w.add({
      cx, cz, heights, waterHeights: null, waters: [], roads: [], doors: new Float32Array(), bridges: new Float32Array(), maxSlope: 0,
      buildings: s?.colliders ?? [], circles: new Float32Array(s?.circles ?? []), decks: new Float32Array(s?.decks ?? []), covers: new Float32Array(s?.covers ?? []),
    });
  }
  return w;
};
const walk = (w: CollisionWorld, p: Placed, from: XZ, to: XZ, ticks = 6000) => {
  const [x, z] = p.world(...from);
  const goal = p.world(...to);
  const s = standing(w, x, z);
  for (let i = 0; i < ticks; i++) {
    const [dx, dz] = [goal[0] - s.x, goal[1] - s.z];
    const m = Math.hypot(dx, dz);
    if (m < 0.4) break;
    stepMovement(s, quantizeInput(dx / m, dz / m, false), w);
  }
  const [lx, lz] = p.local(s.x, s.z);
  return { x: lx, z: lz, y: w.height(s.x, s.z) };
};
const byId = (id: string) => RECORDS.find((r) => r.id === id)!;

describe("authored landmarks", () => {
  it("are complete, uniquely named records with a known family and stated sources", () => {
    expect(new Set(RECORDS.map((r) => r.id)).size).toBe(RECORDS.length);
    for (const r of RECORDS) {
      expect(r.id).toMatch(/^[a-z0-9-]+$/);
      expect(r.version).toBeGreaterThan(0);
      expect(FAMILIES).toContain(r.family);
      expect(r.identity.wikidata || r.identity.osm?.length, r.id).toBeTruthy();
      expect(r.credits.length, r.id).toBeGreaterThan(0);
      expect(r.parts.length, r.id).toBeGreaterThan(0);
    }
  });

  it("are found from the ground alone, however far away the room was opened", () => {
    for (const r of RECORDS) for (const [e, n] of [[0, 0], [3200, 0], [-900, 5400], [-7000, -7000]]) {
      const origin = originBy(r, e, n);
      const at = project(origin, r.anchor.lat, r.anchor.lon);
      const site = siteAt(origin, chunkCoord(at.x), chunkCoord(at.z));
      expect(site?.placed.map((p) => p.record.id), `${r.id} from ${e}, ${n}`).toContain(r.id);
    }
  });

  it("leave ordinary places exactly as they were", () => {
    for (const [lat, lon] of [[-0.2202, -78.5123], [38.7139, -9.1394], [35.0116, 135.7681], [40.7033, -74.0170], [51.5007, -0.1246], [0, 179.99]]) {
      expect(siteAt(createOrigin(lat, lon, ""), 0, 0)).toBeNull();
      expect(landscapeAt(lat, lon)).toBeNull();
      expect(lightAt(lat, lon)).toEqual({ sun: undefined, haze: undefined });
    }
  });

  it("carry one identity into every chunk they touch, wherever the seams fall", () => {
    for (const r of RECORDS) {
      const seen = new Map<number, string>();
      let shared = 0;
      // Put a chunk corner right through the first solid thing in it.
      const first = r.parts.flatMap((q) => solidsOf(q).rings)[0];
      if (!first) continue;
      const mid = first.ring.reduce((m, q) => [m[0] + q[0] / first.ring.length, m[1] + q[1] / first.ring.length], [0, 0]);
      const spot = new Placed(r, originBy(r)).world(mid[0], mid[1]);
      const origin = originBy(r, spot[0], -spot[1]);
      for (const cx of [-1, 0]) for (const cz of [-1, 0]) for (const c of siteAt(origin, cx, cz)!.solids().colliders) {
        const key = `${[...c.ring].map((v) => v.toFixed(3))} ${c.top.toFixed(3)}`;
        if (seen.has(c.id)) { shared++; expect(seen.get(c.id), r.id).toBe(key); }
        seen.set(c.id, key);
        expect(c.id).toBeGreaterThanOrEqual(2_000_000);
      }
      if (seen.size > 0) expect(shared, r.id).toBeGreaterThan(0);
    }
  });

  it("never share collider ids with a neighbour", () => {
    // Ids only have to differ where two places can be loaded together.
    const ids = new Map(RECORDS.map((r) => [r, new Set([-1, 0].flatMap((cx) => [-1, 0].flatMap((cz) => siteAt(originBy(r), cx, cz)!.solids().colliders.map((c) => c.id))))]));
    for (const a of RECORDS) for (const b of recordsNear(a.anchor.lat, a.anchor.lon)) {
      const p = project(createOrigin(a.anchor.lat, a.anchor.lon, ""), b.anchor.lat, b.anchor.lon);
      if (a === b || Math.hypot(p.x, p.z) > 5000) continue;
      expect([...ids.get(a)!].filter((id) => ids.get(b)!.has(id)).length, `${a.id} and ${b.id}: give the newer record another id`).toBe(0);
    }
  });

  it("are the same every time and free of broken geometry", () => {
    for (const r of RECORDS) for (const part of r.parts) {
      if (part.shape === "props") continue;
      const [a, b] = [meshOf(part), meshOf(part)];
      expect(JSON.stringify(a) === JSON.stringify(b), `${r.id} ${part.shape}`).toBe(true);
      expect(JSON.stringify(a).includes("null"), `${r.id} ${part.shape} has a missing number`).toBe(false);
      const s = solidsOf(part);
      for (const [, , radius] of s.circles) expect(radius, "posts wider than the search are missed").toBeLessThanOrEqual(1.1);
    }
  }, 30_000);

  it("stay light enough for a phone", () => {
    // The heaviest of the first nine draws about 352,000 points.
    for (const r of RECORDS) {
      const points = r.parts.reduce((n, q) => n + (q.shape === "props" ? 0 : meshOf(q).count), 0);
      expect(points, `${r.id}: points drawn. Fewer sides, bays or repeats`).toBeLessThan(400_000);
      expect(r.radius, `${r.id}: radius in metres`).toBeLessThanOrEqual(1000);
      expect(r.parts.reduce((n, q) => n + solidsOf(q).rings.length, 0), `${r.id}: solid outlines. Past this they borrow another place's numbers`).toBeLessThan(1024);
    }
  }, 30_000);

  it("reach no further than they say", () => {
    // Whatever lies outside the radius goes missing from chunks that were never told about it.
    for (const r of RECORDS) for (const q of r.parts) {
      const s = solidsOf(q);
      const spots: XZ[] = [...s.rings.flatMap((k) => k.ring), ...s.circles.map(([x, z]) => [x, z] as XZ), ...s.decks.flatMap((d) => [d.from, d.to]), ...(q.shape === "props" ? q.at.map(([x, , z]) => [x, z] as XZ) : [])];
      for (const [x, z] of spots) expect(Math.hypot(x, z), `${r.id}: a ${q.shape} at ${x.toFixed(0)}, ${z.toFixed(0)} with a radius of ${r.radius}`).toBeLessThanOrEqual(r.radius);
    }
  });

  it("welcome every built destination at a clear spot inside the landmark, well off the locator", () => {
    for (const d of DESTINATIONS) {
      const r = recordOf(d.id)!;
      expect(recordsNear(d.locator.lat, d.locator.lon), `${d.id}: the locator is by the landmark`).toContain(r);
      expect(!!d.arrival, `${d.id}: an arrival and a scene come together`).toBe(!!r);
      if (!d.arrival) { expect(d.status).toBe("planned"); continue; }
      expect(d.family).toBe(r.family);
      const origin = createOrigin(d.arrival.lat, d.arrival.lon, "", r.datum);
      const p = new Placed(r, origin);
      expect(Math.hypot(p.ox, p.oz), `${d.id}: within the landmark`).toBeLessThan(r.radius);
      expect(Math.hypot(p.ox, p.oz), `${d.id}: not on the locator`).toBeGreaterThan(5);
      expect(flatWorld(origin, r).blocked(0, 0, 0.42), `${d.id}: room to stand`).toBeFalsy();
    }
  });
});

/** The walks every place lists for itself. `x`, `y` and `z` say where the walker may finish, `y` counted from the arrival. */
type Walk = { say: string; from: XZ; to: XZ; x?: XZ; y?: XZ; z?: XZ; terrain?: boolean };
describe("the walks each place asks for", () => {
  for (const d of DESTINATIONS) {
    const { walks } = JSON.parse(readFileSync(new URL(`../../../places/${d.id}/place.json`, import.meta.url), "utf8")) as { walks: Walk[] };
    // Walks marked `terrain` depend on the real hills, so only scripts/arrivals.mts can judge them.
    for (const q of walks.filter((v) => !v.terrain)) it(`${d.id}: ${q.say}`, () => {
      const r = recordOf(d.id)!;
      const origin = originBy(r, 430, -520);
      const w = flatWorld(origin, r);
      const p = new Placed(r, origin);
      const start = project(origin, d.arrival!.lat, d.arrival!.lon);
      const end = walk(w, p, q.from, q.to, 9000);
      const at = { x: end.x, z: end.z, y: end.y - w.height(start.x, start.z) };
      for (const k of ["x", "y", "z"] as const) if (q[k]) {
        expect(at[k], `${k} where it ends`).toBeGreaterThanOrEqual(q[k][0]);
        expect(at[k], `${k} where it ends`).toBeLessThanOrEqual(q[k][1]);
      }
    });
  }
});

describe("walking a landmark", () => {
  // The same walks from two rooms whose chunk seams cross the site differently.
  for (const [e, n] of [[0, 0], [430, -520]]) {
    const at = (id: string) => {
      const r = byId(id);
      const origin = originBy(r, e, n);
      return { w: flatWorld(origin, r), p: new Placed(r, origin) };
    };
    it(`climbs the Low Library steps and goes round Alma Mater (room ${e}, ${n})`, () => {
      const { w, p } = at("low-library-steps");
      const top = walk(w, p, [-6, 38], [-6, -21.5]);
      expect(top.y).toBeCloseTo(8.25, 1);
      const plinth = walk(w, p, [0, 9], [0, -4]);
      expect(plinth.z).toBeGreaterThan(3.7);
    });
    it(`keeps everyone off the moai platform (room ${e}, ${n})`, () => {
      const { w, p } = at("ahu-tongariki");
      for (const x of [-40, -12, 0, 25, 44]) expect(walk(w, p, [x, 45], [x, -10]).z, `from ${x}`).toBeGreaterThan(3);
    });
    it(`stops at the railing round the tower (room ${e}, ${n})`, () => {
      const { w, p } = at("campo-dei-miracoli");
      for (const from of [[-30, 0.5], [30, 12], [2, 40]] as XZ[]) {
        const end = walk(w, p, from, [0, 0]);
        expect(Math.hypot(end.x, end.z)).toBeGreaterThan(8);
      }
    });
    it(`leads through both torii tunnels and lets nobody out between the gates (room ${e}, ${n})`, () => {
      const { w, p } = at("senbon-torii");
      const runs = byId("senbon-torii").parts.flatMap((g) => (g.shape === "gates" && g.closed ? [g] : []));
      expect(runs.map((g) => g.count).sort()).toEqual([382, 396]);
      for (const run of runs) {
        const line = smooth(run.line);
        const mid = (a: number): XZ => [line[a][0], line[a][2]];
        let from: XZ = [19, 38.6];
        for (let i = 0; i < line.length; i++) {
          const end = walk(w, p, from, mid(i));
          expect(Math.hypot(end.x - mid(i)[0], end.z - mid(i)[1]), `reaches station ${i}`).toBeLessThan(0.6);
          from = [end.x, end.z];
        }
        for (let i = 2; i + 2 < line.length; i++) {
          const [a, b] = [mid(i), mid(i + 1)];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          for (const s of [-1, 1]) {
            const end = walk(w, p, a, [a[0] - ((b[1] - a[1]) / l) * 12 * s, a[1] + ((b[0] - a[0]) / l) * 12 * s], 400);
            expect(Math.min(...line.map(([x, , z]) => Math.hypot(end.x - x, end.z - z))), `side ${s} at ${i}`).toBeLessThan(1.6);
          }
        }
      }
    }, 30_000);
    it(`leaves the way open beneath the iron tower and shut at its feet (room ${e}, ${n})`, () => {
      const { w, p } = at("tour-eiffel");
      for (const x of [-20, 0, 20]) expect(walk(w, p, [x, 96], [x, -96]).z, `under at ${x}`).toBeLessThan(-95);
      for (const x of [-49, 49]) expect(walk(w, p, [x, 96], [x, 0]).z, `foot at ${x}`).toBeGreaterThan(61);
    });
    it(`climbs both flights to the marble platform, by no other way, and keeps feet dry (room ${e}, ${n})`, () => {
      const { w, p } = at("taj-mahal");
      for (const s of [-1, 1]) {
        const up = walk(w, p, [19 * s, 49.4], [0, 49.4]);
        expect(up.y - p.y).toBeCloseTo(6, 1);
        const tomb = walk(w, p, [up.x, up.z], [0, 0]);
        expect(Math.hypot(tomb.x, tomb.z)).toBeGreaterThan(28);
        expect(walk(w, p, [30 * s, 60], [30 * s, 20]).z, "the platform wall").toBeGreaterThan(47);
        expect(walk(w, p, [5 * s, 120], [-9 * s, 120]).x * s, "the pool").toBeGreaterThan(2.6);
      }
    });
    it(`leaves the square open and the fortress shut (room ${e}, ${n})`, () => {
      const { w, p } = at("moscow-kremlin-red-square");
      expect(walk(w, p, [0, 60], [0, 0]).z, "the gate").toBeGreaterThan(16.9);
      for (const x of [20, 49.8, 50.2, 90, 140, 240]) expect(walk(w, p, [x, 22], [x, -30]).z, `the wall at ${x}`).toBeGreaterThan(-6);
      expect(walk(w, p, [-20, 45], [-80.7, 70.3]).x, "the cathedral").toBeGreaterThan(-70);
      expect(walk(w, p, [1, 90], [1, 108]).z, "the stone platform").toBeLessThan(102);
      const far = walk(w, p, [20, 80], [280, 80]);
      expect(far.x).toBeCloseTo(280, 0);
      expect(far.y - p.y).toBeGreaterThan(4);
    });
    it(`opens the arena by its two gates and nowhere else, and keeps everyone out of the tunnels (room ${e}, ${n})`, () => {
      const { w, p } = at("colosseum-valley");
      const west = walk(w, p, [0, 120], [0, 0]);
      expect(west.z, "west gate, then the rail").toBeGreaterThan(38);
      expect(west.z).toBeLessThan(41.5);
      const round = [[22.4, 0], [16, -28], [0, -30]].reduce<XZ>((from, to) => { const q = walk(w, p, from, to as unknown as XZ); return [q.x, q.z]; }, [15.9, 28.1]);
      expect(Math.hypot(round[0], round[1] + 30), "round the edge and onto the stage").toBeLessThan(0.6);
      expect(walk(w, p, [0, -30], [0, 10]).z, "the rail across the stage").toBeLessThan(-19.8);
      expect(walk(w, p, [0, -120], [0, -30]).z, "east gate").toBeGreaterThan(-31);
      for (let a = 0; a < 360; a += 15) {
        if (a % 180 === 90) continue;
        const r = (a * Math.PI) / 180;
        const end = walk(w, p, [Math.cos(r) * 100, Math.sin(r) * 116], [0, 0]);
        expect((end.x / 69) ** 2 + (end.z / 85) ** 2, `the wall at ${a}`).toBeGreaterThan(1);
      }
      expect(walk(w, p, [82, 113.6], [101, 113.6]).x, "the triumphal arch").toBeCloseTo(101, 0);
    });
    it(`keeps hillside from breaking through the torii paving, and the roof known (room ${e}, ${n})`, () => {
      const r = byId("senbon-torii");
      const origin = originBy(r, e, n);
      const p = new Placed(r, origin);
      const w = flatWorld(origin, r, (x, z) => 9 * Math.sin(x / 23) + 7 * Math.cos(z / 19));
      for (const part of r.parts) {
        if (part.shape !== "path") continue;
        const line = smooth(part.line);
        for (let i = 1; i + 1 < line.length; i++) for (const side of [-0.9, 0, 0.9]) {
          const [a, b] = [line[i - 1], line[i + 1]];
          const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
          const at = p.world(line[i][0] - ((b[2] - a[2]) / l) * part.half * side, line[i][2] + ((b[0] - a[0]) / l) * part.half * side);
          expect(Math.abs(w.height(...at) - line[i][1] - p.y), `${line[i]}`).toBeLessThan(0.03);
        }
      }
      for (const g of r.parts) if (g.shape === "gates" && g.closed) for (const q of smooth(g.line).slice(1, -1)) {
        const lid = w.coverAt(...p.world(q[0], q[2]));
        expect(lid! - q[1] - p.y).toBeGreaterThan(1.9);
        expect(lid! - q[1] - p.y).toBeLessThan(2.2);
      }
      expect(w.coverAt(...p.world(0, 0))).toBeNull();
    });
    it(`holds the canyon rail all the way round, and leaves a way past the end of it (room ${e}, ${n})`, () => {
      const { w, p } = at("mather-point");
      expect(walk(w, p, [-40, 14], [-45.8, 10]).x).toBeCloseTo(-45.8, 0);
      expect(walk(w, p, [-45.8, 10], [-46, -8]).z, "out onto the open rim").toBeLessThan(-7);
      for (let a = 220; a <= 370; a += 10) {
        const r = (a * Math.PI) / 180;
        const end = walk(w, p, [-16, 4], [-16 + Math.cos(r) * 90, 4 + Math.sin(r) * 90]);
        expect(end.z, `heading ${a}`).toBeGreaterThan(-9.5);
        expect(end.x, `heading ${a}`).toBeLessThan(2.2);
      }
    });
  }
});

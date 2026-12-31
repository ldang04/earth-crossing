import { span } from "@somewhere/shared";
import type { ChunkPayload, CollisionPayload, SurfaceBuffers, WorldOrigin } from "@somewhere/shared";
import { buildBuilding } from "./architecture.ts";
import { buildBoundaries } from "./boundaries.ts";
import { tally } from "./evidence.ts";
import { collectChunk, toColliders, toRoadSamples, type ChunkContext } from "./context.ts";
import { planFurniture } from "./furniture.ts";
import { buildStreets, buildWater } from "./streets.ts";
import { KIND, PlacementAccum, SurfaceAccum, hexToRgb } from "./surface.ts";

/** Bump whenever a change would move geometry or colliders. Rooms refuse to mix versions. */
export const GENERATOR_VERSION = 22;

function collisionOf(ctx: ChunkContext, circles: Float32Array): CollisionPayload {
  const doors: number[] = [];
  for (const b of ctx.buildings) {
    const door = b.owned && b.minHeight < 2.2 ? ctx.frontOf(b).door : null;
    if (door) doors.push(door.x, door.z);
  }
  const authored = ctx.site?.solids();
  return {
    cx: ctx.cx,
    cz: ctx.cz,
    heights: ctx.ground.inner(),
    waterHeights: ctx.bridges.length > 0 ? ctx.ground.innerWater() : null,
    buildings: [...toColliders(ctx), ...(authored?.colliders ?? [])],
    waters: ctx.waterColliders,
    circles: authored?.circles.length ? new Float32Array([...circles, ...authored.circles]) : circles,
    decks: new Float32Array(authored?.decks ?? []),
    covers: authored?.covers.length ? new Float32Array(authored.covers) : undefined,
    beds: authored?.beds.length ? new Float32Array(authored.beds) : undefined,
    maxSlope: ctx.site?.landscape?.maxSlope ?? 0,
    doors: new Float32Array(doors),
    bridges: ctx.bridges,
    roads: toRoadSamples(ctx),
  };
}

/** Collision only: what the room server needs to referee movement. */
export async function buildCollision(cx: number, cz: number, origin: WorldOrigin): Promise<CollisionPayload> {
  const ctx = await collectChunk(cx, cz, origin);
  return collisionOf(ctx, planFurniture(ctx, null).circles);
}

export async function buildChunk(cx: number, cz: number, origin: WorldOrigin): Promise<ChunkPayload> {
  const ctx = await collectChunk(cx, cz, origin);
  const { minX, minZ } = ctx.bounds;
  const buildingMesh = new SurfaceAccum(minX, minZ);
  const roadMesh = new SurfaceAccum(minX, minZ);
  const waterMesh = new SurfaceAccum(minX, minZ);
  const place = new PlacementAccum(minX, minZ);

  let buildingCount = 0;
  for (const b of ctx.buildings) {
    if (!b.owned) continue;
    buildBuilding(ctx, b, buildingMesh, place);
    buildingCount++;
  }
  buildBoundaries(ctx.boundaries, (x, z) => ctx.ground.at(x, z), ctx.region, buildingMesh);
  ctx.site?.build(buildingMesh, place, waterMesh);
  const roadCount = buildStreets(ctx, roadMesh);
  const waterCount = buildWater(ctx, waterMesh, roadMesh);
  const { circles, wires } = planFurniture(ctx, place);

  const wire = hexToRgb("#3B3633");
  for (const [a, b] of wires) {
    const dist = span(b[0] - a[0], b[2] - a[2]);
    for (const [height, off] of [[5.55, -0.5], [5.55, 0.5], [5.15, 0], [4.85, 0.12]]) {
      const steps = 7;
      const at = (t: number) => ({
        x: a[0] + (b[0] - a[0]) * t + a[3] * off,
        y: a[1] + (b[1] - a[1]) * t + height - Math.sin(Math.PI * t) * dist * 0.03 * (1 + Math.abs(off)),
        z: a[2] + (b[2] - a[2]) * t + a[4] * off,
      });
      for (let i = 0; i < steps; i++) buildingMesh.tube(at(i / steps), at((i + 1) / steps), 0.022, wire, KIND.trim, 0, 0, 3);
    }
  }

  return {
    ...collisionOf(ctx, circles),
    groundNormals: ctx.ground.innerNormals(),
    groundTex: ctx.groundTex,
    buildingMesh: buildingMesh.toBuffers(),
    roadMesh: roadMesh.toBuffers(),
    waterMesh: waterMesh.toBuffers(),
    placements: place.toBuffers(),
    streets: ctx.streets,
    regionId: ctx.region.id,
    buildingCount,
    landmarks: ctx.site?.placed.map((p) => `${p.record.id}@${p.record.version}`) ?? [],
    still: ctx.site?.still(),
    evidence: evidenceOf(ctx),
    supplement: ctx.supplement,
    roadCount,
    waterCount,
  };
}

export function transferListFor(p: ChunkPayload): Transferable[] {
  const out = new Set<ArrayBufferLike>();
  const mesh = (m: SurfaceBuffers) => [m.positions, m.normals, m.colors, m.uv, m.kinds, m.bid, m.indices].forEach((a) => out.add(a.buffer));
  mesh(p.buildingMesh);
  mesh(p.roadMesh);
  mesh(p.waterMesh);
  for (const a of [p.heights, p.groundNormals, p.groundTex, p.circles, p.decks, p.doors, p.bridges]) out.add(a.buffer);
  if (p.covers) out.add(p.covers.buffer);
  if (p.beds) out.add(p.beds.buffer);
  if (p.waterHeights) out.add(p.waterHeights.buffer);
  for (const pl of Object.values(p.placements)) {
    out.add(pl.data.buffer);
    out.add(pl.cells.buffer);
  }
  return [...out] as Transferable[];
}

/** How each drawn attribute is known, per building, plus metres of boundary and gates by evidence. */
function evidenceOf(ctx: ChunkContext): Record<string, Record<string, number>> {
  const out = tally(ctx.buildings.filter((b) => b.owned).map((b) => b.record)) as Record<string, Record<string, number>>;
  const roof: Record<string, number> = {};
  for (const b of ctx.buildings) if (b.owned) roof[b.design.roof.recorded ? "observed" : "default"] = (roof[b.design.roof.recorded ? "observed" : "default"] ?? 0) + 1;
  out.roofForm = roof;
  const metres: Record<string, number> = {};
  for (const p of ctx.boundaries.pieces) if (p.owned) metres[p.heightBasis] = Math.round((metres[p.heightBasis] ?? 0) + span(p.b.x - p.a.x, p.b.z - p.a.z));
  out.boundaryMetres = metres;
  const gates: Record<string, number> = {};
  for (const g of ctx.boundaries.gates) if (g.owned) gates[g.why] = (gates[g.why] ?? 0) + 1;
  out.gates = gates;
  const from: Record<string, number> = {};
  for (const b of ctx.buildings) {
    if (!b.owned || !b.record.height) continue;
    const h = b.record.height;
    const key = h.note ? "floors over estimate" : h.basis === "observed" ? "measured" : /^floor count/.test(h.source) ? "floor count" : h.basis === "estimated" ? h.source : h.basis;
    from[key] = (from[key] ?? 0) + 1;
  }
  out.heightFrom = from;
  return out;
}

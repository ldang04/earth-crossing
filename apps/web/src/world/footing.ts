import { CHUNK_SIZE, GROUND_TEX, chunkCoord, chunkKey, type ChunkPayload, type CollisionWorld } from "@somewhere/shared";
import type { Footing } from "../ui/sound.ts";

/** Roads come as a dot every nine metres or so. This far along from one, and this far to its side, is still the road. */
const ALONG = 5;
const BESIDE = 2.4;
/** Paint stronger than this, of 255, is what the terrain shows. */
const DRAWN = 120;

/** What is under a foot here: raised levels, bridges and roads first, then whatever the ground is painted as. */
export function footing(x: number, z: number, { chunks, collision }: { chunks: ReadonlyMap<string, ChunkPayload>; collision: CollisionWorld }): Footing {
  const [cx, cz] = [chunkCoord(x), chunkCoord(z)];
  const chunk = chunks.get(chunkKey(cx, cz));
  if (!chunk) return "stone";
  if (collision.deckAt(x, z) !== null) return collision.bedAt(x, z) ? "grass" : "stone";
  if (collision.onBridge(x, z)) return "stone";
  for (const r of chunk.roads) {
    const [dx, dz] = [x - r.x, z - r.z];
    if (Math.abs(dx * r.dx + dz * r.dz) < ALONG && Math.abs(dx * r.dz - dz * r.dx) < BESIDE) return "stone";
  }
  const at = (v: number, c: number) => Math.max(0, Math.min(GROUND_TEX - 1, Math.round(((v - c * CHUNK_SIZE) / CHUNK_SIZE) * (GROUND_TEX - 1))));
  const i = (at(z, cz) * GROUND_TEX + at(x, cx)) * 4;
  const [lawn, wood, sand, paved] = chunk.groundTex.subarray(i, i + 4);
  // In the order the terrain is drawn, so the ear agrees with the eye.
  if (wood > DRAWN || lawn > DRAWN) return "grass";
  if (sand > DRAWN) return "sand";
  if (paved > DRAWN) return "stone";
  if (collision.slope(x, z) > 0.9) return "stone";
  // Unpainted country is meadow, except among cliffs, where it is dust and grit.
  return chunk.maxSlope > 0 ? "sand" : "grass";
}

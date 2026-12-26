import type { CollisionWorld } from "./collisionWorld.ts";
import { PLAYER_RADIUS, span } from "./geo.ts";
import type { RoadSample } from "./types.ts";

export type SpawnResult = {
  x: number;
  z: number;
  /** Heading along the street. */
  yaw: number;
  snapped: boolean;
  reason: "ok" | "snapped" | "water" | "blocked";
};

/** Prefer the nearest walkable street, so an address inside a building starts at its door. */
export function findSpawn(world: CollisionWorld, roads: RoadSample[]): SpawnResult {
  const blocked = (x: number, z: number) => world.blocked(x, z, PLAYER_RADIUS + 0.35);
  let best: RoadSample | null = null;
  let bestScore = Infinity;
  for (const road of roads) {
    const d = span(road.x, road.z);
    if (d > 420 || d * 0.6 > bestScore) continue;
    const score = d / Math.max(0.25, road.walk);
    if (score < bestScore && !blocked(road.x, road.z)) {
      best = road;
      bestScore = score;
    }
  }
  if (best) {
    const d = span(best.x, best.z);
    return { x: best.x, z: best.z, yaw: Math.atan2(best.dx, best.dz), snapped: d > 25, reason: d > 25 ? "snapped" : "ok" };
  }
  if (world.inWater(0, 0)) return { x: 0, z: 0, yaw: 0, snapped: false, reason: "water" };
  for (let radius = 0; radius <= 120; radius += 4) {
    for (let i = 0; i < 16; i++) {
      const x = Math.cos((i / 16) * Math.PI * 2) * radius;
      const z = Math.sin((i / 16) * Math.PI * 2) * radius;
      if (!blocked(x, z)) return { x, z, yaw: 0, snapped: radius > 0, reason: radius > 0 ? "snapped" : "ok" };
    }
  }
  return { x: 0, z: 0, yaw: 0, snapped: false, reason: "blocked" };
}

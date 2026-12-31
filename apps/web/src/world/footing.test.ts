import { describe, expect, it } from "vitest";
import { CollisionWorld, GROUND_SEGS, GROUND_TEX, type ChunkPayload } from "@somewhere/shared";
import { footing } from "./footing.ts";

type Paint = [lawn: number, wood: number, sand: number, paved: number];
/** One flat chunk painted a single way. */
function place(paint: Paint, more: Partial<ChunkPayload> = {}) {
  const empty = new Float32Array(0);
  const groundTex = new Uint8Array(GROUND_TEX * GROUND_TEX * 4);
  for (let i = 0; i < groundTex.length; i++) groundTex[i] = paint[i % 4];
  const chunk = {
    cx: 0, cz: 0, heights: new Float32Array((GROUND_SEGS + 1) ** 2), waterHeights: null, buildings: [], waters: [],
    circles: empty, decks: empty, maxSlope: 0, doors: empty, bridges: empty, roads: [], groundTex, ...more,
  } as unknown as ChunkPayload;
  const collision = new CollisionWorld();
  collision.add(chunk);
  return { chunks: new Map([["0,0", chunk]]), collision };
}

describe("what is under a foot", () => {
  it("is what the terrain shows there", () => {
    expect(footing(500, 500, place([255, 0, 0, 0]))).toBe("grass");
    expect(footing(500, 500, place([0, 255, 0, 0]))).toBe("grass");
    expect(footing(500, 500, place([0, 0, 255, 0]))).toBe("sand");
    expect(footing(500, 500, place([0, 0, 0, 255]))).toBe("stone");
    expect(footing(500, 500, place([200, 0, 0, 255])), "lawn is drawn over paving").toBe("grass");
    expect(footing(500, 500, place([0, 0, 0, 0])), "meadow").toBe("grass");
    expect(footing(500, 500, place([0, 0, 0, 0], { maxSlope: 1.2 })), "canyon dust").toBe("sand");
  });
  it("is the road where one crosses a field", () => {
    const w = place([255, 0, 0, 0], { roads: [{ x: 500, z: 500, dx: 1, dz: 0, walk: 1 }] });
    expect(footing(503, 501, w)).toBe("stone");
    expect(footing(503, 504, w)).toBe("grass");
  });
  it("is a terrace over a lawn, except where the terrace has a lawn of its own", () => {
    const w = place([255, 0, 0, 0], { decks: new Float32Array([500, 480, 500, 520, 20, 3, 3]), beds: new Float32Array([490, 490, 490, 510, 4, 3, 3]) });
    expect(footing(505, 500, w)).toBe("stone");
    expect(footing(490, 500, w)).toBe("grass");
    expect(footing(530, 500, w), "past the edge").toBe("grass");
    const buried = place([255, 0, 0, 0], { decks: new Float32Array([500, 480, 500, 520, 20, 6, 6]), beds: new Float32Array([490, 490, 490, 510, 4, 3, 3]) });
    expect(footing(490, 500, buried), "a bed under a higher level").toBe("stone");
  });
});

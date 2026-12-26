import { describe, expect, it } from "vitest";
import { CHUNK_SIZE, createOrigin } from "@somewhere/shared";
import { buildChunk, buildCollision } from "./chunkBuild.ts";
import { sampleElevation } from "./dem.ts";

const at = async (lat: number, lon: number) => {
  const o = createOrigin(lat, lon, "test");
  o.elevation0 = await sampleElevation(lat, lon);
  return o;
};

describe("live miniature chunk", () => {
  it("keeps every building of a merged tile feature", async () => {
    // One OpenMapTiles feature can hold a whole town. Reading only its first ring once lost 99% of it.
    const chunk = await buildChunk(0, 0, await at(46.5369, 12.1357));
    expect(chunk.buildingCount).toBeGreaterThan(100);
  }, 60000);

  it("paves a square that is mapped as an area", async () => {
    // Praça do Comércio once came out as a lawn.
    const chunk = await buildChunk(0, 0, await at(38.7077, -9.1365));
    const side = Math.sqrt(chunk.groundTex.length / 4);
    const i = (Math.round((side * 20) / CHUNK_SIZE) * side + Math.round((side * 20) / CHUNK_SIZE)) * 4;
    expect(chunk.groundTex[i]).toBe(0);
    expect(chunk.groundTex[i + 3]).toBe(255);
  }, 60000);

  it("is deterministic, and the server's colliders match the client's", async () => {
    const origin = await at(35.6595, 139.7005);
    const a = await buildChunk(0, -1, origin);
    const b = await buildChunk(0, -1, origin);
    const c = await buildCollision(0, -1, origin);
    const renamed = await buildChunk(0, -1, { ...origin, label: "Somewhere else entirely" });
    expect(renamed.buildingMesh.positions).toEqual(a.buildingMesh.positions);
    expect(renamed.buildingMesh.colors).toEqual(a.buildingMesh.colors);
    expect(b.buildingMesh.positions).toEqual(a.buildingMesh.positions);
    expect(b.placements).toEqual(a.placements);
    expect(c.circles).toEqual(a.circles);
    expect(c.buildings).toEqual(a.buildings);
    expect(c.heights).toEqual(a.heights);
    expect(a.buildingMesh.positions.every(Number.isFinite)).toBe(true);
    // Nothing solid stands on a doorstep.
    expect(c.doors.length).toBeGreaterThan(20);
    let closest = Infinity;
    for (let d = 0; d < c.doors.length; d += 2) {
      for (let k = 0; k < c.circles.length; k += 3) closest = Math.min(closest, Math.hypot(c.circles[k] - c.doors[d], c.circles[k + 1] - c.doors[d + 1]));
    }
    expect(closest).toBeGreaterThan(1.2);
  }, 60000);
});

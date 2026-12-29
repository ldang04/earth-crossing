import { mkdir, rm, writeFile } from "node:fs/promises";
import type http from "node:http";
import { gzipSync } from "node:zlib";
import { afterAll, describe, expect, it, vi } from "vitest";
import { PATIENCE, admit, closeWorld, serveFootprints, type Release } from "./footprints.ts";
import { ENRICH_ROOT } from "./enrich/store.ts";
import { currentStudy } from "./enrich/study.ts";

const version = `test-${process.pid}`;
const dir = `${ENRICH_ROOT}/${version}/heights`;
const release = { id: "test" } as Release;

async function status(ticket: string, x: number, y: number) {
  let code = 0;
  const res = { writeHead: (c: number) => ((code = c), { end: () => {} }) } as unknown as http.ServerResponse;
  await serveFootprints(`/api/footprints/${ticket}/heights/${x}/${y}`, res);
  return code;
}

describe("pinned enrichment", () => {
  afterAll(() => rm(`${ENRICH_ROOT}/${version}`, { recursive: true, force: true }));

  it("gives every visit to a room the same answer for a tile, whatever happens to the files", async () => {
    await mkdir(dir, { recursive: true });
    await writeFile(`${dir}/10-20.json.gz`, gzipSync(JSON.stringify({ v: 1, items: [] })));
    const room = admit(release, version);
    expect(await status(room, 10, 20)).toBe(200);
    expect(await status(room, 11, 20)).toBe(204);

    await writeFile(`${dir}/11-20.json.gz`, gzipSync(JSON.stringify({ v: 1, items: [] })));
    await rm(`${dir}/10-20.json.gz`);
    expect(await status(room, 10, 20)).toBe(200);
    expect(await status(room, 11, 20)).toBe(204);

    const later = admit(release, version);
    expect(await status(later, 10, 20)).toBe(204);
    expect(await status(later, 11, 20)).toBe(200);
    closeWorld(room);
    closeWorld(later);
  });

  it("serves nothing to a room that opened without enrichment", async () => {
    const room = admit(release, null);
    expect(await status(room, 11, 20)).toBe(204);
    closeWorld(room);
  });
});

describe("a slow source", () => {
  // The Quito fault: two boundary tiles arrived after six seconds, and the room lost its mapped trees and lamps for good.
  const boundaries = async (ticket: string, x: number) => {
    let code = 0;
    const res = { writeHead: (c: number) => ((code = c), { end: () => {} }) } as unknown as http.ServerResponse;
    await serveFootprints(`/api/footprints/${ticket}/boundaries/${x}/20`, res);
    return code;
  };
  const slow = (ms: number, id: string) => ({ id, base: { tile: () => new Promise((ok) => setTimeout(() => ok(null), ms)) } }) as unknown as Release;
  const ids = [`slow-${process.pid}`, `down-${process.pid}`];
  afterAll(() => Promise.all(ids.map((id) => rm(new URL(`../.cache/footprints/${id}-v3`, import.meta.url), { recursive: true, force: true }))));

  it("is waited for, and everyone gets the tile", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const room = admit(slow(9000, ids[0]), null);
    const [first, friend] = [boundaries(room, 40), boundaries(room, 40)];
    await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(1));
    await vi.advanceTimersByTimeAsync(9000);
    vi.useRealTimers();
    expect(await Promise.all([first, friend])).toEqual([200, 200]);
    closeWorld(room);
  });

  it("that never answers is ruled out once, for everyone, for the whole visit", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const room = admit(slow(PATIENCE * 4, ids[1]), null);
    const first = boundaries(room, 44);
    await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(1));
    await vi.advanceTimersByTimeAsync(PATIENCE);
    vi.useRealTimers();
    expect(await first).toBe(204);
    expect(await boundaries(room, 44)).toBe(204);
    closeWorld(room);
  });
});

describe("studies", () => {
  it("never reach a production room", () => {
    expect(currentStudy({ SOMEWHERE_STUDY: "hide=roofShape" })).toBe("hide=roofShape");
    expect(currentStudy({ SOMEWHERE_STUDY: "hide=roofShape", NODE_ENV: "production" })).toBeNull();
    expect(currentStudy({})).toBeNull();
  });
});

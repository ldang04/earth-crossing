import { mkdir, rm, writeFile } from "node:fs/promises";
import type http from "node:http";
import { gzipSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { admit, closeWorld, serveFootprints, type Release } from "./footprints.ts";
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

describe("studies", () => {
  it("never reach a production room", () => {
    expect(currentStudy({ SOMEWHERE_STUDY: "hide=roofShape" })).toBe("hide=roofShape");
    expect(currentStudy({ SOMEWHERE_STUDY: "hide=roofShape", NODE_ENV: "production" })).toBeNull();
    expect(currentStudy({})).toBeNull();
  });
});

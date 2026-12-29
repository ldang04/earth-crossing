import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type http from "node:http";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { packBoundaries, packFootprints, tilesForBounds } from "@somewhere/scenes";
import { TILE_ZOOM, createOrigin } from "@somewhere/shared";
import { availableEnrich, heightsTile } from "./enrich/store.ts";
import { currentStudy, studyRecords } from "./enrich/study.ts";

const CATALOG = "https://stac.overturemaps.org/catalog.json";
const STORE = "https://overturemaps-extras-us-west-2.s3.amazonaws.com/tiles";
const CACHE = fileURLToPath(new URL("../.cache/footprints", import.meta.url));
/**
 * How long a room waits for a tile nobody has fetched before. Past this the room goes on without it for good, which
 * redraws whole streets: mapped trees and lamps vanish and invented ones take their place. So it is set well beyond a
 * slow answer (three tries of a stalled read), and only a source that is really down ever reaches it.
 */
export const PATIENCE = 25_000;
const MAX_TILES = 600;
/** Bump a layer's number when its packed format changes. */
const PACK: Record<Layer, number> = { buildings: 2, boundaries: 3 };
/** Overture keeps walls and fences in a theme whose tiles stop one zoom short of the buildings. */
const BASE_ZOOM = 13;
type Layer = "buildings" | "boundaries";
type Served = Layer | "heights";

async function read(url: string, from?: number, length?: number): Promise<Buffer> {
  const range = from === undefined ? undefined : { Range: `bytes=${from}-${from + length! - 1}` };
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: range, signal: AbortSignal.timeout(12000) });
      if (res.status === (range ? 206 : 200)) return Buffer.from(await res.arrayBuffer());
      throw new Error(`Overture returned ${res.status}`);
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((ok) => setTimeout(ok, 300 * attempt));
    }
  }
}

type Entry = { id: number; run: number; len: number; off: number };

function directory(packed: Buffer): Entry[] {
  const b = gunzipSync(packed);
  let p = 0;
  const varint = () => {
    let value = 0;
    let scale = 1;
    let byte: number;
    do {
      byte = b[p++];
      value += (byte & 127) * scale;
      scale *= 128;
    } while (byte & 128);
    return value;
  };
  const out: Entry[] = Array.from({ length: varint() }, () => ({ id: 0, run: 0, len: 0, off: 0 }));
  let id = 0;
  for (const e of out) e.id = id += varint();
  for (const e of out) e.run = varint();
  for (const e of out) e.len = varint();
  out.forEach((e, i) => {
    const off = varint();
    e.off = off === 0 && i ? out[i - 1].off + out[i - 1].len : off - 1;
  });
  return out;
}

/** Position along the Hilbert curve, which is how the archive orders its tiles. */
function tileId(z: number, x: number, y: number): number {
  let id = (4 ** z - 1) / 3;
  for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = x & s ? 1 : 0;
    const ry = y & s ? 1 : 0;
    id += s * s * ((3 * rx) ^ ry);
    if (ry) continue;
    if (rx) {
      x = s - 1 - (x & (s - 1));
      y = s - 1 - (y & (s - 1));
    }
    [x, y] = [y, x];
  }
  return id;
}

/** Reads single tiles out of one remote PMTiles archive. */
class Archive {
  private leaves = new Map<number, Entry[]>();
  private constructor(private url: string, private root: Entry[], private leafAt: number, private dataAt: number) {}
  /** A release never changes, so its header and root directory are kept on disk and a restart opens it offline. */
  static async open(release: string, theme: string) {
    const url = `${STORE}/${release}/${theme}.pmtiles`;
    const saved = `${CACHE}/${release}-archives/${theme}.bin`;
    let head = await readFile(saved).catch(() => null);
    if (!head) {
      const h = await read(url, 0, 127);
      head = Buffer.concat([h, await read(url, Number(h.readBigUInt64LE(8)), Number(h.readBigUInt64LE(16)))]);
      await keep(saved, head);
    }
    const at = (o: number) => Number(head.readBigUInt64LE(o));
    if (head.toString("latin1", 0, 7) !== "PMTiles" || head[97] !== 2 || head[98] !== 2) throw new Error("Unexpected Overture archive");
    return new Archive(url, directory(head.subarray(127)), at(40), at(56));
  }
  /** Null means the archive has nothing there, which is an answer and not a failure. */
  async tile(z: number, x: number, y: number): Promise<Uint8Array | null> {
    const id = tileId(z, x, y);
    let entries = this.root;
    for (let depth = 0; depth < 4; depth++) {
      let hit: Entry | null = null;
      for (const e of entries) {
        if (e.id > id) break;
        hit = e;
      }
      if (!hit) return null;
      if (hit.run) return id < hit.id + hit.run ? gunzipSync(await read(this.url, this.dataAt + hit.off, hit.len)) : null;
      let leaf = this.leaves.get(hit.off);
      if (!leaf) {
        leaf = directory(await read(this.url, this.leafAt + hit.off, hit.len));
        this.leaves.set(hit.off, leaf);
        if (this.leaves.size > 60) this.leaves.delete(this.leaves.keys().next().value!);
      }
      entries = leaf;
    }
    return null;
  }
}

async function keep(file: string, bytes: Buffer) {
  await mkdir(dirname(file), { recursive: true });
  const draft = `${file}.${randomBytes(4).toString("hex")}`;
  await writeFile(draft, bytes);
  await rename(draft, file);
}

export type Release = { id: string; buildings: Archive; base: Archive };
const RECORD = `${CACHE}/release.json`;
const DAY = 86_400_000;
let release: Promise<Release> | null = null;
let checked = 0;

async function openRelease(id: string): Promise<Release> {
  const [buildings, base] = await Promise.all([Archive.open(id, "buildings"), Archive.open(id, "base")]);
  return { id, buildings, base };
}

async function latest(prior: Promise<Release> | null): Promise<Release> {
  const id = String((JSON.parse((await read(CATALOG)).toString()) as { latest?: string }).latest);
  if (!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(id)) throw new Error("No Overture release");
  const had = await prior?.catch(() => null);
  if (had?.id === id) return had;
  const fresh = await openRelease(id);
  await keep(RECORD, Buffer.from(JSON.stringify({ id })));
  return fresh;
}

/**
 * Overture keeps only its two newest releases online, so the catalog is checked each day. Rooms meanwhile use the
 * release last seen, from disk, so no arrival waits on the catalog.
 */
function current(): Promise<Release> {
  if (release && Date.now() - checked < DAY) return release;
  checked = Date.now();
  const next = latest(release);
  const now = release ?? readFile(RECORD, "utf8").then((b) => openRelease(String(JSON.parse(b).id))).catch(() => next);
  release = now;
  next.then(
    (r) => void (release === now && (release = Promise.resolve(r))),
    () => void (checked = Date.now() - DAY + 60_000),
  );
  now.catch(() => void (release === now && (release = null)));
  return now;
}

/** Opening the release takes longer than a room waits, so the server starts on it as soon as it is up. */
export function warmFootprints() {
  current().catch(() => console.warn("Overture not reachable yet; rooms will retry"));
}

const inflight = new Map<string, Promise<Buffer>>();

async function pack(from: Release, layer: Layer, x: number, y: number) {
  if (layer === "buildings") return packFootprints(await from.buildings.tile(TILE_ZOOM, x, y));
  const scale = 2 ** (TILE_ZOOM - BASE_ZOOM);
  return packBoundaries(await parent(from, Math.floor(x / scale), Math.floor(y / scale)), scale, x % scale, y % scale);
}

/** Four neighbouring tiles share one parent, and arrive together. */
const parents = new Map<string, Promise<Uint8Array | null>>();
function parent(from: Release, x: number, y: number) {
  const key = `${from.id}/${x}/${y}`;
  let job = parents.get(key);
  if (!job) {
    parents.set(key, (job = from.base.tile(BASE_ZOOM, x, y)));
    job.catch(() => {}).finally(() => setTimeout(() => parents.delete(key), 20_000).unref());
  }
  return job;
}

function packed(from: Release, layer: Layer, x: number, y: number): Promise<Buffer> {
  const dir = `${CACHE}/${from.id}-v${PACK[layer]}/${layer}`;
  const file = `${dir}/${x}-${y}.json.gz`;
  let job = inflight.get(file);
  if (!job) {
    job = readFile(file).catch(async () => {
      const bytes = gzipSync(JSON.stringify(await pack(from, layer, x, y)));
      await keep(file, bytes);
      return bytes;
    });
    inflight.set(file, job);
    job.catch(() => {}).finally(() => inflight.delete(file));
  }
  return job;
}

/** The raw base theme tile of the current release that holds this building tile, for offline tools. */
export async function currentBaseTile(x: number, y: number): Promise<Uint8Array | null> {
  const scale = 2 ** (TILE_ZOOM - BASE_ZOOM);
  return parent(await current(), Math.floor(x / scale), Math.floor(y / scale));
}

/** One packed tile of the current release, for offline tools that must see exactly what rooms see. */
export async function currentTile(layer: Layer, x: number, y: number): Promise<{ release: string; bytes: Buffer }> {
  const from = await current();
  return { release: from.id, bytes: await packed(from, layer, x, y) };
}

type World = { release: Release; enrich: string | null; study: string | null; records?: Promise<Buffer | null>; tiles: Map<string, Promise<Buffer | null>> };
const worlds = new Map<string, World>();
const within = <T>(job: Promise<T>, ms: number) => Promise.race([job, new Promise<never>((_, no) => setTimeout(() => no(new Error("slow")), ms).unref())]);

/** One verdict per tile and room. A tile that came too late stays out for the whole visit, for everybody. */
function verdict(world: World, layer: Served, x: number, y: number): Promise<Buffer | null> {
  const key = `${layer}/${x}/${y}`;
  let tile = world.tiles.get(key);
  if (!tile) {
    const job = layer === "heights" ? (world.enrich ? heightsTile(world.enrich, x, y) : Promise.resolve(null)) : packed(world.release, layer, x, y);
    tile = within(job, PATIENCE).catch((e: Error) => {
      console.warn(`DEGRADED ROOM: ${layer} missing for one tile (${e.message}); everyone in it goes on without`);
      return null;
    });
    world.tiles.set(key, tile);
  }
  return tile;
}

export function admit(release: Release, enrich: string | null, study: string | null = null): string {
  const ticket = randomBytes(12).toString("hex");
  worlds.set(ticket, { release, enrich, study, tiles: new Map() });
  return ticket;
}

/** The room's ticket for extra footprints, and the enrichment version it will use for as long as it lasts. */
export async function openWorld(lat: number, lon: number): Promise<{ footprints: string | null; enrich: string | null; study?: string }> {
  try {
    const release = await within(current(), 10_000);
    const enrich = await availableEnrich(release.id);
    const study = currentStudy();
    const ticket = admit(release, enrich, study);
    const world = worlds.get(ticket)!;
    const layers = enrich ? (["buildings", "boundaries", "heights"] as const) : (["buildings", "boundaries"] as const);
    for (const t of tilesForBounds(createOrigin(lat, lon, ""), -1130, 1130, -1130, 1130)) for (const layer of layers) void verdict(world, layer, t.x, t.y);
    return study ? { footprints: ticket, enrich, study } : { footprints: ticket, enrich };
  } catch {
    console.warn("extra footprints unavailable, using the basemap alone");
    return { footprints: null, enrich: null };
  }
}

export function closeWorld(ticket: string | null) {
  if (ticket) worlds.delete(ticket);
}

/** /api/footprints/<ticket>/<x>/<y>, and the same under /boundaries/ and /heights/. A study's records are at /study. */
export async function serveFootprints(path: string, res: http.ServerResponse) {
  const studied = /^\/api\/footprints\/([0-9a-f]{24})\/study$/.exec(path);
  if (studied) {
    const world = worlds.get(studied[1]);
    if (!world) return void res.writeHead(404).end();
    world.records ??= studyRecords(world.study);
    const bytes = await world.records.catch(() => null);
    if (bytes) res.writeHead(200, { "content-type": "application/json", "content-encoding": "gzip", "cache-control": "no-store" }).end(bytes);
    else res.writeHead(world.study?.includes("records=") ? 500 : 204).end();
    return;
  }
  const m = /^\/api\/footprints\/([0-9a-f]{24})(?:\/(boundaries|heights))?\/(\d{1,5})\/(\d{1,5})$/.exec(path);
  const world = m && worlds.get(m[1]);
  const layer = (m?.[2] ?? "buildings") as Served;
  const x = Number(m?.[3]);
  const y = Number(m?.[4]);
  if (!world || x >= 2 ** TILE_ZOOM || y >= 2 ** TILE_ZOOM || (world.tiles.size >= MAX_TILES * 3 && !world.tiles.has(`${layer}/${x}/${y}`))) {
    res.writeHead(404).end();
    return;
  }
  const bytes = await verdict(world, layer, x, y);
  if (bytes) res.writeHead(200, { "content-type": "application/json", "content-encoding": "gzip", "cache-control": "no-store" }).end(bytes);
  else res.writeHead(204).end();
}

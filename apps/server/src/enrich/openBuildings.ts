// Finds and opens the Open Buildings 2.5D Temporal rasters under an area. Manifests are cached on disk; rasters are
// read by byte range, or from a local copy of the same file when one exists.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { Raster, fileSource, httpSource } from "./geotiff.ts";
import { toUtm } from "./utm.ts";

export const DATASET = "Google Open Buildings 2.5D Temporal V1";
export const LICENCE = "CC BY 4.0";
const BUCKET = "https://storage.googleapis.com/open-buildings-temporal-data";
const LIST = "https://storage.googleapis.com/storage/v1/b/open-buildings-temporal-data/o";
const CACHE = fileURLToPath(new URL("../../.cache/enrich/open-buildings", import.meta.url));
/** Bands in the order the manifests declare them. */
export const BAND = { count: 0, height: 1, presence: 2 } as const;
export const NODATA = -99;

type Source = { uri: string; x0: number; y0: number; scale: number; width: number; height: number };
export type Coverage = { epsg: number; year: number; sources: Source[] };

async function cached(name: string, fetcher: () => Promise<Buffer>): Promise<Buffer> {
  const file = `${CACHE}/${name}`;
  try {
    return await readFile(file);
  } catch {
    const bytes = await fetcher();
    await mkdir(CACHE, { recursive: true });
    await writeFile(file, bytes);
    return bytes;
  }
}

const get = async (url: string) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};

async function manifestNames(): Promise<string[]> {
  const bytes = await cached("manifests.txt", async () => {
    const names: string[] = [];
    let token = "";
    do {
      const page = JSON.parse((await get(`${LIST}?prefix=v1/manifests/&fields=items(name),nextPageToken&maxResults=1000${token ? `&pageToken=${token}` : ""}`)).toString()) as { items?: Array<{ name: string }>; nextPageToken?: string };
      for (const i of page.items ?? []) names.push(i.name);
      token = page.nextPageToken ?? "";
    } while (token);
    return Buffer.from(names.join("\n"));
  });
  return bytes.toString().split("\n").filter(Boolean);
}

/** Every raster tile of one year in one UTM projection. */
export async function coverage(epsg: number, year: number): Promise<Coverage> {
  const wanted = (await manifestNames()).filter((n) => n.endsWith(`_EPSG_${epsg}_${year}_06_30.json`));
  const sources: Source[] = [];
  for (const name of wanted) {
    const m = JSON.parse((await cached(basename(name), () => get(`${BUCKET}/${name}`))).toString()) as {
      uriPrefix: string;
      tilesets: Array<{ crs: string; sources: Array<{ uris: string[]; affineTransform: { scaleX: number; translateX: number; translateY: number }; dimensions: { width: number; height: number } }> }>;
    };
    const prefix = m.uriPrefix.replace("gs://open-buildings-temporal-data/", "");
    for (const t of m.tilesets) {
      if (t.crs !== `EPSG:${epsg}`) continue;
      for (const s of t.sources) sources.push({ uri: prefix + s.uris[0], x0: s.affineTransform.translateX, y0: s.affineTransform.translateY, scale: s.affineTransform.scaleX, width: s.dimensions.width, height: s.dimensions.height });
    }
  }
  return { epsg, year, sources };
}

const rasters = new Map<string, Promise<Raster>>();
/** Local copies are found by file name in .cache/enrich/open-buildings/local. */
function openRaster(uri: string): Promise<Raster> {
  let job = rasters.get(uri);
  if (!job) {
    const local = `${CACHE}/local/${uri.replaceAll("/", "_")}`;
    job = Raster.open(existsSync(local) ? fileSource(local) : httpSource(`${BUCKET}/${uri}`));
    rasters.set(uri, job);
  }
  return job;
}

export type Pixels = { scale: number; col0: number; row0: number; cols: number; rows: number; x0: number; y0: number; height: Float32Array; presence: Float32Array };

/** The pixels of every band in a UTM box, read from whichever tiles it crosses. Missing pixels are NaN. */
export async function pixelsIn(cov: Coverage, minX: number, minY: number, maxX: number, maxY: number): Promise<Pixels | null> {
  const hits = cov.sources.filter((s) => s.x0 < maxX && s.x0 + s.width * s.scale > minX && s.y0 > minY && s.y0 - s.height * s.scale < maxY);
  if (!hits.length) return null;
  const scale = hits[0].scale;
  const x0 = Math.floor(minX / scale) * scale;
  const y0 = Math.ceil(maxY / scale) * scale;
  const cols = Math.ceil((maxX - x0) / scale);
  const rows = Math.ceil((y0 - minY) / scale);
  const height = new Float32Array(cols * rows).fill(NaN);
  const presence = new Float32Array(cols * rows).fill(NaN);
  for (const s of hits) {
    const raster = await openRaster(s.uri);
    const c0 = Math.round((x0 - s.x0) / scale);
    const r0 = Math.round((s.y0 - y0) / scale);
    const [h, p] = await Promise.all([raster.window(BAND.height, c0, r0, c0 + cols, r0 + rows), raster.window(BAND.presence, c0, r0, c0 + cols, r0 + rows)]);
    for (let i = 0; i < h.length; i++) {
      if (!(h[i] > NODATA) || !(p[i] > NODATA)) continue;
      height[i] = h[i];
      presence[i] = p[i];
    }
  }
  return { scale, col0: 0, row0: 0, cols, rows, x0, y0, height, presence };
}

export { toUtm };

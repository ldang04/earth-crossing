import { DEM_ZOOM, lonLatToTile, unproject, type WorldOrigin } from "@somewhere/shared";
import { fetchBytes } from "./fetchBytes.ts";
import { decodeTerrariumPng, type DemTile } from "./demDecode.ts";

const demCache = new Map<string, DemTile>();
const demInflight = new Map<string, Promise<DemTile>>();
const MAX_DEM_TILES = 24;

async function loadDemTile(tx: number, ty: number, zoom = DEM_ZOOM): Promise<DemTile> {
  const key = `${zoom}/${tx}/${ty}`;
  const cached = demCache.get(key);
  if (cached) return cached;
  const pending = demInflight.get(key);
  if (pending) return pending;
  const task = (async () => {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${tx}/${ty}.png`;
    const bytes = await fetchBytes(url);
    const tile = await decodeTerrariumPng(bytes);
    demCache.set(key, tile);
    while (demCache.size > MAX_DEM_TILES) {
      const oldest = demCache.keys().next().value;
      if (!oldest) break;
      demCache.delete(oldest);
    }
    return tile;
  })();
  demInflight.set(key, task);
  try {
    return await task;
  } finally {
    demInflight.delete(key);
  }
}

function sampleTile(tile: DemTile, u: number, v: number): number {
  const x = Math.max(0, Math.min(tile.width - 1.001, u * (tile.width - 1)));
  const y = Math.max(0, Math.min(tile.height - 1.001, v * (tile.height - 1)));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(tile.width - 1, x0 + 1);
  const y1 = Math.min(tile.height - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;
  const h00 = tile.elevations[y0 * tile.width + x0];
  const h10 = tile.elevations[y0 * tile.width + x1];
  const h01 = tile.elevations[y1 * tile.width + x0];
  const h11 = tile.elevations[y1 * tile.width + x1];
  return h00 * (1 - tx) * (1 - ty) + h10 * tx * (1 - ty) + h01 * (1 - tx) * ty + h11 * tx * ty;
}

export async function sampleElevation(lat: number, lon: number, zoom = DEM_ZOOM): Promise<number> {
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n;
  const latRad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const tx = Math.max(0, Math.min(n - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(n - 1, Math.floor(y)));
  const tile = await loadDemTile(tx, ty, zoom);
  return sampleTile(tile, x - tx, y - ty);
}

export async function sampleWorldHeight(origin: WorldOrigin, x: number, z: number): Promise<number> {
  const ll = unproject(origin, x, z);
  const elevation = await sampleElevation(ll.lat, ll.lon);
  return elevation - origin.elevation0;
}

export async function prefetchDemForBounds(
  origin: WorldOrigin,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): Promise<void> {
  const nw = unproject(origin, minX, minZ);
  const se = unproject(origin, maxX, maxZ);
  const a = lonLatToTile(nw.lon, nw.lat, DEM_ZOOM);
  const b = lonLatToTile(se.lon, se.lat, DEM_ZOOM);
  const jobs: Promise<DemTile>[] = [];
  for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) {
    for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++) {
      jobs.push(loadDemTile(x, y));
    }
  }
  await Promise.all(jobs);
}

export const FAR_SEGS = 200;
export const FAR_SIZE = 44000;

/** Coarse relief around a point, for the skyline beyond the streamed streets. */
export async function buildFarRelief(origin: WorldOrigin, cx: number, cz: number, size = FAR_SIZE, zoom = 10): Promise<Float32Array> {
  const n = FAR_SEGS + 1;
  const out = new Float32Array(n * n);
  const jobs: Promise<void>[] = [];
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const ll = unproject(origin, cx + (ix / FAR_SEGS - 0.5) * size, cz + (iz / FAR_SEGS - 0.5) * size);
      jobs.push(sampleElevation(ll.lat, ll.lon, zoom).then((h) => {
        out[iz * n + ix] = Math.max(0, h) - origin.elevation0;
      }));
    }
  }
  await Promise.all(jobs);
  return out;
}

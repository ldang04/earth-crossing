import type { WorldOrigin } from "./types.ts";

export const CHUNK_SIZE = 1000;
export const TILE_ZOOM = 14;
export const DEM_ZOOM = 13;
export const PLAYER_RADIUS = 0.36;
export const WALK_SPEED = 5;
export const JOG_SPEED = 9.5;

export function metersPerDegree(lat: number): { lat: number; lon: number } {
  const latRad = (lat * Math.PI) / 180;
  return {
    lat: 111132.92 - 559.82 * Math.cos(2 * latRad) + 1.175 * Math.cos(4 * latRad),
    lon: 111412.84 * Math.cos(latRad) - 93.5 * Math.cos(3 * latRad),
  };
}

export function createOrigin(lat: number, lon: number, label: string, elevation0 = 0): WorldOrigin {
  const m = metersPerDegree(lat);
  return {
    lat,
    lon,
    metersPerDegLat: m.lat,
    metersPerDegLon: m.lon,
    elevation0,
    label,
  };
}

export function project(origin: WorldOrigin, lat: number, lon: number): { x: number; z: number } {
  return {
    x: (lon - origin.lon) * origin.metersPerDegLon,
    z: -(lat - origin.lat) * origin.metersPerDegLat,
  };
}

export function unproject(origin: WorldOrigin, x: number, z: number): { lat: number; lon: number } {
  return {
    lat: origin.lat - z / origin.metersPerDegLat,
    lon: origin.lon + x / origin.metersPerDegLon,
  };
}

/**
 * Length of a vector. Math.hypot may round its last digit differently from one browser to the next, which is
 * enough to break a tie differently for two people in a room. Square roots are exact everywhere.
 */
export function span(x: number, z: number, y = 0): number {
  return Math.sqrt(x * x + z * z + y * y);
}

/** Settles a projected coordinate on a grid of about a millimetre, for the same reason. */
export function settle(metres: number): number {
  return Math.round(metres * 1024) / 1024;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lonLatToTile(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const clampedLat = clamp(lat, -85.0511, 85.0511);
  const latRad = (clampedLat * Math.PI) / 180;
  const x = Math.floor(((lon + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x: clamp(x, 0, n - 1), y: clamp(y, 0, n - 1) };
}

export function tilePointToLonLat(
  tx: number,
  ty: number,
  z: number,
  px: number,
  py: number,
  extent: number,
): { lat: number; lon: number } {
  const n = 2 ** z;
  const lon = ((tx + px / extent) / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + py / extent)) / n)));
  return { lat: (latRad * 180) / Math.PI, lon };
}

export function chunkCoord(value: number, size = CHUNK_SIZE): number {
  return Math.floor(value / size);
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function chunkBounds(cx: number, cz: number, size = CHUNK_SIZE) {
  return {
    minX: cx * size,
    maxX: (cx + 1) * size,
    minZ: cz * size,
    maxZ: (cz + 1) * size,
  };
}

export function parseCoordinateQuery(query: string): { lat: number; lon: number } | null {
  const match = query.trim().match(/^([-+]?\d+(?:\.\d+)?)\s*[,;\s]\s*([-+]?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -85 || lat > 85 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

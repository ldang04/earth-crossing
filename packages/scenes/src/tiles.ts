import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { TILE_ZOOM, lonLatToTile, tilePointToLonLat, project, type WorldOrigin, settle } from "@somewhere/shared";
import { fetchBytes } from "./fetchBytes.ts";
import { ATTRIBUTES, BASES, addFact, trust, type Attribute, type Attributes, type Facts } from "./evidence.ts";
import { orderOf, type BoundaryTile, type FootprintTile, type HeightsTile } from "./footprintTile.ts";

const DEFAULT_TEMPLATE = "https://tiles.openfreemap.org/planet/20261220_080001_pt/{z}/{x}/{y}.pbf";

export type LocalPoint = { x: number; z: number };
export type LocalRing = LocalPoint[];

/** Vertex flag bits: the point lies on or past a tile edge, so edges sharing a bit are clip artefacts. */
export type TilePoint = LocalPoint & { edge?: number };

export type Polygon = { outer: TilePoint[]; holes: TilePoint[][] };

export type OsmFeature = {
  layer: string;
  properties: Record<string, string | number | boolean>;
  /** One OpenMapTiles feature often carries hundreds of separate buildings. */
  polygons: Polygon[];
  lines: LocalRing[];
  points: LocalPoint[];
};

function tileRingArea(ring: Array<{ x: number; y: number }>): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += (ring[j].x - ring[i].x) * (ring[i].y + ring[j].y);
  return area / 2;
}

let resolvedTemplate: string | null = null;

/** A room pins one map snapshot so nobody wanders into a different edition of OpenStreetMap. */
export function pinTileTemplate(template: string) {
  resolvedTemplate = template;
}

let footprintBase: string | null = null;
let enrichPinned: string | null = null;
let studyPinned: Study | null = null;

/** Recorded fields a study hides, and whether it adds reference records. */
export type Study = { hide: ReadonlySet<Attribute>; records: boolean };

export function readStudy(spec: string | null | undefined): Study | null {
  if (!spec) return null;
  const hide = new Set<Attribute>();
  let records = false;
  for (const part of spec.split(";").map((p) => p.trim())) {
    if (part.startsWith("hide=")) for (const key of part.slice(5).split(",")) if ((ATTRIBUTES as readonly string[]).includes(key.trim())) hide.add(key.trim() as Attribute);
    if (part.startsWith("records=")) records = true;
  }
  return { hide, records };
}

/**
 * Where the room's extra footprints are served, and which enrichment version the room settled on. The server
 * decides once per tile, for everybody, so a tile that is late or missing is missing for the whole room.
 */
export function pinFootprints(base: string | null, enrich: string | null = null, study: string | null = null) {
  footprintBase = base;
  enrichPinned = base ? enrich : null;
  studyPinned = readStudy(study);
}

export const pinnedStudy = () => studyPinned;

const tileCache = new Map<string, OsmFeature[]>();
const tileInflight = new Map<string, Promise<OsmFeature[]>>();
const MAX_CACHED_TILES = 12;

export async function discoverTileTemplate(): Promise<string> {
  if (resolvedTemplate) return resolvedTemplate;
  try {
    const bytes = await fetchBytes("https://tiles.openfreemap.org/planet", { timeoutMs: 8000, attempts: 2 });
    const json = JSON.parse(new TextDecoder().decode(bytes)) as { tiles?: string[] };
    if (json.tiles?.[0]) {
      resolvedTemplate = json.tiles[0];
      return resolvedTemplate;
    }
  } catch {
    // Fall through to the last known planet snapshot.
  }
  resolvedTemplate = DEFAULT_TEMPLATE;
  return resolvedTemplate;
}

function remember<T>(cache: Map<string, T>, key: string, value: T, most = MAX_CACHED_TILES) {
  cache.set(key, value);
  while (cache.size > most) {
    const oldest = cache.keys().next().value;
    if (!oldest) break;
    cache.delete(oldest);
  }
}

export type FoundFootprint = {
  id: string;
  /** One volume of a larger building, rather than a building of its own. */
  part: boolean;
  /** The building a part belongs to. */
  of: string;
  /** 0 drawn by people, 1 detected in imagery. */
  source: number;
  /** The detector's own score in percent, or 0 when it gave none. */
  confidence: number;
  clipped: boolean;
  facts: Facts;
  outer: LocalPoint[];
};
export type FoundLine = { cls: string; height: number; material: string; line: LocalPoint[] };
export type FoundBoundaries = { lines: FoundLine[]; points: Array<LocalPoint & { cls: string }>; trees: LocalPoint[]; rows: LocalPoint[][]; things: Array<LocalPoint & { cls: string }> };

const pinnedCache = new Map<string, Promise<unknown>>();

/** One tile of a room's pinned evidence. A failed request throws, because guessing "none" would split the room. */
function pinned<T>(path: string, tx: number, ty: number, origin: WorldOrigin, empty: T, read: (json: unknown, at: (x: number, y: number, extent: number) => LocalPoint) => T): Promise<T> {
  if (!footprintBase) return Promise.resolve(empty);
  const url = `${footprintBase}${path}/${tx}/${ty}`;
  const key = `${url}/${origin.lat.toFixed(5)}/${origin.lon.toFixed(5)}`;
  const cached = pinnedCache.get(key) as Promise<T> | undefined;
  if (cached) return cached;
  const task = (async () => {
    const bytes = await fetchBytes(url);
    if (bytes.byteLength === 0) return empty;
    return read(JSON.parse(new TextDecoder().decode(bytes)), (x, y, extent) => {
      const ll = tilePointToLonLat(tx, ty, TILE_ZOOM, x, y, extent);
      const p = project(origin, ll.lat, ll.lon);
      return { x: settle(p.x), z: settle(p.z) };
    });
  })();
  remember(pinnedCache, key, task, MAX_CACHED_TILES * 3);
  task.catch(() => pinnedCache.delete(key));
  return task;
}

const pairs = (flat: number[], at: (x: number, y: number) => LocalPoint) => {
  const out: LocalPoint[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push(at(flat[i], flat[i + 1]));
  return out;
};

/** Buildings and building parts from the wider open surveys, with every fact recorded about them. */
export function fetchFootprints(tx: number, ty: number, origin: WorldOrigin): Promise<FoundFootprint[]> {
  return pinned<FoundFootprint[]>("", tx, ty, origin, [], (json, at) => {
    const tile = json as FootprintTile;
    return tile.items.map(([id, part, of, source, confidence, clipped, packed, ring]) => {
      const facts: Facts = {};
      for (const [k, value, basis, from, sure] of packed) addFact(facts, ATTRIBUTES[k], { value: value as never, basis: BASES[basis], source: tile.sources[from]?.[0] ?? "unknown", confidence: sure });
      return { id, part: part === 1, of, source: trust(tile.sources[source]?.[0] ?? "").basis === "observed" ? 0 : 1, confidence, clipped: clipped === 1, facts, outer: pairs(ring, (x, y) => at(x, y, tile.extent)) };
    });
  });
}

export type FoundHeights = { dataset: string; licence: string; heights: Map<string, { value: number; confidence: number }> };
const NO_HEIGHTS: FoundHeights = { dataset: "", licence: "", heights: new Map() };

/** Heights estimated offline for this room's pinned enrichment version, by Overture building id. */
export async function fetchHeights(tx: number, ty: number, origin: WorldOrigin): Promise<FoundHeights> {
  if (!enrichPinned) return NO_HEIGHTS;
  const [found, tile] = await Promise.all([fetchFootprints(tx, ty, origin), pinned<HeightsTile | null>("/heights", tx, ty, origin, null, (json) => json as HeightsTile)]);
  if (!tile || tile.v !== 2 || tile.order !== orderOf(found.map((f) => f.id))) return NO_HEIGHTS;
  const heights = new Map<string, { value: number; confidence: number }>();
  tile.dm.forEach((dm, i) => {
    if (dm > 0 && tile.pct[i] > 0 && !found[i].part) heights.set(found[i].id.split(".")[0], { value: dm / 10, confidence: tile.pct[i] / 100 });
  });
  return { dataset: tile.dataset, licence: tile.licence, heights };
}

export type StudyRecords = Map<string, Partial<Attributes>>;
const NO_RECORDS: StudyRecords = new Map();
let studyTask: { base: string; task: Promise<StudyRecords> } | null = null;

/** The reference records the room's study adds, by Overture building id. */
export function fetchStudyRecords(): Promise<StudyRecords> {
  if (!studyPinned?.records || !footprintBase) return Promise.resolve(NO_RECORDS);
  if (studyTask?.base === footprintBase) return studyTask.task;
  const task = fetchBytes(`${footprintBase}/study`).then((bytes) => {
    const json = bytes.byteLength ? (JSON.parse(new TextDecoder().decode(bytes)) as { records?: Record<string, Partial<Attributes>> }) : {};
    return new Map(Object.entries(json.records ?? {}));
  });
  studyTask = { base: footprintBase, task };
  task.catch(() => (studyTask = null));
  return task;
}

/** Mapped walls, fences, hedges and gates, and the street's mapped trees, lamps and benches. */
export function fetchBoundaries(tx: number, ty: number, origin: WorldOrigin): Promise<FoundBoundaries> {
  return pinned<FoundBoundaries>("/boundaries", tx, ty, origin, { lines: [], points: [], trees: [], rows: [], things: [] }, (json, at) => {
    const tile = json as BoundaryTile;
    const here = (x: number, y: number) => at(x, y, tile.extent);
    return {
      lines: tile.lines.map(([cls, height, material, line]) => ({ cls, height, material, line: pairs(line, here) })),
      points: tile.points.map(([cls, x, y]) => ({ cls, ...here(x, y) })),
      trees: pairs(tile.trees, here),
      rows: tile.rows.map((row) => pairs(row, here)),
      things: tile.things.map(([cls, x, y]) => ({ cls, ...here(x, y) })),
    };
  });
}

function toLocalRing(
  ring: Array<{ x: number; y: number }>,
  tx: number,
  ty: number,
  extent: number,
  origin: WorldOrigin,
): TilePoint[] {
  return ring.map((point) => {
    const ll = tilePointToLonLat(tx, ty, TILE_ZOOM, point.x, point.y, extent);
    const edge = (point.x <= 0 ? 1 : 0) | (point.x >= extent ? 2 : 0) | (point.y <= 0 ? 4 : 0) | (point.y >= extent ? 8 : 0);
    const p = project(origin, ll.lat, ll.lon);
    return { x: settle(p.x), z: settle(p.z), edge };
  });
}

export async function fetchTileFeatures(
  tx: number,
  ty: number,
  origin: WorldOrigin,
  template?: string,
): Promise<OsmFeature[]> {
  const tileTemplate = template ?? (await discoverTileTemplate());
  // The edition is part of the key: the room server outlives rooms, and two rooms may be pinned to different maps.
  const key = `${tileTemplate}/${tx}/${ty}/${origin.lat.toFixed(5)}/${origin.lon.toFixed(5)}`;
  const cached = tileCache.get(key);
  if (cached) return cached;
  const pending = tileInflight.get(key);
  if (pending) return pending;

  const task = (async () => {
    const url = tileTemplate.replace("{z}", String(TILE_ZOOM)).replace("{x}", String(tx)).replace("{y}", String(ty));
    // Editions are dated and never change, so a URL is as good as a checksum. The one doubtful answer is an empty one,
    // which would quietly build a street with nothing on it: ask again, past every cache, before believing it.
    let bytes = await fetchBytes(url);
    if (bytes.byteLength === 0) bytes = await fetchBytes(url, { fresh: true });
    const tile = new VectorTile(new PbfReader(new Uint8Array(bytes)));
    const features: OsmFeature[] = [];
    for (const layerName of ["building", "transportation", "water", "waterway", "park", "landcover", "landuse", "poi", "transportation_name"]) {
      const layer = tile.layers[layerName];
      if (!layer) continue;
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        const geometry = feature.loadGeometry();
        const out: OsmFeature = {
          layer: layerName,
          properties: feature.properties as Record<string, string | number | boolean>,
          polygons: [],
          lines: [],
          points: [],
        };
        if (feature.type === 3) {
          // Rings sharing the first ring's winding start a new polygon; the others are its holes.
          const outerSign = Math.sign(tileRingArea(geometry[0] ?? []));
          for (const ring of geometry) {
            if (ring.length < 3) continue;
            const local = toLocalRing(ring, tx, ty, layer.extent, origin);
            const current = out.polygons[out.polygons.length - 1];
            if (!current || Math.sign(tileRingArea(ring)) === outerSign) out.polygons.push({ outer: local, holes: [] });
            else current.holes.push(local);
          }
        } else if (feature.type === 2) {
          out.lines = geometry.map((line) => toLocalRing(line, tx, ty, layer.extent, origin));
        } else {
          out.points = geometry.flatMap((points) => toLocalRing(points, tx, ty, layer.extent, origin));
        }
        features.push(out);
      }
    }
    remember(tileCache, key, features);
    return features;
  })();

  tileInflight.set(key, task);
  try {
    return await task;
  } finally {
    tileInflight.delete(key);
  }
}

export function tilesForBounds(
  origin: WorldOrigin,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): Array<{ x: number; y: number }> {
  const nw = {
    lat: origin.lat - minZ / origin.metersPerDegLat,
    lon: origin.lon + minX / origin.metersPerDegLon,
  };
  const se = {
    lat: origin.lat - maxZ / origin.metersPerDegLat,
    lon: origin.lon + maxX / origin.metersPerDegLon,
  };
  const a = lonLatToTile(nw.lon, nw.lat, TILE_ZOOM);
  const b = lonLatToTile(se.lon, se.lat, TILE_ZOOM);
  const tiles: Array<{ x: number; y: number }> = [];
  for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) {
    for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++) {
      tiles.push({ x, y });
    }
  }
  return tiles;
}

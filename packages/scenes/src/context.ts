import {
  CHUNK_SIZE,
  GROUND_SEGS,
  GROUND_STEP,
  GROUND_TEX,
  chunkBounds,
  geoSeed,
  pointInWater,
  ringBounds,
  sampleHeightGrid,
  unproject,
  type BuildingCollider,
  type RoadSample,
  type StreetName,
  type WaterCollider,
  type WorldOrigin,
  span,
} from "@somewhere/shared";
import { prefetchDemForBounds, sampleWorldHeight } from "./dem.ts";
import { REGIONS, regionFor, type Region } from "./region.ts";
import { FootprintIndex, Grid, RoadIndex, type Footprint } from "./spatial.ts";
import { cleanRing, shoelace } from "./polygon.ts";
import { supplement, type Way } from "./supplement.ts";
import { fetchBoundaries, fetchFootprints, fetchHeights, fetchStudyRecords, fetchTileFeatures, pinnedStudy, tilesForBounds, type FoundFootprint, type LocalPoint, type OsmFeature, type Polygon } from "./tiles.ts";
import { ATTRIBUTES, type Attribute, type BuildingRecord, type Fact, type Facts } from "./evidence.ts";
import { RecordIndex, recordOf, usualHeight, type Neighbour } from "./records.ts";
import { BASEMAP, complete, designOf, type Design } from "./design.ts";
import { GATE, planBoundaries, type Boundaries, type Door } from "./boundaries.ts";
import { frontage, type Frontage } from "./frontage.ts";
import { siteFor, type Site } from "./landmarks/site.ts";
import { alikeHeights, neighboursWin, resolveLocal, type Style } from "./neighbourhood.ts";

export const PAD = 130;
const MARGIN = 8;
const STRIDE = GROUND_SEGS + MARGIN * 2 + 1;
/** Slimmer than a column is a mapping slip. */
const MIN_AREA = 0.8;
/** Metres between trees along a mapped tree row, which records the row and not each tree. */
const ROW_SPACING = 8;

/** Points every `step` metres along a line, starting half a step in. */
function along(line: LocalPoint[], step: number): LocalPoint[] {
  const out: LocalPoint[] = [];
  let next = step / 2;
  let walked = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    const len = span(b.x - a.x, b.z - a.z);
    for (; next <= walked + len; next += step) {
      const t = (next - walked) / len;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
    walked += len;
  }
  return out;
}

/** Estimated heights at least this sure may be lent to similar neighbours. */
const LEND = 0.6;
/** A reference record a development study adds. Production rooms never see one. */
export const STUDY_RECORD = "study record";

type Bounds = ReturnType<typeof chunkBounds>;
export type SupplementCount = { added: number; rejected: Record<string, number> };

export type Building = {
  outer: LocalPoint[];
  holes: LocalPoint[][];
  footprint: Footprint;
  cx: number;
  cz: number;
  area: number;
  /** Top of the walls above the doorstep. The roof, if any, sits on top. */
  height: number;
  minHeight: number;
  /** Everything known about the building, each fact with its source. */
  record: BuildingRecord;
  design: Design;
  seed: number;
  id: number;
  owned: boolean;
  /** Seen from above by a survey or detector, but not drawn in the basemap. */
  added: boolean;
  /** Details nobody records, chosen once for its side of the street. */
  style: Style;
};

export type Road = { line: LocalPoint[]; half: number; cls: string; foot: boolean; rail: boolean; bridge: boolean };
export type Poi = { x: number; z: number; cls: string };
export type Water = { polygon: Polygon; cls: string; collider: WaterCollider };

const ROAD_WIDTH: Record<string, number> = {
  motorway: 13, trunk: 12, primary: 11, secondary: 9, tertiary: 7.6, minor: 5.8, busway: 6, service: 3.8, raceway: 8,
  track: 2.8, path: 1.9, rail: 3.2, transit: 3.2, pier: 4,
};
const WALKABILITY: Record<string, number> = {
  minor: 1, tertiary: 0.95, secondary: 0.8, primary: 0.7, service: 0.55, path: 0.6, pedestrian: 1.2, track: 0.5, pier: 0.4,
};

/** Terrain heights for one chunk plus a margin, already lowered under water. */
export class Ground {
  readonly heights: Float32Array;
  readonly water: Float32Array;
  constructor(readonly bounds: Bounds) {
    this.heights = new Float32Array(STRIDE * STRIDE);
    this.water = new Float32Array(STRIDE * STRIDE);
  }
  private gx = (x: number) => (x - this.bounds.minX) / GROUND_STEP + MARGIN;
  private gz = (z: number) => (z - this.bounds.minZ) / GROUND_STEP + MARGIN;
  at(x: number, z: number) {
    return sampleHeightGrid(this.heights, STRIDE, this.gx(x), this.gz(z));
  }
  waterAt(x: number, z: number) {
    return sampleHeightGrid(this.water, STRIDE, this.gx(x), this.gz(z));
  }
  private crop(grid: Float32Array): Float32Array {
    const n = GROUND_SEGS + 1;
    const out = new Float32Array(n * n);
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) out[iz * n + ix] = grid[(iz + MARGIN) * STRIDE + ix + MARGIN];
    return out;
  }
  inner() {
    return this.crop(this.heights);
  }
  innerWater() {
    return this.crop(this.water);
  }
  innerNormals(): Float32Array {
    const n = GROUND_SEGS + 1;
    const out = new Float32Array(n * n * 3);
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const i = (iz + MARGIN) * STRIDE + ix + MARGIN;
        const nx = this.heights[i - 1] - this.heights[i + 1];
        const nz = this.heights[i - STRIDE] - this.heights[i + STRIDE];
        const ny = 2 * GROUND_STEP;
        const l = span(nx, ny, nz);
        out.set([nx / l, ny / l, nz / l], (iz * n + ix) * 3);
      }
    }
    return out;
  }
}

export type ChunkContext = {
  cx: number;
  cz: number;
  origin: WorldOrigin;
  bounds: Bounds;
  region: Region;
  elevation: number;
  ground: Ground;
  buildings: Building[];
  footprints: FootprintIndex;
  /** Mapped walls, fences and hedges, with their openings already cut. */
  boundaries: Boundaries;
  /** Trees, lamps and benches somebody mapped along the street. Generated ones keep their distance. */
  mapped: { trees: LocalPoint[]; lamps: LocalPoint[]; benches: LocalPoint[] };
  /** Gates and gaps somebody mapped, which doors line up with. */
  entrances: LocalPoint[];
  /** Each building's walls and door, worked out once for the mesh, the boundaries and the colliders alike. */
  frontOf: (b: Building) => Frontage;
  /** Inside or within `pad` of a building or a boundary wall. */
  blocked: (x: number, z: number, pad: number) => boolean;
  roads: Road[];
  roadIndex: RoadIndex;
  waters: Water[];
  waterColliders: WaterCollider[];
  bridges: Float32Array;
  pois: Poi[];
  groundTex: Uint8Array;
  streets: StreetName[];
  supplement: SupplementCount;
  /** Authored landmarks reaching into this chunk. */
  site: Site | null;
  inChunk: (x: number, z: number) => boolean;
  /** On a square or promenade that OpenStreetMap records as open paving. */
  onPlaza: (x: number, z: number) => boolean;
  /** lawn, wood, sand, paved at a point, each 0..1. */
  landAt: (x: number, z: number) => [number, number, number, number];
};

const flat = (ring: LocalPoint[]) => {
  const out = new Float32Array(ring.length * 2);
  ring.forEach((p, i) => {
    out[i * 2] = p.x;
    out[i * 2 + 1] = p.z;
  });
  return out;
};

function overlaps(ring: LocalPoint[], b: Bounds, pad: number): boolean {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of ring) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return maxX >= b.minX - pad && minX <= b.maxX + pad && maxZ >= b.minZ - pad && minZ <= b.maxZ + pad;
}

/** Even-odd scanline fill of a polygon into one channel of the chunk's land-cover texture. */
function rasterize(tex: Uint8Array, channel: number, polygon: Polygon, b: Bounds, value = 255) {
  const n = GROUND_TEX;
  const scale = (n - 1) / CHUNK_SIZE;
  const rings = [polygon.outer, ...polygon.holes].map((ring) => ring.map((p) => ({ x: (p.x - b.minX) * scale, z: (p.z - b.minZ) * scale })));
  let zMin = Infinity;
  let zMax = -Infinity;
  for (const p of rings[0]) {
    zMin = Math.min(zMin, p.z);
    zMax = Math.max(zMax, p.z);
  }
  for (let z = Math.max(0, Math.ceil(zMin)); z <= Math.min(n - 1, Math.floor(zMax)); z++) {
    const xs: number[] = [];
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const p = ring[i];
        const q = ring[j];
        if (p.z > z !== q.z > z) xs.push(p.x + ((z - p.z) / (q.z - p.z)) * (q.x - p.x));
      }
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let x = Math.max(0, Math.ceil(xs[i])); x <= Math.min(n - 1, Math.floor(xs[i + 1])); x++) tex[(z * n + x) * 4 + channel] = value;
    }
  }
}

const LAWN = new Set(["grass", "park", "pitch", "cemetery", "playground", "stadium", "golf", "wetland", "track", "zoo", "nature_reserve", "national_park"]);
const PAVED = new Set(["commercial", "retail", "industrial", "railway", "bus_station", "garages", "hospital"]);

export async function collectChunk(cx: number, cz: number, origin: WorldOrigin): Promise<ChunkContext> {
  const bounds = chunkBounds(cx, cz);
  const box = [bounds.minX - PAD, bounds.maxX + PAD, bounds.minZ - PAD, bounds.maxZ + PAD] as const;
  const tiles = tilesForBounds(origin, ...box);
  const [features, found, edges, estimates, studied] = await Promise.all([
    Promise.all(tiles.map((t) => fetchTileFeatures(t.x, t.y, origin))).then((sets) => sets.flat()),
    Promise.all(tiles.map((t) => fetchFootprints(t.x, t.y, origin))).then((sets) => sets.flat()),
    Promise.all(tiles.map((t) => fetchBoundaries(t.x, t.y, origin))),
    Promise.all(tiles.map((t) => fetchHeights(t.x, t.y, origin))),
    fetchStudyRecords(),
    prefetchDemForBounds(origin, ...box),
  ]);
  const inChunk = (x: number, z: number) => x >= bounds.minX && x < bounds.maxX && z >= bounds.minZ && z < bounds.maxZ;
  const ll = unproject(origin, (bounds.minX + bounds.maxX) / 2, (bounds.minZ + bounds.maxZ) / 2);
  const site = siteFor(origin, ll.lat, ll.lon, bounds, PAD);
  const region = site?.landscape ? REGIONS[site.landscape.region] : regionFor(ll.lat, ll.lon, origin.elevation0);

  type Draft = Omit<Building, "height" | "design" | "minHeight" | "style">;
  const drafts: Draft[] = [];
  const footprints = new FootprintIndex();
  const roads: Road[] = [];
  const waters: Water[] = [];
  const pois: Poi[] = [];
  const streets: StreetName[] = [];
  const lands: Array<{ channel: number; polygon: Polygon; value?: number }> = [];
  const plazas: Polygon[] = [];
  const seen = new Set<string>();
  // Outlines drawn as separate parts are not extruded, but the ground is still taken.
  const outlines: Footprint[] = [];
  const idBase = ((((cx % 8) + 8) % 8) * 8 + (((cz % 8) + 8) % 8)) * 16384;

  // Every surveyed outline nearby, so each drawn building can find out what is recorded about it.
  const hidden = pinnedStudy()?.hide ?? new Set<Attribute>();
  const records = new RecordIndex(hidden);
  const whole = new Map<string, FoundFootprint>();
  for (const f of found) {
    if (!overlaps(f.outer, bounds, PAD + 40)) continue;
    const other = whole.get(f.id);
    if (!other || (other.clipped && !f.clipped)) whole.set(f.id, f);
  }
  for (const f of [...whole.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const ring = flat(f.outer);
    records.add(f, { ring, ...ringBounds(ring) }, Math.abs(shoelace(f.outer)));
  }
  const enriched = new Set<string>();
  for (const tile of estimates) {
    for (const [id, h] of tile.heights) {
      if (enriched.has(id)) continue;
      enriched.add(id);
      records.enrich(id, "height", { value: h.value, basis: "estimated", source: tile.dataset, confidence: h.confidence });
    }
  }
  for (const [id, fields] of studied) {
    for (const key of ATTRIBUTES) {
      const value = fields[key];
      if (value !== undefined) records.enrich(id, key, { value: value as never, basis: "observed", source: STUDY_RECORD, confidence: 1 });
    }
  }

  for (const f of features) collectFeature(f);
  const supplemented = addMissing();
  const buildings = settle();

  /** A building drawn around its taller parts keeps what it is, but not the height and floors that belong to the whole. */
  function aroundParts(facts: Facts): Facts {
    const { height: _h, floors: _f, ...rest } = facts;
    return rest;
  }

  /** Buildings the basemap lacks. Every one is a recorded footprint: nothing is invented to fill a gap. */
  function addMissing(): SupplementCount {
    const near = found.filter((c) => {
      if (!overlaps(c.outer, bounds, PAD)) return false;
      if (!site) return true;
      const b = ringBounds(flat(c.outer));
      return !site.replaces((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, c.id);
    });
    if (near.length === 0) return { added: 0, rejected: {} };
    const ways: Way[] = roads.map((r) => ({ line: r.line, reach: r.half + (r.foot ? 0.15 : 0.4) }));
    const { accepted, rejected } = supplement(near, [...drafts.map((b) => b.footprint), ...outlines], ways, waters.map((w) => w.collider), inChunk);
    let added = 0;
    for (const { ring: outer, from, parts } of accepted) {
      const ring = flat(outer);
      const footprint = { ring, ...ringBounds(ring) };
      const x = (footprint.minX + footprint.maxX) / 2;
      const z = (footprint.minZ + footprint.maxZ) / 2;
      const owned = inChunk(x, z);
      drafts.push({
        outer, holes: [], footprint, cx: x, cz: z, area: Math.abs(shoelace(outer)), seed: geoSeed(origin, x, z),
        record: recordOf(parts ? aroundParts(records.factsOf(from)) : records.factsOf(from), []), id: idBase + drafts.length + 1, owned, added: true,
      });
      // A part held up off the ground, like an upper floor over a passage, leaves the ground walkable.
      if ((drafts[drafts.length - 1].record.minHeight?.value ?? 0) < 2.2) footprints.add(footprint);
      if (owned) added++;
    }
    return { added, rejected };
  }

  /**
   * Fills what nothing recorded, from the buildings around, then works out how each one is put together. A measured
   * height stands. Where comparable measured neighbours agree, they outrank a weak estimate from imagery; the estimate
   * speaks only where they do not, and the Phase 1 rule after that.
   */
  function settle(): Building[] {
    const known: Neighbour[] = [];
    for (const d of drafts) {
      const h = d.record.height;
      // Only heights that would stand on their own are lent to neighbours. A weak estimate never spreads.
      if (h && (h.basis === "observed" || (h.basis === "estimated" && h.confidence >= LEND)) && !d.record.minHeight) known.push({ x: d.cx, z: d.cz, area: d.area, height: h.value });
    }
    const colliders = waters.map((w) => w.collider);
    const wet = (x: number, z: number) => colliders.length > 0 && pointInWater(x, z, colliders);
    const sites = drafts.map((d) => {
      const h = d.record.height;
      return { cx: d.cx, cz: d.cz, area: d.area, cls: d.record.class?.value ?? "", measured: h?.basis === "observed" && !d.record.minHeight ? h.value : null };
    });
    const alike = alikeHeights(sites, roads, wet);
    const filled = drafts.map((d, i) => {
      const h = d.record.height;
      const weak = h?.basis === "estimated" && h.confidence < LEND ? h : undefined;
      const a = (!h || weak) && alike[i];
      if (a && neighboursWin(a, weak?.value ?? null)) {
        const height: Fact<number> = { value: a.value, basis: "inferred", source: `${a.n} measured buildings alike, ${a.where === "street" ? "same street side" : "around"}`, confidence: 0.45, ...(weak ? { note: `set aside ${weak.value} m from ${weak.source}` } : {}) };
        return { ...d, record: { ...d.record, height } };
      }
      return { ...d, record: { ...d.record, height: h ?? usualHeight(d.cx, d.cz, d.area, known) } };
    });
    const local = resolveLocal(filled, roads, region, wet);
    return filled.map((d, i) => {
      const record: BuildingRecord = { ...d.record };
      for (const [key, fact] of local[i].facts) (record as Record<string, unknown>)[key] = fact;
      const minHeight = record.minHeight?.value ?? (record.minFloor ? record.minFloor.value * 3.1 : 0);
      const design = designOf({ ring: d.outer, area: d.area, holes: d.holes.length, seed: d.seed, minHeight, roofRoll: local[i].style.roofRoll }, record, region);
      return { ...d, record: complete(record, design), design, minHeight, height: design.eaves, style: local[i].style };
    });
  }

  function collectFeature(f: OsmFeature) {
    const cls = String(f.properties.class ?? "");
    if (f.layer === "building") {
      for (const polygon of f.polygons) {
        if (!overlaps(polygon.outer, bounds, PAD)) continue;
        if (f.properties.hide_3d) {
          const ring = flat(polygon.outer);
          const box = ringBounds(ring);
          if (!site?.replaces((box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2)) outlines.push({ ring, ...box });
          continue;
        }
        const outer = cleanRing(polygon.outer, true);
        if (outer.length < 3) continue;
        const area = Math.abs(shoelace(outer));
        if (area < MIN_AREA) continue;
        const ring = flat(outer);
        const footprint = { ring, ...ringBounds(ring) };
        const x = (footprint.minX + footprint.maxX) / 2;
        const z = (footprint.minZ + footprint.maxZ) / 2;
        const key = `${x.toFixed(1)},${z.toFixed(1)},${area.toFixed(0)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const known = records.match(footprint, area);
        if (site?.replaces(x, z, known?.id)) continue;
        const extra: Array<[Attribute, Fact<never>]> = [];
        const said = (key: Attribute, value: unknown, basis: Fact<unknown>["basis"], confidence: number) => hidden.has(key) || extra.push([key, { value, basis, source: BASEMAP, confidence } as Fact<never>]);
        const height = Number(f.properties.render_height);
        const min = Number(f.properties.render_min_height ?? 0) || 0;
        // The basemap writes exactly 5 when nobody recorded a height. Otherwise it is a height or levels × 3.66.
        if (Number.isFinite(height) && height > 1 && !(height === 5 && min === 0)) said("height", height, "estimated", 0.6);
        if (min > 0) said("minHeight", min, "estimated", 0.6);
        if (typeof f.properties.colour === "string") said("wallColour", f.properties.colour.toLowerCase(), "observed", 0.8);
        const record = recordOf(records.factsOf(known), extra);
        drafts.push({
          outer,
          holes: polygon.holes.map((h) => cleanRing(h, false)).filter((h) => h.length >= 3 && Math.abs(shoelace(h)) > 6),
          footprint,
          cx: x,
          cz: z,
          area,
          record,
          seed: geoSeed(origin, x, z),
          id: idBase + drafts.length + 1,
          owned: inChunk(x, z),
          added: false,
        });
        if ((record.minHeight?.value ?? min) < 2.2) footprints.add(footprint);
      }
    } else if (f.layer === "transportation") {
      if (f.properties.brunnel === "tunnel" || cls === "ferry" || cls === "aerialway" || cls === "bridge") return;
      const base = cls.replace("_construction", "");
      const sub = String(f.properties.subclass ?? "");
      const pedestrian = base === "path" && sub === "pedestrian";
      const kind = pedestrian ? "pedestrian" : base;
      const width = pedestrian ? 4.6 : ROAD_WIDTH[base] ?? 4;
      const rail = base === "rail" || base === "transit";
      const foot = pedestrian || base === "path" || base === "track" || base === "pier";
      // Squares and wide promenades are mapped as areas, not lines.
      if (pedestrian || sub === "footway") for (const polygon of f.polygons) if (overlaps(polygon.outer, bounds, 0)) plazas.push(polygon);
      for (const line of f.lines) {
        if (line.length < 2 || !overlaps(line, bounds, PAD)) continue;
        for (const kept of site ? site.trim(line, "paths") : [line]) {
          roads.push({ line: kept, half: width / 2, cls: base === "path" && (sub === "path" || sub === "bridleway") ? "trail" : kind, foot, rail, bridge: f.properties.brunnel === "bridge" });
        }
      }
    } else if (f.layer === "water") {
      if (f.properties.brunnel === "tunnel") return;
      for (const polygon of f.polygons) {
        if (!overlaps(polygon.outer, bounds, PAD)) continue;
        // Authored pools replace the ones the map only knows roughly.
        const c = polygon.outer.reduce((m, q) => ({ x: m.x + q.x / polygon.outer.length, z: m.z + q.z / polygon.outer.length }), { x: 0, z: 0 });
        if (site?.keepsOut("water", c.x, c.z)) continue;
        const rings = [polygon.outer, ...polygon.holes].map(flat);
        waters.push({ polygon, cls, collider: { rings, ...ringBounds(rings[0]) } });
      }
    } else if (f.layer === "poi") {
      for (const p of f.points) if (p.x > box[0] && p.x < box[1] && p.z > box[2] && p.z < box[3]) pois.push({ ...p, cls });
    } else if (f.layer === "transportation_name") {
      const name = f.properties["name:latin"] ?? f.properties.name;
      const local = f.properties.name ?? name;
      if (!local) return;
      for (const line of f.lines) if (overlaps(line, bounds, 0)) streets.push({ name: String(local), points: flat(line) });
    } else {
      const channel = LAWN.has(cls) || f.layer === "park" ? 0 : cls === "wood" ? 1 : cls === "sand" || cls === "farmland" || cls === "rock" ? 2 : PAVED.has(cls) ? 3 : -1;
      if (channel < 0) return;
      for (const polygon of f.polygons) if (overlaps(polygon.outer, bounds, 0)) lands.push({ channel, polygon, value: cls === "nature_reserve" || cls === "national_park" ? 90 : 255 });
    }
  }

  const waterColliders = waters.map((w) => w.collider);
  const open: WaterCollider[] = plazas.map((p) => {
    const rings = [p.outer, ...p.holes].map(flat);
    return { rings, ...ringBounds(rings[0]) };
  });
  const ground = new Ground(bounds);
  await fillGround(ground, origin, waters, waterColliders, site);

  const roadIndex = new RoadIndex();
  const bridges: number[] = [];
  for (const road of roads) {
    if (road.rail) continue;
    for (let i = 0; i + 1 < road.line.length; i++) {
      const a = road.line[i];
      const b = road.line[i + 1];
      roadIndex.add({ a, b, half: road.half, cls: road.cls, foot: road.foot });
      // Any road drawn over water stays walkable, whether or not it is tagged as a bridge.
      const steps = Math.max(1, Math.ceil(span(b.x - a.x, b.z - a.z) / 8));
      for (let s = 0; s <= steps; s++) {
        if (pointInWater(a.x + ((b.x - a.x) * s) / steps, a.z + ((b.z - a.z) * s) / steps, waterColliders)) {
          bridges.push(a.x, a.z, b.x, b.z, road.half + (road.foot ? 0.2 : 1.2));
          break;
        }
      }
    }
  }

  const groundTex = new Uint8Array(GROUND_TEX * GROUND_TEX * 4);
  for (const land of lands) rasterize(groundTex, land.channel, land.polygon, bounds, land.value);
  for (const plaza of plazas) {
    for (const channel of [0, 1, 2]) rasterize(groundTex, channel, plaza, bounds, 0);
    rasterize(groundTex, 3, plaza, bounds);
  }
  fillPaved(groundTex, buildings, roads, bounds);
  fillDoorsteps(groundTex, buildings, bounds);
  for (const { ring, ground: kind } of site?.paints() ?? []) {
    const polygon = { outer: ring, holes: [] };
    for (const channel of [0, 1, 2, 3]) rasterize(groundTex, channel, polygon, bounds, channel === ["lawn", "wood", "sand", "paved"].indexOf(kind) ? 255 : 0);
  }

  const near = (p: LocalPoint) => p.x > box[0] && p.x < box[1] && p.z > box[2] && p.z < box[3];
  const gates = edges.flatMap((e) => e.points).filter(near);
  const rowTrees = edges.flatMap((e) => e.rows).flatMap((row) => along(row, ROW_SPACING));
  const mapped = {
    trees: [...edges.flatMap((e) => e.trees), ...rowTrees].filter(near),
    lamps: edges.flatMap((e) => e.things).filter((t) => t.cls === "street_lamp" && near(t)),
    benches: edges.flatMap((e) => e.things).filter((t) => t.cls === "bench" && near(t)),
  };
  const entrances = gates.filter((g) => g.cls in GATE);
  const fronts = new Map<Building, Frontage>();
  const frontOf = (b: Building) => {
    let f = fronts.get(b);
    if (!f) fronts.set(b, (f = frontage({ footprints, roadIndex, entrances }, b)));
    return f;
  };
  const doors: Door[] = [];
  for (const b of buildings) {
    const f = frontOf(b);
    if (f.door) doors.push({ ...f.door, nx: f.walls[f.front].nx, nz: f.walls[f.front].nz });
  }
  const ends = new Grid<LocalPoint>(4);
  for (const r of roads) for (const p of [r.line[0], r.line[r.line.length - 1]]) ends.insert(p.x, p.z, p.x, p.z, p);
  const driveEnds = roads
    .filter((r) => r.cls === "service")
    .flatMap((r) => [r.line[0], r.line[r.line.length - 1]])
    .filter((p) => [...ends.query(p.x, p.z, 0.5)].filter((q) => span(q.x - p.x, q.z - p.z) < 0.5).length === 1);
  const boundaries = planBoundaries({
    lines: edges.flatMap((e) => e.lines).filter((l) => overlaps(l.line, bounds, PAD)).flatMap((l) => (site ? site.trim(l.line, "walls").map((line) => ({ ...l, line })) : [l])),
    gates,
    doors,
    driveEnds,
    roads: roadIndex,
    footprints,
    waters: waterColliders,
    inChunk,
    seed: (x, z) => geoSeed(origin, x, z, 23),
    firstId: idBase + 16383,
  });
  const elevation = origin.elevation0;
  return {
    cx,
    cz,
    origin,
    bounds,
    region,
    elevation,
    ground,
    buildings,
    footprints,
    boundaries,
    entrances,
    mapped,
    frontOf,
    blocked: (x, z, pad) => footprints.hits(x, z, pad) || boundaries.index.hits(x, z, pad) || Boolean(site?.keepsOut("plants", x, z)),
    roads,
    roadIndex,
    waters,
    waterColliders,
    bridges: new Float32Array(bridges),
    pois,
    groundTex,
    streets,
    supplement: supplemented,
    site,
    inChunk,
    onPlaza: (x, z) => open.length > 0 && pointInWater(x, z, open),
    landAt: (x, z) => {
      const s = (GROUND_TEX - 1) / CHUNK_SIZE;
      const ix = Math.max(0, Math.min(GROUND_TEX - 1, Math.round((x - bounds.minX) * s)));
      const iz = Math.max(0, Math.min(GROUND_TEX - 1, Math.round((z - bounds.minZ) * s)));
      const i = (iz * GROUND_TEX + ix) * 4;
      return [groundTex[i] / 255, groundTex[i + 1] / 255, groundTex[i + 2] / 255, groundTex[i + 3] / 255];
    },
  };
}

async function fillGround(ground: Ground, origin: WorldOrigin, waters: Water[], colliders: WaterCollider[], site: Site | null) {
  const { bounds, heights, water } = ground;
  const raw = new Float32Array(STRIDE * STRIDE);
  const jobs: Promise<void>[] = [];
  for (let iz = 0; iz < STRIDE; iz++) {
    for (let ix = 0; ix < STRIDE; ix++) {
      const x = bounds.minX + (ix - MARGIN) * GROUND_STEP;
      const z = bounds.minZ + (iz - MARGIN) * GROUND_STEP;
      jobs.push(
        sampleWorldHeight(origin, x, z).then((h) => {
          // Heights are measured from where the room opened, and a canyon can be deeper than any gap in the elevation data.
          const known = Number.isFinite(h) && h + origin.elevation0 > -900 ? h : -origin.elevation0;
          raw[iz * STRIDE + ix] = site ? site.level(x, z, known) : known;
        }),
      );
    }
  }
  await Promise.all(jobs);
  heights.set(raw);
  if (waters.length === 0) return;

  // A calm surface: the lowest nearby ground, blurred. Oceans sit at sea level.
  const at = (ix: number, iz: number) => raw[Math.max(0, Math.min(STRIDE - 1, iz)) * STRIDE + Math.max(0, Math.min(STRIDE - 1, ix))];
  const low = new Float32Array(STRIDE * STRIDE);
  for (let iz = 0; iz < STRIDE; iz++) {
    for (let ix = 0; ix < STRIDE; ix++) {
      let m = Infinity;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) m = Math.min(m, at(ix + dx, iz + dz));
      low[iz * STRIDE + ix] = m;
    }
  }
  const lowAt = (ix: number, iz: number) => low[Math.max(0, Math.min(STRIDE - 1, iz)) * STRIDE + Math.max(0, Math.min(STRIDE - 1, ix))];
  const oceans = waters.filter((w) => w.cls === "ocean").map((w) => w.collider);
  const sea = -origin.elevation0;
  for (let iz = 0; iz < STRIDE; iz++) {
    for (let ix = 0; ix < STRIDE; ix++) {
      const i = iz * STRIDE + ix;
      const x = bounds.minX + (ix - MARGIN) * GROUND_STEP;
      const z = bounds.minZ + (iz - MARGIN) * GROUND_STEP;
      let sum = 0;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) sum += lowAt(ix + dx, iz + dz);
      water[i] = oceans.length > 0 ? sea : sum / 25 - 0.15;
      if (pointInWater(x, z, colliders)) heights[i] = water[i] - 1.1;
      else heights[i] = Math.max(raw[i], water[i] + 0.25);
    }
  }
}

/** In town, the strip around every house is paved, even when a park polygon overlaps it. */
function fillDoorsteps(tex: Uint8Array, buildings: Building[], b: Bounds) {
  const n = GROUND_TEX;
  const scale = (n - 1) / CHUNK_SIZE;
  const reach = 2.2;
  for (const { footprint: f } of buildings) {
    const at = (Math.round(Math.max(0, Math.min(n - 1, ((f.minZ + f.maxZ) / 2 - b.minZ) * scale))) * n + Math.round(Math.max(0, Math.min(n - 1, ((f.minX + f.maxX) / 2 - b.minX) * scale)))) * 4;
    if (tex[at + 1] > 200) continue;
    if ((f.maxX - f.minX) * (f.maxZ - f.minZ) > 9000) continue;
    for (let z = Math.max(0, Math.floor((f.minZ - reach - b.minZ) * scale)); z <= Math.min(n - 1, Math.ceil((f.maxZ + reach - b.minZ) * scale)); z++) {
      for (let x = Math.max(0, Math.floor((f.minX - reach - b.minX) * scale)); x <= Math.min(n - 1, Math.ceil((f.maxX + reach - b.minX) * scale)); x++) {
        const i = (z * n + x) * 4;
        tex[i] = tex[i + 1] = tex[i + 2] = 0;
        tex[i + 3] = 255;
      }
    }
  }
}

/** Ground between closely packed buildings reads as courtyard paving; open country stays green. */
function fillPaved(tex: Uint8Array, buildings: Building[], roads: Road[], b: Bounds) {
  const cells = 80;
  const size = CHUNK_SIZE / 64;
  let density = new Float32Array(cells * cells);
  for (const building of buildings) {
    const ix = Math.floor((building.cx - b.minX) / size) + 8;
    const iz = Math.floor((building.cz - b.minZ) / size) + 8;
    if (ix >= 0 && iz >= 0 && ix < cells && iz < cells) density[iz * cells + ix] += building.area / (size * size);
  }
  // A tight mesh of alleys is town as well, even where nobody has drawn the houses yet.
  for (const road of roads) {
    if (road.rail || road.cls === "trail" || road.cls === "track" || road.cls === "path" || road.cls === "motorway") continue;
    for (let i = 0; i + 1 < road.line.length; i++) {
      const p = road.line[i];
      const q = road.line[i + 1];
      const len = span(q.x - p.x, q.z - p.z);
      const steps = Math.max(1, Math.ceil(len / 10));
      for (let s = 0; s < steps; s++) {
        const ix = Math.floor((p.x + ((q.x - p.x) * (s + 0.5)) / steps - b.minX) / size) + 8;
        const iz = Math.floor((p.z + ((q.z - p.z) * (s + 0.5)) / steps - b.minZ) / size) + 8;
        if (ix >= 0 && iz >= 0 && ix < cells && iz < cells) density[iz * cells + ix] += ((len / steps) * 5) / (size * size);
      }
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(cells * cells);
    for (let iz = 0; iz < cells; iz++) {
      for (let ix = 0; ix < cells; ix++) {
        let sum = 0;
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const x = ix + dx;
            const z = iz + dz;
            if (x >= 0 && z >= 0 && x < cells && z < cells) sum += density[z * cells + x];
          }
        }
        next[iz * cells + ix] = sum / 25;
      }
    }
    density = next;
  }
  const n = GROUND_TEX;
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const i = (z * n + x) * 4;
      const gx = (x / (n - 1)) * 64 + 7.5;
      const gz = (z / (n - 1)) * 64 + 7.5;
      const ix = Math.floor(gx);
      const iz = Math.floor(gz);
      const tx = gx - ix;
      const tz = gz - iz;
      const k = iz * cells + ix;
      const d = (density[k] * (1 - tx) + density[k + 1] * tx) * (1 - tz) + (density[k + cells] * (1 - tx) + density[k + cells + 1] * tx) * tz;
      const urban = Math.max(0, Math.min(1, (d - 0.13) / 0.13));
      const green = Math.max(tex[i], tex[i + 1], tex[i + 2]) / 255;
      tex[i + 3] = Math.round(Math.max(tex[i + 3], urban * 255) * (1 - green));
    }
  }
}

export function toColliders(ctx: ChunkContext): BuildingCollider[] {
  const out: BuildingCollider[] = [];
  for (const b of ctx.buildings) {
    if (!b.owned || b.minHeight >= 2.2) continue;
    out.push({ ...b.footprint, height: b.height, top: ctx.ground.at(b.cx, b.cz) + b.height, id: b.id });
  }
  for (const piece of ctx.boundaries.pieces) {
    if (!piece.owned) continue;
    out.push({ ...piece.footprint, height: piece.height, top: Math.max(ctx.ground.at(piece.a.x, piece.a.z), ctx.ground.at(piece.b.x, piece.b.z)) + piece.height, id: piece.id });
  }
  return out;
}

export function toRoadSamples(ctx: ChunkContext): RoadSample[] {
  const out: RoadSample[] = [];
  for (const road of ctx.roads) {
    const walk = WALKABILITY[road.cls];
    if (!walk) continue;
    for (let i = 0; i + 1 < road.line.length; i++) {
      const a = road.line[i];
      const b = road.line[i + 1];
      const len = span(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.round(len / 9));
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        if (len > 0.5 && ctx.inChunk(x, z)) out.push({ x, z, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len, walk });
      }
    }
  }
  return out;
}

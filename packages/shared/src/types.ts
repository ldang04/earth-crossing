export type V3 = [number, number, number];

export type WorldOrigin = {
  lat: number;
  lon: number;
  metersPerDegLat: number;
  metersPerDegLon: number;
  elevation0: number;
  label: string;
};

/** Map editions a room holds on to, so everybody walks through the same version of the world. */
export type WorldPins = {
  template: string;
  /** Opaque ticket for the room's extra footprints. Null when there are none to be had. */
  footprints: string | null;
  /** Published enrichment the room settled on when it opened. Null when there is none. */
  enrich: string | null;
  /** A development study the room opened under: recorded fields hidden, reference records added. Never in production. */
  study?: string;
};

export type PlaceHit = {
  id: string;
  label: string;
  detail: string;
  lat: number;
  lon: number;
  kind: string;
  /** Friendly name without a house number. The only name a room ever shares. */
  short: string;
};

export type Ring = Float32Array;

export type BuildingCollider = {
  ring: Ring;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Top of the walls in world Y, used by the camera to decide what hides the doll. */
  top: number;
  height: number;
  /** Matches the per-vertex building id, so a hidden doll can fade exactly one building. */
  id: number;
};

export type WaterCollider = {
  rings: Ring[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

export type RoadSample = {
  x: number;
  z: number;
  /** Unit direction of travel, so a new arrival faces down the street. */
  dx: number;
  dz: number;
  walk: number;
};

export type StreetName = { name: string; points: Float32Array };

/** Everything needed to walk around. Built identically by the client and the room server. */
export type CollisionPayload = {
  cx: number;
  cz: number;
  /** (GROUND_SEGS + 1)^2 heights, row-major by z. */
  heights: Float32Array;
  /** Water surface on the same grid, present only where a deck crosses water. */
  waterHeights: Float32Array | null;
  buildings: BuildingCollider[];
  waters: WaterCollider[];
  /** x, z, radius triples for trunks, lamps and other street furniture. */
  circles: Float32Array;
  /** Raised walkable levels and ramps: ax, az, bx, bz, halfWidth, height at a, height at b. */
  decks: Float32Array;
  /** Low roofs over a walk, laid out like decks: the height is their underside. A low camera stays beneath them. */
  covers?: Float32Array;
  /** Grass on raised levels, laid out like decks. */
  beds?: Float32Array;
  /** Ground steeper than this rise per metre is a cliff here. 0 where every slope is walkable. */
  maxSlope: number;
  /** Front doors as x, z a step outside the threshold. Decorations keep clear of them. */
  doors: Float32Array;
  /** ax, az, bx, bz, halfWidth for decks that carry a walker across water. */
  bridges: Float32Array;
  roads: RoadSample[];
};

export type SurfaceBuffers = {
  positions: Float32Array;
  normals: Int8Array;
  /** Square-root encoded linear RGB. */
  colors: Uint8Array;
  uv: Float32Array;
  /** surface kind, facade style, seed, unused. */
  kinds: Uint8Array;
  bid: Float32Array;
  indices: Uint32Array;
};

/** Instances of one prop. Stride 12: x y z yaw, sx sy sz bid, r g b phase. Positions are chunk-local. */
export type PlacementBuffer = {
  data: Float32Array;
  /** Prefix offsets into data (in instances) for each PLACEMENT_CELLS^2 cell. */
  cells: Uint32Array;
};

export type ChunkPayload = CollisionPayload & {
  groundNormals: Float32Array;
  /** GROUND_TEX^2 RGBA: lawn, wood, sand, paved. */
  groundTex: Uint8Array;
  buildingMesh: SurfaceBuffers;
  roadMesh: SurfaceBuffers;
  waterMesh: SurfaceBuffers;
  placements: Record<string, PlacementBuffer>;
  streets: StreetName[];
  regionId: string;
  buildingCount: number;
  /** Authored landmarks reaching into this chunk, as id@version. */
  landmarks: string[];
  /** World height of authored still water drawn here, which mirrors what stands around it. */
  still?: number;
  /** Per attribute, how many buildings rest on observed, estimated, inferred or default values. */
  evidence: Record<string, Record<string, number>>;
  /** Buildings missing from the basemap that another open survey supplied, and why others were turned away. */
  supplement: { added: number; rejected: Record<string, number> };
  roadCount: number;
  waterCount: number;
};

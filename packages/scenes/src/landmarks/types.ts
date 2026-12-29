import type { Family } from "@somewhere/shared";
import type { REGIONS } from "../region.ts";
import type { SculptOp } from "./sculpt.ts";

/** A point in a record's own frame: metres right (x) and toward the viewer (z) of its anchor. */
export type XZ = readonly [x: number, z: number];
export type XYZ = readonly [x: number, y: number, z: number];

/** What a surface is made of. Every finish maps to one surface kind in the shader. */
export type Finish = "plain" | "ashlar" | "blocks" | "rubble" | "rock" | "marble" | "bronze" | "paving" | "lawn" | "slate" | "metal" | "tile" | "roof" | "lacquer" | "inscribed" | "brick" | "setts";
export type Skin = { color: string; finish: Finish };

/** One storey of an arcaded wall, round or oval in plan. */
export type ArcadeStorey = {
  y0: number;
  y1: number;
  /** Outer face of the arches. */
  r: number;
  /** Wall behind the arches. Leave out to see straight through. */
  core?: number;
  bays: number;
  /** Share of each bay that is open, 0..1. */
  open: number;
  /** Free columns stand at the front; engaged ones are half sunk into the wall. */
  columns: "free" | "engaged" | "none";
  columnR?: number;
  depth: number;
  /** Bottom of the openings above the storey floor. */
  sill?: number;
  /** Straight-headed openings instead of arches. */
  square?: boolean;
  cornice?: number;
};

/** One storey of a wall that follows an oval. Openings are measured in metres. */
export type OvalStorey = {
  y0: number;
  y1: number;
  /** `spring` is where the arch begins (or the lintel lies), above the storey's floor. `every` 2 opens each second bay. */
  open?: { w: number; spring: number; sill?: number; square?: boolean; every?: number; first?: number; trim?: number };
  /** Something behind the openings. Leave out to see through the wall. */
  back?: { depth: number; skin: Skin };
  /** Half columns or flat pilasters on every pier. */
  order?: { style: "tuscan" | "ionic" | "corinthian" | "pilaster"; r: number; plinth?: number };
  cornice?: number;
  lip?: number;
  /** Stone brackets in a row, `y` above the storey's floor. */
  brackets?: { y: number; count: number; size: number };
  holes?: { count: number; color: string };
};

export type Part =
  /** A level block with a walkable top. */
  | { shape: "terrace"; from: XZ; to: XZ; y0: number; y1: number; side: Skin; top: Skin; beds?: Array<{ from: XZ; to: XZ }>; walk?: boolean }
  /** Stairs climbing from `foot` to `head` across `half` metres either side. */
  | { shape: "flight"; foot: XZ; head: XZ; half: number; y0: number; y1: number; steps: number; skin: Skin }
  /** Any outline pulled straight up. */
  | { shape: "prism"; ring: XZ[]; y0: number; y1: number; side: Skin; top?: Skin; bands?: Array<{ y: number; h: number; out: number; skin?: Skin }>; solid?: boolean; taper?: number }
  /** A row of classical columns, optionally carrying an entablature. */
  | { shape: "colonnade"; from: XZ; to: XZ; count: number; y0: number; y1: number; r: number; order: "ionic" | "plain"; skin: Skin; fluted?: boolean; beam?: { h: number; d: number } }
  /** Turned on a wheel: domes, drums, finials. Profile runs from the bottom up. */
  | { shape: "turned"; at: XZ; profile: Array<readonly [r: number, y: number]>; sides?: number; skin: Skin; solid?: number; ribs?: number; ribColor?: string }
  /** Rings of arches stacked on each other, with an optional lean of the whole stack. */
  | { shape: "arcade"; at: XZ; storeys: ArcadeStorey[]; squash?: number; skin: Skin; shade: string; column?: Skin; lean?: { deg: number; toward: XZ; pivotY: number }; solid: number; crown?: number }
  /**
   * A thick wall of arches along an oval, whole or only as far as it still stands. All bays are equally wide; bay 0 is centred on +x
   * and they run toward +z. `r` is the outer face, or with `inward` the face that looks to the middle.
   */
  | {
      shape: "ovalwall"; at: XZ; r: readonly [x: number, z: number]; bays: number; from: number; to: number; storeys: OvalStorey[]; thick: number;
      skin: Skin; trim?: Skin; broken?: Skin; inward?: boolean;
      /** Broken top edge: heights at bay positions, and how uneven the break is. */
      cut?: Array<readonly [bay: number, y: number]>; ragged?: number;
      /** Vaulted passage behind the wall, and over how many storeys it survives. How deep the broken ends reach. */
      passage?: { w: number; floors: number }; ends?: number;
      /** Bays whose ground arch can be walked through. */
      doors?: number[]; solid?: boolean;
    }
  /** Rising ground between two ovals: seats, stands, ruined vaults. Rows run from the inner oval (0) to the outer (1). */
  | {
      shape: "bowl"; at: XZ; inner: readonly [x: number, z: number]; outer: readonly [x: number, z: number]; bays: number;
      rows: Array<readonly [t: number, y: number]>; foot: number; skin: Skin; wall: Skin; rough?: number; gaps?: number[];
      fins?: Array<{ from: readonly [t: number, y: number]; to: readonly [t: number, y: number]; foot: number; thick: number; every?: number; rough: number; skin: Skin }>;
    }
  /** A straight thick wall pierced by round arches. `at` is measured from `from`. */
  | { shape: "gateway"; from: XZ; to: XZ; y0: number; y1: number; thick: number; openings: Array<{ at: number; w: number; spring: number }>; skin: Skin; inner?: Skin }
  /** Openings, panels or pilasters repeated along a wall. */
  | { shape: "bays"; from: XZ; to: XZ; count: number; y0: number; h: number; w: number; arch?: boolean; glass: string; frame: Skin; depth?: number; out?: number }
  /** A roof with two slopes over an oriented box. `along` is the ridge direction. */
  | { shape: "gable"; from: XZ; to: XZ; half: number; y0: number; rise: number; skin: Skin; end: Skin }
  /** Modelled in the round from soft primitives: people, statues, boulders. */
  | { shape: "sculpt"; at: XYZ; turnDeg?: number; cell: number; ops: SculptOp[]; finish: Finish; solid?: { r: number } | { ring: XZ[] }; seed?: number }
  /** Bedded rock standing under an edge, course by course. */
  | { shape: "strata"; ring: XZ[]; top: number; courses: Array<{ h: number; out: number; color: string }>; cap: Skin; seed: number; rough: number }
  /** Posts and rails, or a low wall, following a line. Blocks the walker exactly where it is drawn. */
  | { shape: "guard"; line: XZ[]; y: number[]; h: number; style: "rail" | "wall"; skin: Skin; every?: number; thick?: number }
  /** A walkable level without geometry of its own. */
  | { shape: "deck"; from: XZ; to: XZ; half: number; y0: number; y1: number }
  /** A battered bank or ramp face: a strip rising from one line to another. */
  | { shape: "bank"; foot: XZ[]; head: XZ[]; y0: number; y1: number; skin: Skin; solid?: boolean }
  /** Loose stones scattered in a strip, never where people walk. */
  | { shape: "scatter"; ring: XZ[]; y: number; count: number; size: readonly [number, number]; skin: Skin; seed: number }
  /** Gates standing one behind another along a walk, each a little different: two posts, a tie beam and a curved lintel. */
  | {
      shape: "gates"; line: XYZ[]; count: number;
      /** Post centres either side of the walk, height to the top of the lintel, post radius. */
      half: number; h: number; r: number;
      colors: string[]; dark: string; foot: number; over: number;
      /** Carved writing on the side seen when walking back from the far end. */
      written?: boolean; plaque?: boolean; seed: number;
      /** Stand so close together that nobody slips out between them. */
      closed?: boolean;
    }
  /** A paved walk that climbs and bends with its line. */
  | { shape: "path"; line: XYZ[]; half: number; skin: Skin }
  /** An open iron tower on four splayed legs. Each station gives a height, how far out the legs stand there, and how wide each leg is. */
  | {
      shape: "ironwork"; at: XZ; legs: Array<readonly [y: number, out: number, leg: number]>;
      skin: Skin;
      /** Decorative arches between the legs: radius to the inner curve, height of its centre, depth of the band. */
      arch?: { r: number; y: number; band: number; top: number };
      /** Square galleries with a well through the middle. */
      decks: Array<{ y: number; half: number; well: number; h: number; rail: number }>;
      bar: number;
    }
  /** A stretch of wall with a deep pointed niche in it, framed by a thin inlaid border. The niche narrows to a flat back. */
  | {
      shape: "iwan"; from: XZ; to: XZ; y0: number; y1: number;
      /** Clear width of the opening, height where the arch begins, and rise of the arch above that. */
      w: number; spring: number; rise: number; depth: number; sill?: number;
      skin: Skin; inner: Skin; border?: string; door?: string;
    }
  /** Still water in a stone kerb. It mirrors what stands around it. */
  | { shape: "pool"; ring: XZ[]; y: number; kerb: number; skin: Skin }
  /** A fortress wall whose top may climb with the land. Merlons with forked tops stand along its left side, looking from `from` to `to` they face +z. */
  | {
      shape: "rampart"; from: XZ; to: XZ; y0: number; top: readonly [number, number]; thick: number; skin: Skin; trim: Skin;
      merlon: { w: number; h: number; gap: number; thick: number };
    }
  /** A dome covered in raised, coloured gores. The profile runs from the neck up to the tip. */
  | {
      shape: "onion"; at: XZ; profile: Array<readonly [r: number, y: number]>; colors: string[];
      pattern: "ribs" | "twist" | "zigzag" | "studs";
      /** How many gores, bands or studs go round; how many turns they make on the way up; how far they stand out. */
      gores: number; turns?: number; relief: number;
    }
  /** Small arched gables standing in a ring, each with a sunken field. `keel` draws the arch up to a point. */
  | { shape: "gablets"; at: XZ; r: number; y: number; count: number; w: number; h: number; depth: number; skin: Skin; field: Skin; keel?: boolean; turnDeg?: number }
  /** A clock face with Roman numerals and two hands, looking along `toward`. */
  | { shape: "clock"; at: XYZ; toward: XZ; r: number; dial: string; gilt: string; time: readonly [hour: number, minute: number] }
  /** A five-pointed star cut in facets, its edges bound in metal. It looks along `toward`. */
  | { shape: "star"; at: XYZ; toward: XZ; r: number; depth: number; color: string; edge: Skin }
  /** Real props from the kit, at a height the ground alone does not know. */
  | { shape: "props"; kind: string; at: Array<readonly [x: number, y: number, z: number, scale?: number, yawDeg?: number]>; color?: string; solid?: number };

export type Zone = {
  ring: XZ[];
  /** What the ordinary generator leaves out here. "trees" means anything taller than grass; "plants" means everything. */
  no: Array<"plants" | "trees" | "paths" | "walls" | "water">;
};

export type Landscape = {
  /** Geographic box the bedding is known for. */
  bounds: { south: number; north: number; west: number; east: number };
  /** Rock from the bottom up: each colour holds until its elevation in metres. */
  strata: Array<{ to: number; color: string }>;
  /** Exponential haze per metre. Big views need thin air. */
  haze: number;
  /** Steeper ground than this rise per metre is not walked on. */
  maxSlope: number;
  /** Which of the generator's regional palettes suits this country better than its latitude suggests. */
  region: keyof typeof REGIONS;
};

/**
 * One authored landmark. A record is found by where it is, never by a name or by how the visitor got there, and it
 * brings everything it needs: the generator has no knowledge of any particular place.
 */
export type LandmarkRecord = {
  id: string;
  /** Raise when geometry, colliders or zones change. */
  version: number;
  family: Family;
  /** Stable identities of the real thing. */
  identity: { wikidata: string; osm: string[] };
  anchor: { lat: number; lon: number };
  /** Degrees the record's frame is turned clockwise from east = x, south = z. */
  turnDeg: number;
  /** Nothing in the record reaches further than this from the anchor. */
  radius: number;
  /** Height above sea level of y = 0. */
  datum: number;
  /** Ordinary shells this record stands in for: by survey id, or by lying inside an outline traced from the survey. */
  replaces: { ids: string[]; within: XZ[][] };
  zones: Zone[];
  /** Ground brought to a level, easing back to the terrain over `ease` metres. */
  levels: Array<{ ring: XZ[]; y: number; ease: number }>;
  /** Ground brought to a walk that climbs: level across `half` metres either side, then easing back over `ease`. */
  grades?: Array<{ line: XYZ[]; half: number; ease: number }>;
  paint: Array<{ ring: XZ[]; ground: "lawn" | "wood" | "sand" | "paved" }>;
  /** Woodland denser and of other kinds than the generator would plant by itself. Paths, walls and houses still keep it out. */
  forests?: Array<{ ring: XZ[]; trees: Array<readonly [kind: "round" | "broad" | "conifer", share: number]>; leaf: string[] }>;
  parts: Part[];
  /** Compass bearing and altitude of the light for rooms that open here. */
  sun?: { bearing: number; altitude: number };
  /** Clearer air than usual, where the horizon is part of the sight. */
  haze?: number;
  credits: string[];
};

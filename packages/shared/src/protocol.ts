import type { Arrival } from "./destinations/destinations.ts";
import type { AvatarSpec } from "./avatar.ts";
import type { MoveState } from "./movement.ts";
import type { Prop, PropKind, Refusal } from "./props.ts";
import type { Ride, RideKind } from "./rides.ts";
import type { WorldOrigin, WorldPins } from "./types.ts";

export const MAX_PLAYERS = 4;
/** No 0/O, 1/I/L: codes are read aloud across a table. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const cleanCode = (v: string) => [...v.toUpperCase()].filter((c) => CODE_ALPHABET.includes(c)).slice(0, 5).join("");

export const EMOTE_KINDS = [
  "wave", "laugh", "heart", "point", "peace", "cheer", "blow",
  "happy", "surprise", "blush", "sad", "rain", "angry", "sleepy", "think", "idea", "sing", "starry",
] as const;
export type EmoteKind = (typeof EMOTE_KINDS)[number];

export type PlayerInfo = { id: string; name: string; avatar: AvatarSpec; host: boolean; online: boolean; x: number; z: number; yaw: number; here: boolean; y: number };

/** Where the tripod stands. Everyone renders the postcard from exactly this. */
export type Shot = { x: number; y: number; z: number; tx: number; ty: number; tz: number; fov: number; filter: number; stamp: boolean };
export type PhotoState = { id: string; by: string; shot: Shot; joined: string[]; countAt: number | null };

export type ClientMessage =
  | { t: "host"; name: string; avatar: AvatarSpec; place: { lat: number; lon: number; label: string }; destination?: string; gen: string }
  | { t: "join"; code: string; name: string; avatar: AvatarSpec; gen: string }
  | { t: "resume"; code: string; token: string; gen: string }
  /** The place has loaded. A host proposes where to stand; a guest is put beside the host. */
  | { t: "ready"; x: number; z: number; yaw: number }
  /** Runs of identical ticks: [mx * 127, mz * 127, jog, count]. */
  | { t: "move"; e: number; seq: number; runs: Array<[number, number, 0 | 1, number]> }
  | { t: "emote"; kind: EmoteKind }
  | { t: "point"; x: number; y: number; z: number }
  /** Something typed for everyone here. The room passes it on and forgets it. */
  | { t: "say"; ref: number; text: string }
  | { t: "place"; ref: number; kind: PropKind; x: number; z: number; yaw: number; id?: string }
  | { t: "remove"; ref: number; id: string }
  | { t: "candles"; id: string; lit: boolean }
  /** Bring out a ride and climb on, climb on one that is here, get off, or put our own away. */
  | { t: "ride"; act: "call"; kind: RideKind }
  | { t: "ride"; act: "on"; id: string }
  | { t: "ride"; act: "off" | "away" }
  | { t: "together"; on: boolean }
  | { t: "night"; on: boolean }
  | { t: "photo"; act: "plant" | "aim"; shot: Shot }
  /** The view at the click itself, which is the one the picture is taken from. */
  | { t: "photo"; act: "count"; shot?: Shot }
  | { t: "photo"; act: "join" | "decline" | "cancel" }
  /** The host takes everyone somewhere else. The room keeps its code. */
  | { t: "travel"; place: { lat: number; lon: number; label: string }; destination?: string }
  | { t: "ping"; c: number }
  | { t: "leave" };

export type RoomError = "missing" | "full" | "version" | "place" | "slow" | "server" | "moved" | "busy";

export type ServerMessage =
  | { t: "welcome"; you: string; token: string; code: string; origin: WorldOrigin; pins: WorldPins; spawn: { x: number; z: number; yaw: number } | null; arrival: Arrival | null; state: MoveState | null; epoch: number; players: PlayerInfo[]; props: Prop[]; rides: Ride[]; together: boolean; night: boolean; photo: PhotoState | null; now: number }
  | { t: "error"; code: RoomError }
  /** The room now stands somewhere else. Each player comes back to it with the seat they already hold. */
  | { t: "travel"; label: string }
  /** The trip could not be made, and nobody has moved. */
  | { t: "stay"; code: RoomError }
  | { t: "joined"; player: PlayerInfo; arriving: boolean }
  | { t: "gone"; id: string; name: string }
  | { t: "online"; id: string; online: boolean }
  | { t: "host"; id: string }
  /** Stand exactly here. Moves from an older epoch are void. */
  | { t: "warp"; epoch: number; s: MoveState; arrive: boolean }
  | { t: "ack"; e: number; seq: number; s: MoveState }
  /** `y` is the height of the feet, and `vy` how fast they are falling: 0 for anybody who stands. */
  | { t: "snap"; now: number; p: Array<[id: string, x: number, z: number, yaw: number, speed: number, y: number, vy: number]> }
  | { t: "emote"; id: string; kind: EmoteKind }
  | { t: "point"; id: string; x: number; y: number; z: number }
  /** `ref` comes back only to whoever said it, so they know it got through. */
  | { t: "say"; id: string; text: string; ref?: number }
  | { t: "unsaid"; ref: number; reason: "slow" | "unfit" }
  | { t: "prop"; prop: Prop; ref?: number }
  | { t: "unprop"; id: string }
  /** New, moved, or with somebody else on it. Whoever got on or off is warped to match. */
  | { t: "ride"; ride: Ride }
  | { t: "unride"; id: string }
  | { t: "refused"; ref: number; reason: Refusal }
  | { t: "candles"; id: string; lit: boolean; by: string }
  | { t: "together"; on: boolean }
  /** Night falls, or morning comes, for everyone at once. */
  | { t: "night"; on: boolean; by: string }
  | { t: "photo"; photo: PhotoState | null; why?: string }
  /** Exactly how everyone stood when the picture was taken, so every postcard matches. A pose is there only if they chose one. */
  | { t: "shutter"; now: number; photo: PhotoState; p: Array<[id: string, x: number, z: number, yaw: number, pose: EmoteKind | null, speed: number, y: number, vy: number]> }
  | { t: "pong"; c: number; now: number };

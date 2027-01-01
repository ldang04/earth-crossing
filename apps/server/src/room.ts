import { randomBytes } from "node:crypto";
import {
  CHAT_MAX, CODE_ALPHABET, CollisionWorld, EMOTE_KINDS, MAX_PLAYERS, MAX_RIDES, PROP_KINDS, PROP_SPECS, RIDES, RIDE_KINDS, RIDE_REACH, TICK, chatLength, chunkCoord, chunkKey, cleanChat, judge, parked, parkedCircles, sanitizeAvatar, sanitizeName, seatOf, solidCircles, standing, stepMovement, worldPose,
  type AvatarSpec, type Arrival, type ClientMessage, type EmoteKind, type MoveState, type PhotoState, type PlayerInfo, type Prop, type Ride, type ServerMessage, type Shot, type WorldOrigin, type WorldPins,
} from "@somewhere/shared";
import type { BuildChunk } from "./collision.ts";
import { Bucket } from "./limits.ts";

/** A dropped player keeps their place for this long. */
export const SEAT_MS = 60_000;
const COUNT_MS = 3300;
const SNAP_MS = 66;
/** Seconds of saved-up walking accepted at once after a hiccup. */
const BURST = 1.5;
/** A faller who has said nothing for this long is brought down by the room, so nobody is left hanging in the air. */
const HUSH_MS = 1000;
const STILL = { mx: 0, mz: 0, jog: false };
/** Longer than any fall there is. */
const LONGEST = 120 / TICK;

export type Send = (m: ServerMessage) => void;
type RideAsk = Extract<ClientMessage, { t: "ride" }>;
type Runs = Extract<ClientMessage, { t: "move" }>["runs"];

type Player = {
  id: string;
  token: string;
  name: string;
  avatar: AvatarSpec;
  send: Send | null;
  joinedAt: number;
  leftAt: number;
  /** Set once their world has loaded and they are standing in it. */
  here: boolean;
  /** A host's proposed spawn, waiting for the server's copy of the street. */
  proposal: { x: number; z: number; yaw: number } | null;
  s: MoveState;
  epoch: number;
  queue: Array<{ seq: number; runs: Runs }>;
  budget: number;
  /** When they last moved of their own accord. */
  heardAt: number;
  pose: EmoteKind | null;
  emoteAt: number;
  /** Getting on and off: as quick as anybody can press, and no quicker. */
  hops: Bucket;
  /** What they asked for while they were in the air, or not yet standing here. */
  wish: RideAsk | null;
  /** A few messages at once, then about one a second. */
  talk: Bucket;
};

const num = (v: unknown, limit = 1e6): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= limit;
const id = (n = 6) => randomBytes(n).toString("base64url");
export const makeCode = () => [...randomBytes(5)].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");

function cleanShot(v: unknown): Shot | null {
  const s = v as Shot | null;
  if (!s || ![s.x, s.y, s.z, s.tx, s.ty, s.tz].every((n) => num(n)) || !num(s.fov, 90) || s.fov < 8) return null;
  return { x: s.x, y: s.y, z: s.z, tx: s.tx, ty: s.ty, tz: s.tz, fov: s.fov, filter: num(s.filter, 3) ? Math.max(0, Math.round(s.filter)) : 0, stamp: s.stamp === true };
}

/** One private place and the people in it. Everything lives in memory and disappears with the last visitor. */
export class Room {
  readonly players = new Map<string, Player>();
  readonly props = new Map<string, Prop>();
  readonly rides = new Map<string, Ride>();
  readonly world = new CollisionWorld();
  host = "";
  together = true;
  night = false;
  photo: PhotoState | null = null;
  private loading = new Set<string>();
  private retryAt = new Map<string, number>();
  private solids: Array<[number, number, number]> = [];
  private lastTick: number;
  private lastSnap = 0;
  private waiting: Array<() => void> = [];

  constructor(readonly code: string, readonly origin: WorldOrigin, readonly pins: WorldPins, private build: BuildChunk, private now: () => number = Date.now, readonly arrival: Arrival | null = null) {
    this.lastTick = now();
  }

  private info(p: Player): PlayerInfo {
    return { id: p.id, name: p.name, avatar: p.avatar, host: p.id === this.host, online: p.send !== null, x: p.s.x, z: p.s.z, yaw: p.s.yaw, here: p.here, y: p.s.y };
  }
  private all(m: ServerMessage, except?: Player) {
    for (const p of this.players.values()) if (p !== except) p.send?.(m);
  }
  get full() {
    return this.players.size >= MAX_PLAYERS;
  }
  get empty() {
    return this.players.size === 0;
  }

  private welcome(p: Player) {
    const host = this.players.get(this.host);
    p.send?.({
      t: "welcome", you: p.id, token: p.token, code: this.code, origin: this.origin, pins: this.pins,
      spawn: p.here ? null : host && host !== p ? { x: host.s.x, z: host.s.z, yaw: host.s.yaw } : null,
      arrival: this.arrival, state: p.here ? { ...p.s } : null, epoch: p.epoch, players: [...this.players.values()].map((q) => this.info(q)),
      props: [...this.props.values()], rides: [...this.rides.values()], together: this.together, night: this.night, photo: this.photo, now: this.now(),
    });
  }

  join(name: unknown, avatar: unknown, send: Send): string {
    const p: Player = {
      id: id(), token: id(18), name: sanitizeName(name), avatar: sanitizeAvatar(avatar), send, joinedAt: this.now(), leftAt: 0, here: false, proposal: null,
      s: { x: 0, z: 0, vx: 0, vz: 0, yaw: 0, y: 0, vy: 0 }, epoch: 0, queue: [], budget: 0, heardAt: 0, pose: null, emoteAt: 0, hops: new Bucket(6, 3, this.now), wish: null, talk: new Bucket(4, 1, this.now),
    };
    this.players.set(p.id, p);
    if (!this.host) this.host = p.id;
    this.want();
    if (p.id === this.host || this.players.get(this.host)?.here) this.welcome(p);
    // A friend with a quick finger waits until there is somebody to stand beside.
    else this.waiting.push(() => this.players.has(p.id) && this.welcome(p));
    return p.id;
  }

  /** Everyone moves here from another room, in the seats they already hold. Their decorations stay behind. */
  adopt(from: Room) {
    this.host = from.host;
    this.together = from.together;
    this.night = from.night;
    const everyone = [...from.players.values()];
    from.players.clear();
    for (const p of everyone) {
      const { send } = p;
      this.players.set(p.id, { ...p, send: null, leftAt: send ? this.now() : p.leftAt, here: false, proposal: null, s: { x: 0, z: 0, vx: 0, vz: 0, yaw: 0, y: 0, vy: 0 }, epoch: 0, queue: [], budget: 0, heardAt: 0, pose: null, wish: null });
      send?.({ t: "travel", label: this.origin.label });
    }
    this.want();
  }

  resume(token: string, send: Send): string | null {
    const p = [...this.players.values()].find((q) => q.token === token);
    if (!p) return null;
    // The same seat opened in a second window: the first one bows out.
    p.send?.({ t: "error", code: "moved" });
    p.send = send;
    p.leftAt = 0;
    p.queue = [];
    p.epoch++;
    // Whoever left in the middle of a fall comes back at the bottom of it.
    this.descend(p, LONGEST);
    p.s.vx = p.s.vz = 0;
    if (p.here || p.id === this.host || this.players.get(this.host)?.here) this.welcome(p);
    else this.waiting.push(() => this.holds(p.id, send) && this.welcome(p));
    this.all({ t: "online", id: p.id, online: true }, p);
    return p.id;
  }

  /** Lets somebody fall without steering, for as long as they are in the air. */
  private descend(p: Player, ticks: number) {
    if (!this.ready(p.s.x, p.s.z)) return;
    for (let i = 0; i < ticks && p.s.vy !== 0; i++) stepMovement(p.s, STILL, this.world, this.solids, this.steers(p));
  }

  holds(playerId: string, send: Send) {
    return this.players.get(playerId)?.send === send;
  }

  /** The connection dropped. The seat stays warm. */
  drop(playerId: string, send: Send) {
    const p = this.players.get(playerId);
    if (!p || p.send !== send) return;
    p.send = null;
    p.leftAt = this.now();
    p.queue = [];
    p.wish = null;
    this.alight(p);
    this.all({ t: "online", id: p.id, online: false });
    this.unphoto(p);
  }

  leave(playerId: string) {
    const p = this.players.get(playerId);
    if (!p) return;
    this.alight(p);
    this.players.delete(playerId);
    for (const ride of [...this.rides.values()]) if (ride.by === p.id && parked(ride)) this.fold(ride);
    this.unphoto(p);
    this.all({ t: "gone", id: p.id, name: p.name });
    if (p.id !== this.host) return;
    const heir = [...this.players.values()].sort((a, b) => Number(b.send !== null) - Number(a.send !== null) || Number(b.here) - Number(a.here) || a.joinedAt - b.joinedAt)[0];
    this.host = heir?.id ?? "";
    if (!heir) return;
    this.all({ t: "host", id: heir.id });
    this.release();
  }

  private release() {
    for (const go of this.waiting.splice(0)) go();
  }

  private unphoto(p: Player) {
    const photo = this.photo;
    if (!photo || !photo.joined.includes(p.id)) return;
    if (photo.by === p.id || photo.countAt !== null) {
      this.photo = photo.by === p.id ? null : { ...photo, joined: photo.joined.filter((x) => x !== p.id), countAt: null };
      this.all({ t: "photo", photo: this.photo, why: `${p.name} stepped away` });
    } else {
      this.photo = { ...photo, joined: photo.joined.filter((x) => x !== p.id) };
      this.all({ t: "photo", photo: this.photo });
    }
  }

  /** Streets around everybody, wherever they have wandered, and nothing else. */
  private want() {
    const wanted = new Set<string>();
    const load: Array<[number, number]> = [];
    for (const p of this.players.values()) {
      for (const ox of [-300, 0, 300]) for (const oz of [-300, 0, 300]) {
        const cx = chunkCoord(p.s.x + ox);
        const cz = chunkCoord(p.s.z + oz);
        const key = chunkKey(cx, cz);
        if (wanted.has(key)) continue;
        wanted.add(key);
        if (!this.world.has(cx, cz) && !this.loading.has(key) && (this.retryAt.get(key) ?? 0) < this.now()) load.push([cx, cz]);
      }
    }
    for (const [cx, cz] of load) {
      const key = chunkKey(cx, cz);
      this.loading.add(key);
      this.build(cx, cz, this.origin, this.pins)
        .then((payload) => this.world.add(payload), () => this.retryAt.set(key, this.now() + 3000))
        .finally(() => this.loading.delete(key));
    }
    for (const key of this.world.keys()) {
      const [cx, cz] = key.split(",").map(Number);
      const near = [...this.players.values()].some((p) => Math.abs((cx + 0.5) * 1000 - p.s.x) < 1100 && Math.abs((cz + 0.5) * 1000 - p.s.z) < 1100);
      if (!near && !wanted.has(key)) this.world.remove(cx, cz);
    }
  }
  private ready(x: number, z: number) {
    for (const ox of [-62, 62]) for (const oz of [-62, 62]) if (!this.world.hasAt(x + ox, z + oz)) return false;
    return true;
  }

  private open(x: number, z: number, r = 0.42) {
    return this.world.hasAt(x, z) && !this.world.blocked(x, z, r) && !this.solids.some((c) => Math.hypot(c[0] - x, c[1] - z) < r + c[2]);
  }

  /** A clear spot about two metres from the host, in front of them when possible, facing them. */
  private beside(host: Player, guest: Player) {
    const { x, z, yaw, y } = host.s;
    const others = [...this.players.values()].filter((q) => q.here && q !== guest);
    for (const r of [2.1, 1.5, 2.8, 3.8, 5]) {
      for (const turn of [0.6, -0.6, 1.3, -1.3, 2, -2, 0, 2.7, -2.7, Math.PI]) {
        const px = x + Math.sin(yaw + turn) * r;
        const pz = z + Math.cos(yaw + turn) * r;
        if (!this.open(px, pz) || !this.open((px + x) / 2, (pz + z) / 2, 0.2)) continue;
        if (Math.abs(this.world.height(px, pz) - y) > 1.2 || this.world.face(px, pz)) continue;
        if (others.some((q) => Math.hypot(q.s.x - px, q.s.z - pz) < 0.9)) continue;
        return { x: px, z: pz, yaw: Math.atan2(x - px, z - pz) };
      }
    }
    // Friends pass through each other, so standing together always works.
    return { x, z, yaw: yaw + Math.PI };
  }

  private arrive(p: Player, at: { x: number; z: number; yaw: number }, warp: boolean) {
    p.s = standing(this.world, at.x, at.z, at.yaw);
    p.here = true;
    p.proposal = null;
    if (warp) {
      p.epoch++;
      p.queue = [];
      p.send?.({ t: "warp", epoch: p.epoch, s: { ...p.s }, arrive: true });
    }
    this.all({ t: "joined", player: this.info(p), arriving: true }, p);
    if (p.id === this.host) this.release();
  }

  private settle(p: Player) {
    const at = p.proposal!;
    if (!this.ready(at.x, at.z)) return;
    const host = this.players.get(this.host);
    if (host && host !== p && host.here) {
      // A host in mid-air is waited for: there is somewhere to stand beside them once they land.
      if (host.s.vy === 0) this.arrive(p, this.beside(host, p), true);
      return;
    }
    if (host !== p) return;
    if (this.open(at.x, at.z, 0.3)) return this.arrive(p, at, false);
    for (let r = 1; r < 60; r += 1.5) for (let a = 0; a < 6.28; a += 0.5) {
      const x = at.x + Math.cos(a) * r;
      const z = at.z + Math.sin(a) * r;
      if (this.open(x, z)) return this.arrive(p, { x, z, yaw: at.yaw }, true);
    }
  }

  // Rides

  private fence() {
    this.solids = [...solidCircles(this.props), ...parkedCircles(this.rides.values())];
  }
  /** What somebody is steering. Whoever sits behind steers nothing and goes where they are taken. */
  private steers(p: Player) {
    const at = seatOf(this.rides.values(), p.id);
    return at?.seat === 0 ? RIDES[at.ride.kind] : null;
  }
  private tell(ride: Ride) {
    this.fence();
    this.all({ t: "ride", ride });
  }
  private fold(ride: Ride) {
    this.rides.delete(ride.id);
    this.fence();
    this.all({ t: "unride", id: ride.id });
  }
  /** Other rules of movement apply from here on, so steps made under the old ones no longer count. */
  private reseat(p: Player, s: MoveState) {
    p.s = { ...s };
    p.epoch++;
    p.queue = [];
    p.heardAt = this.now();
    p.send?.({ t: "warp", epoch: p.epoch, s: { ...p.s }, arrive: false });
  }

  /** Off, and onto their own feet beside it. What they rode stays there, or goes on with whoever else is on it. */
  private alight(p: Player) {
    const at = seatOf(this.rides.values(), p.id);
    if (!at) return;
    const { ride, seat } = at;
    const { x, z, yaw, y, vy } = p.s;
    ride.riders[seat] = null;
    // With nobody in front, whoever sat behind takes the handlebars.
    const heir = seat === 0 ? this.players.get(ride.riders.find((r) => r !== null) ?? "") : undefined;
    if (heir) ride.riders = ride.riders.map((_, i) => (i === 0 ? heir.id : null));
    Object.assign(ride, { x, z, yaw });
    this.tell(ride);
    if (heir) this.reseat(heir, p.s);
    if (vy !== 0) return this.reseat(p, p.s);
    const back = RIDES[ride.kind].reach + 0.5;
    const along = seat > 0 ? -0.6 : 0;
    const spots = [[0.75, along], [-0.75, along], [0.95, along - 0.5], [-0.95, along - 0.5], [0, -back], [0, back]]
      .map(([side, ahead]) => ({ x: x + Math.cos(yaw) * side + Math.sin(yaw) * ahead, z: z - Math.sin(yaw) * side + Math.cos(yaw) * ahead }))
      .filter((s) => this.open(s.x, s.z, 0.38) && !this.world.inWater(s.x, s.z) && !this.world.face(s.x, s.z) && Math.abs(this.world.height(s.x, s.z) - y) < 0.6);
    // Somewhere nobody is standing yet, if there is such a place.
    const others = [...this.players.values()].filter((q) => q !== p && q.here);
    const spot = spots.find((s) => others.every((q) => Math.hypot(q.s.x - s.x, q.s.z - s.z) > 0.7)) ?? spots[0];
    if (spot) return this.reseat(p, standing(this.world, spot.x, spot.z, yaw));
    // Hemmed in on every side: they stand where they sat, and the first step takes them clear.
    this.reseat(p, { ...p.s, vx: 0, vz: 0 });
  }

  private mount(p: Player, ride: Ride) {
    const driver = this.players.get(ride.riders[0] ?? "");
    ride.riders[ride.riders.indexOf(null)] = p.id;
    this.tell(ride);
    this.reseat(p, driver ? driver.s : standing(this.world, ride.x, ride.z, ride.yaw));
  }

  /** Nobody changes horses in mid-air, or before their street is here. They do as soon as they can. */
  private grant(p: Player) {
    const m = p.wish;
    if (!m || !p.here || p.s.vy !== 0 || !this.ready(p.s.x, p.s.z)) return;
    p.wish = null;
    this.onRide(p, m);
  }
  private onRide(p: Player, m: RideAsk) {
    const at = seatOf(this.rides.values(), p.id);
    if (m.act === "off") {
      if (!at) return;
      return this.alight(p);
    }
    if (m.act === "away") {
      for (const ride of [...this.rides.values()]) if (ride.by === p.id && parked(ride)) this.fold(ride);
      return;
    }
    if (m.act === "on") {
      const ride = this.rides.get(String(m.id));
      if (at || !ride || !ride.riders.includes(null)) return;
      const w = this.players.get(ride.riders[0] ?? "")?.s ?? ride;
      if (Math.hypot(w.x - p.s.x, w.z - p.s.z) > RIDE_REACH + 1 || Math.abs(this.world.height(w.x, w.z) - p.s.y) > 1.5) return;
      return this.mount(p, ride);
    }
    if (m.act !== "call" || !RIDE_KINDS.includes(m.kind)) return;
    const { x, z, yaw } = p.s;
    if (at) this.alight(p);
    for (const ride of [...this.rides.values()]) if (ride.by === p.id && parked(ride)) this.fold(ride);
    if (this.rides.size >= MAX_RIDES) {
      const spare = [...this.rides.values()].find(parked);
      if (!spare) return;
      this.fold(spare);
    }
    const ride: Ride = { id: id(), kind: m.kind, by: p.id, x, z, yaw, riders: Array.from({ length: RIDES[m.kind].seats }, () => null) };
    this.rides.set(ride.id, ride);
    this.mount(p, ride);
  }

  tick() {
    const now = this.now();
    const dt = Math.min(1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    for (const p of [...this.players.values()]) if (!p.send && now - p.leftAt > SEAT_MS) this.leave(p.id);
    this.want();
    for (const p of this.players.values()) {
      if (p.proposal) this.settle(p);
      const clear = p.here && this.ready(p.s.x, p.s.z);
      // While the street is still loading here, walking is held, never lost.
      p.budget = Math.min(p.budget + dt / TICK * 1.04, clear ? BURST / TICK : 20 / TICK);
      if (!clear || (seatOf(this.rides.values(), p.id)?.seat ?? 0) > 0) continue;
      const ride = this.steers(p);
      if (p.queue.length) p.heardAt = now;
      else if (!p.send || now - p.heardAt > HUSH_MS) this.descend(p, Math.round(dt / TICK));
      let acked = -1;
      while (p.queue.length && p.budget >= 1) {
        const m = p.queue.shift()!;
        for (const [mx, mz, jog, n] of m.runs) {
          const input = { mx: mx / 127, mz: mz / 127, jog: jog === 1 };
          // Walking off ends a held pose. Steps still queued from just before it do not.
          if (p.pose && (mx || mz) && now - p.emoteAt > 250) p.pose = null;
          for (let i = 0; i < n && p.budget >= 1; i++, p.budget--) stepMovement(p.s, input, this.world, this.solids, ride);
        }
        acked = m.seq;
      }
      if (acked >= 0) p.send?.({ t: "ack", e: p.epoch, seq: acked, s: { ...p.s } });
    }
    for (const { riders } of this.rides.values()) {
      const driver = this.players.get(riders[0] ?? "");
      for (const r of riders.slice(1)) {
        const p = this.players.get(r ?? "");
        if (p && driver) p.s = { ...driver.s };
      }
    }
    // Whatever was walked before they asked comes first.
    for (const p of this.players.values()) if (!p.queue.length) this.grant(p);
    if (this.photo?.countAt && now >= this.photo.countAt) this.shutter();
    if (now - this.lastSnap >= SNAP_MS - 5 && this.players.size > 1) {
      this.lastSnap = now;
      const r = (v: number) => Math.round(v * 1000) / 1000;
      this.all({ t: "snap", now, p: [...this.players.values()].filter((p) => p.here).map((p) => [p.id, r(p.s.x), r(p.s.z), r(p.s.yaw), r(Math.hypot(p.s.vx, p.s.vz)), r(p.s.y), r(p.s.vy)]) });
    }
  }

  private shutter() {
    const photo = { ...this.photo!, countAt: null };
    this.photo = null;
    const p = photo.joined.flatMap((pid) => {
      const q = this.players.get(pid);
      return q?.here ? [[q.id, q.s.x, q.s.z, q.s.yaw, q.pose, Math.hypot(q.s.vx, q.s.vz), q.s.y, q.s.vy] as Extract<ServerMessage, { t: "shutter" }>["p"][number]] : [];
    });
    this.all({ t: "shutter", now: this.now(), photo, p });
    this.all({ t: "photo", photo: null });
  }

  private mayDecorate(p: Player) {
    return p.id === this.host || this.together;
  }

  handle(playerId: string, m: ClientMessage) {
    const p = this.players.get(playerId);
    if (!p) return;
    const now = this.now();
    switch (m.t) {
      case "ready":
        if (p.here || !num(m.x, 450) && p.id === this.host || !num(m.z, 450) && p.id === this.host || !num(m.yaw, 10)) return;
        if (p.id === this.host) {
          p.proposal = { x: m.x, z: m.z, yaw: m.yaw };
          p.s = { ...p.proposal, vx: 0, vz: 0, y: 0, vy: 0 };
        } else {
          const host = this.players.get(this.host)!;
          p.proposal = { x: host.s.x, z: host.s.z, yaw: host.s.yaw };
          p.s = { ...p.proposal, vx: 0, vz: 0, y: 0, vy: 0 };
        }
        return;
      case "move": {
        if (m.e !== p.epoch || !Number.isInteger(m.seq) || !Array.isArray(m.runs) || m.runs.length > 40 || p.queue.length > 500) return;
        let ticks = 0;
        for (const r of m.runs) {
          if (!Array.isArray(r) || !Number.isInteger(r[0]) || !Number.isInteger(r[1]) || Math.hypot(r[0], r[1]) > 128.5 || (r[2] !== 0 && r[2] !== 1) || !Number.isInteger(r[3]) || r[3] < 1) return;
          ticks += r[3];
        }
        if (ticks <= 90) p.queue.push({ seq: m.seq, runs: m.runs });
        return;
      }
      case "emote":
        if (!EMOTE_KINDS.includes(m.kind) || now - p.emoteAt < 250) return;
        p.emoteAt = now;
        if (this.photo?.joined.includes(p.id)) p.pose = m.kind;
        this.all({ t: "emote", id: p.id, kind: m.kind }, p);
        return;
      case "point":
        if (!num(m.x) || !num(m.y) || !num(m.z) || !p.here || Math.hypot(m.x - p.s.x, m.z - p.s.z) > 160 || now - p.emoteAt < 250) return;
        p.emoteAt = now;
        this.all({ t: "point", id: p.id, x: m.x, y: m.y, z: m.z });
        return;
      case "say": {
        if (!num(m.ref, 2 ** 31)) return;
        const text = cleanChat(m.text);
        const wrong = !text || chatLength(text) > CHAT_MAX ? "unfit" : p.talk.take() ? null : "slow";
        if (wrong) return p.send?.({ t: "unsaid", ref: m.ref, reason: wrong });
        p.send?.({ t: "say", id: p.id, text, ref: m.ref });
        // Whoever is still on the way in has not heard anything yet, and never will.
        for (const q of this.players.values()) if (q !== p && q.here) q.send?.({ t: "say", id: p.id, text });
        return;
      }
      case "place": {
        if (!PROP_KINDS.includes(m.kind) || !num(m.x) || !num(m.z) || !num(m.yaw, 100) || !num(m.ref, 2 ** 31)) return;
        const old = m.id ? this.props.get(m.id) : undefined;
        if (m.id && !old) return p.send?.({ t: "refused", ref: m.ref, reason: "unknown" });
        if (!this.mayDecorate(p) || (old && old.by !== p.id && p.id !== this.host)) return p.send?.({ t: "refused", ref: m.ref, reason: "permission" });
        const people = [...this.players.values()].filter((q) => q.here).map((q) => q.s);
        const v = judge(this.world, this.props, { kind: old?.kind ?? m.kind, x: m.x, z: m.z, yaw: m.yaw, id: old?.id }, p.s, people);
        if (!v.ok) return p.send?.({ t: "refused", ref: m.ref, reason: v.reason ?? "unknown" });
        const prop: Prop = { id: old?.id ?? id(), kind: old?.kind ?? m.kind, ...v.prop, by: old?.by ?? p.id, lit: old?.lit ?? true };
        this.props.set(prop.id, prop);
        this.fence();
        this.all({ t: "prop", prop, ref: m.ref }, undefined);
        return;
      }
      case "remove": {
        const prop = this.props.get(m.id);
        if (!prop) return;
        if (p.id !== this.host && (prop.by !== p.id || !this.together)) return p.send?.({ t: "refused", ref: m.ref, reason: "permission" });
        if ([...this.props.values()].some((q) => q.parent === prop.id)) return p.send?.({ t: "refused", ref: m.ref, reason: "children" });
        this.props.delete(prop.id);
        this.fence();
        this.all({ t: "unprop", id: prop.id });
        return;
      }
      case "candles": {
        const prop = this.props.get(m.id);
        if (!prop || !PROP_SPECS[prop.kind].fire || typeof m.lit !== "boolean" || prop.lit === m.lit) return;
        const at = worldPose(prop, this.props);
        if (Math.hypot(at.x - p.s.x, at.z - p.s.z, this.world.height(at.x, at.z) - p.s.y) > 4) return;
        prop.lit = m.lit;
        this.all({ t: "candles", id: prop.id, lit: prop.lit, by: p.id });
        return;
      }
      case "ride":
        if (!p.hops.take()) return;
        p.wish = m;
        return this.grant(p);
      case "together":
        if (p.id !== this.host) return;
        this.together = m.on === true;
        this.all({ t: "together", on: this.together });
        return;
      case "night":
        // The sky keeps still while a picture is being counted down, so the card matches the frame.
        if (!this.mayDecorate(p) || typeof m.on !== "boolean" || m.on === this.night || this.photo?.countAt) return;
        this.night = m.on;
        this.all({ t: "night", on: this.night, by: p.id });
        return;
      case "photo":
        return this.onPhoto(p, m);
      default:
        return;
    }
  }

  private onPhoto(p: Player, m: Extract<ClientMessage, { t: "photo" }>) {
    if (!p.here) return;
    const photo = this.photo;
    const tell = (next: PhotoState | null) => this.all({ t: "photo", photo: (this.photo = next) });
    if (m.act === "plant") {
      const shot = cleanShot(m.shot);
      if (!shot) return;
      if (photo) return p.send?.({ t: "photo", photo });
      for (const q of this.players.values()) q.pose = null;
      return tell({ id: id(), by: p.id, shot, joined: [p.id], countAt: null });
    }
    if (!photo) return;
    const mine = photo.by === p.id;
    if (m.act === "aim") {
      const shot = cleanShot(m.shot);
      if (mine && shot && photo.countAt === null) tell({ ...photo, shot });
    } else if (m.act === "join") {
      if (!photo.joined.includes(p.id) && photo.countAt === null) tell({ ...photo, joined: [...photo.joined, p.id] });
    } else if (m.act === "decline") {
      if (!mine) this.unphoto(p);
    } else if (m.act === "count") {
      if (mine && photo.countAt === null) tell({ ...photo, shot: cleanShot(m.shot) ?? photo.shot, countAt: this.now() + COUNT_MS });
    } else if (m.act === "cancel" && mine) tell(null);
  }
}

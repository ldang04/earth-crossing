import * as THREE from "three";
import {
  PROP_SPECS, REFUSALS, RIDES, RIDE_REACH, TICK, TABLE_TOP, chunkCoord, chunkKey, findSpawn, judge, parkedCircles, pointInRing, quantizeInput, seatOf, solidCircles, span, standing, stepMovement, worldPose,
  type Arrival as Arrivals, type AvatarSpec, type EmoteKind, type MoveInput, type MoveState, type Prop, type PropKind, type Ride, type RideKind, type RoadSample, type ServerMessage, type Shot, type Verdict,
} from "@somewhere/shared";
import { Doll, type Perch } from "../doll/Doll.ts";
import { prepare } from "../doll/emoteProps.ts";
import type { RoomClient, Welcome } from "../net/RoomClient.ts";
import { BLUR, develop, frameShare, scaleFov, tripod, type Postcard } from "../photo/postcard.ts";
import { Bubbles } from "../ui/Bubbles.ts";
import { Markers, type Mark } from "../ui/Markers.ts";
import { sound, type Footing } from "../ui/sound.ts";
import { footing } from "./footing.ts";
import { CameraRig } from "./CameraRig.ts";
import { Decor } from "./Decor.ts";
import { Diorama } from "./Diorama.ts";
import { Arrival, Effects, calm } from "./Effects.ts";
import { Pipeline, type Look } from "./Pipeline.ts";
import { Remote } from "./Remote.ts";
import type { Riding } from "./RidePicker.tsx";
import { Rides, type Anchor } from "./Rides.ts";
import { Veil } from "./Veil.ts";
import { readMove } from "./input.ts";
import { ChunkStreamer } from "./streaming.ts";

/** Friends further off than this, in metres, walk without a sound. */
const EARSHOT = 14;
/** Rides come and go much faster, so they are heard from a little further off. */
const ROLLING = 24;
/** A friend is drawn a moment late, so what they get on or off is as well. Getting on waits until they are beside it. */
const BOARDING = 230;
const ALIGHTING = 90;

export type GameEvents = {
  onReady(info: { sparse: boolean; snapped: boolean }): void;
  onFail(message: string, retry: boolean): void;
  onStreet(name: string | null): void;
  /** Something in hand changed, or whether it can go where it is. */
  onHeld(held: { kind: PropKind; moving: boolean; ok: boolean; why: string | null } | null): void;
  /** What E would do right now. */
  onReach(action: "blow" | "light" | "douse" | "kindle" | null): void;
  onSay(text: string): void;
  onPostcard(card: Postcard | null): void;
};

/** Compass bearings turn clockwise from north; the world's yaw is measured from south toward east. */
const yawOf = (a: Arrivals) => Math.PI - (a.yawDeg * Math.PI) / 180;

type Run = [number, number, 0 | 1, number];
type Standing = [id: string, x: number, y: number, z: number];
/** People look at whoever stands nearest, when anyone is close by. */
const company = (id: string, cast: Standing[]) => {
  const self = cast.find((c) => c[0] === id);
  let best: THREE.Vector3 | null = null;
  let near = 4.5;
  for (const c of cast) {
    const d = self && c !== self ? Math.hypot(c[1] - self[1], c[3] - self[3]) : near;
    if (d >= near) continue;
    near = d;
    best = new THREE.Vector3(c[1], c[2] + 1.35, c[3]);
  }
  return best;
};
type Sent = { seq: number; runs: Run[]; after: MoveState };

/** The live place. Owns the simulation and the frame; React only draws the interface around it. */
export class Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 1, 0.12, 30000);
  readonly rig = new CameraRig();
  readonly doll: Doll;
  private veil: Veil;
  readonly pipeline: Pipeline;
  readonly look: Look = { blur: 0.5, focus: 8, filter: 0 };
  readonly effects = new Effects();
  readonly decor = new Decor();
  readonly rides = new Rides();
  readonly remotes = new Map<string, Remote>();
  readonly streamer: ChunkStreamer;
  readonly diorama: Diorama;
  readonly markers: Markers;
  readonly bubbles: Bubbles;
  state: MoveState;
  ready = false;
  /** Average frame time, for quality decisions and tests. */
  frameMs = 16;
  /** Times the room disagreed with our prediction. */
  corrections = 0;
  private prev: MoveState;
  private acc = 0;
  private y = 0;
  /** The height `y` was last eased toward. */
  private yTo = 0;
  private street: string | null = null;
  private streetAt = 0;
  private dead = false;
  private epoch: number;
  private seq = 0;
  private sent: Sent[] = [];
  private runs: Run[] = [];
  private ticks = 0;
  /** What a correction moved us by, eased out over a few frames. */
  private slip = { x: 0, z: 0 };
  private arrival: Arrival | null = null;
  private asked = false;
  private solids: Array<[number, number, number]> = [];
  private solidsOf: [ReadonlyMap<string, Prop>, ReadonlyMap<string, Ride>] | null = null;
  private pings: Array<{ id: string; at: THREE.Vector3; text: string; until: number }> = [];
  private stand = tripod();
  private stopHearing: () => void;
  private spot = new THREE.Vector3();

  constructor(readonly gl: THREE.WebGLRenderer, readonly room: RoomClient, welcome: Welcome, avatar: AvatarSpec, overlay: HTMLElement, private events: GameEvents) {
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFShadowMap;
    gl.toneMapping = THREE.NoToneMapping;
    this.pipeline = new Pipeline(gl);
    this.markers = new Markers(overlay);
    this.bubbles = new Bubbles(overlay);
    this.doll = new Doll(avatar);
    this.veil = new Veil(this.doll.root);
    this.doll.root.visible = false;
    this.scene.add(this.doll.root, this.effects.root, this.decor.root, this.rides.root, this.stand.group);
    this.streamer = new ChunkStreamer(welcome.origin, welcome.pins);
    this.diorama = new Diorama(this.streamer);
    this.scene.add(this.diorama.root);
    this.epoch = welcome.epoch;
    const at = welcome.state ?? { ...(welcome.spawn ?? { x: 0, z: 0, yaw: 0 }), vx: 0, vz: 0, y: 0, vy: 0 };
    this.state = { ...at };
    this.prev = { ...at };
    this.stopHearing = room.hear((m) => this.hear(m));
    this.syncPlayers();
    this.shownRides = new Map(room.view.rides);
    this.dusk = welcome.night ? 1 : 0;
    this.diorama.night.set(this.dusk);
  }

  /** How far into the evening we are, 0 to 1. It takes a little over two seconds to fall. */
  private dusk = 0;
  private turnSky(dt: number) {
    const to = this.room.view.night ? 1 : 0;
    if (this.dusk === to) return;
    this.dusk = calm() ? to : THREE.MathUtils.clamp(this.dusk + Math.sign(to - this.dusk) * (dt / 2.2), 0, 1);
    this.diorama.night.set(THREE.MathUtils.smoothstep(this.dusk, 0, 1));
  }

  private hear(m: ServerMessage) {
    switch (m.t) {
      case "welcome":
        // Back after a dropped connection, exactly where the room last had us.
        this.epoch = m.epoch;
        this.sent = [];
        this.runs = [];
        this.asked = false;
        this.later = [];
        this.shownRides = new Map(this.room.view.rides);
        if (m.state && this.ready) this.settle(m.state);
        this.syncPlayers();
        return;
      case "joined": {
        this.syncPlayers();
        const r = this.remotes.get(m.player.id);
        if (!r) return;
        r.jump(m.player.x, m.player.z, m.player.yaw);
        if (!m.arriving || calm() || !this.streamer.collision.hasAt(r.x, r.z)) return;
        r.arrival = new Arrival();
        this.effects.portal(r.x - Math.sin(r.yaw) * 0.75, this.streamer.collision.height(r.x, r.z), r.z - Math.cos(r.yaw) * 0.75, r.yaw);
        window.setTimeout(() => r.doll.play("wave"), 1300);
        if (this.ready) sound.arrive();
        return;
      }
      case "gone":
      case "online":
        return this.syncPlayers();
      case "warp":
        this.epoch = m.epoch;
        this.sent = [];
        this.runs = [];
        if (m.arrive && !this.ready) this.begin(m.s, true, false);
        else {
          this.settle(m.s);
          // Climbing on is a hop, and the ride itself stays where it is.
          if (this.seat()) this.slip = { x: 0, z: 0 };
        }
        return;
      case "ride":
      case "unride":
        return this.board(m);
      case "ack":
        return this.reconcile(m.e, m.seq, m.s);
      case "snap":
        for (const [id, ...at] of m.p) this.remotes.get(id)?.push(m.now, ...at);
        return;
      case "emote":
        // Someone whose street has not loaded would only start it once it no longer means anything.
        if (this.remotes.get(m.id)?.loaded) this.remotes.get(m.id)!.doll.play(m.kind, this.pictured(m.id));
        return;
      case "prop":
        if (this.pending === m.ref) {
          this.pending = 0;
          this.drop();
        }
        this.effects.confetti(...this.at(m.prop, 0.5), 9, 0.35);
        sound.place();
        return;
      case "unprop":
        if (this.held?.id === m.id) this.drop();
        sound.pop();
        return;
      case "refused":
        if (this.pending !== m.ref) return;
        this.pending = 0;
        sound.nope();
        this.events.onSay(m.reason === "occupied" || m.reason === "person" ? "That spot just filled up." : REFUSALS[m.reason]);
        return;
      case "candles": {
        const cake = this.room.view.props.get(m.id);
        // Only a birthday cake is a party. A campfire just goes out.
        if (cake?.kind !== "cake") return;
        if (m.by !== this.room.view.me && !m.lit) this.remotes.get(m.by)?.doll.play("blow");
        if (!m.lit) this.effects.confetti(...this.at(cake, 0.7), 110, 1.05);
        for (const r of this.remotes.values()) if (!m.lit && r.id !== m.by) r.doll.play("cheer");
        if (!m.lit && m.by !== this.room.view.me) this.doll.play("cheer");
        return;
      }
      case "shutter":
        if (m.photo.joined.includes(this.room.view.me)) void this.expose(m);
        else this.effects.confetti(m.photo.shot.x, m.photo.shot.y, m.photo.shot.z, 14, 0.5);
        return;
      case "point": {
        const who = this.room.view.players.find((p) => p.id === m.id);
        this.pings = this.pings.filter((p) => p.id !== `ping-${m.id}`);
        this.pings.push({ id: `ping-${m.id}`, at: new THREE.Vector3(m.x, m.y + 0.9, m.z), text: m.id === this.room.view.me ? "" : (who?.name ?? ""), until: performance.now() + 3000 });
        this.effects.ping(m.x, m.y, m.z);
        sound.ping();
        const r = this.remotes.get(m.id);
        if (r) r.doll.play("point");
        return;
      }
    }
  }

  // Rides

  /** The rides as they are drawn, which is a moment behind the room when it is a friend who gets on or off. */
  private shownRides: Map<string, Ride>;
  private later: Array<{ at: number; id: string; ride: Ride | null }> = [];
  private nearRide: Ride | null = null;
  private toldRide = "";
  /** Hears what we ride, and what there is to climb onto right here. */
  onRide: ((ride: Riding) => void) | null = null;

  private seat() {
    return seatOf(this.room.view.rides.values(), this.room.view.me);
  }
  /** What we are steering, if anything. */
  private steers() {
    const at = this.seat();
    return at?.seat === 0 ? RIDES[at.ride.kind] : null;
  }
  private board(m: Extract<ServerMessage, { t: "ride" | "unride" }>) {
    const { me } = this.room.view;
    const ride = m.t === "ride" ? m.ride : null;
    const id = ride ? ride.id : (m as { id: string }).id;
    const waiting = this.later.filter((l) => l.id === id);
    const before = waiting.length ? waiting[waiting.length - 1].ride : this.shownRides.get(id);
    const on = Boolean(ride?.riders.includes(me));
    const ours = on || Boolean(before?.riders.includes(me));
    const boarding = ride?.riders.some((r) => r && !before?.riders.includes(r));
    const at = ours ? 0 : Math.max(performance.now() + (boarding ? BOARDING : ALIGHTING), ...waiting.map((l) => l.at));
    if (ours) this.later = this.later.filter((l) => l.id !== id);
    this.later.push({ at, id, ride });
  }
  private turnout() {
    const now = performance.now();
    const due = this.later.filter((l) => l.at <= now);
    if (!due.length) return;
    this.later = this.later.filter((l) => l.at > now);
    for (const { id, ride } of due) {
      const before = this.shownRides.get(id)?.riders ?? [];
      if (this.ready && ride?.riders.some((r) => r && !before.includes(r))) {
        const loud = ride.riders.includes(this.room.view.me) ? 1 : 0.6 * this.nearness(ride.x, ride.z);
        if (loud > 0.02) sound.bell(loud, ride.kind !== "scooter");
      }
      if (ride) this.shownRides.set(id, ride);
      else this.shownRides.delete(id);
    }
  }
  /** 1 right here, down to nothing where a ride can no longer be heard. */
  private nearness(x: number, z: number) {
    return Math.max(0, 1 - Math.hypot(x - this.state.x, z - this.state.z) / ROLLING) ** 2;
  }
  /** What each ride rolls on, looked up a few times a second. */
  private beds = new Map<string, { on: Footing; until: number }>();
  private hum() {
    const now = performance.now();
    for (const id of this.beds.keys()) if (!this.shownRides.has(id)) this.beds.delete(id);
    for (const { ride, x, z, speed, aloft } of this.rides.rolling()) {
      const loud = ride.riders.includes(this.room.view.me) ? 1 : 0.7 * this.nearness(x, z);
      if (loud < 0.01) continue;
      let bed = this.beds.get(ride.id);
      if (!bed || bed.until < now) this.beds.set(ride.id, (bed = { on: footing(x, z, this.streamer), until: now + 180 }));
      sound.roll(ride.id, aloft ? "air" : bed.on, speed, ride.kind === "scooter", loud);
    }
  }
  callRide(kind: RideKind) {
    if (!this.ready || this.room.view.phase !== "open") return;
    if (this.state.vy !== 0) return this.events.onSay("Land first, then hop on.");
    this.room.send({ t: "ride", act: "call", kind });
  }
  hopOff() {
    if (this.state.vy === 0) this.room.send({ t: "ride", act: "off" });
  }
  putRideAway() {
    this.room.send({ t: "ride", act: "away" });
  }
  private hail() {
    const { rides, me } = this.room.view;
    const on = this.seat()?.ride ?? null;
    let near: Ride | null = null;
    let best = RIDE_REACH;
    if (!on && this.state.vy === 0) for (const r of rides.values()) {
      if (!r.riders.includes(null)) continue;
      const at = this.remotes.get(r.riders[0] ?? "") ?? r;
      const d = Math.hypot(at.x - this.state.x, at.z - this.state.z);
      if (d >= best || Math.abs(this.streamer.collision.height(at.x, at.z) - this.y) > 1.5) continue;
      best = d;
      near = r;
    }
    this.nearRide = near;
    const mine = [...rides.values()].some((r) => r.by === me && r.riders.every((x) => x === null));
    const told = { on: on?.kind ?? null, near: near?.kind ?? null, behind: Boolean(near?.riders[0]), mine };
    const key = JSON.stringify(told);
    if (key === this.toldRide || !this.onRide) return;
    this.toldRide = key;
    this.onRide(told);
  }

  private syncPlayers() {
    const { players, me } = this.room.view;
    for (const p of players) {
      if (p.id === me || !p.here) continue;
      const r = this.remotes.get(p.id);
      if (r) r.wear(p);
      else {
        const made = new Remote(p.id, p);
        this.remotes.set(p.id, made);
        this.scene.add(made.doll.root);
      }
    }
    for (const [id, r] of this.remotes) {
      if (players.some((p) => p.id === id)) continue;
      if (r.doll.root.visible) this.effects.confetti(r.x, r.y + 1, r.z, 18, 0.5);
      r.doll.dispose();
      this.remotes.delete(id);
    }
  }

  private loadedAround(x: number, z: number) {
    const keys = new Set<string>();
    for (const ox of [-62, 62]) for (const oz of [-62, 62]) keys.add(chunkKey(chunkCoord(x + ox), chunkCoord(z + oz)));
    const chunks = [...keys].map((k) => this.streamer.chunks.get(k));
    return chunks.every(Boolean) ? chunks.map((c) => c!) : null;
  }

  private trySpawn() {
    const s = this.streamer;
    const chunks = this.loadedAround(this.state.x, this.state.z);
    if (!chunks) {
      if (s.error) this.events.onFail(s.error, true);
      return;
    }
    if (this.asked) return;
    const { welcome, view: party } = this.room;
    if (welcome?.state) return this.begin(welcome.state, false, false);
    if (party.host !== party.me) {
      this.asked = true;
      return this.room.send({ t: "ready", x: 0, z: 0, yaw: 0 });
    }
    const roads: RoadSample[] = chunks.flatMap((c) => c.roads);
    const view = welcome?.arrival;
    // A composed arrival stands at the room's own centre. It gives way to the nearest street only if something is in the way.
    const spawn = view && !s.collision.blocked(0, 0, 0.42) ? { x: 0, z: 0, yaw: yawOf(view), snapped: false, reason: "ok" as const } : findSpawn(s.collision, roads);
    if (spawn.reason === "water" || spawn.reason === "blocked") {
      this.dead = true;
      this.events.onFail(spawn.reason === "water" ? "That spot is open water. Try a street or shoreline nearby." : "There is no open ground to stand on there. Try a street nearby.", false);
      return;
    }
    this.asked = true;
    this.room.send({ t: "ready", x: spawn.x, z: spawn.z, yaw: spawn.yaw });
    this.begin(standing(s.collision, spawn.x, spawn.z, spawn.yaw), true, spawn.snapped);
  }

  /** First steps. Coming back after a reload skips the flourish. */
  private begin(at: MoveState, flourish: boolean, snapped: boolean) {
    this.state = { ...at };
    this.prev = { ...at };
    this.y = this.yTo = at.y;
    this.rig.snapTo(at.x, this.y, at.z, at.yaw);
    this.ready = true;
    prepare();
    this.doll.root.visible = true;
    const view = this.room.welcome?.arrival;
    // Friends who land beside each other share the same first sight.
    if (flourish && view && Math.hypot(at.x, at.z) < 9) this.rig.open(yawOf(view), { pitch: -view.pitchDeg, fov: view.fovDeg, height: view.eyeHeightM });
    else this.rig.setMode("walk");
    if (flourish && !calm()) {
      this.arrival = new Arrival();
      this.effects.portal(at.x - Math.sin(at.yaw) * 0.75, this.y, at.z - Math.cos(at.yaw) * 0.75, at.yaw);
      sound.arrive();
    }
    this.events.onReady({ sparse: this.streamer.collision.buildingsNear(at.x, at.z, 300).length < 14, snapped });
  }

  private settle(s: MoveState) {
    this.slip.x += this.prev.x - s.x;
    this.slip.z += this.prev.z - s.z;
    if (Math.hypot(this.slip.x, this.slip.z) > 6) this.slip = { x: 0, z: 0 };
    this.yTo += s.y - this.prev.y;
    this.state = { ...s };
    this.prev = { ...s };
  }

  /** Replay what the room has not seen yet, but only when it disagreed. */
  private reconcile(epoch: number, seq: number, s: MoveState) {
    if (epoch !== this.epoch) return;
    const i = this.sent.findIndex((m) => m.seq === seq);
    const mine = this.sent[i]?.after;
    this.sent = this.sent.filter((m) => m.seq > seq);
    if (mine && span(mine.x - s.x, mine.z - s.z, mine.y - s.y) < 0.02) return;
    this.corrections++;
    const next = { ...s };
    const ride = this.steers();
    const replay = (runs: Run[]) => {
      for (const [mx, mz, jog, n] of runs) for (let k = 0; k < n; k++) stepMovement(next, { mx: mx / 127, mz: mz / 127, jog: jog === 1 }, this.streamer.collision, this.solids, ride);
    };
    for (const m of this.sent) {
      replay(m.runs);
      m.after = { ...next };
    }
    replay(this.runs);
    this.settle(next);
  }

  private record(input: MoveInput) {
    const mx = Math.round(input.mx * 127);
    const mz = Math.round(input.mz * 127);
    const jog = input.jog ? 1 : 0;
    const last = this.runs[this.runs.length - 1];
    if (last && last[0] === mx && last[1] === mz && last[2] === jog) last[3]++;
    else this.runs.push([mx, mz, jog, 1]);
  }
  private flush() {
    this.ticks = 0;
    if (!this.runs.length) return;
    const m = { seq: ++this.seq, runs: this.runs, after: { ...this.state } };
    this.runs = [];
    this.sent.push(m);
    this.room.send({ t: "move", e: this.epoch, seq: m.seq, runs: m.runs });
  }

  /** What is under a screen position: a wall, or the ground. */
  pick(clientX: number, clientY: number, max = 150): THREE.Vector3 | null {
    const { dir } = this.ray(clientX, clientY);
    const p = new THREE.Vector3();
    const world = this.streamer.collision;
    let last = 0;
    const solid = (d: number) => {
      p.copy(this.camera.position).addScaledVector(dir, d);
      if (!world.hasAt(p.x, p.z)) return false;
      if (p.y < world.height(p.x, p.z)) return true;
      // Walls right beside the lens are see-through, so they cannot be pointed at.
      return d > this.rig.distance * 0.7 && world.buildingsNear(p.x, p.z, 0.1).some((b) => p.y < b.top && pointInRing(p.x, p.z, b.ring));
    };
    for (let d = 0.5; d < max; d += 0.2 + d * 0.004) {
      if (solid(d)) {
        let lo = last;
        let hi = d;
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          if (solid(mid)) hi = mid;
          else lo = mid;
        }
        return this.camera.position.clone().addScaledVector(dir, lo);
      }
      last = d;
    }
    return null;
  }

  point(at: THREE.Vector3) {
    if (!this.ready) return;
    const dx = at.x - this.state.x;
    const dz = at.z - this.state.z;
    if (Math.hypot(this.state.vx, this.state.vz) < 0.1 && Math.hypot(dx, dz) > 0.6) this.face = Math.atan2(dx, dz);
    this.doll.play("point");
    this.room.send({ t: "point", x: at.x, y: at.y, z: at.z });
  }
  /** Straight ahead, for keyboards without a pointer in the world. */
  pointAhead() {
    const x = this.state.x + Math.sin(this.state.yaw) * 6;
    const z = this.state.z + Math.cos(this.state.yaw) * 6;
    this.point(new THREE.Vector3(x, this.streamer.collision.height(x, z), z));
  }
  // Postcards

  /** Framing a picture ourselves. */
  framing = false;
  filter = 0;
  stamp = true;
  /** The view the countdown was started on. The lens stays exactly there until the picture is taken. */
  private steady: { shot: Shot; counting: boolean; until: number } | null = null;
  private aimedAt = 0;
  private lastShot = "";
  /** 0 = our own camera, 1 = looking through a friend's tripod. */
  private through = 0;
  private eye = new THREE.PerspectiveCamera();

  startPhoto() {
    this.drop();
    const near = [...this.remotes.values()].filter((r) => r.loaded && Math.hypot(r.x - this.state.x, r.z - this.state.z) < 6);
    const n = near.length + 1;
    const x = near.reduce((s, r) => s + r.x, this.state.x) / n;
    const z = near.reduce((s, r) => s + r.z, this.state.z) / n;
    const spread = near.reduce((s, r) => Math.max(s, Math.hypot(r.x - x, r.z - z)), 0);
    const y = near.reduce((s, r) => s + r.y, this.y) / n;
    // A ride is nothing but a wheel from the front, and would hide whoever sits behind.
    const riding = this.seat() !== null;
    this.rig.frame(new THREE.Vector3(x, y, z), this.state.yaw + Math.PI + (riding ? 0.95 : 0), 0.78 + spread * 0.13 + (riding ? 0.16 : 0));
    this.framing = true;
    this.release();
    this.lastShot = "";
    this.room.send({ t: "photo", act: "plant", shot: this.shot() });
  }
  stopPhoto() {
    if (this.framing) this.room.send({ t: "photo", act: "cancel" });
    this.framing = false;
    this.release();
    this.rig.release();
    this.rig.setMode("walk");
    this.look.filter = 0;
  }
  /** Start the countdown on precisely what the frame shows now, even if the lens was still gliding. */
  take() {
    const photo = this.room.view.photo;
    if (!this.framing || this.steady || photo?.by !== this.room.view.me || photo.countAt !== null) return;
    const shot = this.shot();
    this.steady = { shot, counting: false, until: performance.now() + 2500 };
    this.rig.still = true;
    this.room.send({ t: "photo", act: "count", shot });
  }
  private release() {
    this.steady = null;
    this.rig.still = false;
  }
  private share() {
    const el = this.gl.domElement;
    return frameShare(el.clientWidth, el.clientHeight);
  }
  shot(): Shot {
    const c = this.camera;
    // Aim along the lens itself: it can be tipped up well above the point it follows.
    const f = c.getWorldDirection(new THREE.Vector3()).multiplyScalar(c.position.distanceTo(this.rig.focus)).add(c.position);
    const r = (v: number) => Math.round(v * 10000) / 10000;
    return { x: r(c.position.x), y: r(c.position.y), z: r(c.position.z), tx: r(f.x), ty: r(f.y), tz: r(f.z), fov: r(scaleFov(c.fov, this.share())), filter: this.filter, stamp: this.stamp };
  }

  private photograph(dt: number) {
    // The picture itself is the same on every screen, so a small frame on a phone gets a wider view around it.
    this.rig.widen = this.rig.mode === "postcard" ? 0.8 / this.share() : Math.max(1, 0.8 / this.camera.aspect);
    const photo = this.room.view.photo;
    const joined = Boolean(photo?.joined.includes(this.room.view.me));
    const held = this.steady;
    if (held) {
      held.counting ||= photo?.countAt != null;
      // Taken, or called off because somebody stepped away, or never heard by the room.
      if (held.counting ? photo?.countAt == null : performance.now() > held.until) this.release();
      else {
        this.camera.fov = scaleFov(held.shot.fov, 1 / this.share());
        this.camera.updateProjectionMatrix();
      }
    }
    this.aimedAt -= dt;
    if (!this.steady && this.framing && photo?.by === this.room.view.me && this.aimedAt < 0) {
      this.aimedAt = 0.2;
      const shot = this.shot();
      const key = JSON.stringify(shot);
      if (key !== this.lastShot) this.room.send({ t: "photo", act: "aim", shot });
      this.lastShot = key;
    }
    const guest = joined && !this.framing;
    this.through += ((guest ? 1 : 0) - this.through) * (1 - Math.exp(-dt / 0.16));
    if (photo && guest) {
      const s = photo.shot;
      this.eye.position.lerp(new THREE.Vector3(s.x, s.y, s.z), this.through < 0.05 ? 1 : 1 - Math.exp(-dt / 0.12));
      this.eye.lookAt(s.tx, s.ty, s.tz);
      // Cameras look along -Z, plain objects along +Z.
      this.eye.fov = scaleFov(s.fov, 1 / this.share());
      this.rig.yaw = Math.atan2(s.tx - s.x, s.tz - s.z);
    }
    if (this.through > 0.004) {
      this.camera.position.lerp(this.eye.position, this.through);
      this.camera.quaternion.slerp(this.eye.quaternion, this.through);
      this.camera.fov += (this.eye.fov - this.camera.fov) * this.through;
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld();
    }
    this.look.filter = joined ? (photo?.shot.filter ?? 0) : this.framing ? this.filter : 0;
    this.stand.group.visible = Boolean(photo) && !joined;
    if (photo && !joined) this.stand.aim(photo.shot, this.streamer.collision.height(photo.shot.x, photo.shot.z));
    return joined || this.framing;
  }

  private async expose(m: Extract<ServerMessage, { t: "shutter" }>) {
    const { shot } = m.photo;
    const eye = new THREE.Vector3(shot.x, shot.y, shot.z);
    const cast = new Map(m.p.map((p) => [p[0], p]));
    this.turnout();
    this.rides.pose(this.shownRides, (id) => {
      const p = cast.get(id);
      const r = this.remotes.get(id);
      const doll = id === this.room.view.me ? this.doll : r?.doll;
      if (p && doll) return { doll, x: p[1], z: p[2], yaw: p[3], speed: 0, y: p[6], falling: -p[7], shown: true };
      // Somebody who rides through the background without being in the picture leaves only the ride.
      return r ? { doll: r.doll, x: r.x, z: r.z, yaw: r.yaw, speed: 0, y: r.y, falling: 0, shown: r.loaded } : doll ? { doll, x: this.state.x, z: this.state.z, yaw: this.state.yaw, speed: 0, y: this.y, falling: 0, shown: true } : null;
    }, this.streamer.collision);
    const dolls: Array<[string, Doll]> = [[this.room.view.me, this.doll], ...[...this.remotes].map(([id, r]) => [id, r.doll] as [string, Doll])];
    for (const [id, doll] of dolls) {
      const p = cast.get(id);
      doll.root.visible = Boolean(p);
      if (!p) continue;
      const [, x, z, yaw, pose, speed, y, vy] = p;
      doll.falling = -vy;
      if (!seatOf(this.shownRides.values(), id)) {
        doll.root.position.set(x, y, z);
        doll.root.rotation.set(0, yaw, 0);
      }
      doll.root.updateMatrixWorld(true);
      doll.glance = company(id, m.p.map(([q, qx, qz, , , , qy]) => [q, qx, qy, qz]));
      doll.strike(pose, yaw, speed, m.now / 1000);
    }
    this.stand.group.visible = false;
    this.decor.hide();
    sound.shutter();
    try {
      this.dusk = this.room.view.night ? 1 : 0;
      this.diorama.night.set(this.dusk);
      this.diorama.lampsAt = null;
      this.diorama.glows = [...this.decor.lights(), ...this.rides.lights()];
      this.diorama.compose(new THREE.Vector3(shot.tx, shot.ty, shot.tz), eye, m.now);
      this.events.onPostcard(await develop(this.gl, this.scene, shot, this.room.view.label, window.matchMedia("(pointer: coarse)").matches));
    } catch {
      this.events.onPostcard(null);
      this.events.onSay("That picture didn’t come out. Try once more.");
    }
  }

  // Decorating

  held: { kind: PropKind; yaw: number; id?: string } | null = null;
  private verdict: Verdict | null = null;
  private cursor: { x: number; y: number } | null = null;
  private pending = 0;
  private told = "";
  private reach: { id: string; lit: boolean } | null = null;

  private at(prop: Prop, lift: number): [number, number, number] {
    const pose = worldPose(prop, this.room.view.props);
    return [pose.x, this.decor.height(prop.kind, pose, prop.parent, this.room.view.props, this.streamer.collision) + lift, pose.z];
  }
  arrange(on: boolean) {
    this.drop();
    this.rig.setMode(on ? "arrange" : "walk");
  }
  hold(kind: PropKind) {
    this.held = { kind, yaw: this.rig.yaw + Math.PI };
    this.decor.lifted = null;
    this.decor.hide();
    sound.pop();
  }
  /** Take something that is already standing. */
  grab(clientX: number, clientY: number) {
    const { origin, dir } = this.ray(clientX, clientY);
    const prop = this.decor.under(origin, dir);
    if (!prop) return;
    const { view } = this.room;
    if (view.host !== view.me && (prop.by !== view.me || !view.together)) return this.events.onSay(view.together ? "Only its owner or the host can move that." : REFUSALS.permission);
    this.held = { kind: prop.kind, yaw: worldPose(prop, view.props).yaw, id: prop.id };
    this.decor.lifted = prop.id;
    this.cursor = { x: clientX, y: clientY };
    sound.pop();
  }
  drop() {
    this.held = null;
    this.verdict = null;
    this.decor.lifted = null;
    this.decor.hide();
  }
  rotate(direction = 1) {
    if (this.held) this.held.yaw += (direction * Math.PI) / 8;
  }
  aim(x: number, y: number) {
    this.cursor = { x, y };
  }
  commit() {
    const { held, verdict: v } = this;
    if (!held || !v || this.pending) return;
    if (!v.ok) {
      sound.nope();
      return;
    }
    this.pending = 1 + Math.floor(Math.random() * 1e9);
    this.room.send({ t: "place", ref: this.pending, kind: held.kind, x: v.pose.x, z: v.pose.z, yaw: v.pose.yaw, id: held.id });
    // A lost reply should not leave hands stuck.
    const ref = this.pending;
    window.setTimeout(() => this.pending === ref && (this.pending = 0), 3000);
  }
  putAway() {
    if (this.held?.id) this.room.send({ t: "remove", ref: (this.pending = 1 + Math.floor(Math.random() * 1e9)), id: this.held.id });
    else this.drop();
    window.setTimeout(() => (this.pending = 0), 800);
  }
  /** The candles or the campfire, when one is within reach. */
  interact(): boolean {
    const cake = this.reach && this.room.view.props.get(this.reach.id);
    if (!cake) {
      if (!this.nearRide) return false;
      this.room.send({ t: "ride", act: "on", id: this.nearRide.id });
      return true;
    }
    const [x, , z] = this.at(cake, 0);
    this.face = Math.atan2(x - this.state.x, z - this.state.z);
    const breath = cake.kind === "cake" && cake.lit;
    if (breath) this.emote("blow");
    window.setTimeout(() => this.room.send({ t: "candles", id: cake.id, lit: !cake.lit }), breath ? 650 : 0);
    return true;
  }

  private ray(clientX: number, clientY: number) {
    const box = this.gl.domElement.getBoundingClientRect();
    const dir = new THREE.Vector3(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    return { origin: this.camera.position.clone(), dir };
  }
  /** Where a held thing would rest: a tabletop first, then the ground. */
  private rest(kind: PropKind): { x: number; z: number } {
    const world = this.streamer.collision;
    const tables = PROP_SPECS[kind].tabletop ? [...this.room.view.props.values()].filter((p) => p.kind === "table" && p.id !== this.held?.id) : [];
    if (this.cursor) {
      const { origin, dir } = this.ray(this.cursor.x, this.cursor.y);
      for (const t of tables) {
        const d = (world.height(t.x, t.z) + TABLE_TOP - origin.y) / dir.y;
        const x = origin.x + dir.x * d;
        const z = origin.z + dir.z * d;
        if (d > 0 && Math.hypot(x - t.x, z - t.z) < 1.01) return { x, z };
      }
      const p = origin.clone();
      for (let d = 0.5; d < 60; d += 0.12) {
        p.copy(origin).addScaledVector(dir, d);
        if (p.y < world.height(p.x, p.z)) return { x: p.x, z: p.z };
      }
    }
    const { x, z, yaw } = this.state;
    const table = tables.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    if (table && Math.hypot(table.x - x, table.z - z) < 4.5) return { x: table.x, z: table.z };
    const ahead = PROP_SPECS[kind].radius + 1.1;
    return { x: x + Math.sin(yaw) * ahead, z: z + Math.cos(yaw) * ahead };
  }

  private decorate(dt: number) {
    const { props } = this.room.view;
    const world = this.streamer.collision;
    this.decor.update(dt, props, world);
    if (this.held) {
      const to = this.rest(this.held.kind);
      const people = [this.state, ...[...this.remotes.values()].filter((r) => r.loaded)];
      this.verdict = judge(world, props, { ...this.held, ...to }, this.state, people);
      this.decor.show(this.held.kind, this.verdict, props, world, dt);
    }
    const v = this.verdict;
    const told = this.held ? `${this.held.kind}${this.held.id}${v?.ok}${v?.reason}` : "";
    if (told !== this.told) {
      this.told = told;
      this.events.onHeld(this.held && { kind: this.held.kind, moving: Boolean(this.held.id), ok: Boolean(v?.ok), why: v?.reason ? REFUSALS[v.reason] : null });
    }
    let near: { id: string; lit: boolean } | null = null;
    let cake = false;
    let best = 2.4;
    for (const p of props.values()) {
      if (!PROP_SPECS[p.kind].fire) continue;
      const pose = worldPose(p, props);
      const d = Math.hypot(pose.x - this.state.x, pose.z - this.state.z, world.height(pose.x, pose.z) - this.y);
      if (d < best) {
        best = d;
        near = { id: p.id, lit: p.lit };
        cake = p.kind === "cake";
      }
    }
    if (near?.id !== this.reach?.id || near?.lit !== this.reach?.lit) this.events.onReach(near && (cake ? (near.lit ? "blow" : "light") : near.lit ? "douse" : "kindle"));
    this.reach = near;
  }

  emote(kind: EmoteKind) {
    window.clearTimeout(this.waiting);
    if (!this.ready || this.dead) return;
    // The room drops anything quicker than this, and nobody should see a face their friends do not. The last one asked for waits its turn.
    const early = this.emotedAt + 290 - performance.now();
    if (early > 0) return void (this.waiting = window.setTimeout(() => this.emote(kind), early));
    this.emotedAt = performance.now();
    const posing = this.pictured(this.room.view.me);
    // Alone, you turn to show yourself your own face. Beside a friend, it is for them.
    const alone = ![...this.remotes.values()].some((r) => r.loaded && Math.hypot(r.x - this.state.x, r.z - this.state.z) < 12);
    if (alone && !posing && !this.reach && Math.hypot(this.state.vx, this.state.vz) < 0.1) this.face = this.rig.yaw + Math.PI + 0.3;
    this.doll.play(kind, posing);
    this.room.send({ t: "emote", kind });
  }
  private emotedAt = -1000;
  private waiting = 0;
  /** Purely visual turn, dropped with the next step. */
  private face: number | null = null;
  private shownYaw = 0;
  /** Where each rider's hands and feet belong, from the last frame. */
  private perches = new Map<string, Perch>();

  frame(rawDt: number) {
    if (this.dead) return;
    this.frameMs += (rawDt * 1000 - this.frameMs) * 0.05;
    const dt = Math.min(rawDt, 0.1);
    const { streamer, diorama, rig, room } = this;
    streamer.update(this.state.x, this.state.z);
    if (!this.ready) {
      this.trySpawn();
      if (!this.ready) return;
    }
    const { props, rides, me } = room.view;
    if (props !== this.solidsOf?.[0] || rides !== this.solidsOf[1]) {
      this.solidsOf = [props, rides];
      this.solids = [...solidCircles(props), ...parkedCircles(rides.values())];
    }
    const was = new Map([[me, this.doll.root.position.clone()], ...[...this.remotes].map(([id, r]) => [id, r.doll.root.position.clone()] as [string, THREE.Vector3])]);
    this.turnout();
    for (const [id, r] of this.remotes) {
      // Worked out by the ride last frame, so hands and feet are already on it.
      r.doll.perch = this.perches.get(id) ?? null;
      r.update(dt, room.now(), streamer.collision);
    }
    const seat = this.seat();
    const ride = this.steers();
    /** Whoever is taking us along, when we sit behind. */
    const driver = seat && seat.seat > 0 ? this.remotes.get(seat.ride.riders[0] ?? "") : null;
    this.doll.perch = this.perches.get(me) ?? null;

    const connected = room.view.phase === "open";
    const walking = connected && (!this.arrival || this.arrival.free);
    const m = readMove();
    const sin = Math.sin(rig.yaw);
    const cos = Math.cos(rig.yaw);
    const input = walking ? quantizeInput(sin * m.forward - cos * m.strafe, cos * m.forward + sin * m.strafe, m.jog) : quantizeInput(0, 0, false);
    this.acc += dt;
    while (this.acc >= TICK) {
      this.acc -= TICK;
      // Sitting behind, we go where the driver goes.
      if (seat && seat.seat > 0) continue;
      this.prev = { ...this.state };
      const { vx, vz, vy } = this.state;
      const moving = input.mx !== 0 || input.mz !== 0 || vx !== 0 || vz !== 0;
      // A fall goes on without any keys, and even without the room, which will have seen the same landing.
      if (vy !== 0 || (moving && connected)) {
        // Standing still changes nothing, so those ticks are never sent.
        this.face = null;
        stepMovement(this.state, input, streamer.collision, this.solids, ride);
        if (connected) this.record(input);
      }
      if (++this.ticks >= 3) this.flush();
    }
    if (driver?.loaded) {
      const { x, z, shown: yaw, speed, y, falling } = driver;
      this.state = { x, z, yaw, vx: Math.sin(yaw) * speed, vz: Math.cos(yaw) * speed, y, vy: -falling || 0 };
      this.prev = { ...this.state };
      this.slip = { x: 0, z: 0 };
    }
    // Nobody spins a bicycle round to show their face.
    if (seat) this.face = null;
    const { state, prev } = this;
    const a = this.acc / TICK;
    const ease = Math.exp(-dt / 0.09);
    this.slip.x *= ease;
    this.slip.z *= ease;
    let x = prev.x + (state.x - prev.x) * a + this.slip.x;
    let z = prev.z + (state.z - prev.z) * a + this.slip.z;
    let speed = Math.hypot(state.vx, state.vz);
    const turn = Math.atan2(Math.sin(state.yaw - prev.yaw), Math.cos(state.yaw - prev.yaw));
    // Behind the doll's own eyes, or with the mouse locked, it faces where you look.
    const wantYaw = !seat && (rig.locked || rig.first) ? rig.yaw : (this.face ?? prev.yaw + turn * a);
    const dy = Math.atan2(Math.sin(wantYaw - this.shownYaw), Math.cos(wantYaw - this.shownYaw));
    this.shownYaw += dy * (this.face === null ? 1 - Math.exp(-dt / 0.02) : 1 - Math.exp(-dt / 0.1));
    if (this.arrival) {
      this.arrival.t += dt;
      this.shownYaw = state.yaw;
      x -= Math.sin(state.yaw) * this.arrival.back;
      z -= Math.cos(state.yaw) * this.arrival.back;
      speed = Math.max(speed, this.arrival.speed);
      this.doll.root.visible = this.arrival.visible;
      if (this.arrival.done) this.arrival = null;
    }
    // On the ground the feet ease over kerbs and stairs. In the air they are exactly where the fall has them.
    const aloft = state.vy !== 0 || prev.vy !== 0;
    const to = aloft ? prev.y + (state.y - prev.y) * a : streamer.collision.height(x, z);
    if (aloft) this.y += to - this.yTo;
    this.yTo = to;
    this.y += (to - this.y) * (1 - Math.exp(-dt / 0.045));
    this.doll.root.position.set(x, this.y, z);
    this.doll.root.rotation.set(0, this.shownYaw, 0);
    this.doll.falling = -state.vy;
    this.doll.update(dt, speed, this.shownYaw);
    const mine: Anchor = { doll: this.doll, x, y: this.y, z, yaw: this.shownYaw, speed, falling: -state.vy, shown: this.doll.root.visible };
    this.rides.update(dt, this.shownRides, (id) => {
      const r = this.remotes.get(id);
      return id === me ? mine : r ? { doll: r.doll, x: r.x, y: r.y, z: r.z, yaw: r.shown, speed: r.speed, falling: r.falling, shown: r.loaded } : null;
    }, was, streamer.collision, (at) => this.effects.confetti(at.x, at.y + 0.5, at.z, 12, 0.4));
    this.hum();
    this.perches.clear();
    for (const { riders } of this.shownRides.values()) for (const id of riders) {
      const r = this.remotes.get(id ?? "");
      const doll = id === me ? this.doll : r?.doll;
      if (!id || !doll?.perch) continue;
      this.perches.set(id, doll.perch);
      if (!r) continue;
      // Somebody on a back seat is where the ride is, and not where the room last counted them.
      ({ x: r.x, z: r.z } = doll.root.position);
      doll.ridingHead(r.head);
    }
    if (this.perches.has(me)) ({ x, z } = this.doll.root.position);
    this.touchdown(this.doll, x, this.y, z, true);
    this.footfall(this.doll, x, z, 1);

    let friend: Remote | null = null;
    let near = 4.5;
    for (const r of this.remotes.values()) {
      this.touchdown(r.doll, r.x, r.y, r.z, false);
      const d = Math.hypot(r.x - x, r.z - z);
      if (r.loaded && d < EARSHOT) this.footfall(r.doll, r.x, r.z, 0.7 * (1 - d / EARSHOT) ** 2);
      if (r.loaded && d < near) {
        near = d;
        friend = r;
      }
      // Friends look at each other when they stand together.
      r.doll.glance = r.loaded && d < 4.5 ? this.spot.set(x, this.y + 1.35, z).clone() : null;
    }
    this.doll.glance = friend ? new THREE.Vector3(friend.x, friend.y + 1.35, friend.z) : null;

    if (!rig.still) rig.update(dt, this.camera, x, this.y, z, state.vx, state.vz, streamer.collision);
    this.camera.updateMatrixWorld();
    const posing = this.photograph(dt);
    const focus = new THREE.Vector3(x, this.y + 0.85, z);
    this.effects.update(dt);
    this.decorate(dt);
    this.hail();
    this.turnSky(dt);
    diorama.glows = [...this.decor.lights(), ...this.rides.lights()];
    diorama.lampsAt = posing ? this.aimPoint(focus) : null;
    this.veil.set(posing ? 0 : rig.veil);
    this.doll.bare = !posing && rig.veil > 0.5;
    diorama.update(dt, focus, this.camera.position, Math.max(64, rig.distance * 2.3 + 10), rig.high && !posing, room.now());
    // Looking out over a place, the place itself should be sharp and not only the doll. From behind the doll's eyes, all of it.
    // Through the frame, the blur is the postcard's own, measured against the frame and not the whole screen.
    this.look.frame = posing ? this.share() : undefined;
    this.look.blur += ((posing ? BLUR * this.share() : THREE.MathUtils.lerp(0.07 * Math.min(1, rig.distance / 5), 0.5, rig.miniature)) - this.look.blur) * (1 - Math.exp(-dt / 0.3));
    this.look.focus = this.camera.position.distanceTo(posing ? this.aimPoint(focus) : focus);
    this.pose(posing);

    this.streetAt -= dt;
    if (this.streetAt < 0) {
      this.streetAt = 0.6;
      const name = streamer.streetAt(x, z);
      if (name !== this.street) this.events.onStreet((this.street = name));
      const data = this.gl.domElement.dataset;
      data.walkerX = x.toFixed(2);
      data.walkerZ = z.toFixed(2);
      data.chunks = String(streamer.chunks.size);
    }
    this.draw();
    if (posing) {
      this.markers.clear();
      this.bubbles.hide();
    } else this.mark(x, z);
  }

  /** A little dust where somebody lands from a height, and a thump if it was us. */
  private touchdown(doll: Doll, x: number, y: number, z: number, mine: boolean) {
    if (doll.landed < 6) return;
    if (!calm()) this.effects.dust(x, y, z, doll.landed);
    if (mine) sound.land(doll.landed);
    doll.landed = 0;
  }
  private footfall(doll: Doll, x: number, z: number, loud: number) {
    if (doll.stepped && doll.root.visible) sound.step(footing(x, z, this.streamer), doll.hurry, doll.stepped, loud);
  }
  private aimPoint(fallback: THREE.Vector3) {
    const s = this.room.view.photo?.shot;
    return this.framing ? this.rig.focus : s ? new THREE.Vector3(s.tx, s.ty, s.tz) : fallback;
  }
  private pictured(id: string) {
    return Boolean(this.room.view.photo?.joined.includes(id));
  }
  /** Everyone in the picture stays just as they stand, and is shown as the postcard will have them. */
  private pose(on: boolean) {
    const { me } = this.room.view;
    // Friends never see a purely visual turn, so the picture cannot have it either.
    if (on) this.face = null;
    const cast: Standing[] = [...this.remotes].filter(([id, r]) => r.loaded && this.pictured(id)).map(([id, r]) => [id, r.x, r.y, r.z]);
    if (on) cast.push([me, this.state.x, this.y, this.state.z]);
    for (const [id, doll] of [[me, this.doll], ...[...this.remotes].map(([id, r]) => [id, r.doll])] as Array<[string, Doll]>) {
      doll.still = cast.some((c) => c[0] === id);
      if (doll.still) {
        doll.glance = company(id, cast);
        doll.time = this.room.now() / 1000;
      } else doll.relax();
    }
  }

  private mark(x: number, z: number) {
    const now = performance.now();
    this.pings = this.pings.filter((p) => p.until > now);
    const marks: Mark[] = this.pings.map((p) => ({ id: p.id, kind: "ping", text: p.text, at: p.at, metres: Math.hypot(p.at.x - x, p.at.z - z), visible: true }));
    for (const p of this.room.view.players) {
      const r = this.remotes.get(p.id);
      if (!r) continue;
      if (!r.loaded) r.head.set(r.x, this.y + 2, r.z);
      marks.push({ id: p.id, kind: "friend", text: p.online ? p.name : `${p.name} is reconnecting`, at: r.head, metres: Math.hypot(r.x - x, r.z - z), faint: !p.online, visible: !r.arrival });
    }
    this.markers.update(marks, this.camera);
    const heads = [...this.remotes.values()].map((r) => ({ id: r.id, at: r.head, tall: r.head.y - r.y, inside: false }));
    const top = this.doll.perch ? this.doll.ridingHead(new THREE.Vector3()) : new THREE.Vector3(x, this.y + 1.95 + this.doll.crown, z);
    heads.push({ id: this.room.view.me, at: top, tall: top.y - this.y, inside: this.rig.veil > 0.5 });
    this.bubbles.update(heads, this.camera, this.markers);
  }

  private draw() {
    const size = this.gl.getDrawingBufferSize(new THREE.Vector2());
    const aspect = size.x / size.y;
    if (Math.abs(this.camera.aspect - aspect) > 1e-4) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    this.pipeline.setSize(size.x, size.y);
    this.pipeline.render(this.scene, this.camera, this.look);
  }

  dispose() {
    this.dead = true;
    this.stopHearing();
    this.markers.clear();
    this.bubbles.clear();
    for (const r of this.remotes.values()) r.doll.dispose();
    this.effects.dispose();
    this.decor.dispose();
    this.rides.dispose();
    this.stand.dispose();
    this.streamer.dispose();
    this.diorama.dispose();
    this.doll.dispose();
    this.pipeline.dispose();
  }
}

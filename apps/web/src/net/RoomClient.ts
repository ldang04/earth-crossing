import { WORLD_VERSION } from "@somewhere/scenes";
import type { ClientMessage, Destination, PhotoState, PlaceHit, PlayerInfo, Prop, Ride, RoomError, ServerMessage } from "@somewhere/shared";
import type { Profile } from "../profile.ts";

export type HostTrip = { kind: "host"; place: PlaceHit; destination?: string };
export type Trip = HostTrip | { kind: "join"; code: string; label?: string };

/** A trip to a search result, or to one of our own places. */
export function hostTrip(to: PlaceHit | Destination): HostTrip {
  if (!("sceneKey" in to)) return { kind: "host", place: to };
  const at = to.arrival ?? to.locator;
  return { kind: "host", destination: to.id, place: { id: `dest:${to.id}`, label: to.label, detail: to.site, lat: at.lat, lon: at.lon, kind: "destination", short: to.label } };
}
export type Welcome = Extract<ServerMessage, { t: "welcome" }>;

export type RoomView = {
  phase: "connecting" | "open" | "lost" | "over";
  /** Why the visit ended, in words for a person. */
  ending: string | null;
  /** The visit ended because the room itself moved here. */
  onward: string | null;
  me: string;
  code: string;
  label: string;
  host: string;
  players: PlayerInfo[];
  props: ReadonlyMap<string, Prop>;
  rides: ReadonlyMap<string, Ride>;
  together: boolean;
  night: boolean;
  photo: PhotoState | null;
};

export const ERRORS: Record<RoomError, string> = {
  missing: "That room isn’t open. Rooms fold up once everyone has gone home.",
  full: "That room is full. Four friends is the limit.",
  version: "Planet Crossing has been updated since that room opened. Refresh, then try again.",
  place: "That place didn’t make sense to the map. Try another nearby.",
  slow: "That was a lot of tries. Wait a moment, then try again.",
  server: "The map didn’t answer. Try again in a moment.",
  busy: "Every room is taken right now. Try again in a little while.",
  moved: "You carried on in another window.",
};
const SEAT = "somewhere.seat";
/** Matches how long the server keeps an empty chair. */
const PATIENCE = 60_000;

export function savedSeat(): { code: string; token: string } | null {
  try {
    return JSON.parse(sessionStorage.getItem(SEAT) ?? "null") as { code: string; token: string } | null;
  } catch {
    return null;
  }
}
function saveSeat(seat: { code: string; token: string } | null) {
  try {
    if (seat) sessionStorage.setItem(SEAT, JSON.stringify(seat));
    else sessionStorage.removeItem(SEAT);
  } catch {
    // Reconnecting after a reload is a nicety; the visit works without it.
  }
}

/** The connection to one room, and everything the interface needs to know about it. */
export class RoomClient {
  view: RoomView = { phase: "connecting", ending: null, onward: null, me: "", code: "", label: "", host: "", players: [], props: new Map(), rides: new Map(), together: true, night: false, photo: null };
  welcome: Welcome | null = null;
  private ws: WebSocket | null = null;
  private seat: { code: string; token: string } | null = null;
  private listeners = new Set<() => void>();
  private ears = new Set<(m: ServerMessage) => void>();
  private offset = -Infinity;
  private lostAt = 0;
  private timer = 0;
  private pinger = 0;
  private triedSeat = false;

  constructor(private trip: Trip, private profile: Profile) {
    const seat = savedSeat();
    if (trip.kind === "join" && seat?.code === trip.code) this.seat = seat;
    this.view.label = trip.kind === "host" ? trip.place.short : trip.label ?? "";
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  get = () => this.view;
  hear(fn: (m: ServerMessage) => void) {
    this.ears.add(fn);
    return () => void this.ears.delete(fn);
  }
  private set(patch: Partial<RoomView>) {
    this.view = { ...this.view, ...patch };
    for (const fn of this.listeners) fn();
  }

  start() {
    if (this.view.phase === "over") return;
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      const { name, avatar } = this.profile;
      const gen = WORLD_VERSION;
      if (this.seat) this.send({ t: "resume", ...this.seat, gen });
      else if (this.trip.kind === "host") this.send({ t: "host", name, avatar, gen, place: { lat: this.trip.place.lat, lon: this.trip.place.lon, label: this.trip.place.short }, ...(this.trip.destination ? { destination: this.trip.destination } : {}) });
      else this.send({ t: "join", code: this.trip.code, name, avatar, gen });
      window.clearInterval(this.pinger);
      this.pinger = window.setInterval(() => this.send({ t: "ping", c: 0 }), 4000);
    };
    ws.onmessage = (e) => ws === this.ws && this.receive(JSON.parse(String(e.data)) as ServerMessage);
    ws.onclose = () => ws === this.ws && this.lost();
  }

  private lost() {
    window.clearInterval(this.pinger);
    if (this.view.phase === "over") return;
    const now = performance.now();
    if (this.view.phase !== "lost") this.lostAt = now;
    if (now - this.lostAt > (this.welcome ? PATIENCE : 8000)) return this.end(this.welcome ? "The connection didn’t come back. Your friends can still share the code." : "Couldn’t reach Planet Crossing. Check your connection and try again.");
    this.set({ phase: "lost" });
    this.timer = window.setTimeout(() => this.start(), Math.min(3000, 400 + (now - this.lostAt) * 0.3));
  }

  private end(message: string | null) {
    this.set({ phase: "over", ending: message });
    saveSeat(null);
    this.close();
  }
  /** The room is somewhere else now. The seat is kept, since it is how we get back in. */
  private moveOn(label: string) {
    this.set({ phase: "over", onward: label });
    this.close();
  }
  private close() {
    window.clearTimeout(this.timer);
    window.clearInterval(this.pinger);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  private receive(m: ServerMessage) {
    if ("now" in m) this.offset = Math.max(this.offset - 0.4, m.now - performance.now());
    const v = this.view;
    const patch = (id: string, p: Partial<PlayerInfo>) => this.set({ players: v.players.map((q) => (q.id === id ? { ...q, ...p } : q)) });
    switch (m.t) {
      case "welcome":
        // Away while the others left: the seat is still ours, but this is no longer the street we are standing in.
        if (this.welcome && (m.origin.lat !== this.welcome.origin.lat || m.origin.lon !== this.welcome.origin.lon)) return this.moveOn(m.origin.label);
        this.welcome = m;
        this.seat = { code: m.code, token: m.token };
        saveSeat(this.seat);
        history.replaceState(null, "", `#join=${m.code}`);
        this.set({
          phase: "open", me: m.you, code: m.code, label: m.origin.label, host: m.players.find((p) => p.host)?.id ?? "", players: m.players,
          props: new Map(m.props.map((p) => [p.id, p])), rides: new Map(m.rides.map((r) => [r.id, r])), together: m.together, night: m.night, photo: m.photo,
        });
        break;
      case "error":
        // A seat can go cold between reloads. The code itself may still work.
        if (m.code === "missing" && this.seat && !this.welcome && this.trip.kind === "join" && !this.triedSeat) {
          this.triedSeat = true;
          this.seat = null;
          this.send({ t: "join", code: this.trip.code, name: this.profile.name, avatar: this.profile.avatar, gen: WORLD_VERSION });
          return;
        }
        return this.end(ERRORS[m.code] ?? ERRORS.server);
      case "travel":
        return this.moveOn(m.label);
      case "joined":
        this.set({ players: [...v.players.filter((p) => p.id !== m.player.id), m.player] });
        break;
      case "gone":
        this.set({ players: v.players.filter((p) => p.id !== m.id) });
        break;
      case "online":
        patch(m.id, { online: m.online });
        break;
      case "host":
        this.set({ host: m.id, players: v.players.map((p) => ({ ...p, host: p.id === m.id })) });
        break;
      case "prop":
        this.set({ props: new Map(v.props).set(m.prop.id, m.prop) });
        break;
      case "unprop": {
        const props = new Map(v.props);
        props.delete(m.id);
        this.set({ props });
        break;
      }
      case "ride":
        this.set({ rides: new Map(v.rides).set(m.ride.id, m.ride) });
        break;
      case "unride": {
        const rides = new Map(v.rides);
        rides.delete(m.id);
        this.set({ rides });
        break;
      }
      case "candles": {
        const prop = v.props.get(m.id);
        if (prop) this.set({ props: new Map(v.props).set(m.id, { ...prop, lit: m.lit }) });
        break;
      }
      case "together":
        this.set({ together: m.on });
        break;
      case "night":
        this.set({ night: m.on });
        break;
      case "photo":
        this.set({ photo: m.photo });
        break;
    }
    for (const fn of this.ears) fn(m);
  }

  send(m: ClientMessage) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }
  /** The room's clock, as best we can tell. */
  now() {
    return performance.now() + (Number.isFinite(this.offset) ? this.offset : 0);
  }
  me() {
    return this.view.players.find((p) => p.id === this.view.me) ?? null;
  }

  leave() {
    if (this.view.phase === "over" || (!this.ws && !this.timer)) return;
    this.send({ t: "leave" });
    saveSeat(null);
    this.view = { ...this.view, phase: "over" };
    this.close();
    if (location.hash.startsWith("#join=")) history.replaceState(null, "", location.pathname + location.search);
  }
}

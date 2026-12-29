import type http from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { GENERATOR_VERSION, discoverTileTemplate, sampleElevation } from "@somewhere/scenes";
import { cleanCode, createOrigin, destinationById, type Arrival, type ClientMessage, type RoomError, type ServerMessage } from "@somewhere/shared";
import { buildOffThread } from "./collision.ts";
import { closeWorld, openWorld } from "./footprints.ts";
import { Room, makeCode, type Send } from "./room.ts";

const TICK_MS = 33;
const rooms = new Map<string, Room>();

/** Allows short bursts, then a steady rate. */
class Bucket {
  private left: number;
  private at = Date.now();
  constructor(private size: number, private perSecond: number) {
    this.left = size;
  }
  take() {
    const now = Date.now();
    this.left = Math.min(this.size, this.left + ((now - this.at) / 1000) * this.perSecond);
    this.at = now;
    return this.left >= 1 && (this.left--, true);
  }
}
// Codes are short, so guessing them has to be slow.
const guesses = new Map<string, Bucket>();
const guessing = (ip: string) => {
  let b = guesses.get(ip);
  if (!b) guesses.set(ip, (b = new Bucket(25, 0.4)));
  return b;
};

async function openRoom(place: { lat: number; lon: number; label: string }, arrival: Arrival | null): Promise<Room> {
  const [elevation, template, world] = await Promise.all([sampleElevation(place.lat, place.lon), discoverTileTemplate(), openWorld(place.lat, place.lon)]);
  let code = makeCode();
  while (rooms.has(code)) code = makeCode();
  const room = new Room(code, createOrigin(place.lat, place.lon, place.label, elevation), { template, ...world }, buildOffThread, Date.now, arrival);
  rooms.set(code, room);
  return room;
}

function shut(room: Room) {
  rooms.delete(room.code);
  closeWorld(room.pins.footprints);
}

function connect(ws: WebSocket, ip: string) {
  let room: Room | null = null;
  let me = "";
  let busy = false;
  const flow = new Bucket(120, 60);
  const send: Send = (m: ServerMessage) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  };
  const refuse = (code: RoomError) => send({ t: "error", code });

  const enter = async (m: ClientMessage) => {
    if (m.t !== "host" && m.t !== "join" && m.t !== "resume") return;
    if (m.gen !== GENERATOR_VERSION) return refuse("version");
    if (!guessing(ip).take()) return refuse("slow");
    if (m.t === "host") {
      // A curated destination is looked up in the server's own catalog, so a client can never bend where it points.
      const dest = typeof m.destination === "string" ? destinationById(m.destination) : undefined;
      const spot = dest ? dest.arrival ?? dest.locator : m.place ?? {};
      const { lat, lon } = spot;
      const label = dest ? dest.label : m.place?.label;
      if (typeof lat !== "number" || typeof lon !== "number" || !(Math.abs(lat) <= 85) || !(Math.abs(lon) <= 180)) return refuse("place");
      const opened = await openRoom({ lat, lon, label: String(label ?? "").replace(/[\p{C}]/gu, "").trim().slice(0, 48) || "Planet Crossing" }, dest?.arrival ?? null);
      if (ws.readyState !== ws.OPEN) return shut(opened);
      room = opened;
      me = room.join(m.name, m.avatar, send);
      return;
    }
    const found = rooms.get(cleanCode(String(m.code ?? "")));
    if (!found) return refuse("missing");
    if (m.t === "resume") {
      const seat = found.resume(String(m.token ?? ""), send);
      if (!seat) return refuse("missing");
      room = found;
      me = seat;
      return;
    }
    if (found.full) return refuse("full");
    room = found;
    me = found.join(m.name, m.avatar, send);
  };

  ws.on("message", (raw) => {
    if (!flow.take()) return;
    let m: ClientMessage;
    try {
      m = JSON.parse(String(raw)) as ClientMessage;
    } catch {
      return;
    }
    if (!m || typeof m !== "object") return;
    if (m.t === "ping") return send({ t: "pong", c: Number(m.c) || 0, now: Date.now() });
    if (!room) {
      if (busy) return;
      busy = true;
      enter(m).catch(() => refuse("server")).finally(() => (busy = false));
      return;
    }
    if (!room.holds(me, send)) return;
    if (m.t === "leave") {
      room.leave(me);
      if (room.empty) shut(room);
      room = null;
      ws.close(1000);
      return;
    }
    room.handle(me, m);
  });
  ws.on("close", () => room?.drop(me, send));
  ws.on("error", () => ws.terminate());
}

export function attachRooms(server: http.Server) {
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 4096 });
  const alive = new WeakSet<WebSocket>();
  wss.on("connection", (ws, req) => {
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    connect(ws, req.socket.remoteAddress ?? "");
  });
  setInterval(() => {
    for (const room of rooms.values()) {
      room.tick();
      if (room.empty) shut(room);
    }
  }, TICK_MS);
  setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) ws.terminate();
      alive.delete(ws);
      ws.ping();
    }
    if (guesses.size > 5000) guesses.clear();
  }, 10_000);
}

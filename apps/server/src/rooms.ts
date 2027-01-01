import type http from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { WORLD_VERSION, discoverTileTemplate, sampleElevation } from "@somewhere/scenes";
import { cleanCode, createOrigin, destinationById, type Arrival, type ClientMessage, type RoomError, type ServerMessage } from "@somewhere/shared";
import { buildOffThread } from "./collision.ts";
import { closeWorld, openWorld } from "./footprints.ts";
import { Bucket, perVisitor, visitor } from "./limits.ts";
import { Room, makeCode, type Send } from "./room.ts";

const TICK_MS = 33;
const rooms = new Map<string, Room>();

// Codes are short, so guessing them has to be slow.
const mayTry = perVisitor(25, 0.4);
/** Every room keeps its streets in memory, so one machine only has space for so many. */
const MAX_ROOMS = 40;

type Spot = { lat: number; lon: number; label: string; arrival: Arrival | null };

/** A curated destination is looked up in the server's own catalog, so a client can never bend where it points. */
function spotOf(m: { place?: { lat: number; lon: number; label: string }; destination?: string }): Spot | null {
  const dest = typeof m.destination === "string" ? destinationById(m.destination) : undefined;
  const { lat, lon } = (dest ? dest.arrival ?? dest.locator : m.place) ?? {};
  if (typeof lat !== "number" || typeof lon !== "number" || !(Math.abs(lat) <= 85) || !(Math.abs(lon) <= 180)) return null;
  const label = String((dest ? dest.label : m.place?.label) ?? "").replace(/[\p{C}]/gu, "").trim().slice(0, 48);
  return { lat, lon, label: label || "Planet Crossing", arrival: dest?.arrival ?? null };
}

/** A room that nobody can find yet: it still has to be put in `rooms`. */
async function build(spot: Spot, code: string): Promise<Room> {
  const [elevation, template, world] = await Promise.all([sampleElevation(spot.lat, spot.lon), discoverTileTemplate(), openWorld(spot.lat, spot.lon)]);
  return new Room(code, createOrigin(spot.lat, spot.lon, spot.label, elevation), { template, ...world }, buildOffThread, Date.now, spot.arrival);
}

async function openRoom(spot: Spot): Promise<Room> {
  let code = makeCode();
  while (rooms.has(code)) code = makeCode();
  const room = await build(spot, code);
  rooms.set(code, room);
  return room;
}

function shut(room: Room) {
  // After a trip the code belongs to the room everyone went on to.
  if (rooms.get(room.code) === room) rooms.delete(room.code);
  closeWorld(room.pins.footprints);
}

/** The same party, under the same code, in another place. */
const travelling = new WeakSet<Room>();
async function travel(room: Room, by: string, spot: Spot) {
  if (travelling.has(room)) return;
  travelling.add(room);
  try {
    const next = await build(spot, room.code);
    // The host may have gone home while the new place was being looked up.
    if (rooms.get(room.code) !== room || room.host !== by) return closeWorld(next.pins.footprints);
    rooms.set(room.code, next);
    next.adopt(room);
    shut(room);
  } finally {
    travelling.delete(room);
  }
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
    if (m.gen !== WORLD_VERSION) return refuse("version");
    if (!mayTry(ip)) return refuse("slow");
    if (m.t === "host") {
      const spot = spotOf(m);
      if (!spot) return refuse("place");
      if (rooms.size >= MAX_ROOMS) return refuse("busy");
      const opened = await openRoom(spot);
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
    if (m.t === "travel") {
      if (room.host !== me) return;
      const spot = spotOf(m);
      if (!spot) return send({ t: "stay", code: "place" });
      if (!mayTry(ip)) return send({ t: "stay", code: "slow" });
      travel(room, me, spot).catch(() => send({ t: "stay", code: "server" }));
      return;
    }
    room.handle(me, m);
  });
  ws.on("close", () => room?.drop(me, send));
  ws.on("error", () => ws.terminate());
}

/** Answers how many people are connected. */
export function attachRooms(server: http.Server): () => number {
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 4096 });
  const alive = new WeakSet<WebSocket>();
  wss.on("connection", (ws, req) => {
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    connect(ws, visitor(req));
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
  }, 10_000);
  return () => wss.clients.size;
}

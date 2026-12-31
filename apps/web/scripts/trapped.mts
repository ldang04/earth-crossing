// Usage, from apps/web: SITE=http://localhost:5173/ ../server/node_modules/.bin/tsx scripts/trapped.mts [destinationId…]
// Looks for places a walker can fall into and never leave. It opens a room for each destination, builds the same streets
// the room does, and floods outward from the arrival by the rules of movement. Walking off an edge is a one-way street that
// ends wherever stepMovement lands. Whatever can reach neither the arrival nor the edge of the searched square is a trap.
// `walksBack` is how much of the reached ground, in square metres, still leads home on foot.
// DETAIL=1 lists every trap. CACHE=<dir> keeps the built streets, so a second look at the same places is quick.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { deserialize, serialize } from "node:v8";
import { CollisionWorld, DESTINATIONS, PLAYER_RADIUS, PRESETS, TICK, WALK_SPEED, createOrigin, project, stepMovement, type CollisionPayload, type Destination, type MoveState, type ServerMessage, type WorldOrigin } from "@somewhere/shared";
import { GENERATOR_VERSION, buildCollision, pinFootprints, pinTileTemplate, recordsNear } from "@somewhere/scenes";

const only = process.argv.slice(2);
const site = process.env.SITE ?? "http://localhost:5173/";
const cache = process.env.CACHE;
type Place = { origin: WorldOrigin; chunks: CollisionPayload[] };

async function load(d: Destination): Promise<Place> {
  const file = cache && `${cache}/${d.id}-${GENERATOR_VERSION}.bin`;
  if (file && existsSync(file)) return deserialize(readFileSync(file)) as Place;
  const ws = new WebSocket(`${site.replace(/^http/, "ws")}ws`);
  const welcome = await new Promise<Extract<ServerMessage, { t: "welcome" }>>((yes, no) => {
    ws.onopen = () => ws.send(JSON.stringify({ t: "host", name: "Surveyor", avatar: PRESETS[0], gen: GENERATOR_VERSION, destination: d.id, place: { lat: 0, lon: 0, label: "" } }));
    ws.onmessage = (e) => { const m = JSON.parse(String(e.data)) as ServerMessage; if (m.t === "welcome") yes(m); if (m.t === "error") no(new Error(m.code)); };
    ws.onerror = () => no(new Error("no room server there"));
  });
  pinTileTemplate(welcome.pins.template);
  pinFootprints(welcome.pins.footprints && `${site}api/footprints/${welcome.pins.footprints}`, welcome.pins.enrich, welcome.pins.study ?? null);
  const chunks: CollisionPayload[] = [];
  for (const cx of [-1, 0]) for (const cz of [-1, 0]) chunks.push(await buildCollision(cx, cz, welcome.origin));
  ws.send(JSON.stringify({ t: "leave" }));
  const place = { origin: welcome.origin, chunks };
  if (file) { mkdirSync(cache, { recursive: true }); writeFileSync(file, serialize(place)); }
  return place;
}

const WAYS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;
const STILL = { mx: 0, mz: 0, jog: false };

for (const d of DESTINATIONS) {
  if (!d.arrival || (only.length && !only.includes(d.id))) continue;
  const { origin, chunks } = await load(d);
  const w = new CollisionWorld();
  for (const c of chunks) w.add(c);
  const cliffs = chunks.some((c) => c.maxSlope > 0);
  // Half a metre finds the gap between two walls. A canyon is searched wider and coarser, falling from every third metre of its edges.
  const [CELL, HALF] = cliffs ? [1, 640] : [0.5, 260];
  const N = Math.round((HALF * 2) / CELL);
  const mid = (i: number) => (i + 0.5) * CELL - HALF;
  const cell = (x: number, z: number) => Math.floor((z + HALF) / CELL) * N + Math.floor((x + HALF) / CELL);
  const inside = (x: number, z: number) => Math.abs(x) < HALF && Math.abs(z) < HALF;
  const clear = (x: number, z: number) => w.hasAt(x, z) && !w.blocked(x, z, PLAYER_RADIUS);
  // 1 can be stood on, 2 cannot, 0 not looked at yet.
  const stand = new Uint8Array(N * N);
  const open = (c: number) => (stand[c] ||= clear(mid(c % N), mid((c / N) | 0)) && !w.face(mid(c % N), mid((c / N) | 0)) ? 1 : 2) === 1;
  const raised = new Set<number>();
  for (const c of chunks) for (let i = 0; i < c.decks.length; i += 7) {
    const r = c.decks[i + 4] + 1;
    for (let x = Math.floor((Math.min(c.decks[i], c.decks[i + 2]) - r) / 4); x <= (Math.max(c.decks[i], c.decks[i + 2]) + r) / 4; x++) for (let z = Math.floor((Math.min(c.decks[i + 1], c.decks[i + 3]) - r) / 4); z <= (Math.max(c.decks[i + 1], c.decks[i + 3]) + r) / 4; z++) raised.add(x * 65536 + z);
  }
  const plain = (x: number, z: number) => !raised.has(Math.floor(x / 4) * 65536 + Math.floor(z / 4));

  const walks = new Uint8Array(N * N);
  const into = new Map<number, number[]>();
  const seen = new Uint8Array(N * N);
  const queue: number[] = [];
  const see = (c: number) => { if (!seen[c]) { seen[c] = 1; queue.push(c); } };
  let drops = 0, tallest = 0, longest = 0, endless = 0;
  const stuck: Array<[number, number]> = [];
  /** Where a fall that starts here ends, as a cell that can be stood in. -1 is outside the square, -2 nowhere. */
  const land = (s: MoveState): number => {
    const from = s.y;
    let n = 0;
    for (; s.vy !== 0 && n < 20000; n++) stepMovement(s, STILL, w);
    // Whatever speed is left is walked off, as it is in the game.
    for (let i = 0; i < 60 || (s.vy !== 0 && i < 20000); i++) stepMovement(s, STILL, w);
    if (s.vy !== 0) endless++;
    tallest = Math.max(tallest, from - s.y);
    longest = Math.max(longest, n * TICK);
    if (!inside(s.x, s.z)) return -1;
    const at = cell(s.x, s.z);
    if (open(at)) return at;
    for (const [i, k] of WAYS) if (inside(s.x + i * CELL, s.z + k * CELL) && open(at + i + k * N)) return at + i + k * N;
    // Wedged on a slope: whoever holds a key for ten seconds, whichever way, has to come away from it.
    for (let a = 0; a < 16; a++) {
      const t = { ...s };
      const go = { mx: Math.cos((a / 8) * Math.PI), mz: Math.sin((a / 8) * Math.PI), jog: false };
      for (let i = 0; i < 600; i++) stepMovement(t, go, w);
      for (let i = 0; t.vy !== 0 && i < 20000; i++) stepMovement(t, STILL, w);
      if (!inside(t.x, t.z)) return -1;
      if (Math.abs(t.x - s.x) + Math.abs(t.z - s.z) > 6 && open(cell(t.x, t.z))) return cell(t.x, t.z);
    }
    stuck.push([s.x, s.z]);
    return -2;
  };
  const start = cell(0, 0);
  see(start);
  let escaped = 0;
  const out = new Uint8Array(N * N);
  while (queue.length) {
    const c = queue.pop()!;
    const [i, k] = [c % N, (c / N) | 0];
    const [x, z] = [mid(i), mid(k)];
    if (i === 0 || k === 0 || i === N - 1 || k === N - 1) { out[c] = 1; continue; }
    for (const [b, [dx, dz]] of WAYS.entries()) {
      const next = c + dx + dz * N;
      const l = Math.sqrt(dx * dx + dz * dz) * CELL;
      if (plain(x, z)) {
        // Between two spots on open ground the slope is all there is to ask about, and a cliff is where standing ends.
        const [hx, hz] = [x + (dx * CELL) / 2, z + (dz * CELL) / 2];
        if (!clear(hx, hz)) continue;
        if (open(next)) { walks[c] |= 1 << b; see(next); continue; }
        if (!cliffs || (i + k) % 3 || !w.face(mid(i + dx), mid(k + dz)) || w.height(mid(i + dx), mid(k + dz)) >= w.height(x, z)) continue;
      }
      const n = Math.ceil(l / (WALK_SPEED * TICK));
      let [px, pz] = [x, z];
      for (let q = 1; q <= n; q++) {
        const [qx, qz] = [x + (dx * CELL * q) / n, z + (dz * CELL * q) / n];
        const how = clear(qx, qz) ? w.step(px, pz, w.height(px, pz), qx, qz) : "no";
        if (how === "no") break;
        if (how === "drop") {
          drops++;
          const v = (WALK_SPEED * CELL) / l;
          const to = land({ x: qx, z: qz, vx: dx * v, vz: dz * v, yaw: 0, y: w.height(px, pz), vy: -1e-3 });
          if (to === -1) out[c] = 1;
          if (to >= 0) { into.get(to)?.push(c) ?? into.set(to, [c]); see(to); }
          break;
        }
        [px, pz] = [qx, qz];
        if (q === n && open(next)) { walks[c] |= 1 << b; see(next); }
      }
    }
  }

  const back = (from: number[]) => {
    const home = new Uint8Array(N * N);
    const todo = from.filter((c) => !home[c] && (home[c] = 1));
    while (todo.length) {
      const c = todo.pop()!;
      const visit = (p: number) => { if (!home[p]) { home[p] = 1; todo.push(p); } };
      for (const [b, [dx, dz]] of WAYS.entries()) { const p = c - dx - dz * N; if (p >= 0 && p < N * N && walks[p] & (1 << b)) visit(p); }
      for (const p of into.get(c) ?? []) visit(p);
    }
    return home;
  };
  const returns = back([start]);
  const leaves = back([start, ...Array.from(out.keys()).filter((c) => out[c])]);
  let reached = 0, home = 0;
  const lost: number[] = [];
  for (let c = 0; c < N * N; c++) if (seen[c]) { reached++; if (returns[c]) home++; if (!leaves[c]) lost.push(c); else escaped++; }

  // Neighbouring lost cells are one trap.
  const left = new Set(lost);
  const traps: Array<{ area: number; x: number; z: number; low: number; top: number; from: number[] }> = [];
  const record = recordsNear(d.locator.lat, d.locator.lon)[0];
  const at = project(createOrigin(origin.lat, origin.lon, ""), record.anchor.lat, record.anchor.lon);
  const turn = (record.turnDeg * Math.PI) / 180;
  const local = (x: number, z: number) => [(x - at.x) * Math.cos(turn) + (z - at.z) * Math.sin(turn), -(x - at.x) * Math.sin(turn) + (z - at.z) * Math.cos(turn)].map((v) => +v.toFixed(1));
  for (const first of lost) {
    if (!left.delete(first)) continue;
    const group = [first];
    for (const c of group) for (const [dx, dz] of WAYS) if (left.delete(c + dx + dz * N)) group.push(c + dx + dz * N);
    const heights = group.map((c) => w.height(mid(c % N), mid((c / N) | 0)));
    const m = group.reduce((s, c) => [s[0] + mid(c % N) / group.length, s[1] + mid((c / N) | 0) / group.length], [0, 0]);
    traps.push({ area: group.length * CELL * CELL, x: m[0], z: m[1], low: Math.min(...heights), top: Math.max(...heights), from: group.flatMap((c) => into.get(c) ?? []).filter((c) => leaves[c]) });
  }
  const metres = (n: number) => Math.round(n * CELL * CELL);
  console.log(d.id, JSON.stringify({ reached: metres(reached), walksBack: metres(home), waysOff: drops, tallest: +tallest.toFixed(1), longestSeconds: +longest.toFixed(1), traps: traps.length, trappedArea: metres(lost.length), endless, stuck: stuck.length }));
  if (process.env.DETAIL) for (const t of traps.sort((a, b) => b.area - a.area)) console.log("  ", `${t.area.toFixed(1)} m² at`, local(t.x, t.z), `world ${t.x.toFixed(1)}, ${t.z.toFixed(1)}`, `y ${t.low.toFixed(1)}..${t.top.toFixed(1)}`, `${t.from.length} ways in, as from`, ...[0, 0.33, 0.66].map((k) => t.from[Math.floor(k * t.from.length)]).filter((c) => c !== undefined).map((c) => local(mid(c % N), mid((c / N) | 0)).join(",")));
  if (process.env.DETAIL && stuck.length) console.log("   lands and cannot leave:", stuck.slice(0, 6).map(([x, z]) => local(x, z).join(",")).join("  "));
}
process.exit(0);

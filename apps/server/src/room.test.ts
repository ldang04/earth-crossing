import { describe, expect, it } from "vitest";
import { CollisionWorld, GROUND_SEGS, JOG_SPEED, PRESETS, RIDES, createOrigin, quantizeInput, standing, stepMovement, type ClientMessage, type CollisionPayload, type MoveState, type ServerMessage } from "@somewhere/shared";
import { Room, SEAT_MS } from "./room.ts";

const flat = (cx: number, cz: number, patch: Partial<CollisionPayload> = {}): CollisionPayload => ({ cx, cz, heights: new Float32Array((GROUND_SEGS + 1) ** 2), waterHeights: null, buildings: [], waters: [], circles: new Float32Array(), doors: new Float32Array(), bridges: new Float32Array(), decks: new Float32Array(), maxSlope: 0, roads: [], ...patch });

function setup(ground = flat) {
  let now = 1000;
  const room = new Room("ABCDE", createOrigin(10, 10, "Test"), { template: "t", footprints: null, enrich: null }, async (x, z) => ground(x, z), () => now);
  const inbox = new Map<string, ServerMessage[]>();
  const join = (name: string) => {
    const box: ServerMessage[] = [];
    const send = (m: ServerMessage) => void box.push(structuredClone(m));
    const id = room.join(name, PRESETS[0], send);
    inbox.set(id, box);
    return { id, box, send, last: <T extends ServerMessage["t"]>(t: T) => box.filter((m) => m.t === t).at(-1) as Extract<ServerMessage, { t: T }> | undefined };
  };
  const run = async (ms: number) => {
    for (let i = 0; i < ms; i += 33) {
      now += 33;
      room.tick();
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return { room, join, run };
}

async function pair(ground = flat) {
  const s = setup(ground);
  const a = s.join("Ann");
  await s.run(100);
  s.room.handle(a.id, { t: "ready", x: 5, z: 5, yaw: 0 });
  await s.run(100);
  const b = s.join("Bo");
  s.room.handle(b.id, { t: "ready", x: 0, z: 0, yaw: 0 });
  await s.run(100);
  return { ...s, a, b };
}

describe("room", () => {
  it("puts a guest about two metres from the host", async () => {
    const { b, a } = await pair();
    const at = b.last("warp")!.s;
    expect(Math.hypot(at.x - 5, at.z - 5)).toBeGreaterThan(1.4);
    expect(Math.hypot(at.x - 5, at.z - 5)).toBeLessThan(2.9);
    expect(a.last("joined")!.player.name).toBe("Bo");
  });

  it("replays walking to exactly what the client predicted, and ignores speed cheats", async () => {
    const { room, run, a } = await pair();
    const world = new CollisionWorld();
    for (const x of [-1, 0]) for (const z of [-1, 0]) world.add(flat(x, z));
    const mine: MoveState = standing(world, 5, 5);
    const input = quantizeInput(0.6, 0.8, true);
    for (let seq = 1; seq <= 40; seq++) {
      for (let i = 0; i < 3; i++) stepMovement(mine, input, world);
      room.handle(a.id, { t: "move", e: 0, seq, runs: [[Math.round(input.mx * 127), Math.round(input.mz * 127), 1, 3]] });
      await run(50);
    }
    await run(200);
    expect(a.last("ack")!.s).toEqual(mine);
    const before = a.last("ack")!.s;
    for (let seq = 41; seq < 141; seq++) room.handle(a.id, { t: "move", e: 0, seq, runs: [[127, 0, 1, 90]] });
    await run(1000);
    expect(a.last("ack")!.s.x - before.x).toBeLessThan(JOG_SPEED * 2.9);
  });

  describe("off a terrace", () => {
    // Three metres up, with its edge four metres east of the host.
    const terrace = (cx: number, cz: number) => flat(cx, cz, { decks: new Float32Array([-20, 5, 9, 5, 10, 3, 3]) });
    const east = (seq: number, n: number, on = true) => ({ t: "move" as const, e: 0, seq, runs: [[on ? 127 : 0, 0, 0, n]] as Array<[number, number, 0 | 1, number]> });
    const step = (s: MoveState, w: CollisionWorld, n: number, on = true) => { for (let i = 0; i < n; i++) stepMovement(s, quantizeInput(on ? 1 : 0, 0, false), w); };
    const streets = () => { const w = new CollisionWorld(); for (const x of [-1, 0]) for (const z of [-1, 0]) w.add(terrace(x, z)); return w; };

    it("puts a guest on the terrace beside the host, at its height", async () => {
      const { a, b } = await pair(terrace);
      expect(b.last("warp")!.s).toMatchObject({ y: 3, vy: 0 });
      expect(a.last("joined")!.player.y).toBe(3);
    });

    it("falls exactly as the client predicted, and tells friends how high and how fast", async () => {
      const { room, run, a, b } = await pair(terrace);
      const world = streets();
      const mine = standing(world, 5, 5);
      let highest = 0;
      let aloft = 0;
      for (let seq = 1; seq <= 40; seq++) {
        // Keys are let go once over the edge.
        const on = mine.vy === 0 && mine.y > 0;
        step(mine, world, 3, on);
        room.handle(a.id, east(seq, 3, on));
        await run(50);
        expect(a.last("ack")!.s).toEqual(mine);
        const [, x, , , , y, vy] = b.last("snap")!.p.find((q) => q[0] === a.id)!;
        if (vy < 0) { aloft++; highest = Math.max(highest, y); expect(x).toBeGreaterThan(9); }
      }
      expect(aloft).toBeGreaterThan(3);
      expect(highest).toBeGreaterThan(1.5);
      expect(mine).toMatchObject({ y: 0, vy: 0 });
      expect(b.last("snap")!.p.find((q) => q[0] === a.id)!.slice(5)).toEqual([0, 0]);
    });

    it("brings down whoever drops out, reloads or falls silent in mid-air", async () => {
      const over = async () => {
        const s = await pair(terrace);
        const state = () => s.room.players.get(s.a.id)!.s;
        for (let seq = 1; state().vy === 0 && seq < 60; seq++) { s.room.handle(s.a.id, east(seq, 3)); await s.run(50); }
        expect(state().y).toBeGreaterThan(2);
        return { ...s, state };
      };
      const gone = await over();
      gone.room.drop(gone.a.id, gone.a.send);
      await gone.run(1000);
      expect(gone.state()).toMatchObject({ y: 0, vy: 0 });

      const back = await over();
      const again: ServerMessage[] = [];
      back.room.resume(back.a.last("welcome")!.token, (m) => again.push(structuredClone(m)));
      expect(again[0]).toMatchObject({ t: "welcome", state: { y: 0, vy: 0, vx: 0, vz: 0 } });

      const quiet = await over();
      await quiet.run(700);
      expect(quiet.state().vy, "a hiccup is waited out").toBeLessThan(0);
      await quiet.run(1500);
      expect(quiet.state()).toMatchObject({ y: 0, vy: 0 });
    });

    it("keeps a guest waiting until a falling host has landed", async () => {
      const s = setup(terrace);
      const a = s.join("Ann");
      await s.run(100);
      s.room.handle(a.id, { t: "ready", x: 5, z: 5, yaw: 0 });
      await s.run(100);
      for (let seq = 1; s.room.players.get(a.id)!.s.vy === 0 && seq < 60; seq++) { s.room.handle(a.id, east(seq, 3)); await s.run(50); }
      const b = s.join("Bo");
      s.room.handle(b.id, { t: "ready", x: 0, z: 0, yaw: 0 });
      await s.run(300);
      expect(b.last("warp")).toBeUndefined();
      await s.run(2000);
      expect(b.last("warp")!.s).toMatchObject({ y: 0, vy: 0 });
    });

    it("takes the picture with everyone at their true height", async () => {
      const { room, run, a } = await pair(terrace);
      room.handle(a.id, { t: "photo", act: "plant", shot: { x: 0, y: 5, z: 0, tx: 5, ty: 4, tz: 5, fov: 28, filter: 0, stamp: true } });
      room.handle(a.id, { t: "photo", act: "count" });
      await run(3500);
      expect(a.last("shutter")!.p[0].slice(6)).toEqual([3, 0]);
    });
  });

  it("commits the first of two placements and refuses the second", async () => {
    const { room, a, b } = await pair();
    room.handle(a.id, { t: "place", ref: 1, kind: "gift", x: 5, z: 3.4, yaw: 0 });
    room.handle(b.id, { t: "place", ref: 2, kind: "gift", x: 5, z: 3.4, yaw: 0 });
    expect(room.props.size).toBe(1);
    expect(b.last("refused")).toMatchObject({ ref: 2, reason: "occupied" });
  });

  it("only lets the host move other people's things, or anything when decorating is closed", async () => {
    const { room, a, b } = await pair();
    room.handle(a.id, { t: "place", ref: 1, kind: "gift", x: 5, z: 3.4, yaw: 0 });
    const gift = [...room.props.keys()][0];
    room.handle(b.id, { t: "remove", ref: 2, id: gift });
    expect(b.last("refused")!.reason).toBe("permission");
    room.handle(b.id, { t: "together", on: false });
    expect(room.together).toBe(true);
    room.handle(a.id, { t: "together", on: false });
    room.handle(b.id, { t: "place", ref: 3, kind: "gift", x: 6, z: 7.4, yaw: 0 });
    expect(b.last("refused")).toMatchObject({ ref: 3, reason: "permission" });
  });

  it("keeps a dropped seat for a minute, resumes in place, then promotes", async () => {
    const { room, run, a, b } = await pair();
    const token = a.last("welcome")!.token;
    room.drop(a.id, a.send);
    await run(30_000);
    const again: ServerMessage[] = [];
    expect(room.resume(token, (m) => again.push(m))).toBe(a.id);
    expect(again[0]).toMatchObject({ t: "welcome", state: { x: 5, z: 5 } });
    const send = room.players.get(a.id)!.send!;
    room.drop(a.id, send);
    await run(SEAT_MS + 500);
    expect(room.host).toBe(b.id);
    room.leave(b.id);
    expect(room.empty).toBe(true);
  });

  it("keeps decorations where they were after everybody walks out of range and back", async () => {
    const { room, run, a, b } = await pair();
    room.leave(b.id);
    room.handle(a.id, { t: "place", ref: 1, kind: "gift", x: 5, z: 3.4, yaw: 0 });
    const before = JSON.stringify([...room.props.values()]);
    let seq = 0;
    const walk = async (mx: 127 | -127, seconds: number) => {
      for (let i = 0; i < seconds * 2; i++) {
        room.handle(a.id, { t: "move", e: 0, seq: ++seq, runs: [[mx, 0, 1, 30]] });
        await run(500);
      }
    };
    await walk(127, 420);
    expect(a.last("ack")!.s.x).toBeGreaterThan(1900);
    expect(room.world.hasAt(5, 3.4)).toBe(false);
    await walk(-127, 419);
    expect(room.world.hasAt(5, 3.4)).toBe(true);
    expect(JSON.stringify([...room.props.values()])).toBe(before);
  });

  it("turns the sky for everyone, for those who may, and holds it still during a countdown", async () => {
    const { room, run, a, b } = await pair();
    room.handle(b.id, { t: "night", on: true });
    expect(a.last("night")).toMatchObject({ on: true, by: b.id });
    room.handle(a.id, { t: "together", on: false });
    room.handle(b.id, { t: "night", on: false });
    expect(room.night, "only the host, once friends may not decorate").toBe(true);
    room.handle(a.id, { t: "photo", act: "plant", shot: { x: 0, y: 2, z: 0, tx: 5, ty: 1, tz: 5, fov: 28, filter: 0, stamp: true } });
    room.handle(a.id, { t: "photo", act: "count" });
    room.handle(a.id, { t: "night", on: false });
    expect(room.night).toBe(true);
    await run(3500);
    room.handle(a.id, { t: "night", on: false });
    expect(room.night).toBe(false);
    const late: ServerMessage[] = [];
    room.handle(a.id, { t: "night", on: true });
    room.join("Cy", {}, (m) => late.push(m));
    expect(late[0]).toMatchObject({ t: "welcome", night: true });
  });

  it("passes a message on to the people here, cleaned, and keeps nothing", async () => {
    const { room, join, run, a, b } = await pair();
    const arriving = join("Cy");
    room.handle(a.id, { t: "say", ref: 7, text: "  <b>hi</b>\u202e \n there 👋 " });
    expect(b.last("say")).toEqual({ t: "say", id: a.id, text: "<b>hi</b> there 👋" });
    expect(a.last("say"), "the sender hears that it got through").toEqual({ t: "say", id: a.id, text: "<b>hi</b> there 👋", ref: 7 });
    room.handle(b.id, { t: "say", ref: 1, text: "hello back" });
    expect(a.last("say")).toEqual({ t: "say", id: b.id, text: "hello back" });

    const late = join("Di");
    for (const p of [arriving, late]) room.handle(p.id, { t: "ready", x: 0, z: 0, yaw: 0 });
    await run(200);
    for (const p of [arriving, late]) expect(JSON.stringify(p.box), "nobody hears what was said before they arrived").not.toMatch(/there 👋|hello back/);
    const kept = JSON.stringify([...room.players.values()].map((p) => ({ ...p, send: null }))) + JSON.stringify([...room.props.values()]);
    expect(kept).not.toMatch(/there 👋|hello back/);
  });

  it("lets a few messages through at once, then about one a second for each person", async () => {
    const { room, run, a, b } = await pair();
    const heard = () => b.box.filter((m) => m.t === "say" && m.id === a.id).length;
    for (let ref = 1; ref <= 7; ref++) room.handle(a.id, { t: "say", ref, text: `message ${ref}` });
    expect(heard()).toBe(4);
    expect(a.box.filter((m) => m.t === "unsaid")).toEqual([5, 6, 7].map((ref) => ({ t: "unsaid", ref, reason: "slow" })));
    expect(b.last("unsaid"), "only the sender is told").toBeUndefined();
    room.handle(b.id, { t: "say", ref: 1, text: "my turn" });
    expect(a.last("say")!.text, "one person's hurry is not another's").toBe("my turn");
    await run(1050);
    for (let ref = 8; ref <= 9; ref++) room.handle(a.id, { t: "say", ref, text: `message ${ref}` });
    expect(heard()).toBe(5);
    await run(20_000);
    for (let ref = 10; ref <= 19; ref++) room.handle(a.id, { t: "say", ref, text: `message ${ref}` });
    expect(heard(), "a long silence saves up no more than the usual few").toBe(9);
  });

  it("refuses messages that are too long, empty or not text, without spending the sender's turn", async () => {
    const { room, a, b } = await pair();
    const bad: unknown[] = ["x".repeat(121), "👋".repeat(121), "", " \u200b ", 5, null, undefined, { toString: () => "hi" }, ["hi"]];
    for (const [ref, text] of bad.entries()) room.handle(a.id, { t: "say", ref, text } as ClientMessage);
    for (const ref of ["1", null, NaN, undefined]) room.handle(a.id, { t: "say", ref, text: "hi" } as unknown as ClientMessage);
    room.handle("nobody", { t: "say", ref: 1, text: "hi" });
    expect(b.last("say")).toBeUndefined();
    expect(a.box.filter((m) => m.t === "unsaid")).toEqual(bad.map((_, ref) => ({ t: "unsaid", ref, reason: "unfit" })));
    room.handle(a.id, { t: "say", ref: 50, text: "👋".repeat(120) });
    expect(b.last("say")!.text).toBe("👋".repeat(120));
  });

  it("counts down together, and stops for everyone if somebody leaves", async () => {
    const { room, run, a, b } = await pair();
    const shot = { x: 0, y: 2, z: 0, tx: 5, ty: 1, tz: 5, fov: 28, filter: 1, stamp: true };
    room.handle(a.id, { t: "photo", act: "plant", shot });
    room.handle(b.id, { t: "photo", act: "join" });
    room.handle(b.id, { t: "photo", act: "count" });
    expect(room.photo!.countAt).toBeNull();
    room.handle(a.id, { t: "photo", act: "count" });
    await run(1000);
    room.drop(b.id, b.send);
    expect(a.last("photo")).toMatchObject({ why: "Bo stepped away", photo: { countAt: null } });
    room.handle(a.id, { t: "photo", act: "count", shot: { ...shot, x: 3, ty: 4 } });
    room.handle(a.id, { t: "photo", act: "aim", shot: { ...shot, x: 9 } });
    await run(3500);
    expect(a.last("shutter")!.p).toHaveLength(1);
    expect(a.last("shutter")!.photo.shot, "the view at the click, whatever the lens does afterwards").toMatchObject({ x: 3, ty: 4 });
    expect(room.photo).toBeNull();
  });

  it("lights and puts out a campfire, and nothing that cannot burn", async () => {
    const { room, a } = await pair();
    const { x, z } = a.last("snap")!.p.find((q) => q[0] === a.id)!.reduce((o, v, i) => (i === 1 ? { ...o, x: v as number } : i === 2 ? { ...o, z: v as number } : o), { x: 0, z: 0 });
    for (const [kind, dx] of [["campfire", 2], ["lantern", -2]] as const) room.handle(a.id, { t: "place", ref: 1, kind, x: x + dx, z: z - 1.5, yaw: 0 });
    const [fire, lantern] = ["campfire", "lantern"].map((k) => [...room.props.values()].find((p) => p.kind === k)!);
    expect(fire.lit).toBe(true);
    room.handle(a.id, { t: "candles", id: fire.id, lit: false });
    expect(room.props.get(fire.id)!.lit).toBe(false);
    room.handle(a.id, { t: "candles", id: lantern.id, lit: false });
    expect(room.props.get(lantern.id)!.lit, "a lantern stays on").toBe(true);
  });

  it("catches everyone as they stand, with a pose only if they chose one and stayed", async () => {
    const { room, run, a, b } = await pair();
    const shot = { x: 0, y: 2, z: 0, tx: 5, ty: 1, tz: 5, fov: 28, filter: 0, stamp: true };
    const take = async (during: () => void) => {
      room.handle(a.id, { t: "photo", act: "plant", shot });
      room.handle(b.id, { t: "photo", act: "join" });
      room.handle(a.id, { t: "photo", act: "count" });
      await run(400);
      during();
      await run(3500);
      const p = a.last("shutter")!.p;
      return [a.id, b.id].map((id) => p.find((q) => q[0] === id)!);
    };
    const yaw = (id: string) => a.last("snap")!.p.find((q) => q[0] === id)![3];
    const plain = await take(() => {});
    expect(plain.map((q) => q[4]), "nobody is given a pose").toEqual([null, null]);
    expect(plain.map((q) => q[5])).toEqual([0, 0]);
    for (const q of plain) expect(q[3], "nobody is turned").toBeCloseTo(yaw(q[0]), 2);
    expect((await take(() => room.handle(b.id, { t: "emote", kind: "heart" }))).map((q) => q[4])).toEqual([null, "heart"]);
    expect((await take(() => {})).map((q) => q[4]), "a pose is for one picture").toEqual([null, null]);
    expect((await take(() => room.handle(b.id, { t: "emote", kind: "rain" }))).map((q) => q[4])).toEqual([null, "rain"]);
    expect((await take(() => room.handle(b.id, { t: "emote", kind: "moonwalk" as never }))).map((q) => q[4]), "nobody can strike a pose that does not exist").toEqual([null, null]);
    room.handle(a.id, { t: "photo", act: "plant", shot });
    room.handle(b.id, { t: "photo", act: "join" });
    room.handle(b.id, { t: "emote", kind: "heart" });
    await run(500);
    room.handle(b.id, { t: "move", e: b.last("warp")!.epoch, seq: 1, runs: [[127, 0, 0, 20]] });
    room.handle(a.id, { t: "photo", act: "count" });
    await run(3500);
    expect(a.last("shutter")!.p.find((q) => q[0] === b.id)![4], "walking off ends it").toBeNull();
  });

  it("takes everyone to another place in the seats they hold, and lets the host arrive first", async () => {
    const { room, a, b } = await pair();
    room.handle(a.id, { t: "night", on: true });
    room.handle(a.id, { t: "place", ref: 1, kind: "gift", x: 5, z: 3.4, yaw: 0 });
    const tokens = [a, b].map((p) => p.last("welcome")!.token);
    let now = 5000;
    const next = new Room("ABCDE", createOrigin(20, 20, "Elsewhere"), { template: "t", footprints: null, enrich: null }, async (x, z) => flat(x, z), () => now);
    const run = async (ms: number) => { for (let i = 0; i < ms; i += 33) { now += 33; next.tick(); await Promise.resolve(); await Promise.resolve(); } };
    next.adopt(room);
    expect(room.empty).toBe(true);
    for (const p of [a, b]) expect(p.last("travel")).toEqual({ t: "travel", label: "Elsewhere" });

    // The guest's window is quicker, and waits for somebody to stand beside.
    b.box.length = a.box.length = 0;
    expect(next.resume(tokens[1], b.send)).toBe(b.id);
    expect(b.last("welcome")).toBeUndefined();
    expect(next.resume(tokens[0], a.send)).toBe(a.id);
    expect(a.last("welcome")).toMatchObject({ you: a.id, code: "ABCDE", state: null, spawn: null, night: true, props: [] });
    next.handle(a.id, { t: "ready", x: 5, z: 5, yaw: 0 });
    await run(100);
    expect(b.last("welcome")!.spawn).toMatchObject({ x: 5, z: 5 });
    next.handle(b.id, { t: "ready", x: 0, z: 0, yaw: 0 });
    await run(100);
    expect(Math.hypot(b.last("warp")!.s.x - 5, b.last("warp")!.s.z - 5)).toBeLessThan(2.9);
  });

  it("gives up the seat of a friend who never follows", async () => {
    const { room, a, b } = await pair();
    const token = a.last("welcome")!.token;
    let now = 5000;
    const next = new Room("ABCDE", createOrigin(20, 20, "Elsewhere"), { template: "t", footprints: null, enrich: null }, async (x, z) => flat(x, z), () => now);
    next.adopt(room);
    next.resume(token, a.send);
    now += SEAT_MS + 100;
    next.tick();
    expect([...next.players.keys()]).toEqual([a.id]);
    expect(a.last("gone")).toMatchObject({ id: b.id });
  });

  describe("rides", () => {
    const ahead = (seq: number, e: number, n = 12): ClientMessage => ({ t: "move", e, seq, runs: [[0, 127, 0, n]] });
    const state = (r: Room, id: string) => r.players.get(id)!.s;
    const only = (r: Room) => [...r.rides.values()][0];
    const go = async (s: Awaited<ReturnType<typeof pair>>, id: string, times: number) => {
      const e = s.room.players.get(id)!.epoch;
      for (let i = 1; i <= times; i++) {
        s.room.handle(id, ahead(i, e));
        await s.run(198);
      }
    };
    const together = async () => {
      const s = await pair();
      s.room.handle(s.a.id, { t: "ride", act: "call", kind: "tandem" });
      await s.run(300);
      s.room.handle(s.b.id, { t: "ride", act: "on", id: only(s.room).id });
      await s.run(300);
      return s;
    };

    it("goes exactly where the browser says it does, and leaves old steps behind", async () => {
      const { room, run, a, b } = await pair();
      room.handle(a.id, { t: "ride", act: "call", kind: "bike" });
      const warp = a.last("warp")!;
      expect(b.last("ride")!.ride).toMatchObject({ kind: "bike", by: a.id, riders: [a.id] });
      // A step made on foot, still on its way when they got on.
      room.handle(a.id, ahead(1, warp.epoch - 1));
      const world = new CollisionWorld();
      for (const x of [-1, 0]) for (const z of [-1, 0]) world.add(flat(x, z));
      const mine = { ...warp.s };
      for (let seq = 1; seq <= 8; seq++) {
        room.handle(a.id, ahead(seq, warp.epoch));
        for (let i = 0; i < 12; i++) stepMovement(mine, quantizeInput(0, 1, false), world, [], RIDES.bike);
        await run(198);
      }
      await run(200);
      expect(a.last("ack")!.s).toEqual(mine);
      expect(mine.z - warp.s.z).toBeGreaterThan(8);
    });

    it("gets off beside it, leaves it standing, and a friend may borrow it", async () => {
      const s = await pair();
      const { room, run, a, b } = s;
      room.handle(a.id, { t: "ride", act: "call", kind: "scooter" });
      await run(300);
      room.handle(a.id, { t: "ride", act: "off" });
      const ride = only(room);
      expect(ride.riders).toEqual([null]);
      const off = Math.hypot(state(room, a.id).x - ride.x, state(room, a.id).z - ride.z);
      expect(off).toBeGreaterThan(0.6);
      expect(off).toBeLessThan(1.4);
      room.handle(b.id, { t: "ride", act: "on", id: ride.id });
      expect(only(room).riders).toEqual([b.id]);
      expect(state(room, b.id)).toMatchObject({ x: ride.x, z: ride.z });
      // Another one of our own does not take it from under them.
      await run(300);
      room.handle(a.id, { t: "ride", act: "call", kind: "bike" });
      expect(room.rides.size).toBe(2);
      await run(300);
      room.handle(a.id, { t: "ride", act: "off" });
      await run(300);
      room.handle(a.id, { t: "ride", act: "away" });
      expect([...room.rides.values()].map((r) => r.riders)).toEqual([[b.id]]);
    });

    it("carries a passenger, who cannot steer", async () => {
      const s = await together();
      const { room, a, b } = s;
      expect(only(room).riders).toEqual([a.id, b.id]);
      const from = state(room, a.id).z;
      await go(s, b.id, 3);
      expect(state(room, a.id).z).toBe(from);
      await go(s, a.id, 5);
      expect(state(room, a.id).z).toBeGreaterThan(from + 4);
      expect(state(room, b.id)).toEqual(state(room, a.id));
    });

    it.each(["hops off", "drops out", "leaves"])("hands the bars to the passenger when the driver %s", async (how) => {
      const s = await together();
      const { room, a, b } = s;
      await go(s, a.id, 3);
      if (how === "hops off") room.handle(a.id, { t: "ride", act: "off" });
      else if (how === "drops out") room.drop(a.id, a.send);
      else room.leave(a.id);
      expect(only(room).riders).toEqual([b.id, null]);
      const from = state(room, b.id).z;
      await go(s, b.id, 4);
      expect(state(room, b.id).z).toBeGreaterThan(from + 3);
    });

    it("remembers what was asked for in the air, or before there was ground to stand on", async () => {
      const { room, join, run } = setup();
      const a = join("Ann");
      room.handle(a.id, { t: "ready", x: 5, z: 5, yaw: 0 });
      room.handle(a.id, { t: "ride", act: "call", kind: "bike" });
      expect(room.rides.size).toBe(0);
      await run(200);
      expect(only(room).riders).toEqual([a.id]);
      Object.assign(state(room, a.id), { y: 3, vy: -1 });
      room.handle(a.id, { t: "ride", act: "off" });
      expect(only(room).riders).toEqual([a.id]);
      await run(3000);
      expect(state(room, a.id)).toMatchObject({ y: 0, vy: 0 });
      expect(only(room).riders).toEqual([null]);
    });

    it("refuses what is out of reach, full or nonsense, and folds up after whoever leaves", async () => {
      const { room, run, a, b } = await pair();
      room.handle(a.id, { t: "ride", act: "call", kind: "rocket" as "bike" });
      expect(room.rides.size).toBe(0);
      room.handle(a.id, { t: "ride", act: "call", kind: "bike" });
      const { id } = only(room);
      room.handle(b.id, { t: "ride", act: "on", id });
      expect(only(room).riders).toEqual([a.id]);
      await run(300);
      room.handle(a.id, { t: "ride", act: "off" });
      Object.assign(state(room, b.id), { x: 40, z: 40 });
      room.handle(b.id, { t: "ride", act: "on", id });
      expect(only(room).riders).toEqual([null]);
      room.leave(a.id);
      expect(room.rides.size).toBe(0);
      expect(b.last("unride")!.id).toBe(id);
    });
  });
});

import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { LINH, MINH, join, me, person, them } from "./helpers.ts";

/** Where the pictures go: SHOTS=<dir>, or beside the test's other output. */
const shots = (own: string) => {
  const dir = process.env.SHOTS ?? own;
  mkdirSync(dir, { recursive: true });
  return dir;
};
type Spot = readonly [x: number, z: number];
/** A landmark's own metres, as its record is written in, turned into the room's. */
const frame = async (page: Page, anchor: { lat: number; lon: number }, turnDeg: number) => {
  const o = await page.evaluate(() => (window as any).__game.streamer.origin);
  const [ox, oz] = [(anchor.lon - o.lon) * o.metersPerDegLon, -(anchor.lat - o.lat) * o.metersPerDegLat];
  const t = (turnDeg * Math.PI) / 180;
  return ([x, z]: Spot): Spot => [ox + x * Math.cos(t) - z * Math.sin(t), oz + x * Math.sin(t) + z * Math.cos(t)];
};
/** Opens one of our own places from its picture. Room codes never go into review pictures. */
const visit = async (page: Page, name: RegExp) => {
  await page.goto("/");
  await page.getByRole("button", { name }).first().click();
  await expect(page.locator(".play")).toHaveAttribute("data-ready", "true", { timeout: 90_000 });
  await veil(page);
  await page.waitForTimeout(1500);
};
const veil = (page: Page) => page.addStyleTag({ content: '[data-testid="code"] { filter: blur(9px) }' });
const state = (page: Page) => page.evaluate(() => { const g = (window as any).__game; return { ...g.state, shown: g.doll.root.position.y as number, corrections: g.corrections as number }; });
const face = (page: Page, [x, z]: Spot) => page.evaluate(([x, z]) => { const g = (window as any).__game; g.rig.yaw = Math.atan2(x - g.state.x, z - g.state.z); }, [x, z]);
/** Turns the view toward each spot in turn and holds W until it is reached, or until `done`. */
const walk = async (page: Page, route: Spot[], done?: () => Promise<boolean>) => {
  await face(page, route[0]);
  await page.waitForTimeout(500);
  await page.keyboard.down("w");
  for (const to of route) for (let i = 0; ; i++) {
    expect(i, `on the way to ${to}, at ${JSON.stringify(await me(page))}`).toBeLessThan(250);
    await face(page, to);
    await page.waitForTimeout(40);
    const s = await me(page);
    if (Math.hypot(s.x - to[0], s.z - to[1]) < 0.6 || (await done?.())) break;
  }
  await page.keyboard.up("w");
};
/** Notes every drawn frame: our own feet, or a friend's. */
const watch = (page: Page) => page.evaluate(() => {
  const g = (window as any).__game;
  const log: number[][] = ((window as any).__feet = []);
  const note = () => {
    const r = [...g.remotes.values()][0] as any;
    log.push([performance.now(), g.doll.root.position.y, g.state.vy, r ? r.doll.root.position.y : 0, r ? r.doll.falling : 0]);
    requestAnimationFrame(note);
  };
  note();
});
const seen = (page: Page) => page.evaluate(() => (window as any).__feet as number[][]);

test("walks off the ledge by the Low Library steps, and a friend sees it", async ({ browser }, info) => {
  const out = shots(info.outputDir);
  const a = await person(browser, "Linh", LINH);
  const b = await person(browser, "Minh", MINH);
  await visit(a, /Columbia/);
  await join(b, await a.getByTestId("code").innerText());
  await veil(b);
  const at = await frame(a, { lat: 40.80783, lon: -73.96213 }, 29);
  await b.waitForTimeout(1600);
  // The friend waits on the terrace below. Linh climbs the steps and goes out on the stone block beside them.
  await walk(b, ([[-6, 9], [-8, 0], [-19, -5], [-19.4, -9.3], [-27, -9.3]] as Spot[]).map(at));
  await walk(a, ([[-6, 9], [-6, 0], [-8, -9], [-12.5, -18.9], [-16, -19], [-16.6, -16.6]] as Spot[]).map(at));
  await face(b, at([-20.5, -14]));
  await face(a, at([-30, -16.6]));
  await a.waitForTimeout(1200);
  const top = await state(a);
  await a.screenshot({ path: `${out}/columbia-1-before.png` });
  await Promise.all([watch(a), watch(b)]);

  await a.keyboard.down("w");
  await a.waitForFunction(() => (window as any).__game.state.vy < -5.5, null, { polling: "raf" });
  await a.keyboard.up("w");
  // Friends are drawn a moment behind the room, so the same instant comes to them a little later.
  const theirs = b.waitForFunction(() => ([...(window as any).__game.remotes.values()][0] as any).doll.falling > 6.5, null, { polling: "raf" }).then(() => b.screenshot({ path: `${out}/columbia-2-falling-friend.png` }));
  await Promise.all([a.screenshot({ path: `${out}/columbia-2-falling.png` }), theirs]);
  await a.waitForFunction(() => (window as any).__game.state.vy === 0, null, { polling: "raf" });
  await a.waitForTimeout(900);
  const low = await state(a);
  await Promise.all([a.screenshot({ path: `${out}/columbia-3-landed.png` }), b.screenshot({ path: `${out}/columbia-3-landed-friend.png` })]);

  expect(top.y - low.y, "from the block to the terrace").toBeCloseTo(3.9, 1);
  expect(low.shown).toBeCloseTo(low.y, 1);
  expect(low.corrections, "the room saw the same fall").toBeLessThanOrEqual(1);
  await expect.poll(async () => { const [t, m] = [await them(b), await me(a)]; return Math.hypot(t.x - m.x, t.z - m.z); }).toBeLessThan(0.05);

  for (const [who, page, y, v] of [["Linh", a, 1, 2], ["her friend", b, 3, 4]] as const) {
    const log = await seen(page);
    const falling = log.filter((f) => f[v] !== 0);
    expect(falling.length, `${who} sees the fall`).toBeGreaterThan(8);
    // Never up again on the way down, and never faster than the fall itself.
    for (let i = 1; i < log.length; i++) {
      expect(log[i][y] - log[i - 1][y], `${who}: no hop`).toBeLessThan(0.06);
      expect(log[i - 1][y] - log[i][y], `${who}: no jump cut`).toBeLessThan(0.3 + ((log[i][0] - log[i - 1][0]) / 1000) * 16);
    }
    expect(log.at(-1)![y]).toBeCloseTo(low.y, 1);
    expect(Math.abs(log.at(-1)![v])).toBe(0);
  }

  // There is no way back up but the steps.
  await a.waitForTimeout(300);
  await face(a, at([-10, -16.6]));
  await a.keyboard.down("w");
  await a.waitForTimeout(1500);
  await a.keyboard.up("w");
  expect((await state(a)).y).toBeCloseTo(low.y, 1);

  console.log("columbia | corrections", (await state(a)).corrections, (await state(b)).corrections);
  await a.context().close();
  await b.context().close();
});

test("a reload in mid-air comes back at the bottom, and a cliff carries you down", async ({ browser }, info) => {
  const out = shots(info.outputDir);
  const a = await person(browser, "Linh", LINH);
  await visit(a, /Grand Canyon/);
  const at = await frame(a, { lat: 36.0617, lon: -112.1077 }, 0);
  // Round the end of the railing and out onto the open rim.
  await walk(a, ([[-20, 8], [-40, 14], [-45.7, 10], [-46, 1.5]] as Spot[]).map(at));
  await face(a, at([-46.5, -40]));
  await a.waitForTimeout(1200);
  const top = await state(a);
  await a.screenshot({ path: `${out}/canyon-1-before.png` });
  await a.keyboard.down("w");
  await a.waitForFunction((y) => (window as any).__game.state.y < y - 15, top.y, { polling: "raf", timeout: 30_000 });
  await a.keyboard.up("w");
  await a.waitForFunction((y) => (window as any).__game.state.y < y - 35, top.y, { polling: "raf", timeout: 30_000 });
  await a.screenshot({ path: `${out}/canyon-2-sliding.png` });
  const mid = await state(a);
  expect(mid.vy, "still on the way down with no key held").toBeLessThan(-3);

  await a.reload();
  await expect(a.locator(".play")).toHaveAttribute("data-ready", "true", { timeout: 60_000 });
  await veil(a);
  await a.waitForTimeout(1500);
  const low = await state(a);
  await a.screenshot({ path: `${out}/canyon-3-landed.png` });
  expect(low.vy).toBe(0);
  expect(low.y).toBeLessThan(mid.y - 20);
  expect(low.shown).toBeCloseTo(low.y, 1);
  expect(low.corrections).toBe(0);

  // Not stuck where they landed.
  let away = 0;
  for (const key of ["w", "d", "a"]) {
    await a.keyboard.down(key);
    await a.waitForTimeout(1200);
    await a.keyboard.up(key);
    const on = await state(a);
    away = Math.max(away, Math.hypot(on.x - low.x, on.z - low.z));
  }
  const on = await state(a);
  expect(away).toBeGreaterThan(3);
  console.log("canyon | fell", (top.y - low.y).toFixed(0), "m | corrections", mid.corrections, on.corrections);
  await a.context().close();
});

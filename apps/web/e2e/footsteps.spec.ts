import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { LINH, MINH, join, person } from "./helpers.ts";

type Spot = readonly [x: number, z: number];
type Step = { on: string; hurry: number; foot: string; loud: number };

/** Columbia's own metres, as its record is written in, turned into the room's. */
const columbia = async (page: Page) => {
  const o = await page.evaluate(() => (window as any).__game.streamer.origin);
  const [ox, oz] = [(-73.96213 - o.lon) * o.metersPerDegLon, -(40.80783 - o.lat) * o.metersPerDegLat];
  const t = (29 * Math.PI) / 180;
  return ([x, z]: Spot): Spot => [ox + x * Math.cos(t) - z * Math.sin(t), oz + x * Math.sin(t) + z * Math.cos(t)];
};
const face = (page: Page, [x, z]: Spot) => page.evaluate(([x, z]) => { const g = (window as any).__game; g.rig.yaw = Math.atan2(x - g.state.x, z - g.state.z); }, [x, z]);
const walk = async (page: Page, route: Spot[]) => {
  await face(page, route[0]);
  await page.keyboard.down("w");
  for (const to of route) for (let i = 0; ; i++) {
    const s = await page.evaluate(() => ({ ...(window as any).__game.state }));
    expect(i, `on the way to ${to}, at ${s.x}, ${s.z}`).toBeLessThan(300);
    if (Math.hypot(s.x - to[0], s.z - to[1]) < 0.7) break;
    await face(page, to);
    await page.waitForTimeout(40);
  }
  await page.keyboard.up("w");
  await page.waitForTimeout(700);
};
/** Everything the page plays as a footfall from here on. */
const listen = (page: Page) => page.evaluate(async () => {
  // The very copy the game uses: the dev server gives an edited file a new address.
  const url = performance.getEntriesByType("resource").map((r) => r.name).find((n) => n.includes("/src/ui/sound.ts"))!;
  const { sound } = await import(/* @vite-ignore */ url);
  const play = sound.step;
  (window as any).__steps = [];
  sound.step = (on: string, hurry: number, foot: string, loud: number) => { (window as any).__steps.push({ on, hurry, foot, loud }); play(on, hurry, foot, loud); };
});
const heard = (page: Page) => page.evaluate(() => (window as any).__steps.splice(0) as Step[]);

test("feet are heard on what they walk on, faster at a run, and never while standing or falling", async ({ browser }, info) => {
  const out = process.env.SHOTS ?? info.outputDir;
  mkdirSync(out, { recursive: true });
  const a = await person(browser, "Linh", LINH);
  const b = await person(browser, "Minh", MINH);
  await a.goto("/");
  await a.getByRole("button", { name: /Columbia/ }).first().click();
  await expect(a.locator(".play")).toHaveAttribute("data-ready", "true", { timeout: 90_000 });
  await a.waitForTimeout(1500);
  await join(b, await a.getByTestId("code").innerText());
  await b.waitForTimeout(1600);
  const at = await columbia(a);
  await Promise.all([listen(a), listen(b)]);

  await a.waitForTimeout(1500);
  expect(await heard(a), "standing still").toEqual([]);

  // Two seconds each way along the plaza.
  const go = async (jog: boolean) => {
    await heard(a);
    await heard(b);
    if (jog) await a.keyboard.down("Shift");
    await a.keyboard.down("w");
    await a.waitForTimeout(2000);
    await a.keyboard.up("w");
    if (jog) await a.keyboard.up("Shift");
    await a.waitForTimeout(700);
    return heard(a);
  };
  await face(a, at([-20, 20]));
  const slow = await go(false);
  const theirs = (await heard(b)).filter((s) => s.loud < 1);
  await face(a, at([20, 20]));
  const fast = await go(true);
  console.log("steps | walking", slow.length, "running", fast.length, "heard by the friend", theirs.length, "at most", Math.max(0, ...theirs.map((s) => s.loud)).toFixed(2));
  expect(slow.length).toBeGreaterThan(6);
  expect(slow.length).toBeLessThan(14);
  expect(fast.length).toBeGreaterThan(slow.length * 1.3);
  expect(slow.every((s) => s.on === "stone")).toBe(true);
  expect(Math.max(...fast.map((s) => s.hurry))).toBeGreaterThan(0.9);
  for (const run of [slow, fast]) for (let i = 1; i < run.length; i++) expect(run[i].foot, "left, right, left").not.toBe(run[i - 1].foot);
  expect(theirs.length, "a friend nearby hears them too, softly").toBeGreaterThan(2);

  // Over the raised lawn on the terrace, and off its outer edge beside the library.
  await walk(a, ([[-6, 9], [-8, 0], [-19, -5], [-19.4, -9.3], [-27, -9.3]] as Spot[]).map(at));
  await heard(a);
  await walk(a, [at([-34, -15])]);
  expect((await heard(a)).map((s) => s.on), "on the lawn").toContain("grass");
  await walk(a, ([[-34, -9.3], [-42.6, -9.3], [-42.6, -29]] as Spot[]).map(at));
  await face(a, at([-60, -29]));
  await a.waitForTimeout(900);
  await a.addStyleTag({ content: '[data-testid="code"] { filter: blur(9px) }' });
  await a.screenshot({ path: `${out}/ledge-1-before.png` });
  const top = await a.evaluate(() => (window as any).__game.state.y as number);
  await a.evaluate(() => {
    const w = window as any;
    const f = w.__game.frame.bind(w.__game);
    w.__aloft = 0;
    w.__game.frame = (dt: number) => { const n = w.__steps.length; f(dt); if (w.__game.state.vy !== 0) w.__aloft += w.__steps.length - n; };
  });
  await a.keyboard.down("w");
  await a.waitForFunction(() => (window as any).__game.state.vy < -5, null, { polling: "raf" });
  await a.keyboard.up("w");
  await a.screenshot({ path: `${out}/ledge-2-falling.png` });
  await a.waitForFunction(() => (window as any).__game.state.vy === 0, null, { polling: "raf" });
  await a.waitForTimeout(900);
  await a.screenshot({ path: `${out}/ledge-3-landed.png` });
  const low = await a.evaluate(() => ({ y: (window as any).__game.state.y as number, aloft: (window as any).__aloft as number }));
  console.log("ledge | dropped", (top - low.y).toFixed(2), "m");
  expect(top - low.y).toBeGreaterThan(2);
  expect(low.aloft, "no steps in the air").toBeLessThanOrEqual(1);
  await a.context().close();
  await b.context().close();
});

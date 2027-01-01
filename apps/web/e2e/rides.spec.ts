import { expect, test, type Page } from "@playwright/test";
import { LINH, MINH, host, join, person } from "./helpers.ts";

const ask = <T>(page: Page, what: string) => page.evaluate(what) as Promise<T>;
const seat = (page: Page) => ask<number | null>(page, "__game.seat()?.seat ?? null");
const speed = (page: Page) => ask<number>(page, "Math.hypot(__game.state.vx, __game.state.vz)");
/** How far a doll's hands are from the grips, in metres, as it is drawn. */
const reach = (page: Page, doll: string) => ask<number>(page, `(() => {
  const d = ${doll}; d.root.updateWorldMatrix(true, true);
  const v = d.root.position.clone();
  return Math.max(...["foreL", "foreR"].map((j, i) => { const want = d.root.localToWorld(d.perch.hands[i].clone().divideScalar(1.5)); return d.joints[j].localToWorld(v.set(0, -0.118, 0)).distanceTo(want); }));
})()`);
const FRIEND = "[...__game.remotes.values()][0]";

test("a bike, a scooter and a bike for two, with a friend on the back", async ({ browser }, info) => {
  const a = await person(browser, "Linh", LINH);
  const code = await host(a, "Columbia University");
  const b = await person(browser, "Minh", MINH);
  await join(b, code);
  await a.waitForTimeout(2500);

  // By mouse, then by key. Each is quicker than running, and each leaves hands on the bars.
  for (const [i, name] of ["Bike", "Scooter"].entries()) {
    if (i === 0) {
      await a.getByRole("button", { name: "Rides" }).click();
      await a.screenshot({ path: info.outputPath("picker.png") });
      await a.getByRole("menuitem", { name, exact: true }).click();
    } else {
      await a.keyboard.press("f");
      await a.keyboard.press("2");
    }
    await expect.poll(() => seat(a)).toBe(0);
    await a.waitForTimeout(600);
    expect(await reach(a, "__game.doll")).toBeLessThan(0.05);
    await expect.poll(() => ask<string>(b, "[...__game.shownRides.values()].map((r) => r.riders.length + r.kind).join()")).toBe(`1${name.toLowerCase()}`);
    const turn = i * Math.PI;
    await ask(a, `void (__game.rig.yaw = Math.PI / 2 + ${turn})`);
    await a.keyboard.down("w");
    await a.waitForTimeout(1300);
    expect(await speed(a)).toBeGreaterThan(8);
    expect(await reach(a, "__game.doll")).toBeLessThan(0.05);
    await a.screenshot({ path: info.outputPath(`${name}.png`) });
    await a.keyboard.up("w");
    await expect.poll(() => speed(a), { timeout: 8000 }).toBe(0);
    await a.keyboard.press("f");
    await expect.poll(() => seat(a)).toBe(null);
    await expect.poll(() => ask<string>(b, "JSON.stringify([...__game.shownRides.values()].map((r) => r.riders))")).toBe("[[null]]");
  }

  // Back together for the long one.
  await ask(b, "void __game.room.send({ t: 'ride', act: 'call', kind: 'bike' })");
  await expect.poll(() => seat(b)).toBe(0);
  for (let i = 0; i < 40; i++) {
    const d = await ask<number>(b, `(() => { const g = __game, r = ${FRIEND}; g.rig.yaw = Math.atan2(r.x - g.state.x, r.z - g.state.z); return Math.hypot(r.x - g.state.x, r.z - g.state.z); })()`);
    if (d < 3) break;
    await b.keyboard.down("w");
    await b.waitForTimeout(Math.min(250, d * 40));
    await b.keyboard.up("w");
    await b.waitForTimeout(d < 12 ? 700 : 50);
  }
  await b.keyboard.press("f");
  await expect.poll(() => seat(b)).toBe(null);
  await ask(b, "void __game.room.send({ t: 'ride', act: 'away' })");
  await a.waitForTimeout(400);
  await a.keyboard.press("f");
  await a.keyboard.press("3");
  await expect.poll(() => seat(a)).toBe(0);
  await expect(b.locator(".reach")).toContainText("Hop on the back");
  await b.keyboard.press("e");
  await expect.poll(() => seat(b)).toBe(1);
  await a.waitForTimeout(900);
  await ask(a, "void (__game.rig.yaw = __game.state.yaw + 0.8)");
  await a.keyboard.down("w");
  for (let i = 0; i < 4; i++) {
    await a.waitForTimeout(250);
    for (const [page, doll] of [[a, "__game.doll"], [a, `${FRIEND}.doll`], [b, "__game.doll"], [b, `${FRIEND}.doll`]] as const) expect(await reach(page, doll)).toBeLessThan(0.06);
    // One bicycle under both of them, on either screen.
    for (const page of [a, b]) expect(await ask<number>(page, `__game.doll.root.position.distanceTo(${FRIEND}.doll.root.position)`)).toBeLessThan(0.02);
  }
  await b.screenshot({ path: info.outputPath("passenger.png") });
  await a.keyboard.up("w");
  await expect.poll(() => speed(a), { timeout: 8000 }).toBe(0);
  await a.waitForTimeout(500);
  const side = (page: Page) => ask(page, "void Object.assign(__game.rig, { yaw: __game.state.yaw + Math.PI + 1.2, pitch: 5, zoom: 5 })");
  await side(a);
  await a.waitForTimeout(700);
  await a.screenshot({ path: info.outputPath("two.png") });

  // A postcard has both of them in the saddle.
  await a.keyboard.press("c");
  await b.getByRole("button", { name: "Join photo" }).click();
  await a.waitForTimeout(1200);
  await a.keyboard.press("c");
  await expect(a.locator("img[src^='blob:']").first()).toBeVisible({ timeout: 20000 });
  await a.waitForTimeout(1200);
  await a.screenshot({ path: info.outputPath("postcard.png") });
  await a.keyboard.press("Escape");
  await b.keyboard.press("Escape");
  await a.waitForTimeout(600);

  // The driver reloads, and the friend has the bars.
  await a.reload();
  await expect.poll(() => seat(b), { timeout: 20000 }).toBe(0);
  const from = await ask<number>(b, "__game.state.x");
  await b.keyboard.down("w");
  await b.waitForTimeout(900);
  await b.keyboard.up("w");
  expect(Math.abs((await ask<number>(b, "__game.state.x")) - from) + (await speed(b))).toBeGreaterThan(1);
  expect(await ask<number>(b, "__game.corrections")).toBe(0);
});

test("five tools fit a phone, and getting off needs no keyboard", async ({ browser }, info) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
  await context.addInitScript((me) => localStorage.setItem("somewhere.me", me), JSON.stringify({ name: "Linh", avatar: LINH }));
  const page = await context.newPage();
  await host(page, "Columbia University");
  const boxes = async () => Promise.all([".stick", ".tools"].map(async (s) => (await page.locator(s).boundingBox())!));
  const [stick, tools] = await boxes();
  await page.getByRole("button", { name: "Rides" }).tap();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("phone.png") });
  const sheet = (await page.locator(".ride-sheet").boundingBox())!;
  expect(sheet.x).toBeGreaterThanOrEqual(0);
  expect(sheet.x + sheet.width).toBeLessThanOrEqual(375);
  expect(stick.x + stick.width).toBeLessThanOrEqual(tools.x);
  await page.getByRole("menuitem", { name: "Scooter" }).tap();
  await expect.poll(() => seat(page)).toBe(0);
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath("phone-riding.png") });
  await page.getByRole("button", { name: "Hop off" }).tap();
  await expect.poll(() => seat(page)).toBe(null);
});

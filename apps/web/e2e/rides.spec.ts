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

test("a ride is heard softly while it rolls, by a friend as well, and never after", async ({ browser }) => {
  const hear = (page: Page) => page.addInitScript(() => {
    // Whatever goes to the speakers also goes through a meter.
    const w = window as any;
    const connect = AudioNode.prototype.connect as any;
    (AudioNode.prototype as any).connect = function (to: any, ...rest: any[]) {
      if (to instanceof AudioDestinationNode) {
        const meter = (w.__meter = new AnalyserNode(this.context, { fftSize: 8192, smoothingTimeConstant: 0 }));
        connect.call(this, meter);
      }
      return connect.call(this, to, ...rest);
    };
    w.__level = async (ms: number) => {
      const wave = new Float32Array(8192);
      let [sum, n, peak, weight, total] = [0, 0, 0, 0, 0];
      const bins = new Float32Array(4096);
      for (const end = performance.now() + ms; performance.now() < end; await new Promise((r) => setTimeout(r, 120))) {
        w.__meter.getFloatTimeDomainData(wave);
        for (const v of wave) { sum += v * v; n++; peak = Math.max(peak, Math.abs(v)); }
        w.__meter.getFloatFrequencyData(bins);
        bins.forEach((db, i) => { const p = 10 ** (db / 10); total += p; weight += (p * i * w.__meter.context.sampleRate) / 8192; });
      }
      return { rms: Math.sqrt(sum / n), peak, centre: total ? weight / total : 0 };
    };
  });
  const level = (page: Page, ms: number) => ask<{ rms: number; peak: number; centre: number }>(page, `__level(${ms})`);
  const a = await person(browser, "Linh", LINH);
  const b = await person(browser, "Minh", MINH);
  await Promise.all([hear(a), hear(b)]);
  const code = await host(a, "Columbia University");
  await join(b, code);
  await b.mouse.click(400, 300);
  await a.waitForTimeout(3500);
  const ride = async (kind: string, yaw: number) => {
    await a.keyboard.press("f");
    await a.keyboard.press(kind);
    await expect.poll(() => seat(a)).toBe(0);
    await a.waitForTimeout(1800);
    expect((await level(a, 400)).rms, "standing still").toBeLessThan(1e-4);
    await ask(a, `void (__game.rig.yaw = ${yaw})`);
    await a.keyboard.down("w");
    await a.waitForTimeout(250);
    const [mine, theirs] = await Promise.all([level(a, 1300), level(b, 1300)]);
    await a.keyboard.up("w");
    await expect.poll(() => speed(a), { timeout: 8000 }).toBe(0);
    await a.waitForTimeout(1600);
    expect((await level(a, 400)).rms, "stopped").toBeLessThan(1e-4);
    await a.keyboard.press("f");
    await expect.poll(() => seat(a)).toBe(null);
    return { mine, theirs };
  };
  // For comparison: the same plaza on foot, at a run.
  await ask(a, "void (__game.rig.yaw = -Math.PI / 2)");
  await a.keyboard.down("Shift");
  await a.keyboard.down("w");
  await a.waitForTimeout(250);
  const feet = await level(a, 1000);
  await a.keyboard.up("w");
  await a.keyboard.up("Shift");
  const bike = await ride("1", Math.PI / 2);
  // How close they pass depends on how quick the machine is, so it may take another go past.
  const past = () => ask<number>(a, `Math.atan2(${FRIEND}.x - __game.state.x, ${FRIEND}.z - __game.state.z)`);
  for (let i = 0; i < 4 && !bike.theirs.rms; i++) bike.theirs = (await ride("1", await past())).theirs;
  const scooter = await ride("2", await past());
  for (let i = 0; i < 4 && !scooter.theirs.rms; i++) scooter.theirs = (await ride("2", await past())).theirs;
  console.log("heard |", JSON.stringify({ feet, bike, scooter }));
  for (const { mine, theirs } of [bike, scooter]) {
    expect(mine.rms).toBeGreaterThan(5e-4);
    expect(mine.peak, "never loud").toBeLessThan(0.08);
    expect(mine.centre, "low and soft, no whine").toBeLessThan(700);
    expect(theirs.rms).toBeGreaterThan(0);
    expect(theirs.rms).toBeLessThan(mine.rms);
  }
  // The switch for sounds covers it.
  await a.getByRole("button", { name: /^Room/ }).click();
  await a.getByText("Little sounds").click();
  await a.keyboard.press("Escape");
  await a.waitForTimeout(1600);
  await a.keyboard.press("f");
  await a.keyboard.press("1");
  await a.keyboard.down("w");
  expect((await level(a, 1200)).rms).toBe(0);
  await a.keyboard.up("w");
});

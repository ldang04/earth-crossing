import { expect, test, type Page } from "@playwright/test";
import { LINH, host, person } from "./helpers.ts";

const MIDDLE = [683, 384] as const;
/** With a real mouse, held down. */
const drag = async (page: Page, dx: number, dy: number) => {
  await page.mouse.move(...MIDDLE);
  await page.mouse.down();
  await page.mouse.move(MIDDLE[0] + dx, MIDDLE[1] + dy, { steps: 14 });
  await page.mouse.up();
};
const wheel = async (page: Page, notches: number) => {
  await page.mouse.move(...MIDDLE);
  for (let i = 0; i < Math.abs(notches); i++) await page.mouse.wheel(0, Math.sign(notches) * 60);
};
/** What the lens itself is doing, read from the picture's own camera and not from what the rig says it wants. */
const lens = (page: Page) => page.evaluate(() => {
  const g = (window as any).__game;
  const f = g.camera.getWorldDirection(g.camera.position.clone());
  return { up: (Math.asin(f.y) * 180) / Math.PI, yaw: Math.atan2(f.x, f.z), fov: g.camera.fov as number, away: g.camera.position.distanceTo(g.doll.root.position) as number, distance: g.rig.distance as number, veil: g.rig.veil as number };
});
/** Notes every frame as it is drawn. */
const watch = (page: Page) => page.evaluate(() => {
  const g = (window as any).__game;
  const seen: any[] = ((window as any).__seen = []);
  const draw = g.draw.bind(g);
  const inside = (x: number, z: number, r: Float32Array) => {
    let odd = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) odd = !odd;
    return odd;
  };
  g.draw = () => {
    draw();
    const c = g.camera.position;
    const world = g.streamer.collision;
    const chest = g.doll.root.position.clone();
    chest.y += 1.3;
    chest.project(g.camera);
    const f = g.camera.getWorldDirection(c.clone());
    seen.push({
      walled: world.buildingsNear(c.x, c.z, 1).some((b: any) => c.y < b.top && inside(c.x, c.z, b.ring)), above: c.y - world.height(c.x, c.z),
      aside: Math.abs(chest.x) * 0.5 * innerWidth, down: chest.y * -0.5 * innerHeight, speed: Math.hypot(g.state.vx, g.state.vz), yaw: Math.atan2(f.x, f.z), asked: g.rig.yaw, distance: g.rig.distance,
    });
  };
});
const seen = (page: Page) => page.evaluate(() => (window as any).__seen.splice(0) as Array<{ walled: boolean; above: number; aside: number; down: number; speed: number; yaw: number; asked: number; distance: number }>);
const locked = (page: Page) => page.evaluate(() => Boolean(document.pointerLockElement) && ((window as any).__game.rig.locked as boolean));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

test("the view turns with the hand, all the way round and from the ground to the sky", async ({ browser }, info) => {
  const a = await person(browser, "Linh", LINH);
  await host(a, "Praça do Comércio, Lisbon");
  await a.waitForTimeout(3000);
  await watch(a);

  // Down, then up, without choosing a mode first.
  await drag(a, 0, 330);
  await a.waitForTimeout(300);
  expect((await lens(a)).up).toBeLessThan(-78);
  await drag(a, 0, -360);
  await drag(a, 0, -360);
  await a.waitForTimeout(700);
  const sky = await lens(a);
  expect(sky.up).toBeGreaterThan(78);
  expect(sky.fov, "wide enough for the sky").toBeGreaterThan(50);
  expect(sky.distance, "close, at the walker's feet").toBeLessThan(3.5);
  expect(sky.veil, "nobody stands in front of the stars").toBe(1);
  await a.screenshot({ path: info.outputPath("sky.png"), mask: [a.getByTestId("code")] });
  await drag(a, 0, 260);

  // A full turn, and each frame already looks where the hand has got to.
  await seen(a);
  let round = 0;
  let from = (await lens(a)).yaw;
  for (let i = 0; i < 5; i++) {
    await drag(a, 220, 0);
    const to = (await lens(a)).yaw;
    round += wrap(to - from);
    from = to;
  }
  expect(Math.abs(round)).toBeGreaterThan(Math.PI * 2);
  const turning = await seen(a);
  expect(Math.max(...turning.map((s) => Math.abs(wrap(s.yaw - s.asked))))).toBeLessThan(0.001);
  expect(Math.min(...turning.map((s) => s.above))).toBeGreaterThan(0.3);
  await a.context().close();
});

test("it stays with a jogging doll, and does not lurch when they stop", async ({ browser }) => {
  const a = await person(browser, "Linh", LINH);
  await host(a, "Praça do Comércio, Lisbon");
  await a.waitForTimeout(3000);
  await watch(a);
  for (const view of ["far", "near"]) {
    if (view === "near") await a.keyboard.press("v");
    await a.waitForTimeout(1500);
    await seen(a);
    await a.keyboard.down("Shift");
    await a.keyboard.down("d");
    await a.waitForTimeout(1500);
    await a.keyboard.up("d");
    await a.keyboard.up("Shift");
    await a.waitForTimeout(900);
    const run = await seen(a);
    expect(Math.max(...run.map((s) => s.speed))).toBeGreaterThan(8);
    const aside = Math.max(...run.map((s) => s.aside));
    console.log(`${view}: at most ${aside.toFixed(2)} px off the middle of the screen`);
    expect(aside, view).toBeLessThan(2);
  }
  await a.context().close();
});

test("one zoom from the doll's own eyes to over the roofs", async ({ browser }, info) => {
  const a = await person(browser, "Linh", LINH);
  await host(a, "Grove Street, New York");
  await a.waitForTimeout(3000);
  await wheel(a, -40);
  await a.waitForTimeout(900);
  const eyes = await lens(a);
  expect(eyes.distance).toBeLessThan(0.001);
  expect(eyes.veil).toBe(1);
  expect(eyes.fov).toBeGreaterThan(60);
  await a.screenshot({ path: info.outputPath("first-person.png"), mask: [a.getByTestId("code")] });

  // Forward is still wherever you look.
  await drag(a, 90, 0);
  const { yaw } = await lens(a);
  const was = await a.evaluate(() => { const { x, z } = (window as any).__game.state; return { x, z }; });
  await a.keyboard.down("w");
  await a.waitForTimeout(500);
  await a.keyboard.up("w");
  const now = await a.evaluate(() => { const { x, z } = (window as any).__game.state; return { x, z }; });
  expect(Math.abs(wrap(Math.atan2(now.x - was.x, now.z - was.z) - yaw))).toBeLessThan(0.2);

  await wheel(a, 60);
  await a.waitForTimeout(1500);
  const far = await lens(a);
  expect(far.veil).toBe(0);
  expect(far.away).toBeGreaterThan(20);
  expect(far.fov).toBeLessThan(32);
  await a.keyboard.press("v");
  await a.waitForTimeout(1200);
  expect((await lens(a)).distance).toBeLessThan(5);
  await a.context().close();
});

test("never under the ground or in a wall, wherever you walk and look", async ({ browser }) => {
  for (const where of ["Grove Street, New York", "Alfama, Lisbon"]) {
    const a = await person(browser, "Linh", LINH);
    await host(a, where);
    await a.waitForTimeout(3000);
    await watch(a);
    for (const near of [false, true]) {
      if (near) await a.keyboard.press("v");
      await a.keyboard.down("Shift");
      for (const [key, dx, dy] of [["w", 200, 40], ["a", 250, -160], ["s", 250, -60], ["d", 250, 150], ["w", 250, -200]] as const) {
        await a.keyboard.down(key);
        await a.waitForTimeout(700);
        await drag(a, dx, dy);
        await a.waitForTimeout(700);
        await a.keyboard.up(key);
      }
      await a.keyboard.up("Shift");
      const frames = await seen(a);
      console.log(`${where}, ${near ? "near" : "far"}: ${frames.length} frames, ${frames.filter((s) => s.walled).length} in a wall, lowest ${Math.min(...frames.map((s) => s.above)).toFixed(2)} m, closest ${Math.min(...frames.map((s) => s.distance)).toFixed(2)} m`);
      expect(frames.length).toBeGreaterThan(100);
      expect(frames.filter((s) => s.walled).length, `${where}: in a wall`).toBe(0);
      expect(Math.min(...frames.map((s) => s.above)), `${where}: above the ground`).toBeGreaterThan(0.3);
    }
    await a.context().close();
  }
});

test("a landmark opens on its composed view, and the first touch takes over from there", async ({ browser }) => {
  const a = await person(browser, "Linh", LINH);
  await a.goto("/");
  await a.getByRole("button", { name: /^Visit Eiffel/ }).click();
  await expect(a.locator(".play")).toHaveAttribute("data-ready", "true", { timeout: 60_000 });
  await a.waitForTimeout(4000);
  const composed = await lens(a);
  expect(composed.fov).toBeCloseTo(52, 0);
  expect(composed.up).toBeCloseTo(13, 0);
  await a.evaluate(() => {
    const g = (window as any).__game;
    const draw = g.draw.bind(g);
    let last = g.camera.position.clone();
    (window as any).__leap = 0;
    g.draw = () => { draw(); (window as any).__leap = Math.max((window as any).__leap, g.camera.position.distanceTo(last)); last = g.camera.position.clone(); };
  });
  await a.mouse.move(...MIDDLE);
  await a.mouse.down();
  await a.mouse.move(MIDDLE[0] + 8, MIDDLE[1], { steps: 2 });
  await a.mouse.up();
  await a.waitForTimeout(1800);
  expect(await a.evaluate(() => (window as any).__leap)).toBeLessThan(0.35);
  expect((await lens(a)).up, "still looking at the same thing").toBeCloseTo(13, 0);
  await a.context().close();
});

test("the camera settings work by keyboard, change the view, and are remembered", async ({ browser }, info) => {
  const a = await person(browser, "Linh", LINH);
  await host(a, "Praça do Comércio, Lisbon");
  const open = async () => {
    await a.getByRole("button", { name: "Camera settings" }).focus();
    await a.keyboard.press("Enter");
    await expect(a.getByRole("dialog", { name: "Camera settings" })).toBeVisible();
  };
  await open();
  await expect(a.getByRole("radio", { name: "Classic" })).toBeFocused();
  const stood = await a.evaluate(() => { const { x, z } = (window as any).__game.state; return { x, z }; });
  await a.keyboard.press("ArrowRight");
  await expect(a.getByRole("radio", { name: "Follow" })).toBeChecked();
  await a.keyboard.press("Tab");
  await expect(a.getByRole("slider", { name: "Turning speed" })).toBeFocused();
  for (let i = 0; i < 5; i++) await a.keyboard.press("ArrowRight");
  await a.keyboard.press("Tab");
  await a.keyboard.press("Space");
  await expect(a.getByRole("checkbox", { name: "Invert up and down" })).toBeChecked();
  await a.waitForTimeout(400);
  await a.screenshot({ path: info.outputPath("settings.png"), mask: [a.getByTestId("code")] });
  expect(await a.evaluate(() => { const { x, z } = (window as any).__game.state; return { x, z }; }), "arrows in the card never walk").toEqual(stood);
  await a.keyboard.press("Escape");
  await expect(a.getByRole("dialog")).toHaveCount(0);
  await expect(a.getByRole("button", { name: "Camera settings" })).toBeFocused();

  const before = await lens(a);
  await drag(a, 0, 100);
  expect((await lens(a)).up, "down looks up now").toBeGreaterThan(before.up + 30);

  await a.reload();
  await expect(a.locator(".play")).toHaveAttribute("data-ready", "true", { timeout: 60_000 });
  await open();
  await expect(a.getByRole("radio", { name: "Follow" })).toBeChecked();
  await expect(a.getByRole("slider", { name: "Turning speed" })).toHaveValue("1.5");
  await expect(a.getByRole("checkbox", { name: "Invert up and down" })).toBeChecked();
  await expect(a.getByRole("checkbox", { name: "Invert left and right" })).not.toBeChecked();
  await a.context().close();
});

test("mouse lock turns the view without a button, and lets go whenever something else needs the mouse", async ({ browser }, info) => {
  const a = await person(browser, "Linh", LINH);
  await host(a, "Praça do Comércio, Lisbon");
  await a.keyboard.press("v");
  await a.waitForTimeout(1200);
  await a.mouse.move(...MIDDLE);
  await a.keyboard.press("l");
  await expect.poll(() => locked(a)).toBe(true);
  const before = await lens(a);
  await a.mouse.move(MIDDLE[0] + 120, MIDDLE[1], { steps: 8 });
  await a.waitForTimeout(500);
  const after = await lens(a);
  expect(wrap(after.yaw - before.yaw), "right looks right").toBeLessThan(-0.5);
  const facing = await a.evaluate(() => (window as any).__game.doll.root.rotation.y as number);
  expect(Math.abs(wrap(facing - after.yaw)), "the doll faces where you look").toBeLessThan(0.1);
  await a.screenshot({ path: info.outputPath("mouse-lock.png"), mask: [a.getByTestId("code")] });

  // A click on the world catches the mouse again, and is not also a click on what was under it.
  const again = async () => {
    // Browsers refuse to be asked again straight after letting go.
    await a.waitForTimeout(1500);
    await a.mouse.click(...MIDDLE);
    await expect.poll(() => locked(a)).toBe(true);
  };
  await a.keyboard.press("Escape");
  await expect.poll(() => locked(a)).toBe(false);
  await again();
  await expect(a.locator(".mark.ping")).toHaveCount(0);
  await a.keyboard.press("b");
  await expect.poll(() => locked(a)).toBe(false);
  await a.keyboard.press("b");
  await again();
  await a.keyboard.press("c");
  await expect.poll(() => locked(a)).toBe(false);
  await a.getByRole("button", { name: "Put the camera away" }).click();
  await again();
  await a.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect.poll(() => locked(a)).toBe(false);
  await again();
  // Any text field, whoever adds it.
  await a.evaluate(() => { const i = document.createElement("input"); document.querySelector(".hud")!.append(i); i.focus(); });
  await expect.poll(() => locked(a)).toBe(false);
  await a.evaluate(() => (document.activeElement as HTMLElement).blur());

  // Off means off.
  await a.keyboard.press("l");
  await a.waitForTimeout(1500);
  await a.mouse.click(...MIDDLE);
  await a.waitForTimeout(300);
  expect(await locked(a)).toBe(false);
  await a.context().close();
});

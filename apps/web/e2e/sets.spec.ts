import { expect, test, type Page } from "@playwright/test";
import { LINH, MINH, host, join, person, place, props } from "./helpers.ts";

const SETS = {
  Picnic: ["Blanket", "Basket", "Watermelon", "Lemonade", "Parasol"],
  Stargazing: ["Star quilt", "Telescope", "Moon lamp", "Cocoa", "Star garland"],
  Camping: ["Tent", "Campfire", "Log seat", "Lantern", "Marshmallows"],
};
const choose = async (page: Page, set: string) => {
  await page.getByRole("button", { name: /^Set: / }).click();
  await page.getByRole("menuitemradio", { name: set }).click();
  await expect(page.getByRole("button", { name: `Set: ${set}` })).toBeVisible();
};

test("every set can be picked, set out and seen by a friend", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const a = await person(browser, "Linh", LINH);
  const b = await person(browser, "Minh", MINH);
  const code = await host(a, "Praça do Comércio, Lisbon");
  await a.keyboard.press("b");
  await a.waitForTimeout(900);
  await expect(a.locator(".tip"), "no hint until there is something to say").toHaveCount(0);
  for (const [set, things] of Object.entries(SETS)) {
    await choose(a, set);
    await expect(a.locator(".prop")).toHaveCount(5);
    await a.waitForTimeout(400);
    await a.screenshot({ path: info.outputPath(`${set}-tray.png`) });
    for (const name of things) expect(await place(a, name), `${name} fits somewhere near`).toBe(true);
    await a.keyboard.press("Escape");
    await a.waitForTimeout(700);
    await a.screenshot({ path: info.outputPath(`${set}.png`) });
    if (set === "Camping") break;
    // Clear the square for the next set.
    await a.evaluate(() => { const g = (window as any).__game; for (const p of g.room.view.props.values()) g.room.send({ t: "remove", ref: 1, id: p.id }); });
    await expect.poll(() => a.evaluate(() => (window as any).__game.room.view.props.size)).toBe(0);
    if (!(await a.locator(".shelf").count())) await a.keyboard.press("b");
  }
  await join(b, code);
  expect(await props(b)).toBe(await props(a));

  // The list is worked by keyboard too, and its keys stay its own.
  if (!(await a.locator(".shelf").count())) await a.keyboard.press("b");
  await a.getByRole("button", { name: "Set: Camping" }).focus();
  await a.keyboard.press("Enter");
  await expect(a.getByRole("menu")).toBeVisible();
  await a.waitForTimeout(500);
  await a.screenshot({ path: info.outputPath("menu.png") });
  await a.keyboard.press("ArrowDown");
  await a.keyboard.press("Enter");
  await expect(a.getByRole("button", { name: "Set: Birthday" })).toBeFocused();
  await a.keyboard.press("Enter");
  await a.keyboard.press("Escape");
  await expect(a.getByRole("menu")).toHaveCount(0);
  await expect(a.locator(".shelf"), "closing the list leaves the tray up").toBeVisible();
  await a.keyboard.press("2");
  await expect(a.getByRole("button", { name: "Cake", exact: true })).toHaveAttribute("aria-pressed", "true");
  await a.keyboard.press("Escape");
  await a.keyboard.press("b");

  // Put the campfire out, and the friend sees it.
  const fire = () => b.evaluate(() => [...(window as any).__game.room.view.props.values()].find((p: any) => p.kind === "campfire").lit);
  expect(await fire()).toBe(true);
  await a.evaluate(() => { const g = (window as any).__game; const f = [...g.room.view.props.values()].find((p: any) => p.kind === "campfire"); g.rig.yaw = Math.atan2(f.x - g.state.x, f.z - g.state.z); });
  await a.keyboard.down("w");
  await expect(a.locator(".reach")).toContainText("Put out the fire", { timeout: 6000 });
  await a.keyboard.up("w");
  await a.keyboard.press("e");
  await expect(a.locator(".reach")).toContainText("Light the fire");
  expect(await fire()).toBe(false);
  await a.context().close();
  await b.context().close();
});

import { expect, test, type Page } from "@playwright/test";
import { LINH, MINH, host, join, me, person, them } from "./helpers.ts";

const open = (page: Page) => page.getByRole("button", { name: /Go somewhere else$/ }).click();
const panel = (page: Page) => page.getByRole("dialog", { name: "Go somewhere else" });
const label = (page: Page) => page.locator(".where-pill span").innerText();
const settled = async (page: Page, where: string) => {
  await expect(page.locator(".where-pill span"), `arrives in ${where}`).toHaveText(where, { timeout: 60_000 });
  await expect(page.locator(".play")).toHaveAttribute("data-ready", "true", { timeout: 60_000 });
  await expect(page.locator(".veil")).toHaveCount(0);
};
const night = (page: Page) => page.evaluate(() => (window as any).__game.diorama.night.at as number);
const code = (page: Page) => page.getByTestId("code").innerText();

test("a host takes the whole room along, and a guest can set off alone", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const a = await person(browser, "Linh", LINH);
  const b = await person(browser, "Minh", MINH);
  const first = await host(a, "Praça do Comércio, Lisbon");
  await join(b, first);
  await a.getByRole("button", { name: "Make it night" }).click();
  await expect.poll(() => night(b)).toBe(1);

  // Our own places are on offer straight away, and typing never walks or decorates.
  await open(a);
  await expect(panel(a).getByRole("listitem")).toHaveCount(9);
  await expect(panel(a)).toContainText("Everyone comes with you.");
  await a.screenshot({ path: info.outputPath("panel.png") });
  const stood = await me(a);
  await panel(a).getByRole("combobox").fill("wasdbnc");
  expect(await me(a)).toEqual(stood);
  await expect(a.locator(".arrange")).toHaveCount(0);
  await a.keyboard.press("Escape");
  await expect(panel(a)).toHaveCount(0);

  await open(a);
  await panel(a).getByRole("button", { name: /^Visit Colosseum/ }).click();
  await expect(a.locator(".veil p")).toHaveText("Unfolding Colosseum");
  await expect(a.locator(".veil small")).toHaveCount(0);
  await Promise.all([settled(a, "Colosseum"), settled(b, "Colosseum")]);
  expect(await code(a)).toBe(first);
  expect(await code(b)).toBe(first);
  const [p, q] = [await me(a), await me(b)];
  expect(Math.hypot(p.x - q.x, p.z - q.z), "together again").toBeLessThan(5.2);
  await expect.poll(async () => { const t = await them(a); const m = await me(b); return Math.hypot(t.x - m.x, t.z - m.z); }).toBeLessThan(0.05);
  expect([await night(a), await night(b)], "the night comes along").toEqual([1, 1]);
  await a.screenshot({ path: info.outputPath("colosseum-host.png") });

  // Anywhere else, by searching.
  await open(a);
  await panel(a).getByRole("combobox").fill("Hoi An, Vietnam");
  await panel(a).locator(".matches button").first().click({ timeout: 20_000 });
  await expect.poll(() => label(a), { timeout: 60_000 }).toContain("Hoi An");
  await expect.poll(() => label(b), { timeout: 60_000 }).toContain("Hoi An");
  await expect(b.locator(".play")).toHaveAttribute("data-ready", "true", { timeout: 60_000 });

  // The guest goes alone, into a room of their own.
  await open(b);
  await expect(panel(b)).toContainText("on your own");
  await panel(b).getByRole("button", { name: /^Visit Pisa|^Visit Tower of Pisa/ }).click();
  // The note is only up for a few seconds, so look for it before waiting on the new place.
  await expect(a.locator(".toast")).toContainText("Minh went home");
  await settled(b, "Tower of Pisa");
  expect(await code(b)).not.toBe(first);
  expect(await code(a)).toBe(first);

  // A refresh lands in the new place, not the old one.
  await a.reload();
  await expect.poll(() => label(a), { timeout: 60_000 }).toContain("Hoi An");
  await a.context().close();
  await b.context().close();
});

test("a trip that fails leaves you where you were", async ({ browser }) => {
  const a = await person(browser, "Linh", LINH);
  await host(a, "Praça do Comércio, Lisbon");
  await open(a);
  await a.route("**/api/geocode**", (r) => r.fulfill({ json: { results: [{ id: "x", label: "Nowhere", detail: "", lat: 89.9, lon: 0, kind: "place", short: "Nowhere" }] } }));
  await panel(a).getByRole("combobox").fill("Nowhere");
  await panel(a).locator(".matches button").first().click();
  await expect(a.locator(".toast")).toContainText("didn’t make sense to the map");
  await expect(a.locator(".veil")).toHaveCount(0);
  await expect(a.locator(".where-pill")).toContainText("Lisbon");
  await a.context().close();
});

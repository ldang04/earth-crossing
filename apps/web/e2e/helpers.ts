import { expect, type Browser, type Page } from "@playwright/test";
import type { Game } from "../src/world/Game.ts";

declare global {
  interface Window {
    __game: Game;
  }
}
type G = { __game: any };

/** A separate person: own storage, own window. */
export async function person(browser: Browser, name: string, avatar: object): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await context.addInitScript(([n, a]) => {
    if (!localStorage.getItem("somewhere.me")) localStorage.setItem("somewhere.me", JSON.stringify({ name: n, avatar: a }));
  }, [name, avatar] as const);
  const page = await context.newPage();
  page.on("pageerror", (e) => {
    throw new Error(`${name}: ${e.message}`);
  });
  return page;
}
export const LINH = { skin: 1, hair: 0, hairColor: 0, eyes: 0, mouth: 0, outfit: 0, hat: 1, glasses: false };
export const MINH = { skin: 1, hair: 2, hairColor: 1, eyes: 0, mouth: 1, outfit: 1, hat: 0, glasses: true };

export async function host(page: Page, query: string): Promise<string> {
  await page.goto("/");
  await page.getByRole("combobox").fill(query);
  await page.locator(".matches button").first().click({ timeout: 20000 });
  await expect(page.locator(".play")).toHaveAttribute("data-ready", "true", { timeout: 60000 });
  await page.waitForTimeout(1500);
  return page.getByTestId("code").innerText();
}
export async function join(page: Page, code: string) {
  await page.goto(`/#join=${code}`);
  await page.getByRole("button", { name: "Join them" }).click();
  await expect(page.locator(".play")).toHaveAttribute("data-ready", "true", { timeout: 60000 });
}
export const me = (page: Page) => page.evaluate(() => ({ x: (window as unknown as G).__game.state.x as number, z: (window as unknown as G).__game.state.z as number }));
export const them = (page: Page) => page.evaluate(() => {
  const r = [...(window as unknown as G).__game.remotes.values()][0];
  return { x: r.x as number, z: r.z as number };
});
export const props = (page: Page) => page.evaluate(() => JSON.stringify([...(window as unknown as G).__game.room.view.props.values()].map((p: any) => [p.id, p.kind, p.x, p.z, p.yaw, p.parent, p.lit]).sort()));

const RING = Array.from({ length: 70 }, (_, i) => {
  const r = 110 + Math.floor(i / 10) * 42;
  const a = i * 0.63;
  return [683 + Math.cos(a) * r, 380 + Math.sin(a) * r * 0.62] as const;
});

/** Pick a card, then try spots the way a hand would until the ghost turns mint. */
export async function place(page: Page, card: string, spots: ReadonlyArray<readonly [number, number]> = RING): Promise<boolean> {
  const count = () => page.evaluate(() => (window as unknown as G).__game.room.view.props.size as number);
  const before = await count();
  await page.getByRole("button", { name: card, exact: true }).click();
  for (const [x, y] of spots) {
    await page.mouse.move(x, y);
    await page.waitForTimeout(90);
    if (!(await page.evaluate(() => (window as unknown as G).__game.verdict?.ok))) continue;
    await page.mouse.click(x, y);
    await expect.poll(count).toBe(before + 1);
    return true;
  }
  await page.keyboard.press("Escape");
  return false;
}
export const tabletop = (page: Page) => page.evaluate(() => {
  const g = (window as unknown as G).__game;
  const t = [...g.room.view.props.values()].find((p: any) => p.kind === "table");
  const v = g.camera.position.clone().set(t.x, g.streamer.collision.height(t.x, t.z) + 0.98, t.z).project(g.camera);
  return [(v.x * 0.5 + 0.5) * innerWidth, (0.5 - v.y * 0.5) * innerHeight] as [number, number];
});
/** Turn toward the table and walk up to it. */
export async function approach(page: Page) {
  for (let i = 0; i < 12; i++) {
    if (await page.locator(".reach").isVisible()) return;
    await page.evaluate(() => {
      const g = (window as unknown as G).__game;
      const t = [...g.room.view.props.values()].find((p: any) => p.kind === "table");
      g.rig.yaw = Math.atan2(t.x - g.state.x, t.z - g.state.z);
    });
    await page.keyboard.down("w");
    await page.waitForTimeout(350);
    await page.keyboard.up("w");
    await page.waitForTimeout(150);
  }
}

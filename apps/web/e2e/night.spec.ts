import { expect, test, type Page } from "@playwright/test";
import { LINH, MINH, host, join, person } from "./helpers.ts";

const night = (page: Page) => page.evaluate(() => (window as any).__game.diorama.night.at as number);
/** Average brightness, 0 to 255, of a picture or of the part of the screen inside the postcard frame. */
const brightness = (page: Page, png: string, box?: { x: number; y: number; width: number; height: number }) => page.evaluate(async ([src, b]) => {
  const img = new Image();
  img.src = src as string;
  await img.decode();
  const c = document.createElement("canvas");
  [c.width, c.height] = [160, 90];
  const g = c.getContext("2d")!;
  const r = b as { x: number; y: number; width: number; height: number } | undefined;
  if (r) g.drawImage(img, r.x, r.y, r.width, r.height, 0, 0, 160, 90);
  else g.drawImage(img, 0, 0, 160, 90);
  const px = g.getImageData(0, 0, 160, 90).data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += (px[i] + px[i + 1] + px[i + 2]) / 3;
  return sum / (px.length / 4);
}, [png, box] as const);

test("night falls for everyone, on the postcard too, and stays behind when people leave", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const a = await person(browser, "Linh", LINH);
  const b = await person(browser, "Minh", MINH);
  const code = await host(a, "Praça do Comércio, Lisbon");
  expect(await night(a)).toBe(0);
  const day = await brightness(a, `data:image/png;base64,${(await a.screenshot()).toString("base64")}`);
  await a.getByRole("button", { name: "Make it night" }).click();
  await expect.poll(() => night(a)).toBe(1);
  await expect(a.getByRole("button", { name: "Make it day" })).toBeVisible();
  expect(await brightness(a, `data:image/png;base64,${(await a.screenshot()).toString("base64")}`)).toBeLessThan(day * 0.75);

  await join(b, code);
  expect(await night(b), "someone who comes later finds it dark").toBe(1);
  await b.keyboard.press("n");
  await expect.poll(() => night(a)).toBe(0);
  await expect(a.locator(".toast")).toContainText("Minh brought back the sun");
  await b.keyboard.press("n");
  await expect.poll(() => night(a)).toBe(1);

  await a.keyboard.press("c");
  await a.waitForTimeout(2500);
  const frame = (await a.locator(".frame").boundingBox())!;
  const seen = await brightness(a, `data:image/png;base64,${(await a.screenshot()).toString("base64")}`, frame);
  await a.getByRole("button", { name: "Take the picture" }).click();
  const save = a.getByRole("link", { name: "Save postcard" });
  await save.waitFor({ timeout: 20000 });
  const card = await brightness(a, (await save.getAttribute("href"))!);
  console.log({ day, seen, card });
  await a.screenshot({ path: info.outputPath("night-postcard.png") });
  expect(Math.abs(card - seen), "the card is as dark as the frame was").toBeLessThan(6);

  // The dressing room shares its light with the world, and must get its daylight back.
  await b.evaluate(() => { const w = window as any; w.__left = w.__game.diorama.night; });
  await b.getByRole("button", { name: /^Room / }).click();
  await b.getByRole("button", { name: "Leave" }).click();
  await b.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(b.getByRole("combobox")).toBeVisible();
  expect(await b.evaluate(() => (window as any).__left.at)).toBe(0);
  await a.context().close();
  await b.context().close();
});

test("the far horizon leaves a hole for the ground nearby from the first moment", async ({ browser }) => {
  // Rooms open on the corner of four chunks, so the walker may stand a hair to either side of it.
  const a = await person(browser, "Linh", LINH);
  await host(a, "Praça do Comércio, Lisbon");
  await expect.poll(() => a.evaluate(() => { const [x0, x1, z0, z1] = (window as any).__game.diorama.holes.far.value.toArray(); return Math.min(-x0, x1, -z0, z1); }), { timeout: 60_000 }).toBeGreaterThan(900);
});

import { expect, test, type Page } from "@playwright/test";
import { LINH, MINH, host, join, me, person } from "./helpers.ts";

const PLACE = "Praça do Comércio, Lisbon";
const field = (page: Page) => page.getByRole("textbox", { name: "Say something to everyone here" });
/** What is standing over people's heads right now, oldest first. */
const bubbles = (page: Page) => page.locator(".talk-line").filter({ visible: true });
async function say(page: Page, text: string) {
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
  await page.keyboard.insertText(text);
  await page.keyboard.press("Enter");
}
/** Everything a shortcut could have changed. */
const world = (page: Page) => page.evaluate(() => {
  const g = (window as any).__game;
  // To the centimetre: the room still settles the last step by a hair.
  return { x: Math.round(g.state.x * 100) / 100, z: Math.round(g.state.z * 100) / 100, mode: g.rig.mode, night: g.room.view.night, photo: g.room.view.photo, held: g.held };
});
const inside = async (page: Page) => {
  const { width, height } = page.viewportSize()!;
  for (const b of await bubbles(page).all()) {
    const r = (await b.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(width);
    expect(r.y + r.height).toBeLessThanOrEqual(height);
  }
};

test("two friends talk, and typing never plays the game", async ({ browser }) => {
  const a = await person(browser, "Linh", LINH);
  const b = await person(browser, "Minh", MINH);
  const code = await host(a, PLACE);
  await join(b, code);
  await a.waitForTimeout(3000);

  // Both ways, at once for whoever says it.
  await say(a, "Hello Minh! 👋");
  await expect(bubbles(a)).toHaveText(["Hello Minh! 👋"], { timeout: 400 });
  await expect(bubbles(b)).toHaveText(["Hello Minh! 👋"]);
  await expect(b.getByRole("log")).toHaveText("Linh says: Hello Minh! 👋");
  await expect(a.getByRole("log"), "nobody is read their own words").toHaveText("");
  await expect(field(a), "sending goes straight back to walking").not.toBeFocused();
  await expect(field(a)).toHaveValue("");
  await say(b, "Xin chào, đi dạo nhé");
  await expect(bubbles(a).filter({ hasText: "Xin chào, đi dạo nhé" })).toHaveCount(1);
  await expect(a.getByRole("log")).toHaveText("Minh says: Xin chào, đi dạo nhé");

  // Held keys are let go, the slash is not typed, and letters are only letters.
  await a.keyboard.down("w");
  await a.waitForTimeout(500);
  await a.keyboard.press("/");
  await expect(field(a)).toBeFocused();
  await expect(field(a)).toHaveValue("");
  await a.waitForTimeout(1200);
  const before = await world(a);
  await a.keyboard.up("w");
  await a.keyboard.type("wasdbncve123p", { delay: 40 });
  await a.keyboard.press("ArrowLeft");
  await a.waitForTimeout(400);
  expect(await world(a)).toEqual(before);
  await expect(a.locator(".shelf, .darkroom, .mark.ping")).toHaveCount(0);
  await expect(field(a)).toHaveValue("wasdbncve123p");

  // Escape goes back to walking and keeps the words.
  await a.keyboard.press("Escape");
  await expect(field(a)).not.toBeFocused();
  await expect(field(a)).toHaveValue("wasdbncve123p");
  const stood = await me(a);
  await a.keyboard.down("s");
  await a.waitForTimeout(600);
  await a.keyboard.up("s");
  const now = await me(a);
  expect(Math.hypot(now.x - stood.x, now.z - stood.z)).toBeGreaterThan(0.5);

  // Enter opens it as well, even just after a click on a button, and an empty Enter leaves.
  await a.getByRole("button", { name: "Emotes" }).click();
  await a.getByRole("button", { name: "Emotes" }).click();
  await a.keyboard.press("Enter");
  await expect(field(a)).toBeFocused();
  await field(a).fill("");
  await a.keyboard.press("Enter");
  await expect(field(a)).not.toBeFocused();

  // A click on the world while typing only leaves the field.
  await a.keyboard.press("/");
  await a.mouse.click(400, 380);
  await expect(field(a)).not.toBeFocused();
  await a.waitForTimeout(400);
  await expect(a.locator(".mark.ping")).toHaveCount(0);

  // Enter that finishes a word being composed does not send it.
  await a.keyboard.press("/");
  const ime = await a.context().newCDPSession(a);
  await ime.send("Input.imeSetComposition", { text: "さんぽ", selectionStart: 3, selectionEnd: 3 });
  await a.keyboard.press("Enter");
  await expect(field(a)).toBeFocused();
  await expect(field(a)).toHaveValue("さんぽ");
  await ime.send("Input.insertText", { text: "散歩" });
  await a.keyboard.press("Enter");
  await expect(bubbles(b).filter({ hasText: "散歩" })).toHaveCount(1);
  await a.context().close();
  await b.context().close();
});

test("bubbles hold plain text, stack, go away, and leave with their speaker", async ({ browser }) => {
  const a = await person(browser, "Linh", LINH);
  const b = await person(browser, "Minh", MINH);
  const code = await host(a, PLACE);
  await join(b, code);
  await a.waitForTimeout(3000);

  const html = `<img src=x onerror="window.oops=1"><b>hi</b> https://example.com`;
  await say(a, html);
  await expect(bubbles(b)).toHaveText([html]);
  expect(await b.locator(".talk img, .talk b, .talk a, .chat-log img, .chat-log a").count()).toBe(0);
  expect(await b.evaluate(() => (window as any).oops)).toBeUndefined();

  // Three stand together, newest lowest. A fourth sends the first away.
  await say(a, "two");
  await say(a, "three");
  await b.waitForTimeout(500);
  await expect(bubbles(b)).toHaveText([html, "two", "three"]);
  const tops = await Promise.all((await bubbles(b).all()).map(async (l) => (await l.boundingBox())!));
  expect(tops[0].y + tops[0].height).toBeLessThanOrEqual(tops[1].y + 1);
  expect(tops[1].y + tops[1].height).toBeLessThanOrEqual(tops[2].y + 1);
  await inside(b);
  await say(a, "four");
  await expect(bubbles(b)).toHaveText(["two", "three", "four"]);

  // Too fast: told gently, only the sender, and the words come back.
  await a.evaluate(() => { for (let i = 0; i < 8; i++) (window as any).__game.room.send({ t: "say", ref: -1, text: "again" }); });
  await say(a, "five");
  await expect(a.locator(".chat-note")).toContainText("One moment");
  await expect(field(a)).toHaveValue("five");
  await expect(bubbles(a).filter({ hasText: "five" })).toHaveCount(0);
  await expect(bubbles(b).filter({ hasText: "five" })).toHaveCount(0);
  await field(a).fill("");
  await a.keyboard.press("Escape");
  await expect(bubbles(b), "short ones are gone within about five seconds").toHaveCount(0, { timeout: 7000 });

  // 120 is counted in whole characters.
  await a.keyboard.press("/");
  await a.keyboard.insertText("👋".repeat(130));
  expect(await field(a).evaluate((el: HTMLInputElement) => [...el.value].length)).toBe(120);
  await a.keyboard.press("Enter");
  await expect(bubbles(b)).toHaveText(["👋".repeat(120)]);
  await b.waitForTimeout(400);
  await inside(b);
  await b.waitForTimeout(6000);
  await expect(bubbles(b), "a long one stays longer").toHaveCount(1);
  await expect(bubbles(b)).toHaveCount(0, { timeout: 6000 });

  // Two people side by side do not talk over each other.
  const long = "I found a tiny bakery behind the arcade, shall we set the birthday table out there before the others get here?";
  await say(a, long);
  await say(b, long);
  await expect(bubbles(a)).toHaveCount(2);
  await a.waitForTimeout(900);
  const [p, q] = await Promise.all((await bubbles(a).all()).map(async (l) => (await l.boundingBox())!));
  expect(p.x + p.width <= q.x || q.x + q.width <= p.x || p.y + p.height <= q.y || q.y + q.height <= p.y).toBe(true);
  await inside(a);

  // Behind the camera, the words are by the arrow.
  await a.waitForTimeout(10_000);
  await a.evaluate(() => { const g = (window as any).__game; const r = [...g.remotes.values()][0]; g.rig.jump(); g.rig.yaw = Math.atan2(g.state.x - r.x, g.state.z - r.z); });
  await b.keyboard.down("Shift");
  await b.evaluate(() => { const g = (window as any).__game; const r = [...g.remotes.values()][0]; g.rig.yaw = Math.atan2(g.state.x - r.x, g.state.z - r.z); });
  await b.keyboard.down("w");
  await b.waitForTimeout(2500);
  await b.keyboard.up("w");
  await b.keyboard.up("Shift");
  await expect(a.locator(".mark.friend.edge")).toHaveCount(1);
  await say(b, "Where did you go?");
  await expect(bubbles(a)).toHaveText(["Where did you go?"]);
  await a.waitForTimeout(500);
  await inside(a);
  const words = (await bubbles(a).boundingBox())!;
  const name = (await a.locator(".mark.friend .mark-body").boundingBox())!;
  expect(Math.hypot(words.x + words.width / 2 - name.x - name.width / 2, words.y + words.height / 2 - name.y - name.height / 2)).toBeLessThan(140);

  // Not in a postcard, and gone with whoever said it.
  await a.keyboard.press("c");
  await expect(a.locator(".frame")).toBeVisible();
  await expect(bubbles(a)).toHaveCount(0);
  await expect(a.locator(".chat")).toHaveCount(0);
  await a.keyboard.press("Escape");
  await a.keyboard.press("b");
  await expect(a.locator(".shelf")).toBeVisible();
  await expect(a.locator(".chat")).toHaveCount(0);
  await a.keyboard.press("b");
  await say(b, "Bye now, see you tomorrow at the bakery");
  await expect(bubbles(a).filter({ hasText: "Bye now" })).toHaveCount(1);
  await b.getByRole("button", { name: /^Room / }).click();
  await b.getByRole("button", { name: "Leave" }).click();
  await b.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(a.locator(".talk")).toHaveCount(0, { timeout: 2000 });
  await a.context().close();
  await b.context().close();
});

test("a lost connection keeps the words, and says so", async ({ browser }) => {
  const a = await person(browser, "Linh", LINH);
  await host(a, PLACE);
  // One that leaves just as the line goes dead: shown, then handed back.
  await a.evaluate(() => { const r = (window as any).__game.room; r.realStart = r.start; r.start = () => {}; r.ws.send = () => {}; });
  await say(a, "Can you hear me?");
  await expect(bubbles(a)).toHaveCount(1);
  await a.evaluate(() => (window as any).__game.room.ws.close());
  await expect(a.locator(".chat-note")).toContainText("Your message is kept here");
  await expect(field(a)).toHaveValue("Can you hear me?");
  await expect(bubbles(a)).toHaveCount(0);
  // And one sent while it is still down.
  await a.keyboard.press("Enter");
  await expect(field(a)).toBeFocused();
  await a.keyboard.press("Enter");
  await expect(a.locator(".chat-note")).toContainText("Reconnecting");
  await expect(field(a)).toHaveValue("Can you hear me?");
  await a.evaluate(() => { const r = (window as any).__game.room; r.start = r.realStart; r.start(); });
  await expect(a.locator(".chat-note")).toHaveText("");
  await a.keyboard.press("Enter");
  await expect(bubbles(a)).toHaveText(["Can you hear me?"]);
  await expect(field(a)).toHaveValue("");
  await a.context().close();
});

test("the field keeps clear of everything else at every size", async ({ browser }) => {
  const a = await person(browser, "Linh", LINH);
  const code = await host(a, PLACE);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await context.addInitScript((avatar) => localStorage.setItem("somewhere.me", JSON.stringify({ name: "Minh", avatar })), MINH);
  const b = await context.newPage();
  await join(b, code);
  const clear = async (page: Page, width: number, height: number) => {
    await page.setViewportSize({ width, height });
    // The candles pill, without having to lay a table first.
    await page.evaluate(() => (window as any).__game.events.onReach("blow"));
    await page.waitForTimeout(500);
    const hits = await page.evaluate(() => {
      const all = [".chat", ".tools", ".stick", ".coach", ".reach", ".credits", ".where", ".room"].flatMap((s) => {
        const el = document.querySelector(`.hud ${s}`);
        if (!el) return [];
        // The credits are a line of small print, so only the words count and not the empty box around them.
        const range = document.createRange();
        range.selectNodeContents(el);
        const r = s === ".credits" ? range.getBoundingClientRect() : el.getBoundingClientRect();
        return [{ s, l: r.left, t: r.top, r: r.right, b: r.bottom }];
      });
      const out: string[] = [];
      for (const [i, p] of all.entries()) {
        if (p.l < 0 || p.t < 0 || p.r > innerWidth || p.b > innerHeight) out.push(`${p.s} leaves the screen`);
        for (const q of all.slice(i + 1)) if (Math.min(p.r, q.r) - Math.max(p.l, q.l) > 0.5 && Math.min(p.b, q.b) - Math.max(p.t, q.t) > 0.5) out.push(`${p.s} meets ${q.s}`);
      }
      return out;
    });
    expect(hits, `${width}x${height}`).toEqual([]);
  };
  await expect(a.locator(".coach")).toBeVisible();
  // The last two are 1366 x 768 and 1920 x 1080 at double zoom.
  for (const [w, h] of [[1366, 768], [1920, 1080], [1101, 700], [1024, 768], [683, 384], [960, 540]] as const) await clear(a, w, h);
  for (const [w, h] of [[390, 844], [360, 740], [820, 1180], [1180, 820], [844, 390], [667, 375], [520, 800]] as const) await clear(b, w, h);

  // A phone's keyboard slides over the page without resizing it.
  await b.setViewportSize({ width: 390, height: 844 });
  await b.evaluate(() => Object.defineProperty(window.visualViewport, "height", { configurable: true, get: () => (document.activeElement?.tagName === "INPUT" ? 508 : 844) }));
  await field(b).tap();
  await expect.poll(async () => { const r = (await b.locator(".chat").boundingBox())!; return r.y + r.height; }).toBeLessThanOrEqual(508);
  await b.keyboard.insertText("From my phone");
  await b.getByRole("button", { name: "Send" }).tap();
  await expect(bubbles(a).filter({ hasText: "From my phone" })).toHaveCount(1);
  await expect(field(b), "sending puts the keyboard away").not.toBeFocused();
  await a.context().close();
  await context.close();
});

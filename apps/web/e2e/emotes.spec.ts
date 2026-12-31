import { expect, test, type Page } from "@playwright/test";
import { LINH, MINH, host, join, person } from "./helpers.ts";

const mine = (page: Page) => page.evaluate(() => (window as any).__game.doll.playing as string | null);
const theirs = (page: Page) => page.evaluate(() => [...(window as any).__game.remotes.values()][0].doll.playing as string | null);
/** The pieces over a friend's head that can be seen right now. */
const overhead = (page: Page) => page.evaluate(() => [...(window as any).__game.remotes.values()][0].doll.props.root.children.filter((m: any) => m.visible).length as number);
const sheet = (page: Page) => page.getByRole("menu", { name: /Emotes|Poses/ });

/** What both dolls look like at the moment the picture is taken: every joint, and everything over their heads. */
const watch = (page: Page) => page.evaluate(() => {
  const g = (window as any).__game;
  const take = g.expose.bind(g);
  g.expose = (m: any) => {
    const look = () => Object.fromEntries([[g.room.view.me, g.doll], ...[...g.remotes].map(([id, r]: any) => [id, r.doll])].map(([id, d]: any) => [id, {
      face: d.expression,
      joints: Object.entries(d.joints).filter(([k]) => k !== "hair").flatMap(([, j]: any) => [...j.quaternion.toArray(), ...j.position.toArray()]),
      props: d.props.acts.flatMap((a: any) => a.pieces.flatMap((p: any) => [p.place.x, p.place.y, p.place.turn ?? 0, p.place.size * a.size])),
    }]));
    const before = look();
    const done = take(m);
    (window as any).__taken = { before, after: look(), poses: Object.fromEntries(m.p.map((p: any) => [p[0], p[4]])), me: g.room.view.me };
    return done;
  };
});
const furthest = (a: number[], b: number[]) => (a.length === b.length ? Math.max(0, ...a.map((v, i) => Math.abs(v - b[i]))) : Infinity);

test("emotes reach a friend, end on walking, and hold still for a postcard", async ({ browser }, info) => {
  test.setTimeout(240_000);
  const a = await person(browser, "Linh", LINH);
  const b = await person(browser, "Minh", MINH);
  const code = await host(a, "Praça do Comércio, Lisbon");
  await join(b, code);
  await b.waitForTimeout(3500);

  await test.step("picked with the mouse", async () => {
    await a.getByRole("button", { name: "Emotes" }).click();
    await expect(sheet(a).getByRole("menuitem")).toHaveCount(16);
    await sheet(a).getByRole("menuitem", { name: "Rain cloud" }).hover();
    await expect(a.locator(".emote-name")).toContainText("Rain cloud");
    await sheet(a).getByRole("menuitem", { name: "Rain cloud" }).click();
    await expect(sheet(a)).toHaveCount(0);
    expect(await mine(a)).toBe("rain");
    await expect.poll(() => theirs(b)).toBe("rain");
    await expect.poll(() => overhead(b)).toBeGreaterThan(4);
    // A mood goes on for as long as they stand in it.
    await a.waitForTimeout(4000);
    expect([await mine(a), await theirs(b)]).toEqual(["rain", "rain"]);
    await b.screenshot({ path: info.outputPath("rain-seen-by-a-friend.png"), mask: [b.getByTestId("code")] });
  });

  await test.step("walking ends it, on both screens", async () => {
    await a.keyboard.down("w");
    await expect.poll(() => mine(a), { timeout: 2000 }).toBeNull();
    await expect.poll(() => theirs(b), { timeout: 2000 }).toBeNull();
    await a.keyboard.up("w");
    await expect.poll(() => overhead(b)).toBe(0);
  });

  await test.step("by key, and one replaces another", async () => {
    await a.waitForTimeout(600);
    await a.keyboard.press("5");
    await expect.poll(() => theirs(b)).toBe("sad");
    await a.keyboard.press("2");
    await expect.poll(() => theirs(b)).toBe("heart");
    await a.waitForTimeout(400);
    await a.keyboard.press("e");
    await expect.poll(() => theirs(b)).toBe("wave");
    await expect.poll(() => overhead(b)).toBe(0);
  });

  await test.step("the sheet by keyboard alone", async () => {
    await a.keyboard.press("g");
    await expect(sheet(a).getByRole("menuitem", { name: "Wave" })).toBeFocused();
    const at = await a.evaluate(() => ({ ...(window as any).__game.state }));
    await a.keyboard.press("ArrowDown");
    await a.keyboard.press("ArrowRight");
    await a.keyboard.press("ArrowDown");
    await expect(sheet(a).getByRole("menuitem", { name: "Laugh" })).toBeFocused();
    await a.keyboard.press("ArrowRight");
    await a.keyboard.press("Enter");
    await expect(sheet(a)).toHaveCount(0);
    await expect.poll(() => theirs(b)).toBe("think");
    expect(await a.evaluate(() => ({ ...(window as any).__game.state })), "the arrows moved nobody").toEqual(at);

    await a.keyboard.press("g");
    await a.keyboard.press("Escape");
    await expect(sheet(a)).toHaveCount(0);
    await expect(a.getByRole("button", { name: "Emotes" })).toBeFocused();
    await a.keyboard.press("g");
    await a.mouse.click(300, 400);
    await expect(sheet(a)).toHaveCount(0);
  });

  await test.step("a kind nobody knows changes nothing", async () => {
    await a.waitForTimeout(500);
    await a.keyboard.press("8");
    await expect.poll(() => theirs(b)).toBe("sleepy");
    await a.waitForTimeout(400);
    await a.evaluate(() => (window as any).__game.room.send({ t: "emote", kind: "moonwalk" }));
    await b.evaluate(() => { const g = (window as any).__game; g.hear({ t: "emote", id: [...g.remotes.keys()][0], kind: "moonwalk" }); });
    await a.waitForTimeout(500);
    expect(await theirs(b)).toBe("sleepy");
  });

  await test.step("a posed postcard is the same on both screens, and is what the frame showed", async () => {
    await watch(a);
    await watch(b);
    await a.keyboard.press("c");
    await b.getByRole("button", { name: "Join photo" }).click();
    await a.waitForTimeout(2500);
    await b.getByRole("button", { name: "Poses" }).click();
    await sheet(b).getByRole("menuitem", { name: "Sad" }).click();
    await a.keyboard.press("g");
    await sheet(a).getByRole("menuitem", { name: "Amazed" }).click();
    await a.waitForTimeout(2200);
    await a.getByRole("button", { name: "Take the picture" }).click();
    for (const p of [a, b]) await p.getByRole("link", { name: "Save postcard" }).waitFor({ timeout: 20000 });
    const [ta, tb] = await Promise.all([a, b].map((p) => p.evaluate(() => (window as any).__taken)));
    expect(ta.poses).toEqual({ [ta.me]: "starry", [tb.me]: "sad" });
    expect(tb.poses).toEqual(ta.poses);
    for (const id of [ta.me, tb.me]) {
      const [x, y] = [ta.after[id], tb.after[id]];
      expect(x.face).toBe(id === ta.me ? "starry" : "sad");
      expect(y.face).toBe(x.face);
      expect(x.props.length).toBeGreaterThan(8);
      expect(furthest(x.joints, y.joints), "joints on both screens").toBeLessThan(0.01);
      expect(furthest(x.props, y.props), "what is over their heads, on both screens").toBeLessThan(0.001);
      expect(furthest(ta.before[id].joints, x.joints), "joints in the frame and on the card").toBeLessThan(0.05);
      expect(furthest(ta.before[id].props, x.props), "what is over their heads, in the frame and on the card").toBeLessThan(0.02);
    }
    // And the pictures themselves, over the middle where the two of them stand.
    const pixels = (p: Page) => p.evaluate(async () => {
      const img = document.querySelector<HTMLImageElement>(".developed img")!;
      await img.decode();
      const c = document.createElement("canvas");
      [c.width, c.height] = [320, 180];
      const g = c.getContext("2d")!;
      g.drawImage(img, 0, 0, 320, 180);
      return [...g.getImageData(90, 20, 140, 140).data];
    });
    const [pa, pb] = [await pixels(a), await pixels(b)];
    const off = pa.reduce((s, v, i) => s + Math.abs(v - pb[i]), 0) / pa.length;
    console.log(`postcards differ by ${off.toFixed(2)} of 255 on average`);
    await a.locator(".developed img").screenshot({ path: info.outputPath("postcard-a.png") });
    await b.locator(".developed img").screenshot({ path: info.outputPath("postcard-b.png") });
    expect(off).toBeLessThan(3);
  });
  await a.context().close();
  await b.context().close();
});

test("reduced motion keeps the pose and the picture, and leaves out the moving about", async ({ browser }) => {
  const a = await person(browser, "Linh", LINH);
  await a.emulateMedia({ reducedMotion: "reduce" });
  await host(a, "Praça do Comércio, Lisbon");
  await a.keyboard.press("6");
  await a.waitForTimeout(1200);
  const look = () => a.evaluate(() => (window as any).__game.doll.props.acts.flatMap((x: any) => x.pieces.map((p: any) => [p.place.x, p.place.y, p.place.size])) as number[][]);
  const first = await look();
  expect(first.filter(([, , size]) => size > 0.1).length).toBeGreaterThan(4);
  await a.waitForTimeout(700);
  expect(await look()).toEqual(first);
  expect(await mine(a)).toBe("rain");
  await a.context().close();
});

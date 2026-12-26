import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { LINH, MINH, approach, host, join, me, person, place, props, tabletop, them } from "./helpers.ts";

const PLACES = ["Praça do Comércio, Lisbon", "Cortina d'Ampezzo", "Hoi An, Vietnam", "Grove Street, New York"];
const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

for (const where of PLACES) {
  test(`two friends in ${where}`, async ({ browser }, info) => {
    const a = await person(browser, "Linh", LINH);
    const b = await person(browser, "Minh", MINH);
    const code = await host(a, where);

    // Decorate before anyone arrives.
    await a.keyboard.press("b");
    await a.waitForTimeout(800);
    expect(await place(a, "Table"), "a table fits near the host").toBe(true);
    const [x, y] = await tabletop(a);
    await a.mouse.move(683, 90);
    expect(await place(a, "Cake", [[x, y], [x + 12, y + 8], [x - 12, y - 8]])).toBe(true);
    await place(a, "Balloons");
    await place(a, "Bunting");
    await a.keyboard.press("b");

    // Invite and arrive beside the host.
    await join(b, code);
    await b.waitForTimeout(1600);
    const near = gap(await me(b), await me(a));
    expect(near).toBeLessThan(5.2);
    await expect.poll(async () => gap(await them(a), await me(b))).toBeLessThan(0.05);
    expect(await props(b)).toBe(await props(a));

    // Split up, point, regroup.
    const start = await me(b);
    await b.keyboard.down("Shift");
    for (const key of ["s", "a", "d", "w"]) {
      await b.keyboard.down(key);
      await b.waitForTimeout(1500);
      await b.keyboard.up(key);
      if (gap(await me(b), start) > 5) break;
    }
    await b.keyboard.up("Shift");
    await expect.poll(async () => gap(await them(a), await me(b))).toBeLessThan(0.05);
    await b.keyboard.press("p");
    await expect(a.locator(".mark.ping")).toHaveCount(1);
    await expect(a.locator(".mark.ping")).toHaveCount(0, { timeout: 5000 });

    // Streets unload and come back; decorations do not move, for either of them.
    const before = await props(a);
    for (const page of [a, b]) {
      const back = await page.evaluate(async () => {
        const g = (window as any).__game;
        const mesh = () => [...g.decor.items.values()].map((i: any) => (i.mesh.visible ? [i.x, i.y, i.z].map((v: number) => v.toFixed(4)).join() : "gone")).join("|");
        const wait = (ok: () => boolean) => new Promise<void>((r, no) => { const t0 = performance.now(); const t = setInterval(() => { if (ok()) { clearInterval(t); r(); } else if (performance.now() - t0 > 40000) { clearInterval(t); no(new Error("timed out")); } }, 50); });
        const was = mesh();
        const home = g.state;
        const cx = Math.floor(home.x / 1000), cz = Math.floor(home.z / 1000);
        g.state = { ...home, x: home.x + 3000 };
        await wait(() => !g.streamer.collision.has(cx, cz));
        await wait(() => mesh().split("|").every((m: string) => m === "gone"));
        g.state = home;
        await wait(() => g.streamer.chunks.size >= 9 && !mesh().includes("gone"));
        return [was, mesh()];
      });
      expect(back[1]).toBe(back[0]);
    }
    expect(await props(a)).toBe(before);
    expect(await props(b)).toBe(before);

    // Candles.
    await approach(a);
    await expect(a.locator(".reach")).toContainText("Blow out");
    await a.keyboard.press("e");
    await expect(a.locator(".reach")).toContainText("Light", { timeout: 4000 });
    expect(await props(b)).toBe(await props(a));

    // One picture, two postcards.
    await a.keyboard.press("c");
    await b.getByRole("button", { name: "Join photo" }).click();
    await b.waitForTimeout(700);
    await b.keyboard.press("3");
    await a.waitForTimeout(700);
    await a.getByRole("button", { name: "Take the picture" }).click();
    const files: Buffer[] = [];
    for (const [who, page] of [["linh", a], ["minh", b]] as const) {
      const save = page.getByRole("link", { name: "Save postcard" });
      await save.waitFor({ timeout: 20000 });
      const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
      const path = info.outputPath(`${who}.png`);
      await download.saveAs(path);
      files.push(readFileSync(path));
    }
    for (const f of files) expect([f.readUInt32BE(16), f.readUInt32BE(20)]).toEqual([1920, 1080]);
    const apart = await a.evaluate(async ([one, two]) => {
      const load = async (b64: string) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
        c.drawImage(img, 0, 0);
        return c.getImageData(0, 0, img.width, img.height).data;
      };
      const [p, q] = [await load(one), await load(two)];
      let sum = 0;
      for (let i = 0; i < p.length; i++) sum += Math.abs(p[i] - q[i]);
      return sum / p.length;
    }, files.map((f) => f.toString("base64")) as [string, string]);
    console.log(where, "| arrived", near.toFixed(1), "m | postcards differ by", apart.toFixed(3), "/ 255 | corrections", await a.evaluate(() => (window as any).__game.corrections), await b.evaluate(() => (window as any).__game.corrections));
    expect(apart).toBeLessThan(2);

    // Refresh keeps your place; leaving hands the room over.
    await b.getByRole("button", { name: "Back to walking" }).click();
    const stood = await me(b);
    await b.reload();
    await expect(b.locator(".play")).toHaveAttribute("data-ready", "true", { timeout: 60000 });
    expect(gap(await me(b), stood)).toBeLessThan(0.02);
    await a.getByRole("button", { name: "Back to walking" }).click();
    await a.getByRole("button", { name: /See who is here/ }).click();
    await a.getByRole("button", { name: "Leave" }).click();
    await a.getByRole("button", { name: "Leave", exact: true }).click();
    await expect(b.locator(".toast")).toContainText("host now");
    await a.context().close();
    await b.context().close();
  });
}

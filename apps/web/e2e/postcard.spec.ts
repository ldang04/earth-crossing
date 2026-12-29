import { expect, test, type Page } from "@playwright/test";
import { LINH, host, person } from "./helpers.ts";

/** Notes what the frame shows at the very moment the picture is taken, and what the picture is taken from. */
const watch = (page: Page) => page.evaluate(() => {
  const g = (window as any).__game;
  const take = g.expose.bind(g);
  g.expose = (m: any) => {
    const c = g.camera;
    c.updateMatrixWorld();
    const box = document.querySelector(".frame")!.getBoundingClientRect();
    const V = c.position.constructor;
    const card = c.clone();
    const s = m.photo.shot;
    card.position.set(s.x, s.y, s.z);
    card.up.set(0, 1, 0);
    card.lookAt(s.tx, s.ty, s.tz);
    card.fov = s.fov;
    card.aspect = 16 / 9;
    card.updateProjectionMatrix();
    card.updateMatrixWorld();
    // Points of the world seen at the frame's middle and corners, and where the postcard puts them, in pixels of 1920 x 1080.
    let off = 0;
    for (const [u, v] of [[0.5, 0.5], [0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.98, 0.98]]) {
      const x = ((box.left + box.width * u) / innerWidth) * 2 - 1;
      const y = 1 - ((box.top + box.height * v) / innerHeight) * 2;
      const at = new V(x, y, 0.5).unproject(c).sub(c.position).normalize().multiplyScalar(9).add(c.position).project(card);
      off = Math.max(off, Math.hypot((at.x * 0.5 + 0.5 - u) * 1920, (0.5 - at.y * 0.5 - v) * 1080));
    }
    (window as any).__off = off;
    // The doll as the frame shows it, and as the postcard has it: the way it faces, and the most any joint moves.
    const doll = g.doll;
    const turn = () => doll.root.rotation.y;
    const joints = () => Object.entries(doll.joints).filter(([k]) => k !== "hair").map(([, j]: any) => j.quaternion.clone());
    const [yaw, was] = [turn(), joints()];
    const done = take(m);
    const dy = turn() - yaw;
    (window as any).__stood = { turned: Math.abs(Math.atan2(Math.sin(dy), Math.cos(dy))), moved: Math.max(...joints().map((q: any, i: number) => q.angleTo(was[i]))), pose: m.p[0][4] };
    return done;
  };
});
const drag = async (page: Page, dx: number, dy: number, shift = false) => {
  if (shift) await page.keyboard.down("Shift");
  await page.mouse.move(640, 330);
  await page.mouse.down();
  await page.mouse.move(640 + dx, 330 + dy, { steps: 12 });
  await page.mouse.up();
  if (shift) await page.keyboard.up("Shift");
};
const zoom = async (page: Page, by: number) => {
  await page.mouse.move(640, 330);
  for (let i = 0; i < 14; i++) await page.mouse.wheel(0, by);
};

test("a postcard is exactly what the frame showed", async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await person(browser, "Linh", LINH);
  await host(a, "Praça do Comércio, Lisbon");
  await watch(a);
  const shutter = a.getByRole("button", { name: "Take the picture" });
  const moves: Record<string, { before?: () => Promise<void>; settle?: number; during?: () => Promise<void> }> = {
    "left alone": {},
    "posed early in the countdown": { during: () => a.keyboard.press("2") },
    "zoomed in": { before: () => zoom(a, -60) },
    "zoomed out": { before: () => zoom(a, 60) },
    "turned and looking down": { before: () => drag(a, 220, 120) },
    "tipped up at the sky": { before: () => drag(a, 60, -260) },
    "slid sideways": { before: () => drag(a, 160, 60, true) },
    "clicked while still zooming": { before: () => zoom(a, 60), settle: 0 },
    "clicked while still turning": { before: () => drag(a, -260, -160), settle: 0 },
    "zoomed and turned in the countdown": { during: async () => { await zoom(a, -50); await drag(a, 200, -120); } },
    "walked about in the countdown": { during: async () => { await a.keyboard.down("d"); await a.waitForTimeout(700); await a.keyboard.up("d"); } },
  };
  const off: Record<string, number> = {};
  const stood: Record<string, { turned: number; moved: number; pose: string | null }> = {};
  for (const [name, { before, settle = 1600, during }] of Object.entries(moves)) {
    await a.keyboard.press("c");
    await expect(shutter).toBeEnabled();
    await a.waitForTimeout(1500);
    await before?.();
    if (settle) await a.waitForTimeout(settle);
    await a.evaluate(() => ((window as any).__off = null));
    await shutter.click();
    await during?.();
    await a.getByRole("link", { name: "Save postcard" }).waitFor({ timeout: 20000 });
    off[name] = await a.evaluate(() => (window as any).__off);
    stood[name] = await a.evaluate(() => (window as any).__stood);
    console.log(`${off[name].toFixed(1).padStart(8)} px  ${name} | turned ${stood[name].turned.toFixed(3)}, joints ${stood[name].moved.toFixed(2)} rad, pose ${stood[name].pose}`);
    await a.screenshot({ path: test.info().outputPath(`${name.replaceAll(" ", "-")}.png`) });
    await a.getByRole("button", { name: "Back to walking" }).click();
    await a.waitForTimeout(900);
  }
  for (const [name, px] of Object.entries(off)) expect.soft(px, name).toBeLessThan(3);
  for (const [name, s] of Object.entries(stood)) {
    expect.soft(s.turned, `${name}: still facing the same way`).toBeLessThan(0.02);
    expect.soft(s.moved, `${name}: standing the same way`).toBeLessThan(0.05);
    expect.soft(s.pose, name).toBe(name.startsWith("posed") ? "heart" : null);
  }
  await a.context().close();
});

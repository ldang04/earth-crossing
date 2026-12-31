// Usage: pnpm visit <outDir> [destinationId…]
// Opens each built destination as a player would: from its launcher picture if it is featured, by searching its name if not.
// Checks that the walker lands on the authored spot, that a friend joining by code gets the same landmark and the same view,
// and that the walks in its place.json end where they should.
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "@playwright/test";
import { CATALOG, DESTINATIONS, createOrigin, project } from "@somewhere/shared";
import { recordOf } from "@somewhere/scenes";

const [out, ...only] = process.argv.slice(2);
const root = fileURLToPath(new URL("../../..", import.meta.url)).replace(/\/$/, "");
const site = process.env.SITE ?? `http://localhost:${process.env.SOMEWHERE_WEB_PORT ?? 5173}/`;
mkdirSync(out, { recursive: true });

/** Straight walks in a record's own metres. `z` and `y` say where the walker may finish: height above the arrival, and depth. */
type Walk = { say: string; from: [number, number]; to: [number, number]; y?: [number, number]; z?: [number, number]; x?: [number, number] };
const walksOf = (id: string) => (JSON.parse(readFileSync(new URL(`../../../packages/places/${id}/place.json`, import.meta.url), "utf8")) as { walks: Walk[] }).walks;

const browser = await chromium.launch({ channel: "chromium", args: process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--enable-gpu", "--ignore-gpu-blocklist"] });
const problems: string[] = [];
const check = (ok: boolean, what: string) => { console.log(ok ? "  ok  " : "  BAD ", what); if (!ok) problems.push(what); };
const open = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on("pageerror", (e) => problems.push(e.message));
  await page.addInitScript("globalThis.__name = (f) => f");
  return page;
};
const ready = async (page: Page) => {
  await page.waitForFunction(() => (window as any).__game?.ready, null, { timeout: 120000 });
  await page.waitForFunction(() => (window as any).__game.streamer.chunks.size >= 9, null, { timeout: 120000 });
};
/** Room codes never go into review pictures. */
const veil = (page: Page) => page.addStyleTag({ content: '[data-testid="code"] { filter: blur(9px) }' });
const where = (page: Page) => page.evaluate(() => {
  const g = (window as any).__game;
  const c = g.streamer.collision;
  return { x: g.state.x, z: g.state.z, y: c.height(g.state.x, g.state.z), marks: [...new Set([...g.streamer.chunks.values()].flatMap((k: any) => k.landmarks))].sort() as string[] };
});

for (const d of DESTINATIONS) {
  if (!d.arrival || (only.length && !only.includes(d.id))) continue;
  console.log(d.id);
  const record = recordOf(d.id)!;
  const a = await open();
  await a.goto(site);
  const featured = CATALOG.launcher.places.includes(d.id);
  if (!featured) await a.getByRole("combobox").fill(d.label);
  const picture = featured ? a.getByRole("button", { name: d.label }) : a.locator(".matches button.pc-curated", { hasText: d.label });
  await picture.first().waitFor({ timeout: 8000 });
  const t0 = Date.now();
  await picture.first().click();
  await ready(a);
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  await a.waitForTimeout(3500);
  await veil(a);
  await a.screenshot({ path: `${out}/${d.id}.png` });
  const one = await where(a);
  check(Math.hypot(one.x, one.z) < 0.6, `${d.id}: lands on the authored spot (${Math.hypot(one.x, one.z).toFixed(2)} m off, walking after ${seconds} s)`);
  check(one.marks.includes(`${record.id}@${record.version}`), `${d.id}: finds ${record.id}`);

  const code = (await a.getByTestId("code").innerText()).trim();
  const b = await open();
  await b.goto(`${site}#join=${code}`);
  await b.getByRole("button", { name: "Join them" }).click();
  await ready(b);
  await b.waitForTimeout(3500);
  await veil(b);
  await b.screenshot({ path: `${out}/${d.id}-friend.png` });
  const two = await where(b);
  check(two.marks.join() === one.marks.join(), `${d.id}: the friend has the same landmark`);
  check(Math.hypot(two.x - one.x, two.z - one.z) < 9 && Math.abs(two.y - one.y) < 1, `${d.id}: the friend lands beside them`);
  await b.close();

  const o = await a.evaluate(() => (window as any).__game.streamer.origin);
  const at = project(createOrigin(o.lat, o.lon, ""), record.anchor.lat, record.anchor.lon);
  const t = (record.turnDeg * Math.PI) / 180;
  const world = ([x, z]: [number, number]) => [at.x + x * Math.cos(t) - z * Math.sin(t), at.z + x * Math.sin(t) + z * Math.cos(t)];
  const local = (x: number, z: number) => [(x - at.x) * Math.cos(t) + (z - at.z) * Math.sin(t), -(x - at.x) * Math.sin(t) + (z - at.z) * Math.cos(t)];
  for (const w of walksOf(d.id)) {
    const end = await a.evaluate(async ({ from, to, root }) => {
      const g = (window as any).__game;
      // The page's own bundle of the shared movement code, the same file the game and the server run.
      const { stepMovement, quantizeInput } = await import(/* @vite-ignore */ "/@fs" + root + "/packages/shared/src/movement.ts");
      const s = { x: from[0], z: from[1], vx: 0, vz: 0, yaw: 0, y: 0, vy: 0 };
      for (let i = 0; i < 9000; i++) {
        const dx = to[0] - s.x, dz = to[1] - s.z;
        if (Math.hypot(dx, dz) < 0.4) break;
        const m = Math.hypot(dx, dz);
        stepMovement(s, quantizeInput(dx / m, dz / m, false), g.streamer.collision);
      }
      return { x: s.x, z: s.z, y: g.streamer.collision.height(s.x, s.z) };
    }, { from: world(w.from), to: world(w.to), root });
    const [x, z] = local(end.x, end.z);
    const y = end.y - one.y;
    const within = (v: number, r?: [number, number]) => !r || (v >= r[0] && v <= r[1]);
    check(within(y, w.y) && within(z, w.z) && within(x, w.x), `${d.id}: ${w.say} (ends at ${x.toFixed(1)}, ${z.toFixed(1)}, ${y >= 0 ? "+" : ""}${y.toFixed(1)} m)`);
  }
  await a.close();
}
await browser.close();
console.log(problems.length ? `\n${problems.length} problem(s):\n${problems.join("\n")}` : "\nevery arrival holds");
process.exit(problems.length ? 1 : 0);

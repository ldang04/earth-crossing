// Usage: pnpm look <placeId> <outDir> [shotName…]
// Photographs an authored landmark from cameras given in its own frame ("shots" in its place.json). It opens the place
// by plain coordinates, never through the launcher, so it also proves a record is found by where it is.
// EYE=x,y,z LOOK=x,y,z [FOV=50] takes one picture, "custom", from anywhere in that frame.
// NIGHT=1 takes the same pictures by starlight and leaves the thumbnail alone. By day, the shot called "thumb" also becomes the place's thumb.webp.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { createOrigin, project } from "@somewhere/shared";
import { meshOf, recordOf, solidsOf } from "@somewhere/scenes";

type Shot = { eye: number[]; look: number[]; fov: number; size?: [number, number]; home?: number[] };
const [id, out, ...only] = process.argv.slice(2);
const site = process.env.SITE ?? `http://localhost:${process.env.SOMEWHERE_WEB_PORT ?? 5173}/`;
const record = recordOf(id);
if (!record) throw new Error(`no place called ${id} in packages/places. If you just added it, run pnpm places.`);
const folder = new URL(`../../../packages/places/${id}/`, import.meta.url);
const shots = (JSON.parse(readFileSync(new URL("place.json", folder), "utf8")) as { shots: Record<string, Shot> }).shots;
const triple = (s: string) => s.split(",").map(Number);
if (process.env.EYE && process.env.LOOK) {
  for (const k of Object.keys(shots)) delete shots[k];
  shots.custom = { eye: triple(process.env.EYE), look: triple(process.env.LOOK), fov: Number(process.env.FOV ?? 50), home: [triple(process.env.EYE)[0], 0, triple(process.env.EYE)[2]] };
}
const drawn = record.parts.filter((p) => p.shape !== "props");
console.log(`${drawn.reduce((n, p) => n + meshOf(p).count, 0).toLocaleString("en")} of 400,000 points, ${drawn.reduce((n, p) => n + solidsOf(p).rings.length, 0)} of 1,024 solid outlines`);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: "chromium", args: process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
page.on("console", (m) => m.type() === "error" && console.log("CONSOLE", m.text().slice(0, 400)));
// tsx names inner functions through a helper the page does not have.
await page.addInitScript("globalThis.__name = (f) => f");
await page.goto(site);
await page.getByRole("combobox").fill(`${record.anchor.lat}, ${record.anchor.lon}`);
const first = page.locator(".matches button").first();
await first.waitFor({ timeout: 25000 });
await first.click();
await page.waitForFunction(() => (window as any).__game?.ready, null, { timeout: 120000 });
await page.waitForFunction(() => (window as any).__game.streamer.chunks.size >= 9, null, { timeout: 120000 });
await page.addStyleTag({ content: ".hud, .markers, .play > :not(:has(canvas)):not(canvas) { visibility: hidden !important }" });
const origin = await page.evaluate(() => (window as any).__game.streamer.origin);
const at = project(createOrigin(origin.lat, origin.lon, ""), record.anchor.lat, record.anchor.lon);
const t = (record.turnDeg * Math.PI) / 180;
const world = ([x, y, z]: number[]) => [at.x + x * Math.cos(t) - z * Math.sin(t), y + record.datum - origin.elevation0, at.z + x * Math.sin(t) + z * Math.cos(t)];
console.log("found:", await page.evaluate(() => [...new Set([...(window as any).__game.streamer.chunks.values()].flatMap((c: any) => c.landmarks))]));

const night = process.env.NIGHT === "1";
if (night) await page.evaluate(() => {
  const g = (window as any).__game;
  g.turnSky = () => {};
  g.diorama.night.set(1);
});

for (const [name, shot] of Object.entries(shots)) {
  if (only.length && !only.includes(name)) continue;
  const [width, height] = shot.size ?? [1280, 800];
  await page.setViewportSize({ width, height });
  await page.evaluate(({ eye, look, fov, home }) => {
    const g = (window as any).__game;
    g.arrival = null;
    for (const s of [g.state, g.prev]) Object.assign(s, { x: home[0], z: home[2], vx: 0, vz: 0 });
    g.rig.update = (_: number, camera: any) => {
      g.doll.root.visible = false;
      g.rig.focus.set(...look);
      camera.position.set(...eye);
      camera.lookAt(...look);
      camera.fov = fov;
      camera.updateProjectionMatrix();
    };
    g.__draw ??= g.diorama.update.bind(g.diorama);
    const far = Math.hypot(eye[0] - look[0], eye[1] - look[1], eye[2] - look[2]);
    // Always the same clouds, so pictures taken on different days can be compared.
    g.diorama.update = (dt: number, focus: any, camera: any) => g.__draw(dt, focus, camera, Math.min(90, Math.max(24, far * 0.9)), false, 12000);
    Object.defineProperty(g.look, "blur", { get: () => 0.04, set: () => {}, configurable: true });
  }, { eye: world(shot.eye), look: world(shot.look), fov: shot.fov, home: world(shot.home ?? [0, 0, 0]) });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/${name}.png` });
  if (name === "thumb" && !night) {
    const png = (await page.screenshot()).toString("base64");
    const webp = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 512;
      canvas.getContext("2d")!.drawImage(img, 0, 0, 512, 512);
      return canvas.toDataURL("image/webp", 0.88).split(",")[1];
    }, png);
    writeFileSync(new URL("thumb.webp", folder), Buffer.from(webp, "base64"));
    copyFileSync(new URL("thumb.webp", folder), new URL(`../public/destinations/${id}.webp`, import.meta.url));
  }
  console.log("shot", name);
}
await browser.close();

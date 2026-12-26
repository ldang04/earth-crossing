// Usage: node scripts/shoot.mjs <outDir> "name|query|yawTurn|walkSeconds" ...
import { chromium } from "@playwright/test";
const [out, ...jobs] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const job of jobs) {
  const [name, query, turn = "0", walk = "0", js = ""] = job.split("|");
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const logs = [];
  page.on("console", (m) => /error|warn/i.test(m.type()) && logs.push(m.text().slice(0, 1500)));
  page.on("pageerror", (e) => logs.push("PAGEERROR " + e.message));
  await page.goto("http://localhost:5173/");
  await page.getByRole("combobox").fill(query);
  const first = page.locator(".matches button").first();
  try {
    await first.waitFor({ timeout: 25000 });
    const picked = await first.innerText();
    const t0 = Date.now();
    await first.click();
    await page.waitForFunction(() => window.__game?.ready, null, { timeout: 60000 });
    const ready = Date.now() - t0;
    await page.waitForFunction(() => window.__game.streamer.chunks.size >= 9, null, { timeout: 60000 }).catch(() => {});
    await page.evaluate((t) => { window.__game.rig.yaw += t; }, Number(turn));
    if (Number(walk)) { await page.keyboard.down("w"); await page.waitForTimeout(Number(walk) * 1000); await page.keyboard.up("w"); }
    if (js) await page.evaluate(js);
    await page.waitForTimeout(3500);
    const info = await page.evaluate(() => ({ ms: window.__game.frameMs.toFixed(1), chunks: window.__game.streamer.chunks.size, cov: window.__game.streamer.coverage(), street: window.__game.street }));
    console.log(name, JSON.stringify(picked), "ready", ready, JSON.stringify(info));
  } catch (e) { console.log(name, "FAILED", String(e).slice(0, 300)); }
  await page.screenshot({ path: `${out}/${name}.png` });
  if (logs.length) console.log([...new Set(logs)].slice(0, 6).join("\n---\n"));
  await page.close();
}
await browser.close();

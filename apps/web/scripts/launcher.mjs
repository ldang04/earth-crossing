// Usage: node scripts/launcher.mjs <outDir> [siteUrl]
// Photographs the opening screen at every supported size and fails if the desktop panel scrolls, or if any two of its
// parts overlap or leave the panel. zoom200 is a 1440 x 900 window at 200% zoom.
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const [out, site = "http://localhost:5173/"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const SIZES = [["1440x900", 1440, 900, 1], ["1280x720", 1280, 720, 1], ["1024x768", 1024, 768, 1], ["1920x1080", 1920, 1080, 1], ["390x844", 390, 844, 2], ["zoom200", 720, 450, 2]];
const problems = [];
const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const [name, width, height, deviceScaleFactor] of SIZES) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor });
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  await page.goto(site);
  await page.locator(".pc-dest").first().waitFor();
  await page.waitForTimeout(2000);
  problems.push(...(await page.evaluate(({ name, desktop }) => {
      const found = [];
      const panel = document.querySelector(".pc-panel").getBoundingClientRect();
      const box = (el, tag) => { const r = el.getBoundingClientRect(); return { tag, l: r.left, r: r.right, t: r.top, b: r.bottom }; };
      const parts = [...document.querySelectorAll(".pc-dest")].flatMap((d) => [box(d.querySelector(".pc-dest-pic"), `${d.innerText} picture`), box(d.querySelector(".pc-dest-name"), `${d.innerText} caption`)]);
      for (const [q, tag] of [[".pc-wordmark h1", "name"], [".pc-searchband .field", "search"], [".pc-join", "room code"], [".pc-credit", "credit"]]) parts.push(box(document.querySelector(q), tag));
      for (const p of parts) if (p.l < panel.left - 0.5 || p.r > panel.right + 0.5 || p.t < panel.top - 0.5 || p.b > panel.bottom + 0.5) found.push(`${name}: ${p.tag} leaves the panel`);
      // Pictures are round inside square boxes, so a few pixels of shared corner is not a collision.
      for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
        const [a, b] = [parts[i], parts[j]];
        if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 6 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 6) found.push(`${name}: ${a.tag} meets ${b.tag}`);
      }
      const root = document.scrollingElement;
      if (desktop && (root.scrollHeight > innerHeight || root.scrollWidth > innerWidth)) found.push(`${name}: the page scrolls`);
      return found;
    }, { name, desktop: width > 860 })));
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: width <= 860 });
  if (name === "1440x900") {
    await page.locator(".pc-dest").nth(1).hover();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/hover.png`, clip: { x: 720, y: 0, width: 720, height: 300 } });
  }
  await page.close();
}
await browser.close();
console.log(problems.length ? problems.join("\n") : "launcher: every size fits, nothing overlaps");
process.exit(problems.length ? 1 : 0);

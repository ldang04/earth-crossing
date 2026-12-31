// Finds every place in this folder and tells the world about it.
//   node packages/places/places.mjs          writes .generated/ and copies the pictures; runs by itself before dev, test and build
//   node packages/places/places.mjs --list   also writes PLACES.md
//   node packages/places/places.mjs --quiet  says nothing, and gives a running dev server a moment to catch up
// What it writes for the game is never committed, so two people adding two places never touch the same line.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../..", import.meta.url));

export const placeIds = () => readdirSync(here, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(`${here}${d.name}/place.json`)).map((d) => d.name).sort();
export const readPlace = (id) => JSON.parse(readFileSync(`${here}${id}/place.json`, "utf8"));

/** Writes only what changed, so a running dev server is not woken for nothing. */
let changed = false;
function put(file, text) {
  if (existsSync(file) && readFileSync(file, "utf8") === text) return;
  changed = true;
  writeFileSync(file, text);
}

function generate() {
  const ids = placeIds();
  const all = ids.map(readPlace);
  const seen = createHash("sha256");
  const destinations = all.map((p, i) => {
    if (p.id !== ids[i]) throw new Error(`packages/places/${ids[i]}/place.json says its id is "${p.id}". The folder and the id have to match.`);
    // The parts two players have to agree on. A story can be reworded without closing anyone's room.
    seen.update(JSON.stringify([p.id, p.label, p.locator, p.arrival]) + readFileSync(`${here}${p.id}/record.ts`, "utf8").replace(/\r\n/g, "\n"));
    const { id, label, site, countryCode, aliases, family, locator, arrival, shotBrief, recognitionChecks, thumbnailFocus, status } = p;
    return { id, label, site, countryCode, aliases, family, locator, sceneKey: `landmarks/${id}`, arrival, shotBrief, recognitionChecks, thumbnail: { src: `/destinations/${id}.webp`, objectPositionPct: thumbnailFocus }, status };
  });
  const note = "// Written by packages/places/places.mjs. Not committed, and not for editing.\n";
  mkdirSync(`${here}.generated`, { recursive: true });
  put(`${here}.generated/places.ts`, `${note}export const PLACES_STAMP = "${seen.digest("hex").slice(0, 10)}";\nexport const PLACES: unknown[] = ${JSON.stringify(destinations, null, 1)};\n`);
  put(`${here}.generated/records.ts`, `${note}${ids.map((id, i) => `import * as p${i} from "../${id}/record.ts";\n`).join("")}\nexport const MODULES = {\n${ids.map((id, i) => `  "${id}": p${i},\n`).join("")}};\n`);

  const pictures = `${root}apps/web/public/destinations/`;
  mkdirSync(pictures, { recursive: true });
  for (const f of readdirSync(pictures)) if (!ids.includes(f.replace(/\.webp$/, ""))) rmSync(pictures + f);
  for (const id of ids) if (existsSync(`${here}${id}/thumb.webp`)) copyFileSync(`${here}${id}/thumb.webp`, `${pictures}${id}.webp`);
  return all;
}

const country = new Intl.DisplayNames(["en"], { type: "region" });
/** A contributor's words are shown as words: nothing in them can become a heading, a link or a tag. */
const plain = (s) => String(s).replace(/\s+/g, " ").trim().replace(/[\\`*_{}[\]<>#|!]/g, "\\$&");

function list(all) {
  const by = Map.groupBy(all, (p) => country.of(p.countryCode));
  const out = [
    "# Places built so far",
    "",
    `${all.length} so far. Everywhere else on Earth can still be walked, drawn from map data alone; these are the places somebody built by hand.`,
    "",
    "To add one, see [CONTRIBUTING.md](CONTRIBUTING.md). Leave this file alone in your branch: it is written by `pnpm places:list` after a merge. The [places folder](packages/places) is always current.",
  ];
  for (const c of [...by.keys()].sort()) {
    out.push("", `## ${c}`);
    for (const p of by.get(c).sort((a, b) => a.label.localeCompare(b.label))) {
      const who = p.builtBy.github ? `[${plain(p.builtBy.name)}](https://github.com/${encodeURIComponent(p.builtBy.github)})` : plain(p.builtBy.name);
      out.push("", `### ${plain(p.label)}`, "", `<img src="packages/places/${p.id}/thumb.webp" width="160" alt="">`, "", `${plain(p.site)}. Built by ${who}.`);
      if (p.story) out.push("", `> ${plain(p.story)}`);
    }
  }
  return out.join("\n") + "\n";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const all = generate();
  if (process.argv.includes("--list")) writeFileSync(`${root}PLACES.md`, list(all));
  if (process.argv.includes("--quiet")) await new Promise((r) => setTimeout(r, changed ? 3000 : 0));
  else console.log(`${all.length} places: ${all.map((p) => p.id).join(", ")}`);
}

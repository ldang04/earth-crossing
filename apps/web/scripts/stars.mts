// Usage, from apps/web: ../server/node_modules/.bin/tsx scripts/stars.mts
// Writes src/world/stars.json: every star bright enough to see from a dark street, from Wikidata (CC0). Run once; the result is kept.
// Each star is four whole numbers: right ascension and declination in hundredths of a degree (J2000), then brightness (V) and colour (B-V) in hundredths of a magnitude.
import { writeFileSync } from "node:fs";

const FAINTEST = 5;
const QUERY = `
PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX p: <http://www.wikidata.org/prop/>
PREFIX ps: <http://www.wikidata.org/prop/statement/>
PREFIX pq: <http://www.wikidata.org/prop/qualifier/>
SELECT ?s ?type ?ra ?de ?v ?b WHERE {
  ?s p:P1215 ?sv . ?sv pq:P1227 wd:Q4892529 . ?sv ps:P1215 ?v . FILTER(?v < ${FAINTEST})
  ?s p:P1215 ?sb . ?sb pq:P1227 wd:Q6746395 . ?sb ps:P1215 ?b .
  ?s wdt:P6257 ?ra . ?s wdt:P6258 ?de . ?s wdt:P31 ?type .
}`;
/** Supernovae, planets, galaxies and clusters. */
const NOT_STARS = new Set(["Q207436", "Q3937", "Q582000", "Q3504248", "Q3901935", "Q121750", "Q30014", "Q190397", "Q190438", "Q71962386", "Q11387"]);

const res = await fetch("https://qlever.dev/api/wikidata", { method: "POST", headers: { accept: "text/csv", "content-type": "application/x-www-form-urlencoded", "user-agent": "planet-crossing-build/1.0" }, body: new URLSearchParams({ query: QUERY }) });
if (!res.ok) throw new Error(`the star list did not come: ${res.status}`);
type Star = { ra: number; de: number; v: number; b: number };
const found = new Map<string, Star>();
const dropped = new Set<string>();
for (const line of (await res.text()).trim().split("\n").slice(1)) {
  const [id, type, ra, de, v, b] = line.trim().split(",");
  if (NOT_STARS.has(type.split("/").pop()!)) dropped.add(id);
  const star = { ra: Number(ra), de: Number(de), v: Number(v), b: Number(b) };
  const had = found.get(id);
  if (!had || star.v < had.v) found.set(id, star);
}
const stars: Star[] = [];
for (const [id, s] of [...found].sort((a, b) => a[1].v - b[1].v)) {
  const colour = s.b - s.v;
  if (dropped.has(id) || !Object.values(s).every(Number.isFinite) || colour < -0.45 || colour > 3) continue;
  // The parts of a double star are one point of light to the eye, and are often listed both ways.
  const flat = Math.cos((s.de * Math.PI) / 180);
  if (stars.some((t) => Math.abs(t.de - s.de) < 0.07 && Math.abs(((t.ra - s.ra + 540) % 360) - 180) * flat < 0.07)) continue;
  stars.push(s);
}
const h = (n: number) => Math.round(n * 100);
writeFileSync(new URL("../src/world/stars.json", import.meta.url), `[${stars.map((s) => [h(s.ra), h(s.de), h(s.v), h(s.b - s.v)].join(",")).join(",\n")}]\n`);
for (const m of [2, 3, 4, 5]) console.log(`brighter than ${m}:`, stars.filter((s) => s.v < m).length);

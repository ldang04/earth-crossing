// What a place must be before anyone looks at it. Usage: node scripts/check-places.mjs [--base <commit>] [placeId…]
// A record is code that runs in every visitor's browser and on the room server, so it may only do arithmetic and call the
// modelling helpers in packages/places/kit.ts. This reads the code without running it. It catches mistakes and lazy
// mischief; a person still reads every record before it is merged. With --base it also says what else a branch touches.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = process.env.PLACES_ROOT ? `${process.env.PLACES_ROOT}/` : fileURLToPath(new URL("..", import.meta.url));
const ts = createRequire(process.env.PLACES_TOOLS ?? `${root}packages/scenes/`)("typescript");
const places = `${root}packages/places/`;
const args = process.argv.slice(2);
const base = args.includes("--base") ? args.splice(args.indexOf("--base"), 2)[1] : null;
const ci = !!process.env.GITHUB_ACTIONS;

const errors = [];
const say = (level, file, text, line = 1) => {
  if (level === "error") errors.push(text);
  const clean = text.replace(/[\r\n%]/g, " ");
  console.log(ci ? `::${level} file=${file},line=${line}::${clean}` : `${level === "error" ? "BAD " : "note"} ${file}:${line}  ${clean}`);
};

/** Built before sources needed links and stories were asked for. */
const FIRST = new Set(["colosseum", "columbia", "easter-island", "eiffel-tower", "fushimi-inari", "grand-canyon", "moscow-kremlin", "pisa", "taj-mahal"]);
const LICENCES = ["ODbL", "public domain", "CC0", "CC BY", "open government", "facts only"];
const FAMILIES = ["single", "open-structure", "route", "ensemble", "complex", "landscape", "relief"];
const FIELDS = ["id", "label", "site", "countryCode", "aliases", "family", "status", "builtBy", "story", "locator", "arrival", "thumbnailFocus", "shotBrief", "recognitionChecks", "made", "sources", "simplifications", "shots", "walks"];

function checkPlace(id, bad) {
  let p;
  try {
    p = JSON.parse(readFileSync(`${places}${id}/place.json`, "utf8"));
  } catch (e) {
    return bad("place.json", `cannot be read: ${e.message}`);
  }
  const need = (ok, what) => ok || bad("place.json", what);
  const text = (v, min, max) => typeof v === "string" && v.trim().length >= min && v.length <= max;
  const nums = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
  const spot = (v) => v && Number.isFinite(v.lat) && Number.isFinite(v.lon) && Math.abs(v.lat) <= 85 && Math.abs(v.lon) <= 180;
  for (const k of Object.keys(p)) need(FIELDS.includes(k), `has a field nobody reads: "${k}"`);
  need(p.id === id, `"id" has to be the folder's name, ${id}`);
  need(text(p.label, 2, 40), `"label" is the short name, 2 to 40 characters`);
  need(text(p.site, 4, 90), `"site" is the full name and the town, up to 90 characters`);
  need(/^[A-Z]{2}$/.test(p.countryCode), `"countryCode" is two capital letters`);
  need(Array.isArray(p.aliases) && p.aliases.every((a) => text(a, 3, 60)), `"aliases" are other names people search for, 3 characters or more each`);
  need(FAMILIES.includes(p.family), `"family" is one of ${FAMILIES.join(", ")}`);
  need(["planned", "review", "ready"].includes(p.status), `"status" is ready, unless a reviewer asks otherwise`);
  need(text(p.builtBy?.name, 1, 40), `"builtBy.name" says how the builder wants to be credited`);
  need(p.builtBy?.github === undefined || /^[A-Za-z0-9-]{1,39}$/.test(p.builtBy.github), `"builtBy.github" is a GitHub user name, or left out`);
  need(typeof p.story === "string" && p.story.length <= 600, `"story" is the builder's own words, up to 600 characters`);
  if (!p.story && !FIRST.has(id)) say("notice", `packages/places/${id}/place.json`, "has no story. That is allowed, if the builder was asked and would rather not.");
  need(spot(p.locator) && /^https:\/\//.test(p.locator?.reference), `"locator" needs lat, lon and an https reference`);
  need(spot(p.arrival) && [p.arrival?.yawDeg, p.arrival?.pitchDeg, p.arrival?.fovDeg, p.arrival?.eyeHeightM].every(Number.isFinite), `"arrival" needs lat, lon, yawDeg, pitchDeg, fovDeg and eyeHeightM`);
  need(nums(p.thumbnailFocus, 2), `"thumbnailFocus" is two percentages`);
  need(text(p.shotBrief, 11, 300), `"shotBrief" says how the arrival should be framed`);
  need(Array.isArray(p.recognitionChecks) && p.recognitionChecks.length >= 3 && p.recognitionChecks.every((c) => text(c, 5, 160)), `"recognitionChecks" lists at least three things that make it this place and no other`);
  need(text(p.made, 10, 600), `"made" says what was modelled`);
  need(text(p.simplifications, 10, 2000), `"simplifications" says what is estimated, invented or left out`);
  need(Array.isArray(p.sources) && p.sources.length > 0, `"sources" is empty`);
  for (const s of Array.isArray(p.sources) ? p.sources : []) {
    need(text(s.what, 3, 300) && text(s.from, 3, 120), `each source needs "what" and "from"`);
    need(LICENCES.includes(s.licence), `source "${s.what}": licence "${s.licence}" is not one of ${LICENCES.join(", ")}`);
    need(s.url === undefined ? FIRST.has(id) : /^https:\/\//.test(s.url), `source "${s.what}" needs an https "url"`);
  }
  const shots = Object.entries(p.shots ?? {});
  for (const [name, s] of shots) need(/^[a-z0-9-]+$/.test(name) && nums(s.eye, 3) && nums(s.look, 3) && Number.isFinite(s.fov) && (!s.home || nums(s.home, 3)) && (!s.size || nums(s.size, 2)), `shot "${name}" needs eye, look and fov`);
  need(p.shots?.thumb, `"shots" needs one called "thumb", 512 by 512`);
  if (!FIRST.has(id)) {
    for (const k of ["above", "approach"]) need(p.shots?.[k], `"shots" needs one called "${k}"`);
    need(shots.length >= 4, `"shots" needs a close look at a detail as well`);
    need((p.walks ?? []).length >= 2, `"walks" needs at least two: one that gets somewhere, one that is stopped`);
  }
  for (const w of p.walks ?? []) need(text(w.say, 5, 160) && nums(w.from, 2) && nums(w.to, 2) && (w.x || w.y || w.z) && [w.x, w.y, w.z].every((r) => r === undefined || nums(r, 2)), `walk "${w.say}" needs from, to, and where it may end`);
}

const GLOBALS = new Set(["Math", "Array", "Number", "undefined", "NaN", "Infinity"]);
const FORBIDDEN = /^(constructor|prototype|__proto__|__defineGetter__|__defineSetter__|call|apply|bind|callee|caller|random)$/;
const K = ts.SyntaxKind;
const NEVER = new Map([
  [K.ClassDeclaration, "a class"], [K.ClassExpression, "a class"], [K.ThisKeyword, "this"], [K.AwaitExpression, "await"], [K.YieldExpression, "yield"],
  [K.WhileStatement, "a while loop"], [K.DoStatement, "a do loop"], [K.TaggedTemplateExpression, "a tagged template"], [K.RegularExpressionLiteral, "a regular expression"],
  [K.MetaProperty, "import.meta"], [K.ExportDeclaration, "a re-export"], [K.ExportAssignment, "a default export"], [K.DeleteExpression, "delete"], [K.TryStatement, "try"], [K.WithStatement, "with"],
  [K.LabeledStatement, "a label"], [K.ModuleDeclaration, "a namespace"], [K.EnumDeclaration, "an enum"], [K.ImportEqualsDeclaration, "import ="], [K.Decorator, "a decorator"], [K.GetAccessor, "a getter"], [K.SetAccessor, "a setter"], [K.ImportType, "an imported type path"],
]);

function checkRecord(id, bad) {
  const code = readFileSync(`${places}${id}/record.ts`, "utf8");
  if (code.length > 80_000) bad("record.ts", `is ${Math.round(code.length / 1000)} kB. 80 kB is the most a place may be`);
  const file = ts.createSourceFile("record.ts", code, ts.ScriptTarget.ES2022, true);
  const at = (n) => file.getLineAndCharacterOfPosition(n.getStart()).line + 1;
  const no = (n, what) => bad("record.ts", what, at(n));
  if (/@ts-(ignore|nocheck|expect-error)/.test(code)) bad("record.ts", "turns the type checker off");
  // Characters that make code read differently from how it runs.
  if (/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/.test(code)) bad("record.ts", "contains invisible or direction-changing characters");
  const own = new Set();
  const names = (n) => {
    if (n.name && ts.isIdentifier(n.name) && (ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n) || ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isImportSpecifier(n) || ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n) || ts.isTypeParameterDeclaration(n))) {
      if (GLOBALS.has(n.name.text)) no(n, `redefines ${n.name.text}`);
      own.add(n.name.text);
    }
    n.forEachChild(names);
  };
  names(file);
  const visit = (n) => {
    if (NEVER.has(n.kind)) no(n, `uses ${NEVER.get(n.kind)}, which a place never needs`);
    if (ts.isImportDeclaration(n)) {
      if (n.moduleSpecifier.text !== "../kit.ts") no(n, `imports "${n.moduleSpecifier.text}". A record imports only from "../kit.ts"`);
      if (!n.importClause?.namedBindings || !ts.isNamedImports(n.importClause.namedBindings)) no(n, "imports have to be named");
      return;
    }
    if (ts.isCallExpression(n) && n.expression.kind === K.ImportKeyword) no(n, "imports something while it runs");
    if (n.modifiers?.some((m) => m.kind === K.AsyncKeyword)) no(n, "is async");
    if (ts.isTypeNode(n)) return;
    if (ts.isVariableStatement(n) && n.modifiers?.some((m) => m.kind === K.ExportKeyword)) for (const d of n.declarationList.declarations) if (!["record", "landscape"].includes(d.name.getText())) no(d, `exports ${d.name.getText()}. A record exports only "record", and "landscape" if it has one`);
    if ((ts.isIdentifier(n) || ts.isStringLiteralLike(n)) && FORBIDDEN.test(n.text)) no(n, `mentions "${n.text}"${n.text === "random" ? ". Use Rng with a fixed seed, so everyone sees the same thing" : ""}`);
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const label = (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n) || (ts.isBindingElement(p) && p.propertyName === n) || ts.isTypeAliasDeclaration(p) || ts.isInterfaceDeclaration(p) || (ts.isPropertySignature(p) && p.name === n);
      if (!label && !own.has(n.text) && !GLOBALS.has(n.text)) no(n, `reaches for "${n.text}", which is not one of the modelling helpers`);
    }
    if (ts.isElementAccessExpression(n)) {
      const odd = (q) => ts.isTemplateExpression(q) || (ts.isStringLiteralLike(q) && q.parent !== n) || (q.forEachChild((c) => odd(c) || undefined) ?? false);
      if (odd(n.argumentExpression)) no(n, "works out a property name from text");
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind >= K.FirstAssignment && n.operatorToken.kind <= K.LastAssignment && /^(Math|Array|Number)\b/.test(n.left.getText())) no(n, "changes something everyone shares");
    n.forEachChild(visit);
  };
  visit(file);
  if (!/export const record: LandmarkRecord\b/.test(code)) bad("record.ts", "has to export const record: LandmarkRecord");
}

const PER_FOLDER = ["place.json", "record.ts", "thumb.webp"];
const TOP = ["kit.ts", "places.mjs", ".generated"];
const only = args;
for (const name of readdirSync(places)) {
  const info = lstatSync(places + name);
  if (!info.isDirectory()) {
    if (!TOP.includes(name)) say("error", `packages/places/${name}`, "does not belong here. Every place has a folder of its own");
    continue;
  }
  if (name === ".generated" || (only.length && !only.includes(name))) continue;
  const bad = (file, text, line) => say("error", `packages/places/${name}/${file}`, `${name}: ${text}`, line);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) bad("", "folder names are small letters, digits and single dashes");
  const files = readdirSync(places + name);
  for (const f of files) if (!PER_FOLDER.includes(f) || !lstatSync(`${places}${name}/${f}`).isFile()) bad(f, "is not one of place.json, record.ts and thumb.webp. Put review pictures in the pull request instead");
  const missing = PER_FOLDER.filter((f) => !files.includes(f));
  for (const f of missing) bad(f, "is missing");
  if (!missing.includes("place.json")) checkPlace(name, bad);
  if (!missing.includes("record.ts")) checkRecord(name, bad);
  if (!missing.includes("thumb.webp")) {
    const pic = readFileSync(`${places}${name}/thumb.webp`);
    if (pic.toString("latin1", 0, 4) !== "RIFF" || pic.toString("latin1", 8, 12) !== "WEBP") bad("thumb.webp", "is not a WebP picture. scripts/scene.mts makes it");
    if (pic.length > 80_000) bad("thumb.webp", `is ${Math.round(pic.length / 1000)} kB. 80 kB is the most`);
  }
}

if (base) {
  const files = execFileSync("git", ["-C", root, "diff", "--name-only", "-z", `${base}...HEAD`], { encoding: "utf8" }).split("\0").filter(Boolean);
  const touched = new Set(files.flatMap((f) => /^packages\/places\/([^/]+)\/./.exec(f)?.[1] ?? []));
  const others = files.filter((f) => !/^packages\/places\/[^/]+\/./.test(f));
  if (touched.size && others.length) say("warning", others[0], `This branch builds a place and also changes ${others.length} other file(s): ${others.slice(0, 8).join(", ")}. Review those as code, or ask for a second pull request.`);
  if (touched.size > 1) say("warning", "packages/places", `This branch touches ${touched.size} places: ${[...touched].join(", ")}. One each is easier to look at.`);
  if (touched.size && files.includes("PLACES.md")) say("warning", "PLACES.md", "is written after a merge. Leaving it out avoids a conflict.");
}
console.log(errors.length ? `\n${errors.length} thing(s) to fix` : "\nevery place is in order");
process.exit(errors.length ? 1 : 0);

// Held-out evaluation of building heights, on buildings whose height is known. Known heights are masked before any
// method runs, and a building's own measurement never takes part in its own answer. Calibration, rule selection and
// validation never share a place: the estimator is calibrated on one set, the neighbour rule chosen on a second (the
// development places), and both judged once, frozen, on a third (fresh places nobody tuned on).
import { writeFile } from "node:fs/promises";
import { HEIGHT_RULE, alikeHeights, neighboursWin, usualHeight, type Alike, type HeightRule, type Neighbour } from "@somewhere/scenes";
import { pointInWater } from "@somewhere/shared";
import type { Found, Stats } from "./heights.ts";
import { toColliders, type Around } from "./streets.ts";

export type WidthClass = "narrow" | "medium" | "wide";
/** Plain data, so it can be stored next to the tiles it produced. */
export type Calibration = {
  /** Estimates are multiplied by this before use; fitted on calibration places only. */
  scale: number;
  /** Confidence by plan width, from the calibration error. Zero means the class is not used. */
  confidence: Record<WidthClass, number>;
  fittedOn: string[];
  measured: number;
};
/** Whether held-out measurements let the calibration be published, and whether the neighbour rule may run everywhere. */
export type Verdict = {
  passed: boolean;
  why: string[];
  fittedOn: string[];
  heldOut: string[];
  /**
   * Each held-out place judged alone, on the buildings where the room would draw the estimate (no agreeing measured
   * neighbours), so one well-mapped city cannot carry the others.
   */
  places: Record<string, "passed" | "failed" | "too few">;
  /** The neighbour rule chosen on the development places, and whether the fresh places let it run everywhere. */
  rule: HeightRule;
  enable: { passed: boolean; why: string[]; fresh: string[] };
};
/** Accepted held-out measurements needed before a verdict means anything. */
const ENOUGH = 30;

export const widthClass = (b: Found): WidthClass => (b.width < 6 ? "narrow" : b.width <= 12 ? "medium" : "wide");
export const confidenceOf = (c: Calibration, b: Found) => (b.est.reason ? 0 : c.confidence[widthClass(b)]);

const METHODS = ["fallback", "estimator", "neighbours", "hybrid"] as const;
type Method = (typeof METHODS)[number];
const LABEL: Record<Method, string> = {
  fallback: "Phase 1 fallback",
  estimator: "estimator, then fallback (satellite only)",
  neighbours: "measured neighbours, then fallback",
  hybrid: "hybrid: neighbours, then estimator, then fallback",
};
type Row = { place: string; b: Found; truth: number; fallback: number; estimate: number | null; alike: Alike | null };
type Summary = { n: number; median: number; p90: number; bias: number; mean: number };
/** How much worse the typical building may get, in metres, for the sake of the badly wrong ones. */
const TYPICAL = 1.5;

const quantile = (v: number[], q: number) => {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.round((s.length - 1) * q))];
};
const summary = (errors: number[]): Summary => ({ n: errors.length, median: quantile(errors.map(Math.abs), 0.5), p90: quantile(errors.map(Math.abs), 0.9), bias: quantile(errors, 0.5), mean: errors.reduce((a, e) => a + Math.abs(e), 0) / (errors.length || 1) });
/** Better overall, counting the badly wrong buildings, without making the typical one noticeably worse. */
const better = (estimator: Summary, fallback: Summary) => estimator.mean < fallback.mean && estimator.median <= fallback.median + TYPICAL;

/** What each method would draw for a building whose own height is hidden. */
function drawn(r: Row, m: Method, rule: HeightRule) {
  if (m === "fallback") return r.fallback;
  if (m === "estimator") return r.estimate ?? r.fallback;
  if (m === "neighbours") return r.alike?.value ?? r.fallback;
  return r.alike && neighboursWin(r.alike, r.estimate, rule) ? r.alike.value : r.estimate ?? r.fallback;
}

const BASE = new Map<string, Array<{ i: number; fallback: number }>>();
/** The Phase 1 answer for each known building, its own height hidden. It does not depend on the neighbour rule, so it is worked out once. */
function fallbacks(s: Stats) {
  const had = BASE.get(s.alias);
  if (had) return had;
  const cell = 120;
  const grid = new Map<string, Array<Neighbour & { id: string }>>();
  for (const b of s.buildings) {
    if (b.known === null) continue;
    const key = `${Math.floor(b.x / cell)},${Math.floor(b.z / cell)}`;
    grid.set(key, [...(grid.get(key) ?? []), { id: b.id, x: b.x, z: b.z, area: b.area, height: b.known }]);
  }
  const out = s.buildings.flatMap((b, i) => {
    if (!b.ref) return [];
    const near: Neighbour[] = [];
    const gx = Math.floor(b.x / cell);
    const gz = Math.floor(b.z / cell);
    for (let x = gx - 1; x <= gx + 1; x++) for (let z = gz - 1; z <= gz + 1; z++) for (const k of grid.get(`${x},${z}`) ?? []) if (k.id !== b.id) near.push(k);
    return [{ i, fallback: usualHeight(b.x, b.z, b.area, near).value }];
  });
  BASE.set(s.alias, out);
  return out;
}

/** The Phase 1 answer, the accepted estimate and what comparable measured neighbours agree on, for every known building. */
function rowsOf(s: Stats, cal: Calibration | null, around: Around | null, rule: HeightRule): Row[] {
  let alike: Array<Alike | null> = s.buildings.map(() => null);
  if (around) {
    const colliders = toColliders(around);
    const wet = (x: number, z: number) => colliders.length > 0 && pointInWater(x, z, colliders);
    const sites = s.buildings.map((b) => ({ cx: b.x, cz: b.z, area: b.area, cls: around.cls[b.id] ?? "", measured: b.ref?.kind === "measured" ? b.ref.value : null }));
    alike = alikeHeights(sites, around.streets, wet, rule);
  }
  const scale = cal?.scale ?? 1;
  return fallbacks(s).map(({ i, fallback }) => {
    const b = s.buildings[i];
    const accepted = !b.est.reason && (!cal || confidenceOf(cal, b) > 0);
    return { place: s.alias, b, truth: b.ref!.value, fallback, estimate: accepted ? b.est.median * scale : null, alike: alike[i] };
  });
}

function fit(places: Stats[]): Calibration {
  const rows = places.flatMap((s) => rowsOf(s, null, null, HEIGHT_RULE)).filter((r) => r.b.ref!.kind === "measured" && r.estimate !== null && r.estimate > 0);
  const scale = rows.length >= 30 ? quantile(rows.map((r) => r.truth / r.estimate!), 0.5) : 1;
  const confidence = {} as Record<WidthClass, number>;
  for (const w of ["narrow", "medium", "wide"] as WidthClass[]) {
    const mine = rows.filter((r) => widthClass(r.b) === w);
    const errs = mine.map((r) => r.estimate! * scale - r.truth);
    const relative = quantile(mine.map((r, i) => Math.abs(errs[i]) / r.truth), 0.9);
    // Too few to judge, or no better than what the room does without it: leave the class out. Never above 0.55,
    // so an estimate never outranks a mapped height and is never lent to neighbours.
    const ok = errs.length >= 15 && better(summary(errs), summary(mine.map((r) => r.fallback - r.truth)));
    confidence[w] = ok ? Math.round(Math.max(0.2, Math.min(0.55, 0.6 - relative / 2)) * 100) / 100 : 0;
  }
  return { scale: Math.round(scale * 1000) / 1000, confidence, fittedOn: places.map((p) => p.alias), measured: rows.length };
}

type Table = {
  byPlace: Record<string, { references: number; neighboursSpoke: number; estimatorAccepted: number; methods: Record<Method, Summary> }>;
  /** Each place with enough references counts once, whatever its size. */
  equal: { places: string[]; methods: Record<Method, { median: number; mean: number }> };
  pooled: Record<Method, Summary>;
  /** Only where the neighbours spoke: are they better than what would have been drawn without them? */
  whereSpoke: { neighbours: Summary; estimatorThenFallback: Summary; fallback: Summary };
};

function table(rows: Row[], places: string[], rule: HeightRule): Table {
  const errs = (rs: Row[], m: Method) => rs.map((r) => drawn(r, m, rule) - r.truth);
  const of = (rs: Row[]) => Object.fromEntries(METHODS.map((m) => [m, summary(errs(rs, m))])) as Record<Method, Summary>;
  const byPlace: Table["byPlace"] = {};
  for (const p of places) {
    const mine = rows.filter((r) => r.place === p);
    byPlace[p] = { references: mine.length, neighboursSpoke: mine.filter((r) => r.alike).length, estimatorAccepted: mine.filter((r) => r.estimate !== null).length, methods: of(mine) };
  }
  const counted = places.filter((p) => byPlace[p].references >= ENOUGH);
  const avg = (f: (s: Summary) => number, m: Method) => counted.reduce((a, p) => a + f(byPlace[p].methods[m]), 0) / (counted.length || 1);
  const spoke = rows.filter((r) => r.alike);
  return {
    byPlace,
    equal: { places: counted, methods: Object.fromEntries(METHODS.map((m) => [m, { median: avg((s) => s.median, m), mean: avg((s) => s.mean, m) }])) as Table["equal"]["methods"] },
    pooled: of(rows),
    whereSpoke: { neighbours: summary(errs(spoke, "neighbours")), estimatorThenFallback: summary(errs(spoke, "estimator")), fallback: summary(errs(spoke, "fallback")) },
  };
}

/** Pre-declared before any place was scored; nothing outside this grid is tried. */
const GRID: HeightRule[] = [0, 0.3].flatMap((share) => [0.15, 0.25].flatMap((spread) => [null, { metres: 6, share: 0.5 }].map((veto) => ({ ...HEIGHT_RULE, share, spread, veto }))));
const ruleName = (r: HeightRule) => `share ${r.share}, spread ${r.spread}, veto ${r.veto ? `${r.veto.metres} m / ${r.veto.share * 100}%` : "off"}`;

export async function evaluate(calibration: Stats[], heldOut: Stats[], fresh: Stats[], around: (alias: string) => Promise<Around | null>, root: string) {
  const all = [...heldOut, ...fresh].map((s) => s.alias);
  if (calibration.some((c) => all.includes(c.alias)) || heldOut.some((h) => fresh.some((f) => f.alias === h.alias))) throw new Error("Calibration, held-out and fresh places must differ");
  const cal = fit(calibration.filter((s) => s.covered));
  await writeFile(`${root}/calibration.json`, JSON.stringify(cal, null, 1));
  const ctx = new Map<string, Around | null>();
  for (const s of [...heldOut, ...fresh]) ctx.set(s.alias, await around(s.alias));
  const missing = [...ctx].filter(([, a]) => !a).map(([p]) => p);
  if (missing.length) throw new Error(`No street context for ${missing.join(", ")}; run the context step first`);
  const memo = new Map<string, Row[]>();
  const rowsFor = (places: Stats[], rule: HeightRule) =>
    places.filter((s) => s.covered).flatMap((s) => {
      const key = `${s.alias} ${JSON.stringify(rule)}`;
      if (!memo.has(key)) memo.set(key, rowsOf(s, cal, ctx.get(s.alias)!, rule));
      return memo.get(key)!;
    });
  const dev = heldOut.filter((s) => s.covered).map((s) => s.alias);
  const fresher = fresh.filter((s) => s.covered).map((s) => s.alias);

  // The rule is chosen on the development places alone, by the equally weighted mean error of the hybrid.
  const trials = GRID.map((rule) => {
    const t = table(rowsFor(heldOut, rule).filter((r) => r.b.ref!.kind === "measured"), dev, rule);
    return { rule, hybrid: t.equal.methods.hybrid, neighbours: t.equal.methods.neighbours, fallback: t.equal.methods.fallback };
  });
  // A rule must ask for density: without it, a few measured landmarks would speak for a whole unmeasured block. Rules
  // without it are scored for reference only.
  const allowed = trials.filter((t) => t.rule.share > 0 && t.neighbours.mean <= t.fallback.mean && t.neighbours.median <= t.fallback.median);
  const chosen = [...(allowed.length ? allowed : trials)].sort((a, b) => a.hybrid.mean - b.hybrid.mean || a.hybrid.median - b.hybrid.median)[0].rule;

  const f = (s: Summary) => (s.n ? `median ${s.median.toFixed(2)}, mean ${s.mean.toFixed(2)}, p90 ${s.p90.toFixed(2)}, bias ${s.bias.toFixed(2)} (n ${s.n})` : "no buildings");
  const e = (s: { median: number; mean: number }) => `median ${s.median.toFixed(2)}, mean ${s.mean.toFixed(2)}`;
  const lines: string[] = [
    `# Building heights, held-out evaluation`, ``,
    `Calibration places: ${cal.fittedOn.join(", ")} (${cal.measured} measured heights). Scale ${cal.scale}. Confidence by width: ${JSON.stringify(cal.confidence)}.`,
    `Development places (rule chosen here): ${dev.join(", ")}.`,
    `Fresh places (judged once, rule frozen): ${fresher.join(", ") || "none"}.`,
    `Errors are absolute metres, drawn minus known; "bias" is the median signed error. Equally weighted means count each place with at least ${ENOUGH} references once.`, ``,
    `## Rule selection on development places (measured heights, equally weighted)`, ``,
    ...trials.map((t) => `- ${ruleName(t.rule)}: hybrid ${e(t.hybrid)}; neighbours ${e(t.neighbours)}; fallback ${e(t.fallback)}${t.rule === chosen ? "  <- chosen" : t.rule.share === 0 ? "  (reference: no density requirement)" : ""}`), ``,
  ];
  const report: Record<string, unknown> = { calibration: cal, trials: trials.map((t) => ({ rule: t.rule, hybrid: t.hybrid, neighbours: t.neighbours })), rule: chosen };
  const sets = [["development", heldOut, dev], ["fresh", fresh, fresher]] as const;
  const tables: Record<string, Record<string, Table>> = {};
  for (const [set, places, names] of sets) {
    if (!names.length) continue;
    tables[set] = {};
    for (const kind of ["measured", "floors"] as const) {
      const rows = rowsFor(places, chosen).filter((r) => r.b.ref!.kind === kind);
      const t = table(rows, names, chosen);
      tables[set][kind] = t;
      lines.push(`## ${set === "development" ? "Development" : "Fresh"} places: ${kind === "measured" ? "independently measured heights" : "heights derived from floor counts (3.1 m a floor), reported separately"}`, ``,
        `Equally weighted across ${t.equal.places.length} places:`, ``,
        ...METHODS.map((m) => `- ${LABEL[m]}: ${e(t.equal.methods[m])}`), ``,
        `Pooled (large places dominate):`, ``,
        ...METHODS.map((m) => `- ${LABEL[m]}: ${f(t.pooled[m])}`), ``,
        `Only where measured neighbours spoke: neighbours ${f(t.whereSpoke.neighbours)}; estimator then fallback ${f(t.whereSpoke.estimatorThenFallback)}; fallback ${f(t.whereSpoke.fallback)}.`, ``,
        `By place (references; neighbours spoke; estimator accepted), mean / median:`, ``,
        ...names.map((p) => {
          const b = t.byPlace[p];
          return `- ${p} (${b.references}; ${b.neighboursSpoke}; ${b.estimatorAccepted})${b.references < ENOUGH ? " too few to judge alone" : ""}: ${METHODS.map((m) => `${m} ${b.methods[m].mean.toFixed(2)} / ${b.methods[m].median.toFixed(2)}`).join("; ")}`;
        }), ``);
    }
  }
  report.tables = tables;

  // The estimate is published for a place only if it helps where the room would actually draw it: no agreeing neighbours.
  const devRows = rowsFor(heldOut, chosen).filter((r) => r.b.ref!.kind === "measured");
  const freshRows = rowsFor(fresh, chosen).filter((r) => r.b.ref!.kind === "measured");
  const usesEstimate = (r: Row) => r.estimate !== null && drawn(r, "hybrid", chosen) === r.estimate;
  const judge = (rows: Row[]) => {
    const mine = rows.filter(usesEstimate);
    if (mine.length < ENOUGH) return "too few" as const;
    return better(summary(mine.map((r) => r.estimate! - r.truth)), summary(mine.map((r) => drawn(r, "neighbours", chosen) - r.truth))) ? ("passed" as const) : ("failed" as const);
  };
  const judged: Verdict["places"] = Object.fromEntries([...heldOut, ...fresh].map((s) => [s.alias, judge([...devRows, ...freshRows].filter((r) => r.place === s.alias))]));
  const used = [...devRows, ...freshRows].filter(usesEstimate);
  const why: string[] = [];
  if (used.length < ENOUGH) why.push(`only ${used.length} held-out measurements where the estimate would be drawn, ${ENOUGH} needed`);
  else if (!better(summary(used.map((r) => r.estimate! - r.truth)), summary(used.map((r) => drawn(r, "neighbours", chosen) - r.truth)))) why.push("estimator not better than what the room draws without it, where it would be drawn");

  // The rule runs everywhere only if, on places nobody tuned on, it does not make things worse.
  const enableWhy: string[] = [];
  const ft = tables.fresh?.measured;
  if (!ft || ft.equal.places.length < 3) enableWhy.push(`fewer than 3 fresh places with ${ENOUGH} measured references`);
  else {
    const m = ft.equal.methods;
    if (m.hybrid.mean > m.estimator.mean || m.hybrid.median > m.estimator.median) enableWhy.push("hybrid worse than the estimator alone on fresh places, equally weighted");
    if (m.neighbours.mean > m.fallback.mean || m.neighbours.median > m.fallback.median) enableWhy.push("neighbours worse than the Phase 1 fallback on fresh places, equally weighted");
  }
  const verdict: Verdict = { passed: why.length === 0, why, fittedOn: cal.fittedOn, heldOut: [...heldOut, ...fresh].map((h) => h.alias), places: judged, rule: chosen, enable: { passed: enableWhy.length === 0, why: enableWhy, fresh: fresher } };
  report.verdict = verdict;
  const failed = Object.keys(judged).filter((p) => judged[p] === "failed");
  const count = (j: string) => Object.values(judged).filter((v) => v === j).length;
  lines.push(`## Verdict`, ``,
    `Neighbour rule: ${ruleName(chosen)}. ${verdict.enable.passed ? "Enabled everywhere: not worse on fresh places." : `Not enabled: ${enableWhy.join("; ")}.`}`, ``,
    verdict.passed ? "Estimates pass where the room would draw them, over all held-out places." : `Estimates not published: ${why.join("; ")}.`, ``,
    `${Object.keys(judged).length} held-out places: ${count("passed")} passed, ${count("failed")} failed, ${count("too few")} with fewer than ${ENOUGH} measurements where the estimate would be drawn (judged only in the pool). ${failed.length ? `Failed, and not published: ${failed.join(", ")}.` : "None failed."}`,
    ...Object.entries(judged).map(([p, j]) => `- ${p}: ${j}`), ``);
  await writeFile(`${root}/evaluation.json`, JSON.stringify(report, null, 1));
  await writeFile(`${root}/evaluation.md`, lines.join("\n"));
  console.log(lines.join("\n"));
}

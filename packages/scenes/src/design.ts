import { Rng, span } from "@somewhere/shared";
import type { BuildingRecord, Fact } from "./evidence.ts";
import type { Region } from "./region.ts";
import type { LocalPoint } from "./tiles.ts";

export type RoofForm =
  | "flat" | "gabled" | "hipped" | "half_hipped" | "pyramidal" | "skillion" | "saltbox" | "gambrel" | "mansard" | "round" | "dome" | "onion" | "skirt";

/** How one building will be put together: numbers only, worked out once and shared by the mesh and the colliders. */
export type Design = {
  /** Metres from the doorstep to the top of the walls. */
  eaves: number;
  /** Rows of windows, and how far apart they sit. */
  floors: number;
  storey: number;
  roof: { form: RoofForm; rise: number; /** Corners for a ridged roof, with the ridge along the first edge. */ quad: LocalPoint[] | null; recorded: boolean };
};

const FORMS: Record<string, RoofForm> = {
  flat: "flat", gabled: "gabled", hipped: "hipped", side_hipped: "hipped", half_hipped: "half_hipped", side_half_hipped: "half_hipped", pyramidal: "pyramidal", cone: "pyramidal",
  skillion: "skillion", lean_to: "skillion", saltbox: "saltbox", gambrel: "gambrel", mansard: "mansard", round: "round", dome: "dome", onion: "onion",
};
const HIGH_STOREYS = new Set(["office", "commercial", "retail", "civic", "public", "government", "hotel", "hospital", "university", "school", "train_station", "industrial", "warehouse", "supermarket"]);

/** Four corners for a ridged roof: the footprint itself, or a snug box around a nearly rectangular one. */
export function roofQuad(ring: LocalPoint[], area: number): LocalPoint[] | null {
  if (ring.length === 4) {
    for (let i = 0; i < 4; i++) {
      const a = ring[(i + 3) % 4];
      const b = ring[i];
      const c = ring[(i + 1) % 4];
      const dot = (a.x - b.x) * (c.x - b.x) + (a.z - b.z) * (c.z - b.z);
      if (Math.abs(dot) > 0.4 * span(a.x - b.x, a.z - b.z) * span(c.x - b.x, c.z - b.z)) return null;
    }
    return ring;
  }
  let best: LocalPoint[] | null = null;
  let bestArea = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const l = span(ring[j].x - ring[i].x, ring[j].z - ring[i].z);
    if (l < 1) continue;
    const ux = (ring[j].x - ring[i].x) / l;
    const uz = (ring[j].z - ring[i].z) / l;
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const p of ring) {
      const u = p.x * ux + p.z * uz;
      const v = -p.x * uz + p.z * ux;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const boxArea = (u1 - u0) * (v1 - v0);
    if (boxArea < bestArea) {
      bestArea = boxArea;
      best = ([[u0, v0], [u1, v0], [u1, v1], [u0, v1]] as const).map(([u, v]) => ({ x: u * ux - v * uz, z: u * uz + v * ux }));
    }
  }
  return best && area / bestArea > 0.84 ? best : null;
}

const edge = (q: LocalPoint[], i: number) => span(q[(i + 1) % 4].x - q[i].x, q[(i + 1) % 4].z - q[i].z);
const turned = (q: LocalPoint[], by: number) => [0, 1, 2, 3].map((i) => q[(i + by) % 4]);

/** Puts the ridge along the first edge: down the longer side, unless the record says otherwise. */
function orient(q: LocalPoint[], form: RoofForm, record: BuildingRecord): LocalPoint[] {
  const bearing = record.roofDirection?.value;
  if (bearing !== undefined && form !== "hipped") {
    // The main slope faces this way, so its eave is the edge whose outside points there.
    const dx = Math.round(Math.sin((bearing * Math.PI) / 180) * 1024) / 1024;
    const dz = Math.round(-Math.cos((bearing * Math.PI) / 180) * 1024) / 1024;
    let top = 0;
    let score = -Infinity;
    for (let i = 0; i < 4; i++) {
      const a = q[i];
      const b = q[(i + 1) % 4];
      const s = Math.round((((b.z - a.z) * dx - (b.x - a.x) * dz) / (edge(q, i) || 1)) * 1024);
      if (s > score) {
        score = s;
        top = i;
      }
    }
    return turned(q, top);
  }
  const long = edge(q, 0) + edge(q, 2) >= edge(q, 1) + edge(q, 3) ? 0 : 1;
  return turned(q, record.roofOrientation?.value === "across" ? 1 - long : long);
}

export type Plan = { ring: LocalPoint[]; area: number; holes: number; seed: number; minHeight: number; /** Shared along a street side, so an unrecorded terrace keeps one roof form. */ roofRoll?: number };

export function designOf(plan: Plan, record: BuildingRecord, region: Region): Design {
  const rng = new Rng((plan.seed ^ 0x2f6e2b1) >>> 0);
  const height = record.height!;
  const floors = record.floors;
  const usual = HIGH_STOREYS.has(record.class?.value ?? "") ? 3.6 : 3.1;
  const recorded = FORMS[record.roofShape?.value ?? ""];
  // Judged before the roof is known, so a recorded height still includes it here.
  const about = floors && height.basis !== "observed" ? floors.value * usual : height.value;
  const quad = roofQuad(plan.ring, plan.area);
  const pitch = region.roofPitch * rng.range(0.88, 1.12);

  let form: RoofForm = recorded ?? "flat";
  if (!recorded && about <= 19 && plan.area < 700 && plan.area > 8 && plan.holes === 0 && plan.minHeight < 2.2) {
    const mix = region.roofMix;
    const t = (plan.roofRoll ?? rng.next()) * (mix.gable + mix.hip + mix.flat);
    form = t < mix.gable ? "gabled" : t < mix.gable + mix.hip ? "hipped" : "flat";
  }
  if (!quad && !["flat", "pyramidal", "dome", "onion", "mansard"].includes(form)) form = plan.ring.length <= 14 ? "skirt" : "flat";
  const q = quad && orient(quad, form, record);
  const across = q ? (edge(q, 1) + edge(q, 3)) / 2 : Math.sqrt(plan.area);
  const narrow = q ? Math.min(across, (edge(q, 0) + edge(q, 2)) / 2) : across;

  const natural: Record<RoofForm, number> = {
    flat: 0, gabled: Math.min(6, (across / 2) * pitch), hipped: Math.min(6, (across / 2) * pitch), half_hipped: Math.min(6, (across / 2) * pitch), pyramidal: (narrow / 2) * Math.max(0.6, pitch),
    skillion: Math.min(3, across * 0.2), saltbox: Math.min(6, across * 0.35 * pitch), gambrel: Math.min(6, across * 0.42), mansard: Math.min(3.4, narrow * 0.3), round: Math.min(8, across * 0.3),
    dome: narrow / 2, onion: narrow * 0.8, skirt: Math.min(2.8, Math.sqrt(plan.area) * 0.2) * pitch,
  };
  let rise = form === "flat" ? 0 : record.roofHeight?.value ?? natural[form];

  let eaves: number;
  // A floor count somebody wrote down outranks a borrowed height, the basemap's, and any estimate weaker than a model's own.
  const weak = height.basis === "inferred" || height.basis === "default" || height.source === BASEMAP || (height.basis === "estimated" && height.confidence < 0.6);
  const counted = floors && weak;
  const total = height.value;
  if (counted) eaves = floors.value * usual;
  else if (height.basis === "inferred" || height.basis === "default") eaves = total;
  else {
    // A survey records the ridge. A model reading imagery sees something nearer the middle of the slope.
    const share = height.basis === "observed" ? 1 : 0.5;
    rise = Math.min(rise, total * (form === "dome" || form === "onion" || form === "pyramidal" ? 0.95 : 0.55));
    eaves = Math.max(2.2, total - rise * share);
    if (floors && height.basis === "estimated" && (eaves / floors.value < 2.3 || eaves / floors.value > 5)) eaves = floors.value * usual;
  }
  eaves = Math.max(eaves, plan.minHeight + 0.3);
  let rows = Math.max(1, Math.round(floors?.value ?? eaves / usual));
  // One tall nave is recorded as a single floor. Its windows still come in rows.
  if (eaves / rows > 5.2) rows = Math.max(1, Math.round(eaves / 4));
  if (eaves / rows < 2.1) rows = Math.max(1, Math.floor(eaves / 2.4));
  return { eaves, floors: rows, storey: eaves / rows, roof: { form, rise, quad: q, recorded: recorded !== undefined && record.roofShape?.basis === "observed" } };
}

export const BASEMAP = "OpenStreetMap, via OpenMapTiles";

/** Completes a record with what the design worked out, marked as worked out. */
export function complete(record: BuildingRecord, design: Design): BuildingRecord {
  const height = record.height!;
  const sure = record.floors ? 0.5 : height.confidence;
  const out = { ...record };
  if (record.floors && Math.abs(design.eaves + design.roof.rise - height.value) > 0.05 && height.basis !== "observed") {
    const value = Math.round((design.eaves + design.roof.rise) * 10) / 10;
    const set = height.basis === "estimated" && Math.abs(value - height.value) > 3.1 ? `set aside ${height.value} m from ${height.source}` : undefined;
    out.height = { value, basis: "estimated", source: `floor count, ${record.floors.source}`, confidence: sure, ...(set ? { note: set } : {}) } satisfies Fact<number>;
  }
  if (!record.floors) out.floors = { value: design.floors, basis: height.basis === "observed" ? "estimated" : height.basis, source: `height, ${height.source}`, confidence: height.confidence * 0.8 };
  return out;
}

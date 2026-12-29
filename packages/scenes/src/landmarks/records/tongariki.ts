import { Rng } from "@somewhere/shared";
import type { SculptOp } from "../sculpt.ts";
import type { LandmarkRecord, Part, Skin, XZ } from "../types.ts";

// Frame: x runs along the platform, +z faces inland as the statues do, the ocean lies behind at -z. The platform's
// centre, direction and 99 m length are the outline in OpenStreetMap. Statue heights are authored within the published
// range for the site and are not individual measurements.
const STONE: Skin = { color: "#8C8371", finish: "rubble" };
const COBBLE: Skin = { color: "#9A8F7B", finish: "rubble" };
const RED = "#7C6155";
const TOP = 1.5;

/** A moai of height `h`, front toward +z. Every one gets its own build, face, lean and wear. */
function moai(h: number, seed: number, hat: boolean): SculptOp[] {
  const r = new Rng(seed);
  const color = r.pick(["#9B8E77", "#A39781", "#8F846F", "#A08F74", "#958B7A"]);
  const w = r.range(1.02, 1.24);
  const head = r.range(0.92, 1.08);
  const face = r.range(0.9, 1.12);
  const back = r.range(-0.03, 0.012);
  const v = (x: number, y: number, z: number) => [x * w * h, y * h, (z + back * (y / 0.9)) * h] as const;
  const s = (x: number, y: number, z: number) => [x * w * h, y * h, z * h] as const;
  const k = (n: number) => n * h;
  // The head is two fifths of the whole figure and nearly as broad as the shoulders.
  const lift = (y: number) => 0.52 + (y - 0.55) * 1.08 * head;
  const nose = r.range(0.72, 0.75);
  const ops: SculptOp[] = [
    { op: "block", at: v(0, 0.28, 0), half: s(0.172, 0.29, 0.12), round: k(0.07), taper: r.range(0.02, 0.14), color, k: 0 },
    { op: "egg", at: v(0, 0.19, 0.045), r: s(0.15, 0.17, 0.095), color, k: k(0.06) },
    { op: "limb", a: v(-0.128, 0.505, 0), b: v(0.128, 0.505, 0), ra: k(0.066), rb: k(0.066), color, k: k(0.05) },
    { op: "block", at: v(0, lift(0.77), 0.005), half: s(0.122, 0.24 * head, 0.112), round: k(0.042), taper: r.range(-0.04, 0.12), color, k: k(0.03) },
    // The long brow throws the eyes into shadow, and the nose runs straight down from it.
    { op: "block", at: v(0, lift(0.878), 0.113), half: s(0.12, 0.023, 0.042), round: k(0.018), rot: [8, 0, 0], color, k: k(0.014) },
    { op: "limb", a: v(0, lift(0.87), 0.128), b: v(0, lift(nose), 0.178), ra: k(0.02), rb: k(0.033 * face), color, k: k(0.014) },
    { op: "egg", at: v(0.028, lift(nose - 0.004), 0.156), r: s(0.023, 0.02, 0.028), color, k: k(0.01) },
    { op: "egg", at: v(-0.028, lift(nose - 0.004), 0.156), r: s(0.023, 0.02, 0.028), color, k: k(0.01) },
    { op: "egg", at: v(0.062, lift(0.826), 0.138), r: s(0.045, 0.036, 0.05), color, k: k(0.014), cut: true },
    { op: "egg", at: v(-0.062, lift(0.826), 0.138), r: s(0.045, 0.036, 0.05), color, k: k(0.014), cut: true },
    { op: "block", at: v(0, lift(0.683), 0.128), half: s(0.064, 0.0125, 0.03), round: k(0.01), color, k: k(0.008) },
    { op: "block", at: v(0, lift(0.654), 0.124), half: s(0.06, 0.0125, 0.03), round: k(0.01), color, k: k(0.008) },
    { op: "block", at: v(0, lift(0.6), 0.104), half: s(0.1, 0.034, 0.05), round: k(0.026), color, k: k(0.026) },
    { op: "egg", at: v(0, 0.515, 0.165), r: s(0.15, 0.024, 0.05), color, k: k(0.026), cut: true },
  ];
  for (const side of [-1, 1]) {
    ops.push(
      { op: "block", at: v(0.131 * side, lift(0.755), -0.004), half: s(0.017, 0.14 * head, 0.036), round: k(0.012), color, k: k(0.009) },
      { op: "limb", a: v(0.176 * side, 0.48, 0.0), b: v(0.176 * side, 0.2, 0.03), ra: k(0.037), rb: k(0.032), color, k: k(0.014) },
      { op: "limb", a: v(0.17 * side, 0.18, 0.045), b: v(0.042 * side, 0.085, 0.148), ra: k(0.03), rb: k(0.02), color, k: k(0.014) },
    );
  }
  // Fourteen centuries of weather, a tsunami and a crane: chips and lost corners, never the same twice.
  for (let i = 0; i < 4; i++) {
    const [x, y] = [r.pick([-1, 1]) * r.range(0.1, 0.2), r.range(0.05, 0.98)];
    ops.push({ op: "egg", at: v(x, y, r.range(-0.11, 0.11)), r: s(r.range(0.018, 0.045), r.range(0.02, 0.06), r.range(0.02, 0.05)), rot: [r.range(0, 90), r.range(0, 90), 0], color, k: k(0.012), cut: true });
  }
  if (hat) {
    const top = lift(0.985);
    ops.push(
      { op: "block", at: v(0, top + 0.068, 0.012), half: s(0.138, 0.078, 0.138), round: k(0.05), color: RED, k: k(0.003) },
      { op: "egg", at: v(0, top + 0.155, 0.012), r: s(0.066, 0.034, 0.066), color: RED, k: k(0.02) },
    );
  }
  return ops;
}

// Left to right as a visitor inland sees them. Only the second from the right wears a topknot.
const HEIGHTS = [5.9, 6.7, 6.3, 7.3, 6.9, 7.8, 6.6, 7.4, 8.6, 7.1, 7.6, 6.4, 7.0, 6.2, 5.6];
const row = new Rng(4811);
const statues: Part[] = HEIGHTS.map((h, i) => ({
  shape: "sculpt",
  at: [(i - 7) * 5.55 + row.range(-0.35, 0.35), TOP - 0.12, row.range(-0.35, 0.25)],
  turnDeg: row.range(-3.5, 3.5),
  cell: h * 0.0135,
  ops: moai(h, 900 + i * 17, i === 13),
  finish: "rock",
  seed: i,
}));
const footings: Part[] = HEIGHTS.map((_, i) => ({ shape: "prism", ring: [[-1.7, -1.35], [1.75, -1.3], [1.6, 1.4], [-1.65, 1.35]].map(([x, z]) => [x + (i - 7) * 5.55, z] as XZ), y0: TOP - 0.1, y1: TOP + 0.24, side: { color: "#7F7666", finish: "rock" }, solid: false }));

const along = (z: number, wave: number): XZ[] => Array.from({ length: 25 }, (_, i) => [-49 + (i * 98) / 24, z + Math.sin(i * 1.7) * wave + Math.sin(i * 0.6) * wave] as XZ);

export const tongariki: LandmarkRecord = {
  id: "ahu-tongariki",
  version: 1,
  family: "ensemble",
  identity: { wikidata: "Q3448354", osm: ["way/221696391"] },
  anchor: { lat: -27.125726, lon: -109.276854 },
  turnDeg: 120.8,
  radius: 900,
  datum: 7.4,
  replaces: { ids: [], within: [] },
  zones: [
    { ring: [[-76, -9], [76, -9], [76, 17], [-76, 17]], no: ["plants", "paths", "walls"] },
    // The coast here is open grassland, kept clear around the ceremonial ground.
    { ring: [[-620, -300], [620, -300], [620, 620], [-620, 620]], no: ["trees", "walls"] },
  ],
  levels: [{ ring: [[-60, -2], [60, -2], [60, 46], [-60, 46]], y: 0, ease: 34 }],
  paint: [],
  sun: { bearing: 338, altitude: 43 },
  haze: 0.00022,
  parts: [
    { shape: "prism", ring: [[-49.3, -3.2], [49.3, -3.2], [49, 3.1], [-49, 3.1]], y0: -4.5, y1: TOP, side: STONE, top: COBBLE, taper: 0.006 },
    // The long ramp of beach cobbles that leads up to the statues' feet.
    { shape: "bank", foot: along(14.5, 0.35), head: along(3, 0), y0: -0.25, y1: 0.95, skin: COBBLE, solid: true },
    { shape: "bank", foot: [[-49, 13], [-66, 7.5], [-72, 0]], head: [[-49, 2.6], [-51, 2], [-51, -1]], y0: -0.3, y1: 0.85, skin: COBBLE, solid: true },
    { shape: "bank", foot: [[72, 0], [66, 7.5], [49, 13]], head: [[51, -1], [51, 2], [49, 2.6]], y0: -0.3, y1: 0.85, skin: COBBLE, solid: true },
    ...footings,
    ...statues,
    { shape: "scatter", ring: [[-58, 12.8], [58, 12.8], [58, 15.6], [-58, 15.6]], y: 0, count: 150, size: [0.12, 0.42], skin: { color: "#83796A", finish: "rock" }, seed: 71 },
    { shape: "scatter", ring: [[-80, 18], [-26, 17], [-34, 30], [-80, 36]], y: 0, count: 26, size: [0.2, 0.95], skin: { color: "#7B7264", finish: "rock" }, seed: 72 },
    { shape: "scatter", ring: [[34, 17], [84, 17], [84, 38], [42, 30]], y: 0, count: 24, size: [0.2, 1], skin: { color: "#7B7264", finish: "rock" }, seed: 73 },
  ],
  credits: ["© OpenStreetMap contributors (platform outline)", "Statues modelled for Planet Crossing"],
};

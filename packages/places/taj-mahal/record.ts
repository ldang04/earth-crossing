import { type LandmarkRecord, type Part, type Skin, type XZ } from "../kit.ts";

// Frame: the mausoleum's own centre, the garden running away toward the viewer (+z), the river behind (-z).
// The complex is exactly symmetrical, but the map draws its garden some 10 m off the mausoleum's axis. Sizes come from
// OpenStreetMap and the published survey; everything is set out here on the one true axis.
const MARBLE: Skin = { color: "#F5F7FA", finish: "marble" };
const SMOOTH: Skin = { color: "#F3F5F8", finish: "plain" };
const NICHE: Skin = { color: "#E6E6E8", finish: "plain" };
const RED: Skin = { color: "#C27F68", finish: "ashlar" };
const REDNICHE: Skin = { color: "#D9A48C", finish: "plain" };
const GOLD: Skin = { color: "#C79A45", finish: "bronze" };
const INLAY = "#8C8379";
const DARK = "#5E5A58";
const PLINTH = 6;

type P = readonly [number, number];
/** A turned profile with its bends rounded, so a dome shows no hoops. */
const round = (pts: P[], per = 7): P[] => pts.slice(0, -1).flatMap((_, i) => {
  const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
  return Array.from({ length: per }, (_, k) => {
    const t = k / per;
    return [0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)) as unknown as P;
  });
}).concat([pts[pts.length - 1]]);
/** The onion: swelling out over its drum, then drawn in to a point. `r` is the drum, `h` the height. */
const onion = (r: number, y: number, h: number): P[] => round([[1, 0], [1.075, 0.12], [1.1, 0.26], [1.05, 0.42], [0.92, 0.57], [0.71, 0.71], [0.46, 0.83], [0.22, 0.93], [0.09, 1]].map(([a, b]) => [a * r, y + b * h] as P));
const finial = (at: XZ, y: number, h: number, skin = GOLD): Part => ({ shape: "turned", at, sides: 14, skin, profile: ([[0.14, 0], [0.05, 0.08], [0.05, 0.16], [0.13, 0.24], [0.05, 0.34], [0.045, 0.44], [0.1, 0.52], [0.035, 0.62], [0.03, 0.8], [0.002, 1]] as P[]).map(([r, t]) => [r * h * 0.8, y + t * h] as P) });
const lotus = (at: XZ, r: number, y: number, h: number): Part => ({ shape: "turned", at, sides: 24, skin: SMOOTH, profile: [[r * 0.5, y], [r, y + h * 0.18], [r * 0.82, y + h * 0.5], [r * 0.3, y + h]] });

/** A domed kiosk on open arches. */
const kiosk = (at: XZ, r: number, y: number, tall: number, body: Skin, bays = 8): Part[] => [
  { shape: "arcade", at, skin: body, shade: "#D8CFC2", solid: 0, storeys: [{ y0: y, y1: y + tall, r, bays, open: 0.7, columns: "none", depth: r * 0.16, cornice: tall * 0.1 }] },
  { shape: "turned", at, skin: body, sides: 32, profile: [[r * 0.9, y + tall], [r * 1.34, y + tall - r * 0.05], [r * 1.34, y + tall + r * 0.05], [r * 0.98, y + tall + r * 0.18], [r * 0.98, y + tall + r * 0.34]] },
  { shape: "turned", at, skin: SMOOTH, sides: 32, profile: onion(r * 0.94, y + tall + r * 0.34, r * 1.35) },
  finial(at, y + tall + r * 1.62, r * 0.75),
];

/** Slim shafts that run up the corners and end in a bud above the roof. */
const pinnacle = (at: XZ, y0: number, y1: number, r: number, skin: Skin): Part[] => [
  { shape: "turned", at, sides: 8, skin, profile: [[r, y0], [r, y1], [r * 1.5, y1 + r * 0.4], [r * 1.5, y1 + r * 0.9], [r * 0.7, y1 + r * 1.4], [r * 0.6, y1 + r * 3.4], [r * 1.4, y1 + r * 4], [r * 1.25, y1 + r * 5], [r * 0.4, y1 + r * 6.4], [0.02, y1 + r * 8]] },
];

const turn = ([x, z]: XZ, q: number): XZ => (q === 0 ? [x, z] : q === 1 ? [-z, x] : q === 2 ? [-x, -z] : [z, -x]);

const HALF = 28.4;
const CUT = 21;
const ROOF = 29.6;
const GATE = 10.4;
const mausoleum: Part[] = [
  // The mass behind the fronts, kept clear of the deepest niche.
  { shape: "prism", ring: [[-CUT, HALF], [CUT, HALF], [HALF, CUT], [HALF, -CUT], [CUT, -HALF], [-CUT, -HALF], [-HALF, -CUT], [-HALF, CUT]].map(([x, z]) => [x * 0.72, z * 0.72] as XZ), y0: PLINTH, y1: ROOF - 0.2, side: MARBLE, solid: false },
  ...[0, 1, 2, 3].flatMap((q): Part[] => {
    const t = (x: number, z: number) => turn([x, z], q);
    const twin = (a: XZ, b: XZ, w: number): Part[] => [0, 1].map((k): Part => ({ shape: "iwan", from: a, to: b, y0: PLINTH + k * 11.8, y1: PLINTH + (k + 1) * 11.8, w, spring: 5.4, rise: 3.6, sill: k ? 0.9 : 0, depth: 2.6, skin: MARBLE, inner: NICHE, border: INLAY, door: DARK }));
    return [
      // The great arch, standing forward of the wall and well above it.
      { shape: "iwan", from: t(-GATE, HALF + 1.1), to: t(GATE, HALF + 1.1), y0: PLINTH, y1: 35.4, w: 13, spring: 13.6, rise: 8.4, depth: 7, skin: MARBLE, inner: NICHE, border: INLAY, door: DARK },
      { shape: "prism", ring: [t(-GATE, HALF - 1.6), t(GATE, HALF - 1.6), t(GATE, HALF + 1.05), t(-GATE, HALF + 1.05)], y0: 29.2, y1: 35.4, side: MARBLE, solid: false, bands: [{ y: 34.8, h: 0.6, out: 0.22, skin: SMOOTH }] },
      ...([-1, 1] as const).map((s): Part => ({ shape: "prism", ring: [t(s * GATE, HALF - 0.4), t(s * (GATE - 0.3), HALF - 0.4), t(s * (GATE - 0.3), HALF + 1.05), t(s * GATE, HALF + 1.05)], y0: PLINTH, y1: 35.4, side: MARBLE, solid: false })),
      ...twin(t(-CUT, HALF), t(-GATE, HALF), 6),
      ...twin(t(GATE, HALF), t(CUT, HALF), 6),
      ...twin(t(CUT, HALF), t(HALF, CUT), 5.8),
      ...pinnacle(t(-GATE, HALF + 1.1), PLINTH, 35.6, 0.5, SMOOTH),
      ...pinnacle(t(GATE, HALF + 1.1), PLINTH, 35.6, 0.5, SMOOTH),
      ...pinnacle(t(-CUT, HALF), PLINTH, 31, 0.42, SMOOTH),
      ...pinnacle(t(CUT, HALF), PLINTH, 31, 0.42, SMOOTH),
      ...kiosk(t(17.4, 17.4), 4.5, 30, 6.2, SMOOTH),
    ];
  }),
  // Roof and parapet.
  { shape: "prism", ring: [[-CUT, HALF], [CUT, HALF], [HALF, CUT], [HALF, -CUT], [CUT, -HALF], [-CUT, -HALF], [-HALF, -CUT], [-HALF, CUT]], y0: ROOF, y1: 31, side: MARBLE, solid: false, bands: [{ y: 30.5, h: 0.5, out: 0.25, skin: SMOOTH }] },
  // The great dome: a drum with an inlaid belt, the swelling, the inverted lotus and the gilded finial.
  { shape: "turned", at: [0, 0], skin: MARBLE, sides: 72, profile: [[13.5, 30.6], [13.5, 38.6], [14.1, 39], [14.1, 39.8], [13.5, 40.2], [13.5, 41]] },
  { shape: "turned", at: [0, 0], skin: { color: INLAY, finish: "plain" }, sides: 72, profile: [[13.56, 37.2], [13.56, 37.9]] },
  { shape: "turned", at: [0, 0], skin: SMOOTH, sides: 80, profile: onion(13.6, 41, 23.4) },
  lotus([0, 0], 3.1, 62.6, 3),
  finial([0, 0], 65, 8.6),
];

const minaret = (at: XZ): Part[] => {
  const ry = (t: number) => 2.85 - 0.95 * t;
  const top = PLINTH + 34;
  const ringAt = (y: number, r: number): Part => ({ shape: "turned", at, sides: 28, skin: SMOOTH, profile: [[r, y - 1.5], [r * 1.12, y - 0.9], [r * 1.5, y - 0.1], [r * 1.5, y + 0.9], [r * 1.42, y + 0.9], [r * 1.42, y + 0.05], [r, y + 0.05]] });
  return [
    { shape: "turned", at, sides: 28, skin: MARBLE, solid: 3.1, profile: [[3.5, PLINTH - 0.2], [3.5, PLINTH + 1], [2.9, PLINTH + 1.3], [ry(0.33), PLINTH + 11.4], [ry(0.66), PLINTH + 22.6], [ry(1), top]] },
    ...[11.4, 22.6, 34].map((h, i) => ringAt(PLINTH + h, ry((i + 1) / 3))),
    ...kiosk(at, 1.75, top + 0.05, 3.6, SMOOTH),
  ];
};

const EDGE = 47.6;
const plinth: Part[] = [
  { shape: "terrace", from: [-EDGE, -EDGE], to: [EDGE, EDGE], y0: -1, y1: PLINTH, side: MARBLE, top: { color: "#EEF0F2", finish: "paving" } },
  ...([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sx, sz]): Part[] => [
    { shape: "prism", ring: Array.from({ length: 8 }, (_, i) => [sx * EDGE + Math.cos(((i + 0.5) / 8) * Math.PI * 2) * 5.2, sz * EDGE + Math.sin(((i + 0.5) / 8) * Math.PI * 2) * 5.2] as XZ), y0: -1, y1: PLINTH + 0.14, side: MARBLE, bands: [{ y: PLINTH - 0.5, h: 0.5, out: 0.15, skin: SMOOTH }] },
    ...minaret([sx * EDGE, sz * EDGE]),
  ]),
  ...[0, 1, 2, 3].flatMap((q): Part[] => (q === 0 ? ([[-42, -16.5], [16.5, 42]] as const) : ([[-42, 42]] as const)).map(([a, b]): Part => ({ shape: "bays", from: turn([a, EDGE], q), to: turn([b, EDGE], q), count: Math.round((b - a) / 4.2), y0: 0.7, h: 4.4, w: 2.7, arch: true, glass: "#DFE0E3", frame: SMOOTH, depth: 0.22 }))),
  // Two flights rise toward each other in the middle of the garden side.
  { shape: "terrace", from: [-3.4, EDGE - 0.2], to: [3.4, EDGE + 3.4], y0: -1, y1: PLINTH, side: MARBLE, top: { color: "#EEF0F2", finish: "paving" } },
  ...([-1, 1] as const).map((s): Part => ({ shape: "flight", foot: [s * 15.4, EDGE + 1.65], head: [s * 3.3, EDGE + 1.65], half: 1.65, y0: 0.4, y1: PLINTH, steps: 24, skin: SMOOTH })),
];

/** The mosque and its mirror image, red sandstone under three white domes, each facing the tomb. */
const hall = (s: 1 | -1): Part[] => {
  const x = s * 139;
  const face = x - s * 11.6;
  const w = (z: number): XZ => [face, z];
  // Walls are read left to right from in front, so the two halls run opposite ways.
  const run = (a: number, b: number): [XZ, XZ] => (s > 0 ? [w(a), w(b)] : [w(b), w(a)]);
  const iwan = (a: number, b: number, top: number, open: number, spring: number, rise: number, depth: number, out = 0): Part => {
    const [f, t] = run(a, b);
    return { shape: "iwan", from: [f[0] - s * out, f[1]], to: [t[0] - s * out, t[1]], y0: 0.4, y1: top, w: open, spring, rise, depth, skin: RED, inner: REDNICHE, border: "#F1E8DA", door: "#6B3B30" };
  };
  return [
    { shape: "prism", ring: [[x - 3, -28], [x + 11.6, -28], [x + 11.6, 28], [x - 3, 28]].map(([a, b]) => [s > 0 ? a : 2 * x - a, b] as XZ), y0: -1, y1: 17.2, side: RED, solid: false, bands: [{ y: 16.4, h: 0.8, out: 0.3, skin: MARBLE }] },
    { shape: "prism", ring: [[x - 11.5, -28], [x + 11.6, -28], [x + 11.6, 28], [x - 11.5, 28]].map(([a, b]) => [s > 0 ? a : 2 * x - a, b] as XZ), y0: 16.6, y1: 17.3, side: MARBLE, top: RED },
    { shape: "prism", ring: [[x - 11.6, -28], [x + 11.6, -28], [x + 11.6, 28], [x - 11.6, 28]], y0: -3, y1: 0.35, side: RED },
    iwan(-9, 9, 23, 11, 9.6, 6.6, 6.5, 1),
    { shape: "prism", ring: [[face - s * 0.95, -9], [face + s * 1.4, -9], [face + s * 1.4, 9], [face - s * 0.95, 9]], y0: 17, y1: 23, side: RED, solid: false, bands: [{ y: 22.2, h: 0.8, out: 0.25, skin: MARBLE }] },
    ...([-1, 1] as const).map((e): Part => ({ shape: "prism", ring: [[face - s * 0.95, e * 9], [face + s * 1.4, e * 9], [face + s * 1.4, e * 8.6], [face - s * 0.95, e * 8.6]], y0: 0.3, y1: 23, side: RED, solid: false })),
    ...([[-28, -18.5], [-18.5, -9], [9, 18.5], [18.5, 28]] as const).map(([a, b]) => iwan(a, b, 16.8, 5.8, 6.4, 4, 4)),
    ...([[0, 9, 9], [-18.4, 6.6, 3.4], [18.4, 6.6, 3.4]] as const).flatMap(([z, r, drum]): Part[] => [
      { shape: "turned", at: [x + s * 1.5, z], skin: MARBLE, sides: 48, profile: [[r, 17], [r, 17 + drum * 0.55], [r * 1.05, 17 + drum * 0.6]] },
      { shape: "turned", at: [x + s * 1.5, z], skin: SMOOTH, sides: 48, profile: onion(r, 17 + drum * 0.6, r * 1.55) },
      finial([x + s * 1.5, z], 16.7 + drum * 0.6 + r * 1.55, r * 0.42),
    ]),
    ...([[-11.6, -28], [-11.6, 28], [11.6, -28], [11.6, 28]] as const).flatMap(([dx, z]): Part[] => [
      { shape: "turned", at: [x + dx, z], sides: 8, skin: RED, solid: 1.9, profile: [[1.8, -1], [1.8, 18.2], [2.3, 18.6], [2.3, 19]] },
      ...kiosk([x + dx, z], 1.7, 19, 3, SMOOTH),
    ]),
  ];
};

const tower = (at: XZ): Part[] => [
  { shape: "arcade", at, skin: RED, shade: "#8E4A3A", solid: 7.4, storeys: [
    { y0: -2, y1: 7, r: 7.2, core: 5.6, bays: 8, open: 0.55, columns: "none", depth: 1.2, sill: 2.4, cornice: 0.7 },
    { y0: 7, y1: 13.4, r: 6.8, core: 5.2, bays: 8, open: 0.55, columns: "none", depth: 1.2, sill: 0.9, cornice: 0.6 },
  ], crown: 13.4 },
  ...kiosk(at, 4.2, 13.4, 5, SMOOTH),
];

/** The gate on the far side of the garden, facing the tomb and the forecourt alike. */
const G = 371;
const gate: Part[] = [
  { shape: "prism", ring: [[-20, G - 8], [20, G - 8], [20, G + 8], [-20, G + 8]], y0: -1, y1: 22.4, side: RED, bands: [{ y: 21.6, h: 0.8, out: 0.3, skin: MARBLE }] },
  ...([-1, 1] as const).flatMap((s): Part[] => {
    const wall = (a: number, b: number, y1: number, w: number, spring: number, rise: number, depth: number, out: number, y0 = 0.1): Part => ({ shape: "iwan", from: [s * a, G + s * (15 + out)], to: [s * b, G + s * (15 + out)], y0, y1, w, spring, rise, depth, skin: RED, inner: REDNICHE, border: "#F1E8DA", door: "#6B3B30" });
    return [
      wall(-9.6, 9.6, 28.6, 12, 11.6, 7.4, 6.5, 0.9),
      { shape: "prism", ring: [[-9.6, G + s * 12.6], [9.6, G + s * 12.6], [9.6, G + s * 15.85], [-9.6, G + s * 15.85]], y0: 22, y1: 28.6, side: RED, solid: false, bands: [{ y: 27.8, h: 0.8, out: 0.25, skin: MARBLE }] },
      ...[0, 1].flatMap((k) => [wall(-18.6, -9.6, 11.2 * (k + 1), 5.2, 5, 3.4, 2.4, 0, k ? 11.2 : 0.1), wall(9.6, 18.6, 11.2 * (k + 1), 5.2, 5, 3.4, 2.4, 0, k ? 11.2 : 0.1)]),
      ...Array.from({ length: 11 }, (_, i) => kiosk([(i - 5) * 1.62, G + s * 14.4], 0.72, 28.6, 1.5, SMOOTH, 4)).flat(),
    ];
  }),
  { shape: "prism", ring: [[-20, G - 14.9], [20, G - 14.9], [20, G + 14.9], [-20, G + 14.9]], y0: 21.8, y1: 22.5, side: MARBLE, top: RED },
  { shape: "prism", ring: [[-19.9, G - 15], [-8, G - 15], [-8, G + 15], [-19.9, G + 15]].map(([x, z]) => [x * 0.985, z] as XZ), y0: -1, y1: 0.1, side: RED },
  { shape: "prism", ring: [[8, G - 15], [19.9, G - 15], [19.9, G + 15], [8, G + 15]].map(([x, z]) => [x * 0.985, z] as XZ), y0: -1, y1: 0.1, side: RED },
  ...([[-20, -15], [20, -15], [20, 15], [-20, 15]] as const).flatMap(([x, z]): Part[] => [
    { shape: "turned", at: [x, G + z], sides: 8, skin: RED, solid: 2.8, profile: [[2.7, -1], [2.7, 24], [3.2, 24.5], [3.2, 25]] },
    ...kiosk([x, G + z], 2.5, 25, 3.8, SMOOTH),
  ]),
];

const box = (x0: number, z0: number, x1: number, z1: number): XZ[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
/** Both sides of the garden's axis at once. */
const pair = (x0: number, z0: number, x1: number, z1: number) => [box(x0, z0, x1, z1), box(-x1, z0, -x0, z1)];
const KERB: Skin = { color: "#D9C9B2", finish: "ashlar" };
const WALK: Skin = { color: "#C99F86", finish: "paving" };
// Ground beside a river is drawn a hand higher than its level, so paving and water sit clear of that.
const WATER = 0.27;
const walk = (x0: number, z0: number, x1: number, z1: number): Part => ({ shape: "terrace", from: [x0, z0], to: [x1, z1], y0: -1, y1: 0.18, side: KERB, top: WALK });
const cypress = (z0: number, z1: number): Part => ({ shape: "props", kind: "tree_cypress", solid: 0.3, color: "#4F7F45", at: Array.from({ length: Math.round((z1 - z0) / 6.4) + 1 }, (_, i) => [-1, 1].map((s) => [s * 7.7, 0.02, z0 + i * 6.4, 0.86 + ((i * 7 + (s + 1)) % 5) * 0.03, i * 70] as const)).flat() });
const garden: Part[] = [
  { shape: "pool", ring: box(-2.6, 71, 2.6, 185), y: WATER, kerb: 0.12, skin: KERB },
  { shape: "pool", ring: box(-2.6, 227, 2.6, 344), y: WATER, kerb: 0.12, skin: KERB },
  { shape: "pool", ring: box(29, 203.6, 146, 208.4), y: WATER, kerb: 0.12, skin: KERB },
  { shape: "pool", ring: box(-146, 203.6, -29, 208.4), y: WATER, kerb: 0.12, skin: KERB },
  // The raised marble tank where the four canals meet.
  { shape: "terrace", from: [-18.5, 187.5], to: [18.5, 224.5], y0: -1, y1: 0.22, side: MARBLE, top: { color: "#ECEDEE", finish: "paving" } },
  { shape: "pool", ring: box(-7, 199, 7, 213), y: WATER, kerb: 0.12, skin: MARBLE },
  ...[[66, 187.4], [224.6, 350]].flatMap(([a, b]) => [walk(3.1, a, 5.6, b), walk(-5.6, a, -3.1, b), walk(9.8, a, 14.8, b), walk(-14.8, a, -9.8, b)]),
  ...[[18.6, 146], [-146, -18.6]].flatMap(([a, b]) => [walk(a, 198, b, 203), walk(a, 209, b, 214)]),
  walk(-150, 62.2, 150, 66), walk(-150, 350, 150, 354.5),
  cypress(73, 183), cypress(229, 342),
  ...([-1, 1] as const).flatMap((s): Part[] => [
    { shape: "prism", ring: s > 0 ? box(151, 62, 152.6, 372) : box(-152.6, 62, -151, 372), y0: -1, y1: 6.2, side: RED, bands: [{ y: 5.6, h: 0.6, out: 0.2, skin: REDNICHE }] },
    { shape: "prism", ring: s > 0 ? box(22, 370.5, 152, 372) : box(-152, 370.5, -22, 372), y0: -1, y1: 7, side: RED, bands: [{ y: 6.4, h: 0.6, out: 0.2, skin: REDNICHE }] },
  ]),
];

export const record: LandmarkRecord = {
  id: "taj-mahal",
  version: 2,
  family: "complex",
  identity: { wikidata: "Q9141", osm: ["way/375257537", "way/376367510", "way/376367511", "way/59156688", "way/1128521747"] },
  anchor: { lat: 27.1750258, lon: 78.0420893 },
  turnDeg: -0.6,
  radius: 420,
  datum: 165,
  replaces: { ids: [], within: [box(-162, -70, 162, 392)] },
  zones: [
    { ring: box(-154, -66, 154, 392), no: ["paths", "walls", "water"] },
    { ring: box(-154, -66, 154, 66), no: ["plants", "trees"] },
    { ring: box(-16, 60, 16, 392), no: ["plants", "trees"] },
    { ring: box(-150, 184, 150, 228), no: ["plants", "trees"] },
    { ring: box(-46, 60, 46, 356), no: ["trees"] },
  ],
  levels: [{ ring: box(-170, -68, 170, 400), y: 0, ease: 26 }],
  paint: [
    { ring: box(-150, 60, 150, 372), ground: "lawn" },
    { ring: box(-150, 354, 150, 400), ground: "paved" },
    ...pair(60, 66, 63, 350).map((ring) => ({ ring, ground: "paved" as const })),
  ],
  sun: { bearing: 214, altitude: 40 },
  haze: 0.00045,
  parts: [
    // The river terrace carries the tomb, the mosque and its answer. One low step up from the garden.
    { shape: "terrace", from: [-153, -63], to: [153, 62.2], y0: -9, y1: 0.4, side: RED, top: WALK },
    ...plinth,
    ...mausoleum,
    { shape: "turned", at: [0, 0], skin: MARBLE, sides: 8, solid: 29.5, profile: [[0.5, PLINTH + 0.2], [0.5, 29]] },
    ...hall(1), ...hall(-1),
    ...tower([146, 52]), ...tower([-146, 52]), ...tower([146, -52]), ...tower([-146, -52]),
    ...garden,
    ...gate,
  ],
  credits: ["© OpenStreetMap contributors (plans and heights)", "Modelled for Planet Crossing from published dimensions"],
};

import { type ArcadeStorey, type LandmarkRecord, type Part, type Skin, type XZ } from "../kit.ts";

// Frame: x is east, z is south, the anchor is the tower's own centre. Storey heights and every plan come from
// OpenStreetMap; the lean is the 3.97 degrees left after the 2001 stabilisation, toward the south.
const MARBLE: Skin = { color: "#FBF8F0", finish: "marble" };
const WHITE: Skin = { color: "#FCF9F2", finish: "plain" };
const GREY: Skin = { color: "#A9A9A4", finish: "plain" };
const LEAD: Skin = { color: "#A7ACA8", finish: "metal" };
const SHADE = "#DCD6CA";
const PANEL = "#E3DDD0";

const loggia = (y0: number, y1: number): ArcadeStorey => ({ y0, y1, r: 7.7, core: 6.3, bays: 30, open: 0.8, columns: "free", columnR: 0.19, depth: 0.5, cornice: 0.5 });
const FLOORS = [13, 19, 25, 31, 36.4, 42, 47.9];

/** The map's cathedral coordinates are measured from the destination's locator, 14.8 m west of the tower. */
const c = (x: number, z: number): XZ => [x - 14.8, z - 0.5];
const box = (x0: number, z0: number, x1: number, z1: number): XZ[] => [c(x0, z0), c(x1, z0), c(x1, z1), c(x0, z1)];
const stripes = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) }, (_, i) => ({ y: from + i * step, h: 0.34, out: 0.035, skin: GREY }));
const blind = (a: XZ, b: XZ, count: number, y0: number, h: number, w: number): Part => ({ shape: "bays", from: a, to: b, count, y0, h, w, arch: true, glass: PANEL, frame: WHITE, depth: 0.28 });
const lights = (a: XZ, b: XZ, count: number, y0: number, h: number, w: number): Part => ({ shape: "bays", from: a, to: b, count, y0, h, w, arch: true, glass: "#4A4E54", frame: WHITE, depth: 0.16 });

const apse = (at: XZ, r: number): Part[] => [
  { shape: "arcade", at, skin: MARBLE, shade: SHADE, solid: r + 0.2, storeys: [
    { y0: -0.4, y1: 8.6, r, core: r - 0.3, bays: 14, open: 0.72, columns: "engaged", columnR: 0.24, depth: 0.3, cornice: 0.5 },
    { y0: 8.6, y1: 13, r: r - 0.1, core: r - 1, bays: 24, open: 0.76, columns: "free", columnR: 0.13, depth: 0.35, cornice: 0.4 },
  ] },
  { shape: "turned", at, skin: LEAD, sides: 40, profile: [[r + 0.3, 13], [r * 0.8, 14.8], [r * 0.42, 16.1], [0.01, 16.6]] },
];

const cathedral: Part[] = [
  // Aisles, then the taller nave and transept rising through them.
  { shape: "prism", ring: box(-108, -48.8, -19.4, -12.6), y0: -0.4, y1: 13.2, side: MARBLE, bands: [...stripes(1.4, 12.2, 1.55), { y: 12.7, h: 0.5, out: 0.3 }] },
  { shape: "gable", from: c(-107.6, -30.7), to: c(-19.8, -30.7), half: 18.1, y0: 13.2, rise: 6, skin: LEAD, end: MARBLE },
  { shape: "prism", ring: box(-107.8, -37.7, -19.4, -23.7), y0: 13, y1: 27.4, side: MARBLE, solid: false, bands: [...stripes(20.4, 26.4, 1.5), { y: 26.9, h: 0.5, out: 0.3 }] },
  { shape: "gable", from: c(-108, -30.7), to: c(-19.4, -30.7), half: 7, y0: 27.4, rise: 5, skin: LEAD, end: MARBLE },
  { shape: "prism", ring: box(-55, -63, -30.2, 1.6), y0: -0.4, y1: 13.2, side: MARBLE, bands: [...stripes(1.4, 12.2, 1.55), { y: 12.7, h: 0.5, out: 0.3 }] },
  { shape: "gable", from: c(-42.6, -63), to: c(-42.6, 1.6), half: 12.4, y0: 13.2, rise: 5.4, skin: LEAD, end: MARBLE },
  { shape: "prism", ring: box(-48.6, -62.8, -36.6, 1.4), y0: 13, y1: 24.6, side: MARBLE, solid: false, bands: [...stripes(19.4, 23.6, 1.4), { y: 24.1, h: 0.5, out: 0.3 }] },
  { shape: "gable", from: c(-42.6, -63), to: c(-42.6, 1.6), half: 6, y0: 24.6, rise: 4.4, skin: LEAD, end: MARBLE },
  blind(c(-107.4, -12.6), c(-55.4, -12.6), 14, 0.4, 10.6, 2.7),
  blind(c(-29.8, -12.6), c(-19.8, -12.6), 3, 0.4, 10.6, 2.6),
  blind(c(-54.6, 1.6), c(-49.4, 1.6), 1, 0.4, 10.6, 2.9),
  blind(c(-35.8, 1.6), c(-30.6, 1.6), 1, 0.4, 10.6, 2.9),
  blind(c(-30.2, 1.2), c(-30.2, -12.2), 4, 0.4, 10.6, 2.6),
  blind(c(-55, -12.4), c(-55, 1.2), 4, 0.4, 10.6, 2.6),
  blind(c(-19.4, -13), c(-19.4, -21.8), 3, 0.4, 10.6, 2.2),
  blind(c(-19.4, -39.2), c(-19.4, -48.4), 3, 0.4, 10.6, 2.2),
  lights(c(-107, -23.7), c(-49.4, -23.7), 18, 21.6, 3.6, 1.05),
  lights(c(-36.6, 1), c(-36.6, -23), 8, 20, 3, 0.95),
  lights(c(-48.6, -23), c(-48.6, 1), 8, 20, 3, 0.95),
  ...apse(c(-18.6, -30.5), 8.3),
  ...apse(c(-42.6, 1.4), 5.4),
  ...apse(c(-42.6, -62.8), 5.4),
  // The oval dome over the crossing, wearing its little Gothic crown.
  { shape: "arcade", at: c(-42.6, -30.7), squash: 1.18, skin: MARBLE, shade: SHADE, solid: 1, storeys: [
    { y0: 26, y1: 32, r: 8.1, bays: 16, open: 0.3, core: 7.7, columns: "none", depth: 0.4, sill: 2, cornice: 0.5 },
    { y0: 32, y1: 35.6, r: 8.3, core: 7.4, bays: 32, open: 0.7, columns: "free", columnR: 0.11, depth: 0.3, cornice: 0.35 },
  ] },
  { shape: "turned", at: c(-42.6, -30.7), skin: LEAD, sides: 48, ribs: 16, ribColor: "#C9CCC6", profile: [[8.2, 35.6], [8, 37.8], [7.2, 40.6], [5.8, 43.3], [3.9, 45.4], [1.6, 46.8], [0.9, 47], [0.9, 48.8], [1.1, 48.9], [0.01, 51.6]] },
  // West front: seven blind arches below, four open galleries stepping in with the roof.
  blind(c(-108, -48.6), c(-108, -12.8), 7, 0.2, 11.6, 3.6),
  ...([[-48.4, -13, 20, 13.2], [-44, -17.4, 16, 17.2], [-37.4, -24, 8, 21.2], [-36.4, -25, 7, 25.6]] as const).flatMap(([z0, z1, n, y]): Part[] => [
    { shape: "prism", ring: box(-108.2, z0, -106.6, z1), y0: y - 0.2, y1: y + 4, side: { color: SHADE, finish: "marble" }, solid: false },
    { shape: "colonnade", from: c(-109, z0 + 0.3), to: c(-109, z1 - 0.3), count: n, y0: y, y1: y + 3.1, r: 0.16, order: "plain", skin: WHITE, beam: { h: 0.9, d: 1.5 } },
  ]),
];

const BAPTISTERY: XZ = [-196.3, -29.1];
const baptistery: Part[] = [
  { shape: "arcade", at: BAPTISTERY, skin: MARBLE, shade: SHADE, solid: 18, storeys: [
    { y0: -0.4, y1: 13.4, r: 17.2, core: 16.8, bays: 20, open: 0.76, columns: "engaged", columnR: 0.42, depth: 0.4, cornice: 0.6 },
    { y0: 13.4, y1: 20.7, r: 17, core: 15.4, bays: 60, open: 0.76, columns: "free", columnR: 0.17, depth: 0.4, cornice: 0.5 },
    { y0: 20.7, y1: 32, r: 15.3, core: 14.9, bays: 20, open: 0.42, columns: "engaged", columnR: 0.24, depth: 0.4, sill: 1.4, cornice: 0.6 },
  ] },
  { shape: "turned", at: BAPTISTERY, skin: LEAD, sides: 48, ribs: 12, ribColor: "#D8D6CC", profile: [[15.4, 32], [14.7, 35.4], [12.9, 39.4], [10, 43.4], [6.6, 47], [4.4, 49.6], [3.8, 50], [3.5, 51.8], [2.2, 53.6], [0.01, 55]] },
];

const ringOf = (r: number, n: number): XZ[] => Array.from({ length: n + 1 }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r] as XZ);

export const record: LandmarkRecord = {
  id: "campo-dei-miracoli",
  version: 1,
  family: "single",
  identity: { wikidata: "Q39054", osm: ["relation/12982355", "way/22945163"] },
  anchor: { lat: 43.7230055, lon: 10.3966338 },
  turnDeg: 0,
  radius: 250,
  datum: 7.6,
  replaces: { ids: [], within: [ringOf(9.5, 20), [...box(-110, -50.5, -18, -11), ...[]], box(-57, -70, -28, 8), box(-21, -41, -6, -20), ringOf(20, 20).map(([x, z]) => [x + BAPTISTERY[0], z + BAPTISTERY[1]] as XZ)] },
  zones: [{ ring: [[-262, -76], [72, -76], [72, 72], [-262, 40]], no: ["trees", "walls"] }, { ring: ringOf(13.5, 20), no: ["plants", "paths"] }, { ring: [[-140, -10], [78, -26], [78, 22], [-140, 60]], no: ["plants"] }],
  levels: [{ ring: [[-262, -78], [66, -78], [66, 66], [-262, 66]], y: 0, ease: 36 }],
  paint: [],
  sun: { bearing: 216, altitude: 46 },
  parts: [
    // The whole stack leans as one body on a base that stays in the ground. Nothing else on the square tilts.
    {
      shape: "arcade", at: [0, 0], skin: MARBLE, column: WHITE, shade: SHADE, solid: 8.3, crown: 48.05, lean: { deg: 3.97, toward: [0.06, 1], pivotY: -1 },
      storeys: [{ y0: -1.6, y1: FLOORS[0], r: 7.75, core: 7.4, bays: 15, open: 0.76, columns: "engaged", columnR: 0.4, depth: 0.35, cornice: 0.65 }, ...FLOORS.slice(1).map((y, i) => loggia(FLOORS[i], y))],
    },
    { shape: "arcade", at: [0, 0], skin: MARBLE, column: WHITE, shade: SHADE, solid: 1, crown: 55.4, lean: { deg: 3.97, toward: [0.06, 1], pivotY: -1 }, storeys: [{ y0: 47.9, y1: 55.8, r: 6.15, bays: 12, open: 0.54, columns: "engaged", columnR: 0.2, depth: 0.85, sill: 0.5, cornice: 0.6 }] },
    // The sunken walk around the base, with its railing.
    { shape: "turned", at: [0, 0], skin: { color: "#E3DACA", finish: "plain" }, sides: 60, profile: [[12.6, -0.1], [12.6, 0.3], [12.2, 0.3], [12.2, 0.06], [7.6, 0.06]] },
    { shape: "guard", line: ringOf(12.4, 28), y: Array(29).fill(0.28), h: 0.95, style: "rail", skin: { color: "#6E6A62", finish: "plain" }, every: 1.6 },
    ...cathedral,
    ...baptistery,
  ],
  credits: ["© OpenStreetMap contributors (plans, storey heights)", "Modelled for Planet Crossing"],
};

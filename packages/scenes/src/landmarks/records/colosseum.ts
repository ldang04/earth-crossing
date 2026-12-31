import { oval } from "../ovals.ts";
import type { LandmarkRecord, OvalStorey, Part, Skin, XYZ, XZ } from "../types.ts";

// Frame: the anchor is the middle of the arena. z runs along the long axis toward the west gate and the Forum, x toward the
// Caelian hill, so the outer wall still stands on the -x side. Centre, bearing, the two ends of the surviving wall and the
// arena come from OpenStreetMap; its outer outline was traced round the top of a leaning aerial view, so the size of the
// oval and every height are the published ones: 188 by 156 m, 48.5 m high, 80 arches of 4.2 m to a storey.
const BAYS = 80;
const TRAVERTINE: Skin = { color: "#EBD9B6", finish: "ashlar" };
const TRIM: Skin = { color: "#F3E5C8", finish: "plain" };
const TORN: Skin = { color: "#D3B88C", finish: "rubble" };
const BRICK: Skin = { color: "#C79C78", finish: "brick" };
const PALE_BRICK: Skin = { color: "#D6B48E", finish: "brick" };
const TUFA: Skin = { color: "#D9BF94", finish: "rubble" };
const DUSK: Skin = { color: "#7A6048", finish: "plain" };
const EARTH: Skin = { color: "#DCC6A0", finish: "plain" };
const PAVING: Skin = { color: "#D9CDB8", finish: "paving" };
const IRON: Skin = { color: "#6B665E", finish: "plain" };
const MARBLE: Skin = { color: "#F2E9D8", finish: "ashlar" };
const HOLE = "#A88C66";

const OUTER = [78, 94] as const;
const SECOND = [69.5, 85.5] as const;
const SEATS = [67.3, 83.3] as const;
const ARENA = [24, 41.5] as const;
const PIT = [20.6, 38.1] as const;
const ring = (rx: number, rz: number, n = 48): XZ[] => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * rx, Math.sin((i / n) * Math.PI * 2) * rz] as XZ);
const box = (x0: number, z0: number, x1: number, z1: number): XZ[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

const FLOORS = [0, 11.1, 22.95, 34.6, 48.5];
const arches = (order: "tuscan" | "ionic" | "corinthian", level: number, holes: number): OvalStorey => ({
  y0: FLOORS[level], y1: FLOORS[level + 1], open: { w: 4.2, spring: level === 0 ? 5.5 : 5.7, sill: level === 0 ? 0 : 1.15, trim: 0.5 },
  order: { style: order, r: 0.52, plinth: level === 0 ? 0.7 : 1.5 }, cornice: 1.9, lip: 0.7, holes: { count: holes, color: HOLE },
});
const attic: OvalStorey = {
  y0: FLOORS[3], y1: FLOORS[4], open: { w: 1.5, spring: 6.5, sill: 4.3, square: true, every: 2 }, back: { depth: 1.5, skin: DUSK },
  order: { style: "pilaster", r: 0.6, plinth: 1.7 }, cornice: 1.7, lip: 0.85, brackets: { y: 9.3, count: 3, size: 0.75 }, holes: { count: 16, color: HOLE },
};
const plain = (level: number, w: number, fill: Skin): OvalStorey => ({ y0: FLOORS[level], y1: FLOORS[level + 1], open: { w, spring: level === 0 ? 5.5 : 5.7, sill: level === 0 ? 0 : 1.15, trim: 0.35 }, back: { depth: level === 0 ? 1.6 : 1.2, skin: fill }, cornice: 0.7, lip: 0.25 });

const outerWall: Part[] = [
  { shape: "ovalwall", at: [0, 0], r: OUTER, bays: BAYS, from: 25, to: 55, thick: 2.7, skin: TRAVERTINE, trim: TRIM, broken: TORN, passage: { w: 5.8, floors: 2 }, storeys: [arches("tuscan", 0, 14), arches("ionic", 1, 12), arches("corinthian", 2, 12), attic] },
  // Valadier's buttress of 1826 repeats the arches in brick; the eastern one of 1807 is a plain wedge with its arches walled up.
  { shape: "ovalwall", at: [0, 0], r: OUTER, bays: BAYS, from: 22, to: 24, thick: 2.7, skin: BRICK, trim: PALE_BRICK, broken: PALE_BRICK, cut: [[21.5, 12.6], [22.2, 13.4], [23.1, 25.5], [24.5, 46.6]], ends: 8.4, storeys: [plain(0, 4.2, DUSK), plain(1, 4.2, DUSK), plain(2, 4.2, DUSK), { y0: FLOORS[3], y1: FLOORS[4] }] },
  { shape: "ovalwall", at: [0, 0], r: OUTER, bays: BAYS, from: 56, to: 58, thick: 2.7, skin: BRICK, trim: PALE_BRICK, broken: PALE_BRICK, cut: [[55.5, 47.4], [58.5, 9]], ends: 8.4, storeys: [plain(0, 4.2, BRICK), plain(1, 4.2, BRICK), plain(2, 4.2, BRICK), { y0: FLOORS[3], y1: FLOORS[4] }] },
];

/** The next wall in, which is the face of the building wherever the outer one has gone. */
const secondWall: Part[] = [
  {
    shape: "ovalwall", at: [0, 0], r: SECOND, bays: BAYS, from: 0, to: BAYS - 1, thick: 2.2, skin: TRAVERTINE, trim: TRIM, broken: TORN, doors: [20, 60], ragged: 2.2,
    cut: [[-0.5, 26.4], [3, 25.2], [7, 27.6], [10, 24.6], [13, 28.4], [16, 30.2], [19, 31.6], [21.5, 34], [24, 33.4], [32, 31], [40, 30], [50, 31.4], [57, 33.6], [60, 31], [64, 29.2], [68, 25.4], [72, 27.8], [76, 24.8], [79.5, 26.4]],
    storeys: [
      { ...arches("tuscan", 0, 8), order: { style: "pilaster", r: 0.62, plinth: 0.7 }, cornice: 1.3, lip: 0.45, back: { depth: 2.1, skin: DUSK } },
      { ...arches("ionic", 1, 8), order: { style: "pilaster", r: 0.62, plinth: 1.2 }, cornice: 1.3, lip: 0.45, back: { depth: 2.1, skin: DUSK } },
      { y0: FLOORS[2], y1: 35.5, open: { w: 1.7, spring: 4.6, sill: 2.1, square: true }, holes: { count: 6, color: HOLE } },
    ],
  },
];

/** Two shallow steps all round, left out where the gates are. */
const steps: Part[] = ([[79.3, 95.3, 22, 58, 1.3], [70.7, 86.7, 61, 99, 1.2], [70.7, 86.7, 21, 21, 1.2], [70.7, 86.7, 59, 59, 1.2]] as const).flatMap(([x, z, from, to, thick]) => [0, 0.6].map((out, i): Part => ({
  shape: "ovalwall", at: [0, 0], r: [x + out, z + out], bays: BAYS, from, to, thick: thick + out, solid: false, skin: TRAVERTINE, broken: TRIM, storeys: [{ y0: -0.6, y1: 0.36 - i * 0.18 }],
})));

const between = (t: number) => [ARENA[0] + (SEATS[0] - ARENA[0]) * t, ARENA[1] + (SEATS[1] - ARENA[1]) * t] as const;
const GAPS = [19, 20, 21, 59, 60, 61];
const vaults = (t: number, y0: number, y1: number, w: number, spring: number): Part[] => ([[22, 58], [62, 98]] as const).map(([from, to]) => ({
  shape: "ovalwall", at: [0, 0], r: [between(t)[0] - 0.08, between(t)[1] - 0.08], bays: BAYS, from, to, thick: 0.6, inward: true, solid: false, skin: PALE_BRICK, broken: TORN, storeys: [{ y0, y1, open: { w, spring, trim: 0.25 }, back: { depth: 1.6, skin: DUSK } }],
}));
const seating: Part[] = [
  {
    shape: "bowl", at: [0, 0], inner: ARENA, outer: SEATS, bays: BAYS, foot: -1, skin: TUFA, wall: PALE_BRICK, rough: 1.1, gaps: GAPS,
    rows: [[0, -0.8], [0, 3.5], [0.1, 3.7], [0.42, 6.6], [0.42, 13.2], [0.66, 14], [0.66, 19.8], [1, 22]],
    fins: [{ from: [0.1, 4.4], to: [0.42, 12.8], foot: 3, thick: 0.9, rough: 3.4, skin: BRICK }, { from: [0.5, 13.6], to: [0.66, 19.2], foot: 13, thick: 0.8, every: 2, rough: 3, skin: BRICK }],
  },
  ...vaults(0.42, 6.4, 13.6, 1.9, 3.4),
  ...vaults(0.66, 13.8, 20.2, 2, 3),
];

/** Straight passages through the bowl at both ends of the long axis, open to the sky like the real ones. */
const HALF = 2.7;
const gates: Part[] = [1, -1].flatMap((end): Part[] => {
  const o = oval([0, 0], SEATS[0], SEATS[1], BAYS);
  const a = o.angle(21.5);
  const edge = (t: number): XZ => [Math.abs(Math.cos(a)) * between(t)[0], Math.sin(a) * between(t)[1]];
  const near = (t: number) => between(t)[1];
  return [
    ...([[0, 0.1, 3.6], [0.1, 0.42, 7.4], [0.42, 0.66, 13.8], [0.66, 1, 21.6]] as const).flatMap(([t0, t1, y]) => [1, -1].map((s): Part => ({
      shape: "prism", y0: -1, y1: y, side: PALE_BRICK, top: TUFA, ring: [[HALF * s, near(t0) * end], [edge(t0)[0] * s, edge(t0)[1] * end], [edge(t1)[0] * s, edge(t1)[1] * end], [HALF * s, near(t1) * end]],
    }))),
    { shape: "path", line: [[0, 0.05, 97 * end], [0, 0.05, 40.5 * end]], half: HALF + 0.05, skin: PAVING },
  ];
});

const loop = (rx: number, rz: number, y: number, n = 28): XYZ[] => [...ring(rx, rz, n), ring(rx, rz, n)[0]].map(([x, z]) => [x, y, z] as XYZ);
const STAGE = -20;
const stage = ring(PIT[0] + 0.6, PIT[1] + 0.6, 72).filter(([, z]) => z < STAGE);
const across = (z: number, rx: number = PIT[0], rz: number = PIT[1]) => rx * Math.sqrt(Math.max(0, 1 - (z / rz) ** 2));
const pitEdge = Array.from({ length: 41 }, (_, i): XZ => { const a = -0.56 + (i / 40) * (Math.PI + 1.12); return [Math.cos(a) * (PIT[0] + 0.25), Math.sin(a) * (PIT[1] + 0.25)]; });
/** The tunnels and lift shafts beneath the floor, uncovered except for the rebuilt piece of stage at the east end. */
const beneath = (x: number, from: number, y1: number, skin: Skin, thick = 0.9): Part => ({ shape: "guard", style: "wall", skin, thick, h: y1 + 6.4, line: [[x, from], [x, across(Math.abs(x), PIT[1] - 3.4, PIT[0] - 2.2)]], y: [-6.4, -6.4] });
const curved = (rx: number, rz: number, y1: number): Part => ({ shape: "guard", style: "wall", skin: TUFA, thick: 0.9, h: y1 + 6.4, line: Array.from({ length: 29 }, (_, i): XZ => { const a = -0.5 + (i / 28) * (Math.PI + 1); return [Math.cos(a) * rx, Math.sin(a) * rz]; }).filter(([, z]) => z > STAGE + 0.6), y: Array(29).fill(-6.4) });
const arena: Part[] = [
  { shape: "ovalwall", at: [0, 0], r: PIT, bays: 36, from: 0, to: 35, thick: 1, inward: true, solid: false, skin: PALE_BRICK, broken: TRAVERTINE, storeys: [{ y0: -7, y1: 0, open: { w: 2.2, spring: 3.8, trim: 0.25 }, back: { depth: 1.2, skin: DUSK } }] },
  { shape: "path", line: loop(22.4, 39.9, 0.06), half: 1.75, skin: EARTH },
  { shape: "prism", ring: ring(PIT[0], PIT[1]), y0: -7, y1: -6.3, side: EARTH, top: EARTH, solid: false },
  { shape: "prism", ring: stage, y0: -0.5, y1: 0.08, side: { color: "#A9845C", finish: "plain" }, top: EARTH, solid: false },
  // Each strip is as wide as the stage at its wider end, so there is floor wherever floor is drawn.
  ...Array.from({ length: 18 }, (_, i): Part => ({ shape: "deck", from: [0, STAGE - i], to: [0, STAGE - i - 1], half: across(STAGE - i) + 1, y0: 0.08, y1: 0.08 })),
  { shape: "guard", line: [[across(STAGE) + 0.2, STAGE - 0.15], ...pitEdge.filter(([, z]) => z > STAGE), [-across(STAGE) - 0.2, STAGE - 0.15]], y: Array(43).fill(0.06), h: 1.05, style: "rail", skin: IRON, every: 2 },
  { shape: "guard", line: [[-across(STAGE) - 0.2, STAGE - 0.15], [across(STAGE) + 0.2, STAGE - 0.15]], y: [0.08, 0.08], h: 1.05, style: "rail", skin: IRON, every: 2 },
  ...[-2.1, 2.1].map((x) => beneath(x, STAGE + 0.6, -0.9, BRICK)),
  ...[-5.2, 5.2].map((x) => beneath(x, STAGE + 0.6, -1.2, TUFA)),
  ...[-7.6, 7.6].map((x) => beneath(x, STAGE + 0.6, -0.7, BRICK)),
  ...[-10.6, 10.6].map((x) => beneath(x, STAGE + 0.6, -1.4, TUFA)),
  curved(PIT[0] - 3, PIT[1] - 3.4, -1), curved(PIT[0] - 6, PIT[1] - 7, -1.3),
];

/** Footings of the Roman street and the great fountain, knee-high beside the approach. */
const footings: Part[] = [
  ...([[[16.7, 129.3], [19.2, 119.6], [22, 119.8], [24, 127.2]], [[24, 127.2], [31, 117.8], [35, 120.3], [42, 120.5]], [[42, 120.5], [36.5, 133.8], [16.7, 129.3]]] as XZ[][]).map((line, i): Part => ({ shape: "guard", style: "wall", skin: i === 1 ? BRICK : TUFA, thick: 0.9, h: 0.75, line, y: line.map(() => 0.1) })),
  ...[33.2, 37.6, 42.2, 46.8, 53, 58, 63, 67.8, 72.7].flatMap((x, i): Part[] => [
    { shape: "prism", ring: box(x - 1.2, 108.6, x + 1.2, 110.4), y0: -0.4, y1: 0.9 + ((i * 5) % 4) * 0.12, side: TUFA, top: TORN },
    { shape: "prism", ring: box(x - 0.45, i < 4 ? 105.4 : 101.4, x + 0.45, 108.6), y0: -0.4, y1: 0.55 + ((i * 3) % 4) * 0.1, side: BRICK, top: TORN },
  ]),
];

/** The Arch of Constantine: three openings, eight free columns and a tall inscribed attic. */
const AX = 91.2;
const [AZ, AL] = [100.8, 25.7];
const triumph: Part[] = [
  { shape: "gateway", from: [AX, AZ], to: [AX, AZ + AL], y0: -0.4, y1: 13.2, thick: 6.6, skin: MARBLE, inner: MARBLE, openings: [{ at: 5, w: 3.36, spring: 6.1 }, { at: AL / 2, w: 6.5, spring: 8.6 }, { at: AL - 5, w: 3.36, spring: 6.1 }] },
  { shape: "prism", ring: box(AX - 3.5, AZ - 0.2, AX + 3.5, AZ + AL + 0.2), y0: 13.2, y1: 14.9, side: MARBLE, solid: false, bands: [{ y: 14.3, h: 0.6, out: 0.7, skin: TRIM }, { y: 13.2, h: 0.35, out: 0.15, skin: TRIM }] },
  { shape: "prism", ring: box(AX - 3.1, AZ + 0.2, AX + 3.1, AZ + AL - 0.2), y0: 14.9, y1: 21, side: MARBLE, solid: false, bands: [{ y: 14.9, h: 0.6, out: 0.3, skin: TRIM }, { y: 20.2, h: 0.8, out: 0.5, skin: TRIM }] },
  ...[-1, 1].flatMap((s): Part[] => [
    { shape: "bays", from: s < 0 ? [AX - 3.1, AZ + 8.4] : [AX + 3.1, AZ + AL - 8.4], to: s < 0 ? [AX - 3.1, AZ + AL - 8.4] : [AX + 3.1, AZ + 8.4], count: 1, y0: 16.1, h: 3.4, w: 8, glass: "#D9CBB0", frame: TRIM, depth: 0.16 },
    ...[1.1, AL - 7.7].map((z): Part => ({ shape: "bays", from: s < 0 ? [AX - 3.1, AZ + z] : [AX + 3.1, AZ + z + 6.6], to: s < 0 ? [AX - 3.1, AZ + z + 6.6] : [AX + 3.1, AZ + z], count: 2, y0: 16.1, h: 3.4, w: 2.3, glass: "#CDBB9A", frame: TRIM, depth: 0.2 })),
    ...[1.3, 8.3, AL - 8.3, AL - 1.3].flatMap((z): Part[] => {
      const x = AX + s * 4.35;
      return [
        { shape: "prism", ring: box(x - 0.85, AZ + z - 0.85, x + 0.85, AZ + z + 0.85), y0: -0.4, y1: 3, side: MARBLE, bands: [{ y: 0, h: 0.4, out: 0.14, skin: TRIM }, { y: 2.6, h: 0.4, out: 0.16, skin: TRIM }] },
        { shape: "colonnade", from: [x, AZ + z], to: [x, AZ + z + 0.01], count: 1, y0: 3, y1: 13.2, r: 0.46, order: "plain", fluted: true, skin: { color: "#E9D2A0", finish: "marble" } },
        { shape: "prism", ring: box(x - 0.75, AZ + z - 0.75, x + 0.75, AZ + z + 0.75), y0: 13.2, y1: 14.9, side: MARBLE, solid: false, bands: [{ y: 14.3, h: 0.6, out: 0.35, skin: TRIM }] },
        { shape: "turned", at: [x, AZ + z], sides: 14, skin: { color: "#CBB9A2", finish: "plain" }, profile: [[0.6, 14.9], [0.6, 15.5], [0.46, 15.5], [0.4, 16.6], [0.5, 17.5], [0.42, 17.9], [0.14, 18.05], [0.2, 18.3], [0.16, 18.55], [0.01, 18.62]] },
      ];
    }),
  ]),
];

export const colosseum: LandmarkRecord = {
  id: "colosseum-valley",
  version: 2,
  family: "open-structure",
  identity: { wikidata: "Q10285", osm: ["relation/1834818", "way/136190595", "way/23590989", "way/709011412"] },
  anchor: { lat: 41.8902024, lon: 12.4923216 },
  turnDeg: 109.19,
  radius: 230,
  datum: 28,
  replaces: { ids: [], within: [ring(86, 100), box(84, 98, 99, 129), box(-43, 118, -25, 139), box(14, 116, 45, 136), box(30, 98, 78, 113)] },
  zones: [
    { ring: ring(92, 110), no: ["plants", "trees", "paths", "walls"] },
    { ring: [[-64, 84], [82, 84], [82, 215], [-64, 215]], no: ["trees", "walls", "plants"] },
    { ring: box(78, 94, 106, 134), no: ["plants", "trees", "paths", "walls"] },
  ],
  levels: [{ ring: [...ring(94, 112, 40).filter(([x, z]) => !(x > 20 && z > 40)), [96, 40], [104, 92], [104, 134], [20, 134]].sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0])) as XZ[], y: 0, ease: 46 }, { ring: ring(27, 44, 32), y: -7.4, ease: 13 }],
  paint: [{ ring: ring(92, 110), ground: "paved" }, { ring: [[-50, 84], [104, 84], [104, 136], [60, 165], [-50, 165]], ground: "paved" }],
  sun: { bearing: 262, altitude: 38 },
  parts: [
    ...steps,
    ...outerWall, ...secondWall, ...seating, ...gates, ...arena, ...triumph, ...footings,
    { shape: "terrace", from: [-40, 120], to: [-27, 136.5], y0: -1, y1: 1.5, side: TUFA, top: TUFA, walk: false, beds: [{ from: [-38.6, 121.4], to: [-28.4, 135] }] },
  ],
  credits: ["© OpenStreetMap contributors (plan, bearing, surviving extent)", "Modelled for Planet Crossing from published dimensions"],
};

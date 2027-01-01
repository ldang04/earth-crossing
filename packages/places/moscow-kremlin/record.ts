import { type LandmarkRecord, type Part, type Skin, type XYZ, type XZ } from "../kit.ts";

// Frame: the middle of the gate tower, Red Square toward the viewer (+z), the fortress behind (-z). The wall runs right
// to the Senate and St Nicholas towers and bends away left toward the river. Plans and storey heights come from
// OpenStreetMap; the total, the clock and the star from the museum's published figures.
const BRICK: Skin = { color: "#A65846", finish: "brick" };
const DEEP: Skin = { color: "#964C3C", finish: "brick" };
const WHITE: Skin = { color: "#F2EADB", finish: "plain" };
const GREEN: Skin = { color: "#4E7F68", finish: "tile" };
const COPPER: Skin = { color: "#4A7762", finish: "slate" };
const GOLD: Skin = { color: "#D9A93F", finish: "metal" };
const DARK = "#4B3733";
const RUBY = "#C8202B";
const SETTS: Skin = { color: "#8B8782", finish: "setts" };

const box = (x0: number, z0: number, x1: number, z1: number): XZ[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
/** A rectangle round a point, turned with the wall it belongs to. */
const slab = ([x, z]: XZ, w: number, d: number, turn = 0): XZ[] => {
  const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  return ([[-w, -d], [w, -d], [w, d], [-w, d]] as const).map(([a, b]) => [x + a * c - b * s, z + a * s + b * c] as XZ);
};
const ring = ([x, z]: XZ, r: number, sides = 8, turn = 0.5): XZ[] => Array.from({ length: sides }, (_, i) => [x + Math.cos(((i + turn) / sides) * Math.PI * 2) * r, z + Math.sin(((i + turn) / sides) * Math.PI * 2) * r] as XZ);
const mid = (pts: XZ[]): XZ => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

const prism = (outline: XZ[], y0: number, y1: number, side: Skin, more: Partial<Extract<Part, { shape: "prism" }>> = {}): Part => ({ shape: "prism", ring: outline, y0, y1, side, solid: false, ...more });
const belt = (y: number, h: number, out: number, skin = WHITE) => ({ y, h, out, skin });
/** Something repeated on every side of an outline, always facing out. */
const around = (outline: XZ[], make: (from: XZ, to: XZ, length: number) => Part[]): Part[] => {
  const area = outline.reduce((s, a, i) => { const b = outline[(i + 1) % outline.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
  return outline.flatMap((a, i) => {
    const b = outline[(i + 1) % outline.length];
    return area > 0 ? make(b, a, Math.hypot(b[0] - a[0], b[1] - a[1])) : make(a, b, Math.hypot(b[0] - a[0], b[1] - a[1]));
  });
};
const arches = (outline: XZ[], y0: number, h: number, w: number, step: number, glass = DARK, frame = WHITE, depth = 0.14): Part[] =>
  around(outline, (from, to, l) => (l < step * 0.8 ? [] : [{ shape: "bays", from, to, count: Math.max(1, Math.round(l / step)), y0, h, w, arch: true, glass, frame, depth }]));

const pinnacle = (at: XZ, w: number, y0: number, shoulder: number, y1: number, turn = 0): Part[] => [
  prism(slab(at, w, w, turn), y0, shoulder, BRICK, { bands: [belt(shoulder - 0.35, 0.35, 0.14)] }),
  prism(slab(at, w * 0.86, w * 0.86, turn), shoulder, y1, WHITE, { taper: 0.93 }),
  { shape: "turned", at, sides: 8, skin: WHITE, profile: [[0.02, y1 - 0.3], [w * 0.2, y1 - 0.05], [w * 0.22, y1 + 0.12], [0.02, y1 + 0.4]] },
];

/** The gate tower: a great square keep, a lace of white stone, the clock storey, an open belfry and the green tent. */
const KEEP = box(-8.5, -7.8, 8.5, 7.4);
const O: XZ = [0, 0];
const faces: XZ[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const spasskaya: Part[] = [
  prism(KEEP, -6, 28.6, BRICK, { solid: true, bands: [belt(16.6, 0.4, 0.16), belt(24.2, 0.45, 0.2), belt(28, 0.6, 0.55)] }),
  // Flat strips at the corners, and a few small windows in a great deal of brick.
  ...([[-7.9, 7.4], [7.9, 7.4]] as const).map(([x, z]) => prism(slab([x, z], 0.62, 0.16), 0, 28, DEEP)),
  { shape: "bays", from: [-6.4, 7.4], to: [6.4, 7.4], count: 3, y0: 18.6, h: 2.5, w: 1.05, arch: true, glass: DARK, frame: WHITE, depth: 0.18 },
  ...arches([KEEP[1], KEEP[2]], 18.6, 2.5, 1.05, 5),
  // The blind arcade under the parapet.
  ...arches(KEEP, 24.75, 3, 1.15, 1.7, "#84402F", WHITE, 0.22),
  // Parapet of pierced white stone.
  prism(slab(O, 8.75, 7.85), 28.6, 29.2, WHITE),
  ...around(slab(O, 8.6, 7.7), (from, to, l) => [{ shape: "bays", from, to, count: Math.round(l / 1.25), y0: 29.2, h: 1.5, w: 0.8, arch: true, glass: "#A65846", frame: WHITE, depth: 0.12 }]),
  prism(slab(O, 8.6, 7.7), 29.1, 30.9, WHITE, { bands: [belt(30.75, 0.3, 0.14)] }),
  ...([[-7.7, 6.8], [7.7, 6.8], [7.7, -6.8], [-7.7, -6.8]] as XZ[]).flatMap((p) => pinnacle(p, 1.2, 28.7, 32.2, 36.2)),
  ...([[-2.8, 7.35], [2.8, 7.35], [-2.8, -7.35], [2.8, -7.35], [-8.25, 2.4], [8.25, 2.4], [-8.25, -2.4], [8.25, -2.4]] as XZ[]).flatMap((p) => pinnacle(p, 0.6, 28.9, 31.3, 32.9)),
  // The storey under the clock, then the clock itself.
  prism(slab(O, 5, 5), 28.6, 34.6, BRICK, { bands: [belt(34, 0.6, 0.4)] }),
  ...arches(slab(O, 5, 5), 30, 3.2, 1.3, 2.5, DARK, WHITE, 0.2),
  prism(slab(O, 4.35, 4.35), 34.6, 43, BRICK, { bands: [belt(42.5, 0.5, 0.3)] }),
  ...([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([x, z]): Part[] => [
    { shape: "turned", at: [x * 4.4, z * 4.4], sides: 12, skin: WHITE, profile: [[0.55, 34.6], [0.55, 35.1], [0.38, 35.3], [0.36, 38.2], [0.48, 38.35], [0.48, 38.6], [0.36, 38.75], [0.34, 41.6], [0.52, 42], [0.52, 42.5]] },
    ...pinnacle([x * 4.5, z * 4.5], 0.4, 42.5, 43.9, 46.4),
  ]),
  ...faces.flatMap((n): Part[] => [
    { shape: "clock", at: [n[0] * 4.42, 38.2, n[1] * 4.42], toward: n, r: 3.06, dial: "#1D2024", gilt: "#E2B244", time: [10, 9] },
  ]),
  { shape: "gablets", at: O, r: 4.5, y: 43, count: 4, w: 7.9, h: 2.3, depth: 0.9, skin: WHITE, field: BRICK, turnDeg: 45 },
  // The belfry, open all round.
  prism(ring(O, 4.25), 42.6, 44.6, BRICK),
  { shape: "arcade", at: O, skin: BRICK, shade: "#5E3029", solid: 0, column: WHITE, storeys: [{ y0: 44.6, y1: 50, r: 4, core: 2.4, bays: 8, open: 0.56, columns: "engaged", columnR: 0.26, depth: 0.7, cornice: 0.5 }] },
  { shape: "turned", at: O, sides: 40, skin: WHITE, profile: [[4.1, 49.6], [4.42, 49.75], [4.42, 50], [3.6, 50.05]] },
  { shape: "gablets", at: O, r: 3.98, y: 50, count: 8, w: 2.9, h: 1.6, depth: 0.9, skin: WHITE, field: BRICK },
  // The tent, its ribs and the little dormers.
  prism(ring(O, 3.75), 50, 51, COPPER),
  prism(ring(O, 3.6), 51, 65.4, COPPER, { taper: 0.84 }),
  { shape: "turned", at: O, sides: 8, skin: COPPER, profile: [[0.6, 65.2], [0.78, 65.5], [0.78, 65.8], [0.5, 66]], ribs: 0 },
  ...([[53.4, 3.0, 1.2, 1.5], [57.4, 2.15, 0.9, 1.15], [61, 1.36, 0.6, 0.8]] as const).map(([y, r, w, h]): Part => ({ shape: "gablets", at: O, r: r + 0.22, y, count: 8, w, h, depth: 0.7, skin: GOLD, field: { color: "#2F4A40", finish: "plain" }, keel: true })),
  { shape: "turned", at: O, sides: 16, skin: GOLD, profile: [[0.45, 65.9], [0.3, 66.2], [0.62, 66.6], [0.62, 66.9], [0.24, 67.2], [0.16, 67.6]] },
  { shape: "star", at: [0, 69.25, 0], toward: [0, 1], r: 1.95, depth: 0.42, color: RUBY, edge: GOLD },
];

/** The squat gatehouse in front, with the way in. */
const HOUSE = box(-5.5, 7.2, 5.5, 16.9);
const front = 16.9;
const gatehouse: Part[] = [
  prism(HOUSE, -5, 13, BRICK, { solid: true, bands: [belt(8.4, 0.35, 0.16), belt(12.4, 0.6, 0.4)] }),
  // White half columns either side of the gate, and the arch between.
  ...([-1, 1] as const).flatMap((s): Part[] => [
    prism(slab([s * 4.9, front], 0.6, 0.35), 0, 12.4, DEEP),
    { shape: "turned", at: [s * 3.35, front + 0.12], sides: 14, skin: WHITE, profile: [[0.42, 0], [0.42, 0.5], [0.28, 0.7], [0.26, 6.6], [0.42, 7], [0.42, 7.5]] },
  ]),
  { shape: "bays", from: [-2.9, front], to: [2.9, front], count: 1, y0: 0, h: 7, w: 4.3, arch: true, glass: "#5A3B26", frame: WHITE, depth: 0.42 },
  prism(box(-0.05, front, 0.05, front + 0.12), 0.1, 5.8, { color: "#3C2718", finish: "plain" }),
  ...[1.4, 3.4].map((y) => prism(box(-2.05, front, 2.05, front + 0.09), y, y + 0.16, { color: "#8A6A3E", finish: "metal" })),
  // The Saviour's icon over the gate, in its white case.
  prism(box(-1.5, front - 0.2, 1.5, front + 0.3), 8.9, 12, WHITE),
  { shape: "gablets", at: [0, front - 4.8], r: 5.1, y: 11.9, count: 1, w: 3.2, h: 0.9, depth: 0.5, skin: WHITE, field: GOLD, turnDeg: -90 },
  prism(box(-1.15, front, 1.15, front + 0.36), 9.2, 11.8, GOLD),
  prism(box(-0.62, front, 0.62, front + 0.42), 9.25, 10.72, { color: "#7C2A2C", finish: "plain" }, { taper: 0.4 }),
  prism(box(-0.16, front, 0.3, front + 0.45), 9.25, 10.5, { color: "#2F4F7A", finish: "plain" }, { taper: 0.3 }),
  { shape: "turned", at: [0, front + 0.3], sides: 16, skin: { color: "#E9C9A0", finish: "plain" }, profile: [[0.02, 10.7], [0.2, 10.85], [0.22, 11.1], [0.02, 11.32]] },
  // White fingers along the parapet, and the roof behind them.
  ...around(HOUSE, (from, to, l) => { const n = Math.round(l / 1.8); return Array.from({ length: n }, (_, i) => pinnacle([from[0] + ((to[0] - from[0]) * (i + 0.5)) / n, from[1] + ((to[1] - from[1]) * (i + 0.5)) / n], 0.44, 13, 14.7, 16.8)).flat(); }),
  prism(slab([0, 12], 4.4, 3.9), 13, 16.6, GREEN, { taper: 0.8 }),
];

/** A lesser tower: a stout base, a lighter storey, and a tent over both. */
const lesser = (at: XZ, turn: number, y: number, o: { base: XZ; foot?: number; top: number; storey: XZ; roof: number; upper: number; tip: number }): Part[] => {
  const [base, storey] = [slab(at, ...o.base, turn), slab(at, ...o.storey, turn)];
  return [
    prism(base, y - (o.foot ?? 5), y + o.top, BRICK, { solid: true, bands: [belt(y + o.top - 2.6, 0.35, 0.16), belt(y + o.top - 0.6, 0.6, 0.5)] }),
    ...arches(base, y + o.top * 0.5, 1.9, 0.8, 5),
    ...around(slab(at, o.base[0] + 0.3, o.base[1] + 0.3, turn), (from, to, l) => { const n = Math.round(l / 1.9); return Array.from({ length: n }, (_, i) => prism(slab([from[0] + ((to[0] - from[0]) * (i + 0.5)) / n, from[1] + ((to[1] - from[1]) * (i + 0.5)) / n], 0.55, 0.4, turn), y + o.top, y + o.top + 1.7, BRICK, { bands: [belt(y + o.top + 1.5, 0.25, 0.08)] })); }),
    prism(slab(at, o.base[0] * 0.98, o.base[1] * 0.98, turn), y + o.top, y + o.roof, GREEN, { taper: 1 - (o.storey[0] / o.base[0]) * 0.98 }),
    prism(storey, y + o.top, y + o.upper, BRICK, { bands: [belt(y + o.upper - 0.5, 0.5, 0.35)] }),
    ...arches(storey, y + o.roof + 0.4, Math.min(3.4, o.upper - o.roof - 1), 1.3, 2.3, DARK, WHITE, 0.18),
    prism(slab(at, o.storey[0] + 0.3, o.storey[1] + 0.3, turn), y + o.upper, y + o.tip, COPPER, { taper: 0.93 }),
    { shape: "turned", at, sides: 12, skin: GOLD, profile: [[0.3, y + o.tip - 0.3], [0.42, y + o.tip + 0.2], [0.12, y + o.tip + 0.6], [0.06, y + o.tip + 2.4], [0.01, y + o.tip + 3]] },
  ];
};
const BEND = 25.4;
/** The little watch-post on the wall itself, a tent on four fat pillars. */
const post = (at: XZ, y: number): Part[] => [
  ...([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).map(([x, z]): Part => { const [p] = [slab(at, 1.75 * x, 1.75 * z, BEND)[2]]; return { shape: "turned", at: p, sides: 16, skin: WHITE, profile: [[0.62, y], [0.62, y + 0.4], [0.42, y + 0.6], [0.62, y + 1.5], [0.42, y + 2.4], [0.62, y + 2.6], [0.62, y + 3]] }; }),
  prism(slab(at, 2.7, 2.7, BEND), y + 3, y + 3.6, WHITE),
  { shape: "gablets", at, r: 2.75, y: y + 3.6, count: 4, w: 3.6, h: 1.5, depth: 0.6, skin: WHITE, field: BRICK, turnDeg: BEND - 45, keel: true },
  prism(ring(at, 2.7), y + 3.6, y + 9.6, COPPER, { taper: 0.92 }),
  { shape: "turned", at, sides: 12, skin: GOLD, profile: [[0.24, y + 9.4], [0.36, y + 9.8], [0.1, y + 10.1], [0.04, y + 11.6]] },
];

/** The northern gate tower, rebuilt in a lighter, pointed style with a tall white lantern. */
const nikolskaya = ([x, z]: XZ, y: number): Part[] => {
  const at: XZ = [x, z];
  return [
    prism(slab([x, z - 2], 7.4, 8), y - 5, y + 19, BRICK, { solid: true, bands: [belt(y + 9, 0.4, 0.16), belt(y + 18.2, 0.8, 0.5)] }),
    prism(slab([x, z + 12], 6.4, 5.8), y - 5, y + 15, BRICK, { solid: true, bands: [belt(y + 14.2, 0.8, 0.4)] }),
    { shape: "bays", from: [x - 3, z + 17.8], to: [x + 3, z + 17.8], count: 1, y0: y, h: 6.4, w: 4, arch: true, glass: "#5A3B26", frame: WHITE, depth: 0.4 },
    ...arches(slab([x, z - 2], 7.4, 8), y + 13, 4, 1.4, 2.6, "#84402F"),
    ...([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([a, b]) => pinnacle([x + a * 6.8, z - 2 + b * 7.2], 0.8, y + 19, y + 24, y + 30)),
    prism(slab(at, 5.6, 5.6), y + 19, y + 24, BRICK, { bands: [belt(y + 23.4, 0.6, 0.35)] }),
    prism(ring(at, 5), y + 24, y + 38, BRICK, { bands: [belt(y + 37.2, 0.8, 0.4)] }),
    ...arches(ring(at, 5), y + 25.5, 10.4, 1.9, 3.8, "#EADFCB", WHITE, 0.3),
    ...ring(at, 5.1).flatMap((p) => pinnacle(p, 0.36, y + 24, y + 38.4, y + 42)),
    { shape: "gablets", at, r: 4.8, y: y + 38, count: 8, w: 3.4, h: 3, depth: 0.6, skin: WHITE, field: BRICK, keel: true },
    prism(ring(at, 3.9), y + 38, y + 66, WHITE, { taper: 0.88, bands: [] }),
    { shape: "turned", at, sides: 12, skin: GOLD, profile: [[0.5, y + 65.8], [0.6, y + 66.2], [0.2, y + 66.8]] },
    { shape: "star", at: [x, y + 68.4, z], toward: [0, 1], r: 1.75, depth: 0.4, color: RUBY, edge: GOLD },
  ];
};

/** The round tower where the wall turns along the river. */
const corner = (at: XZ, y: number): Part[] => [
  { shape: "turned", at, sides: 40, skin: BRICK, solid: 5.6, profile: [[6.1, y - 6], [5.5, y + 4], [5.2, y + 18], [5.9, y + 19.4], [5.9, y + 21.6], [4.4, y + 21.7]] },
  { shape: "turned", at, sides: 40, skin: WHITE, profile: [[5.3, y + 17.6], [5.5, y + 17.7], [5.5, y + 18.1], [5.3, y + 18.2]] },
  ...arches(ring(at, 6, 16), y + 19.5, 1.7, 0.9, 1.2, "#84402F", WHITE, 0.12),
  prism(ring(at, 4), y + 21.6, y + 27, BRICK, { bands: [belt(y + 26.4, 0.6, 0.4)] }),
  ...arches(ring(at, 4), y + 22.6, 3, 1.4, 3, DARK, WHITE, 0.2),
  prism(ring(at, 4), y + 27, y + 43.5, COPPER, { taper: 0.93 }),
  { shape: "turned", at, sides: 12, skin: GOLD, profile: [[0.3, y + 43.2], [0.42, y + 43.7], [0.1, y + 44.1], [0.03, y + 46.2]] },
];

/** The great round tower at the far corner, where the wall turns away from the square. */
const arsenal = (at: XZ, y: number): Part[] => [
  { shape: "turned", at, sides: 48, skin: BRICK, solid: 7.8, profile: [[9.2, y - 8], [8.4, y + 3], [7.9, y + 22.6], [8.9, y + 24.6], [8.9, y + 27.2], [6, y + 27.3]] },
  { shape: "turned", at, sides: 48, skin: WHITE, profile: [[8, y + 22], [8.25, y + 22.1], [8.25, y + 22.7], [8, y + 22.8]] },
  ...arches(ring(at, 8.95, 22), y + 24.7, 2, 1.2, 1.6, "#84402F", WHITE, 0.14),
  ...ring(at, 8.5, 22).map((p, i): Part => prism(slab(p, 0.7, 0.35, (Math.atan2(p[1] - at[1], p[0] - at[0]) * 180) / Math.PI + 90), y + 27.2, y + 29 + (i % 2) * 0.02, BRICK, { bands: [belt(y + 28.8, 0.25, 0.08)] })),
  prism(ring(at, 6), y + 27.2, y + 35.6, BRICK, { bands: [belt(y + 34.9, 0.7, 0.45)] }),
  ...arches(ring(at, 6), y + 28.8, 4.6, 2, 4, DARK, WHITE, 0.24),
  prism(ring(at, 6), y + 35.6, y + 49, COPPER, { taper: 0.72 }),
  prism(ring(at, 1.75), y + 48.4, y + 52.2, BRICK, { bands: [belt(y + 51.8, 0.4, 0.25)] }),
  ...arches(ring(at, 1.75), y + 49.4, 1.9, 0.7, 1.2, DARK, WHITE, 0.1),
  prism(ring(at, 1.9), y + 52.2, y + 57.6, COPPER, { taper: 0.92 }),
  { shape: "turned", at, sides: 12, skin: GOLD, profile: [[0.2, y + 57.4], [0.34, y + 57.8], [0.1, y + 58.2], [0.03, y + 60.2]] },
];

/** Heights of the square along the wall: level by the gate, climbing gently toward the far end. */
const rise = (x: number) => (x < 50 ? 0 : x < 165 ? ((x - 50) / 115) * 3.4 : 3.4 + Math.min(1, (x - 165) / 135) * 1);
const wallTo = (from: XZ, to: XZ, y0: number, a: number, b: number): Part => ({ shape: "rampart", from, to, y0, top: [a, b], thick: 3.6, skin: BRICK, trim: WHITE, merlon: { w: 1.45, h: 2.2, gap: 0.62, thick: 0.7 } });
const walls: Part[] = [
  wallTo([8, -5], [50, -2.4], -5, 12, 12), wallTo([50, -2.4], [153, 4], -5, 12, 12 + rise(153)),
  wallTo([162, 3.6], [308, 2.9], -5, 12 + rise(162), 12 + rise(308)),
  wallTo([322, 5], [413.5, 8.6], -6, 12 + rise(322), 12 + rise(413)),
  wallTo([-70, -33.2], [-8.4, -4.2], -8, 11.4, 12), wallTo([-140, -66], [-80, -37.9], -18, 4.5, 11.2),
  wallTo([-291, -147.6], [-153, -76.6], -34, -11.5, 4.5),
];

// --- the cathedral of many domes ---------------------------------------------------------------------------------------
const RED: Skin = { color: "#9C4A3D", finish: "brick" };
const TILE: Skin = { color: "#5C8A62", finish: "tile" };
const BASE = -0.6;
type P = readonly [number, number];
const curve = (pts: P[], per = 6): P[] => pts.slice(0, -1).flatMap((_, i) => {
  const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
  return Array.from({ length: per }, (_, k) => { const t = k / per; return [0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)) as unknown as P; });
}).concat([pts[pts.length - 1]]);
const bulb = (r: number, y: number, h: number): P[] => curve(([[0.7, 0], [0.88, 0.09], [0.98, 0.2], [1, 0.32], [0.93, 0.45], [0.76, 0.58], [0.5, 0.7], [0.27, 0.81], [0.11, 0.91], [0.03, 1]] as P[]).map(([a, b]) => [a * r, y + b * h] as P));
const cross = ([x, z]: XZ, y: number, h: number): Part[] => {
  const w = h * 0.026;
  const bar = (at: number, half: number): Part => prism(box(x - half, z - w, x + half, z + w), y + h * at, y + h * at + w * 2, GOLD);
  return [{ shape: "turned", at: [x, z], sides: 10, skin: GOLD, profile: [[0.02, y - 0.3], [h * 0.1, y], [h * 0.1, y + h * 0.1], [0.02, y + h * 0.18]] }, prism(slab([x, z], w, w), y, y + h, GOLD), bar(0.62, h * 0.21), bar(0.8, h * 0.11), bar(0.42, h * 0.13)];
};
type Look = Pick<Extract<Part, { shape: "onion" }>, "pattern" | "colors" | "gores" | "turns" | "relief">;

/** A chapel tower: eight-sided, stepped in with rings of gables, a slim drum and its own dome. */
const chapel = (at: XZ, o: { r: number; from: number; eaves: number; drum: number; neck: number; bulb: number; h: number; rows: number }, look: Look): Part[] => {
  const body = ring(at, o.r / Math.cos(Math.PI / 8));
  const [lo, hi] = [o.eaves, o.eaves + (o.neck - o.eaves) * 0.42];
  const drum = ring(at, o.drum, 16);
  return [
    prism(body, BASE + o.from, BASE + o.eaves, RED, { bands: [belt(BASE + o.eaves - 0.5, 0.5, 0.4), belt(BASE + o.eaves - 1.7, 0.3, 0.16)] }),
    ...body.map((p): Part => ({ shape: "turned", at: p, sides: 8, skin: WHITE, profile: [[0.26, BASE + o.from], [0.26, BASE + o.eaves - 0.5]] })),
    ...arches(body, BASE + o.from + 0.8, Math.max(1.6, o.eaves - o.from - 3.4), o.r * 0.36, o.r * 0.8, "#7E3A2E", WHITE, 0.2),
    ...arches(body, BASE + o.from + 0.8 + (o.eaves - o.from) * 0.22, Math.max(1, (o.eaves - o.from) * 0.32), o.r * 0.13, o.r * 0.8, DARK, WHITE, 0.12),
    ...Array.from({ length: o.rows }, (_, i): Part => {
      const t = i / o.rows;
      const r = o.r + (o.drum - o.r) * t;
      return { shape: "gablets", at, r: r + 0.05, y: BASE + lo + (hi - lo) * t, count: 8, w: r * 0.8, h: ((hi - lo) / o.rows) * 1.35, depth: 1.3, skin: WHITE, field: i % 2 ? TILE : RED, turnDeg: i % 2 ? 22.5 : 0, keel: i % 2 === 1 };
    }),
    prism(ring(at, o.r * 0.8), BASE + lo, BASE + hi, TILE, { taper: 1 - o.drum / (o.r * 0.8) }),
    prism(drum, BASE + lo, BASE + o.neck, RED, { bands: [belt(BASE + o.neck - 0.5, 0.5, 0.32), belt(BASE + hi, 0.3, 0.2)] }),
    ...arches(ring(at, o.drum * 1.01, 8), BASE + hi + 0.6, (o.neck - hi) * 0.66, o.drum * 0.26, o.drum * 0.76, DARK, WHITE, 0.12),
    { shape: "onion", at, profile: bulb(o.bulb, BASE + o.neck, o.h), ...look },
    ...cross(at, BASE + o.neck + o.h - 0.1, o.h * 0.28),
  ];
};
const C: XZ = [-80.7, 70.3];
const PLAN: XZ[] = [[-72.2, 60.1], [-65.9, 62.5], [-69.1, 70.5], [-65.3, 72.1], [-63.8, 75.2], [-64.9, 78.5], [-68.3, 79.8], [-71.8, 78.5], [-74.5, 86], [-81.5, 83.3], [-82.7, 87.1], [-85.8, 88.6], [-89.3, 87.3], [-90.6, 84.4], [-89.3, 80.9], [-95.8, 78.2], [-93.1, 70.7], [-97.4, 69.1], [-99.1, 65.7], [-97.8, 62.2], [-94.1, 60.7], [-90.2, 62.5], [-87.4, 54.5], [-81.6, 56.9], [-80, 52.7], [-76.1, 50.9], [-72.4, 52.5], [-70.4, 56.2]];
const big = (at: XZ, look: Look, up = 0) => chapel(at, { r: 4.3, from: 10, eaves: 20.4 + up, drum: 3.1, neck: 28 + up, bulb: 4.7, h: 9.4, rows: 2 }, look);
const small = (at: XZ, look: Look) => chapel(at, { r: 3.3, from: 10, eaves: 14.2, drum: 2.25, neck: 21.8, bulb: 3, h: 5.6, rows: 2 }, look);
const porch = (at: XZ, y: number): Part[] => [
  prism(slab(at, 2.3, 2.3, 22), BASE - 2, BASE + y, RED, { solid: true, bands: [belt(BASE + y - 0.5, 0.5, 0.3)] }),
  ...arches(slab(at, 2.3, 2.3, 22), BASE + 0.4, y - 3.2, 1.3, 2.3, "#6B3A31", WHITE, 0.24),
  ...arches(slab(at, 2.3, 2.3, 22), BASE + y - 2.3, 1.4, 0.7, 1.5, "#5D7F77", WHITE, 0.14),
  prism(slab(at, 2.5, 2.5, 22), BASE + y, BASE + y + 6.6, TILE, { taper: 0.95 }),
  { shape: "turned", at, sides: 10, skin: GOLD, profile: [[0.1, BASE + y + 6.3], [0.26, BASE + y + 6.7], [0.06, BASE + y + 7], [0.02, BASE + y + 8.2]] },
];
const cathedral: Part[] = [
  // The raised gallery that carries everything: dark arches below, a painted arcade above.
  prism(PLAN, BASE - 3, BASE + 11.8, RED, { solid: true, top: TILE, bands: [belt(BASE + 5.4, 0.5, 0.25), belt(BASE + 6.6, 0.25, 0.15), belt(BASE + 11.2, 0.6, 0.5)] }),
  ...arches(PLAN, BASE + 0.6, 4.2, 1.9, 3, "#6B3A31", WHITE, 0.28),
  ...arches(PLAN, BASE + 7.1, 3.6, 1.35, 2.1, "#5D7F77", WHITE, 0.2),
  ...big([-68.4, 75.3], { pattern: "ribs", colors: ["#3F78B5", "#F4F1E8"], gores: 24, relief: 0.2 }),
  ...big([-76.1, 56.3], { pattern: "studs", colors: ["#B8322F", "#3F8A58"], gores: 20, relief: 0.34 }, 1.8),
  ...big([-94.1, 65.5], { pattern: "zigzag", colors: ["#B9352F", "#F4EFE4"], gores: 16, relief: 0.13 }),
  ...big([-86, 83.7], { pattern: "twist", colors: ["#3E8B63", "#F1EFE4"], gores: 24, turns: 0.42, relief: 0.2 }),
  ...small([-71.1, 64.8], { pattern: "twist", colors: ["#E3B23C", "#E3B23C", "#2F7D58"], gores: 24, turns: 0.5, relief: 0.13 }),
  ...small([-85.1, 59.8], { pattern: "studs", colors: ["#3F8A58", "#E5BE4B"], gores: 14, relief: 0.24 }),
  ...small([-76.9, 80.9], { pattern: "studs", colors: ["#B8322F", "#2F7D58"], gores: 14, relief: 0.24 }),
  ...small([-91, 75.8], { pattern: "twist", colors: ["#2F7D58", "#F1EFE4", "#24443A"], gores: 18, turns: -0.45, relief: 0.15 }),
  // The church in the middle, climbing by rings of gables to its tent.
  prism(ring(C, 7.6), BASE + 10, BASE + 24.5, RED, { bands: [belt(BASE + 21.6, 0.4, 0.3), belt(BASE + 23.9, 0.6, 0.6)] }),
  ...arches(ring(C, 7.6), BASE + 16.4, 4.4, 1.5, 2.9, DARK, WHITE, 0.25),
  prism(ring(C, 7.2), BASE + 24.5, BASE + 29.4, RED, { bands: [belt(BASE + 28.8, 0.6, 0.45)] }),
  ...arches(ring(C, 7.2), BASE + 25.2, 3, 1.2, 1.9, "#84402F", WHITE, 0.2),
  ...([[29.4, 6.6, 0], [31, 6, 22.5], [32.6, 5.4, 0], [34.1, 4.8, 22.5]] as const).map(([y, r, t], i): Part => ({ shape: "gablets", at: C, r, y: BASE + y, count: 8, w: r * 0.8, h: 2.3, depth: 1.5, skin: WHITE, field: i % 2 ? TILE : RED, turnDeg: t })),
  prism(ring(C, 5.9), BASE + 29.3, BASE + 36, TILE, { taper: 0.26 }),
  prism(ring(C, 4.5), BASE + 30, BASE + 40.6, RED, { bands: [belt(BASE + 40, 0.6, 0.5), belt(BASE + 38.9, 0.25, 0.16)] }),
  ...arches(ring(C, 4.5), BASE + 35.8, 2.9, 1, 1.7, DARK, WHITE, 0.16),
  { shape: "gablets", at: C, r: 4.35, y: BASE + 40.6, count: 8, w: 3, h: 1.4, depth: 0.8, skin: WHITE, field: TILE, keel: true },
  prism(ring(C, 4.3), BASE + 40.6, BASE + 55, RED, { taper: 0.74 }),
  ...ring(C, 1).map(([x, z]): Part => ({ shape: "path", half: 0.12, skin: WHITE, line: [[C[0] + (x - C[0]) * 4.36, BASE + 40.7, C[1] + (z - C[1]) * 4.36], [C[0] + (x - C[0]) * 1.18, BASE + 55.1, C[1] + (z - C[1]) * 1.18]] as XYZ[] })),
  ...([[44, 3.35, 1.1], [47.4, 2.7, 0.9], [50.6, 2.05, 0.7]] as const).map(([y, r, w]): Part => ({ shape: "gablets", at: C, r: r + 0.12, y: BASE + y, count: 8, w, h: w * 1.2, depth: 0.5, skin: { color: "#E3B23C", finish: "plain" }, field: TILE })),
  prism(ring(C, 1.15), BASE + 55, BASE + 58, RED, { bands: [belt(BASE + 55, 0.3, 0.25), belt(BASE + 57.6, 0.4, 0.25)] }),
  { shape: "onion", at: C, profile: bulb(1.95, BASE + 58, 4), pattern: "ribs", colors: ["#E2B03A"], gores: 16, relief: 0.05 },
  ...cross(C, BASE + 61.9, 2.8),
  // Basil's own little chapel at the side, the bell tower behind, and the covered stairs.
  ...chapel([-79.5, 88.2], { r: 4.3, from: -2, eaves: 9, drum: 1.9, neck: 14.2, bulb: 2.7, h: 5, rows: 2 }, { pattern: "studs", colors: ["#D9A93F", "#3F8A58"], gores: 14, relief: 0.2 }),
  prism(slab([-103.2, 86.1], 4.4, 4.4, 22), BASE - 2, BASE + 9, RED, { solid: true, bands: [belt(BASE + 8.4, 0.6, 0.4)] }),
  ...arches(slab([-103.2, 86.1], 4.4, 4.4, 22), BASE + 2, 4.4, 1.5, 3),
  prism(ring([-103.2, 86.1], 3.8), BASE + 9, BASE + 15.3, RED, { bands: [belt(BASE + 14.8, 0.5, 0.35)] }),
  { shape: "arcade", at: [-103.2, 86.1], skin: RED, shade: "#5E3029", solid: 0, column: WHITE, storeys: [{ y0: BASE + 15.3, y1: BASE + 20.6, r: 3.5, core: 1.6, bays: 8, open: 0.55, columns: "engaged", columnR: 0.2, depth: 0.6, cornice: 0.5 }] },
  prism(ring([-103.2, 86.1], 3.6), BASE + 20.6, BASE + 31, TILE, { taper: 0.82 }),
  { shape: "onion", at: [-103.2, 86.1], profile: bulb(1.1, BASE + 31, 2.4), pattern: "ribs", colors: ["#E2B03A"], gores: 12, relief: 0.03 },
  ...cross([-103.2, 86.1], BASE + 33.3, 1.8),
  ...porch([-63.1, 61.1], 8), ...porch([-57.3, 63.4], 6.4), ...porch([-89.2, 52.1], 8), ...porch([-96.6, 49.7], 6.4),
];

// --- on the square ------------------------------------------------------------------------------------------------------
const GRANITE: Skin = { color: "#743238", finish: "marble" };
const BLACK: Skin = { color: "#3A3032", finish: "marble" };
const M: XZ = [158.7, 34.6];
const my = rise(M[0]);
const mausoleum: Part[] = [
  prism(slab(M, 14, 12.6), my - 3, my + 0.5, { color: "#A89C94", finish: "ashlar" }, { solid: true }),
  ...([[12, 10.4, 0.5, 2.9], [10.4, 9.2, 2.9, 4.9], [8.7, 8.1, 4.9, 6.7], [7, 6.7, 6.7, 8.4], [5.6, 5.4, 8.4, 9.4]] as const).map(([w, d, a, b], i) => prism(slab(M, w, d), my + a, my + b, GRANITE, { solid: i === 0, bands: [i === 0 ? belt(my + 2, 0.7, 0.03, BLACK) : belt(my + b - 0.28, 0.28, 0.12, GRANITE)] })),
  prism(slab(M, 2.6, 2.6), my + 9.4, my + 11.6, BLACK),
  ...([-1, -0.33, 0.33, 1] as const).flatMap((a) => [[a, 1], [a, -1]].map(([x, z]) => prism(slab([M[0] + x * 3.1, M[1] + z * 3.1], 0.32, 0.32), my + 9.4, my + 11.6, GRANITE))),
  prism(slab(M, 3.7, 3.7), my + 11.6, my + 12.5, GRANITE),
  prism(slab([M[0], M[1] + 10.9], 3.4, 0.7), my + 0.5, my + 4.6, GRANITE),
  prism(slab([M[0], M[1] + 11.62], 1.7, 0.04), my + 0.5, my + 3.4, { color: "#1F1A1B", finish: "plain" }),
];
/** Low stepped stands either side of the tomb. */
const stand = (x0: number, x1: number): Part[] => Array.from({ length: 6 }, (_, i): Part => {
  const y = rise((x0 + x1) / 2);
  return prism(box(x0, 27, x1, 40.5 - i * 1.9), y - 3 + i * 0.02, y + 0.5 + i * 0.46, { color: "#B9B0AA", finish: "ashlar" }, { solid: i === 0, top: { color: "#C6BFB8", finish: "paving" } });
});
/** The round stone platform decrees were read from. */
const L: XZ = [1, 108];
const platform: Part[] = [
  { shape: "turned", at: L, sides: 56, skin: { color: "#D9D0C0", finish: "ashlar" }, solid: 6.6, profile: [[7.3, -0.6], [7.3, 0.22], [6.7, 0.22], [6.7, 0.5], [6.2, 0.5], [6.2, 2], [6.36, 2], [6.36, 2.25], [5.75, 2.25], [5.75, 1.3]] },
  prism(ring(L, 5.9, 40), 1.2, 1.32, { color: "#CFC5B4", finish: "paving" }),
  { shape: "bays", from: [L[0] + 1.4, L[1] - 6.26], to: [L[0] - 1.4, L[1] - 6.26], count: 1, y0: 0.5, h: 1.5, w: 1.5, glass: "#4B4640", frame: { color: "#D9D0C0", finish: "ashlar" }, depth: 0.1 },
];
const spruces = (x0: number, x1: number, z: number, every: number): Part => ({ shape: "props", kind: "tree_conifer", color: "#6E9690", solid: 0.4, at: Array.from({ length: Math.floor((x1 - x0) / every) + 1 }, (_, i) => { const x = x0 + i * every; return [x, rise(x) - 0.05, z + ((i * 5) % 3) * 0.3, 0.92 + ((i * 7) % 5) * 0.04, i * 67] as const; }) });
const SQUARE: XYZ[] = [[-52, BASE, 76], [-26, 0, 76], [50, 0, 76], [165, 3.4, 76], [300, 4.4, 76]];
/** The same stone carries on round the cathedral, a step lower. */
const APRON: XYZ[] = [[-116, BASE, 62], [-52, BASE, 62]];
const lifted = SQUARE.map(([x, y, z]) => [x, y + 0.04, z] as XYZ);

export const record: LandmarkRecord = {
  id: "moscow-kremlin-red-square",
  version: 1,
  family: "complex",
  identity: { wikidata: "Q2416732", osm: ["node/2203001685", "way/242078011", "way/227681487", "way/227434039", "way/292795381", "way/239494262"] },
  anchor: { lat: 55.7525127, lon: 37.6213576 },
  turnDeg: -137.4,
  radius: 440,
  datum: 149,
  replaces: {
    ids: [],
    within: [
      box(-23, -18, 12, 19), [[-160, -84], [-2, -10], [-8, 6], [-160, -56]], [[-306, -162], [-150, -86], [-146, -66], [-306, -138]], box(-86, -48, -64, -24), box(8, -10, 324, 10), box(304, -4, 326, 32), box(322, 1, 432, 20),
      box(-112, 42, -52, 98), box(138, 18, 180, 60), box(-9, 98, 11, 118),
      box(-98, -7, -60, 17), box(46, 26, 134, 48), box(182, 22, 272, 44),
    ],
  },
  zones: [
    { ring: box(-54, 17, 302, 134), no: ["plants", "trees", "paths", "walls"] },
    { ring: box(-24, -14, 34, 20), no: ["plants", "trees", "paths", "walls"] },
    { ring: box(8, -12, 322, 18), no: ["trees", "walls", "paths"] },
    { ring: box(-118, 17, -48, 107), no: ["plants", "trees", "paths", "walls"] },
    { ring: [[-152, -80], [-2, -14], [-8, 8], [-152, -54]], no: ["trees", "walls", "paths"] },
  ],
  levels: [{ ring: box(-24, -24, 40, 30), y: 0, ease: 30 }],
  grades: [{ line: [...APRON.slice(0, 1), ...SQUARE].map(([x, y]) => [x, y, 56] as XYZ), half: 80, ease: 26 }, { line: [[-24, 0, -11.6], [-75, -0.6, -35.6], [-150, -8.5, -71], [-240, -19, -121], [-295, -24.5, -150]], half: 18, ease: 22 }],
  paint: [{ ring: box(-118, 17, -50, 107), ground: "paved" }, { ring: box(-54, 16, 302, 134), ground: "paved" }, { ring: box(36, 0, 136, 17), ground: "lawn" }, { ring: box(182, 0, 302, 17), ground: "lawn" }, { ring: box(-24, 4, 36, 20), ground: "paved" }],
  // Morning light falls on this side of the wall; the sun stands high enough to reach under the cornices.
  sun: { bearing: 92, altitude: 40 },
  haze: 0.0006,
  parts: [
    { shape: "path", line: lifted, half: 58, skin: SETTS },
    { shape: "path", line: APRON.map(([x, y, z]) => [x, y + 0.04, z] as XYZ), half: 44, skin: SETTS },
    { shape: "terrace", from: [-22, 4], to: [34, 18.2], y0: -1, y1: 0.03, side: SETTS, top: SETTS },
    ...spasskaya, ...gatehouse, ...walls,
    ...post([-29.3, -14], 11.8),
    ...lesser([-75.3, -36.4], BEND, -0.4, { base: [6.2, 6.2], foot: 8, top: 17, storey: [4.2, 4.2], roof: 19, upper: 26, tip: 38 }),
    ...lesser([-146.4, -69], BEND, -9, { base: [8.8, 8.6], foot: 8, top: 18, storey: [4.6, 4.3], roof: 21.5, upper: 27, tip: 37 }),
    ...corner([-295.3, -150], -24.5),
    ...lesser([157.4, 4.4], 0, rise(157), { base: [4.9, 4.6], top: 16, storey: [3, 2.7], roof: 17.6, upper: 23, tip: 34.3 }),
    ...nikolskaya([315, 10], rise(315)),
    ...arsenal([421.2, 10.1], rise(421)),
    ...cathedral, ...mausoleum, ...platform, ...stand(50, 90), ...stand(91, 131), ...stand(186, 226), ...stand(227, 267),
    spruces(44, 134, 11, 7.5), spruces(188, 298, 11, 7.5),
  ],
  credits: ["© OpenStreetMap contributors (plans and heights)", "Modelled for Planet Crossing from published dimensions"],
};

import type { SculptOp } from "../sculpt.ts";
import type { LandmarkRecord, Skin, XZ } from "../types.ts";

// Frame: x runs along the front of Low Library, -z climbs toward it, the anchor is the statue's own map point.
// Flights, landings, lawns and the library's outline follow OpenStreetMap; risers are 15 cm by its step counts.
const GRANITE: Skin = { color: "#CFC6B6", finish: "ashlar" };
const LIMESTONE: Skin = { color: "#E3D9C4", finish: "ashlar" };
const TRIM: Skin = { color: "#E9E0CD", finish: "plain" };
const PAVING: Skin = { color: "#C9A48C", finish: "paving" };
const STEP: Skin = { color: "#D6CDBD", finish: "plain" };
const BRONZE = "#7D6A48";

const PLAZA = 1.35;
const LANDING = 2.85;
const TERRACE = 4.35;
const PORTICO = 8.25;

const LIBRARY: XZ[] = [[18.1, -80.5], [18.1, -71.7], [22, -67.4], [30.2, -67.4], [30.2, -33], [21.8, -33], [17.9, -29], [17.9, -26], [-16.5, -26], [-16.5, -29.1], [-20.5, -33], [-29.2, -33], [-29.2, -67.5], [-20.5, -67.5], [-16.8, -71.7], [-16.8, -80.4]];
const SHELL: XZ[] = [[19, -81.5], [19, -72], [31.5, -68.5], [31.5, -32], [19, -28], [19, -18.6], [-17.6, -18.6], [-17.6, -28], [-30.2, -32], [-30.2, -68.5], [-17.8, -72], [-17.8, -81.5]];

/** Alma Mater: enthroned, robed and crowned with laurel, both arms open, a book across her lap. Front is +z. */
function almaMater(): SculptOp[] {
  const c = BRONZE;
  const ops: SculptOp[] = [
    { op: "block", at: [0, 0.07, 0.08], half: [0.74, 0.08, 0.86], round: 0.02, color: c, k: 0 },
    // The throne: seat, high rounded back, arm rests ending in lamps.
    { op: "block", at: [0, 0.56, -0.2], half: [0.58, 0.44, 0.44], round: 0.04, color: c, k: 0.01 },
    { op: "block", at: [0, 1.22, -0.6], half: [0.56, 0.72, 0.07], round: 0.05, color: c, k: 0.03 },
    { op: "egg", at: [0, 1.9, -0.6], r: [0.5, 0.2, 0.07], color: c, k: 0.05 },
  ];
  for (const s of [-1, 1]) {
    ops.push(
      { op: "limb", a: [0.62 * s, 0.14, 0.3], b: [0.62 * s, 1.2, 0.3], ra: 0.075, rb: 0.06, color: c, k: 0.02 },
      { op: "egg", at: [0.62 * s, 1.24, 0.3], r: [0.1, 0.055, 0.1], color: c, k: 0.02 },
      { op: "egg", at: [0.62 * s, 1.34, 0.3], r: [0.055, 0.1, 0.055], color: c, k: 0.03 },
      { op: "block", at: [0.61 * s, 1.1, -0.14], half: [0.06, 0.05, 0.42], round: 0.03, color: c, k: 0.03 },
      { op: "block", at: [0.61 * s, 0.6, -0.16], half: [0.03, 0.42, 0.38], round: 0.02, color: c, k: 0.02 },
      // Thighs, knees and the gown falling from them.
      { op: "limb", a: [0.17 * s, 1.08, -0.2], b: [0.25 * s, 1.1, 0.44], ra: 0.22, rb: 0.185, color: c, k: 0.12 },
      { op: "limb", a: [0.25 * s, 1.06, 0.46], b: [0.27 * s, 0.26, 0.56], ra: 0.17, rb: 0.2, color: c, k: 0.1, fold: { amp: 0.017, per: 0.105, dir: [1, 0.08, 0.3] } },
      { op: "egg", at: [0.2 * s, 0.2, 0.83], r: [0.075, 0.06, 0.15], color: c, k: 0.03 },
    );
  }
  ops.push(
    { op: "block", at: [0, 0.58, 0.45], half: [0.4, 0.46, 0.17], round: 0.12, taper: -0.12, color: c, k: 0.12, fold: { amp: 0.028, per: 0.125, dir: [1, 0.12, 0] } },
    // Body, breast and the yoke of the gown.
    { op: "limb", a: [0, 1.12, -0.24], b: [0, 1.62, -0.24], ra: 0.27, rb: 0.235, color: c, k: 0.12, fold: { amp: 0.012, per: 0.11, dir: [0.9, 0.35, 0] } },
    { op: "egg", at: [0, 1.6, -0.15], r: [0.27, 0.19, 0.17], color: c, k: 0.1, fold: { amp: 0.009, per: 0.085, dir: [0.7, 0.7, 0] } },
    { op: "limb", a: [-0.31, 1.77, -0.25], b: [0.31, 1.77, -0.25], ra: 0.115, rb: 0.115, color: c, k: 0.1 },
    // Head, hair and face.
    { op: "limb", a: [0, 1.82, -0.24], b: [0, 2.05, -0.2], ra: 0.095, rb: 0.08, color: c, k: 0.06 },
    { op: "egg", at: [0, 2.2, -0.18], r: [0.125, 0.165, 0.145], color: c, k: 0.03 },
    { op: "egg", at: [0, 2.11, -0.115], r: [0.075, 0.07, 0.075], color: c, k: 0.05 },
    { op: "egg", at: [0, 2.24, -0.24], r: [0.16, 0.155, 0.155], color: c, k: 0.025, fold: { amp: 0.007, per: 0.05, dir: [0.8, 0.6, 0.4] } },
    { op: "egg", at: [0, 2.15, -0.4], r: [0.085, 0.085, 0.08], color: c, k: 0.03 },
    { op: "egg", at: [0, 2.17, -0.032], r: [0.02, 0.042, 0.034], color: c, k: 0.012 },
    { op: "egg", at: [0.05, 2.198, -0.03], r: [0.033, 0.021, 0.026], color: c, k: 0.012, cut: true },
    { op: "egg", at: [-0.05, 2.198, -0.03], r: [0.033, 0.021, 0.026], color: c, k: 0.012, cut: true },
    { op: "egg", at: [0.047, 2.198, -0.052], r: [0.018, 0.012, 0.012], color: c, k: 0.006 },
    { op: "egg", at: [-0.047, 2.198, -0.052], r: [0.018, 0.012, 0.012], color: c, k: 0.006 },
    { op: "egg", at: [0, 2.105, -0.038], r: [0.038, 0.014, 0.02], color: c, k: 0.01 },
    // The open book.
    { op: "block", at: [-0.155, 1.315, 0.23], half: [0.16, 0.02, 0.2], round: 0.012, rot: [10, 0, -9], color: c, k: 0.01 },
    { op: "block", at: [0.155, 1.315, 0.23], half: [0.16, 0.02, 0.2], round: 0.012, rot: [10, 0, 9], color: c, k: 0.01 },
    // Her owl, half hidden in the folds beside the left knee.
    { op: "egg", at: [0.4, 0.5, 0.69], r: [0.055, 0.085, 0.055], color: c, k: 0.015 },
    { op: "egg", at: [0.4, 0.6, 0.7], r: [0.045, 0.04, 0.042], color: c, k: 0.012 },
  );
  // Laurel.
  for (let i = 0; i < 13; i++) {
    const a = ((i - 6) / 6) * 2.5;
    ops.push({ op: "egg", at: [Math.sin(a) * 0.155, 2.305 + Math.cos(a) * 0.022, -0.21 + Math.cos(a) * 0.15], r: [0.036, 0.034, 0.018], rot: [0, (a * 180) / Math.PI, i % 2 ? 24 : -24], color: c, k: 0.008 });
  }
  for (const s of [-1, 1]) {
    ops.push(
      // Arms lifted and open, wide academic sleeves hanging from the elbows.
      { op: "limb", a: [0.35 * s, 1.75, -0.23], b: [0.72 * s, 1.56, -0.04], ra: 0.125, rb: 0.125, color: c, k: 0.08, fold: { amp: 0.009, per: 0.09, dir: [0.8, 0.5, 0] } },
      { op: "limb", a: [0.7 * s, 1.57, -0.05], b: [0.97 * s, 1.87, 0.2], ra: 0.095, rb: 0.052, color: c, k: 0.06 },
      { op: "limb", a: [0.79 * s, 1.63, 0.03], b: [0.74 * s, 1.2, -0.04], ra: 0.135, rb: 0.05, color: c, k: 0.07, fold: { amp: 0.014, per: 0.085, dir: [0.9, 0, 0.45] } },
      { op: "limb", a: [0.6 * s, 1.6, -0.12], b: [0.66 * s, 1.24, -0.2], ra: 0.12, rb: 0.08, color: c, k: 0.08, fold: { amp: 0.012, per: 0.09, dir: [0.8, 0, 0.6] } },
      { op: "egg", at: [1.01 * s, 1.93, 0.235], r: [0.05, 0.028, 0.065], rot: [-18, 0, 28 * s], color: c, k: 0.03 },
    );
  }
  for (const f of [-0.03, -0.008, 0.014, 0.034]) ops.push({ op: "limb", a: [1.02 + f, 1.945, 0.27], b: [1.05 + f * 1.4, 1.985, 0.37], ra: 0.014, rb: 0.009, color: c, k: 0.01 });
  // The sceptre in her right hand, topped with a crown.
  ops.push(
    { op: "limb", a: [-1.02, 1.3, 0.3], b: [-1.02, 2.4, 0.22], ra: 0.019, rb: 0.017, color: c, k: 0.012 },
    { op: "egg", at: [-1.02, 2.43, 0.218], r: [0.06, 0.035, 0.06], color: c, k: 0.012 },
    { op: "egg", at: [-1.02, 2.49, 0.216], r: [0.035, 0.048, 0.035], color: c, k: 0.012 },
    { op: "egg", at: [-1.02, 1.93, 0.25], r: [0.055, 0.045, 0.06], color: c, k: 0.02 },
  );
  return ops;
}

const mirror = (ps: Array<{ from: XZ; to: XZ }>) => ps.flatMap(({ from, to }) => [{ from, to }, { from: [-from[0], from[1]] as XZ, to: [-to[0], to[1]] as XZ }]);
const GROUNDS: XZ[] = [[-55, -92], [55, -92], [55, 62], [-55, 62]];
const window = { glass: "#3A4650", frame: TRIM };

export const columbia: LandmarkRecord = {
  id: "low-library-steps",
  version: 2,
  family: "single",
  identity: { wikidata: "Q4733573", osm: ["node/3835410688", "way/274995757", "way/387468092", "way/1504591212", "way/726177750"] },
  anchor: { lat: 40.80783, lon: -73.96213 },
  turnDeg: 29,
  radius: 115,
  datum: 41.6,
  // A satellite building detector took the statue for a five-metre house and a piece of lawn for a larger one.
  // Nothing but steps, grass and the statue has ever stood on this plaza.
  replaces: { ids: [], within: [[[-49, -8], [49, -8], [49, 30], [-49, 30]], SHELL] },
  zones: [
    { ring: [[-50, -86], [50, -86], [50, 36], [-50, 36]], no: ["plants", "paths", "walls"] },
    { ring: [[-36, 30], [36, 30], [36, 43], [-36, 43]], no: ["plants"] },
  ],
  levels: [{ ring: GROUNDS, y: 0, ease: 24 }],
  paint: [{ ring: [[-49, 31], [49, 31], [49, 43], [-49, 43]], ground: "paved" }],
  sun: { bearing: 238, altitude: 44 },
  parts: [
    // The plaza, then three flights with landings between.
    { shape: "flight", foot: [0, 34.8], head: [0, 30.6], half: 30, y0: 0, y1: PLAZA, steps: 9, skin: STEP },
    {
      shape: "terrace", from: [-49.5, -8.4], to: [49.5, 30.6], y0: -0.6, y1: PLAZA, side: GRANITE, top: PAVING,
      beds: mirror([{ from: [22, -6.8], to: [48.4, 9.4] }, { from: [23.4, 11.4], to: [30.4, 17.6] }, { from: [33.2, 11.4], to: [40, 17.6] }, { from: [23.4, 23.2], to: [30.4, 29.4] }, { from: [33.2, 23.2], to: [40, 29.4] }]),
    },
    { shape: "flight", foot: [0, 11], head: [0, 7], half: 20.5, y0: PLAZA, y1: LANDING, steps: 10, skin: STEP },
    { shape: "terrace", from: [-20.5, -2.5], to: [20.5, 7], y0: PLAZA, y1: LANDING, side: GRANITE, top: PAVING },
    { shape: "flight", foot: [0, 0.6], head: [0, -2.5], half: 20.5, y0: LANDING, y1: TERRACE, steps: 10, skin: STEP },
    { shape: "terrace", from: [-20.5, -84], to: [20.5, -2.5], y0: PLAZA, y1: TERRACE, side: GRANITE, top: PAVING },
    ...mirror([{ from: [20.5, -84], to: [44, -8.2] }]).map(({ from, to }) => ({ shape: "terrace" as const, from, to, y0: PLAZA - 1, y1: TERRACE, side: GRANITE, top: PAVING, beds: [{ from: [from[0] + Math.sign(from[0]) * 5.6, -26] as XZ, to: [to[0] - Math.sign(to[0]) * 5, -10.4] as XZ }] })),
    { shape: "flight", foot: [0.3, -8.4], head: [0.3, -19.6], half: 15.2, y0: TERRACE, y1: PORTICO, steps: 26, skin: STEP },
    { shape: "terrace", from: [-31.2, -83], to: [32.2, -19.6], y0: TERRACE, y1: PORTICO, side: GRANITE, top: PAVING },
    // Great blocks either side of the upper flight, carrying bronze bowls. Their tops can be walked out on and off.
    ...[-1, 1].flatMap((s) => [
      { shape: "terrace" as const, from: [0.3 + s * 15.2, -19.7] as XZ, to: [0.3 + s * 18.4, -13.6] as XZ, y0: TERRACE, y1: PORTICO, side: GRANITE, top: { ...GRANITE, finish: "plain" as const } },
      { shape: "terrace" as const, from: [0.3 + s * 15.2, -13.6] as XZ, to: [0.3 + s * 18.4, -8.2] as XZ, y0: TERRACE, y1: 6.2, side: GRANITE, top: { ...GRANITE, finish: "plain" as const } },
      { shape: "turned" as const, at: [0.3 + s * 16.8, -10.9] as XZ, skin: { color: "#6F6248", finish: "bronze" as const }, sides: 24, solid: 0.9, profile: [[0.55, 6.2], [0.5, 6.32], [0.2, 6.45], [0.16, 6.9], [0.3, 7], [0.85, 7.3], [1.02, 7.62], [1.06, 7.7], [0.94, 7.7], [0.6, 7.45], [0.01, 7.4]] as Array<[number, number]> },
      // The fountains on the plaza.
      { shape: "turned" as const, at: [s * 31.8, 20.4] as XZ, skin: { ...GRANITE, finish: "plain" as const }, sides: 40, solid: 3, profile: [[3, PLAZA], [3, 1.9], [2.7, 1.98], [2.62, 1.8]] as Array<[number, number]> },
      { shape: "turned" as const, at: [s * 31.8, 20.4] as XZ, skin: { color: "#7FB6BC", finish: "plain" as const }, sides: 40, profile: [[2.64, 1.8], [0.01, 1.82]] as Array<[number, number]> },
      { shape: "turned" as const, at: [s * 31.8, 20.4] as XZ, skin: { ...GRANITE, finish: "plain" as const }, sides: 24, profile: [[0.35, 1.8], [0.22, 2.3], [0.3, 2.55], [1.05, 2.85], [1.08, 2.95], [0.01, 2.88]] as Array<[number, number]> },
    ]),

    // Pedestal and figure stand apart from each other and from the building behind.
    { shape: "prism", ring: [[-1.75, 0.15], [1.75, 0.15], [1.75, 3.75], [-1.75, 3.75]], y0: LANDING, y1: 3.2, side: { color: "#D9D1C3", finish: "plain" } },
    { shape: "prism", ring: [[-1.15, 0.7], [1.15, 0.7], [1.15, 3.15], [-1.15, 3.15]], y0: 3.2, y1: 4.55, side: { color: "#DDD5C7", finish: "plain" }, solid: false, bands: [{ y: 3.2, h: 0.2, out: 0.2 }, { y: 4.4, h: 0.17, out: 0.14 }] },
    { shape: "sculpt", at: [0, 4.57, 1.85], cell: 0.0215, ops: almaMater(), finish: "bronze" },

    // Low Memorial Library.
    { shape: "prism", ring: LIBRARY, y0: PORTICO, y1: 20.95, side: LIMESTONE, bands: [{ y: PORTICO, h: 1.1, out: 0.3 }, { y: 18.05, h: 0.5, out: 0.12 }, { y: 20.1, h: 0.3, out: 0.45 }, { y: 20.4, h: 0.55, out: 0.85 }] },
    ...[[-16.5, -13.9], [15.3, 17.9]].map(([a, b]) => ({ shape: "prism" as const, ring: [[a, -26.1], [b, -26.1], [b, -21.6], [a, -21.6]] as XZ[], y0: PORTICO, y1: 18.05, side: LIMESTONE })),
    { shape: "prism", ring: [[-16.5, -26.1], [17.9, -26.1], [17.9, -21], [-16.5, -21]], y0: 18.05, y1: 20.95, side: LIMESTONE, solid: false },
    { shape: "colonnade", from: [-13.15, -20.6], to: [14.55, -20.6], count: 10, y0: PORTICO, y1: 18.05, r: 0.58, order: "ionic", skin: TRIM, fluted: true, beam: { h: 2.9, d: 1.7 } },
    { shape: "bays", from: [-12, -26], to: [13.4, -26], count: 5, y0: PORTICO + 0.2, h: 7.6, w: 2.5, arch: false, ...window },
    { shape: "bays", from: [21.8, -33], to: [30.2, -33], count: 2, y0: 10.2, h: 6.4, w: 1.9, arch: true, ...window },
    { shape: "bays", from: [-29.2, -33], to: [-20.5, -33], count: 2, y0: 10.2, h: 6.4, w: 1.9, arch: true, ...window },
    { shape: "bays", from: [30.2, -34], to: [30.2, -66.5], count: 7, y0: 10.2, h: 6.4, w: 2, arch: true, ...window },
    { shape: "bays", from: [-29.2, -66.5], to: [-29.2, -34], count: 7, y0: 10.2, h: 6.4, w: 2, arch: true, ...window },
    // Attic storeys stepping back to the drum and the shallow dome.
    { shape: "prism", ring: [[-15.4, -27], [16.8, -27], [16.8, -34.2], [29, -34.2], [29, -66.2], [16.8, -66.2], [16.8, -79], [-15.4, -79], [-15.4, -66.2], [-28, -66.2], [-28, -34.2], [-15.4, -34.2]], y0: 20.95, y1: 24.3, side: LIMESTONE, solid: false, bands: [{ y: 23.7, h: 0.6, out: 0.35 }] },
    { shape: "prism", ring: [[-14.6, -34], [15.9, -34], [19, -37.2], [19, -63.2], [15.9, -66.4], [-14.6, -66.4], [-17.7, -63.2], [-17.7, -37.2]], y0: 24.3, y1: 30.4, side: LIMESTONE, solid: false, bands: [{ y: 29.6, h: 0.8, out: 0.5 }] },
    { shape: "bays", from: [-8, -34], to: [9.4, -34], count: 1, y0: 24.6, h: 4.6, w: 9.2, arch: true, ...window },
    { shape: "turned", at: [0.65, -50.2], skin: LIMESTONE, sides: 56, profile: [[15.6, 30.4], [15.6, 32.4], [16.1, 32.5], [16.1, 33], [15, 33], [15, 33.8], [14, 33.8], [14, 34.5]] },
    { shape: "turned", at: [0.65, -50.2], skin: { color: "#D8CFBC", finish: "plain" }, sides: 56, profile: [[14, 34.5], [13.2, 35.7], [11.6, 37.1], [9.3, 38.4], [6.4, 39.4], [3.2, 40], [0.01, 40.2]] },
    { shape: "props", kind: "tree_round", at: [[29, TERRACE + 0.1, -13, 1.1], [36, TERRACE + 0.1, -22, 1.2], [-29, TERRACE + 0.1, -14, 1.15], [-36, TERRACE + 0.1, -22, 1.05]], color: "#7FA857", solid: 0.25 },
    { shape: "props", kind: "shrub", at: [[24, PLAZA + 0.1, 8.6, 1], [27, PLAZA + 0.1, 8.6, 1.1], [30, PLAZA + 0.1, 8.6, 1], [33, PLAZA + 0.1, 8.6, 1.1], [36, PLAZA + 0.1, 8.6, 1], [-24, PLAZA + 0.1, 8.6, 1.1], [-27, PLAZA + 0.1, 8.6, 1], [-30, PLAZA + 0.1, 8.6, 1.1], [-33, PLAZA + 0.1, 8.6, 1], [-36, PLAZA + 0.1, 8.6, 1.1]], color: "#6F9A4C" },
  ],
  credits: ["© OpenStreetMap contributors (outline, steps, lawns)", "Figure modelled for Planet Crossing from its published height of 2.538 m"],
};

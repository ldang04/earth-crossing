import { type LandmarkRecord, type Landscape, type Skin, type XZ } from "../kit.ts";

// Frame: x is east, z is south. The overlook follows the paths and steps mapped at Mather Point; everything below the
// rim is the real elevation model, coloured by the canyon's own formations.
const KAIBAB: Skin = { color: "#D8CBB0", finish: "rock" };

/** The point: a tongue of rim rock with a square shoulder where the trail comes down to it. */
const POINT: XZ[] = [[-47, 24], [-44, 9], [-35, 1], [-25, -4.5], [-15, -8.5], [-6, -9.5], [0.5, -5.5], [2, 1.5], [-1.5, 8.5], [-8, 13.5], [-17, 14.5], [-22, 20], [-24, 30], [-36, 36]];
const EDGE = POINT.slice(1, 13);
const rail = EDGE.map(([x, z]) => {
  // A hand's breadth in from the lip.
  const [cx, cz] = [-20, 6];
  const l = Math.sqrt((cx - x) ** 2 + (cz - z) ** 2);
  return [x + ((cx - x) / l) * 1.1, z + ((cz - z) / l) * 1.1] as XZ;
});

export const record: LandmarkRecord = {
  id: "mather-point",
  version: 2,
  family: "landscape",
  identity: { wikidata: "Q49469591", osm: ["node/359248419", "way/1361845575", "way/1361845576"] },
  anchor: { lat: 36.0617, lon: -112.1077 },
  turnDeg: 0,
  radius: 180,
  datum: 2171.2,
  replaces: { ids: [], within: [POINT] },
  zones: [{ ring: POINT, no: ["plants", "paths", "walls"] }, { ring: [[-60, -4], [-20, -14], [8, -12], [8, 20], [-14, 40], [-60, 44]], no: ["trees"] }],
  levels: [{ ring: [[-84, 6], [-50, 4], [-34, 2], [-12, -4], [-2, 0], [-6, 10], [-18, 18], [-16, 44], [8, 66], [30, 82], [30, 100], [-84, 100]], y: 0, ease: 15 }],
  paint: [{ ring: POINT, ground: "sand" }],
  sun: { bearing: 262, altitude: 36 },
  parts: [
    {
      shape: "strata", ring: POINT, top: 0.03, seed: 1540, rough: 1.15, cap: { color: "#CDBFA2", finish: "rock" },
      courses: [
        { h: 0.75, out: 0, color: "#DCD0B6" }, { h: 1.5, out: 0.35, color: "#CDBC98" }, { h: 0.6, out: -0.25, color: "#B7A27E" }, { h: 2.1, out: 0.9, color: "#E0D5BD" },
        { h: 0.9, out: 0.3, color: "#BBA583" }, { h: 2.8, out: 1.7, color: "#D6C7A6" }, { h: 1.2, out: 1.1, color: "#C2A985" }, { h: 3.6, out: 2.9, color: "#DED1B5" },
        { h: 1.6, out: 2.4, color: "#B99F7B" }, { h: 5, out: 4.4, color: "#D2C09B" }, { h: 7, out: 6.5, color: "#C9B189" }, { h: 9, out: 9.5, color: "#CDB992" },
      ],
    },
    { shape: "deck", from: [-46, 14], to: [2, 3], half: 14, y0: 0.05, y1: 0.05 },
    { shape: "guard", line: rail, y: rail.map(() => 0.03), h: 1.08, style: "rail", skin: { color: "#5E5A54", finish: "plain" }, every: 1.9 },
    // Low walls of the same limestone lead people along the rim either side of the point. Each leaves a gap beside the rail,
    // where whoever wants the edge itself can walk out to it.
    { shape: "guard", line: [[-48.5, 7.7], [-52, 6.5], [-62, 7.5], [-74, 8]], y: [0, 0, 0, 0], h: 0.62, style: "wall", skin: { ...KAIBAB, finish: "blocks" }, thick: 0.55 },
    { shape: "guard", line: [[-19.6, 33.5], [-17, 44], [-6, 57], [6, 66]], y: [0, 0, 0, 0], h: 0.62, style: "wall", skin: { ...KAIBAB, finish: "blocks" }, thick: 0.55 },
    { shape: "scatter", ring: [[-43, 12], [-34, 4.5], [-31, 8], [-40, 17]], y: 0, count: 9, size: [0.2, 0.75], skin: KAIBAB, seed: 5 },
    { shape: "scatter", ring: [[-9, 8], [-2.5, 4], [-4, 8.5], [-9, 12]], y: 0, count: 6, size: [0.2, 0.6], skin: KAIBAB, seed: 6 },
    { shape: "props", kind: "tree_conifer", at: [[-50, 0, 20, 0.62], [-56, 0, 14, 0.7], [-48, 0, 31, 0.8], [-27, 0, 41, 0.72], [-58, 0, 27, 0.9]], color: "#5C7A4A", solid: 0.25 },
    { shape: "props", kind: "shrub", at: [[-41, 0, 21, 0.9], [-37.5, 0, 7.6, 0.7], [-26.5, 0, 26, 0.8], [-45.5, 0, 15, 0.8]], color: "#7D8A5C" },
  ],
  credits: ["Elevation: USGS 3DEP via AWS Terrain Tiles", "© OpenStreetMap contributors (paths)", "Formation colours after published USGS stratigraphy"],
};

/** The Grand Canyon from Marble Canyon to the Grand Wash Cliffs, by the usual elevations of its formations near the village. */
export const landscape: Landscape = {
  bounds: { south: 35.75, north: 36.85, west: -113.9, east: -111.6 },
  strata: [
    { to: 1130, color: "#655A54" }, // Vishnu schist
    { to: 1195, color: "#8C735C" }, // Tapeats sandstone
    { to: 1330, color: "#95937A" }, // Bright Angel shale
    { to: 1400, color: "#AC9E82" }, // Muav limestone
    { to: 1560, color: "#B07A62" }, // Redwall limestone
    { to: 1700, color: "#B98468" }, // Supai group
    { to: 1830, color: "#AD7459" },
    { to: 1915, color: "#AC6A52" }, // Hermit shale
    { to: 2015, color: "#E2D3B4" }, // Coconino sandstone
    { to: 2085, color: "#CBB795" }, // Toroweap formation
    { to: 2190, color: "#DDD0B4" }, // Kaibab limestone
  ],
  haze: 0.000075,
  maxSlope: 0.75,
  region: "plateau",
};

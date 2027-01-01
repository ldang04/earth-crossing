import { type LandmarkRecord, type Part, type Skin, type XZ } from "../kit.ts";

// Frame: the tower's own square. The Champ de Mars runs away toward the viewer (+z), the river lies behind (-z).
// Feet, platforms and lawns are where OpenStreetMap maps them; heights are the published ones.
const IRON: Skin = { color: "#8E7558", finish: "plain" };
const STONE: Skin = { color: "#CDBFA6", finish: "blocks" };

const square = (h: number, x = 0, z = 0): XZ[] => [[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]];
const lawn = (z0: number, z1: number, half = 18.5): XZ[] => [[-half, z0], [half, z0], [half, z1], [-half, z1]];

/** Each foot stands on four sloping masonry piers, one under every corner of the leg. */
const feet: Part[] = ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sx, sz]): Part[] => [
  { shape: "prism", ring: square(13, sx * 49, sz * 49), y0: -2.5, y1: 0.7, side: STONE, top: { color: "#D8CCB6", finish: "paving" } },
  ...([[60, 60], [38.6, 60], [60, 38.6], [38.6, 38.6]] as const).map(([x, z]): Part => ({ shape: "prism", ring: square(3.1, sx * x, sz * z), y0: 0.6, y1: 4.4, side: STONE, taper: 0.22, solid: false })),
]);

/** Glazed pavilions between the legs on the first gallery. */
const pavilions: Part[] = ([[0, 24.5, 13, 5], [24.5, 0, 5, 13], [-24.5, 0, 5, 13]] as const).map(([x, z, w, d]): Part => ({
  shape: "prism", ring: [[x - w, z - d], [x + w, z - d], [x + w, z + d], [x - w, z + d]], y0: 57.7, y1: 63.4, side: { color: "#8A4A38", finish: "plain" }, top: { color: "#7B6A55", finish: "plain" }, solid: false,
  bands: [{ y: 62.7, h: 0.7, out: 0.6, skin: IRON }, { y: 57.7, h: 0.8, out: 0.15, skin: IRON }],
}));

export const record: LandmarkRecord = {
  id: "tour-eiffel",
  version: 1,
  family: "open-structure",
  identity: { wikidata: "Q243", osm: ["way/5013364", "way/69034127", "way/69034135", "way/69034179", "way/69034180"] },
  anchor: { lat: 48.8582603, lon: 2.2945008 },
  turnDeg: -45.8,
  radius: 580,
  datum: 40.6,
  replaces: { ids: [], within: [square(72)] },
  zones: [
    { ring: square(66), no: ["plants", "trees", "walls", "paths"] },
    { ring: [[-31, 60], [31, 60], [31, 575], [-31, 575]], no: ["trees", "walls"] },
    { ring: [[-30, -150], [30, -150], [30, -60], [-30, -60]], no: ["trees"] },
  ],
  levels: [{ ring: square(74), y: 0, ease: 40 }, { ring: [[-46, 60], [46, 60], [46, 575], [-46, 575]], y: 0, ease: 34 }],
  paint: [{ ring: square(66), ground: "paved" }, ...[lawn(84, 157), lawn(161, 227), lawn(394, 452), lawn(455, 508), lawn(512, 570)].map((ring) => ({ ring, ground: "lawn" as const }))],
  // An afternoon sun over the visitor's shoulder, so the ironwork shows its depth.
  sun: { bearing: 196, altitude: 44 },
  haze: 0.00028,
  parts: [
    ...feet,
    {
      shape: "ironwork", at: [0, 0], skin: IRON, bar: 0.62,
      legs: [[4, 61.4, 24.4], [28, 47.2, 19.2], [57.6, 34, 14.6], [86, 25.2, 12], [115.7, 18.9, 10], [150, 13.4, 9.2], [186, 9.6, 8.7], [230, 6.9, 6.9], [276, 4.9, 4.9]],
      arch: { r: 37, y: 2, band: 3.6, top: 49 },
      decks: [{ y: 57.6, half: 35.3, well: 13, h: 5.6, rail: 2.6 }, { y: 115.7, half: 20.4, well: 5.5, h: 4, rail: 2.4 }, { y: 276, half: 8.3, well: 1.2, h: 3.4, rail: 2.6 }],
    },
    ...pavilions,
    { shape: "prism", ring: square(11, 0, 0), y0: 115.8, y1: 120.6, side: { color: "#86694A", finish: "plain" }, solid: false, bands: [{ y: 120, h: 0.6, out: 0.8, skin: IRON }] },
    // The top: an enclosed gallery, the little dome over Eiffel's own rooms, then the mast.
    { shape: "prism", ring: square(6.2), y0: 276.1, y1: 281.2, side: { color: "#86694A", finish: "plain" }, solid: false, bands: [{ y: 280.6, h: 0.7, out: 1.1, skin: IRON }] },
    { shape: "prism", ring: square(3.9), y0: 281.2, y1: 287.4, side: IRON, solid: false, taper: 0.2, bands: [{ y: 283.8, h: 0.4, out: 0.5 }] },
    { shape: "turned", at: [0, 0], skin: IRON, sides: 16, profile: [[3.7, 287], [3.5, 289], [2.9, 291.2], [1.9, 293], [1.5, 293.6], [1.5, 296.6], [1.9, 296.8], [1.7, 297.4], [1.05, 298]] },
    { shape: "turned", at: [0, 0], skin: { color: "#9A8264", finish: "plain" }, sides: 10, profile: [[1.05, 298], [0.95, 306], [1.35, 306.1], [1.35, 307], [0.75, 307.2], [0.7, 316], [1, 316.1], [1, 316.8], [0.42, 317], [0.32, 326], [0.1, 330]] },
  ],
  credits: ["© OpenStreetMap contributors (feet, platforms, lawns)", "Ironwork modelled for Planet Crossing from published dimensions"],
};

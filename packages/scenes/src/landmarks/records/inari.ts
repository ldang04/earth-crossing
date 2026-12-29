import { smooth } from "../parts.ts";
import type { LandmarkRecord, XYZ, XZ } from "../types.ts";

// Frame: x is east, z is south, y = 0 where the walk divides. The approach and both tunnels follow the lines mapped in
// OpenStreetMap, whose surveyors also counted the gates: 382 in one tunnel, 396 and three great ones in the other.
const RED = ["#EC6A2C", "#E65F26", "#F07A3A", "#DF5524", "#EA7033"];
const DARK = "#1E1A1B";
const PAVING = { color: "#B9B2A6", finish: "paving" as const };

const APPROACH: XYZ[] = [[-43.3, -12.3, 21], [-23.8, -8.2, 20.6], [-11.8, -5.4, 23.6], [5, -2.2, 31.3], [19.3, -0.25, 38.7], [25.2, 0, 43.4]];
/** The map draws both tunnels from one point; really they open side by side. */
const LEFT: XYZ[] = [[26.2, 0, 42.2], [29.9, 0.3, 45.6], [43.3, 0.9, 58.4], [54.3, 1, 67.8], [60.9, 0.5, 79.6], [68.8, 0.2, 88.9], [75, 0.5, 90], [83.6, 1.1, 90.1]];
const RIGHT: XYZ[] = [[24.1, 0, 44.4], [30.4, 0.3, 52.4], [46.2, 0.6, 75.7], [52.2, 0.3, 82.7], [58, 0.1, 88], [70.3, 0.2, 93.1], [83.4, 1.1, 93.2]];
const END: XYZ[] = [[83, 1.1, 91.7], [90, 1.2, 91.7]];

/** A band either side of a walk. */
const ribbon = (line: XYZ[], half: number): XZ[] => {
  const sides = [-1, 1].map((s) => line.map(([x, , z], i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
    const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
    const l = Math.sqrt(dx * dx + dz * dz);
    return [x - (dz / l) * half * s, z + (dx / l) * half * s] as XZ;
  }));
  return [...sides[0], ...sides[1].reverse()];
};
const WOOD: XZ[] = [[-46, -14], [-10, -20], [30, -6], [62, 14], [96, 40], [128, 74], [122, 112], [84, 134], [44, 126], [14, 98], [-8, 66], [-40, 48]];

const small = { half: 1.1, h: 2.62, r: 0.085, colors: RED, dark: DARK, foot: 0.42, over: 0.2, written: true, closed: true };
const large = { colors: RED, dark: DARK, plaque: false };
/** One gate standing across a walk that heads along `d`. */
const lone = ([x, y, z]: XYZ, d: XZ): XYZ[] => [[x - d[0], y, z - d[1]], [x + d[0], y, z + d[1]]];

export const inari: LandmarkRecord = {
  id: "senbon-torii",
  version: 1,
  family: "route",
  identity: { wikidata: "Q714837", osm: ["way/260121328", "way/377968455", "way/260121354", "way/359847610"] },
  anchor: { lat: 34.96735, lon: 135.7745 },
  turnDeg: 0,
  radius: 225,
  datum: 67.7,
  replaces: { ids: [], within: [ribbon(APPROACH, 4), ribbon(LEFT, 3), ribbon(RIGHT, 3)] },
  zones: [
    ...[ribbon(APPROACH, 3.6), ribbon(LEFT, 2.6), ribbon(RIGHT, 2.6), ribbon(END, 3)].map((ring) => ({ ring, no: ["plants" as const, "paths" as const, "walls" as const] })),
    ...[ribbon(APPROACH, 4.8), ribbon(LEFT, 3.9), ribbon(RIGHT, 3.9)].map((ring) => ({ ring, no: ["trees" as const] })),
  ],
  levels: [],
  grades: [APPROACH, LEFT, RIGHT, END].map((line) => ({ line: smooth(line), half: 20, ease: 16 })),
  paint: [{ ring: WOOD, ground: "wood" }],
  // Tall cedars and broadleaves close on every side: the gates run through a wood, and the light comes down green.
  forests: [{ ring: WOOD, trees: [["conifer", 0.55], ["broad", 0.45]], leaf: ["#5F8F4A", "#6E9C4C", "#527F47", "#7FA850", "#4A7846"] }],
  sun: { bearing: 236, altitude: 50 },
  parts: [
    { shape: "path", line: APPROACH, half: 2, skin: PAVING },
    { shape: "path", line: LEFT, half: 1.35, skin: PAVING },
    { shape: "path", line: RIGHT, half: 1.35, skin: PAVING },
    { shape: "path", line: END, half: 3, skin: PAVING },
    { shape: "gates", line: APPROACH.slice(0, 4), count: 48, half: 1.95, h: 4.7, r: 0.2, foot: 0.75, over: 0.6, written: true, seed: 711, ...large },
    { shape: "gates", line: LEFT, count: 396, seed: 396, ...small },
    { shape: "gates", line: RIGHT, count: 382, seed: 382, ...small },
    // A stone lantern between the two mouths, and one either side, so nobody strays down the gap.
    ...([[25.35, 43.5], [28.6, 40.6], [22.2, 46.5]] as XZ[]).map((at) => ({
      shape: "turned" as const, at, sides: 6, solid: 0.42, skin: { color: "#A9A79B", finish: "rock" as const },
      profile: [[0.42, -0.3], [0.42, 0.16], [0.3, 0.24], [0.17, 0.32], [0.15, 1.02], [0.3, 1.14], [0.33, 1.24], [0.23, 1.26], [0.23, 1.56], [0.46, 1.6], [0.4, 1.68], [0.14, 1.88], [0.09, 1.94], [0.1, 2.02], [0.01, 2.14]] as Array<[number, number]>,
    })),
    // The three great gates of the longer tunnel, at its mouths.
    { shape: "gates", line: lone([25.7, 0, 41.7], [0.73, 0.68]), count: 1, half: 1.22, h: 3.15, r: 0.14, foot: 0.55, over: 0.3, seed: 1, ...large },
    { shape: "gates", line: lone([84.3, 1.1, 90.1], [1, 0]), count: 1, half: 1.22, h: 3.15, r: 0.14, foot: 0.55, over: 0.3, seed: 2, ...large },
    { shape: "gates", line: lone([85.2, 1.1, 90.1], [1, 0]), count: 1, half: 1.22, h: 3.3, r: 0.15, foot: 0.55, over: 0.3, seed: 3, ...large },
    // Single gates mapped elsewhere in the precinct, down to the great one before the tower gate.
    { shape: "gates", line: lone([-198.6, -25.7, 25.5], [1, 0]), count: 1, half: 5.45, h: 10.2, r: 0.5, foot: 1.3, over: 2.1, seed: 4, colors: RED, dark: DARK, plaque: true },
    { shape: "gates", line: lone([-190.7, -24.8, -6.3], [0.57, 0.82]), count: 1, half: 2.45, h: 5, r: 0.23, foot: 0.8, over: 0.9, seed: 5, colors: RED, dark: DARK, plaque: true },
    { shape: "gates", line: lone([-67.8, -18.2, -67], [0, 1]), count: 1, half: 2.1, h: 4.4, r: 0.2, foot: 0.7, over: 0.75, seed: 6, colors: RED, dark: DARK, plaque: true },
  ],
  credits: ["© OpenStreetMap contributors (walks, gate counts, gate positions)", "Gates modelled for Planet Crossing; the writing on them is invented, not real donors' names"],
};

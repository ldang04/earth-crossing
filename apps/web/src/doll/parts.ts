import type * as THREE from "three";
import { Rng } from "@somewhere/shared";
import { blend, carve, ellipsoid, mirror, roundBox, sculpt, sphere, taper, torusY, type Sdf } from "./sdf.ts";

/**
 * Every part is sculpted in the space of the bone it hangs from. Units are metres; the doll is 1.15 m tall.
 * Head pivot sits at the neck, so the skull centre is (0, 0.215, 0).
 */
const cache = new Map<string, THREE.BufferGeometry>();
function part(key: string, make: () => THREE.BufferGeometry) {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
}

const SKULL = ellipsoid(0, 0.215, 0, 0.232, 0.205, 0.208);

export const head = () =>
  part("head", () =>
    sculpt(
      blend(0.05, blend(0.09, SKULL, mirror(ellipsoid(0.1, 0.135, 0.075, 0.115, 0.09, 0.11))), mirror(ellipsoid(0.232, 0.185, -0.005, 0.034, 0.048, 0.034)), taper([0, -0.02, 0], [0, 0.05, 0], 0.062, 0.06)),
      [-0.3, -0.1, -0.25], [0.3, 0.46, 0.25], 0.0125,
    ),
  );

/** Scalp shell with the face opened up. */
const scalp = (grow: number, faceTop: number): Sdf =>
  carve(0.03, ellipsoid(0, 0.225, -0.012, 0.236 + grow, 0.212 + grow, 0.218 + grow), blend(0.05, ellipsoid(0, faceTop - 0.15, 0.24, 0.198, 0.17, 0.2), roundBox(0, -0.06, 0.12, 0.3, 0.1, 0.4, 0.04)));

function strand(points: number[][], ra: number, rb: number): Sdf[] {
  const out: Sdf[] = [];
  const n = points.length - 1;
  for (let i = 0; i < n; i++) out.push(taper(points[i], points[i + 1], ra + ((rb - ra) * i) / n, ra + ((rb - ra) * (i + 1)) / n));
  return out;
}

function fringe(xs: number[], y: number, r: number, lean = 0): Sdf[] {
  return xs.flatMap((x) => {
    const z = Math.sqrt(Math.max(0, 1 - (x / 0.25) ** 2)) * 0.222;
    return strand([[x * 0.45 + lean * 0.5, 0.425, z * 0.45], [x * 0.85, 0.375, z * 0.88], [x + lean * 0.3, y + Math.abs(x) * 0.1, z + 0.006]], r * 1.05, r * 0.72);
  });
}

export function hair(style: number): THREE.BufferGeometry {
  return part(`hair${style}`, () => {
    const rng = new Rng(900 + style);
    const clumps: Sdf[] = [];
    let base: Sdf = scalp(0.022, 0.33);
    let min = [-0.36, -0.16, -0.36];
    let max = [0.36, 0.56, 0.34];
    let k = 0.016;
    if (style === 0 || style === 3 || style === 4 || style === 5) clumps.push(...fringe([-0.165, -0.115, -0.066, -0.02, 0.028, 0.076, 0.124, 0.17], 0.262, 0.036));
    if (style === 0 || style === 3) {
      // Blunt bob, or the same cut worn long.
      const drop = style === 0 ? 0.035 : -0.14;
      const count = 17;
      for (let i = 0; i < count; i++) {
        const a = 0.72 + (i / (count - 1)) * (Math.PI * 2 - 1.44);
        const x = Math.sin(a);
        const z = Math.cos(a);
        const flare = style === 0 ? 1.1 : 1.02;
        clumps.push(...strand([[x * 0.2, 0.33, z * 0.19 - 0.01], [x * 0.25, 0.2, z * 0.235 - 0.01], [x * 0.238 * flare, drop + 0.07, z * 0.222 * flare - 0.01], [x * 0.215 * flare, drop + rng.range(-0.012, 0.012), z * 0.2 * flare - 0.012]], 0.046, 0.03));
      }
      if (style === 3) min = [-0.36, -0.24, -0.36];
    } else if (style === 1) {
      // Thick overlapping petals, like the friend in frame 05.
      k = 0.01;
      const n = 46;
      for (let i = 0; i < n; i++) {
        const v = 1 - (i + 0.5) / n * 1.32;
        const a = i * 2.39996;
        const s = Math.sqrt(Math.max(0, 1 - v * v));
        const d = [Math.cos(a) * s, v, Math.sin(a) * s];
        if (d[2] > 0.42 && d[1] < 0.42) continue;
        if (d[1] < -0.2 && d[2] > -0.1) continue;
        const r = 0.255;
        const tip = [d[0] + Math.cos(a + 0.7) * 0.34, d[1] - 0.34, d[2] + Math.sin(a + 0.7) * 0.34];
        const l = Math.hypot(...tip);
        clumps.push(...strand([[d[0] * r * 0.98, 0.235 + d[1] * r * 0.94, d[2] * r * 0.95 - 0.01], [((d[0] + tip[0] / l) / 2) * r * 1.13, 0.235 + ((d[1] + tip[1] / l) / 2) * r * 1.08, ((d[2] + tip[2] / l) / 2) * r * 1.1 - 0.01], [(tip[0] / l) * r * 1.05, 0.235 + (tip[1] / l) * r * 0.98, (tip[2] / l) * r * 1.02 - 0.008]], 0.05, 0.022));
      }
      clumps.push(...fringe([-0.15, -0.08, -0.01, 0.065, 0.135], 0.315, 0.043, 0.05));
    } else if (style === 2) {
      // Short crop swept to one side.
      base = scalp(0.014, 0.35);
      for (let i = 0; i < 9; i++) {
        const t = i / 8;
        const x = -0.17 + t * 0.35;
        clumps.push(...strand([[-0.13 + t * 0.12, 0.415, 0.02 - t * 0.03], [x * 0.75, 0.445 - Math.abs(x) * 0.25, 0.12], [x + 0.035, 0.365 - t * 0.045, 0.2 - Math.abs(x) * 0.32]], 0.047, 0.026));
      }
      for (let i = 0; i < 12; i++) {
        const a = 1.25 + (i / 11) * (Math.PI * 2 - 2.5);
        clumps.push(...strand([[Math.sin(a) * 0.2, 0.32, Math.cos(a) * 0.19], [Math.sin(a) * 0.243, 0.21, Math.cos(a) * 0.226], [Math.sin(a) * 0.225, 0.115, Math.cos(a) * 0.21]], 0.04, 0.02));
      }
    } else if (style === 6) {
      // Centre parting, poker straight, blunt across the ends.
      k = 0.013;
      const count = 23;
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const a = 0.56 + t * (Math.PI * 2 - 1.12);
        const x = Math.sin(a);
        const z = Math.cos(a);
        clumps.push(...strand([[x * 0.17, 0.37, z * 0.16], [x * 0.233, 0.21, z * 0.22], [x * 0.236, 0.02, z * 0.222], [x * 0.231, -0.235, z * 0.218]], 0.046, 0.033));
      }
      // The two lengths that fall from the parting and frame the face.
      for (const s of [-1, 1]) {
        clumps.push(...strand([[s * 0.015, 0.432, 0.04], [s * 0.1, 0.405, 0.15], [s * 0.168, 0.315, 0.193], [s * 0.196, 0.15, 0.185]], 0.042, 0.03));
      }
      min = [-0.36, -0.3, -0.36];
    } else if (style === 7) {
      // Two plaits, tied off at the ends.
      clumps.push(...fringe([-0.15, -0.09, -0.03, 0.03, 0.09, 0.15], 0.272, 0.038));
      for (let i = 0; i < 13; i++) {
        const a = 1.0 + (i / 12) * (Math.PI * 2 - 2);
        clumps.push(...strand([[Math.sin(a) * 0.2, 0.33, Math.cos(a) * 0.19], [Math.sin(a) * 0.243, 0.23, Math.cos(a) * 0.228], [Math.sin(a) * 0.228, 0.13, Math.cos(a) * 0.212]], 0.042, 0.024));
      }
      for (const s of [-1, 1]) {
        const n = 8;
        for (let i = 0; i < n; i++) {
          const t = i / (n - 1);
          // Alternating lobes read as a plait once the clumps melt together.
          const lean = (i % 2 ? 1 : -1) * 0.013 * (1 - t);
          clumps.push(ellipsoid(s * (0.2 - t * 0.035) + lean, 0.14 - t * 0.33, -0.01 - t * 0.03 + lean * 0.4, 0.052 - t * 0.022, 0.034 - t * 0.01, 0.05 - t * 0.021));
        }
        clumps.push(torusY(s * 0.166, -0.178, -0.037, 0.026, 0.012));
      }
      min = [-0.36, -0.28, -0.36];
    } else if (style === 8) {
      // Loose shoulder-length waves.
      k = 0.014;
      clumps.push(...fringe([-0.17, -0.112, -0.05, 0.016, 0.085, 0.155], 0.268, 0.04, -0.02));
      const count = 19;
      for (let i = 0; i < count; i++) {
        const a = 0.84 + (i / (count - 1)) * (Math.PI * 2 - 1.68);
        const x = Math.sin(a);
        const z = Math.cos(a);
        const wave = (u: number) => 1 + Math.sin(u * 7.4 + i * 0.8) * 0.11;
        clumps.push(...strand([[x * 0.19, 0.33, z * 0.18], [x * 0.248 * wave(0.3), 0.19, z * 0.235 * wave(0.3)], [x * 0.236 * wave(0.6), 0.04, z * 0.224 * wave(0.6)], [x * 0.262 * wave(0.9), -0.1, z * 0.248 * wave(0.9)], [x * 0.222, -0.198, z * 0.212]], 0.05, 0.028));
      }
      min = [-0.4, -0.28, -0.4];
      max = [0.4, 0.56, 0.38];
    } else {
      for (let i = 0; i < 14; i++) {
        const a = 1.1 + (i / 13) * (Math.PI * 2 - 2.2);
        const up = style === 4 ? [Math.sign(Math.sin(a) || 1) * 0.13, 0.4, -0.05] : [0, 0.34, -0.2];
        clumps.push(...strand([[Math.sin(a) * 0.235, 0.12, Math.cos(a) * 0.215], [Math.sin(a) * 0.252, 0.24, Math.cos(a) * 0.232], up], 0.034, 0.05));
      }
      clumps.push(...strand([[0.2, 0.3, 0.1], [0.232, 0.19, 0.1], [0.222, 0.08, 0.092]], 0.03, 0.014), ...strand([[-0.2, 0.3, 0.1], [-0.232, 0.19, 0.1], [-0.222, 0.08, 0.092]], 0.03, 0.014));
      if (style === 4) {
        for (const s of [-1, 1]) {
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            clumps.push(taper([s * 0.17 + Math.cos(a) * 0.028, 0.47 + Math.sin(a) * 0.028, -0.09], [s * 0.18 + Math.cos(a + 1.3) * 0.062, 0.485 + Math.sin(a + 1.3) * 0.062, -0.03], 0.043, 0.03));
          }
          clumps.push(sphere(s * 0.175, 0.48, -0.05, 0.066));
        }
        max = [0.36, 0.62, 0.34];
      } else {
        for (let i = 0; i < 5; i++) {
          const o = (i - 2) * 0.026;
          clumps.push(...strand([[o * 0.5, 0.36, -0.235], [o * 1.5, 0.34, -0.33], [o * 1.9, 0.18, -0.355 - Math.abs(o) * 0.3], [o * 0.9, 0.0 + Math.abs(o) * 0.8, -0.3]], 0.042, 0.018));
        }
        clumps.push(torusY(0, 0.355, -0.24, 0.03, 0.02));
        min = [-0.36, -0.16, -0.44];
      }
    }
    return sculpt(blend(k, base, ...clumps), min, max, 0.0115);
  });
}

export type Piece = { geometry: THREE.BufferGeometry; color: string; pattern: number; gloss?: number };
export const PATTERN = { plain: 0, cable: 1, rib: 2, denim: 3, nylon: 4, hair: 5, leather: 6, cotton: 7, stripes: 8, rubber: 9, straw: 10, party: 11, skin: 12 } as const;

const p = (key: string, f: () => Sdf, min: number[], max: number[], cell = 0.0115) => part(key, () => sculpt(f(), min, max, cell));
const BOX = { torso: [[-0.24, -0.1, -0.22], [0.24, 0.42, 0.22]], arm: [[-0.1, -0.22, -0.1], [0.1, 0.1, 0.1]], leg: [[-0.12, -0.2, -0.13], [0.12, 0.1, 0.13]], foot: [[-0.11, -0.12, -0.12], [0.11, 0.1, 0.2]] } as const;
const piece = (key: string, box: keyof typeof BOX, f: () => Sdf, color: string, pattern: number, gloss = 0, cell?: number): Piece => ({ geometry: p(key, f, [...BOX[box][0]], [...BOX[box][1]], cell), color, pattern, gloss });

export type Outfit = { torso: Piece[]; upperArm: Piece[]; foreArm: Piece[]; thigh: Piece[]; shin: Piece[]; foot: Piece[] };

const ochre = "#D9992F";
const boot = (color = ochre, sole = "#5A3C2A", lace = "#8E4B2C"): Piece[] => [
  piece("bootFit", "foot", () => blend(0.03, ellipsoid(0, -0.03, 0.045, 0.071, 0.052, 0.098), taper([0, -0.01, -0.004], [0, 0.028, -0.004], 0.058, 0.056), torusY(0, 0.03, -0.004, 0.046, 0.014)), color, PATTERN.leather, 0.15),
  piece("sole", "foot", () => roundBox(0, -0.076, 0.036, 0.073, 0.02, 0.107, 0.019), sole, PATTERN.rubber),
  piece("laces", "foot", () => blend(0.004, ...[0, 1, 2].map((i) => taper([-0.026, 0.018 - i * 0.015, 0.066 + i * 0.02], [0.026, 0.018 - i * 0.015, 0.066 + i * 0.02], 0.0075, 0.0075))), lace, PATTERN.plain, 0, 0.007),
];
const trousers = (key: string, color: string, pattern: number, cuff: string | null): Pick<Outfit, "thigh" | "shin"> => ({
  thigh: [piece(`${key}T`, "leg", () => blend(0.03, taper([0, 0.02, 0], [0, -0.13, 0], 0.083, 0.076), sphere(0, 0.02, -0.008, 0.086)), color, pattern)],
  shin: [
    piece(`${key}S`, "leg", () => taper([0, 0.005, 0], [0, -0.075, 0], 0.075, 0.077), color, pattern),
    ...(cuff ? [piece(`${key}C`, "leg", () => blend(0.01, torusY(0, -0.078, 0, 0.061, 0.026), torusY(0, -0.1, 0, 0.061, 0.022)), cuff, pattern)] : []),
  ],
});

export function outfit(kind: number): Outfit {
  if (kind === 1) {
    const blue = "#33499C";
    const tubes = () => blend(0.02, ...[0.02, 0.095, 0.17, 0.24].map((y, i) => ellipsoid(0, y, 0, 0.17 - i * 0.008, 0.056, 0.135 - i * 0.005)), ellipsoid(0, 0.12, 0, 0.135, 0.16, 0.11));
    return {
      torso: [
        piece("puffT", "torso", tubes, blue, PATTERN.nylon, 0.35),
        piece("puffHood", "torso", () => carve(0.02, blend(0.03, torusY(0, 0.3, -0.03, 0.115, 0.05, 0.95), ellipsoid(0, 0.27, -0.13, 0.13, 0.085, 0.07)), sphere(0, 0.42, 0.03, 0.1)), "#2B3E8A", PATTERN.nylon, 0.35),
        piece("puffZip", "torso", () => taper([0, -0.03, 0.137], [0, 0.26, 0.128], 0.009, 0.009), "#D9B06A", PATTERN.leather, 0.7, 0.007),
        piece("puffCord", "torso", () => mirror(taper([0.05, 0.27, 0.13], [0.056, 0.17, 0.142], 0.008, 0.0095)), "#EFE3CB", PATTERN.plain, 0, 0.007),
      ],
      upperArm: [piece("puffU", "arm", () => blend(0.014, sphere(0, -0.005, 0, 0.074), ellipsoid(0, -0.075, 0, 0.069, 0.052, 0.069)), blue, PATTERN.nylon, 0.35)],
      foreArm: [piece("puffF", "arm", () => blend(0.014, ellipsoid(0, -0.012, 0, 0.066, 0.05, 0.066), ellipsoid(0, -0.072, 0, 0.061, 0.042, 0.061), torusY(0, -0.108, 0, 0.036, 0.016)), blue, PATTERN.nylon, 0.35)],
      ...trousers("dark", "#4A4038", PATTERN.cotton, "#554A40"),
      foot: boot(),
    };
  }
  if (kind === 2) {
    const yellow = "#EFB52F";
    return {
      torso: [
        piece("rainT", "torso", () => blend(0.04, taper([0, 0.25, 0], [0, 0.02, 0], 0.115, 0.17), torusY(0, -0.045, 0, 0.152, 0.024, 0.9)), yellow, PATTERN.rubber, 0.45),
        piece("rainHood", "torso", () => carve(0.02, blend(0.03, torusY(0, 0.3, -0.02, 0.105, 0.04), ellipsoid(0, 0.25, -0.13, 0.115, 0.1, 0.06)), sphere(0, 0.42, 0.03, 0.095)), "#E3A524", PATTERN.rubber, 0.45),
        piece("rainPocket", "torso", () => mirror(roundBox(0.085, 0.03, 0.145, 0.042, 0.034, 0.016, 0.014)), "#E3A524", PATTERN.rubber, 0.45),
        piece("rainButtons", "torso", () => blend(0.001, ...[0.21, 0.14, 0.07].map((y) => ellipsoid(0, y, 0.128 + (0.21 - y) * 0.2, 0.016, 0.016, 0.009))), "#7A4B2C", PATTERN.leather, 0.5, 0.006),
      ],
      upperArm: [piece("rainU", "arm", () => blend(0.03, sphere(0, -0.005, 0, 0.068), taper([0, -0.03, 0], [0, -0.1, 0], 0.062, 0.058)), yellow, PATTERN.rubber, 0.45)],
      foreArm: [piece("rainF", "arm", () => blend(0.02, taper([0, 0, 0], [0, -0.09, 0], 0.058, 0.06), torusY(0, -0.1, 0, 0.048, 0.017)), yellow, PATTERN.rubber, 0.45)],
      ...trousers("teal", "#3F6E6C", PATTERN.cotton, null),
      foot: [
        piece("welly", "foot", () => blend(0.035, ellipsoid(0, -0.03, 0.043, 0.07, 0.054, 0.096), taper([0, -0.01, -0.012], [0, 0.08, -0.012], 0.062, 0.07)), "#C8463A", PATTERN.rubber, 0.6),
        piece("sole", "foot", () => roundBox(0, -0.076, 0.036, 0.073, 0.02, 0.107, 0.019), "#F1E3CC", PATTERN.rubber),
      ],
    };
  }
  if (kind === 3) {
    const denim = "#4E7396";
    return {
      torso: [
        piece("teeT", "torso", () => blend(0.04, ellipsoid(0, 0.15, 0, 0.142, 0.165, 0.112), torusY(0, 0.295, 0, 0.062, 0.02)), "#F3E8D4", PATTERN.stripes),
        piece("bib", "torso", () => blend(0.025, carve(0.01, ellipsoid(0, 0.08, 0, 0.158, 0.17, 0.129), roundBox(0, 0.29, 0, 0.3, 0.17, 0.3, 0.01)), roundBox(0, 0.15, 0.108, 0.078, 0.075, 0.018, 0.017)), denim, PATTERN.denim),
        piece("straps", "torso", () => mirror(blend(0.008, taper([0.07, 0.215, 0.118], [0.082, 0.295, 0.055], 0.016, 0.016), taper([0.082, 0.295, 0.055], [0.078, 0.29, -0.06], 0.016, 0.016), taper([0.078, 0.29, -0.06], [0.05, 0.12, -0.125], 0.016, 0.016))), "#466A8C", PATTERN.denim, 0, 0.009),
        piece("buckle", "torso", () => mirror(ellipsoid(0.069, 0.208, 0.132, 0.0145, 0.0145, 0.009)), "#E3B65A", PATTERN.leather, 0.8, 0.006),
      ],
      upperArm: [piece("teeU", "arm", () => blend(0.03, sphere(0, -0.005, 0, 0.064), taper([0, -0.03, 0], [0, -0.1, 0], 0.058, 0.055)), "#F3E8D4", PATTERN.stripes)],
      foreArm: [piece("teeF", "arm", () => blend(0.02, taper([0, 0, 0], [0, -0.085, 0], 0.055, 0.05), torusY(0, -0.1, 0, 0.038, 0.016)), "#F3E8D4", PATTERN.stripes)],
      ...trousers("denim", denim, PATTERN.denim, "#A9C0D2"),
      foot: [
        piece("sneaker", "foot", () => blend(0.035, ellipsoid(0, -0.032, 0.045, 0.069, 0.049, 0.097), taper([0, -0.01, -0.012], [0, 0.025, -0.012], 0.058, 0.056)), "#C8503F", PATTERN.cotton),
        piece("sole", "foot", () => roundBox(0, -0.076, 0.036, 0.073, 0.02, 0.107, 0.019), "#F6EEDF", PATTERN.rubber),
        piece("laces", "foot", () => blend(0.004, ...[0, 1, 2].map((i) => taper([-0.026, 0.018 - i * 0.015, 0.066 + i * 0.02], [0.026, 0.018 - i * 0.015, 0.066 + i * 0.02], 0.0075, 0.0075))), "#FFF8EA", PATTERN.plain, 0, 0.007),
      ],
    };
  }
  if (kind === 4) {
    // Slightly oversized black sweater, smooth, and blue jeans.
    const ink = "#26252B";
    return {
      torso: [
        piece("noirLongT", "torso", () => carve(0.012, blend(0.05, ellipsoid(0, 0.14, 0, 0.174, 0.168, 0.136), ellipsoid(0, 0.02, 0, 0.17, 0.09, 0.132)), roundBox(0, -0.078, 0, 0.3, 0.078, 0.3, 0.01)), ink, PATTERN.cotton),
        piece("noirCollar", "torso", () => carve(0.02, blend(0.03, torusY(0, 0.3, -0.02, 0.108, 0.042, 0.95), ellipsoid(0, 0.275, -0.1, 0.12, 0.07, 0.055)), sphere(0, 0.42, 0.03, 0.1)), ink, PATTERN.cotton),
      ],
      upperArm: [piece("noirSoftU", "arm", () => blend(0.028, sphere(0, -0.006, 0, 0.08), ellipsoid(0, -0.072, 0, 0.074, 0.055, 0.074)), ink, PATTERN.cotton)],
      foreArm: [piece("noirSoftF", "arm", () => blend(0.022, ellipsoid(0, -0.014, 0, 0.07, 0.052, 0.07), ellipsoid(0, -0.07, 0, 0.066, 0.044, 0.066), torusY(0, -0.1, 0, 0.04, 0.018)), ink, PATTERN.cotton)],
      ...trousers("noirJean", "#4C668E", PATTERN.denim, "#8CA3BF"),
      foot: boot("#19181D", "#101014", "#53525A"),
    };
  }
  if (kind === 5) {
    const plum = "#8C4A6B";
    return {
      torso: [
        piece("dressT", "torso", () => blend(0.05, ellipsoid(0, 0.185, 0, 0.144, 0.15, 0.114), taper([0, 0.1, 0], [0, -0.02, 0], 0.12, 0.168)), plum, PATTERN.cotton),
        piece("dressHem", "torso", () => torusY(0, -0.062, 0, 0.158, 0.023, 0.98), "#78405C", PATTERN.cotton),
        piece("dressCollar", "torso", () => blend(0.015, torusY(0, 0.288, 0, 0.07, 0.024, 1.05), torusY(0, 0.312, 0, 0.068, 0.018, 1.05)), "#F6EFE0", PATTERN.cotton),
        piece("dressSash", "torso", () => torusY(0, 0.085, 0, 0.126, 0.019, 0.93), "#E8B957", PATTERN.cotton),
        piece("dressBow", "torso", () => mirror(blend(0.012, ellipsoid(0.042, 0.09, -0.112, 0.038, 0.029, 0.02), taper([0.01, 0.076, -0.122], [0.028, 0.025, -0.13], 0.011, 0.008))), "#E8B957", PATTERN.cotton, 0, 0.008),
      ],
      upperArm: [piece("dressU", "arm", () => blend(0.02, sphere(0, -0.005, 0, 0.078), ellipsoid(0, -0.062, 0, 0.07, 0.042, 0.07)), plum, PATTERN.cotton)],
      foreArm: [piece("dressF", "arm", () => blend(0.02, taper([0, 0, 0], [0, -0.08, 0], 0.058, 0.052), torusY(0, -0.1, 0, 0.036, 0.016)), plum, PATTERN.cotton)],
      ...trousers("tights", "#4C4158", PATTERN.rib, null),
      foot: [
        piece("maryJane", "foot", () => blend(0.03, ellipsoid(0, -0.034, 0.042, 0.068, 0.046, 0.091), taper([0, -0.012, -0.012], [0, 0.016, -0.012], 0.058, 0.053)), "#5E2F3C", PATTERN.leather, 0.4),
        piece("maryStrap", "foot", () => taper([-0.062, 0.014, 0.002], [0.062, 0.014, 0.002], 0.009, 0.009), "#5E2F3C", PATTERN.leather, 0.4, 0.007),
        piece("sole", "foot", () => roundBox(0, -0.076, 0.036, 0.073, 0.02, 0.107, 0.019), "#F1E3CC", PATTERN.rubber),
      ],
    };
  }
  const cream = "#F2E4C8";
  const leather = "#9A5730";
  return {
    torso: [
      // Wider than the hips at the bottom and cut off level, so the hem runs straight round and no jeans show through above it.
      piece("knitStraightT", "torso", () => carve(0.014, blend(0.05, ellipsoid(0, 0.13, 0, 0.163, 0.165, 0.128), ellipsoid(0, -0.01, 0, 0.177, 0.1, 0.137)), roundBox(0, -0.138, 0, 0.3, 0.1, 0.3, 0.01)), cream, PATTERN.cable),
      piece("knitN", "torso", () => blend(0.015, torusY(0, 0.283, 0, 0.066, 0.034), torusY(0, 0.312, 0, 0.066, 0.028)), cream, PATTERN.rib),
      piece("pack", "torso", () => blend(0.02, roundBox(0, 0.12, -0.175, 0.112, 0.125, 0.058, 0.045), roundBox(0, 0.062, -0.232, 0.076, 0.056, 0.026, 0.024)), leather, PATTERN.leather, 0.2),
      piece("packFlap", "torso", () => blend(0.02, ellipsoid(0, 0.2, -0.178, 0.12, 0.066, 0.073), taper([-0.03, 0.26, -0.15], [0.03, 0.26, -0.15], 0.011, 0.011)), "#87482A", PATTERN.leather, 0.2),
      piece("packStrapsRound", "torso", () => mirror(blend(0.008, ...strand([[0.088, 0.25, -0.13], [0.108, 0.295, -0.02], [0.107, 0.23, 0.108], [0.122, 0.115, 0.104], [0.163, 0.05, 0.062], [0.18, 0.035, -0.012], [0.14, 0.025, -0.11], [0.1, 0.02, -0.15]], 0.0165, 0.0165))), "#87482A", PATTERN.leather, 0.2, 0.0095),
      piece("packBuckle", "torso", () => mirror(roundBox(0.036, 0.135, -0.252, 0.011, 0.016, 0.008, 0.005)), "#E3B65A", PATTERN.leather, 0.8, 0.006),
    ],
    upperArm: [piece("knitU", "arm", () => blend(0.03, sphere(0, -0.008, 0, 0.072), taper([0, -0.03, 0], [0, -0.1, 0], 0.068, 0.068)), cream, PATTERN.cable)],
    foreArm: [piece("knitF", "arm", () => blend(0.02, taper([0, 0, 0], [0, -0.065, 0], 0.068, 0.066), torusY(0, -0.1, 0, 0.037, 0.021)), cream, PATTERN.cable)],
    ...trousers("jean", "#4C668E", PATTERN.denim, "#8CA3BF"),
    foot: boot(),
  };
}

export const hand = () => p("hand", () => blend(0.022, ellipsoid(0, -0.03, 0, 0.04, 0.047, 0.043), taper([0, -0.02, 0.03], [0, -0.042, 0.053], 0.018, 0.015)), [-0.09, -0.12, -0.09], [0.09, 0.05, 0.1], 0.009);

export type Hat = { pieces: Piece[]; /** Hair above this head-space height is hidden. */ clip: number; tilt: number; /** Pushed back on the head, so the fringe shows. */ lean?: number };

export function hat(kind: number): Hat | null {
  const B: [number[], number[]] = [[-0.42, 0.1, -0.42], [0.42, 0.78, 0.42]];
  const h = (key: string, f: () => Sdf, color: string, pattern: number, gloss = 0, cell = 0.0125): Piece => ({ geometry: p(key, f, B[0], B[1], cell), color, pattern, gloss });
  if (kind === 1) {
    const red = "#C9574C";
    return {
      clip: 0.336,
      tilt: -0.14,
      lean: 0.13,
      pieces: [
        h("beanie", () => carve(0.01, blend(0.05, ellipsoid(0, 0.375, -0.025, 0.268, 0.2, 0.255), ellipsoid(0, 0.5, -0.05, 0.16, 0.09, 0.15)), roundBox(0, 0.12, 0, 0.5, 0.2, 0.5, 0.01)), red, PATTERN.rib),
        h("cuff", () => blend(0.02, torusY(0, 0.335, -0.018, 0.237, 0.04, 0.95), torusY(0, 0.365, -0.018, 0.236, 0.037, 0.95)), "#C04C42", PATTERN.rib),
        h("star", () => blend(0.012, taper([-0.03, 0.352, 0.246], [0.03, 0.352, 0.246], 0.007, 0.007), taper([0, 0.32, 0.246], [0, 0.386, 0.244], 0.0075, 0.007), sphere(0, 0.352, 0.246, 0.012)), "#FFF4DC", PATTERN.plain, 0, 0.006),
      ],
    };
  }
  if (kind === 2) {
    return {
      clip: 0.36,
      tilt: 0.1,
      pieces: [
        h("strawTop", () => carve(0.01, ellipsoid(0, 0.385, -0.02, 0.236, 0.18, 0.226), roundBox(0, 0.17, 0, 0.5, 0.2, 0.5, 0.01)), "#E6C27A", PATTERN.straw),
        h("strawBrim", () => ellipsoid(0, 0.378, -0.02, 0.4, 0.024, 0.385), "#E2BB70", PATTERN.straw),
        h("strawBand", () => torusY(0, 0.41, -0.02, 0.225, 0.022, 0.96), "#C8503F", PATTERN.cotton),
      ],
    };
  }
  if (kind === 3) {
    return {
      clip: 9,
      tilt: 0,
      pieces: [
        h("party", () => { const cone = taper([0.05, 0.4, -0.01], [0.11, 0.64, -0.03], 0.1, 0.012); return carve(0.008, cone, roundBox(0, 0.2, 0, 0.5, 0.215, 0.5, 0.01)); }, "#F0BC45", PATTERN.party),
        h("pom", () => blend(0.012, ...Array.from({ length: 9 }, (_, i) => sphere(0.113 + Math.cos(i * 2.4) * 0.018 * Math.sin(i), 0.655 + Math.cos(i * 1.7) * 0.018, -0.032 + Math.sin(i * 2.4) * 0.018, 0.02))), "#F6D77F", PATTERN.plain, 0, 0.0085),
      ],
    };
  }
  if (kind === 4) {
    return {
      clip: 9,
      tilt: 0,
      pieces: [
        h("catEar", () => mirror(blend(0.022, taper([0.112, 0.385, 0.012], [0.148, 0.545, -0.012], 0.072, 0.022), ellipsoid(0.114, 0.412, 0.008, 0.078, 0.052, 0.042))), "#2B2220", PATTERN.cotton),
        h("catInner", () => mirror(blend(0.01, taper([0.114, 0.418, 0.032], [0.142, 0.52, 0.01], 0.04, 0.012), ellipsoid(0.116, 0.43, 0.03, 0.042, 0.03, 0.016))), "#E8A0A4", PATTERN.plain, 0, 0.008),
      ],
    };
  }
  return null;
}

import { Rng, type LandmarkRecord, type Part, type SculptOp, type Skin, type XYZ, type XZ } from "../kit.ts";

// Everything below is written in one survey frame: metres east (x) and south (z) of 29.9792, 31.1342, the middle of
// Khufu's pyramid, which is how the outlines in OpenStreetMap were measured. `at` carries it to the anchor, which lies
// between the monuments. Heights are metres above y = 0, sixty metres over the sea.
const [CX, CZ] = [-279.87, 465.58];
const at = (x: number, z: number): XZ => [x - CX, z - CZ];
const box = (x0: number, x1: number, z0: number, z1: number): XZ[] => [at(x0, z0), at(x1, z0), at(x1, z1), at(x0, z1)];

const rock = (color: string): Skin => ({ color, finish: "rock" });
const blocks = (color: string): Skin => ({ color, finish: "blocks" });

const LEVEL = { khufu: 1, khafre: 11, temple: 10, menkaure: 12.5, queens: 11, pit: -40, valley: -42 };

// ---------------------------------------------------------------- pyramids

type Course = { y: number; h: number; skin: Skin; top: Skin };
type Pyramid = {
  c: XZ;
  y: number;
  /** Half the side of the finished pyramid at the ground, and the height its faces would meet at. */
  half: readonly [number, number];
  apex: number;
  courses: Course[];
  seed: number;
  /** How far the stripped core lies behind the finished face, and how uneven its courses are. */
  back: number;
  rough: (y: number) => number;
  /** Where the smooth casing still sits, by side and place along it. */
  cased?: (y: number, u: number) => boolean;
  step?: number;
  /** A hole broken into the north side: middle, half width and depth at a height. */
  hole?: (y: number) => readonly [x: number, w: number, d: number] | null;
  /** Heights between which the core stands further back, to leave room for that hole: from, to, from, to. */
  open?: number[];
  /** Courses that overhang the one below and need an underside. */
  over?: (y: number) => boolean;
};

/** One ring per course of stone, every corner worn differently, round a plain dark core that also stops walkers. */
function pyramid(p: Pyramid): Part[] {
  const r = new Rng(p.seed);
  const [cx, cz] = p.c;
  const parts: Part[] = p.courses.map(({ y, h, skin, top }) => {
    const k = 1 - y / p.apex;
    const wear = p.rough(y);
    const ring: XZ[] = [];
    let smooth = 0;
    for (let side = 0; side < 4; side++) {
      const [along, out] = side % 2 ? [p.half[1] * k, p.half[0] * k] : [p.half[0] * k, p.half[1] * k];
      const n = Math.max(2, Math.round((along * 2) / (p.step ?? 7)));
      const spots: Array<readonly [number, number]> = [];
      const hole = side === 0 ? p.hole?.(y) : null;
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const cased = p.cased?.(y, side + u) ?? false;
        if (cased) smooth++;
        const end = i === 0 || i === n;
        const s = (u * 2 - 1) * along + (end || cased ? 0 : r.range(-0.3, 0.3) * ((along * 2) / n));
        const d = cased ? r.range(0, 0.07) : p.back + r.range(-0.42, 0.4) * wear;
        // A corner is where blocks are lost first.
        const cut = end ? (cased ? 0.12 : r.range(0.15, 1.3) * wear) : 0;
        if (hole && Math.abs(s - hole[0]) < hole[1] + 0.8) continue;
        const trim = cased ? 0 : p.back;
        spots.push([end ? s - Math.sign(s) * (cut + trim) : s, d]);
      }
      if (hole) {
        const [x, w, deep] = hole;
        spots.push([x - w, p.back], [x - w * 0.7, p.back + deep], [x + w * 0.7, p.back + deep * r.range(0.8, 1)], [x + w, p.back]);
        spots.sort((a, b) => a[0] - b[0]);
      }
      for (const [s, d] of spots) {
        const o = out - d;
        ring.push(side === 0 ? at(cx + s, cz - o) : side === 1 ? at(cx + o, cz + s) : side === 2 ? at(cx - s, cz + o) : at(cx - o, cz - s));
      }
    }
    return { shape: "prism", ring, y0: p.y + y, y1: p.y + y + h, side: skin, top, solid: false, taper: smooth > 6 ? h / (p.apex - y) : 0, bands: p.over?.(y) ? [{ y: p.y + y, h: 0.02, out: 0 }] : undefined } as Part;
  });
  const last = p.courses[p.courses.length - 1];
  const core = (y: number, by: number): XZ[] => { const k = 1 - y / p.apex; return box(cx - p.half[0] * k + by, cx + p.half[0] * k - by, cz - p.half[1] * k + by, cz + p.half[1] * k - by); };
  const levels = [0, ...(p.open ?? []), last.y];
  levels.slice(1).forEach((y1, i) => {
    const y0 = levels[i];
    const by = p.back + (i % 2 ? 7.5 : 1.05 * Math.max(0.9, p.rough(y0)));
    const w = (y: number) => p.half[0] * (1 - y / p.apex) - by;
    parts.push({ shape: "prism", ring: core(y0, by), y0: p.y + y0 - (i ? 0 : 3), y1: p.y + y1, side: p.courses[(i * 3) % 5].skin, solid: false, taper: 1 - Math.max(0.2, w(y1)) / w(y0) });
  });
  // Nobody climbs the pyramids: the lowest courses are solid.
  parts.push({ shape: "prism", ring: core(0, p.back - 0.2), y0: p.y - 3, y1: p.y + p.courses[0].h - 0.05, side: p.courses[0].skin, top: p.courses[0].top });
  return parts;
}

/** Course heights that shrink on the way up, uneven as the real ones are, adding up to `total`. */
function heights(count: number, total: number, low: number, high: number, seed: number): number[] {
  const r = new Rng(seed);
  const raw = Array.from({ length: count }, (_, i) => (low + (high - low) * Math.min(1, (i / count) * 1.5)) * r.range(0.86, 1.16) * (i % 37 === 34 ? 1.5 : 1));
  const k = total / raw.reduce((a, b) => a + b, 0);
  return raw.map((h) => h * k);
}
function lay(hs: number[], tone: (y: number, r: Rng) => Skin, seed: number): Course[] {
  const r = new Rng(seed);
  let y = 0;
  return hs.map((h) => {
    const skin = tone(y, r);
    const c = { y, h, skin, top: skin };
    y += h;
    return c;
  });
}

const Q = LEVEL.menkaure;
const KHUFU: XZ = [1.3, 4.1];
const KHAFRE: XZ = [-334, 355.8];
const MENKAURE: XZ = [-573, 741.8];

const khufu = pyramid({
  c: KHUFU, y: LEVEL.khufu, half: [115.15, 115.15], apex: 146.6, seed: 2560, back: 1.3, rough: () => 0.7,
  // 203 courses are left of about 210; the lowest is 1.49 m high, those near the top just over half a metre.
  courses: lay([1.49, ...heights(202, 137.0, 1.05, 0.56, 11)], (_, r) => blocks(r.pick(["#CBB591", "#C5AE89", "#D0BA97", "#C0A883", "#C9B392"])), 12),
  // The old entrance, and the tunnel people go in by today.
  hole: (y) => (y > 15 && y < 24 ? [7.3, 4.6 - Math.max(0, y - 19) * 0.5, 4.2] : y > 5.5 && y < 8.5 ? [0, 1.5, 4] : null),
  open: [4, 26],
  over: (y) => (y > 7.5 && y < 10) || (y > 23 && y < 25.5),
});

/** Pairs of great stones leaning together over the old entrance. */
const chevrons: Part[] = [[17.6, 4.4, 3.4, 0], [20.2, 3.6, 2.9, 0.9]].map(([y, half, rise, back]) => ({
  shape: "gable", from: at(7.3, -96.2 + back), to: at(7.3, -91), half, y0: LEVEL.khufu + y, rise, skin: blocks("#D6C5A4"), end: { color: "#CDBB99", finish: "plain" },
}) as Part);
chevrons.push(
  { shape: "prism", ring: box(1, 14, -89.8, -84), y0: LEVEL.khufu + 13, y1: LEVEL.khufu + 25, side: rock("#A8906A"), solid: false },
  { shape: "prism", ring: box(5.9, 8.7, -93, -89), y0: LEVEL.khufu + 15, y1: LEVEL.khufu + 18, side: { color: "#6B5640", finish: "plain" }, solid: false },
);

const ragged = (u: number) => 98 + 3.2 * Math.sin(u * 5.1 + 0.6) + 2.2 * Math.sin(u * 13.7) + 1.4 * Math.sin(u * 31);
const khafre = pyramid({
  c: KHAFRE, y: LEVEL.khafre, half: [107.6, 107.6], apex: 143.5, seed: 2532, back: 1.4, step: 5.8,
  rough: (y) => (y < 46 ? 1 : y < 92 ? 0.55 : 0.7),
  courses: lay(heights(198, 136.4, 0.86, 0.6, 21), (y, r) => (y > 101 ? { color: r.pick(["#DDD0B8", "#D8CBB3", "#E1D5BF", "#D2C5AC"]), finish: "ashlar" } : blocks(y < 46 ? r.pick(["#C6B08C", "#BCA681", "#C1AB87", "#B8A17C"]) : r.pick(["#C8B491", "#C2AD8A", "#CDB996"]))), 22),
  cased: (y, u) => y > ragged(u),
  over: (y) => y > 90 && y < 107,
});

const menkaure = pyramid({
  c: MENKAURE, y: LEVEL.menkaure, half: [52.3, 51.1], apex: 65.2, seed: 2510, back: 1.6, step: 4, rough: () => 1.25,
  courses: lay(heights(61, 61, 1.15, 0.86, 31), (_, r) => blocks(r.pick(["#C7AD83", "#BEA379", "#CCB38B", "#B99E75"])), 32),
  // The breach Saladin's son had made in the north face.
  hole: (y) => (y > 18 && y < 41 ? [-1, 2.6 - Math.max(0, y - 34) * 0.2, 6.5] : null),
  open: [16, 43],
  over: (y) => y > 39.5 && y < 43,
});

/** The dark at the back of the breach. */
const breach: Part[] = Array.from({ length: 12 }, (_, i) => {
  const y = 17 + i * 2;
  const z = MENKAURE[1] - (51.1 * (1 - y / 65.2) - 1.6);
  return { shape: "prism", ring: box(MENKAURE[0] - 4, MENKAURE[0] + 2.4, z + 4.4, z + 9), y0: Q + y, y1: Q + y + 2, side: { color: "#6E5A42", finish: "rock" }, solid: false } as Part;
});

/** Red granite left on the lowest courses, more of it on some sides than on others. */
const granite: Part[] = (() => {
  const r = new Rng(77);
  const out: Part[] = [];
  const [cx, cz] = MENKAURE;
  for (let i = 0; i < 7; i++) {
    const [y, h] = [i * 1.08, 1.08];
    const o = 51.7 * (1 - y / 65.2) - 0.1;
    for (let side = 0; side < 4; side++) {
      const reach = [0.86, 0.6, 0.5, 0.72][side] - i * [0.03, 0.07, 0.06, 0.05][side];
      const [a, b] = [-o * reach + r.range(-3, 3), o * reach + r.range(-3, 3)];
      const n = Math.max(1, Math.round((b - a) / 11));
      for (let k = 0; k < n; k++) {
        const [s0, s1] = [a + ((b - a) * k) / n, a + ((b - a) * (k + 1)) / n];
        if (i > 3 && r.next() < 0.18) continue;
        const f = o - r.range(0, 0.18);
        const g = o - 2.4;
        const ring = side === 0 ? box(cx + s0, cx + s1, cz - f, cz - g) : side === 1 ? box(cx + g, cx + f, cz + s0, cz + s1) : side === 2 ? box(cx + s0, cx + s1, cz + g, cz + f) : box(cx - f, cx - g, cz + s0, cz + s1);
        out.push({ shape: "prism", ring, y0: LEVEL.menkaure + y - (i ? 0 : 1), y1: LEVEL.menkaure + y + h, side: { color: r.pick(["#C0A98E", "#B8A088", "#C6B097"]), finish: "ashlar" }, solid: false });
      }
    }
  }
  return out;
})();

/** A queen's pyramid worn to a heap of courses. `apex` is where its faces once met. */
const worn = (c: XZ, y: number, half: XZ, apex: number, top: number, n: number, seed: number) =>
  pyramid({ c, y, half, apex, seed, back: 0.6, step: 3.2, rough: () => 1.5, courses: lay(heights(n, top, 1.1, 0.85, seed), (_, r) => blocks(r.pick(["#C0A67C", "#C7AE86", "#B89E75", "#CBB48E"])), seed + 1) });

/** A queen's pyramid left as a stepped core: four platforms, each of a few courses, with rubble on their ledges. */
function stepped(c: XZ, half: XZ, seed: number): Part[] {
  const r = new Rng(seed);
  const out: Part[] = [];
  const tiers = [[0, 5.6, 0], [5.6, 5.4, 3.6], [11, 5.2, 7.3], [16.2, 4.4, 10.8]] as const;
  for (const [y, h, inset] of tiers) {
    const n = Math.round(h / 1.1);
    for (let i = 0; i < n; i++) {
      const d = inset + i * 0.22;
      const w = () => r.range(-0.35, 0.35);
      const [hx, hz] = [half[0] - d, half[1] - d];
      const lost = y > 15 ? 1.6 : 0.9;
      const ring: XZ[] = [];
      for (let side = 0; side < 4; side++) {
        const [al, ou] = side % 2 ? [hz, hx] : [hx, hz];
        for (const u of [-1, -0.5, 0, 0.5, 1]) {
          const s = u * al - (Math.abs(u) === 1 ? u * r.range(0.1, lost) : 0);
          const o = ou + w();
          ring.push(side === 0 ? at(c[0] + s, c[1] - o) : side === 1 ? at(c[0] + o, c[1] + s) : side === 2 ? at(c[0] - s, c[1] + o) : at(c[0] - o, c[1] - s));
        }
      }
      const skin = blocks(r.pick(["#BDA278", "#C6AC83", "#B49A70", "#C9B189"]));
      out.push({ shape: "prism", ring, y0: LEVEL.queens + y + (i * h) / n - (y ? 0 : i ? 0 : 2), y1: LEVEL.queens + y + ((i + 1) * h) / n, side: skin, top: rock("#CDB283"), solid: y === 0 && i === 0 });
    }
    // Broken stone lies on each ledge.
    if (y > 0) out.push({ shape: "scatter", ring: box(c[0] - half[0] + inset - 3, c[0] + half[0] - inset + 3, c[1] + half[1] - inset + 0.4, c[1] + half[1] - inset + 3), y: LEVEL.queens + y, count: 14, size: [0.2, 0.44], skin: rock("#C0A273"), seed: seed + inset });
  }
  return out;
}

const queens: Part[] = [
  ...worn([194.5, 37], LEVEL.khufu, [23, 23], 30.2, 10.6, 11, 501),
  ...worn([194.5, 95], LEVEL.khufu, [23.4, 23.4], 30, 12.4, 13, 502),
  ...worn([193.5, 146.6], LEVEL.khufu, [22.6, 22.6], 29.6, 17.4, 18, 503),
  ...worn([-569, 840], LEVEL.queens, [19.6, 19.6], 28.4, 25.4, 25, 504),
  ...stepped([-616.6, 839], [15.7, 15.6], 505),
  ...stepped([-661.8, 840.4], [15, 14.6], 506),
];

// ---------------------------------------------------------------- walls and tombs

/** A ruined wall: great blocks of uneven height along a line, following its height from one end to the other. */
function ruin(a: XZ, b: XZ, y: readonly [number, number], h: readonly [number, number], thick: number, len: number, seed: number, colors: string[], finish: Skin["finish"] = "blocks"): Part[] {
  const r = new Rng(seed);
  const l = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
  const n = Math.max(1, Math.round(l / len));
  const d: XZ = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  return Array.from({ length: n }, (_, i) => {
    const [t0, t1] = [(i / n) * l - 0.05, ((i + 1) / n) * l + 0.05];
    const half = (thick / 2) * r.range(0.9, 1.08);
    const p = (t: number, s: number) => at(a[0] + d[0] * t - d[1] * s, a[1] + d[1] * t + d[0] * s);
    const foot = y[0] + (y[1] - y[0]) * ((i + 0.5) / n);
    const color = r.pick(colors);
    return { shape: "prism", ring: [p(t0, -half), p(t1, -half), p(t1, half), p(t0, half)], y0: foot - 3, y1: foot + r.range(h[0], h[1]), side: { color, finish }, top: rock(color), taper: 0.015 } as Part;
  });
}
const OLD = ["#BFA577", "#C8AE82", "#B69B6C", "#CDB68D"];
const PALE = ["#D3BE98", "#CDB78F", "#D9C6A2"];

const FIELD: number[][] = [
  [-676,-87,4,5.5,7.5], [-670,-303,3,5.5,8], [-668,-287,3.5,10.5,8.2], [-661,-303,3.5,6.5,7.8], [-656,-93,2.5,6,6.5], [-656,-145,2.5,5.5,8.4], [-655,-107,3,6,6.4],
  [-655,-121,3,5.5,7.1], [-648,-226,4.5,6,7.1], [-649,-133,2.5,5,7.8], [-647,-106,4,7.5,7.9], [-647,-239,2.5,5,7.9], [-644,-161,5,10.5,9], [-643,-191,6,10.5,7.9],
  [-639,-226,5,7,7.8], [-630,-103,4,7,10], [-631,-86,3,7.5,10.6], [-631,-226,2.5,5.5,7.3], [-630,-69,3.5,7.5,13.8], [-620,-102,5.5,10,11.5], [-614,-152,5,12,10.3],
  [-614,-130,4.5,8.5,10.5], [-615,-232,2.5,4.5,6.7], [-610,-258,6,12,7.2], [-608,-234,4,4.5,7.3], [-609,-51,2.5,5.5,19.5], [-604,-242,5,3.5,7.1], [-599,45,6,10.5,24.2],
  [-596,-42,4,4.5,20.4], [-585,-95,11,13,14.4], [-589,-244,3,8,6.6], [-586,-122,5.5,12,12.9], [-588,-258,2.5,5,5.7], [-586,-156,4.5,4,10.8], [-581,46,8.5,12.5,23.3],
  [-585,-269,3.5,4.5,4.9], [-574,661,8,13.5,14.6], [-577,-125,3,9.5,13.7], [-571,-153,7,16.5,13.6], [-568,-123,7,12,14.1], [-566,80,5,9.5,19.8], [-565,-38,3.5,4.5,18.7],
  [-557,-94,8,16,14.7], [-557,-183,6,11.5,11], [-555,-156,6,14.5,14.9], [-554,-124,5,12,15], [-547,33,5.5,10.5,20.4], [-546,-131,4,6,15.3], [-541,-187,6,15,11.5],
  [-539,-157,6,14.5,15.3], [-537,-125,5,12,14.9], [-517,-118,9,19.5,15.4], [-513,-159,7.5,15,13.4], [-504,-84,6,13.5,14.6], [-506,-2,3.5,5,13.7], [-505,-24,3.5,3,13.7],
  [-500,-36,2.5,5,13.2], [-498,55,3,8,18], [-497,-26,3,4.5,12.9], [-495,66,3,5,19.5], [-495,35,2,6,15.3], [-493,-7,2.5,5.5,13], [-490,53,3.5,6,18.4], [-489,42,3,4,16.5],
  [-488,69,4.5,7.5,19.1], [-489,32,3,6.5,15.2], [-490,-27,2.5,4.5,11.4], [-487,-5,2.5,7.5,12.8], [-481,50,5.5,10,18.6], [-480,32,5.5,7,15.9], [-482,-24,3,9.5,11.5],
  [-476,17,7,2.5,14.3], [-481,6,2.5,7.5,13.2], [-481,-9,2.5,6,12.3], [-474,71,7,10.5,20.2], [-475,-12,2.5,5.5,12.4], [-475,5,2.5,7,13], [-470,-130,7,10.5,10.8],
  [-471,-25,5,5,11.6], [-470,57,6.5,4.5,19.5], [-469,46,6.5,6,18.2], [-470,32,4.5,7,16.4], [-470,-41,2.5,5.5,10.8], [-469,-13,3,6,12.5], [-465,79,3,4.5,18.9],
  [-465,69,2.5,4.5,19.1], [-465,13,2,7,14.5], [-463,-13,3,6,12.7], [-461,-23,4.5,2.5,11.7], [-462,29,2,8.5,16.6], [-459,8,4,7.5,14.6], [-454,29,5,7.5,17.2],
  [-453,-11,5.5,10.5,13.5], [-452,9,2.5,8.5,14.9], [-444,-11,4.5,4.5,12.8], [-443,4,3,3.5,14.6], [-412,-158,28.5,53,15.6], [-435,-15,4.5,8.5,13.2], [-434,1,4.5,6.5,14.1],
  [-433,-30,3,5,12.3], [-430,795,3,4,13.6], [-413,798,5,8,13.2], [-393,-228,6.5,11,12], [-388,-22,6,13.5,13.6], [-387,6,6,13.5,13.2], [-381,-225,5.5,6.5,9.4],
  [-374,-50,6,11.5,14.8], [-375,774,4.5,4.5,6.2], [-372,-21,5,11.5,12.3], [-371,8,6,12,12], [-366,-229,6.5,6,6.9], [-366,66,5.5,11,9.9], [-361,-240,4,5.5,7.5],
  [-357,-50,5,12,12.8], [-355,-20,6.5,13,10.5], [-356,-215,3.5,6,7.5], [-353,39,7,12.5,9.7], [-354,9,5,11.5,10.2], [-352,66,5,10,9], [-349,98,5.5,12.5,11.2],
  [-348,-236,4.5,6.5,5.4], [-342,-220,4.5,7,6], [-341,-51,5,12.5,10.6], [-341,-237,3,6,5.4], [-339,-21,5,12,9.6], [-333,501,10.5,12.5,14.8], [-338,8,5.5,11,9.8],
  [-337,38,5,12.5,8], [-331,93,8,11.5,11.7], [-328,-162,9,13,9], [-331,-96,5.5,5.5,10.6], [-327,-122,7,21.5,9.8], [-323,-22,5,11.5,9.6], [-322,7,5.5,12,9.9],
  [-318,-96,8.5,5.5,8.9], [-321,37,5.5,12,8.8], [-319,66,5.5,11.5,8.7], [-319,96,5.5,12,11.3], [-313,-192,10.5,13,5.7], [-310,-151,8.5,18.5,7.9], [-308,-115,7,15,8.3],
  [-306,-23,5.5,11.5,10.3], [-305,6,5,11.5,10.7], [-304,65,5,11.5,8.9], [-302,94,5,11,11.2], [-292,-145,6,12,5.9], [-290,-115,6,12,5.7], [-286,-187,10,14.5,5.9],
  [-290,-54,5.5,13,8.1], [-289,5,5.5,11.5,11.2], [-289,-24,5,11.5,9.9], [-288,35,5,11.5,10.7], [-287,93,6,12.5,11.5], [-288,64,5,12,9.7], [-278,110,7,5.5,12.9],
  [-274,-144,5.5,10.5,5], [-273,-116,6,12,4.6], [-271,-25,6,12,9], [-269,4,7,12,10.7], [-269,34,6.5,11,10.8], [-270,64,5,12.5,10.5], [-253,22,7.5,14.5,10.9],
  [-254,-97,6,11.5,3.6], [-253,-69,6,12.5,3.2], [-254,-41,4.5,9,4.8], [-253,51,5.5,11.5,10.5], [-254,-7,4.5,12,8.4], [-252,80,5.5,12,11.2], [-250,104,6,12.5,12.1],
  [-239,-107,6.5,14,5.5], [-239,-43,5,11,4], [-239,-161,3.5,9,3.8], [-237,-14,5,11.5,5.5], [-237,42,5.5,13,10.2], [-235,-79,7.5,13,5], [-237,14,4.5,11,9.3],
  [-235,73,6,12,8.8], [-235,102,6,12.5,9.7], [-237,-177,3.5,8,2.3], [-224,-50,17,12,6.6], [-225,-141,6,12.5,5.5], [-224,-111,6,13,5.8], [-222,-191,5.5,9.5,1.1],
  [-214,-79,14,15.5,8], [-220,-23,7.5,12.5,4.7], [-220,38,5,17,9], [-213,90,11.5,24.5,8.7], [-211,-193,6,10,1], [-210,-144,4.5,10,4.4], [-206,-29,5,6,4.3], [-202,40,7,22.5,8],
  [-204,-2,3,5.5,5.7], [-198,-139,4,10.5,4.1], [-187,78,12,6.5,5.6], [-192,102,6.5,9.5,3.8], [-189,-37,7,11.5,5.3], [-187,55,8,7.5,8.8], [-188,-6,6.5,16.5,6.8],
  [-187,-79,7,11,10], [-190,-140,3.5,11.5,3.6], [-182,-157,11,8.5,0.1], [-186,24,6.5,6,8], [-186,-60,5.5,5.5,8.4], [-181,-172,6.5,7,-0.9], [-184,-139,2.5,10,3.2],
  [-175,-86,6,8.5,9.6], [-173,-54,5.5,11,7], [-175,33,3,5,7.8], [-175,23,3,4.5,6.6], [-175,14,3,4.5,5.6], [-170,88,4.5,3.5,4.9], [-165,50,6,11,10.8], [-160,-103,6,5.5,7.8],
  [-159,-195,4.5,4.5,-3.4], [-102,162,9.5,20,3.1], [-85,615,6,11,-15.3], [-50,162,9,19,3], [-47,642,6.5,11,-19.7], [-37,173,4.5,8.5,2.8], [-30,630,6,11,-19.9],
  [-30,187,4,5.5,3.1], [-23,161,9,19.5,3], [-21,187,3.5,5.5,2.5], [-15,662,5,5,-25.3], [-12,631,4.5,8,-22.7], [-6,674,7.5,8.5,-25.7], [-2,147,4.5,6.5,2.6], [-1,655,4.5,7,-27],
  [5,639,4.5,7.5,-25.7], [10,168,8,12.5,3.2], [9,188,4.5,8,2.6], [15,637,6,5.5,-26], [16,184,3.5,3.5,2.7], [20,424,4.5,4,-3.8], [23,185,4,6,2.2], [29,161,8,18,3.7],
  [28,652,5,8,-26.5], [42,646,9,18.5,-26], [46,380,3,4.5,-9.3], [55,161,7.5,18.5,3.4], [55,190,3.5,8,1.5], [69,600,4.5,7,-26.2], [81,161,8,18.5,3.5], [77,194,3.5,6,0.7],
  [78,435,4,4.5,-12.7], [84,573,5.5,5,-23.3], [87,437,4.5,4,-14.4], [87,602,5,4.5,-26.9], [99,591,5,11,-25.1], [107,161,9.5,19.5,3.2], [109,592,4.5,9,-25.6],
  [112,445,4.5,3,-20.5], [113,462,5,3,-24.3], [117,567,5.5,8,-21.5], [116,454,3.5,5.5,-23], [131,161,13,19,3.3], [125,449,3.5,11,-21.1], [131,565,8.5,14,-19.9],
  [126,467,3,5,-24.9], [129,189,5,8.5,1.2], [140,216,15.5,18,-1.3], [132,511,8,7,-19.8], [131,598,6.5,12.5,-23.7], [131,526,3.5,6,-19.4], [133,460,5,10.5,-23.3],
  [135,492,5,9,-21.8], [138,541,4.5,4,-19.4], [138,189,4,8.5,1.2], [137,524,3.5,4.5,-19.2], [137,476,2.5,5,-23.8], [147,461,8,10.5,-21], [143,476,3,5,-23.9],
  [144,511,3,6.5,-19.2], [146,494,5.5,11,-20.1], [145,445,4,4.5,-20.9], [155,161,9.5,20,2.9], [150,510,3,5,-19.4], [152,445,3,4,-20.9], [160,465,7.5,15,-22.3],
  [160,494,6.5,11,-20.4], [162,567,8.5,9.5,-20.7], [164,445,9,4.5,-21.9], [161,598,5.5,8,-24], [173,498,7.5,13.5,-22.4], [177,198,6.5,13.5,1], [177,599,5.5,6,-24.6],
  [186,465,3,6.5,-26.3], [187,484,4,6,-27.3], [190,510,4.5,4,-27.5], [192,194,6,13.5,1.3], [190,495,3,5.5,-28.1], [199,469,5,4.5,-28.4], [206,195,6,13.5,1.3],
  [213,406,7.5,7.5,-20.7], [210,465,3.5,4,-30.3], [217,480,2.5,6,-32.8], [218,500,2.5,5,-33.6], [226,598,9.5,5,-30.3], [223,469,3,6.5,-31.9], [224,512,2.5,6.5,-34.6],
  [228,552,4.5,7,-35.1], [232,208,6,8.5,-2.9], [231,622,4,4,-31.1], [236,494,7.5,10.5,-33.2], [235,6,6,3.5,1.4], [237,180,4.5,9.5,1], [240,480,6.5,4.5,-33.8],
  [246,121,10,18.5,2.5], [246,154,10,15.5,1.9], [246,77,9,19.5,1.2], [241,555,5,5,-37], [245,32,8.5,18,1.5], [250,493,5,11,-33.7], [256,536,9.5,15.5,-36.7],
  [262,578,11,20.5,-33.3], [257,203,3,5,-8.7], [261,496,4.5,13,-35.3], [267,619,7,2.5,-33.7], [270,34,9,20.5,-3.3], [270,76,9,21,-2], [269,153,8,16,-3.9], [269,120,8,17,-2.7],
  [270,481,5.5,2.5,-34.3], [270,494,3,10,-35.3], [273,542,6.5,8.5,-40.2], [280,519,8,12.5,-38.5], [287,587,6.5,8,-34.8], [293,36,10,22,-4.7], [293,77,10,20,-3.6],
  [286,561,2.5,5,-39.2], [288,549,4.5,7,-39.7], [292,199,8.5,25.5,-5.3], [292,117,8,13.5,-4.8], [294,150,9.5,20,-5.2], [295,567,4,9.5,-38.6], [298,518,6.5,11.5,-38.9],
  [298,585,5,6,-36.8], [301,601,3,5,-36.7], [316,80,10.5,22,-3.4], [316,36,10.5,22,-5.7], [315,200,9,26,-3.8], [309,563,3,4,-40.1], [316,118,9,15.5,-5.1], [316,153,9,19,-4.9],
  [315,246,8,15,-11.3], [312,499,4.5,9,-37.7], [315,-2,5,7.5,-8.1], [324,519,6.5,10.5,-39.4], [329,589,5,5,-39.7], [339,-8,10,19.5,-7.2], [355,65,25,50.5,-5.8],
  [341,155,10,12.5,-6.4], [341,181,10,13,-2.7], [344,133,11,9,-7.1], [342,216,9,18,-3.4], [350,257,7.5,17,-17.6], [363,-11,10.5,22.5,-7.6], [365,150,10,26.5,-6.8],
  [366,203,9,19,-7], [371,243,9,17.5,-13.8], [388,141,9.5,19,-9.9], [389,183,9,18.5,-12.4], [400,-11,4.5,11.5,-11.1], [404,16,3.5,6.5,-14],
];
const TOMBS: number[][] = [
  [31.9,-750,13,-734,11,-730,46,-745,48], [10.5,-715,-309,-709,-310,-707,-298,-712,-297], [11.5,-707,-313,-696,-315,-692,-291,-703,-289],
  [10.6,-693,-279,-680,-278,-684,-242,-697,-244], [9.7,-692,-314,-685,-315,-683,-295,-688,-294,-688,-299,-691,-299], [8.1,-678,-239,-666,-237,-671,-206,-683,-208],
  [9.3,-676,-266,-661,-265,-665,-239,-679,-241], [8,-677,-150,-673,-150,-671,-149,-673,-135,-679,-135], [7.9,-671,-163,-673,-150,-677,-150,-677,-152,-676,-163],
  [7.7,-670,-148,-666,-148,-668,-134,-672,-134], [7.9,-670,-161,-664,-161,-665,-153,-666,-150,-668,-151,-668,-149,-671,-149], [27.9,-642,19,-634,49,-649,53,-657,23],
  [7.9,-656,-301,-649,-302,-646,-287,-653,-286], [8.9,-654,-283,-646,-285,-642,-268,-651,-266], [9.4,-648,-265,-638,-266,-636,-253,-641,-252,-640,-249,-646,-249],
  [7.9,-645,-285,-640,-286,-637,-271,-641,-270], [9.3,-637,-172,-628,-171,-630,-150,-639,-150], [9.6,-619,-265,-616,-239,-626,-238,-629,-264],
  [6.7,-625,-217,-619,-218,-617,-206,-622,-206,-623,-214], [16.1,-578,-67,-570,-68,-568,-50,-576,-50], [18.8,-553,-2,-547,-1,-549,10,-555,9],
  [18.2,-544,-17,-546,-2,-552,-2,-550,-12,-548,-12,-547,-17], [14.8,-536,-107,-530,-103,-535,-96,-547,-93,-539,-109], [14.8,-517,-71,-519,-84,-528,-83,-525,-69],
  [13.9,-508,-21,-504,-21,-507,-9,-510,-10], [11.5,-497,-42,-490,-42,-490,-38,-494,-38,-494,-31,-497,-31], [12.4,-497,-112,-496,-102,-490,-103,-489,-95,-483,-96,-483,-113],
  [4.6,-481,843,-476,856,-482,858,-487,846], [13.7,-472,-5,-463,-5,-463,3,-463,6,-467,6,-468,11,-472,11], [14.9,-450,0,-447,0,-447,7,-444,12,-450,12],
  [12.4,-449,-43,-445,-43,-443,-32,-447,-32], [12,-443,-43,-438,-44,-437,-36,-442,-36], [11.4,-418,816,-413,825,-418,828,-421,825,-424,820],
  [14.9,-412,-49,-395,-37,-385,-60,-396,-65,-414,-58], [11.6,-404,807,-400,811,-406,816,-410,811],
  [3.9,-361,763,-349,763,-349,774,-339,774,-339,788,-350,788,-350,784,-361,784], [9.7,-340,56,-341,78,-339,82,-328,75,-332,56],
  [11.5,-303,-65,-312,-40,-320,-50,-329,-40,-320,-64,-313,-59], [10.4,-293,36,-293,24,-309,24,-308,49,-299,48,-300,43,-297,43,-298,36],
  [6.7,-284,-67,-266,-66,-267,-42,-278,-42,-277,-60,-284,-60], [11.1,-275,52,-281,53,-282,23,-277,23,-276,50], [4.3,-266,-99,-276,-67,-269,-76,-265,-81,-262,-88],
  [12.3,-275,76,-271,105,-266,87,-260,76,-274,76], [1.6,-236,-222,-213,-230,-205,-223,-209,-218,-210,-216,-232,-213],
  [3.8,-216,-156,-216,-181,-222,-181,-221,-171,-227,-171,-226,-167,-233,-167,-232,-155], [7.7,-226,-7,-216,-7,-216,1,-210,1,-210,9,-215,9,-216,18,-227,18],
  [9.2,-155,-126,-190,-121,-197,-100,-187,-98,-175,-104,-172,-109,-167,-114,-160,-117], [4.4,-140,-169,-151,-166,-170,-168,-181,-151,-152,-129,-152,-155],
  [-2.4,-181,-222,-175,-225,-171,-222,-169,-215,-176,-217], [-2.9,-177,-197,-170,-197,-169,-186,-174,-185,-174,-191,-177,-191],
  [8.1,-154,-81,-160,-24,-168,-31,-164,-37,-167,-68], [-14.7,-84,646,-73,690,-95,695,-106,651], [-3.9,-26,453,-14,471,-25,478,-27,475,-40,483,-47,471,-34,462,-36,459],
  [-0.7,-47,451,-43,423,-31,425,-33,437,-26,437,-26,443,-32,443,-33,453], [-24.5,-26,675,-27,668,-20,667,-16,666,-15,673], [-23.2,-26,642,-16,641,-14,657,-20,658,-23,658],
  [-6.6,5,476,8,445,24,446,23,457,28,458,26,478], [-13.8,29,467,39,468,37,494,25,493,26,482], [-6.2,33,428,44,426,45,436,46,440,33,442,33,440,35,440],
  [-24.4,92,597,89,591,80,578,79,589,75,595,82,606], [-22.7,89,569,101,564,98,573,95,580,92,591,89,578],
  [-25.2,123,466,104,466,104,473,111,472,112,476,119,475,118,472,122,471], [1.4,122,173,117,180,109,193,124,207,124,183],
  [-22.5,112,476,119,475,122,491,125,491,126,506,124,507,118,508], [-24.4,118,472,122,471,129,471,130,483,131,490,125,491,122,491,119,475],
  [-21.1,128,439,128,449,132,449,132,443,135,443,135,440], [-21.2,135,440,143,445,141,449,139,450,138,453,132,449,135,443],
  [-19.8,155,535,162,534,162,541,176,540,179,544,179,557,168,557,156,557], [-23.6,165,588,171,587,172,594,173,604,167,605,166,589],
  [-23.5,177,484,166,484,168,480,171,470,174,463,173,473,176,475], [-22.9,169,562,182,561,184,593,182,593,172,594,171,587,171,576],
  [3.1,169,-11,170,-23,181,-20,181,-14,178,-13,179,-9], [-24.1,174,460,176,458,179,459,183,472,183,484,177,484,173,475,174,473],
  [3.5,222,-24,217,-14,205,-12,197,-11,179,-9,181,-14,199,-18,207,-22], [2.3,184,63,197,65,208,64,208,61,196,60,184,61], [-29.8,197,533,201,543,196,546,192,535],
  [-29.6,204,485,204,474,194,477,198,482,199,485], [-30.8,197,531,203,528,205,535,207,541,201,543,197,533], [-30.2,202,554,225,559,222,580,216,593,204,584,203,564],
  [-32.4,203,528,202,521,210,520,211,524,212,533,205,535], [-33,205,535,212,533,213,540,213,542,208,543,207,541], [-33.8,211,524,213,523,220,523,222,539,213,540,212,533],
  [-34.5,229,520,231,538,222,539,220,523,220,521], [-35,248,542,248,549,232,550,231,523,244,522,245,542], [-32.7,235,562,249,561,250,577,247,578,248,603,238,603],
  [-33.1,238,468,238,464,259,464,259,470,246,470,246,476,244,476,244,468], [-0.5,261,3,251,11,244,5,253,-1,258,-2,259,3],
  [-6.8,265,179,270,179,270,188,268,188,268,191,262,191,262,186,265,186], [-11.8,276,-106,269,-73,285,-70,292,-103], [-35.5,288,609,294,608,295,620,289,621],
  [-39.9,300,532,305,531,306,544,301,544],
];
const TOMB = ["#C6AF88", "#BCA47C", "#CCB692", "#B79F78"];
const TOMB_FINISH = ["ashlar", "blocks", "ashlar"] as const;
/** The streets of tombs beside the pyramids: low, battered, half filled with sand. */
const mastabas: Part[] = [
  ...FIELD.map(([x, z, w, d, top], i) => ({ shape: "prism", ring: box(x - w, x + w, z - d, z + d), y0: top - 7, y1: top, side: { color: TOMB[(i * 7) % 4], finish: TOMB_FINISH[i % 3] }, top: rock("#D3BC95"), taper: 0.05 }) as Part),
  ...TOMBS.map(([top, ...q], i) => ({ shape: "prism", ring: q.flatMap((v, k) => (k % 2 ? [] : [at(v, q[k + 1])])), y0: top - 7, y1: top, side: { color: TOMB[(i * 5) % 4], finish: TOMB_FINISH[i % 3] }, top: rock("#D3BC95"), taper: 0.04 }) as Part),
];

const T = LEVEL.temple;
/** Khafre's mortuary temple, against the middle of his pyramid's east side. */
const mortuary: Part[] = [
  ...ruin([-212, 336.5], [-160, 336], [T, T], [2.4, 5.2], 5, 4.6, 601, OLD), ...ruin([-160, 336], [-106, 335.5], [T, T], [1.4, 4.2], 5.6, 4.2, 602, OLD),
  ...ruin([-212, 376], [-150, 376], [T, T], [1.6, 4.4], 5, 4.8, 603, OLD), ...ruin([-150, 376], [-112, 375.6], [T, T], [2.6, 6.4], 6, 4, 604, OLD),
  ...ruin([-212, 341], [-212, 353], [T, T], [1, 2.6], 4, 4, 605, OLD), ...ruin([-212, 359], [-212, 372], [T, T], [1, 3], 4, 4, 606, OLD),
  ...ruin([-108.5, 340], [-108.5, 359], [T, T], [2.6, 6.8], 5, 4.4, 607, OLD), ...ruin([-108.5, 366], [-108.5, 373], [T, T], [3, 6], 5, 3.6, 608, OLD),
  ...ruin([-130, 341], [-130, 354], [T, T], [1.4, 4.4], 4.4, 4, 609, OLD), ...ruin([-130, 360], [-130, 371], [T, T], [1.8, 5], 4.4, 3.6, 610, OLD),
  ...ruin([-184, 344], [-150, 344], [T, T], [0.7, 1.9], 3, 3.8, 611, PALE), ...ruin([-184, 368], [-150, 368], [T, T], [0.7, 2.1], 3, 3.8, 612, PALE),
  ...ruin([-184, 348], [-184, 364], [T, T], [0.6, 1.6], 3, 3.6, 613, PALE),
];

const mortuary3: Part[] = [
  ...ruin([-509, 717], [-455.5, 716.5], [Q, Q - 1], [1.8, 4.6], 4, 4.6, 621, OLD), ...ruin([-509, 764], [-456, 763.5], [Q, Q - 1], [1.6, 4.2], 4, 4.6, 622, OLD),
  ...ruin([-456, 720], [-456, 737], [Q - 1, Q - 1], [1.6, 4.4], 4, 4, 623, OLD), ...ruin([-456, 747], [-456, 760], [Q - 1, Q - 1], [1.6, 4], 4, 4, 624, OLD),
  ...ruin([-508, 721], [-508, 736], [Q, Q], [1.4, 4.2], 3.6, 4, 625, OLD), ...ruin([-508, 747], [-508, 761], [Q, Q], [1.4, 4.2], 3.6, 4, 626, OLD),
  ...ruin([-452, 736], [-424, 736], [Q - 1, Q - 3], [0.9, 2.2], 2.4, 4, 627, PALE), ...ruin([-452, 748], [-424, 748], [Q - 1, Q - 3], [0.9, 2.2], 2.4, 4, 628, PALE),
];

/** Walls round the pyramids' precincts, low now and half buried. */
const precinct: Part[] = [
  ...ruin([-470, 192], [-470, 330], [11, 11], [1.4, 3.2], 2.6, 11, 631, OLD, "rubble"), ...ruin([-469, 342], [-469, 580], [11, 9], [1, 3], 2.6, 12, 632, OLD, "rubble"),
  ...ruin([-470, 191], [-300, 189], [11, 8], [1.6, 3.4], 2.6, 11, 633, OLD, "rubble"),
];

// ---------------------------------------------------------------- the causeway, the valley temples and the Sphinx

const CAUSEWAY: XYZ[] = [[-104, T + 0.2, 362], [60, -9, 402], [200, -23.5, 435], [276, -31, 454], [330, -37, 467], [371, -41.6, 477]];
const line = CAUSEWAY.map(([x, y, z]) => { const p = at(x, z); return [p[0], y, p[1]] as XYZ; });

const V = LEVEL.valley;
const LIME = ["#CDB78F", "#C4AC84", "#D3BF99", "#BEA67D"];
const wall = (x0: number, x1: number, z0: number, z1: number, h: readonly [number, number], seed: number): Part[] => {
  const wide = x1 - x0 > z1 - z0;
  return wide ? ruin([x0, (z0 + z1) / 2], [x1, (z0 + z1) / 2], [V, V], h, z1 - z0, 4.4, seed, LIME) : ruin([(x0 + x1) / 2, z0], [(x0 + x1) / 2, z1], [V, V], h, x1 - x0, 4.4, seed, LIME);
};
const RED: Skin = { color: "#B08F7C", finish: "ashlar" };
const pillar = (x: number, z: number): Part => ({ shape: "prism", ring: box(x - 0.55, x + 0.55, z - 0.55, z + 0.55), y0: V - 0.5, y1: V + 4.15, side: RED });
const lintel = (x0: number, x1: number, z0: number, z1: number): Part => ({ shape: "prism", ring: box(x0, x1, z0, z1), y0: V + 4.15, y1: V + 5.1, side: RED, solid: false });
const valley: Part[] = [
  ...wall(374, 417, 472.5, 478.6, [7, 9.4], 641), ...wall(374, 380, 483, 517, [6.4, 9], 642), ...wall(380, 397, 482.6, 489, [6, 8.2], 643),
  ...wall(380, 397, 502, 517.4, [5.6, 8], 644), ...wall(397, 417, 513, 517.8, [5.4, 7.6], 645), ...wall(404, 408, 482.6, 494, [5, 7], 646),
  ...wall(404, 408, 498, 508, [5, 7], 647), ...wall(412.6, 417, 484, 508, [6.2, 9], 648),
  ...[485.5, 489.5, 493.5, 497.5, 501.5, 505.5].map((z) => pillar(400.4, z)), lintel(399.8, 401, 484.6, 506.4),
  ...[383, 386.6, 390.2, 393.8].flatMap((x) => [pillar(x, 493), pillar(x, 497.6)]), lintel(382, 399.8, 492.4, 493.6), lintel(382, 399.8, 497, 498.2),
];
const sphinxTemple: Part[] = [
  ...wall(371.6, 374.6, 421, 442, [3.4, 6], 651), ...wall(371.6, 374.6, 445, 465, [3.2, 5.6], 652), ...wall(377, 404, 415.8, 419, [3.6, 6.4], 653),
  ...wall(377, 404, 463.6, 466.8, [3, 5.6], 654), ...wall(404.4, 415.6, 416, 421, [3.4, 6.2], 655), ...wall(405, 415.6, 461.8, 467, [3.4, 6], 656),
  ...wall(412.6, 416, 437, 445, [3, 5.4], 657), ...wall(404, 407.4, 425, 432, [3, 5], 658), ...wall(404, 407, 446, 458, [2.6, 5.2], 659),
  ...[[384, 386, 436.5, 440.5], [390, 394, 424.5, 426.5], [384, 386, 431, 435], [384, 386.5, 442, 446.5], [384.5, 387, 449, 453], [384, 388, 424.5, 428], [384.5, 388, 455.5, 459]].map(([x0, x1, z0, z1], i) => ({ shape: "prism", ring: box(x0, x1, z0, z1), y0: V - 1, y1: V + [4.6, 3.8, 5.2, 4.4, 5, 3.6, 4.2][i], side: rock(LIME[i % 4]), taper: 0.12 }) as Part),
];

// The Sphinx, measured from its rump: x runs forward to the paws, z to its right, y up from the floor of its pit.
const BODY = "#D0B78E";
const HEAD = "#C8AB7E";
const CLAD = "#D9C7A4";
const bed = { amp: 0.13, per: 1.55, dir: [0.03, 1, 0.05] as const };
/** Hard and soft beds in the rock weather apart, so the flanks stand out in ledges. */
const ledges: SculptOp[] = [[5.3, 0.6, -0.05], [6.9, 0.45, 0.05], [8.3, 0.6, 0.3], [9.8, 0.45, 0]].flatMap(([y, h, o], i): SculptOp[] => [
  { op: "block", at: [29.5 + i * 0.4, y, 0], half: [22.6 - i * 0.5, h, 5.35 - i * 0.22 + o], round: 0.28, color: BODY, k: 0.3 },
  { op: "block", at: [48.6 - i * 0.35, y + 0.1, 0], half: [6.9 - i * 0.55, h * 1.1, 6.75 - i * 0.66 + o], round: 0.42, color: BODY, k: 0.6 },
]);
const lion: SculptOp[] = [
  { op: "block", at: [30, 4.3, 0], half: [22, 7.1, 5.3], round: 1.9, color: BODY, taper: 0.12, fold: bed, k: 0.5 },
  // Haunches, and the shoulders and chest standing up to the neck.
  { op: "egg", at: [12.5, 4.2, -4.7], r: [11.5, 6.2, 4.6], color: BODY, k: 1.6, fold: bed },
  { op: "egg", at: [12.5, 4.2, 4.7], r: [11.5, 6.2, 4.6], color: BODY, k: 1.6, fold: bed },
  { op: "block", at: [8, 4.3, 0], half: [6.8, 6.4, 6], round: 3, color: BODY, k: 1.6, fold: bed },
  { op: "block", at: [48.4, 4.7, 0], half: [6.8, 7, 6.8], round: 1.8, taper: 0.32, color: BODY, k: 1.2, fold: bed },
  { op: "egg", at: [47, 11, 0], r: [6.2, 2.1, 4.6], color: BODY, k: 1.2, fold: bed },
  ...ledges,
  // Weathered hollows and a few lost pieces, none alike.
  ...[[33, 8.9, -5.6, 1.8], [39, 6.2, -6, 1.5], [30, 7.2, 5.9, 2.8], [55.3, 7.5, -3.4, 1.4], [55, 9, 2.8, 1.2], [27, 11.5, 1, 2.2]].map(([x, y, z, r]): SculptOp => ({ op: "egg", at: [x, y, z], r: [r, r * 0.3, 0.9], color: BODY, k: 0.4, cut: true })),
];
/** Repair masonry, ancient and modern: small neat blocks round the lower body, the paws and the tail. */
const paws: SculptOp[] = [
  { op: "block", at: [33, 0.7, 0], half: [15, 3.4, 6.35], round: 0.5, taper: 0.05, color: CLAD, k: 0.2 },
  { op: "block", at: [13, 0.4, 0], half: [11.6, 3.2, 8.6], round: 2.2, taper: 0.1, color: CLAD, k: 0.4 },
  { op: "block", at: [48.6, 0.9, 0], half: [7.5, 3.9, 7.9], round: 0.7, taper: 0.09, color: CLAD, k: 0.2 },
  // Hind paws, and the tail curled round the right haunch.
  ...[-1, 1].flatMap((s): SculptOp[] => [
    { op: "block", at: [17, 0.4, 8.9 * s], half: [8.6, 1.6, 1.5], round: 0.9, color: CLAD, k: 0.4 },
    { op: "block", at: [61, 0.6, 5.1 * s], half: [13.4, 2.5, 2.35], round: 0.8, taper: 0.08, color: CLAD, k: 0.2 },
    { op: "egg", at: [72.4, 1, 5.1 * s], r: [2.9, 2.3, 2.6], color: CLAD, k: 0.7 },
    ...[-1.4, 0, 1.4].map((t): SculptOp => ({ op: "limb", a: [70, 1.6, 5.1 * s + t], b: [74.6, 0.7, 5.1 * s + t * 1.12], ra: 0.75, rb: 0.72, color: CLAD, k: 0.25 })),
  ]),
  { op: "limb", a: [1.5, 1, 6], b: [8, 4.4, 9.2], ra: 0.7, rb: 0.65, color: CLAD, k: 0.4 },
  { op: "limb", a: [8, 4.4, 9.2], b: [16, 5.2, 8.7], ra: 0.65, rb: 0.6, color: CLAD, k: 0.4 },
];
const pleat = { amp: 0.035, per: 0.95, dir: [0.12, 1, 0] as const };
const neck = { amp: 0.1, per: 0.9, dir: [0.1, 1, 0] as const };
const face: SculptOp[] = [
  // The headcloth: level on top, flaring to the shoulders, falling away in one long curve behind.
  { op: "block", at: [47.5, 16.6, 0], half: [1.15, 3.35, 5], round: 0.5, taper: 0.36, color: HEAD, k: 0.4, fold: pleat },
  { op: "egg", at: [45.7, 15.5, 0], r: [4.5, 4.5, 4.75], color: HEAD, k: 0.7, fold: pleat },
  { op: "block", at: [44.5, 11.1, 0], half: [7, 2.4, 7], round: 0.2, color: BODY, k: 0.2, cut: true },
  // The neck, rough and undercut below the cloth.
  { op: "block", at: [45.5, 11.4, 0], half: [3.5, 2.7, 3.6], round: 1.1, taper: 0.06, color: BODY, k: 0.2, fold: neck },
  { op: "limb", a: [47.6, 10.4, 0], b: [48.4, 14, 0], ra: 3.1, rb: 2.2, color: BODY, k: 0.6, fold: neck },
  { op: "block", at: [47.4, 18.35, 0], half: [2.9, 1.6, 2.9], round: 1.1, color: HEAD, k: 0.9 },
  // The face, set forward of the cloth, its brow running level into the crown.
  { op: "block", at: [48.75, 16.6, 0], half: [2.8, 3.3, 2.6], round: 1.5, taper: -0.02, color: HEAD, k: 0.3 },
  { op: "egg", at: [49.7, 14.65, 0], r: [2.2, 1.6, 2.15], color: HEAD, k: 0.6 },
  { op: "egg", at: [49.95, 15.35, -1.3], r: [1.4, 1.2, 1.15], color: HEAD, k: 0.6 },
  { op: "egg", at: [49.95, 15.35, 1.3], r: [1.4, 1.2, 1.15], color: HEAD, k: 0.6 },
  // Band of the headcloth across the brow, and the stump of the cobra.
  { op: "limb", a: [49.9, 18.25, -2.2], b: [51.15, 18.3, 0], ra: 0.3, rb: 0.36, color: HEAD, k: 0.35 },
  { op: "limb", a: [51.15, 18.3, 0], b: [49.9, 18.25, 2.2], ra: 0.36, rb: 0.3, color: HEAD, k: 0.35 },
  { op: "egg", at: [51.3, 18.6, 0], r: [0.3, 0.45, 0.26], color: HEAD, k: 0.2 },
  ...[-1, 1].flatMap((s): SculptOp[] => [
    { op: "egg", at: [51.55, 16.85, 1.1 * s], r: [0.55, 0.42, 0.78], color: HEAD, k: 0.3, cut: true },
    { op: "egg", at: [51.02, 16.8, 1.1 * s], r: [0.42, 0.27, 0.58], color: HEAD, k: 0.08 },
    { op: "limb", a: [51.5, 17.38, 0.45 * s], b: [50.9, 17.42, 2 * s], ra: 0.17, rb: 0.12, color: HEAD, k: 0.22 },
    { op: "egg", at: [48.95, 16.55, 2.72 * s], r: [0.5, 0.95, 0.34], rot: [0, 14 * s, 8], color: HEAD, k: 0.16 },
    { op: "egg", at: [49.05, 16.6, 3.05 * s], r: [0.22, 0.5, 0.2], color: HEAD, k: 0.1, cut: true },
  ]),
  // The nose is gone: only its broad scar is left above the mouth.
  { op: "limb", a: [51.45, 16.9, 0], b: [51.6, 15.9, 0], ra: 0.3, rb: 0.5, color: HEAD, k: 0.35 },
  { op: "block", at: [52.4, 16.05, 0], half: [0.5, 0.75, 0.9], round: 0.1, color: HEAD, k: 0.1, cut: true },
  { op: "limb", a: [51.6, 14.93, -1.05], b: [51.95, 14.83, 0], ra: 0.14, rb: 0.24, color: HEAD, k: 0.14 },
  { op: "limb", a: [51.95, 14.83, 0], b: [51.6, 14.93, 1.05], ra: 0.24, rb: 0.14, color: HEAD, k: 0.14 },
  { op: "limb", a: [51.6, 14.5, -0.85], b: [51.9, 14.4, 0], ra: 0.14, rb: 0.24, color: HEAD, k: 0.14 },
  { op: "limb", a: [51.9, 14.4, 0], b: [51.6, 14.5, 0.85], ra: 0.24, rb: 0.14, color: HEAD, k: 0.14 },
  { op: "egg", at: [51.2, 13.75, 0], r: [0.75, 0.55, 1], color: HEAD, k: 0.4 },
];
const P = LEVEL.pit;
const RUMP: XYZ = [at(290.6, 434.6)[0], P, at(290.6, 434.6)[1]];
const sphinx: Part[] = [
  { shape: "sculpt", at: RUMP, cell: 0.46, ops: lion, finish: "rock", solid: { ring: [...box(291, 346, 426, 443.4)] }, seed: 1 },
  { shape: "sculpt", at: RUMP, cell: 0.3, ops: paws, finish: "ashlar", seed: 2 },
  { shape: "sculpt", at: RUMP, cell: 0.17, ops: face, finish: "rock", seed: 3 },
  ...[[426.8, 432.2], [437, 442.4]].map(([z0, z1]) => ({ shape: "prism", ring: box(345, 364.4, z0 + 0.3, z1 - 0.3), y0: P - 1, y1: P + 1.6, side: rock(CLAD) }) as Part),
  // The Dream Stele stands against the chest, between the paws.
  { shape: "prism", ring: box(349.2, 349.9, 433.5, 435.7), y0: P - 0.5, y1: P + 3.6, side: { color: "#A98472", finish: "plain" } },
];

const LEDGE = ["#CCB48A", "#C3A97E", "#D2BC95"];
const cliff = (x0: number, x1: number, z0: number, z1: number, tops: readonly [number, number], y0: number, len: number, seed: number): Part[] => {
  const wide = x1 - x0 > z1 - z0;
  return ruin(wide ? [x0, (z0 + z1) / 2] : [(x0 + x1) / 2, z0], wide ? [x1, (z0 + z1) / 2] : [(x0 + x1) / 2, z1], [y0, y0], [tops[0] - y0, tops[1] - y0], wide ? z1 - z0 : x1 - x0, len, seed, LEDGE, "rock");
};
/** The pit the Sphinx was quarried out of: bare rock on three sides, the causeway running down the fourth. */
const pit: Part[] = [
  ...cliff(284, 372, 398, 415, [-34.4, -33.4], P, 9, 661), ...cliff(268, 285, 398, 446, [-32.4, -31.4], P, 9, 662),
  ...CAUSEWAY.slice(3, 5).flatMap((a, i) => { const b = CAUSEWAY[i + 4]; return ruin([a[0], a[2]], [b[0], b[2]], [a[1] - 3, b[1] - 3], [2.1, 2.25], 11, 9, 663 + i, LEDGE, "rock"); }),
];

/** Khentkawes' tomb: a cube of living rock with a second storey of masonry on it. */
const khentkawes: Part[] = [
  { shape: "prism", ring: [at(98, 624.5), at(141.5, 619.5), at(146.5, 664.5), at(103, 669.5)], y0: -31, y1: -17, side: rock("#C2A473"), top: rock("#CFB586"), taper: 0.05 },
  { shape: "prism", ring: [at(106, 632), at(134, 629), at(137.5, 657), at(109.5, 660)], y0: -17.2, y1: -9.5, side: blocks("#BFA271"), top: rock("#CDB283"), taper: 0.1, solid: false },
];

// ---------------------------------------------------------------- loose stone

const spill = (x0: number, x1: number, z0: number, z1: number, y: number, count: number, size: readonly [number, number], seed: number): Part => ({ shape: "scatter", ring: box(x0, x1, z0, z1), y, count, size, skin: rock("#BEA071"), seed });
/** Fallen blocks, squared once and lying as they came down. */
function fallen(x0: number, x1: number, z0: number, z1: number, y: number, count: number, size: readonly [number, number], seed: number): Part[] {
  const r = new Rng(seed);
  return Array.from({ length: count }, () => {
    const [x, z, turn] = [r.range(x0, x1), r.range(z0, z1), r.range(0, Math.PI)];
    const w = size[0] + (size[1] - size[0]) * r.next() ** 1.8;
    const [d, h] = [w * r.range(0.5, 0.95), w * r.range(0.4, 0.85)];
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const ring = [[-1, -1], [1, -0.8], [0.85, 1], [-0.9, 0.9]].map(([a, b]) => { const [u, v] = [a * w * r.range(0.42, 0.56), b * d * r.range(0.42, 0.56)]; return at(x + u * c - v * s, z + u * s + v * c); });
    return { shape: "prism", ring, y0: y - 1, y1: y + h, side: rock(r.pick(OLD)), top: rock("#D2BD98"), taper: r.range(0.05, 0.3), solid: w > 1.7 } as Part;
  });
}
const stones: Part[] = [
  ...fallen(-672, -536, 797, 821, LEVEL.queens, 90, [0.5, 2.6], 721), ...fallen(-690, -545, 857, 866, LEVEL.queens, 60, [0.5, 2], 722), ...fallen(-524, -510, 690, 800, Q, 40, [0.6, 2.2], 723),
  ...fallen(-625, -522, 672, 689, Q, 50, [0.6, 2.4], 724), ...fallen(-445, -224, 465, 476, LEVEL.khafre, 70, [0.7, 2.6], 725), ...fallen(-224, -215, 250, 330, LEVEL.khafre, 24, [0.6, 2.2], 726),
  ...fallen(-112, 116, 121, 130, LEVEL.khufu, 50, [0.6, 2], 727), ...fallen(-206, -114, 340, 372, T, 40, [0.5, 1.9], 728),
  spill(-690, -520, 792, 822, LEVEL.queens + 0.2, 130, [0.16, 0.5], 701), spill(-524, -512, 690, 792, Q, 60, [0.16, 0.5], 702), spill(-636, -626, 690, 800, Q, 50, [0.16, 0.5], 703),
  spill(-700, -540, 856, 866, LEVEL.queens, 90, [0.16, 0.5], 704), spill(-620, -526, 680, 690, Q, 60, [0.16, 0.5], 705),
  spill(-441, -227, 464, 474, LEVEL.khafre, 90, [0.16, 0.5], 706), spill(-226, -216, 250, 462, LEVEL.khafre, 70, [0.16, 0.5], 707), spill(-452, -442, 250, 462, LEVEL.khafre, 60, [0.16, 0.5], 708),
  spill(-114, 117, 120, 128, LEVEL.khufu, 80, [0.16, 0.5], 709), spill(118, 126, -110, 118, LEVEL.khufu, 50, [0.16, 0.5], 710), spill(-114, 117, -122, -113, LEVEL.khufu, 60, [0.16, 0.5], 711),
];

/** The plateau as far as the record reaches: open sand up to the road and the golf course in the north and the town in the east. */
const DESERT: XZ[] = [[-120, -250], [-120, -380], [-279, -415], [-600, -358], [-880, -180], [-1060, 50], [-1150, 300], [-1160, 480], [-1120, 740], [-1000, 980], [-800, 1180], [-560, 1300], [-280, 1345], [0, 1300], [220, 1190], [380, 1050], [430, 960], [430, 534], [440, -20], [330, -130], [130, -190]].map(([x, z]) => at(x, z));

/** A camel waiting for someone to ride it, saddled in woven red. */
function camel(x: number, z: number, y: number, turnDeg: number, lying: boolean, seed: number): Part {
  const drop = lying ? 0.98 : 0;
  const [coat, cloth] = [["#BE9A6C", "#A9845A"][seed % 2], ["#9E5A48", "#8B6A4A"][seed % 2]];
  const legs: SculptOp[] = [-1, 1].flatMap((s): SculptOp[] => [-0.58, 0.6].flatMap((lx): SculptOp[] => lying
    ? [{ op: "limb", a: [lx, 0.42, 0.26 * s], b: [lx + 0.42, 0.12, 0.34 * s], ra: 0.17, rb: 0.1, color: coat, k: 0.1 }, { op: "limb", a: [lx + 0.42, 0.1, 0.34 * s], b: [lx - 0.25, 0.08, 0.36 * s], ra: 0.09, rb: 0.07, color: coat, k: 0.04 }]
    : [{ op: "limb", a: [lx, 1.4, 0.2 * s], b: [lx + 0.04, 0.78, 0.19 * s], ra: 0.17, rb: 0.085, color: coat, k: 0.12 }, { op: "limb", a: [lx + 0.04, 0.78, 0.19 * s], b: [lx, 0.06, 0.19 * s], ra: 0.085, rb: 0.075, color: coat, k: 0.04 }]));
  const v = (a: number, b: number, c = 0) => [a, b - drop, c] as const;
  return {
    shape: "sculpt", at: [at(x, z)[0], y, at(x, z)[1]], turnDeg, cell: 0.055, finish: "plain", seed, solid: { r: 0.9 },
    ops: [
      { op: "egg", at: v(0, 1.52), r: [0.95, 0.44, 0.38], color: coat, k: 0.1 },
      { op: "egg", at: v(-0.05, 1.98), r: [0.44, 0.38, 0.26], color: coat, k: 0.25 },
      { op: "limb", a: v(0.75, 1.5), b: v(1.2, 1.42), ra: 0.24, rb: 0.17, color: coat, k: 0.2 },
      { op: "limb", a: v(1.2, 1.42), b: v(1.52, 2.2), ra: 0.17, rb: 0.115, color: coat, k: 0.12 },
      { op: "limb", a: v(1.5, 2.24), b: v(1.92, 2.13), ra: 0.14, rb: 0.085, color: coat, k: 0.06 },
      { op: "limb", a: v(1.44, 2.34, 0.08), b: v(1.4, 2.42, 0.11), ra: 0.045, rb: 0.02, color: coat, k: 0.02 },
      { op: "limb", a: v(1.44, 2.34, -0.08), b: v(1.4, 2.42, -0.11), ra: 0.045, rb: 0.02, color: coat, k: 0.02 },
      { op: "limb", a: v(-0.92, 1.6), b: v(-1.02, 1.05), ra: 0.05, rb: 0.035, color: coat, k: 0.04 },
      ...legs,
      { op: "block", at: v(-0.05, 1.72), half: [0.52, 0.34, 0.46], round: 0.14, taper: 0.35, color: cloth, k: 0.03 },
      { op: "block", at: v(-0.05, 2.22), half: [0.4, 0.13, 0.24], round: 0.1, color: "#C7A05C", k: 0.05 },
    ],
  };
}
/** A weathered lump of the plateau's own limestone. */
function boulder(x: number, z: number, y: number, size: number, seed: number): Part {
  const r = new Rng(seed);
  const color = r.pick(["#C9B48F", "#C0A982", "#D0BD9A"]);
  const w = size / 2;
  return {
    shape: "sculpt", at: [at(x, z)[0], y, at(x, z)[1]], turnDeg: r.range(0, 360), cell: size * 0.075, finish: "rock", seed, solid: size > 0.9 ? { r: w * 0.9 } : undefined,
    ops: [
      { op: "block", at: [0, w * 0.28, 0], half: [w, w * r.range(0.45, 0.7), w * r.range(0.6, 0.85)], round: w * 0.16, rot: [r.range(-9, 9), 0, r.range(-12, 12)], taper: r.range(0.1, 0.35), color },
      { op: "block", at: [w * r.range(0.5, 0.9), w * 0.1, w * r.range(-0.6, 0.6)], half: [w * 0.5, w * 0.35, w * 0.42], round: w * 0.12, rot: [0, r.range(0, 60), 8], color, k: w * 0.08 },
      ...Array.from({ length: 4 }, (): SculptOp => ({ op: "egg", at: [r.range(-1, 1) * w, r.range(0.2, 1) * w, r.pick([-0.8, 0.8]) * w], r: [w * r.range(0.2, 0.6), w * 0.22, w * 0.3], rot: [0, r.range(0, 90), r.range(-30, 30)], color, k: w * 0.12, cut: true })),
    ],
  };
}
const HILL = 7.5;
const lookout: Part[] = [
  camel(-569.5, 964.5, HILL, 160, true, 1), camel(-565, 960.5, HILL, 200, false, 2), camel(-591, 960, HILL, 40, true, 3),
  ...[[-584.5, 969.5, 0.9], [-583.2, 968.7, 0.5], [-575.6, 971.6, 0.6], [-590.5, 973, 1.4], [-588.6, 974.2, 0.7], [-572, 967.8, 0.45], [-600, 965, 1.8], [-560, 971, 1.2], [-578, 958, 1.1], [-571, 988, 1.3], [-589, 990, 0.9]].map(([x, z, size], i) => boulder(x, z, HILL, size, 750 + i)),
  spill(-609, -551, 955, 994, HILL, 130, [0.05, 0.2], 742),
];

export const record: LandmarkRecord = {
  id: "giza",
  version: 1,
  family: "complex",
  identity: { wikidata: "Q12508", osm: ["way/4420397", "way/4420396", "way/4420398", "way/540058405"] },
  anchor: { lat: 29.975, lon: 31.1313 },
  turnDeg: 0,
  radius: 900,
  datum: 60,
  replaces: { ids: [], within: [[at(-830, -430), at(-120, -430), at(-120, -130), at(330, -130), at(440, -40), at(440, 534), at(330, 560), at(340, 660), at(240, 690), at(240, 870), at(-830, 870)]] },
  zones: [
    { ring: DESERT, no: ["trees", "plants", "walls"] },
    { ring: box(262, 440, 392, 534), no: ["paths"] },
  ],
  levels: [
    { ring: [at(-124, -122), at(224, -122), at(224, 176), at(-124, 176)], y: LEVEL.khufu, ease: 42 },
    { ring: [at(-486, 186), at(-216, 186), at(-216, 482), at(-486, 482)], y: LEVEL.khafre, ease: 44 },
    { ring: box(-222, -100, 328, 384), y: T, ease: 34 },
    { ring: box(-642, -420, 678, 806), y: Q, ease: 46 },
    { ring: box(-694, -536, 806, 866), y: LEVEL.queens, ease: 40 },
    { ring: box(-610, -550, 955, 995), y: 7.5, ease: 95 },
    { ring: [at(98, 624), at(142, 619), at(147, 665), at(103, 670)], y: -28, ease: 26 },
    { ring: [at(286, 416), at(420, 416), at(420, 470), at(372, 466), at(286, 448)], y: P, ease: 12 },
    { ring: box(366, 470, 412, 530), y: V, ease: 26 },
  ],
  grades: [{ line, half: 6, ease: 8 }],
  paint: [{ ring: DESERT, ground: "sand" }],
  sun: { bearing: 142, altitude: 38 },
  haze: 0.00022,
  parts: [
    ...khufu, ...chevrons, ...khafre, ...menkaure, ...breach, ...granite, ...queens, ...mastabas, ...mortuary, ...mortuary3, ...precinct,
    { shape: "path", line, half: 4.4, skin: { color: "#CDB68E", finish: "paving" } },
    ...valley, ...sphinxTemple, ...pit, ...sphinx, ...khentkawes, ...stones, ...lookout,
  ],
  credits: ["© OpenStreetMap contributors (outlines and positions)", "Modelled for Planet Crossing from published dimensions"],
};

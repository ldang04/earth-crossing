import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ATMOSPHERE, LAMPLIGHT, NOISE } from "../world/glsl.ts";
import { uniforms as world } from "../world/materials.ts";
import type { Emote } from "./emotes.ts";
import { sculpt } from "./sdf.ts";

/**
 * The little things that appear over a head: hearts, tears, a rain cloud. Each is a padded felt shape sewn onto a
 * card of cream paper, so it stands out from any street behind it. Units are metres.
 */
type Flat = (x: number, y: number) => number;
type Layer = { f: Flat; color: string; /** Nearer the eye than the layers below. */ lift?: number; puff?: number; /** Above 1 it gives light. */ bright?: number };
type Shape = { layers: Layer[]; /** The card behind it. */ card?: string | null; w: number; h: number };

const INK = "#5A3C2A";
const CREAM = "#FFF5E5";
const TOMATO = "#D54835";
const OCHRE = "#F3C15B";
const MINT = "#6FB89C";
const BLUE = "#4F86C6";
const PINK = "#F08C93";

const dot = (cx: number, cy: number, r: number): Flat => (x, y) => Math.hypot(x - cx, y - cy) - r;
/** A line from a to b that may grow or shrink on the way. */
const line = (ax: number, ay: number, bx: number, by: number, ra: number, rb = ra): Flat => {
  const [dx, dy] = [bx - ax, by - ay];
  const l2 = dx * dx + dy * dy || 1e-9;
  return (x, y) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
    return Math.hypot(x - ax - dx * t, y - ay - dy * t) - (ra + (rb - ra) * t);
  };
};
const any = (...fs: Flat[]): Flat => (x, y) => Math.min(...fs.map((f) => f(x, y)));
const melt = (k: number, ...fs: Flat[]): Flat => (x, y) => fs.slice(1).reduce((d, f) => {
  const e = f(x, y);
  const h = Math.max(k - Math.abs(d - e), 0) / k;
  return Math.min(d, e) - h * h * k * 0.25;
}, fs[0](x, y));
/** Points round a circle. `deep` runs from 2, a plain polygon, to `n`, needle thin. */
const star = (r: number, n: number, deep: number, round: number): Flat => {
  const an = Math.PI / n;
  const en = Math.PI / deep;
  const [ax, ay, ex, ey] = [Math.cos(an), Math.sin(an), Math.cos(en), Math.sin(en)];
  return (px, py) => {
    const a = Math.atan2(px, py);
    const bn = (((a % (2 * an)) + 2 * an) % (2 * an)) - an;
    const l = Math.hypot(px, py);
    let x = l * Math.cos(bn) - r * ax;
    let y = l * Math.abs(Math.sin(bn)) - r * ay;
    const t = Math.max(0, Math.min((r * ay) / ey, -(x * ex + y * ey)));
    x += ex * t;
    y += ey * t;
    return Math.hypot(x, y) * Math.sign(x) - round;
  };
};
const heart: Flat = melt(0.03, line(-0.088, 0.055, 0, -0.105, 0.088, 0.024), line(0.088, 0.055, 0, -0.105, 0.088, 0.024));
const cloud: Flat = melt(0.03, dot(-0.19, -0.03, 0.095), dot(-0.07, 0.055, 0.125), dot(0.085, 0.03, 0.115), dot(0.2, -0.035, 0.09), line(-0.18, -0.055, 0.19, -0.055, 0.07));
const petals = (n: number, at: number, r: number): Flat => melt(0.012, ...Array.from({ length: n }, (_, i) => dot(Math.sin((i / n) * Math.PI * 2) * at, Math.cos((i / n) * Math.PI * 2) * at, r)));
/** A thread that has wound itself into a knot, with one end trailing off. */
const curl = (): Flat[] => {
  const at = Array.from({ length: 30 }, (_, i) => {
    const [a, r] = [i * 0.42 + 0.6, 0.02 + i * 0.0036];
    return [Math.cos(a) * r - 0.03, Math.sin(a) * r * 0.92];
  });
  at.push([0.13, 0.035], [0.17, -0.02], [0.215, -0.005]);
  return at.slice(1).map(([x, y], i) => line(at[i][0], at[i][1], x, y, 0.0175));
};

/** Everything that can be cut out, by name. Some come in several colours, written after a colon. */
const SHAPES: Record<string, (color: string) => Shape> = {
  heart: (c) => ({ layers: [{ f: heart, color: c || TOMATO, puff: 0.045 }], w: 0.23, h: 0.21 }),
  bang: () => ({ layers: [{ f: any(line(0, 0.15, 0, -0.045, 0.062, 0.034), dot(0, -0.17, 0.047)), color: TOMATO, puff: 0.036 }], w: 0.12, h: 0.27 }),
  dash: (c) => ({ layers: [{ f: line(0, -0.05, 0, 0.05, 0.017, 0.028), color: c || OCHRE, puff: 0.022 }], w: 0.08, h: 0.13 }),
  flower: (c) => ({ layers: [{ f: petals(5, 0.055, 0.043), color: c, puff: 0.02 }, { f: dot(0, 0, 0.034), color: c === OCHRE ? CREAM : OCHRE, lift: 0.018, puff: 0.022 }], w: 0.14, h: 0.14 }),
  cloud: () => ({ layers: [{ f: cloud, color: "#7C8AA6", puff: 0.075 }], w: 0.34, h: 0.23 }),
  drop: () => ({ layers: [{ f: line(0, -0.03, 0, 0.07, 0.044, 0.006), color: BLUE, puff: 0.03 }], w: 0.08, h: 0.12 }),
  yarn: () => ({ layers: [{ f: any(...curl()), color: "#EE7F8E", puff: 0.024 }], w: 0.24, h: 0.17 }),
  puff: (c) => ({ layers: [{ f: melt(0.02, dot(-0.05, -0.012, 0.055), dot(0.03, 0.022, 0.07), dot(0.04, -0.035, 0.05)), color: c || "#FFFFFF", puff: 0.045 }], card: c ? CREAM : "#8E9BB0", w: 0.15, h: 0.13 }),
  vein: () => ({
    // Four little elbows with their backs together: something about to burst.
    layers: [{ f: any(...[[1, 1], [-1, 1], [1, -1], [-1, -1]].flatMap(([a, b]) => [line(a * 0.045, b * 0.13, a * 0.05, b * 0.05, 0.023, 0.026), line(a * 0.05, b * 0.05, a * 0.13, b * 0.045, 0.026, 0.023)])), color: TOMATO, puff: 0.026 }],
    w: 0.2, h: 0.2,
  }),
  zed: () => ({ layers: [{ f: any(line(-0.066, 0.075, 0.066, 0.075, 0.024), line(0.066, 0.075, -0.066, -0.075, 0.024), line(-0.066, -0.075, 0.066, -0.075, 0.024)), color: BLUE, puff: 0.026 }], w: 0.14, h: 0.15 }),
  bubble: () => ({ layers: [{ f: cloud, color: "#FFFBF2", puff: 0.04 }], card: "#C99A7C", w: 0.34, h: 0.23 }),
  bead: (c) => ({ layers: [{ f: dot(0, 0, 0.042), color: c, puff: 0.036 }], card: c === INK ? null : "#C99A7C", w: 0.08, h: 0.08 }),
  bulb: () => ({
    layers: [
      { f: melt(0.05, dot(0, 0.045, 0.108), line(0, 0, 0, -0.075, 0.056)), color: "#FFCB4D", puff: 0.06, bright: 1.25 },
      { f: any(line(-0.036, -0.112, 0.036, -0.112, 0.02), line(-0.03, -0.15, 0.03, -0.15, 0.018)), color: "#8C7A6C", puff: 0.03 },
    ],
    w: 0.17, h: 0.21,
  }),
  note: (c) => ({ layers: [{ f: any(melt(0.01, dot(-0.045, -0.085, 0.046), dot(-0.03, -0.079, 0.046)), line(0.006, -0.07, 0.006, 0.11, 0.015), line(0.006, 0.108, 0.075, 0.045, 0.019, 0.014)), color: c, puff: 0.026 }], w: 0.15, h: 0.17 }),
  pair: (c) => ({
    layers: [{ f: any(dot(-0.092, -0.08, 0.044), dot(0.072, -0.055, 0.044), line(-0.056, -0.07, -0.056, 0.085, 0.014), line(0.107, -0.045, 0.107, 0.11, 0.014), line(-0.056, 0.09, 0.107, 0.115, 0.024)), color: c, puff: 0.026 }],
    w: 0.19, h: 0.18,
  }),
  star: () => ({ layers: [{ f: star(0.105, 5, 2.9, 0.018), color: "#FFC93F", puff: 0.034, bright: 1.12 }], w: 0.17, h: 0.17 }),
  spark: (c) => ({ layers: [{ f: star(0.11, 4, 2.75, 0.012), color: c || "#FFC93F", puff: 0.026, bright: 1.12 }], w: 0.16, h: 0.16 }),
  paper: (c) => ({ layers: [{ f: (x, y) => Math.max(Math.abs(x) - 0.04, Math.abs(y) - 0.026), color: c, puff: 0.012 }], card: null, w: 0.07, h: 0.06 }),
};

const RIM = 0.021;
const cache = new Map<string, THREE.BufferGeometry>();
function shape(name: string): THREE.BufferGeometry {
  const hit = cache.get(name);
  if (hit) return hit;
  const [kind, tint = ""] = name.split(":");
  const { layers, card = CREAM, w, h } = SHAPES[kind](tint);
  const cell = 0.0095;
  const box = (d: number): [number[], number[]] => [[-w - 0.03, -h - 0.03, -d], [w + 0.03, h + 0.03, d]];
  const finish = (g: THREE.BufferGeometry, color: string, bright: number, f: Flat | null) => {
    const [at, shade] = [g.getAttribute("position"), g.getAttribute("color")];
    const c = new THREE.Color(color).multiplyScalar(bright);
    const edge = new Float32Array(at.count);
    for (let i = 0; i < at.count; i++) {
      const s = f ? THREE.MathUtils.lerp(0.72, 1, THREE.MathUtils.smoothstep(shade.getX(i), 0.45, 0.92)) : 1;
      shade.setXYZ(i, c.r * s, c.g * s, c.b * s);
      // How far in from the outline, for the stitches. The card has none.
      edge[i] = f && at.getZ(i) > 0 ? -f(at.getX(i), at.getY(i)) : -1;
    }
    g.setAttribute("edge", new THREE.BufferAttribute(edge, 1));
    return g;
  };
  const parts = layers.map(({ f, color, lift = 0, puff = 0.03, bright = 1 }) => {
    // Every slice of the pillow asks about the same outline, so each point of it is worked out once.
    const known = new Map<number, number>();
    const outline = (x: number, y: number) => {
      const at = Math.round(x * 1e5) * 1e6 + Math.round(y * 1e5);
      let d = known.get(at);
      if (d === undefined) known.set(at, (d = f(x, y)));
      return d;
    };
    const pillow = (x: number, y: number, z: number) => {
      const d = outline(x, y);
      return Math.hypot(Math.max(d + puff, 0), z) - puff - Math.min(Math.max(-d - puff, 0), 0.06) * 0.4;
    };
    return finish(sculpt(pillow, ...box(puff + 0.045), cell), color, bright, f).translate(0, 0, lift);
  });
  if (card) {
    const all = any(...layers.map((l) => l.f));
    parts.push(finish(sculpt((x, y, z) => Math.max(all(x, y) - RIM, Math.abs(z) - 0.012), ...box(0.032), cell), card, 1, null).translate(0, 0, -0.012));
  }
  const made = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  cache.set(name, made);
  return made;
}

/** One felt for every shape. Colour comes with the shape, so a crowd of them shares a single program. */
let felt: THREE.MeshStandardMaterial | null = null;
function material() {
  if (felt) return felt;
  felt = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, vertexColors: true });
  felt.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, world);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float edge; varying float vEdge; varying vec3 vObj; varying vec3 vWp;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvEdge = edge; vObj = position; vWp = (modelMatrix * vec4(transformed, 1.)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying float vEdge; varying vec3 vObj; varying vec3 vWp;\n${NOISE}${ATMOSPHERE}${LAMPLIGHT}`)
      .replace("#include <color_fragment>", `
        diffuseColor.rgb *= vColor.rgb; float px = length(fwidth(vObj.xy)); float near = clamp(1.6 - px * 300., 0., 1.);
        float wool = vnoise(vObj.xy * 90.) * .6 + vnoise(vObj.xy * vec2(210., 170.)) * .4; diffuseColor.rgb *= mix(.98, .88 + wool * .2, near);
        float sewn = smoothstep(.0042, .0024, abs(vEdge - .015)) * smoothstep(.3, .42, abs(fract(atan(vObj.y, vObj.x) * 4.6) - .5) * 2.);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .45 + .5, sewn * near * .75);`)
      // These face the lens whatever the hour, so they borrow some of the sun they would otherwise turn away from.
      .replace("#include <normal_fragment_maps>", "normal = normalize(normal + (viewMatrix * vec4(uSunDir, 0.)).xyz * .5);")
      .replace("#include <fog_fragment>", "gl_FragColor.rgb += diffuseColor.rgb * (vec3(.12) + (lamplight(vWp, inverseTransformDirection(normal, viewMatrix)) * .8 + vec3(.3, .3, .34)) * uNight);");
  };
  felt.customProgramCacheKey = () => "emote-felt";
  return felt;
}

/**
 * Where one piece is right now. `x` runs to the right of the screen and `y` straight up, from the top of the hat or,
 * with `face`, from the middle of the head. `out` starts it that far to the side, clear of the hair, at any size.
 */
type Place = { x: number; y: number; z?: number; turn?: number; size: number; face?: boolean; out?: number };
type Piece = { shape: string; at: (t: number) => Place };
type Show = { /** How far it reaches above the hat. */ tall: number; pieces: Piece[] };

const GONE: Place = { x: 0, y: 0, size: 0 };
/** Springs open a little too far, then settles. */
const pop = (t: number, over = 0.3) => {
  const x = Math.max(0, Math.min(1, t / over)) - 1;
  return t <= 0 ? 0 : 1 + 2.9 * x * x * x + 1.9 * x * x;
};
/** Life of a thing that keeps coming back, 0 to 1, or -1 before its first time. */
const again = (t: number, every: number, first: number) => (t < first ? -1 : ((t - first) / every) % 1);
/** Grows at the start of its life and shrinks away at the end. */
const alive = (u: number, grow = 0.18, fade = 0.25) => (u < 0 ? 0 : Math.min(1, u / grow, (1 - u) / fade));
const each = <T>(list: readonly T[], make: (v: T, i: number) => Piece) => list.map(make);
const SIDES = [-1, 1] as const;

const SHOWS: Partial<Record<Emote, Show>> = {
  heart: {
    tall: 0.5,
    pieces: [
      { shape: "heart", at: (t) => ({ x: 0, y: 0.25, z: 0.05, turn: Math.sin(t * 2.6) * 0.1, size: pop(t - 0.22) * (1.02 + Math.max(0, Math.sin(t * 5.2)) * 0.12) }) },
      ...each([[-1, 0.4, 0], [1, 0.62, 1], [-1, 0.95, 1], [1, 1.12, 0]] as const, ([s, first, k]) => ({
        shape: k ? `heart:${PINK}` : "heart",
        at: (t) => {
          const u = again(t, 1.3, first);
          return { x: s * (0.04 + u * 0.16 + Math.sin(u * 7) * 0.03), out: s * 0.36, y: -0.12 + u * 0.62, face: true, turn: -s * 0.25 + Math.sin(u * 8) * 0.12, size: alive(u) * (0.4 + k * 0.08) };
        },
      })),
    ],
  },
  surprise: {
    tall: 0.55,
    pieces: [
      { shape: "bang", at: (t) => ({ x: 0, y: 0.29, z: 0.05, turn: Math.sin(t * 34) * 0.16 * Math.exp(-Math.max(0, t - 0.12) * 5), size: pop(t - 0.12, 0.24) * 1.02 }) },
      ...each([-1.05, -0.62, 0.62, 1.05], (a) => ({
        shape: "dash",
        at: (t) => ({ x: Math.sin(a) * (0.2 + 0.1 * pop(t - 0.16, 0.2)), y: 0.12 + Math.cos(a) * (0.12 + 0.12 * pop(t - 0.16, 0.2)), turn: -a, size: pop(t - 0.16, 0.2) * 0.95 }),
      })),
    ],
  },
  happy: {
    tall: 0.46,
    pieces: each([[-1.3, PINK], [-0.66, OCHRE], [0, TOMATO], [0.66, MINT], [1.3, "#8FB6E8"]] as const, ([a, c], i) => ({
      shape: `flower:${c}`,
      at: (t) => {
        const open = pop(t - 0.16 - Math.abs(i - 2) * 0.07);
        const lift = Math.max(0, Math.sin(t * 6.2 + i * 1.3)) * 0.03;
        return { x: Math.sin(a) * 0.5, y: -0.05 + Math.cos(a) * 0.34 + lift, turn: Math.sin(t * 3.1 + i) * 0.35 + (1 - Math.min(1, open)) * 2, size: open * (i % 2 ? 0.98 : 1.18) };
      },
    })),
  },
  rain: {
    tall: 0.56,
    pieces: [
      { shape: "cloud", at: (t) => ({ x: Math.sin(t * 1.2) * 0.025, y: 0.32 + Math.sin(t * 1.9) * 0.012, z: 0.06, size: pop(t - 0.08, 0.5) }) },
      ...each([-0.21, 0.09, -0.06, 0.22, -0.14, 0.16, 0.01, -0.24, 0.05, -0.1, 0.25, -0.18], (x, i) => ({
        shape: "drop",
        at: (t) => {
          const u = again(t, 0.72, 0.5 + ((i * 0.618) % 1) * 0.72);
          // Half fall before the face and half behind the shoulders.
          return { x: x * 1.05, y: 0.18 - u * u * 0.5 - u * 0.42, z: i % 2 ? 0.42 : 0.12, size: alive(u, 0.12, 0.2) * 0.82 };
        },
      })),
    ],
  },
  sad: {
    tall: 0.05,
    pieces: SIDES.flatMap((s) => each([0, 1, 2, 3], (i) => ({
      shape: "drop",
      at: (t) => {
        const u = again(t, 0.95, 0.2 + i * 0.237 + (s > 0 ? 0.1 : 0));
        const [vx, vy] = [0.44, 1.15 - 2.7 * u];
        return { x: s * u * vx, out: s * 0.24, y: 0.02 + 1.15 * u - 1.35 * u * u, z: 0.2, face: true, turn: Math.atan2(s * vx, -vy), size: alive(u, 0.2, 0.2) * 1.25 };
      },
    }))),
  },
  blush: {
    tall: 0.4,
    pieces: [
      { shape: "yarn", at: (t) => ({ x: 0, y: 0.2, z: 0.05, turn: Math.sin(t * 2.6) * 0.16 + (1 - Math.min(1, pop(t - 0.2, 0.5))) * 3, size: pop(t - 0.2, 0.5) * (1.05 + Math.sin(t * 5.2) * 0.05) }) },
      // Warmth coming off both cheeks.
      ...SIDES.flatMap((s) => each([0, 1], (i) => ({
        shape: "puff:#F7B0B2",
        at: (t) => {
          const u = again(t, 1.3, 0.3 + i * 0.65 + (s > 0 ? 0.2 : 0));
          return { x: s * (0.02 + u * 0.12), out: s * 0.43, y: -0.06 + u * 0.36, face: true, turn: s * u * 0.8, size: alive(u, 0.2, 0.4) * (0.42 + u * 0.2) };
        },
      }))),
    ],
  },
  angry: {
    tall: 0.46,
    pieces: [
      { shape: "vein", at: (t) => ({ x: 0, y: 0.23, z: 0.05, turn: 0.12, size: pop(t - 0.14, 0.22) * (1 + Math.max(0, Math.sin(t * 12.6)) * 0.16) }) },
      // Steam from both ears, fast at first and then billowing.
      ...SIDES.flatMap((s) => each([0, 1, 2, 3], (i) => ({
        shape: "puff",
        at: (t) => {
          const u = again(t, 0.84, 0.12 + i * 0.21);
          return { x: s * (1 - (1 - u) ** 2) * 0.46, out: s * 0.34, y: 0.06 + u * 0.1 + u * u * 0.26, z: (i % 2) * 0.05, face: true, turn: s * (u * 1.4 + i), size: alive(u, 0.12, 0.22) * (0.45 + u * 0.85) };
        },
      }))),
    ],
  },
  sleepy: {
    tall: 0.62,
    pieces: each([0, 1, 2], (i) => ({
      shape: "zed",
      at: (t) => {
        const u = again(t, 2.4, 0.1 + i * 0.8);
        return { x: -0.04 + u * 0.48 + Math.sin(u * 6) * 0.03, y: -0.02 + u * 0.56, z: 0.04, turn: -0.12 + Math.sin(u * 6) * 0.14, size: alive(u, 0.12, 0.14) * (0.52 + u * 0.8) };
      },
    })),
  },
  think: {
    tall: 0.6,
    pieces: [
      { shape: `bead:${CREAM}`, at: (t) => ({ x: -0.02, y: 0.02, z: 0.05, size: pop(t - 0.1) * 0.7 }) },
      { shape: `bead:${CREAM}`, at: (t) => ({ x: 0.04, y: 0.1, z: 0.05, size: pop(t - 0.2) * 1.05 }) },
      { shape: "bubble", at: (t) => ({ x: 0.12, y: 0.36 + Math.sin(t * 1.7) * 0.012, z: 0.04, size: pop(t - 0.3, 0.4) }) },
      ...each([0, 1, 2], (i) => ({
        shape: `bead:${INK}`,
        // One, two, three, and round again.
        at: (t) => ({ x: 0.12 + (i - 1) * 0.125, y: 0.355 + Math.sin(t * 1.7) * 0.012, z: 0.12, size: t < 0.6 ? 0 : Math.min(pop(((t - 0.6) % 1.9) - i * 0.22, 0.2), (1.9 - ((t - 0.6) % 1.9)) / 0.15) * 0.82 }),
      })),
    ],
  },
  idea: {
    tall: 0.54,
    pieces: [
      { shape: "bulb", at: (t) => ({ x: 0, y: 0.26, z: 0.05, turn: Math.sin(t * 20) * 0.12 * Math.exp(-Math.max(0, t - 0.44) * 5), size: pop(t - 0.44, 0.26) * 1.04 }) },
      ...each([-1.75, -1.05, -0.4, 0.4, 1.05, 1.75], (a, i) => ({
        shape: "dash",
        at: (t) => {
          const open = pop(t - 0.54, 0.24);
          const r = 0.17 + open * 0.075 + Math.sin(t * 9 + i * 3.14) * 0.012;
          return { x: Math.sin(a) * r, y: 0.3 + Math.cos(a) * r * 0.86, turn: -a, size: open * 0.68 };
        },
      })),
    ],
  },
  sing: {
    tall: 0.6,
    pieces: each([[-1, "note", TOMATO], [1, "pair", BLUE], [-1, "pair", MINT], [1, "note", "#E39A2B"]] as const, ([s, kind, c], i) => ({
      shape: `${kind}:${c}`,
      at: (t) => {
        const u = again(t, 2.2, 0.15 + i * 0.34);
        return { x: s * (0.16 + u * 0.28) + Math.sin(u * 9 + i) * 0.045, y: -0.1 + u * 0.55, z: 0.06, turn: Math.sin(u * 9 + i) * 0.24, size: alive(u, 0.12, 0.2) * 0.98 };
      },
    })),
  },
  starry: {
    tall: 0.46,
    pieces: each([[0, 0.26, 1.2, 0], [-0.33, 0.14, 0.85, 1], [0.33, 0.16, 0.85, 1], [-0.5, -0.12, 0.62, 1], [0.5, -0.1, 0.62, 1]] as const, ([x, y, size, spark], i) => ({
      shape: spark ? "spark" : "star",
      at: (t) => ({ x, y: y + Math.sin(t * 3 + i * 2) * 0.014, z: 0.04, turn: Math.sin(t * 2.2 + i) * 0.2, size: pop(t - 0.16 - i * 0.06) * size * (1 + Math.sin(t * 7 + i * 2.1) * 0.13) }),
    })),
  },
  laugh: {
    tall: 0.05,
    pieces: SIDES.flatMap((s) => each([0.75, 1.2, 1.65], (a) => ({
      shape: "dash",
      at: (t) => {
        const b = Math.abs(Math.sin(t * 11));
        return { x: s * Math.sin(a) * (0.1 + b * 0.05), out: s * 0.36, y: 0.12 + Math.cos(a) * (0.26 + b * 0.05), face: true, turn: -s * a, size: pop(t - 0.12) * (0.72 + b * 0.2) };
      },
    }))),
  },
  cheer: {
    tall: 0.5,
    pieces: each(Array.from({ length: 14 }), (_, i) => ({
      shape: `paper:${[TOMATO, OCHRE, MINT, "#8FB6E8", PINK][i % 5]}`,
      at: (t) => {
        const u = again(t, 0.95, 0.12 + (i % 7) * 0.035);
        const a = (i * 2.4) % 6.28;
        return u < 0 ? GONE : { x: Math.sin(a) * u * (0.3 + (i % 3) * 0.13), y: -0.04 + 1.75 * u - 1.7 * u * u, z: Math.cos(a) * 0.2, turn: a + u * (6 + (i % 4)), size: alive(u, 0.1, 0.25) * 1.15 };
      },
    })),
  },
  peace: {
    tall: 0.34,
    pieces: [{ shape: "spark", at: (t) => ({ x: 0, y: 0.16, z: 0.05, turn: (1 - Math.min(1, pop(t - 0.35))) * 1.6, size: pop(t - 0.35) * (1.05 + Math.sin(t * 6) * 0.07) }) }],
  },
};

/** The doll's head bone sits this far below the middle of its face, in metres. */
const FACE = 0.3;
/** From across the street the pieces grow by up to a half, so they stay as easy to read as the doll. */
const grown = (metres: number) => 1 + 0.45 * THREE.MathUtils.clamp((metres - 10) / 13.5, 0, 1.4);

/** Cuts the shapes out one at a time while nothing else is going on, so the first heart of the day comes without a hitch. */
export function prepare() {
  const names = [...new Set(Object.values(SHOWS).flatMap((s) => s.pieces.map((p) => p.shape)))];
  const next = () => {
    const name = names.shift();
    if (!name || !users) return;
    shape(name);
    window.setTimeout(next, 60);
  };
  window.setTimeout(next, 2500);
}

type Act = { kind: Emote; t: number; size: number; pieces: Array<{ mesh: THREE.Mesh; at: Piece["at"]; place: Place }> };
let users = 0;

/** What one doll has over its head. Shapes are shared by all of them, and let go of with the last doll. */
export class EmoteProps {
  readonly root = new THREE.Group();
  /** Metres from the neck to the top of the hat or hair. */
  crest = 0.65;
  /** How far a name should move up to clear what is there, in metres. */
  lift = 0;
  private acts: Act[] = [];

  constructor(private neck: THREE.Object3D) {
    users++;
  }

  /** What is there `t` seconds into a gesture. Anything from the one before shrinks away beside it. */
  update(kind: Emote | null, t: number, size: number, dt: number) {
    const show = kind ? SHOWS[kind] : undefined;
    let now = this.acts[this.acts.length - 1];
    if (show && (!now || now.kind !== kind || t < now.t)) this.acts.push((now = this.stage(kind!, show)));
    for (const act of [...this.acts]) {
      const live = show && act === now;
      act.t = live ? t : act.t + dt;
      act.size = live ? size : act.size - dt / 0.16;
      if (act.size <= 0 && !live) {
        for (const p of act.pieces) this.root.remove(p.mesh);
        this.acts.splice(this.acts.indexOf(act), 1);
        continue;
      }
      for (const p of act.pieces) {
        p.place = p.at(act.t);
        p.mesh.visible = p.place.size * act.size > 0.02;
        p.mesh.userData.size = act.size;
      }
    }
    const want = show ? show.tall * 1.45 + 0.05 : 0;
    this.lift += (want - this.lift) * (1 - Math.exp(-dt / 0.09));
  }
  clear() {
    for (const act of this.acts) for (const p of act.pieces) this.root.remove(p.mesh);
    this.acts = [];
  }

  private stage(kind: Emote, show: Show): Act {
    const act: Act = { kind, t: 0, size: 0, pieces: [] };
    for (const { shape: name, at } of show.pieces) {
      const mesh = new THREE.Mesh(shape(name), material());
      mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
      mesh.raycast = () => {};
      const piece = { mesh, at, place: GONE };
      // Placed for whichever lens is drawing, so the screen and the postcard both see it face on.
      mesh.onBeforeRender = (_gl, _scene, camera) => this.face(mesh, piece.place, camera);
      act.pieces.push(piece);
      this.root.add(mesh);
    }
    return act;
  }

  private face(mesh: THREE.Mesh, p: Place, camera: THREE.Camera) {
    AT.setFromMatrixPosition(this.neck.matrixWorld);
    AT.y += p.face ? FACE : this.crest;
    EYE.setFromMatrixPosition(camera.matrixWorld);
    const k = grown(EYE.distanceTo(AT));
    RIGHT.setFromMatrixColumn(camera.matrixWorld, 0);
    AT.addScaledVector(RIGHT, (p.out ?? 0) + p.x * k).addScaledVector(NEAR.set(-RIGHT.z, 0, RIGHT.x), p.z ?? 0);
    AT.y += p.y * k;
    TURN.setFromRotationMatrix(camera.matrixWorld).multiply(SPIN.setFromAxisAngle(FORWARD, p.turn ?? 0));
    mesh.matrixWorld.compose(AT, TURN, SIZE.setScalar(p.size * k * mesh.userData.size));
  }

  dispose() {
    this.clear();
    this.root.removeFromParent();
    if (--users > 0) return;
    for (const g of cache.values()) g.dispose();
    cache.clear();
    felt?.dispose();
    felt = null;
  }
}

const AT = new THREE.Vector3();
const EYE = new THREE.Vector3();
const RIGHT = new THREE.Vector3();
const NEAR = new THREE.Vector3();
const SIZE = new THREE.Vector3();
const TURN = new THREE.Quaternion();
const SPIN = new THREE.Quaternion();
const FORWARD = new THREE.Vector3(0, 0, 1);

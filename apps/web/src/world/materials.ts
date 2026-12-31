import * as THREE from "three";
import { ATMOSPHERE, LAMPLIGHT, LAMPS, NIGHT, NOISE, PORTHOLE } from "./glsl.ts";

const col = (hex: string) => new THREE.Color(hex);

/** One set of uniforms drives the whole diorama. */
export const uniforms = {
  uTime: { value: 0 },
  uFocus: { value: new THREE.Vector3() },
  uSunDir: { value: new THREE.Vector3(-0.5, 0.92, -0.42).normalize() },
  uSkyTop: { value: col("#6FA9DC") },
  uSkyLow: { value: col("#F3E3D0") },
  uSunGlow: { value: col("#FFC98A") },
  uHaze: { value: 0.0006 },
  /** 0 by day, 1 by night. */
  uNight: { value: 0 },
  uLamp: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) },
  uLampTint: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) },
  uStarTurn: { value: new THREE.Matrix3() },
  uHole: { value: 0 },
  uElevation: { value: 0 },
  uSnowline: { value: 9000 },
  uLawn: { value: col("#97BC55") },
  uDry: { value: col("#C9BC8A") },
  uPaving: { value: col("#CDBFAC") },
  /** Bedded rock by elevation, where the country is known for it: colours up a strip, the range they cover, and how much to show. */
  uStrata: { value: null as THREE.Texture | null },
  uStrataRange: { value: new THREE.Vector3(0, 1, 0) },
  /** What still water shows: the scene from below its surface, and the matrix that lays it back over the water. */
  uMirror: { value: null as THREE.Texture | null },
  uMirrorAt: { value: new THREE.Matrix4() },
  uMirrorOn: { value: 0 },
  /** 0 final, 1 shaded (one colour, same light), 2 silhouette. For comparing generator versions, never for visitors. */
  uMode: { value: 0 },
};
export type WorldUniforms = typeof uniforms;

if (import.meta.env.DEV) {
  const modes: Record<string, number> = { final: 0, shaded: 1, silhouette: 2 };
  (window as unknown as { __mode: (m: string) => void }).__mode = (m) => (uniforms.uMode.value = modes[m] ?? 0);
}

const STRATA = /* glsl */ `
uniform sampler2D uStrata; uniform vec3 uStrataRange;
vec3 bedded(vec3 c, float alt, vec2 p, float up, float near){
  if (uStrataRange.z < .5) return c;
  float wob = (fbm(p * .011) - .5) * 26. + (fbm(p * .07) - .5) * 12. * near;
  float a = alt + wob;
  vec3 s = texture2D(uStrata, vec2(clamp((a - uStrataRange.x) / (uStrataRange.y - uStrataRange.x), .002, .998), .5)).rgb;
  // Thin beds inside each formation, and streaks where water runs down the faces.
  float bed = h11(floor(a / 3.1)) * .55 + h11(floor(a / 11.) + 40.) * .45;
  float steep = smoothstep(.96, .72, up);
  s *= .74 + bed * mix(.22, .5, steep);
  s *= 1. - .22 * steep * smoothstep(.45, .8, vnoise(vec2(p.x + p.y, p.x - p.y) * .16));
  s = mix(s, s * vec3(.80, .86, .62), (1. - steep) * smoothstep(.5, .78, fbm(p * .05 + 3.)) * .6);
  float below = smoothstep(uStrataRange.y - 6., uStrataRange.y - 46., alt);
  return mix(c, s, max(below, smoothstep(.97, .88, up)));
}
`;

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

const BUMP = /* glsl */ `
vec3 bumpNormal(vec3 n, vec3 viewPos, float h, float face){
  vec3 dpx = dFdx(viewPos), dpy = dFdy(viewPos);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1) * face;
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
`;

/** Who is still up. Asked of a window's own place in the world, so its painted and its modelled self always agree. */
const LIT = /* glsl */ `
vec3 lit(vec3 at){ float home = vnoise(vec2(at.x * .83 + at.y * 2.3, at.z * .83 - at.y * 1.9)); float mood = vnoise(vec2(at.z * 1.3 + 5., at.x * 1.3 + at.y * 3.1));
  return mix(vec3(1.5, .72, .24), vec3(1.45, 1.02, .58), mood) * smoothstep(.61, .64, home) * (.55 + .6 * mood); }
`;

function patch(shader: Shader, edits: { vHead?: string; vNormal?: string; vBegin?: string; vEnd?: string; fHead?: string; fColor?: string; fNormal?: string; fRough?: string; fEnd?: string }) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\nvarying vec3 vWp;\nuniform float uTime; uniform vec3 uFocus;\n${edits.vHead ?? ""}`)
    .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${edits.vNormal ?? ""}`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>\n${edits.vBegin ?? ""}`)
    .replace("#include <project_vertex>", `#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.)).xyz;\n${edits.vEnd ?? ""}`);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\nvarying vec3 vWp;\nuniform float uTime; uniform vec3 uFocus; uniform float uMode;\n${NOISE}${ATMOSPHERE}${LAMPLIGHT}${BUMP}\n${LIT}\nfloat gBump; float gRough; float gSpark; vec3 gGlow;\n${edits.fHead ?? ""}`)
    .replace("#include <color_fragment>", `#include <color_fragment>\ngBump = 0.; gRough = .86; gSpark = 0.; gGlow = vec3(0.);\n${edits.fColor ?? ""}\nif (uMode > .5) diffuseColor.rgb = vec3(.62);`)
    .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\nroughnessFactor = gRough;\n${edits.fRough ?? ""}`)
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${edits.fNormal ?? "normal = bumpNormal(normal, -vViewPosition, gBump, faceDirection);"}`)
    .replace("#include <fog_fragment>", `${edits.fEnd ?? ""}\nif (uNight > .01) gl_FragColor.rgb += diffuseColor.rgb * lamplight(vWp, inverseTransformDirection(normal, viewMatrix)) + gGlow * uNight;\ngl_FragColor.rgb = haze(gl_FragColor.rgb, vWp, uFocus.y);\nif (uMode > 1.5) gl_FragColor.rgb = vec3(.16, .15, .17);`);
}

/** Buildings, roads and other generated surfaces. One shader draws tile, plaster, paving and glass from metre-space coordinates. */
export function surfaceMaterial(ground: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0 });
  m.onBeforeCompile = (shader) =>
    patch(shader, {
      vHead: `attribute vec4 aColor; attribute vec2 aUv; attribute vec4 aKind;
        varying vec3 vCol; varying vec2 vUv2; flat varying vec3 vKind; varying vec3 vWn;`,
      vEnd: `vCol = aColor.rgb * aColor.rgb; vUv2 = aUv; vKind = vec3(aKind.xy, aKind.z / 255.);
        vWn = normal;`,
      fHead: `${PORTHOLE} varying vec3 vCol; varying vec2 vUv2; flat varying vec3 vKind; varying vec3 vWn;
        float box(vec2 p, vec2 b, float s){ vec2 d = abs(p) - b; vec2 w = fwidth(p) * .75 + s; vec2 e = smoothstep(w, -w, d); return e.x * e.y; }`,
      fColor: `
        ${ground ? "" : "if (ign(gl_FragCoord.xy) < porthole(vWp) * 1.02) discard;"}
        vec3 c = vCol; float k = vKind.x; vec2 uv = vUv2; float px = length(fwidth(vWp));
        float fine = clamp(1.2 - px * 9., 0., 1.);
        if (k < .5) {
          // Plaster wall with windows painted at the exact spots the modelled ones will stand.
          vec2 cell = floor(uv); vec2 f = fract(uv) - vec2(.5, .54); float id = h21(cell + vKind.z * 91.);
          float along = dot(vWp.xz, vec2(vWn.z, -vWn.x));
          float patchy = fbm(vec2(along, vWp.y) * .55 + vKind.z * 40.);
          c *= .93 + patchy * .15;
          c *= 1. - .1 * smoothstep(.55, .9, vnoise(vec2(along * 3.1, vWp.y * .35)));
          if (vCol.r > vCol.g * 1.75 && vKind.z > .35) {
            vec2 b = vec2(along / .42, vWp.y / .16); b.x += .5 * mod(floor(b.y), 2.); vec2 bf = abs(fract(b) - .5);
            float mortar = max(smoothstep(.44, .5, bf.x), smoothstep(.36, .5, bf.y));
            c *= mix(1., .86 + .28 * h21(floor(b)), fine); c = mix(c, c * 1.35 + .05, mortar * .4 * fine); gBump = -mortar * .012 * fine;
          }
          vec2 hw = vKind.y < .5 ? vec2(.23, .26) : vKind.y < 1.5 ? vec2(.43, .37) : vec2(.36, .15);
          if (vKind.y > 1.5) f.y -= .18;
          float low = step(0., uv.y);
          float outer = box(f, hw + vec2(.035, .035), 0.) * low, inner = box(f, hw, 0.) * low;
          float cross1 = vKind.y < .5 ? max(smoothstep(.022, .012, abs(f.x)), smoothstep(.02, .012, abs(f.y - .04))) : smoothstep(.02, .012, abs(f.x));
          vec3 glass = mix(vec3(.045, .085, .10), vec3(.20, .33, .38), clamp((f.y / hw.y) * .5 + .5, 0., 1.) * .7 + id * .3);
          glass = mix(glass, vec3(.62, .52, .38), step(.8, id) * .4);
          c = mix(c, mix(vCol, vec3(.88, .82, .72), .55), outer);
          c = mix(c, mix(glass, vec3(.78, .74, .66), cross1 * .8), inner);
          gRough = mix(.9, vKind.y > .5 ? .22 : .35, inner); gSpark = inner;
          if (uNight > .01 && inner > .01) {
            vec2 wide = vec2(abs(dFdx(along)) + abs(dFdy(along)), abs(dFdx(vWp.y)) + abs(dFdy(vWp.y))) / max(fwidth(uv), vec2(1e-5)); float way = sign(dFdx(along) * dFdx(uv.x) + dFdy(along) * dFdy(uv.x));
            vec3 mid = vWp - vec3(vWn.z, 0., -vWn.x) * f.x * wide.x * way; mid.y -= f.y * wide.y; gGlow = lit(mid) * inner * (1. - cross1 * .75);
          }
          if (uv.y > .9) c = mix(c, vCol * 1.12 + .02, smoothstep(.035, .02, abs(fract(uv.y + .5) - .5)) * (1. - outer) * .8);
          c *= mix(.74, 1., smoothstep(.0, .16, uv.y));
          c = mix(c, c * vec3(.82, .8, .78), step(uv.y, .13));
        } else if (k < 1.5) {
          // Barrel tiles.
          vec2 t = vec2(uv.x / .36, uv.y / .5); float fx = fract(t.x); float hump = sqrt(max(0., 1. - pow(fx * 2. - 1., 2.)));
          t.y += (1. - hump) * .3; vec2 id = floor(t); vec2 f = fract(t);
          float v = h21(id + vKind.z * 57.);
          c *= mix(1., .82 + v * .36, .85); c = mix(c, c * vec3(1.12, .98, .86), step(.82, h21(id * 1.7)) * .6);
          float groove = mix(.38, 1.1, pow(hump, .75)); float lap = mix(1.06, .5, smoothstep(.0, 1., smoothstep(.8, 1., f.y)));
          c *= mix(.86, groove * lap * (1. + .1 * (1. - f.y)), clamp(1.35 - px * 7., 0., 1.));
          c = mix(c, vec3(dot(c, vec3(.35, .5, .15))), .14) * 1.04 + vec3(.012, .014, .012); gBump = (hump * .075 + (1. - f.y) * .045) * clamp(1.2 - px * 7., 0., 1.); gRough = .78;
        } else if (k < 2.5) {
          vec2 p = vWp.xz; c *= .9 + fbm(p * .8) * .2; vec2 t = abs(fract(p / 1.3) - .5);
          float j = smoothstep(.485, .5, max(t.x, t.y)); c *= 1. - .12 * j * fine; gRough = .95;
        } else if (k < 3.5) {
          c *= .96 + .08 * vnoise(vWp.xz * 2.3 + vWp.y * 1.7);
        } else if (k < 4.5) {
          vec2 t = vec2(uv.x / .42, uv.y / .34); t.x += .5 * mod(floor(t.y), 2.); vec2 id = floor(t), f = fract(t);
          float edge = max(smoothstep(.9, 1., f.y + .12 * pow(abs(f.x * 2. - 1.), 3.)), smoothstep(.93, 1., abs(f.x * 2. - 1.)));
          float q = clamp(1.3 - px * 7., 0., 1.);
          c *= mix(1., .8 + .4 * h21(id + vKind.z * 31.), .8); c *= 1. - .48 * edge * q; gBump = ((1. - f.y) * .05 - edge * .02) * q; gRough = .82;
        } else if (k < 5.5) {
          float s = abs(fract(uv.x / .55) - .5) * 2.; float rib = smoothstep(.86, .95, s); c *= .94 + .1 * vnoise(uv * vec2(.6, .2)); c *= 1. + rib * .12;
          gBump = rib * .05 * fine; gRough = .5;
        } else if (k < 6.5) {
          // Laid stone, in four hands: fine ashlar, great blocks, dry rubble, and brick.
          if (vKind.y < 1.5) {
            vec2 s = vKind.y < .5 ? vec2(1.05, .46) : vec2(1.7, .82); vec2 t = uv / s; float row = floor(t.y); t.x += .5 * mod(row, 2.) + h11(row) * .3; vec2 id = vec2(floor(t.x), row), f = abs(fract(t) - .5);
            float j = max(smoothstep(.5 - .012 / s.x, .5 - .004 / s.x, f.x), smoothstep(.5 - .012 / s.y, .5 - .004 / s.y, f.y));
            c *= .93 + .13 * h21(id) * fine + .06 * (1. - fine); c *= .93 + .13 * fbm(uv * .9 + 3.); c *= 1. - .3 * j * fine; gBump = -j * .012 * fine;
          } else if (vKind.y > 2.5) {
            vec2 b = uv / vec2(.5, .19); b.x += .5 * mod(floor(b.y), 2.); vec2 f = abs(fract(b) - .5); float j = max(smoothstep(.45, .5, f.x), smoothstep(.38, .5, f.y));
            c *= mix(1., .87 + .26 * h21(floor(b)), fine); c *= .93 + .14 * fbm(uv * .6 + 7.); c = mix(c, c * 1.3 + .045, j * .4 * fine); gBump = -j * .012 * fine;
          } else {
            vec3 v = voro(uv * vec2(1.15, 1.9)); c *= .7 + .42 * v.y; c *= mix(1., .45 + .55 * smoothstep(.02, .16, v.x), fine); c *= .9 + .2 * fbm(uv * 2.4); gBump = smoothstep(0., .3, v.x) * .07 * fine;
          }
          c *= 1. - .16 * smoothstep(.5, .85, vnoise(vec2(uv.x * 1.6, uv.y * .22))); gRough = .92;
        } else if (k < 7.5) {
          if (vKind.y > .5) { float n = fbm(vWp.xz * .8), m = vnoise(vWp.xz * 5.); c *= .84 + n * .3 + (m - .5) * .12 * fine; gRough = 1.; }
          else {
            // Weathered stone: broad stains, pits and a little lichen, the same from every side.
            vec3 w = abs(normalize(vWn)); vec2 q = w.y > .7 ? vWp.xz : vec2(w.x > w.z ? vWp.z : vWp.x, vWp.y); q += vKind.z * 3.;
            mat2 tw = mat2(.8, .6, -.6, .8); float big = fbm(q * .7), mid = fbm(tw * q * 2.6 + 5.); vec3 vo = voro(tw * q * 5.5); float pit = smoothstep(.62, .78, fbm(tw * q * 6. + 31.));
            c *= .72 + big * .34 + mid * .24; c *= 1. - pit * .16 * fine; c = mix(c, vec3(dot(c, vec3(.33))) * vec3(1.08, 1.06, .9) + .02, smoothstep(.5, .85, fbm(tw * q * 1.3 + 17.)) * .4);
            gBump = (mid * .045 - pit * .012) * fine; gRough = .97;
          }
        } else if (k < 8.5) {
          // Bronze: brown where hands and rain polish it, green where they do not.
          float v = fbm(vec2(vWp.x + vWp.z, vWp.y * .8) * 2.2), up = clamp(normalize(vWn).y, 0., 1.);
          c = mix(c, vec3(.16, .33, .27), smoothstep(.48, .72, v + (1. - up) * .06) * .55); c *= .84 + .3 * v; gRough = .42; gSpark = .55;
        } else if (k < 9.5) {
          // Marble in courses, with grey veins that never repeat.
          vec2 t = uv / vec2(1.3, .55); t.x += .5 * mod(floor(t.y), 2.); vec2 f = abs(fract(t) - .5); float j = max(smoothstep(.488, .498, f.x), smoothstep(.47, .492, f.y));
          float vein = 1. - smoothstep(.0, .05, abs(fbm(uv * .55 + h21(floor(t)) * 9.) - .5)); c *= .95 + .08 * h21(floor(t)) * fine; c *= 1. - vein * .07; c *= 1. - .13 * j * fine;
          c *= .94 + .1 * fbm(uv * .23); gRough = .62;
        } else if (k < 10.5) {
          vec2 t = vWp.xz / vec2(.92, .6); t.x += .5 * mod(floor(t.y), 2.); vec2 id = floor(t), f = abs(fract(t) - .5);
          float j = max(smoothstep(.465, .495, f.x), smoothstep(.445, .49, f.y));
          c *= .92 + .15 * h21(id); c *= .95 + .1 * fbm(vWp.xz * 1.5); c *= 1. - .22 * j * fine; gBump = -j * .014 * fine;
        } else if (k < 11.5) {
          float j = smoothstep(.47, .5, abs(fract(uv.y / 1.1) - .5)); c *= 1. - .2 * j * fine; c *= .95 + .1 * vnoise(vWp.xz * 3.); 
        } else if (k < 12.5) {
          vec2 p = vWp.xz; float big = fbm(p * .16), grit = h21(floor(p * 22.));
          c *= .9 + big * .2; c *= 1. + (grit - .5) * .1 * fine; vec3 v = voro(p * 2.1);
          c *= mix(1., .94 + v.y * .12, fine); c *= 1. - .1 * smoothstep(.09, .0, v.x) * fine; gBump = smoothstep(0., .16, v.x) * .008 * fine;
          c = mix(c, c * vec3(1.05, 1., .94), vnoise(p * .4)); gRough = .92;
        } else if (k < 13.5) {
          c *= .86 + .22 * fbm(vWp.xz * 3.);
        } else if (k < 14.5) {
          float n = fbm(vWp.xz * 1.4); c *= .84 + n * .3; c *= 1. + (h21(floor(vWp.xz * 14.)) - .5) * .14 * fine; gBump = n * .03;
          float edge = smoothstep(.55, 1., abs(uv.x) + n * .45 - .1); c = mix(c, c * vec3(.86, .95, .74), edge * .6);
        } else if (k < 15.5) {
          vec3 v = voro(vWp.xz * 5.); c *= .75 + v.y * .45; float sl = step(abs(fract(uv.y / .72) - .5), .17) * step(abs(uv.x), 1.35);
          c = mix(c, vec3(.27, .19, .13), sl); gBump = v.x * .03 * fine;
        } else if (k < 16.5) {
          vec3 v = voro(vWp.xz * 1.6); c *= .85 + v.y * .28; c *= mix(1., smoothstep(0., .12, v.x) * .35 + .65, fine); gBump = smoothstep(0., .25, v.x) * .04 * fine;
        } else if (k < 17.5 && vKind.y > .5) {
          // Squared setts laid in courses.
          vec2 t = vWp.xz / vec2(.34, .2); t.x += .5 * mod(floor(t.y), 2.) + h11(floor(t.y)) * .2; vec2 id = floor(t), f = abs(fract(t) - .5);
          float j = max(smoothstep(.41, .49, f.x), smoothstep(.36, .48, f.y)); c *= mix(1., .84 + .3 * h21(id), fine); c *= .8 + .4 * fbm(vWp.xz * .22 + 4.); c *= .93 + .14 * vnoise(vWp.xz * 1.1); c *= 1. - .34 * j * fine; gBump = -j * .018 * fine; gRough = .8;
        } else if (k < 17.5) {
          vec3 v = voro(vWp.xz * 2.5); c *= .84 + v.y * .28; c *= mix(1., smoothstep(0., .1, v.x) * .3 + .7, fine); gBump = smoothstep(0., .22, v.x) * .025 * fine;
        } else if (k > 18.5) {
          // Lacquered timber: long grain, sun-faded in places, and on the written side a column of carved, inked characters.
          float post = floor(uv.x / 10. + .5), x = uv.x - post * 10.; float grain = vnoise(vec2(x * 60. + post * 7., uv.y * 1.6 + post));
          c *= .92 + .13 * grain * fine + .05 * (1. - fine); c *= .93 + .14 * vnoise(vec2(post * 3.1, uv.y * .9)); gRough = .58; gBump = grain * .002 * fine;
          if (vKind.y > .5) {
            float size = .165; float row = floor(uv.y / size); vec2 g = vec2(x / size + .5, fract(uv.y / size)); float ink = 0.;
            float aa = clamp(fwidth(uv.y) / size, .02, .5);
            for (int i = 0; i < 6; i++) {
              vec2 q = vec2(post * 5.3 + float(i) * 1.7, row * 3.1 + float(i)); float a = h21(q), b = h21(q + 9.), e = h21(q + 21.);
              bool flat_ = i < 3; float across = flat_ ? g.y : g.x, run = flat_ ? g.x : g.y; float mid = flat_ ? .2 + .3 * float(i) + a * .1 : .18 + a * .64;
              ink = max(ink, smoothstep(.075 + aa, .075 - min(aa, .05), abs(across - mid)) * step(abs(run - .5 - (b - .5) * .2), .2 + e * .2));
            }
            float col = step(abs(g.x - .5), .5) * step(.66, uv.y) * step(uv.y, 1.75 + h11(post) * .3);
            c = mix(c, vec3(.018, .012, .01), mix(ink, .42, smoothstep(.12, .4, aa)) * col * .92);
          }
        } else {
          float id = floor(uv.y / .26); float f = abs(fract(uv.y / .26) - .5); c *= .82 + .32 * h11(id + 3.); c *= 1. - .5 * smoothstep(.44, .5, f) * fine;
          c *= .92 + .14 * vnoise(vec2(uv.x * 1.2, uv.y * 14.));
        }
        diffuseColor.rgb = c;`,
      fEnd: `if (gSpark > .01) { vec3 vd = normalize(vWp - cameraPosition); vec3 r = reflect(vd, normalize(vWn)); 
          float fr = .06 + .5 * pow(1. - abs(dot(vd, normalize(vWn))), 3.); gl_FragColor.rgb += skyColor(vec3(r.x, abs(r.y), r.z)) * fr * gSpark; }`,
    });
  if (ground) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -2;
  }
  m.customProgramCacheKey = () => `surface-${ground}`;
  return m;
}

const LAND = /* glsl */ `
  vec2 p = vWp.xz; float px = length(fwidth(vWp)); float fine = clamp(1.2 - px * 6., 0., 1.);
  float n1 = fbm(p * .07), n2 = fbm(p * .42 + 9.), n3 = vnoise(p * 2.7);
  vec3 grass = uLawn * (.84 + n1 * .24 + n2 * .14);
  grass = mix(grass, uLawn * vec3(1.18, 1.1, .72), smoothstep(.52, .75, n2) * .45);
  { vec2 b = p * 6.; b.x += .5 * mod(floor(b.y), 2.); float blade = smoothstep(.36, .1, abs(fract(b.x) - .5) + fract(b.y) * .4) * step(.45, h21(floor(b)));
    grass *= 1. + blade * .08 * fine; }
`;

export function terrainMaterial(tex: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLand = { value: tex };
    patch(shader, {
      vHead: "varying vec2 vLand; varying vec3 vWn;",
      vEnd: `vLand = position.xz / 1000. * (511. / 512.) + .5 / 512.; vWn = normal;`,
      fHead: "uniform sampler2D uLand; varying vec2 vLand; varying vec3 vWn; uniform vec3 uLawn; uniform vec3 uDry; uniform vec3 uPaving; uniform float uElevation; uniform float uSnowline;" + STRATA,
      fColor: `${LAND}
        vec2 wob = (vec2(vnoise(p * .55), vnoise(p * .55 + 31.)) - .5) * 5. / 1000.;
        vec4 land = texture2D(uLand, vLand + wob);
        vec4 w = smoothstep(vec4(.32), vec4(.62), land + (n3 - .5) * .22);
        vec3 meadow = mix(grass, uDry * (.85 + n2 * .28), .42 + (n1 - .5) * .7);
        vec3 wood = mix(uLawn * vec3(.5, .62, .42), vec3(.30, .21, .11), .3 + n2 * .4);
        vec3 sand = uDry * (.92 + n2 * .22);
        vec2 t = p / vec2(.82, .6); t.x += .5 * mod(floor(t.y), 2.); vec2 q = abs(fract(t) - .5); float j = max(smoothstep(.46, .49, q.x), smoothstep(.45, .49, q.y));
        vec3 paved = uPaving * (.8 + h21(floor(t)) * .13 + n2 * .14); paved *= 1. - .2 * j * fine;
        paved = mix(paved, mix(paved, grass, .6), smoothstep(.64, .84, n2 + (n3 - .5) * .3) * .7);
        vec3 c = mix(meadow, paved, w.a); c = mix(c, sand, w.b); c = mix(c, grass, w.r); c = mix(c, wood, w.g);
        float up = vWn.y; float rock = smoothstep(.80, .66, up + (n2 - .5) * .12);
        c = mix(c, vec3(.42, .37, .33) * (.75 + n2 * .5), rock * (1. - uStrataRange.z));
        c = bedded(c, vWp.y + uElevation, p, up, 1.);
        float snow = smoothstep(uSnowline - 120., uSnowline + 160., vWp.y + uElevation + (n1 - .5) * 420.) * smoothstep(.45, .72, up);
        c = mix(c, vec3(.88, .90, .95), snow);
        diffuseColor.rgb = c; gRough = .96; gBump = n3 * .02 * fine;`,
    });
  };
  m.customProgramCacheKey = () => "terrain";
  return m;
}

/** Low-detail relief out to the horizon, so alpine towns keep their skyline. */
export function farTerrainMaterial(hole: { value: THREE.Vector4 }, sink = 0): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uFarHole = hole;
    patch(shader, {
      vHead: "varying vec3 vWn; uniform vec4 uFarHole;",
      // In steep country the coarser ground bows down where it meets the finer, so nobody looks underneath it.
      vBegin: sink ? `{ vec2 w = (modelMatrix * vec4(transformed, 1.)).xz; vec2 o = max(uFarHole.xz - w, w - uFarHole.yw); transformed.y -= ${sink.toFixed(1)} * (1. - smoothstep(0., 240., max(o.x, o.y))); }` : "",
      vEnd: "vWn = normal;",
      fHead: "varying vec3 vWn; uniform vec3 uLawn; uniform vec3 uDry; uniform float uElevation; uniform float uSnowline; uniform vec4 uFarHole;" + STRATA,
      fColor: `
        if (vWp.x > uFarHole.x && vWp.x < uFarHole.y && vWp.z > uFarHole.z && vWp.z < uFarHole.w) discard;
        vec2 p = vWp.xz; float n1 = fbm(p * .004), n2 = fbm(p * .021), n3 = fbm(p * .09); float alt = vWp.y + uElevation; float up = vWn.y;
        vec3 c = mix(uLawn * .72, uDry * .85, smoothstep(.4, .7, n1)); 
        c = mix(c, uLawn * vec3(.36, .52, .34), smoothstep(.42, .6, n2 + (n3 - .5) * .4) * smoothstep(uSnowline - 100., uSnowline - 700., alt));
        float rock = max(smoothstep(.86, .7, up + (n3 - .5) * .2), smoothstep(uSnowline - 500., uSnowline - 150., alt + (n2 - .5) * 500.) * .85);
        c = mix(c, vec3(.47, .40, .36) * (.72 + n3 * .55), rock * (1. - uStrataRange.z));
        c = bedded(c, alt, p, up, 0.);
        float snow = smoothstep(uSnowline - 200., uSnowline + 250., alt + (n2 - .5) * 700.) * smoothstep(.42, .7, up + (n3 - .5) * .22);
        diffuseColor.rgb = mix(c, vec3(.90, .91, .95), snow); gRough = 1.;`,
    });
  };
  m.customProgramCacheKey = () => `far${sink}`;
  return m;
}

export function waterMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.2, metalness: 0 });
  m.onBeforeCompile = (shader) =>
    patch(shader, {
      vHead: "attribute vec4 aKind; flat varying float vStill;",
      vEnd: "vStill = step(.5, aKind.y);",
      fHead: "flat varying float vStill; uniform sampler2D uMirror; uniform mat4 uMirrorAt; uniform float uMirrorOn;",
      fColor: `
        vec2 p = vWp.xz; float t = uTime;
        float a = vnoise(p * .55 + vec2(t * .22, t * .13)), b = vnoise(p * 1.25 - vec2(t * .3, -t * .17)), d = vnoise(p * 3.1 + vec2(-t * .4, t * .45));
        float w = a * .55 + b * .3 + d * .15; gBump = w * .16;
        vec3 deep = vec3(.085, .30, .37), shallow = vec3(.25, .56, .58);
        vec3 c = mix(deep, shallow, smoothstep(.25, .75, w * .7 + fbm(p * .05) * .4));
        float crest = smoothstep(.655, .70, w) * smoothstep(120., 20., distance(vWp, cameraPosition)); c = mix(c, vec3(.80, .92, .90), crest * .55);
        if (vStill > .5) { c = vec3(.07, .17, .17); gBump *= .06; }
        diffuseColor.rgb = c; gRough = .22;`,
      fEnd: `vec3 vd = normalize(vWp - cameraPosition); vec3 wn = normalize(vec3((vnoise(vWp.xz * 1.1 + uTime * .3) - .5) * .28, 1., (vnoise(vWp.xz * 1.1 - uTime * .26 + 9.) - .5) * .28));
        vec3 r = reflect(vd, wn); float fr = .04 + .72 * pow(1. - max(dot(-vd, wn), 0.), 4.);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, skyColor(vec3(r.x, abs(r.y), r.z)), fr);
        if (vStill > .5) { vec4 q = uMirrorAt * vec4(vWp, 1.); vec2 uv = q.xy / q.w + wn.xz * vec2(.012, .03); vec3 seen = uMirrorOn > .5 ? texture2D(uMirror, uv).rgb : skyColor(vec3(r.x, abs(r.y), r.z));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, seen * vec3(.9, .96, .95), .42 + .5 * pow(1. - max(dot(-vd, vec3(0., 1., 0.)), 0.), 2.)); }`,
    });
  m.customProgramCacheKey = () => "water";
  return m;
}

const INSTANCE_HEAD = /* glsl */ `
  attribute vec4 iPos; attribute vec4 iScl; attribute vec4 iCol; attribute vec3 aFx;
  uniform vec4 uRange;
  vec3 iRot(vec3 p){ float c = cos(iPos.w), s = sin(iPos.w); return vec3(c*p.x + s*p.z, p.y, c*p.z - s*p.x); }
  float iGrow(vec2 focus){
    vec2 w = (modelMatrix * vec4(iPos.xyz, 1.)).xz; float d = distance(w, focus);
    return smoothstep(uRange.x, uRange.y, d) * (1. - smoothstep(uRange.z, uRange.w, d));
  }
`;
const INSTANCE_BEGIN = /* glsl */ `
  { float g = iGrow(uFocus.xz); vec3 q = iRot(transformed * iScl.xyz * vec3(mix(.6, 1., g), g, mix(.6, 1., g)) * step(.002, g));
    float ph = iCol.w * 6.28 + iPos.x * .35 + iPos.z * .27;
    float gust = .6 + .4 * sin(uTime * .37 + iPos.x * .03);
    q.x += aFx.y * gust * (sin(uTime * 1.35 + ph) * .045 + sin(uTime * 3.1 + ph * 2. + position.y * 2.) * .014);
    q.z += aFx.y * gust * (cos(uTime * 1.1 + ph * 1.3) * .035 + sin(uTime * 2.7 + ph + position.x * 3.) * .014);
    transformed = q + iPos.xyz; }
`;

/** x..y fades the prop in from near, z..w fades it out far away. After dark its glass may glow: 1 a home's window, 2 a shop's, 3 a lamp. */
export function instancedMaterial(range: [number, number, number, number], foliage: boolean, glow: 0 | 1 | 2 | 3 = 0): { material: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const uRange = { value: new THREE.Vector4(...range) };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, vertexColors: true, side: foliage ? THREE.DoubleSide : THREE.FrontSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRange = uRange;
    shader.uniforms.uGlow = { value: glow };
    patch(shader, {
      vHead: `${INSTANCE_HEAD} varying vec3 vFx; varying vec3 vInst; flat varying float vBid; flat varying vec3 vSeat;`,
      vNormal: "objectNormal = iRot(normalize(objectNormal / max(abs(iScl.xyz), vec3(.05))));",
      vBegin: INSTANCE_BEGIN,
      vEnd: "vFx = aFx; vInst = iCol.rgb; vBid = iScl.w; vSeat = (modelMatrix * vec4(iPos.xyz, 1.)).xyz;",
      fHead: `${PORTHOLE} varying vec3 vFx; varying vec3 vInst; flat varying float vBid; flat varying vec3 vSeat; uniform float uGlow;`,
      fColor: `
        if (ign(gl_FragCoord.xy) < porthole(vWp) * 1.02) discard;
        if (vBid < .5) { // Leaves and lamps between the lens and the walker thin out around them.
          vec3 head = uFocus + vec3(0., .25, 0.); vec3 ax = head - cameraPosition; float L = length(ax); ax /= L; vec3 v = vWp - cameraPosition; float t = dot(v, ax);
          float r = length(v - ax * t); float cut = smoothstep(1.7, 1., r * L / max(t, 1.)) * step(t, L - 1.3);
          // And right in front of the lens, but not when it stands where the walker does: up close a lamp is a lamp.
          float by = clamp(L * .25, .15, 1.); cut += smoothstep(3.2 * by, 1.6 * by, length(v));
          if (ign(gl_FragCoord.xy) < cut * .94) discard;
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vInst, vFx.x); gRough = mix(.85, .28, vFx.z); gSpark = vFx.z;
        if (uGlow > .5 && uNight > .01 && vFx.z > .45) gGlow = uGlow > 2.5 ? vec3(3.4, 2.15, .95) : uGlow > 1.5 ? vec3(1.5, 1.0, .5) : lit(vSeat) * step(.85, vFx.z);`,
      fNormal: foliage ? "normal = normalize(vNormal);" : "",
      fEnd: foliage
        ? `{ vec3 vd = normalize(vWp - cameraPosition); float back = pow(max(dot(vd, uSunDir), 0.), 2.); gl_FragColor.rgb += diffuseColor.rgb * uSunGlow * back * .35 * vFx.y; }`
        : `if (gSpark > .3) { vec3 vd = normalize(vWp - cameraPosition); vec3 wn = inverseTransformDirection(normal, viewMatrix); vec3 r = reflect(vd, wn);
            gl_FragColor.rgb += skyColor(vec3(r.x, abs(r.y), r.z)) * (.07 + .45 * pow(1. - abs(dot(vd, wn)), 3.)) * gSpark; }`,
    });
  };
  material.customProgramCacheKey = () => `inst-${foliage}`;
  const depth = new THREE.MeshDepthMaterial({ side: foliage ? THREE.DoubleSide : THREE.FrontSide });
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uRange });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nuniform float uTime; uniform vec3 uFocus;\n${INSTANCE_HEAD}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${INSTANCE_BEGIN}`);
  };
  depth.customProgramCacheKey = () => "inst-depth";
  return { material, depth };
}

export function skyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    vertexShader: "varying vec3 vDir; void main(){ vDir = position; gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.)).xyww; }",
    fragmentShader: `${NOISE}${ATMOSPHERE}${NIGHT} uniform float uTime; uniform float uNight; uniform mat3 uStarTurn; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); vec3 c = skyColor(d);
        if (d.y > .01) { vec2 p = d.xz / (d.y + .22) * 1.5 + uTime * .004; float n = fbm(p) * .7 + fbm(p * 2.3 + 4.) * .3;
          float cl = smoothstep(.50, .66, n) * smoothstep(.02, .2, d.y); float lit = smoothstep(.42, .72, fbm(p + uSunDir.xz * .14));
          c = mix(c, mix(vec3(.80, .74, .78), vec3(1.06, .99, .92), 1. - lit * .6), cl * .82); }
        if (uNight > .01) { vec3 n = skyColor(d); vec3 e = transpose(uStarTurn) * d; float cl = clouds(d, uTime);
          // The Milky Way lies where it does in the real sky, brightest toward its middle, with dust along its spine.
          float b = dot(e, vec3(-.8677, -.1981, .4560)), core = max(dot(e, vec3(-.0549, -.8734, -.4838)), 0.); vec2 q = e.xy * 3.1 + e.z * vec2(2.3, -1.9);
          float w = fbm(q * 2.1), band = exp(-b * b * mix(34., 20., core)) * (.35 + .9 * w) * (1. - .6 * smoothstep(.45, .7, fbm(q * 3.3 + 8.)) * exp(-b * b * 260.));
          n += mix(vec3(.050, .062, .105), vec3(.115, .098, .105), core) * band * smoothstep(.02, .4, d.y) * (1. - cl);
          n = mix(n, vec3(.042, .056, .112) + vec3(.10, .12, .18) * pow(max(dot(d, uSunDir), 0.), 6.), cl * .75);
          float m = distance(d, uSunDir), face = smoothstep(.0315, .0290, m); vec3 side = normalize(cross(uSunDir, vec3(0., 1., 0.))); vec2 mp = vec2(dot(d, side), dot(d, cross(side, uSunDir))) / .03;
          n += vec3(.20, .24, .36) * exp(-m * 15.) + vec3(1.02, .97, .85) * face * (1. - .42 * smoothstep(.44, .62, fbm(mp * 1.3 + 3.))) * (1. - cl * .7);
          c = mix(c, n, uNight); }
        gl_FragColor = vec4(c, 1.); }`,
  });
}

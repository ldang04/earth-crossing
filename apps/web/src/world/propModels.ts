import * as THREE from "three";
import { TABLE_TOP, type PropKind } from "@somewhere/shared";
import { LAMPLIGHT, NOISE } from "./glsl.ts";
import { uniforms } from "./materials.ts";
import { OUTDOORS } from "./outdoorProps.ts";
import { Build, CREAM, RED, S, WOOD, box, lathe, type Surface } from "./propKit.ts";

function table() {
  const b = new Build();
  b.add(new THREE.CylinderGeometry(1, 0.98, 0.06, 48), WOOD, S.wood, { p: [0, TABLE_TOP - 0.045, 0] });
  for (const z of [-0.42, 0.42]) for (const s of [-1, 1]) b.add(box(0.1, 1.24, 0.075), WOOD, S.wood, { p: [0, 0.47, z + s * 0.045], r: [0, 0, s * 0.72] });
  b.add(box(0.07, 0.07, 0.95), "#94592F", S.wood, { p: [0, 0.47, 0] });
  // A square cloth thrown over a round top: flat, then falling in soft folds, longest at the corners.
  const N = 64;
  const half = 1.32;
  const cloth = new THREE.PlaneGeometry(half * 2, half * 2, N, N);
  cloth.rotateX(-Math.PI / 2);
  const p = cloth.getAttribute("position");
  const uv = cloth.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    uv.setXY(i, x, z);
    const r = Math.hypot(x, z);
    const a = Math.atan2(z, x);
    const over = Math.max(0, r - 1.01);
    const fold = Math.sin(a * 16 + Math.sin(a * 3) * 1.4) * 0.075 * Math.min(1, over / 0.3);
    const out = over > 0 ? 1.01 + Math.min(over, 0.05) * 0.8 + over * 0.1 + fold : r;
    const k = r > 0 ? out / r : 1;
    p.setXYZ(i, x * k, TABLE_TOP - (over > 0 ? over * 0.98 - Math.min(over, 0.05) * 0.5 : 0), z * k);
  }
  cloth.computeVertexNormals();
  b.add(cloth, CREAM, S.gingham);
  return b.done();
}

const CANDLES: Array<[number, number, number]> = [[-0.115, 0.435, 0.035], [0.012, 0.435, -0.06], [0.125, 0.435, 0.045]];

function strawberry(b: Build, x: number, y: number, z: number, s: number, tilt = 0, turn = 0) {
  b.add(lathe([[0, -0.062], [0.022, -0.05], [0.042, -0.018], [0.047, 0.012], [0.036, 0.034], [0, 0.04]], 18), "#D8322B", S.berry, { p: [x, y, z], s, r: [tilt, turn, tilt * 0.6] });
}

function cake() {
  const b = new Build();
  b.add(lathe([[0, 0.012], [0.2, 0.012], [0.22, 0.03], [0.375, 0.04], [0.385, 0.052], [0.37, 0.056], [0.2, 0.048], [0, 0.048]], 48), "#FFFDF8", S.gloss);
  b.add(lathe([[0.275, 0.045], [0.3, 0.06], [0.302, 0.27], [0.292, 0.297], [0.265, 0.308], [0, 0.308]], 56), "#FFF6E8", S.frosting);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    b.add(new THREE.SphereGeometry(0.042, 12, 9), "#FFFAF0", S.frosting, { p: [Math.cos(a) * 0.3, 0.075, Math.sin(a) * 0.3], s: [1, 0.85, 1] });
    if (i % 2) b.add(new THREE.SphereGeometry(0.036, 12, 9), "#FFFAF0", S.frosting, { p: [Math.cos(a) * 0.255, 0.318, Math.sin(a) * 0.255], s: [1, 0.8, 1] });
  }
  // Halved strawberries pressed into the side, whole ones on top.
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    b.add(new THREE.SphereGeometry(0.047, 14, 10), "#DE4A3E", S.berry, { p: [Math.cos(a) * 0.297, 0.165, Math.sin(a) * 0.297], r: [0, -a, 0], s: [0.35, 1.15, 0.9] });
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    strawberry(b, Math.cos(a) * 0.165, 0.352, Math.sin(a) * 0.165, 1.15, 0.9, -a);
  }
  strawberry(b, 0.03, 0.362, 0.1, 1.2, 2.7, 0.6);
  strawberry(b, -0.045, 0.36, -0.035, 1.1, 2.9, 2);
  for (const [x, , z] of CANDLES) {
    b.add(new THREE.CylinderGeometry(0.0145, 0.0145, 0.19, 12), "#FFF8EE", S.stripes, { p: [x, 0.4, z] });
    b.add(new THREE.CylinderGeometry(0.0025, 0.0025, 0.03, 5), "#4A3328", S.plain, { p: [x, 0.507, z] });
  }
  return b.done();
}

const BALLOONS: Array<[number, number, number, string]> = [[-0.2, 2.18, 0.06, "#8FC7B2"], [0.24, 2.4, 0.03, "#F4C860"], [-0.02, 2.72, -0.1, "#EE8C8B"]];

function balloons() {
  const b = new Build();
  const sway = (_x: number, y: number) => Math.max(0, y - 0.15) * 0.42;
  b.add(lathe([[0, 0], [0.13, 0], [0.15, 0.03], [0.14, 0.13], [0.06, 0.17], [0.035, 0.2], [0.07, 0.25], [0, 0.22]], 20), "#D9B287", S.paper);
  b.add(new THREE.TorusGeometry(0.045, 0.014, 8, 20), RED, S.plain, { p: [0, 0.195, 0], r: [Math.PI / 2, 0, 0] });
  for (const [x, y, z, color] of BALLOONS) {
    const pts = Array.from({ length: 26 }, (_, i) => {
      const t = i / 25;
      const a = t * Math.PI;
      // Fuller at the crown, drawn in toward the knot.
      return [Math.sin(a) * 0.268 * (0.86 + 0.14 * t), -Math.cos(a) * 0.31 - (1 - t) ** 4 * 0.045] as [number, number];
    });
    b.add(lathe(pts, 32), color, S.gloss, { p: [x, y, z] }, sway);
    b.add(new THREE.ConeGeometry(0.036, 0.05, 12), color, S.gloss, { p: [x, y - 0.365, z] }, sway);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.2, 0), new THREE.Vector3(x * 0.25, y * 0.5, z * 0.3), new THREE.Vector3(x, y - 0.38, z));
    b.add(new THREE.TubeGeometry(curve, 18, 0.0055, 5), "#F6E9D2", S.plain, {}, sway);
  }
  return b.done();
}

function bow(b: Build, y: number, s: number) {
  for (const side of [-1, 1]) {
    b.add(new THREE.TorusGeometry(0.07, 0.024, 9, 22), RED, S.plain, { p: [side * 0.075 * s, y + 0.045 * s, 0], r: [0.25, 0, side * 0.5], s: [s, s * 0.72, s * 1.5] });
    b.add(box(0.045, 0.14, 0.012, 0.005), RED, S.plain, { p: [side * 0.07 * s, y + 0.008, 0.07 * s], r: [-1.35, 0, side * 0.55], s });
  }
  b.add(new THREE.SphereGeometry(0.034, 12, 10), "#B8322A", S.plain, { p: [0, y + 0.03 * s, 0], s });
}

function gift() {
  const b = new Build();
  b.add(box(0.38, 0.29, 0.38, 0.012), "#D9AE7C", S.paper, { p: [0, 0.145, 0] });
  b.add(box(0.41, 0.085, 0.41, 0.012), "#E2BB8B", S.paper, { p: [0, 0.31, 0] });
  for (const r of [0, Math.PI / 2]) {
    b.add(box(0.062, 0.268, 0.392, 0.004), RED, S.plain, { p: [0, 0.136, 0], r: [0, r, 0] });
    b.add(box(0.062, 0.092, 0.42, 0.004), RED, S.plain, { p: [0, 0.312, 0], r: [0, r, 0] });
  }
  bow(b, 0.36, 1.15);
  return b.done();
}

function bunting() {
  const b = new Build();
  const H = 2.45;
  for (const s of [-1, 1]) {
    b.add(new THREE.CylinderGeometry(0.032, 0.04, H, 12), "#C08A58", S.wood, { p: [s * 1.7, H / 2, 0] });
    b.add(new THREE.SphereGeometry(0.06, 14, 10), RED, S.gloss, { p: [s * 1.7, H + 0.03, 0] });
    b.add(new THREE.CylinderGeometry(0.15, 0.17, 0.06, 20), "#C08A58", S.wood, { p: [s * 1.7, 0.03, 0] });
  }
  const sag = (x: number) => H - 0.08 - 0.42 * (1 - (x / 1.7) ** 2);
  const line = new THREE.CatmullRomCurve3(Array.from({ length: 15 }, (_, i) => new THREE.Vector3(-1.7 + (i / 14) * 3.4, sag(-1.7 + (i / 14) * 3.4), 0)));
  b.add(new THREE.TubeGeometry(line, 40, 0.01, 6), "#F1DFC2", S.plain);
  const looks: Array<[string, Surface]> = [[CREAM, S.gingham], ["#8FC7B2", S.plain], [CREAM, S.plain], [RED, S.plain], ["#F4C860", S.plain]];
  for (let i = 0; i < 9; i++) {
    const x = -1.44 + i * 0.36;
    const tri = new THREE.PlaneGeometry(0.31, 0.38, 6, 6);
    const p = tri.getAttribute("position");
    const uv = tri.getAttribute("uv") as THREE.BufferAttribute;
    for (let k = 0; k < p.count; k++) {
      const t = 0.5 - p.getY(k) / 0.38;
      p.setX(k, p.getX(k) * (1 - t * 0.97));
      uv.setXY(k, p.getX(k), p.getY(k));
    }
    const [color, surface] = looks[i % looks.length];
    const slope = Math.atan((sag(x + 0.1) - sag(x - 0.1)) / 0.2);
    b.add(tri, color, surface, { p: [x, sag(x) - 0.19, 0], r: [0, 0, slope] }, (_x, y) => Math.max(0, sag(x) - y) * 0.9);
  }
  return b.done();
}

const MAKERS: Record<PropKind, () => THREE.BufferGeometry> = { table, cake, balloons, gift, bunting, ...OUTDOORS };
const made = new Map<PropKind, THREE.BufferGeometry>();
export function propGeometry(kind: PropKind) {
  let g = made.get(kind);
  if (!g) made.set(kind, (g = MAKERS[kind]()));
  return g;
}

function dress(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (shader) => {
    const { uTime, uNight, uLamp, uLampTint } = uniforms;
    Object.assign(shader.uniforms, { uTime, uNight, uLamp, uLampTint });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aFx; varying vec4 vFx; varying vec3 vObj; varying vec3 vWp; uniform float uTime;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.)).xyz;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vFx = aFx; vObj = position; float ph = modelMatrix[3].x + modelMatrix[3].z + position.x * 1.7;
        transformed.z += sin(uTime * 1.7 + ph) * aFx.w * .16; transformed.x += sin(uTime * 1.1 + ph * .6) * aFx.w * .09;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec4 vFx; varying vec3 vObj; varying vec3 vWp; ${NOISE}${LAMPLIGHT}
        float band(float x){ float w = fwidth(x) * .7 + .001; float f = fract(x); return smoothstep(.5 - w, .5 + w, f) - smoothstep(1. - w, 1., f) + (1. - smoothstep(0., w, f)); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float kind = floor(vFx.z + .5);
        if (kind == 1.) { float g = band(vFx.x / .17) + band(vFx.y / .17); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.60, .055, .045), g * .47); diffuseColor.rgb *= .95 + .07 * vnoise(vFx.xy * 260.); }
        else if (kind == 2.) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.70, .10, .08), step(.5, fract((vObj.y + atan(vObj.x, vObj.z) * .008) / .034))); }
        else if (kind == 3.) diffuseColor.rgb *= .95 + .07 * vnoise(vObj.xy * 60. + vObj.z * 40.);
        else if (kind == 5.) diffuseColor.rgb *= .78 + .36 * fbm(vec2(vFx.x * 34., vFx.y * 5.) + vObj.xz * 3.);
        else if (kind == 6.) diffuseColor.rgb *= .9 + .16 * fbm(vObj.xy * 40. + vObj.z * 31.);
        else if (kind == 7.) { vec2 q = vec2(atan(vObj.x, vObj.z) * 9. + vFx.x * 26., vFx.y * 9.); vec2 c = fract(q + vec2(step(1., mod(q.y, 2.)) * .5, 0.)) - .5; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.95, .72, .38), smoothstep(.17, .1, length(c * vec2(1.6, 1.)))); }
        else if (kind == 8.) diffuseColor.rgb *= .84 + .3 * fbm(vObj.xy * 9. + vObj.z * 5.);
        else if (kind == 9.) { vec2 q = vFx.xy / .3; vec2 id = floor(q); vec2 c = fract(q) - .5 - (h22(id) - .5) * .34; float pick = h21(id + 3.); float a = atan(c.x, c.y) + pick * 6.; float size = mix(.13, .3, h21(id + 8.));
          float tip = abs(fract(a * 5. / 6.2832) - .5) * 2.; float edge = size * mix(.46, 1., tip * tip); float w = fwidth(q.x) + .012; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93, .66, .22), smoothstep(edge + w, edge - w, length(c)) * step(.22, pick));
          vec2 seam = abs(fract(vFx.xy / .6) - .5); diffuseColor.rgb *= 1. - .22 * smoothstep(.482, .5, max(seam.x, seam.y)); diffuseColor.rgb *= .94 + .1 * vnoise(vFx.xy * 120.); }
        else if (kind == 10.) { vec2 q = vec2(atan(vObj.x, vObj.z) * 11., vObj.y / .034); q.x += .5 * mod(floor(q.y), 2.); vec2 f = fract(q) - .5; float strand = sqrt(max(0., 1. - 3.6 * f.y * f.y)) * (1. - .55 * smoothstep(.34, .5, abs(f.x))); diffuseColor.rgb *= .5 + .62 * strand + .12 * h21(floor(q)); }`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = kind == 4. ? .22 : kind == 7. ? .38 : kind == 3. ? .62 : .92;")
      .replace("#include <fog_fragment>", `if (kind == 8.) gl_FragColor.rgb = diffuseColor.rgb * mix(1.45, 2.3, uNight); else if (uNight > .01) gl_FragColor.rgb += diffuseColor.rgb * lamplight(vWp, inverseTransformDirection(normal, viewMatrix));
        float nv = max(dot(normalize(vViewPosition), normal), 0.); float rim = pow(1. - nv, 2.4);
        gl_FragColor.rgb += diffuseColor.rgb * vec3(1., .86, .7) * rim * (kind == 4. ? .75 : .3) * mix(1., .16, uNight); if (kind == 3.) gl_FragColor.rgb += vec3(.05, .035, .025) * (1. - uNight);`);
  };
  m.customProgramCacheKey = () => "decor";
  return m;
}
export const propMaterial = dress(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.92 }));

/** Cloth on the ground. Roads and squares are drawn a touch forward of the land, so cloth has to be drawn forward of them. */
export const rugMaterial = dress(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16 }));

/** A place that cannot take the prop: tomato stripes, unmistakable without relying on hue alone. */
export const refusedMaterial = new THREE.ShaderMaterial({
  transparent: true, side: THREE.DoubleSide,
  vertexShader: "varying vec3 n; varying vec3 v; void main(){ n = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.); v = -p.xyz; gl_Position = projectionMatrix * p; }",
  fragmentShader: "varying vec3 n; varying vec3 v; void main(){ float s = step(.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 16.)); float l = .75 + .25 * abs(dot(normalize(n), normalize(v))); gl_FragColor = vec4(mix(vec3(.72, .09, .05), vec3(1., .82, .74), s) * l, .72); }",
});

const LOGFIRE: Array<[x: number, y: number, z: number, size: number]> = [[0, 0.46, 0, 1.05], [-0.15, 0.36, 0.09, 0.72], [0.16, 0.38, 0.05, 0.78], [0.02, 0.32, -0.15, 0.7], [0.03, 0.3, 0.18, 0.56]];

/** Little flames with a warm halo, over the candles of a cake or the logs of a campfire. */
export function flames(kind: PropKind = "cake") {
  const g = new THREE.Group();
  const flame = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTime: uniforms.uTime },
    vertexShader: "varying vec2 v; varying float ph; uniform float uTime; void main(){ v = uv * 2. - 1.; ph = modelMatrix[3].x * 9. + modelMatrix[3].z * 7.; vec4 c = modelViewMatrix * vec4(0., 0., 0., 1.); float f = 1. + .1 * sin(uTime * 13. + ph); c.xy += position.xy * vec2(1., f); gl_Position = projectionMatrix * c; }",
    fragmentShader: "varying vec2 v; varying float ph; uniform float uTime; void main(){ vec2 q = v * 3.2; q.x += sin(uTime * 9. + ph) * .12 * max(q.y, 0.); float w = .42 * sqrt(clamp((q.y + .75) / 1.1, 0., 1.)) * smoothstep(1.35, -.2, q.y); float core = smoothstep(w, w * .35, abs(q.x)) * step(-.75, q.y); float halo = exp(-dot(v, v) * 5.) * .34; vec3 c = mix(vec3(2.6, 1.0, .22), vec3(3., 2.3, 1.1), smoothstep(.5, -.5, q.y)) * core + vec3(1., .55, .2) * halo; c *= 1. - smoothstep(.8, 1., length(v)); float al = clamp(max(c.r, c.g), .001, 1.); gl_FragColor = vec4(c / al, al); }",
  });
  const spots = kind === "campfire" ? LOGFIRE : CANDLES.map(([x, , z]) => [x, 0.55, z, 0.34] as const);
  for (const [x, y, z, size] of spots) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), flame);
    m.position.set(x, y, z);
    m.frustumCulled = false;
    m.renderOrder = 6;
    g.add(m);
  }
  return g;
}

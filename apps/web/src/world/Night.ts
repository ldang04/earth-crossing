import * as THREE from "three";
import { starTurn } from "@somewhere/shared";
import { LAMPS, NIGHT, NOISE } from "./glsl.ts";
import { uniforms } from "./materials.ts";
import STARS from "./stars.json";

/** Something that gives light after dark. Reach is in metres, tint already carries the strength. */
export type Glow = { x: number; y: number; z: number; reach: number; tint: readonly [number, number, number]; flicker?: boolean };

const c = (hex: string) => new THREE.Color(hex);
/** Every colour that turns with the hour. The first is noon as it has always been. */
const HOURS = {
  skyTop: [c("#6FA9DC"), c("#0A143A")],
  skyLow: [c("#F3E3D0"), c("#2F4274")],
  glow: [c("#FFC98A"), c("#4A5F96")],
  sun: [c("#FFE6C4"), c("#B4C6F5")],
  above: [c("#DDE8F5"), c("#7D90C8")],
  below: [c("#E3BE98"), c("#39406E")],
} as const;
const SUN = [2.75, 1.7];
const SKY = [2.75, 1.3];

/** Blue-white through gold to ember, by how much redder than white a star is. */
function starColour(bv: number): THREE.Color {
  const stops: Array<[number, THREE.Color]> = [[-0.3, c("#A9C2FF")], [0, c("#DCE6FF")], [0.6, c("#FFF6E6")], [1.1, c("#FFD9A6")], [1.8, c("#FFB074")]];
  const i = Math.max(1, stops.findIndex(([at]) => bv < at) === -1 ? stops.length - 1 : stops.findIndex(([at]) => bv < at));
  const [[a, from], [b, to]] = [stops[i - 1], stops[i]];
  return from.clone().lerp(to, THREE.MathUtils.clamp((bv - a) / (b - a), 0, 1));
}

/** The stars really over a place on an evening like this one: true positions, brightness and colour. */
function starPoints() {
  const n = STARS.length / 4;
  const [at, look, tint] = [new Float32Array(n * 3), new Float32Array(n * 2), new Float32Array(n * 3)];
  for (let i = 0; i < n; i++) {
    const [ra, de, v, bv] = STARS.slice(i * 4, i * 4 + 4).map((k) => k / 100);
    const [a, d] = [THREE.MathUtils.degToRad(ra), THREE.MathUtils.degToRad(de)];
    at.set([Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)], i * 3);
    // Brightness spans a factor of four hundred. The eye, and a small screen, squeeze that a good deal.
    const light = 10 ** (-0.4 * v);
    look.set([2.5 + 5 * light ** 0.36, Math.min(3.2, 0.5 + 2.5 * light ** 0.36)], i * 2);
    const k = starColour(bv);
    tint.set([k.r, k.g, k.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(at, 3));
  g.setAttribute("look", new THREE.BufferAttribute(look, 2));
  g.setAttribute("tint", new THREE.BufferAttribute(tint, 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uNight: uniforms.uNight, uTime: uniforms.uTime, uStarTurn: uniforms.uStarTurn, uSunDir: uniforms.uSunDir, uTall: { value: 900 } },
    vertexShader: `${NOISE} attribute vec2 look; attribute vec3 tint; uniform mat3 uStarTurn; uniform float uNight; uniform float uTime; uniform float uTall; uniform vec3 uSunDir; varying vec3 vC;
      ${NIGHT}
      void main(){ vec3 d = uStarTurn * position; gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * d, 1.)).xyww; gl_PointSize = max(1.6, look.x * uTall / 900.);
        // Thicker air low down, clouds, and the moon's own glare all put stars out.
        float seen = smoothstep(.0, .3, d.y) * (1. - clouds(d, uTime) * .95) * smoothstep(.03, .16, distance(d, uSunDir));
        float twinkle = 1. + .22 * sin(uTime * (1.7 + 2. * h11(position.x * 91.)) + position.y * 400.) * (1.3 - d.y);
        vC = tint * look.y * seen * twinkle * uNight; if (d.y < 0. || uNight < .01) gl_Position = vec4(2., 2., 2., 1.); }`,
    fragmentShader: "varying vec3 vC; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vC * (smoothstep(1., .15, r) + .5 * smoothstep(.45, .0, r)), 1.); }",
  });
  const points = new THREE.Points(g, m);
  points.frustumCulled = false;
  points.renderOrder = -9;
  points.onBeforeRender = (gl) => {
    m.uniforms.uTall.value = gl.getRenderTarget()?.height ?? gl.domElement.height;
    m.uniformsNeedUpdate = true;
  };
  return points;
}

/** Turns the whole place from day to night and back: air, moonlight, stars, and which lamps reach where. */
export class Night {
  readonly stars = starPoints();
  /** 0 by day, 1 by night. */
  private at = 0;

  constructor(private sun: THREE.DirectionalLight, private sky: THREE.HemisphereLight, private lat: number) {
    this.set(0);
  }

  set(k: number) {
    this.at = k;
    const mix = (out: THREE.Color, [day, night]: readonly [THREE.Color, THREE.Color]) => out.copy(day).lerp(night, k);
    uniforms.uNight.value = k;
    mix(uniforms.uSkyTop.value, HOURS.skyTop);
    mix(uniforms.uSkyLow.value, HOURS.skyLow);
    mix(uniforms.uSunGlow.value, HOURS.glow);
    mix(this.sun.color, HOURS.sun);
    mix(this.sky.color, HOURS.above);
    mix(this.sky.groundColor, HOURS.below);
    this.sun.intensity = THREE.MathUtils.lerp(SUN[0], SUN[1], k);
    this.sky.intensity = THREE.MathUtils.lerp(SKY[0], SKY[1], k);
    this.stars.visible = k > 0.01;
  }

  /** The nearest few lights are really cast. Each fades as another comes nearer than it, so none ever snaps off. */
  update(now: number, around: THREE.Vector3, glows: readonly Glow[]) {
    if (this.at < 0.01) return;
    uniforms.uStarTurn.value.set(...(starTurn(this.lat, now) as Parameters<THREE.Matrix3["set"]>));
    const near = glows.map((g) => ({ g, d: Math.max(0, Math.hypot(g.x - around.x, g.z - around.z) - g.reach) })).sort((a, b) => a.d - b.d);
    const edge = near[LAMPS]?.d ?? Infinity;
    for (let i = 0; i < LAMPS; i++) {
      const lamp = near[i];
      uniforms.uLamp.value[i].set(lamp?.g.x ?? 0, lamp?.g.y ?? 0, lamp?.g.z ?? 0, lamp?.g.reach ?? 0);
      if (!lamp) continue;
      const fade = edge === Infinity ? 1 : 1 - THREE.MathUtils.smoothstep(lamp.d, edge * 0.7, Math.max(edge, 0.01));
      const t = uniforms.uTime.value;
      const lick = lamp.g.flicker ? 1 + 0.1 * Math.sin(t * 11 + lamp.g.x) + 0.07 * Math.sin(t * 17.3 + lamp.g.z) : 1;
      uniforms.uLampTint.value[i].set(...lamp.g.tint).multiplyScalar(fade * lick);
    }
  }

  dispose() {
    // The dressing room and the next place both begin by day.
    this.set(0);
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
  }
}

import * as THREE from "three";
import { HAIR_COLORS, JOG_SPEED, SKINS, WALK_SPEED, type AvatarSpec } from "@somewhere/shared";
import { ATMOSPHERE, LAMPLIGHT, NOISE } from "../world/glsl.ts";
import { uniforms as world } from "../world/materials.ts";
import { calm } from "../world/Effects.ts";
import { EmoteProps } from "./emoteProps.ts";
import { GESTURES, ONCE, TIMING, type Emote } from "./emotes.ts";
import { FACE, faceTexture, type Expression } from "./face.ts";
import { PATTERN, hair, hand, hat, head, outfit, type Piece } from "./parts.ts";

/** The sculpt is modelled about 1.13 units tall; in the world it stands at door height. */
export const DOLL_SCALE = 1.5;

type FaceUniforms = { uFace: { value: THREE.Texture | null }; uClip: { value: THREE.Vector2 } };

/** Cloth, wool, leather, rubber and hair, drawn from sculpt-space coordinates so nothing needs UVs. */
function clothMaterial(color: string, pattern: number, gloss = 0, extra?: Partial<FaceUniforms>): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92 - gloss * 0.62, metalness: 0, vertexColors: true });
  const face: FaceUniforms = { uFace: extra?.uFace ?? { value: null }, uClip: extra?.uClip ?? { value: new THREE.Vector2(99, 0) } };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, face, world);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vObj; varying vec3 vWp;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvObj = position; vWp = (modelMatrix * vec4(transformed, 1.)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n#define PATTERN ${pattern}\nvarying vec3 vObj; varying vec3 vWp; uniform sampler2D uFace; uniform vec2 uClip; float gB;\n${NOISE}${ATMOSPHERE}${LAMPLIGHT}
        vec3 bumpN(vec3 n, vec3 p, float h, float face){ vec3 dx = dFdx(p), dy = dFdy(p); vec3 a = cross(dy, n), b = cross(n, dx); float det = dot(dx, a) * face;
          vec3 g = sign(det) * (dFdx(h) * a + dFdy(h) * b); return normalize(abs(det) * n - g); }`)
      .replace("#include <color_fragment>", `
        float crease = vColor.r; diffuseColor.rgb *= mix(vec3(.62, .50, .50), vec3(1.), smoothstep(.45, .92, crease));
        gB = 0.; vec3 o = vObj; float ang = atan(o.x, o.z); float px = length(fwidth(o)); float q = clamp(1.6 - px * 260., 0., 1.);
        #if PATTERN == 5
          if (o.y + o.z * uClip.y > uClip.x) discard;
          float st = vnoise(vec2(ang * 26. + o.y * 5., o.y * 7.)) * .6 + vnoise(vec2(ang * 61., o.y * 11.)) * .4;
          diffuseColor.rgb *= .82 + st * .4; gB = st * .0032;
        #elif PATTERN == 1
          float a = ang * .135; float col = fract(a / .085 + .5); float r = o.y / .02;
          float cable = abs(sin(o.y * 78. + (col < .5 ? 0. : 3.14))) ; float inC = smoothstep(.5, .36, abs(col - .5) * 2.);
          float rope = sqrt(max(0., 1. - pow((col - .5) * 4.2 + sin(o.y * 78.) * .42, 2.))) * .8 + sqrt(max(0., 1. - pow((col - .5) * 4.2 - sin(o.y * 78.) * .42, 2.))) * .5;
          float st = abs(fract(a / .0135) - .5); float v = abs(fract(r + st * 1.3) - .5) * 2.;
          float h = mix(v * .5, .5 + rope * .7, inC); gB = h * .0062; diffuseColor.rgb *= mix(.93, .74 + h * .34, q);
        #elif PATTERN == 2
          float rib = abs(sin(ang * 25.)); float st = abs(fract(o.y / .0135 + rib * .4) - .5) * 2.; float h = pow(rib, .6) + st * .16;
          gB = h * .0072; diffuseColor.rgb *= mix(.92, .62 + h * .42, q);
        #elif PATTERN == 3
          float tw = sin((o.x + o.y + o.z) * 900.) * .5 + .5; float w = fbm(o.xy * 24. + o.z * 13.); diffuseColor.rgb *= .86 + w * .3 + (tw - .5) * .07 * q; gB = tw * .0005 * q;
        #elif PATTERN == 4
          float w = fbm(vec2(ang * 5., o.y * 34.)); gB = w * .0055; diffuseColor.rgb *= .9 + w * .2;
        #elif PATTERN == 6
          float w = vnoise(o.xy * 70.) * .6 + vnoise(o.zy * 160.) * .4; gB = w * .0012; diffuseColor.rgb *= .9 + w * .2;
        #elif PATTERN == 7
          float w = sin(o.x * 700.) * sin(o.y * 700.); diffuseColor.rgb *= .97 + w * .04 * q;
        #elif PATTERN == 8
          float s = smoothstep(.46, .5, abs(fract(o.y / .058) - .5) * 1.0 + .24); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .10, .075) * crease, s);
          diffuseColor.rgb *= .97 + sin(o.x * 700.) * sin(o.y * 700.) * .03 * q;
        #elif PATTERN == 10
          float w = sin(ang * 90.) * sin(length(o.xz) * 330. + o.y * 330.); gB = w * .0016; diffuseColor.rgb *= .9 + w * .13 * q;
        #elif PATTERN == 11
          float s = step(.5, fract((o.y * .8 + ang * .05) / .07)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.98, .93, .82), s);
        #elif PATTERN == 12
          if (o.z > .02) { vec2 uv = vec2(o.x / ${FACE.size.toFixed(3)} + .5, (o.y - ${FACE.y.toFixed(3)}) / ${FACE.size.toFixed(3)} + .5);
            if (uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) { vec4 t = texture2D(uFace, uv); diffuseColor.rgb = diffuseColor.rgb * (1. - t.a) + t.rgb; } }
        #endif`)
      .replace("#include <normal_fragment_maps>", "normal = bumpN(normal, -vViewPosition, gB * q, faceDirection);")
      .replace("#include <fog_fragment>", `
        if (uNight > .01) gl_FragColor.rgb += diffuseColor.rgb * (lamplight(vWp, inverseTransformDirection(normal, viewMatrix)) + vec3(.05, .055, .08) * uNight);
        { float nv = max(dot(normalize(vViewPosition), normal), 0.); float rim = pow(1. - nv, 2.6);
          gl_FragColor.rgb += diffuseColor.rgb * mix(uSkyLow, uSunGlow, .4) * rim * ${pattern === PATTERN.skin ? ".34" : ".42"};
          ${pattern === PATTERN.skin ? "gl_FragColor.rgb += diffuseColor.rgb * vec3(.09, .05, .04);" : ""}
          ${gloss > 0.25 ? `vec3 r = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix); gl_FragColor.rgb += skyColor(vec3(r.x, abs(r.y), r.z)) * (.03 + .3 * pow(1. - nv, 3.)) * ${gloss.toFixed(2)};` : ""} }`);
  };
  m.customProgramCacheKey = () => `cloth${pattern}-${gloss}`;
  return m;
}

const damp = (a: number, b: number, tau: number, dt: number) => a + (b - a) * (1 - Math.exp(-dt / tau));

type Joint = THREE.Group;
export type Pose = { hipY: number; /** Back or forward on the spot. */ hipZ: number; lean: number; twist: number; roll: number; headX: number; headY: number; headZ: number; armL: number[]; armR: number[]; elbowL: number; elbowR: number; legL: number; legR: number; kneeL: number; kneeR: number };

/** Where a rider touches what they ride, in metres from the ground under the middle of it. Left comes first. */
export type Perch = { hip: [y: number, z: number]; lean: number; feet: [THREE.Vector3, THREE.Vector3]; hands: [THREE.Vector3, THREE.Vector3]; speed: number };
/** The lengths of an upper and a lower arm, and of a thigh and a shin. */
const ARM = [0.108, 0.118] as const;
const LEG = [0.135, 0.122] as const;
/** How far a two-part limb bends, and how far its upper part leads, to reach something `d` away. */
const bend = ([a, b]: readonly [number, number], d: number) => {
  const r = Math.max(Math.abs(a - b) + 0.02, Math.min((a + b) * 0.995, d));
  return { r, fold: Math.PI - Math.acos((a * a + b * b - r * r) / (2 * a * b)), lead: Math.acos((a * a + r * r - b * b) / (2 * a * r)) };
};

/** One compatible rig for every look. All motion is driven from the frame loop, never from React. */
export class Doll {
  readonly root = new THREE.Group();
  readonly name: string;
  private body = new THREE.Group();
  private joints = {} as Record<"hips" | "torso" | "head" | "armL" | "armR" | "foreL" | "foreR" | "legL" | "legR" | "shinL" | "shinR" | "footL" | "footR" | "hair", Joint>;
  private face: FaceUniforms = { uFace: { value: null }, uClip: { value: new THREE.Vector2(99, 0) } };
  private materials: THREE.Material[] = [];
  private spec!: AvatarSpec;
  private phase = 0;
  /** Seconds, driving breath and sway. In a picture it follows the room's clock, so every screen sways alike. */
  time = Math.random() * 20;
  private blinkAt = 1.5;
  private speed = 0;
  private fidgetAt = 4;
  private fidget = { kind: 0, t: 99 };
  /** `until` is when it is over, `still` leaves out the moving about, `over` means it took over from another, and `stood` is set once the doll has stopped walking in it. */
  private emote: { kind: Emote; t: number; side: number; keep: boolean; until: number; still: boolean; over: boolean; stood: boolean; x: number; z: number } | null = null;
  private props: EmoteProps;
  /** 1 as one gesture takes over from another, then quickly 0: arms cross from pose to pose instead of snapping. */
  private handover = 0;
  private yawRate = 0;
  private lastYaw = 0;
  private hairSwing = { x: 0, v: 0, z: 0, w: 0 };
  private squash = { y: 1, v: 0 };
  private expression: Expression = "neutral";
  private pose: Pose = { hipY: 0, hipZ: 0, lean: 0, twist: 0, roll: 0, headX: 0, headY: 0, headZ: 0, armL: [0, 0, 0], armR: [0, 0, 0], elbowL: 0, elbowR: 0, legL: 0, legR: 0, kneeL: 0, kneeR: 0 };
  /** World point to glance at, such as a nearby friend. */
  glance: THREE.Vector3 | null = null;
  /** In a picture: no idle stretching or hat tugging. */
  still = false;
  /** Metres per second downward, or 0 with feet on something. */
  falling = 0;
  /** How fast they were falling when they touched down in the last update. Whoever answers it sets it back to 0. */
  landed = 0;
  /** What they are riding, if anything: hands and feet stay where it says. The root then stands where the ride does. */
  perch: Perch | null = null;
  /** The last of those, for as long as it takes to let go of it. */
  private held: Perch | null = null;
  private seated = 0;
  /** How firmly each hand holds on. A gesture takes one off. */
  private grip = [1, 1];
  /** Which foot came down in the last update, if one did. */
  stepped: "left" | "right" | null = null;
  private air = { t: 0, speed: 0, k: 0 };
  private blob: THREE.Mesh;

  constructor(spec: AvatarSpec, name = "") {
    this.name = name;
    this.root.add(this.body);
    this.root.scale.setScalar(DOLL_SCALE);
    const j = (parent: THREE.Object3D, x: number, y: number, z = 0) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      parent.add(g);
      return g;
    };
    const hips = j(this.body, 0, 0.352);
    const torso = j(hips, 0, 0.03);
    const headJ = j(torso, 0, 0.305);
    const armL = j(torso, 0.142, 0.222);
    const armR = j(torso, -0.142, 0.222);
    const legL = j(hips, 0.075, 0);
    const legR = j(hips, -0.075, 0);
    const shinL = j(legL, 0, -0.135);
    const shinR = j(legR, 0, -0.135);
    this.joints = {
      hips, torso, head: headJ, armL, armR, foreL: j(armL, 0, -0.108), foreR: j(armR, 0, -0.108), legL, legR, shinL, shinR,
      footL: j(shinL, 0, -0.122), footR: j(shinR, 0, -0.122), hair: j(headJ, 0, 0),
    };
    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.34, 28),
      new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, vertexShader: "varying vec2 v; void main(){ v = uv - .5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }", fragmentShader: "varying vec2 v; void main(){ float d = length(v) * 2.; gl_FragColor = vec4(.12, .07, .07, .5 * smoothstep(1., .1, d)); }" }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.025;
    this.root.add((this.blob = blob));
    this.props = new EmoteProps(headJ);
    this.root.add(this.props.root);
    this.setSpec(spec);
  }

  setSpec(spec: AvatarSpec) {
    this.spec = spec;
    for (const joint of Object.values(this.joints)) for (const c of [...joint.children]) if (c instanceof THREE.Mesh) joint.remove(c);
    for (const m of this.materials) m.dispose();
    this.materials = [];
    const skin = SKINS[spec.skin];
    const add = (joint: Joint, piece: Piece, extra?: Partial<FaceUniforms>) => {
      const material = clothMaterial(piece.color, piece.pattern, piece.gloss ?? 0, extra);
      const mesh = new THREE.Mesh(piece.geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.materials.push(material);
      joint.add(mesh);
      return mesh;
    };
    const J = this.joints;
    const cap = hat(spec.hat);
    this.face.uClip.value.set(cap ? cap.clip : 99, cap ? cap.tilt : 0);
    add(J.head, { geometry: head(), color: skin, pattern: PATTERN.skin }, { uFace: this.face.uFace });
    add(J.hair, { geometry: hair(spec.hair), color: HAIR_COLORS[spec.hairColor], pattern: PATTERN.hair, gloss: 0.18 }, { uClip: this.face.uClip });
    for (const piece of cap?.pieces ?? []) {
      const m = add(J.head, piece);
      m.rotation.x = -(cap?.lean ?? 0);
      m.position.y = cap?.lean ? 0.012 : 0;
    }
    // Whatever pops up over the head starts from the top of the hat, or of the hair when no hat hides it.
    const tops = [...(cap?.pieces.map((x) => x.geometry) ?? []), ...(cap && cap.clip < 1 ? [] : [hair(spec.hair)])].map((g) => {
      if (!g.boundingBox) g.computeBoundingBox();
      return g.boundingBox!.max.y;
    });
    this.props.crest = Math.max(...tops) * DOLL_SCALE;
    const o = outfit(spec.outfit);
    o.torso.forEach((x) => add(J.torso, x));
    for (const s of ["L", "R"] as const) {
      o.upperArm.forEach((x) => add(J[`arm${s}`], x));
      o.foreArm.forEach((x) => add(J[`fore${s}`], x));
      add(J[`fore${s}`], { geometry: hand(), color: skin, pattern: PATTERN.plain }).position.y = -0.118;
      o.thigh.forEach((x) => add(J[`leg${s}`], x));
      o.shin.forEach((x) => add(J[`shin${s}`], x));
      o.foot.forEach((x) => add(J[`foot${s}`], x));
    }
    if (spec.glasses) {
      const mat = new THREE.MeshStandardMaterial({ color: "#4A2E22", roughness: 0.35 });
      this.materials.push(mat);
      const rim = (x: number) => {
        const t = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.0085, 10, 32), mat);
        t.position.set(x, 0.2, 0.213);
        t.rotation.y = x * 2.3;
        t.castShadow = true;
        J.head.add(t);
      };
      rim(0.083);
      rim(-0.083);
      const bar = (a: THREE.Vector3, b: THREE.Vector3) => {
        const g = new THREE.Mesh(new THREE.CapsuleGeometry(0.0065, a.distanceTo(b), 4, 8), mat);
        g.position.copy(a).add(b).multiplyScalar(0.5);
        g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        J.head.add(g);
      };
      bar(new THREE.Vector3(-0.022, 0.206, 0.222), new THREE.Vector3(0.022, 0.206, 0.222));
      for (const s of [-1, 1]) bar(new THREE.Vector3(s * 0.143, 0.206, 0.2), new THREE.Vector3(s * 0.236, 0.206, 0.02));
    }
    this.paint(this.expression);
  }

  private paint(e: Expression) {
    this.expression = e;
    const deep = this.spec.skin === 4 || this.spec.skin === 5;
    const blush = deep ? "#D9604A" : this.spec.skin === 7 ? "#EE8E8E" : "#F2806E";
    this.face.uFace.value = faceTexture(this.spec.eyes, this.spec.mouth, blush, deep ? "#2A1812" : HAIR_COLORS[this.spec.hairColor], e);
  }

  /** With `keep`, the gesture is held at its best moment until let go, or until the doll walks. */
  play(kind: Emote, keep = false) {
    // A friend on a newer version may know gestures that we do not.
    if (!TIMING[kind]) return;
    const { x, z } = this.root.position;
    const over = Boolean(this.emote);
    this.handover = over ? 1 : 0;
    this.emote = { kind, t: 0, side: Math.random() < 0.5 ? -1 : 1, keep, until: TIMING[kind].seconds, still: calm(), over, stood: false, x, z };
  }
  /** Let a held gesture finish. */
  relax() {
    if (!this.emote?.keep) return;
    this.emote.keep = false;
    this.emote.until = Math.min(this.emote.until, this.emote.t + 1.3);
  }
  /** One exact moment of standing, walking or a gesture, the same on every screen. */
  strike(kind: Emote | null, yaw: number, metresPerSecond: number, time: number) {
    this.phase = 0;
    this.speed = metresPerSecond / DOLL_SCALE;
    this.lastYaw = yaw;
    this.yawRate = 0;
    this.fidget.t = 99;
    this.fidgetAt = 6;
    this.blinkAt = 9;
    this.emote = null;
    this.props.clear();
    // Held a little past its best moment, so every joint has come to rest where the frame shows it.
    if (kind) this.play(kind, true);
    if (this.emote) (this.emote as { still: boolean }).still = false;
    const at = kind ? TIMING[kind].peak + 0.7 : 0.9;
    this.time = time - at;
    this.seated = this.perch ? 1 : 0;
    for (let t = 0; t < at; t += 1 / 60) this.update(1 / 60, metresPerSecond, yaw);
  }
  /** 0 at a walk and below, 1 at a full run. */
  get hurry() {
    return Math.max(0, Math.min(1, (this.speed * DOLL_SCALE - WALK_SPEED) / (JOG_SPEED - WALK_SPEED)));
  }
  get playing() {
    return this.emote?.kind ?? null;
  }
  /** Out of the way of a lens that is inside our own head, or tipped up at the sky past it. */
  set bare(on: boolean) {
    this.props.root.visible = !on;
  }
  /** How far a name over this head should move up just now, in metres. */
  get crown() {
    const top = 0.687 * DOLL_SCALE + this.props.crest - 1.95;
    return Math.max(0, this.props.lift + Math.min(1, this.props.lift * 4) * top);
  }
  /** A soft landing squash, for arrivals and hops. */
  bounce(strength = 1) {
    this.squash.v = -3.4 * strength;
  }

  update(dt: number, metresPerSecond: number, yaw: number) {
    const { perch } = this;
    // Carried along, and not walking.
    const speed = perch ? 0 : metresPerSecond / DOLL_SCALE;
    this.time += dt;
    const t = this.time;
    this.speed = damp(this.speed, speed, 0.07, dt);
    const s = this.speed;
    const move = Math.min(1, s / 1.2);
    const jog = Math.max(0, Math.min(1, (s - 2) / 1.2));
    let dy = yaw - this.lastYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.lastYaw = yaw;
    this.yawRate = damp(this.yawRate, dt > 0 && !perch ? dy / dt : 0, 0.1, dt);

    // Feet cover ground at the speed of travel. Turning on the spot also shuffles them.
    const stride = 0.92 + jog * 0.42;
    const before = this.phase;
    this.phase += ((s + Math.min(1.4, Math.abs(this.yawRate) * 0.12) * (1 - move)) / stride) * Math.PI * 2 * dt;
    const step = Math.max(move, Math.min(0.35, Math.abs(this.yawRate) * 0.05));
    const sin = Math.sin(this.phase);
    const cos = Math.cos(this.phase);
    const breathe = Math.sin(t * 1.9);
    const sway = Math.sin(t * 0.62);
    // A foot is down when its leg is furthest forward: the left at a quarter turn, the right half a turn later.
    const foot = Math.floor(this.phase / Math.PI - 0.5);
    const down = foot !== Math.floor(before / Math.PI - 0.5) && s > 0.6 && !perch && this.falling === 0 && !this.still;
    this.stepped = down ? (foot % 2 === 0 ? "left" : "right") : null;
    const amp = (0.62 + jog * 0.34) * step;

    const w: Pose = {
      hipZ: 0,
      hipY: Math.abs(cos) * (0.024 + jog * 0.026) * step - 0.012 * step + breathe * 0.0028 * (1 - move),
      lean: 0.05 * move + jog * 0.13,
      twist: sin * 0.13 * step,
      roll: cos * 0.035 * step - Math.max(-0.12, Math.min(0.12, this.yawRate * 0.02)) + sway * 0.022 * (1 - move),
      headX: -0.03 * move - jog * 0.09 + breathe * 0.012,
      headY: -sin * 0.06 * step + Math.sin(t * 0.41) * 0.1 * (1 - move),
      headZ: -cos * 0.03 * step + sway * 0.045 * (1 - move),
      armL: [-sin * (0.62 + jog * 0.3) * step, 0, 0.3 - jog * 0.05 + breathe * 0.02 * (1 - move)],
      armR: [sin * (0.62 + jog * 0.3) * step, 0, -0.3 + jog * 0.05 - breathe * 0.02 * (1 - move)],
      elbowL: -0.28 - jog * 0.95 - move * 0.12,
      elbowR: -0.28 - jog * 0.95 - move * 0.12,
      legL: sin * amp + sway * 0.02 * (1 - move),
      legR: -sin * amp + sway * 0.02 * (1 - move),
      kneeL: Math.max(0, cos) * (0.85 + jog * 0.45) * step,
      kneeR: Math.max(0, -cos) * (0.85 + jog * 0.45) * step,
    };

    if (perch) {
      w.lean = perch.lean;
      w.roll = sway * 0.015;
    }

    let want: Expression = "neutral";
    // Small signs of life when nobody is steering.
    if (move < 0.05 && !this.emote && !this.still && !perch) {
      this.fidgetAt -= dt;
      if (this.fidgetAt <= 0) {
        this.fidget = { kind: Math.floor(Math.random() * 5), t: 0 };
        this.fidgetAt = 5 + Math.random() * 5;
      }
    } else this.fidgetAt = Math.max(this.fidgetAt, 2.5);
    this.fidget.t += dt;
    const ft = this.fidget.t;
    if (move < 0.05 && !this.emote && !perch && ft < 2.6) {
      const k = Math.sin(Math.min(1, ft / 2.6) * Math.PI);
      if (this.fidget.kind === 0) {
        w.headY += Math.sin(ft * 2.4) * 0.62 * k;
        w.headX -= 0.08 * k;
      } else if (this.fidget.kind === 1) {
        // Rock on the toes, hands behind the back.
        w.hipY += (0.5 - 0.5 * Math.cos(ft * 7)) * 0.022 * k;
        w.armL = [0.5 * k, 0, 0.3 - 0.2 * k];
        w.armR = [0.5 * k, 0, -0.3 + 0.2 * k];
      } else if (this.fidget.kind === 2) {
        // A long stretch.
        w.armL = [-2.75 * k, 0, 0.3 + 0.18 * k];
        w.armR = [-2.75 * k, 0, -0.3 - 0.18 * k];
        w.headX -= 0.2 * k;
        w.hipY += 0.016 * k;
        if (k > 0.45) want = "blink";
      } else if (this.fidget.kind === 3) {
        // Tug the hat or tidy the hair.
        w.armR = [-2.35 * k, 0, -0.3 - 0.35 * k];
        w.elbowR = -0.3 - 1.15 * k;
        w.headZ += 0.09 * k;
        w.headX += 0.06 * k;
      } else {
        w.headX += 0.26 * k;
        w.legR += Math.sin(ft * 7) * 0.16 * k;
        w.roll += 0.04 * k;
      }
    }

    const free = [...w.armL, ...w.armR];
    if (this.emote) {
      const m = this.emote;
      const { peak } = TIMING[m.kind];
      m.t += dt;
      const { x, z } = this.root.position;
      m.stood ||= move < 0.15 && !perch;
      // Walking off ends it. One begun on the move plays through once, and a short step missed by the network still counts.
      if (m.keep ? move > 0.5 && m.t > 0.25 : m.stood && (move > 0.5 || Math.hypot(x - m.x, z - m.z) > 0.4)) {
        m.keep = false;
        m.until = Math.min(m.until, m.t + 0.22);
      }
      // So does the ground going from under you.
      if (this.falling > 2) m.until = Math.min(m.until, m.t + 0.15);
      // A mood from before the camera came out is not part of the picture. Poses are chosen while it stands there.
      if (this.still && !m.keep && m.until === Infinity) m.until = m.t + 0.3;
      if (!m.stood) {
        m.until = Math.min(m.until, ONCE);
        Object.assign(m, { x, z });
      }
      if (m.keep) m.t = Math.min(m.t, m.still ? peak + 0.7 : peak);
      const going = Math.min(1, Math.max(0, (m.until - m.t) / 0.22));
      const k = (m.over ? 1 : Math.min(1, m.t / 0.18)) * going;
      // With reduced motion it eases straight into the pose a photo would show, and stays there.
      const e = m.still ? peak : m.t;
      want = GESTURES[m.kind](w, e, k, m.side);
      this.props.update(m.kind, e, m.still ? Math.min(1, m.t / 0.18) * going : going, dt);
      if (m.t >= m.until) this.emote = null;
    } else this.props.update(null, 0, 0, dt);

    // Only the arms that the gesture needs let go of the handlebars.
    [w.armL, w.armR].forEach((arm, i) => {
      const busy = Math.max(...arm.map((v, j) => Math.abs(v - free[i * 3 + j]))) > 0.3;
      this.grip[i] = damp(this.grip[i], busy ? 0 : 1, 0.07, dt);
    });

    if (this.glance) {
      const local = this.root.worldToLocal(this.glance.clone());
      const ang = Math.atan2(local.x, local.z);
      if (Math.abs(ang) < 1.9) {
        w.headY = Math.max(-0.85, Math.min(0.85, ang));
        w.headX += Math.max(-0.35, Math.min(0.35, -Math.atan2(local.y - 0.85, Math.hypot(local.x, local.z)) * 0.6));
      }
    }

    // In the air: arms float up, legs hang loose, and on landing the knees take it.
    const air = this.air;
    if (this.falling > 0) {
      air.t += dt;
      air.speed = this.falling;
    } else if (air.t > 0) {
      this.landed = air.speed;
      if (air.speed > 4) this.bounce(Math.min(1.5, air.speed / 10) * (calm() ? 0.4 : 1));
      air.t = 0;
    }
    air.k = damp(air.k, this.falling > 0 && !perch ? Math.min(1, air.t / 0.16) : 0, 0.05, dt);
    this.blob.visible = air.k < 0.5 && !(perch && this.falling > 0);
    if (air.k > 0.01) {
      const { k } = air;
      const paddle = calm() ? 0 : Math.sin(air.t * 13) * 0.16;
      const to = (from: number, v: number) => from + (v - from) * k;
      w.armL = [to(w.armL[0], -0.25 + paddle), 0, to(w.armL[2], 1.75 + paddle)];
      w.armR = [to(w.armR[0], -0.25 - paddle), 0, to(w.armR[2], -1.75 + paddle)];
      w.elbowL = to(w.elbowL, -0.35);
      w.elbowR = to(w.elbowR, -0.35);
      w.legL = to(w.legL, 0.3 + paddle);
      w.legR = to(w.legR, -0.12 - paddle);
      w.kneeL = to(w.kneeL, 0.6);
      w.kneeR = to(w.kneeR, 0.35);
      w.hipY = to(w.hipY, 0);
      w.lean = to(w.lean, 0.06);
      w.headX = to(w.headX, 0.12);
      if (k > 0.5) want = "surprise";
    }

    // Ease everything, so poses melt into each other.
    const p = this.pose;
    const slow = 1 + this.handover * 3;
    this.handover *= Math.exp(-dt / 0.09);
    const quick = 0.045 * slow;
    const soft = 0.12 * slow;
    const limb = 0.07 * slow;
    for (const key of ["hipY", "hipZ", "legL", "legR", "kneeL", "kneeR", "twist"] as const) p[key] = damp(p[key], w[key], quick, dt);
    for (const key of ["lean", "roll", "headX", "headY", "headZ"] as const) p[key] = damp(p[key], w[key], soft, dt);
    for (const key of ["elbowL", "elbowR"] as const) p[key] = damp(p[key], w[key], limb, dt);
    for (const key of ["armL", "armR"] as const) p[key] = p[key].map((v, i) => damp(v, w[key][i], limb, dt));

    const J = this.joints;
    J.hips.position.y = 0.352 + p.hipY;
    J.hips.position.z = p.hipZ;
    J.hips.rotation.set(0, p.twist * 0.6, p.roll * 0.5);
    J.torso.rotation.set(p.lean, p.twist * -1.2, p.roll);
    const inhale = 1 + breathe * 0.008 * (1 - move);
    J.torso.scale.set(inhale, 1, inhale);
    J.head.rotation.set(p.headX - p.lean * 0.6, p.headY + p.twist * 0.7, p.headZ - p.roll * 0.7, "YXZ");
    J.armL.rotation.set(p.armL[0], p.armL[1], p.armL[2]);
    J.armR.rotation.set(p.armR[0], p.armR[1], p.armR[2]);
    J.foreL.rotation.x = p.elbowL;
    J.foreR.rotation.x = p.elbowR;
    J.legL.rotation.x = -p.legL;
    J.legR.rotation.x = -p.legR;
    J.shinL.rotation.x = p.kneeL;
    J.shinR.rotation.x = p.kneeR;
    J.footL.rotation.x = p.legL * 0.55 - p.kneeL * 0.55;
    J.footR.rotation.x = p.legR * 0.55 - p.kneeR * 0.55;
    J.legL.rotation.z = J.legR.rotation.z = 0;
    if (perch) this.held = perch;
    this.seated = Math.max(0, Math.min(1, this.seated + (perch ? dt : -dt) / 0.24));
    if (this.held && this.seated > 0) this.ride(this.held, this.seated * this.seated * (3 - 2 * this.seated));
    else this.held = null;

    // Hair lags the head like a soft spring.
    const h = this.hairSwing;
    const targetX = Math.min(0.07, (perch ? perch.speed / DOLL_SCALE : s) * 0.018) + Math.abs(cos) * 0.016 * step;
    const targetZ = Math.max(-0.08, Math.min(0.08, this.yawRate * 0.014));
    h.v += ((targetX - h.x) * 130 - h.v * 11) * dt;
    h.x += h.v * dt;
    h.w += ((targetZ - h.z) * 130 - h.w * 11) * dt;
    h.z += h.w * dt;
    J.hair.rotation.set(h.x * 0.5, 0, h.z * 0.6);

    const q = this.squash;
    q.v += ((1 - q.y) * 260 - q.v * 17) * dt;
    q.y += q.v * dt;
    this.body.scale.set(1 + (1 - q.y) * 0.55, q.y, 1 + (1 - q.y) * 0.55);

    this.blinkAt -= dt;
    if (this.blinkAt < 0) this.blinkAt = Math.random() < 0.18 ? 0.26 : 2.2 + Math.random() * 3.4;
    if ((want === "neutral" || want === "surprise") && this.blinkAt < 0.13) want = this.blinkAt > 0.095 || this.blinkAt < 0.035 ? "half" : "blink";
    if (want !== this.expression) this.paint(want);
  }

  /** Sits down `k` of the way, with feet and hands exactly where the ride has them. */
  private ride(perch: Perch, k: number) {
    const J = this.joints;
    const hips = J.hips.position;
    hips.y += (perch.hip[0] / DOLL_SCALE - hips.y) * k;
    hips.z += (perch.hip[1] / DOLL_SCALE - hips.z) * k;
    const to = new THREE.Vector3();
    for (const [i, leg, shin, foot] of [[0, J.legL, J.shinL, J.footL], [1, J.legR, J.shinR, J.footR]] as const) {
      to.copy(perch.feet[i]).divideScalar(DOLL_SCALE).sub(hips);
      const { r, fold, lead } = bend(LEG, Math.hypot(to.y, to.z));
      const swing = Math.atan2(to.z, -to.y) + lead;
      leg.rotation.x += (-swing - leg.rotation.x) * k;
      leg.rotation.z = Math.asin(Math.max(-0.5, Math.min(0.5, (to.x - leg.position.x) / r))) * k;
      shin.rotation.x += (fold - shin.rotation.x) * k;
      foot.rotation.x += (swing - fold - foot.rotation.x) * k;
    }
    const un = J.hips.quaternion.clone().invert();
    for (const [i, arm, fore, side] of [[0, J.armL, J.foreL, 1], [1, J.armR, J.foreR, -1]] as const) {
      const hold = k * this.grip[i];
      if (hold < 0.002) continue;
      to.copy(perch.hands[i]).divideScalar(DOLL_SCALE).sub(hips).applyQuaternion(un).sub(J.torso.position).applyQuaternion(J.torso.quaternion.clone().invert()).sub(arm.position);
      const { fold } = bend(ARM, to.length());
      // The arm as it is built, bent that far: where its hand is, and which side its elbow is on.
      const hand = new THREE.Vector3(0, -ARM[0] - ARM[1] * Math.cos(fold), ARM[1] * Math.sin(fold)).normalize();
      const aim = to.clone().normalize();
      const basis = (u: THREE.Vector3, elbow: THREE.Vector3) => {
        const e = elbow.addScaledVector(u, -elbow.dot(u)).normalize();
        return new THREE.Matrix4().makeBasis(u, e, u.clone().cross(e));
      };
      // Elbows hang down and a little out.
      const turn = basis(aim, new THREE.Vector3(side * 0.55, -1, -0.25)).multiply(basis(hand, new THREE.Vector3(0, -1, 0)).transpose());
      arm.quaternion.slerp(new THREE.Quaternion().setFromRotationMatrix(turn), hold);
      fore.rotation.x += (-fold - fore.rotation.x) * hold;
    }
  }

  /** World position between the hands, for held or offered things. */
  /** Where a name or a speech bubble goes over somebody who is riding. */
  ridingHead(out: THREE.Vector3) {
    this.root.updateWorldMatrix(true, true);
    this.joints.head.localToWorld(out.set(0, 0, 0));
    out.y += 0.92 + this.crown;
    return out;
  }
  headWorld(out: THREE.Vector3) {
    return this.joints.head.localToWorld(out.set(0, 0.2, 0));
  }

  dispose() {
    for (const m of this.materials) m.dispose();
    this.props.dispose();
    this.root.removeFromParent();
  }
}

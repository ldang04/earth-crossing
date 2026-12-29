import * as THREE from "three";
import { NOISE } from "./glsl.ts";
import { uniforms } from "./materials.ts";

const VERT = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }";
export type Look = { /** 0 = everything sharp, 1 = strong miniature blur. */ blur: number; focus: number; filter: number; /** Share of the height a postcard frame takes, while one is up: the edges darken as they will on the card. */ frame?: number };

export const FILTERS = ["Natural", "Golden hour", "Faded print", "Soft mint"] as const;

/** Scene → ambient occlusion → glow → miniature depth of field → grade. Also renders postcards off screen. */
export class Pipeline {
  private scene: THREE.WebGLRenderTarget;
  private ao: THREE.WebGLRenderTarget;
  private aoBlur: THREE.WebGLRenderTarget;
  private lit: THREE.WebGLRenderTarget;
  private glowA: THREE.WebGLRenderTarget;
  private glowB: THREE.WebGLRenderTarget;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private quadScene = new THREE.Scene();
  private size = new THREE.Vector2();
  private mAo: THREE.ShaderMaterial;
  private mBlur: THREE.ShaderMaterial;
  private mLit: THREE.ShaderMaterial;
  private mGlow: THREE.ShaderMaterial;
  private mFinal: THREE.ShaderMaterial;

  constructor(private gl: THREE.WebGLRenderer) {
    const rt = (o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    this.scene = rt({ depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.ao = rt({ type: THREE.UnsignedByteType });
    this.aoBlur = rt({ type: THREE.UnsignedByteType });
    this.lit = rt();
    this.glowA = rt();
    this.glowB = rt();
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    const mat = (fragmentShader: string, u: Record<string, unknown>) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, uniforms: Object.fromEntries(Object.entries(u).map(([k, value]) => [k, { value }])) });
    const DEPTH = "uniform sampler2D tDepth; uniform vec2 uNF; float viewZ(vec2 uv){ float d = texture2D(tDepth, uv).x; return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }";

    this.mAo = mat(
      `${NOISE}${DEPTH} varying vec2 vUv; uniform vec2 uTan; uniform vec2 uPx;
      vec3 P(vec2 uv){ uv = (floor(uv / uPx) + .5) * uPx; float z = viewZ(uv); return vec3((uv * 2. - 1.) * uTan * z, z); }
      void main(){ vec2 c0 = (floor(vUv / uPx) + .5) * uPx; vec3 p = P(c0); if (p.z > 160.) { gl_FragColor = vec4(1.); return; }
        vec3 l = p - P(c0 - vec2(uPx.x, 0.)), r = P(c0 + vec2(uPx.x, 0.)) - p, d = p - P(c0 - vec2(0., uPx.y)), u = P(c0 + vec2(0., uPx.y)) - p;
        vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u)); if (n.z > 0.) n = -n;
        float a0 = ign(gl_FragCoord.xy) * 6.2832; float occ = 0.;
        for (int s = 0; s < 2; s++) { float R = s == 0 ? .32 : 1.5; vec2 rad = min(vec2(R) / (uTan * p.z) * .5, vec2(.14)); float sum = 0.;
          for (int i = 0; i < 9; i++) { float t = (float(i) + .5) / 9.; float a = a0 + float(i) * 2.4; vec3 v = P(c0 + vec2(cos(a), sin(a)) * rad * sqrt(t)) - p;
            float vv = dot(v, v); sum += max(0., dot(v, n) - .018 * p.z * .12 - .012) / (vv + .012 * R) * smoothstep(R * R * 2.2, 0., vv) * R; }
          occ += sum / 9. * (s == 0 ? .85 : 1.05); }
        gl_FragColor = vec4(clamp(1. - occ, 0., 1.)); }`,
      { tDepth: this.scene.depthTexture, uNF: new THREE.Vector2(), uTan: new THREE.Vector2(), uPx: new THREE.Vector2() },
    );
    this.mBlur = mat(
      `${DEPTH} varying vec2 vUv; uniform sampler2D tAo; uniform vec2 uDir;
      void main(){ float z = viewZ(vUv), s = 0., w = 0.; for (int i = -4; i <= 4; i++) { vec2 uv = vUv + uDir * float(i); float k = exp(-float(i*i) * .09) * exp(-abs(viewZ(uv) - z) * 3.5 / (1. + z * .05)); s += texture2D(tAo, uv).x * k; w += k; } gl_FragColor = vec4(s / w); }`,
      { tDepth: this.scene.depthTexture, uNF: new THREE.Vector2(), tAo: null, uDir: new THREE.Vector2() },
    );
    this.mLit = mat(
      `${DEPTH} varying vec2 vUv; uniform sampler2D tColor; uniform sampler2D tAo;
      void main(){ vec3 c = texture2D(tColor, vUv).rgb; float a = texture2D(tAo, vUv).x; a = pow(a, 1.35); c *= mix(vec3(.46, .33, .33), vec3(1.), a); gl_FragColor = vec4(min(c, vec3(8.)), viewZ(vUv)); }`,
      { tDepth: this.scene.depthTexture, uNF: new THREE.Vector2(), tColor: this.scene.texture, tAo: null },
    );
    this.mGlow = mat(
      `varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uDir; uniform float uCut;
      void main(){ vec3 s = vec3(0.); float w = 0.; for (int i = -6; i <= 6; i++) { float k = exp(-float(i*i) * .07); vec3 c = texture2D(tIn, vUv + uDir * float(i)).rgb; c = max(c - uCut, 0.); s += c * k; w += k; } gl_FragColor = vec4(s / w, 1.); }`,
      { tIn: null, uDir: new THREE.Vector2(), uCut: 0 },
    );
    this.mFinal = mat(
      `${NOISE} varying vec2 vUv; uniform sampler2D tLit; uniform sampler2D tGlow; uniform vec2 uPx; uniform float uFocusZ; uniform float uBlur; uniform float uFilter; uniform float uScale; uniform vec3 uCrop; uniform float uNight;
      float coc(float z){ if (uNight > .5 && z > 20000.) return 0.; /* Stars stay points. */ float d = abs(z - uFocusZ); float dead = 1.2 + uFocusZ * .10; return clamp(max(0., d - dead) / (z + 2.) * (z < uFocusZ ? 1.5 : 1.) , 0., 1.) * uBlur * 15. * uScale; }
      vec3 neutral(vec3 c){ float x = min(c.r, min(c.g, c.b)); float o = x < .08 ? x - 6.25 * x * x : .04; c -= o; float p = max(c.r, max(c.g, c.b)); const float s = .76; if (p < s) return c;
        float d = 1. - s; float np = 1. - d * d / (p + d - s); c *= np / p; float g = 1. - 1. / (.15 * (p - np) + 1.); return mix(c, vec3(np), g); }
      void main(){ vec4 m = texture2D(tLit, vUv); float r0 = coc(m.a); vec3 s = m.rgb; float w = 1.;
        if (uBlur > .01) { float rot = ign(gl_FragCoord.xy) * 6.28; float maxR = max(r0, 5. * uScale * uBlur);
          for (int i = 0; i < 26; i++) { float t = sqrt((float(i) + .5) / 26.); float a = float(i) * 2.39996 + rot; vec2 o = vec2(cos(a), sin(a)) * t * maxR; vec4 q = texture2D(tLit, vUv + o * uPx);
            float rq = coc(q.a); float reach = q.a > m.a ? min(rq, r0) : rq; float k = smoothstep(0., 1., reach - t * maxR + 1.); vec3 qc = q.rgb; s += qc * k; w += k; } }
        vec3 c = s / w; c += texture2D(tGlow, vUv).rgb * .55;
        c *= 1.06; c = neutral(c);
        c = pow(max(c, 0.), vec3(1. / 2.2));
        float l = dot(c, vec3(.299, .587, .114));
        c = mix(vec3(l), c, 1.06); c = mix(c, c * c * (3. - 2. * c), .1);
        c += (1. - l) * (1. - l) * mix(vec3(.022, .006, .012), vec3(.004, .006, .022), uNight); c *= mix(vec3(1.), vec3(1.022, 1.004, .968), smoothstep(.35, .95, l));
        if (uFilter > .5 && uFilter < 1.5) { c = mix(c, c * vec3(1.10, .985, .84) + vec3(.03, .012, 0.), .7); }
        else if (uFilter > 1.5 && uFilter < 2.5) { c = mix(vec3(l), c, .74) * .88 + vec3(.085, .068, .055); }
        else if (uFilter > 2.5) { c = c * vec3(.96, 1.03, .985) + vec3(.012, .026, .022); c = mix(vec3(dot(c, vec3(.333))), c, .9); }
        vec2 v = (vUv - .5) * uCrop.xy * vec2(min(uCrop.z, 1.6) / 1.35, 1.); c *= 1. - smoothstep(.36, .98, length(v)) * .12;
        c += (h21(gl_FragCoord.xy) - .5) * .009;
        gl_FragColor = vec4(c, 1.); }`,
      { tLit: this.lit.texture, tGlow: null, uPx: new THREE.Vector2(), uFocusZ: 8, uBlur: 0, uFilter: 0, uScale: 1, uCrop: new THREE.Vector3(1, 1, 1) },
    );
    this.mFinal.uniforms.uNight = uniforms.uNight;
  }

  setSize(w: number, h: number) {
    if (this.size.x === w && this.size.y === h) return;
    this.size.set(w, h);
    this.scene.setSize(w, h);
    this.lit.setSize(w, h);
    const hw = Math.ceil(w / 2);
    const hh = Math.ceil(h / 2);
    this.ao.setSize(hw, hh);
    this.aoBlur.setSize(hw, hh);
    this.glowA.setSize(Math.ceil(w / 5), Math.ceil(h / 5));
    this.glowB.setSize(Math.ceil(w / 5), Math.ceil(h / 5));
  }

  private pass(m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.gl.setRenderTarget(target);
    this.gl.render(this.quadScene, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, look: Look, out: THREE.WebGLRenderTarget | null = null) {
    const { gl } = this;
    const { x: w, y: h } = this.size;
    gl.setRenderTarget(this.scene);
    gl.render(scene, camera);
    const nf = new THREE.Vector2(camera.near, camera.far);
    for (const m of [this.mAo, this.mBlur, this.mLit]) m.uniforms.uNF.value.copy(nf);
    const ty = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    this.mAo.uniforms.uTan.value.set(ty * camera.aspect, ty);
    this.mAo.uniforms.uPx.value.set(1 / w, 1 / h);
    this.pass(this.mAo, this.ao);
    this.mBlur.uniforms.tAo.value = this.ao.texture;
    this.mBlur.uniforms.uDir.value.set(2 / w, 0);
    this.pass(this.mBlur, this.aoBlur);
    this.mBlur.uniforms.tAo.value = this.aoBlur.texture;
    this.mBlur.uniforms.uDir.value.set(0, 2 / h);
    this.pass(this.mBlur, this.ao);
    this.mLit.uniforms.tAo.value = this.ao.texture;
    this.pass(this.mLit, this.lit);
    this.mGlow.uniforms.tIn.value = this.lit.texture;
    this.mGlow.uniforms.uCut.value = 0.92;
    this.mGlow.uniforms.uDir.value.set(5 / w, 0);
    this.pass(this.mGlow, this.glowA);
    this.mGlow.uniforms.tIn.value = this.glowA.texture;
    this.mGlow.uniforms.uCut.value = 0;
    this.mGlow.uniforms.uDir.value.set(0, 5 / h);
    this.pass(this.mGlow, this.glowB);
    const f = this.mFinal.uniforms;
    f.tGlow.value = this.glowB.texture;
    f.uPx.value.set(1 / w, 1 / h);
    f.uFocusZ.value = look.focus;
    f.uBlur.value = look.blur;
    f.uFilter.value = look.filter;
    f.uScale.value = h / 900;
    if (look.frame) f.uCrop.value.set(w / h / (look.frame * (16 / 9)), 1 / look.frame, 16 / 9);
    else f.uCrop.value.set(1, 1, w / h);
    this.pass(this.mFinal, out);
    gl.setRenderTarget(null);
  }

  dispose() {
    for (const t of [this.scene, this.ao, this.aoBlur, this.lit, this.glowA, this.glowB]) t.dispose();
    for (const m of [this.mAo, this.mBlur, this.mLit, this.mGlow, this.mFinal]) m.dispose();
    this.quad.geometry.dispose();
  }
}

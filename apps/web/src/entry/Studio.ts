import * as THREE from "three";
import type { AvatarSpec } from "@somewhere/shared";
import { Doll } from "../doll/Doll.ts";
import { Pipeline } from "../world/Pipeline.ts";

export type Framing = "head" | "body" | "face";

/** The powder-blue doll studio: one doll on an ivory plinth, lit like the world outside. */
export class Studio {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(24, 1, 0.1, 60);
  private pipeline: Pipeline;
  private doll: Doll;
  private stage = new THREE.Group();
  private turn = 0.42;
  private spin = 0;
  private yaw = 0.42;
  dragging = false;
  private specks: THREE.InstancedMesh;
  private time = 0;
  private thumbDoll: Doll | null = null;
  private thumbs = new Map<string, string>();
  private queue: Array<{ key: string; spec: AvatarSpec; framing: Framing; done: (url: string) => void }> = [];
  private ray = new THREE.Raycaster();
  private lastPoke = "";

  constructor(private gl: THREE.WebGLRenderer, spec: AvatarSpec) {
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFShadowMap;
    gl.toneMapping = THREE.NoToneMapping;
    this.pipeline = new Pipeline(gl);
    this.scene.background = new THREE.Color("#8FB6DF");
    this.scene.add(this.stage);
    this.lights(this.scene, true);

    const profile = [[0, 0], [0.92, 0], [0.975, 0.02], [1, 0.06], [1, 0.2], [0.975, 0.245], [0.93, 0.262], [0, 0.262]].map(([x, y]) => new THREE.Vector2(x - (x > 0 ? 0.24 : 0), y));
    const plinth = new THREE.Mesh(new THREE.LatheGeometry(profile, 72), new THREE.MeshStandardMaterial({ color: "#F6E8D3", roughness: 0.95 }));
    plinth.position.y = -0.262;
    plinth.receiveShadow = plinth.castShadow = true;
    this.stage.add(plinth);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 48), new THREE.ShadowMaterial({ opacity: 0.16, color: "#35547F" }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.262;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.doll = new Doll(spec);
    this.stage.add(this.doll.root);

    this.specks = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: "#FFFFFF" }), 26);
    this.scene.add(this.specks);
  }

  private lights(target: THREE.Object3D, shadow: boolean) {
    target.add(new THREE.HemisphereLight("#EAF1FA", "#E8C6A6", 2.7));
    const sun = new THREE.DirectionalLight("#FFE9CC", 2.5);
    sun.position.set(-2.6, 4.6, 4.2);
    if (shadow) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -2.2, right: 2.2, top: 2.6, bottom: -1.4, near: 0.5, far: 14 });
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 0.012;
      sun.shadow.radius = 3;
    }
    target.add(sun);
    const rim = new THREE.DirectionalLight("#BBD6F5", 1.1);
    rim.position.set(3.4, 2.4, -3);
    target.add(rim);
  }

  setSpec(spec: AvatarSpec, joy = true) {
    this.doll.setSpec(spec);
    if (joy) this.doll.bounce(0.75);
  }
  greet() {
    this.doll.play("wave");
  }
  /** A tap on the doll, not a drag. Returns whether the pointer landed on them. */
  poke(clientX: number, clientY: number, canvas: HTMLCanvasElement) {
    const box = canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((clientX - box.left) / box.width) * 2 - 1, -((clientY - box.top) / box.height) * 2 + 1), this.camera);
    if (!this.ray.intersectObject(this.doll.root, true).length) return false;
    const kinds = ["wave", "bounce", "tilt"] as const;
    let pick = kinds[Math.floor(Math.random() * kinds.length)];
    if (pick === this.lastPoke) pick = kinds[(kinds.indexOf(pick) + 1 + Math.floor(Math.random() * 2)) % kinds.length];
    this.lastPoke = pick;
    if (pick === "bounce") this.doll.bounce(1.15);
    else this.doll.play(pick);
    return true;
  }
  rotate(dx: number) {
    this.turn += dx * 0.009;
    this.spin = dx * 0.35;
  }
  nudge(direction: number) {
    this.turn += (direction * Math.PI) / 4;
    this.spin = 0;
  }

  frame(dt: number) {
    this.time += dt;
    if (!this.dragging) {
      this.turn += this.spin * dt;
      this.spin *= Math.exp(-dt / 0.25);
    }
    this.yaw += (this.turn - this.yaw) * (1 - Math.exp(-dt / 0.09));
    this.stage.rotation.y = this.yaw;
    this.doll.update(Math.min(dt, 0.05), 0, 0);

    const m = new THREE.Matrix4();
    for (let i = 0; i < this.specks.count; i++) {
      const a = i * 2.39996;
      const r = 1.6 + (i % 7) * 0.32;
      const y = ((i * 0.37 + this.time * (0.012 + (i % 5) * 0.004)) % 1) * 3.2 - 0.3;
      const s = 0.008 + (i % 4) * 0.003;
      m.makeScale(s, s, s).setPosition(Math.cos(a) * r, y, -0.8 - Math.abs(Math.sin(a)) * r * 0.7);
      this.specks.setMatrixAt(i, m);
    }
    this.specks.instanceMatrix.needsUpdate = true;

    const size = this.gl.getDrawingBufferSize(new THREE.Vector2());
    this.camera.aspect = size.x / size.y;
    // Keep the whole doll clear of the controls, whatever the panel's shape.
    const tall = size.y / this.gl.getPixelRatio();
    const tray = Math.min(0.56, 268 / tall);
    const span = 2.3 / (1 - tray);
    const fit = Math.max(span, 1.9 / this.camera.aspect);
    const d = fit / 2 / Math.tan(THREE.MathUtils.degToRad(12));
    const cy = 0.88 - (fit * tray) / 2;
    this.camera.position.set(0, cy + d * 0.12, d);
    this.camera.lookAt(0, cy, 0);
    this.camera.updateProjectionMatrix();
    this.pipeline.setSize(size.x, size.y);
    this.pipeline.render(this.scene, this.camera, { blur: 0, focus: d, filter: 0 });
    this.nextThumb();
  }

  /** Little portraits for the option tray, rendered from the same sculpted parts. */
  thumb(spec: AvatarSpec, framing: Framing, done: (url: string) => void) {
    const key = `${framing}${JSON.stringify(spec)}`;
    const hit = this.thumbs.get(key);
    if (hit) return done(hit);
    this.queue.push({ key, spec, framing, done });
  }
  clearQueue() {
    this.queue = [];
  }

  private nextThumb() {
    const job = this.queue.shift();
    if (!job) return;
    const hit = this.thumbs.get(job.key);
    if (hit) return job.done(hit);
    const N = 144;
    const scene = new THREE.Scene();
    this.lights(scene, false);
    if (!this.thumbDoll) this.thumbDoll = new Doll(job.spec);
    else this.thumbDoll.setSpec(job.spec);
    this.thumbDoll.update(0.016, 0, 0);
    scene.add(this.thumbDoll.root);
    const cam = new THREE.PerspectiveCamera(20, 1, 0.1, 30);
    const [y, d, x] = { head: [1.4, 3.7, 1.1], body: [0.72, 4.1, 1.1], face: [1.26, 2.5, 0.1] }[job.framing];
    cam.position.set(x, y + 0.25, d);
    cam.lookAt(0, y, 0);
    const rt = new THREE.WebGLRenderTarget(N, N, { samples: 4 });
    const alpha = this.gl.getClearAlpha();
    this.gl.setRenderTarget(rt);
    this.gl.setClearAlpha(0);
    this.gl.clear();
    this.gl.render(scene, cam);
    this.gl.setClearAlpha(alpha);
    const px = new Uint8Array(N * N * 4);
    this.gl.readRenderTargetPixels(rt, 0, 0, N, N, px);
    this.gl.setRenderTarget(null);
    rt.dispose();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = N;
    const g = canvas.getContext("2d")!;
    const img = g.createImageData(N, N);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const a = ((N - 1 - r) * N + c) * 4;
        const b = (r * N + c) * 4;
        const k = px[a + 3] / 255 || 1;
        for (let i = 0; i < 3; i++) img.data[b + i] = 255 * Math.pow(Math.min(1, px[a + i] / 255 / k), 1 / 2.2);
        img.data[b + 3] = px[a + 3];
      }
    }
    g.putImageData(img, 0, 0);
    const url = canvas.toDataURL();
    this.thumbs.set(job.key, url);
    job.done(url);
  }

  dispose() {
    this.queue = [];
    this.doll.dispose();
    this.thumbDoll?.dispose();
    this.pipeline.dispose();
  }
}

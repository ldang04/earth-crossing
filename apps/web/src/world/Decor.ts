import * as THREE from "three";
import { PROP_SPECS, TABLE_TOP, worldPose, type CollisionWorld, type Prop, type PropKind, type PropPose, type Verdict } from "@somewhere/shared";
import { uniforms } from "./materials.ts";
import type { Glow } from "./Night.ts";
import { flames, propGeometry, propMaterial, refusedMaterial, rugMaterial } from "./propModels.ts";

type Item = { mesh: THREE.Mesh; fire: THREE.Group | null; grow: number; v: number; prop: Prop; x: number; y: number; z: number };

const MINT = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16, uniforms: { uOk: { value: 1 } },
  vertexShader: "varying vec2 v; void main(){ v = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
  fragmentShader: "varying vec2 v; uniform float uOk; void main(){ float r = length(v); float ring = smoothstep(.09, .03, abs(r - .82)); float fill = step(r, .82) * .22; float glow = exp(-abs(r - .82) * 14.) * .4; vec3 c = mix(vec3(.84, .16, .1), vec3(.36, .92, .66), uOk); gl_FragColor = vec4(c * (1. + ring * .6), clamp(ring + fill + glow, 0., 1.) * smoothstep(1., .92, r)); }",
});

/** On a blanket, or a blanket itself: drawn in one layer, so the cloth never swallows the foot of what stands on it. */
const onCloth = (kind: PropKind, pose: PropPose, parent: string | null, props: ReadonlyMap<string, Prop>) => {
  if (PROP_SPECS[kind].rug) return true;
  if (!parent) for (const p of props.values()) if (PROP_SPECS[p.kind].rug && Math.hypot(p.x - pose.x, p.z - pose.z) < PROP_SPECS[p.kind].radius) return true;
  return false;
};
/** Tabletop balloons are the same bunch, just a smaller one. */
const sizeOf = (kind: PropKind, onTable: boolean) => (kind === "balloons" && onTable ? 0.62 : 1);

/** What each thing lights around itself after dark. */
const GLOWS: Partial<Record<PropKind, { up: number; reach: number; tint: [number, number, number]; flicker?: boolean }>> = {
  campfire: { up: 0.75, reach: 11, tint: [3.3, 1.6, 0.52], flicker: true },
  cake: { up: 0.75, reach: 4.5, tint: [2.4, 1.25, 0.45], flicker: true },
  lantern: { up: 0.35, reach: 7, tint: [3.2, 1.75, 0.6] },
  moon: { up: 0.55, reach: 6.5, tint: [2.5, 1.85, 0.95] },
  garland: { up: 1.7, reach: 6.5, tint: [2.0, 1.4, 0.7] },
};

/** Every decoration in the room, and the one in your hands. */
export class Decor {
  readonly root = new THREE.Group();
  private items = new Map<string, Item>();
  private seen: ReadonlyMap<string, Prop> | null = null;
  private ghost: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(undefined, propMaterial);
  private halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), MINT);
  private at: THREE.Vector3 | null = null;
  private spin = 0;
  /** Lifted off the ground while being moved. */
  lifted: string | null = null;

  constructor() {
    this.ghost.visible = this.halo.visible = false;
    this.ghost.castShadow = true;
    this.halo.renderOrder = 4;
    this.root.add(this.ghost, this.halo);
  }

  height(kind: PropKind, pose: PropPose, parent: string | null, props: ReadonlyMap<string, Prop>, world: CollisionWorld) {
    const table = parent ? props.get(parent) : null;
    if (table) return world.height(table.x, table.z) + TABLE_TOP;
    const ground = world.height(pose.x, pose.z);
    // Things set out on a blanket stand on the cloth, not in it.
    return !PROP_SPECS[kind].rug && onCloth(kind, pose, null, props) ? ground + 0.045 : ground;
  }

  /** Two feet, two heights: bunting leans with the hill so both poles stand on it, and a blanket lies along it. */
  private stand(mesh: THREE.Object3D, kind: PropKind, x: number, y: number, z: number, yaw: number, world: CollisionWorld) {
    mesh.rotation.set(0, yaw, 0, "YXZ");
    mesh.position.set(x, y, z);
    const { strung, leans, radius } = PROP_SPECS[kind];
    if (!strung && !leans) return;
    const wide = strung ? 1.7 : radius * 0.8;
    const dx = Math.cos(yaw) * wide;
    const dz = -Math.sin(yaw) * wide;
    const right = world.height(x + dx, z + dz);
    const left = world.height(x - dx, z - dz);
    mesh.rotation.z = Math.atan2(right - left, wide * 2);
    if (strung) {
      mesh.position.y += (right + left) / 2 - world.height(x, z);
      return;
    }
    const front = world.height(x - dz, z + dx);
    const back = world.height(x + dz, z - dx);
    mesh.rotation.x = -Math.atan2(front - back, wide * 2);
    mesh.position.y += Math.max(0, (right + left + front + back) / 4 - world.height(x, z)) + 0.012;
  }

  private sync(props: ReadonlyMap<string, Prop>, first: boolean) {
    for (const [id, item] of this.items) {
      if (props.has(id)) continue;
      this.root.remove(item.mesh);
      this.items.delete(id);
    }
    for (const p of props.values()) {
      let item = this.items.get(p.id);
      if (!item) {
        const mesh = new THREE.Mesh(propGeometry(p.kind), propMaterial);
        mesh.castShadow = mesh.receiveShadow = true;
        const fire = PROP_SPECS[p.kind].fire ? flames(p.kind) : null;
        if (fire) mesh.add(fire);
        item = { mesh, fire, grow: first ? 1 : 0.2, v: 0, prop: p, x: 0, y: 0, z: 0 };
        this.items.set(p.id, item);
        this.root.add(mesh);
      } else if (item.prop.x !== p.x || item.prop.z !== p.z || item.prop.yaw !== p.yaw || item.prop.parent !== p.parent) item.v = -4;
      item.prop = p;
      if (item.fire) item.fire.visible = p.lit;
    }
  }

  update(dt: number, props: ReadonlyMap<string, Prop>, world: CollisionWorld) {
    if (props !== this.seen) {
      this.sync(props, this.seen === null);
      this.seen = props;
    }
    for (const item of this.items.values()) {
      const pose = worldPose(item.prop, props);
      const here = world.hasAt(pose.x, pose.z);
      item.mesh.visible = here && (this.lifted === null || (item.prop.id !== this.lifted && item.prop.parent !== this.lifted));
      if (!here) continue;
      item.x = pose.x;
      item.z = pose.z;
      item.y = this.height(item.prop.kind, pose, item.prop.parent, props, world);
      item.v += ((1 - item.grow) * 320 - item.v * 17) * dt;
      item.grow = Math.max(0.1, item.grow + item.v * dt);
      item.mesh.material = onCloth(item.prop.kind, pose, item.prop.parent, props) ? rugMaterial : propMaterial;
      const s = sizeOf(item.prop.kind, Boolean(item.prop.parent));
      this.stand(item.mesh, item.prop.kind, pose.x, item.y, pose.z, pose.yaw, world);
      item.mesh.scale.set(s * (2 - item.grow) ** 0.5, s * item.grow, s * (2 - item.grow) ** 0.5);
    }
  }

  show(kind: PropKind, v: Verdict, props: ReadonlyMap<string, Prop>, world: CollisionWorld, dt: number) {
    const y = this.height(kind, v.pose, v.prop.parent, props, world);
    const to = new THREE.Vector3(v.pose.x, y, v.pose.z);
    if (!this.at || this.at.distanceTo(to) > 6) {
      this.at = to;
      this.spin = v.pose.yaw;
    } else this.at.lerp(to, 1 - Math.exp(-dt / 0.045));
    this.spin += Math.atan2(Math.sin(v.pose.yaw - this.spin), Math.cos(v.pose.yaw - this.spin)) * (1 - Math.exp(-dt / 0.06));
    const s = sizeOf(kind, Boolean(v.prop.parent));
    this.ghost.geometry = propGeometry(kind);
    this.ghost.material = v.ok ? (onCloth(kind, v.pose, v.prop.parent, props) ? rugMaterial : propMaterial) : refusedMaterial;
    this.stand(this.ghost, kind, this.at.x, this.at.y + 0.06, this.at.z, this.spin, world);
    this.ghost.scale.setScalar(s);
    MINT.uniforms.uOk.value = v.ok ? 1 : 0;
    this.halo.position.copy(this.at).y += 0.035;
    this.halo.rotation.y = this.spin;
    const r = PROP_SPECS[kind].radius * 1.36;
    const { strung } = PROP_SPECS[kind];
    this.halo.scale.set(strung ? 2.3 : r, 1, strung ? 0.6 : r);
    this.ghost.visible = this.halo.visible = true;
  }
  hide() {
    this.at = null;
    this.ghost.visible = this.halo.visible = false;
  }

  /** Everything here that is shining, for the night. */
  lights(): Glow[] {
    return [...this.items.values()].flatMap(({ mesh, prop, x, y, z }) => {
      const g = GLOWS[prop.kind];
      return g && mesh.visible && (!PROP_SPECS[prop.kind].fire || prop.lit) ? [{ x, y: y + g.up, z, reach: g.reach, tint: g.tint, flicker: g.flicker }] : [];
    });
  }

  /** The decoration under a ray, nearest first. */
  under(origin: THREE.Vector3, dir: THREE.Vector3, max = 60): Prop | null {
    const ray = new THREE.Raycaster(origin, dir, 0.1, max);
    const hit = ray.intersectObjects([...this.items.values()].filter((i) => i.mesh.visible).map((i) => i.mesh), false)[0];
    return hit ? ([...this.items.values()].find((i) => i.mesh === hit.object)?.prop ?? null) : null;
  }

  dispose() {
    this.items.clear();
    this.root.removeFromParent();
  }
}

type Sitting = { object: THREE.Object3D; center: THREE.Vector3; /** How far off, how high and how far forward the lens stands. */ d: number; up: number; out: number };
/** Little portraits for the interface, from the same models that stand in the world. */
export function portray(gl: THREE.WebGLRenderer, sittings: Sitting[]): string[] {
  const N = 176;
  // The tray is always seen by daylight.
  const night = uniforms.uNight.value;
  uniforms.uNight.value = 0;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#FFF6E8", "#E8C6A6", 2.9));
  const sun = new THREE.DirectionalLight("#FFE9CC", 2.6);
  sun.position.set(-2, 4, 3);
  scene.add(sun);
  const rt = new THREE.WebGLRenderTarget(N, N, { samples: 4, type: THREE.HalfFloatType });
  const cam = new THREE.PerspectiveCamera(20, 1, 0.1, 40);
  const alpha = gl.getClearAlpha();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = N;
  const g = canvas.getContext("2d")!;
  const out = sittings.map(({ object, center, d, up, out }) => {
    scene.add(object);
    cam.position.set(center.x, center.y + d * up, center.z + d * out);
    cam.lookAt(center);
    gl.setRenderTarget(rt);
    gl.setClearAlpha(0);
    gl.clear();
    gl.render(scene, cam);
    scene.remove(object);
    const px = new Uint16Array(N * N * 4);
    gl.readRenderTargetPixels(rt, 0, 0, N, N, px);
    const img = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const a = ((N - 1 - y) * N + x) * 4;
      const b = (y * N + x) * 4;
      // The picture comes back already multiplied by its own transparency, which would turn a glow into a smudge.
      const alpha = Math.min(1, THREE.DataUtils.fromHalfFloat(px[a + 3]));
      for (let i = 0; i < 3; i++) img.data[b + i] = 255 * Math.min(1, THREE.DataUtils.fromHalfFloat(px[a + i]) / Math.max(alpha, 0.004)) ** (1 / 2.2);
      img.data[b + 3] = 255 * alpha;
    }
    g.putImageData(img, 0, 0);
    return canvas.toDataURL();
  });
  gl.setRenderTarget(null);
  gl.setClearAlpha(alpha);
  rt.dispose();
  uniforms.uNight.value = night;
  return out;
}

const portraits = new Map<PropKind, string>();
/** Everything on the tray. Each is drawn the first time it is wanted. */
export function propPortraits(gl: THREE.WebGLRenderer, kinds: readonly PropKind[]): ReadonlyMap<PropKind, string> {
  const missing = kinds.filter((k) => !portraits.has(k));
  if (!missing.length) return portraits;
  const pictures = portray(gl, missing.map((kind) => {
    const { strung, fire, rug } = PROP_SPECS[kind];
    const slim = strung || kind === "balloons";
    const geometry = propGeometry(kind);
    geometry.computeBoundingSphere();
    const { center, radius } = geometry.boundingSphere!;
    const object = new THREE.Mesh(geometry, propMaterial);
    object.rotation.y = strung ? 0 : 0.5;
    if (fire) object.add(flames(kind));
    const d = (radius / Math.sin(THREE.MathUtils.degToRad(10))) * (strung ? 0.92 : slim || kind === "telescope" || kind === "moon" || kind === "parasol" ? 1.04 : 0.86);
    // Cloth is seen from well above, or it is only a line.
    return { object, center, d, up: slim ? 0.06 : rug ? 0.8 : 0.36, out: rug ? 0.62 : 0.93 };
  }));
  missing.forEach((kind, i) => portraits.set(kind, pictures[i]));
  return portraits;
}

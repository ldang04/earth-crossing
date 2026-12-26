import * as THREE from "three";
import { PROP_KINDS, PROP_SPECS, TABLE_TOP, worldPose, type CollisionWorld, type Prop, type PropKind, type PropPose, type Verdict } from "@somewhere/shared";
import { flames, propGeometry, propMaterial, refusedMaterial } from "./propModels.ts";

type Item = { mesh: THREE.Mesh; fire: THREE.Group | null; grow: number; v: number; prop: Prop; x: number; y: number; z: number };

const MINT = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16, uniforms: { uOk: { value: 1 } },
  vertexShader: "varying vec2 v; void main(){ v = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
  fragmentShader: "varying vec2 v; uniform float uOk; void main(){ float r = length(v); float ring = smoothstep(.09, .03, abs(r - .82)); float fill = step(r, .82) * .22; float glow = exp(-abs(r - .82) * 14.) * .4; vec3 c = mix(vec3(.84, .16, .1), vec3(.36, .92, .66), uOk); gl_FragColor = vec4(c * (1. + ring * .6), clamp(ring + fill + glow, 0., 1.) * smoothstep(1., .92, r)); }",
});

/** Tabletop balloons are the same bunch, just a smaller one. */
const sizeOf = (kind: PropKind, onTable: boolean) => (kind === "balloons" && onTable ? 0.62 : 1);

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

  height(pose: PropPose, parent: string | null, props: ReadonlyMap<string, Prop>, world: CollisionWorld) {
    const table = parent ? props.get(parent) : null;
    return table ? world.height(table.x, table.z) + TABLE_TOP : world.height(pose.x, pose.z);
  }

  /** Two feet, two heights: bunting leans with the hill so both poles stand on it. */
  private stand(mesh: THREE.Object3D, kind: PropKind, x: number, y: number, z: number, yaw: number, world: CollisionWorld) {
    mesh.rotation.set(0, yaw, 0, "YXZ");
    mesh.position.set(x, y, z);
    if (kind !== "bunting") return;
    const dx = Math.cos(yaw) * 1.7;
    const dz = -Math.sin(yaw) * 1.7;
    const right = world.height(x + dx, z + dz);
    const left = world.height(x - dx, z - dz);
    mesh.position.y += (right + left) / 2 - world.height(x, z);
    mesh.rotation.z = Math.atan2(right - left, 3.4);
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
        const fire = p.kind === "cake" ? flames() : null;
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
      item.y = this.height(pose, item.prop.parent, props, world);
      item.v += ((1 - item.grow) * 320 - item.v * 17) * dt;
      item.grow = Math.max(0.1, item.grow + item.v * dt);
      const s = sizeOf(item.prop.kind, Boolean(item.prop.parent));
      this.stand(item.mesh, item.prop.kind, pose.x, item.y, pose.z, pose.yaw, world);
      item.mesh.scale.set(s * (2 - item.grow) ** 0.5, s * item.grow, s * (2 - item.grow) ** 0.5);
    }
  }

  show(kind: PropKind, v: Verdict, props: ReadonlyMap<string, Prop>, world: CollisionWorld, dt: number) {
    const y = this.height(v.pose, v.prop.parent, props, world);
    const to = new THREE.Vector3(v.pose.x, y, v.pose.z);
    if (!this.at || this.at.distanceTo(to) > 6) {
      this.at = to;
      this.spin = v.pose.yaw;
    } else this.at.lerp(to, 1 - Math.exp(-dt / 0.045));
    this.spin += Math.atan2(Math.sin(v.pose.yaw - this.spin), Math.cos(v.pose.yaw - this.spin)) * (1 - Math.exp(-dt / 0.06));
    const s = sizeOf(kind, Boolean(v.prop.parent));
    this.ghost.geometry = propGeometry(kind);
    this.ghost.material = v.ok ? propMaterial : refusedMaterial;
    this.stand(this.ghost, kind, this.at.x, this.at.y + 0.06, this.at.z, this.spin, world);
    this.ghost.scale.setScalar(s);
    MINT.uniforms.uOk.value = v.ok ? 1 : 0;
    this.halo.position.copy(this.at).y += 0.035;
    this.halo.rotation.y = this.spin;
    const r = PROP_SPECS[kind].radius * 1.36;
    this.halo.scale.set(kind === "bunting" ? 2.3 : r, 1, kind === "bunting" ? 0.6 : r);
    this.ghost.visible = this.halo.visible = true;
  }
  hide() {
    this.at = null;
    this.ghost.visible = this.halo.visible = false;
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

/** Little portraits for the tray, from the same models that go in the world. */
export function propPortraits(gl: THREE.WebGLRenderer): Record<PropKind, string> {
  const N = 176;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#FFF6E8", "#E8C6A6", 2.9));
  const sun = new THREE.DirectionalLight("#FFE9CC", 2.6);
  sun.position.set(-2, 4, 3);
  scene.add(sun);
  const mesh = new THREE.Mesh(undefined, propMaterial);
  const fire = flames();
  mesh.add(fire);
  scene.add(mesh);
  const rt = new THREE.WebGLRenderTarget(N, N, { samples: 4, type: THREE.HalfFloatType });
  const cam = new THREE.PerspectiveCamera(20, 1, 0.1, 40);
  const alpha = gl.getClearAlpha();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = N;
  const g = canvas.getContext("2d")!;
  const out = {} as Record<PropKind, string>;
  for (const kind of PROP_KINDS) {
    const geometry = propGeometry(kind);
    geometry.computeBoundingSphere();
    const { center, radius } = geometry.boundingSphere!;
    mesh.geometry = geometry;
    mesh.rotation.y = kind === "bunting" ? 0 : 0.5;
    fire.visible = kind === "cake";
    const d = (radius / Math.sin(THREE.MathUtils.degToRad(10))) * (kind === "bunting" ? 0.92 : kind === "balloons" ? 1.04 : 0.86);
    cam.position.set(center.x, center.y + d * (kind === "bunting" || kind === "balloons" ? 0.06 : 0.36), center.z + d * 0.93);
    cam.lookAt(center);
    gl.setRenderTarget(rt);
    gl.setClearAlpha(0);
    gl.clear();
    gl.render(scene, cam);
    const px = new Uint16Array(N * N * 4);
    gl.readRenderTargetPixels(rt, 0, 0, N, N, px);
    const img = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const a = ((N - 1 - y) * N + x) * 4;
      const b = (y * N + x) * 4;
      for (let i = 0; i < 3; i++) img.data[b + i] = 255 * Math.min(1, THREE.DataUtils.fromHalfFloat(px[a + i])) ** (1 / 2.2);
      img.data[b + 3] = 255 * Math.min(1, THREE.DataUtils.fromHalfFloat(px[a + 3]));
    }
    g.putImageData(img, 0, 0);
    out[kind] = canvas.toDataURL();
  }
  gl.setRenderTarget(null);
  gl.setClearAlpha(alpha);
  rt.dispose();
  return out;
}

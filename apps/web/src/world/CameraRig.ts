import * as THREE from "three";
import type { CollisionWorld } from "@somewhere/shared";
import { insideOrNear } from "./footprint.ts";

export type CameraMode = "arrive" | "walk" | "look" | "arrange" | "postcard";
type Lens = { fov: number; pitch: number; distance: number; height: number };

const LENSES: Record<CameraMode, Lens> = {
  arrive: { fov: 26, pitch: 60, distance: 62, height: 0.95 },
  walk: { fov: 28, pitch: 34, distance: 23.5, height: 1.3 },
  look: { fov: 42, pitch: 11, distance: 7.6, height: 1.6 },
  arrange: { fov: 32, pitch: 46, distance: 11, height: 0.6 },
  postcard: { fov: 28, pitch: 11, distance: 9.6, height: 1.1 },
};

/** How far a low lens tips back to take in something tall. */
const LOOK_UP = -38;

const rad = THREE.MathUtils.degToRad;

/** Critically damped spring: no overshoot, no abrupt starts, frame-rate independent. */
class Spring {
  v = 0;
  constructor(public x: number, public time: number) {}
  to(target: number, dt: number) {
    const w = 2 / this.time;
    const e = Math.exp(-w * dt);
    const d = this.x - target;
    const t = (this.v + w * d) * dt;
    this.v = (this.v - w * t) * e;
    this.x = target + (d + t) * e;
    return this.x;
  }
}

/** Follow camera with anticipation, inertia and a single continuous blend between every mode. */
export class CameraRig {
  mode: CameraMode = "arrive";
  yaw = 0;
  private spin = 0;
  private pitchOffset = 0;
  private zoom = 1;
  private s = {
    fov: new Spring(LENSES.arrive.fov, 0.5), pitch: new Spring(LENSES.arrive.pitch, 0.5), distance: new Spring(LENSES.arrive.distance, 0.5), height: new Spring(0.7, 0.4),
    x: new Spring(0, 0.16), y: new Spring(0, 0.26), z: new Spring(0, 0.16), ax: new Spring(0, 0.55), az: new Spring(0, 0.55), yaw: new Spring(0, 0.12), px: new Spring(0, 0.18), py: new Spring(0, 0.18),
  };
  /** Postcard framing offset, in metres right and up. */
  pan = { x: 0, y: 0 };
  /** Overrides the followed point while framing a prop or a group. */
  subject: THREE.Vector3 | null = null;
  readonly focus = new THREE.Vector3();
  private time = 0;
  dragging = false;
  /** Clamped on its tripod: hands move nothing until it is let go. */
  still = false;
  /** How much wider than designed the lens opens: a tall phone screen still needs to see both sides of the street. */
  widen = 1;
  private room = 1;
  /** How far the lens is ducking under a low roof. */
  private duck = 0;
  /** An authored first view, held until the visitor picks another lens. */
  private view: Partial<Lens> | null = null;

  snapTo(x: number, y: number, z: number, yaw: number) {
    Object.assign(this.s.x, { x, v: 0 });
    Object.assign(this.s.y, { x: y, v: 0 });
    Object.assign(this.s.z, { x: z, v: 0 });
    this.yaw = yaw;
    this.s.yaw.x = yaw;
  }
  /** Open on a composed view: eye level behind the visitor, facing what they came to see. */
  open(yaw: number, view: { pitch: number; fov: number; height: number }) {
    this.setMode("look");
    this.view = view;
    this.yaw = yaw;
    this.s.yaw.x = yaw;
  }
  setMode(mode: CameraMode) {
    if (mode === this.mode) return;
    this.view = null;
    const slow = mode === "walk" && this.mode === "arrive" ? 1.25 : 0.46;
    for (const k of ["fov", "pitch", "distance", "height"] as const) this.s[k].time = slow;
    this.mode = mode;
    this.pitchOffset = 0;
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
  }
  orbit(dx: number, dy: number) {
    if (this.still) return;
    this.yaw += dx * 0.0052;
    this.spin = dx * 0.0052 * 60;
    const lens = this.lens;
    this.pitchOffset = THREE.MathUtils.clamp(this.pitchOffset + dy * 0.16, (this.mode === "look" || this.mode === "postcard" ? LOOK_UP : 7) - lens.pitch, 66 - lens.pitch);
  }
  /** Postcard framing: the picture follows the hand. */
  slide(dx: number, dy: number) {
    if (this.still) return;
    const k = (this.distance * Math.tan(rad(this.s.fov.x / 2)) * 2) / window.innerHeight;
    this.pan.x = THREE.MathUtils.clamp(this.pan.x - dx * k, -6, 6);
    this.pan.y = THREE.MathUtils.clamp(this.pan.y + dy * k, -1.2, 5);
  }
  dolly(k: number) {
    if (this.still) return;
    // Leaning all the way in drops to eye level; leaning back out returns to the high view.
    if (this.mode === "walk" && k < 1 && this.zoom <= 0.381) return this.setMode("look");
    if (this.mode === "look" && k > 1 && this.zoom >= 2.39) return this.setMode("walk");
    const [lo, hi] = this.mode === "postcard" ? [0.42, 4.5] : [0.38, 2.4];
    this.zoom = THREE.MathUtils.clamp(this.zoom * k, lo, hi);
  }
  /** Step in front of somebody to take their picture. */
  frame(subject: THREE.Vector3, yaw: number, reach: number) {
    this.setMode("postcard");
    this.subject = subject;
    this.yaw += Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.zoom = reach;
  }
  release() {
    this.subject = null;
  }
  get distance() {
    return this.s.distance.x;
  }
  /** The lens looks down from above the eaves. */
  get high() {
    return this.s.pitch.x > 21;
  }
  get lens(): Lens {
    return this.view ? { ...LENSES[this.mode], ...this.view } : LENSES[this.mode];
  }

  private openDistance(world: CollisionWorld, yaw: number, pitch: number, max: number) {
    const flat = Math.cos(pitch);
    const near = world.buildingsNear(this.focus.x - Math.sin(yaw) * flat * max * 0.5, this.focus.z - Math.cos(yaw) * flat * max * 0.5, max * 0.5 + 1);
    for (let d = 0.8; d < max; d += 0.2) {
      const x = this.focus.x - Math.sin(yaw) * flat * d;
      const z = this.focus.z - Math.cos(yaw) * flat * d;
      const y = this.focus.y + Math.sin(pitch) * d;
      for (const b of near) if (y < b.top + 1.4 && x > b.minX - 0.4 && x < b.maxX + 0.4 && z > b.minZ - 0.4 && z < b.maxZ + 0.4 && insideOrNear(x, z, b.ring)) return Math.max(2.2, d - 0.3);
    }
    return max;
  }

  /** The highest the lens can sit, `flat` metres back, and still see the walker beneath every beam between. */
  private headroom(world: CollisionWorld, yaw: number, flat: number) {
    let most = Infinity;
    for (let d = 0.4; d < flat + 0.4; d += 0.4) {
      const at = Math.min(d, flat);
      const lid = world.coverAt(this.focus.x - Math.sin(yaw) * at, this.focus.z - Math.cos(yaw) * at);
      // Someone standing well above a roof is not under it.
      if (lid !== null && this.focus.y - lid < 1.2) most = Math.min(most, this.focus.y + ((lid - 0.2 - this.focus.y) * flat) / at);
    }
    return most;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, x: number, y: number, z: number, vx: number, vz: number, world: CollisionWorld) {
    this.time += dt;
    const lens = this.lens;
    if (!this.dragging) {
      this.yaw += this.spin * dt;
      this.spin *= Math.exp(-dt / 0.16);
    }
    const speed = Math.hypot(vx, vz);
    // Lead the walker a little, more at a jog, so there is always room to see the next turn.
    const lead = this.mode === "walk" ? 0.24 + speed * 0.09 : 0;
    const ax = this.s.ax.to(speed > 0.1 ? vx * lead : 0, dt);
    const az = this.s.az.to(speed > 0.1 ? vz * lead : 0, dt);
    const t = this.subject;
    const fx = this.s.x.to((t ? t.x : x) + (t ? 0 : ax), dt);
    const fy = this.s.y.to(t ? t.y : y, dt);
    const fz = this.s.z.to((t ? t.z : z) + (t ? 0 : az), dt);

    const jog = Math.max(0, speed - 2) * (this.mode === "walk" ? 1 : 0);
    const fov = this.s.fov.to(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(rad((lens.fov + jog * 1.6) / 2)) * this.widen)), dt);
    const pitchTarget = lens.pitch + this.pitchOffset + (this.mode === "walk" ? (this.zoom - 1) * 9 : 0);
    const tilt = this.s.pitch.to(THREE.MathUtils.clamp(pitchTarget, LOOK_UP, 72), dt);
    // Below this the lens stops sinking behind the walker and tips back instead.
    const pitch = rad(Math.max(tilt, 3));
    const distance = this.s.distance.to(lens.distance * this.zoom + jog * 0.35, dt);
    const height = this.s.height.to(lens.height, dt);
    const yaw = this.s.yaw.to(this.yaw, dt);
    const px = this.s.px.to(this.pan.x, dt);
    const py = this.s.py.to(this.pan.y, dt);

    // A breath of drift at rest keeps the still frame alive.
    const drift = this.mode === "postcard" ? 0 : (1 - Math.min(1, speed)) * 0.012;
    const lookY = fy + height + py + Math.sin(this.time * 0.7) * drift;
    this.focus.set(fx + Math.cos(yaw) * -px, lookY, fz + Math.sin(yaw) * px);
    // Low lenses step forward out of walls. The high walking lens stays put and uses the porthole instead.
    const low = THREE.MathUtils.smoothstep(26 - THREE.MathUtils.radToDeg(pitch), 0, 6);
    const free = low > 0 ? this.openDistance(world, yaw, pitch, distance) / distance : 1;
    const want = 1 + (free - 1) * low;
    this.room += (want - this.room) * (1 - Math.exp(-dt / (want < this.room ? 0.05 : 0.4)));
    const reach = distance * this.room;
    const flat = Math.cos(pitch) * reach;
    camera.position.set(this.focus.x - Math.sin(yaw) * flat, lookY + Math.sin(pitch) * reach, this.focus.z - Math.cos(yaw) * flat);
    const over = low > 0 ? Math.max(0, camera.position.y - this.headroom(world, yaw, flat)) * low : 0;
    this.duck += (over - this.duck) * (1 - Math.exp(-dt / (over > this.duck ? 0.06 : 0.35)));
    camera.position.y -= this.duck;
    // Never dip under a hillside behind the lens.
    if (world.hasAt(camera.position.x, camera.position.z)) {
      const floor = world.height(camera.position.x, camera.position.z) + 0.45;
      if (camera.position.y < floor) camera.position.y = floor;
    }
    camera.lookAt(this.focus);
    if (tilt < 3) camera.rotateX(rad(3 - tilt));
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
}

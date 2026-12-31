import * as THREE from "three";
import type { CollisionWorld } from "@somewhere/shared";
import { cameraSettings } from "./cameraSettings.ts";
import { GROUND, Sightline } from "./sightline.ts";

export type CameraMode = "arrive" | "walk" | "arrange" | "postcard";
type Lens = { fov: number; pitch: number; distance: number; height: number };

/** Where walking starts, and what V jumps between. */
export const FAR = { pitch: 34, distance: 23.5 };
export const NEAR = { pitch: 9, distance: 4.4 };
/** Closer than the nearest step is first person. */
const NEAREST = 1.7;
const FARTHEST = 64;
/** Not quite straight up and down, so there is always a way round. */
export const STEEPEST = 80;
/** Degrees of view per pixel of hand, sideways and up. */
const TURN = 0.38;
const TIP = 0.29;
/** Follow waits this long after a hand has turned the view. */
const PATIENCE = 2;
/** How long a wall has to be gone before the lens backs away again. */
const PAUSE = 0.35;
/** With the mouse locked the doll stands a little to the left, so what you face is not behind it. */
const SHOULDER = 0.6;

/** Views that are composed for a purpose, and keep their own lens. */
const LENSES: Record<Exclude<CameraMode, "walk">, Lens> = {
  arrive: { fov: 26, pitch: 60, distance: 62, height: 0.95 },
  arrange: { fov: 32, pitch: 46, distance: 11, height: 0.6 },
  postcard: { fov: 28, pitch: 11, distance: 9.6, height: 1.1 },
};
const COMPOSED = 7.6;

const { degToRad: rad, radToDeg: deg, clamp, lerp, smoothstep } = THREE.MathUtils;
const calm = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** From afar a long lens makes the place a miniature. Up close it opens until towers and sky fit in it. */
export const lensAt = (distance: number) => 24 + 42 * Math.exp(-distance / 10);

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
  set(x: number) {
    this.x = x;
    this.v = 0;
  }
}

/**
 * The player's camera. Turning is the hand's alone and is never smoothed, and it stands exactly on the walker.
 * Only what the hand did not ask for in so many words is eased: zoom, steps underfoot, coming back from a wall, a change of view.
 */
export class CameraRig {
  mode: CameraMode = "arrive";
  yaw = 0;
  /** Degrees. Positive looks down from above, negative looks up at the sky. */
  pitch = LENSES.arrive.pitch;
  /** Metres asked for. 0 is first person. */
  zoom = LENSES.arrive.distance;
  /** Postcard framing offset, in metres right and up. */
  pan = { x: 0, y: 0 };
  /** Overrides the followed point while framing a prop or a group. */
  subject: THREE.Vector3 | null = null;
  readonly focus = new THREE.Vector3();
  dragging = false;
  /** Clamped on its tripod: hands move nothing until it is let go. */
  still = false;
  /** The mouse is turning the view by itself. */
  locked = false;
  /** How much wider than designed the lens opens: a tall phone screen still needs to see both sides of the street. */
  widen = 1;
  /** How much of our own doll is out of the way: 1 in first person, with a wall right behind, or looking up at the sky. */
  veil = 0;
  /** Metres between the lens and what it looks at, after walls and ground have had their say. */
  distance = LENSES.arrive.distance;
  private s = {
    zoom: new Spring(LENSES.arrive.distance, 0.18), y: new Spring(0, 0.14), px: new Spring(0, 0.18), py: new Spring(0, 0.18), shoulder: new Spring(0, 0.16),
    // What is left to glide of a turn or a step aside that nobody made by hand.
    yaw: new Spring(0, 0.3), pitch: new Spring(0, 0.46), x: new Spring(0, 0.3), z: new Spring(0, 0.3),
    // How much of a composed lens is on, and that lens.
    own: new Spring(1, 0.46), fov: new Spring(LENSES.arrive.fov, 0.3), height: new Spring(LENSES.arrive.height, 0.3),
  };
  private lens: Lens | null = LENSES.arrive;
  private fov = LENSES.arrive.fov;
  private authored = false;
  /** Walking's own view, kept while decorating or taking pictures. */
  private kept = { ...FAR };
  /** Nothing is holding the lens closer than it was asked to be. */
  private free = true;
  private wait = 0;
  private byGround = false;
  private size = 0;
  private brace = 1;
  private sinceTurned = PATIENCE;
  private lean = 0;
  private was = { x: 0, z: 0 };

  snapTo(x: number, y: number, z: number, yaw: number) {
    this.was = { x, z };
    this.s.y.set(y);
    this.s.yaw.set(0);
    this.yaw = yaw;
  }
  /** Open on a composed view: eye level behind the visitor, facing what they came to see. It is held until they take over. */
  open(yaw: number, view: { pitch: number; fov: number; height: number }) {
    this.setMode("walk");
    this.yaw = yaw;
    this.glide({ pitch: view.pitch, distance: COMPOSED }, 0.46);
    this.authored = true;
    this.wear({ ...view, distance: COMPOSED });
    this.s.own.set(1);
  }
  setMode(mode: CameraMode) {
    if (mode === this.mode) return;
    if (this.mode === "walk") this.kept = { pitch: this.pitch, distance: this.zoom };
    const slow = this.mode === "arrive" ? 1.25 : 0.46;
    this.mode = mode;
    this.authored = false;
    this.pan = { x: 0, y: 0 };
    this.wear(mode === "walk" ? null : LENSES[mode]);
    this.glide(mode === "walk" ? this.kept : LENSES[mode], slow);
  }
  /** A quick jump between standing close and looking down from afar. */
  jump() {
    if (this.mode !== "walk" || this.still) return;
    this.takeOver();
    this.glide(this.zoom > 10 ? NEAR : FAR, 0.26);
  }
  private wear(lens: Lens | null) {
    if (lens && this.s.own.x < 0.02) {
      this.s.fov.set(lens.fov);
      this.s.height.set(lens.height);
    }
    this.lens = lens;
    this.s.own.time = 0.6;
  }
  private glide(to: { pitch: number; distance: number }, time: number) {
    this.s.pitch.time = this.s.zoom.time = calm() ? 0.01 : time;
    this.s.pitch.x += this.pitch - to.pitch;
    this.pitch = to.pitch;
    this.zoom = to.distance;
    this.lean = 0;
  }
  /** The first touch of a composed view makes it the visitor's own, from exactly where it stands. */
  private takeOver() {
    if (!this.authored) return;
    this.authored = false;
    this.wear(null);
  }

  /** The hand turns the view, as a mouse does in most games: right looks right, down looks down. */
  orbit(dx: number, dy: number) {
    if (this.still) return;
    this.takeOver();
    const { sensitivity, invertX, invertY } = cameraSettings.get();
    this.yaw -= rad(dx * TURN * sensitivity * (invertX ? -1 : 1));
    this.pitch = clamp(this.pitch + dy * TIP * sensitivity * (invertY ? -1 : 1), this.mode === "arrange" ? 7 : -STEEPEST, STEEPEST);
    this.sinceTurned = 0;
  }
  /** Postcard framing: the picture follows the hand. */
  slide(dx: number, dy: number) {
    if (this.still) return;
    const k = (this.distance * Math.tan(rad(this.fov / 2)) * 2) / window.innerHeight;
    this.pan.x = clamp(this.pan.x - dx * k, -6, 6);
    this.pan.y = clamp(this.pan.y + dy * k, -1.2, 5);
  }
  /** One zoom all the way, from behind the doll's own eyes to high over the roofs. */
  dolly(k: number) {
    if (this.still || k === 1) return;
    this.takeOver();
    this.s.zoom.time = calm() ? 0.01 : 0.18;
    if (this.mode !== "walk") {
      const base = LENSES[this.mode].distance;
      const [lo, hi] = this.mode === "postcard" ? [0.42, 4.5] : [0.38, 2.4];
      this.zoom = clamp(this.zoom * k, base * lo, base * hi);
      return;
    }
    // Stepping in or out of first person takes a deliberate push, not the last tremble of a trackpad.
    const step = this.zoom === 0 ? k > 1 : this.zoom === NEAREST && k < 1;
    this.lean = step ? this.lean + Math.abs(Math.log(k)) : 0;
    if (step && this.lean < 0.06) return;
    if (step) this.zoom = this.zoom === 0 ? NEAREST : 0;
    else if (this.zoom > 0) this.zoom = clamp(this.zoom * k ** 1.35, NEAREST, FARTHEST);
    this.lean = 0;
  }
  /** Step in front of somebody to take their picture. */
  frame(subject: THREE.Vector3, yaw: number, reach: number) {
    this.setMode("postcard");
    this.s.x.x += this.was.x - subject.x;
    this.s.z.x += this.was.z - subject.z;
    this.subject = subject;
    const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.yaw += turn;
    this.s.yaw.x -= turn;
    this.zoom = LENSES.postcard.distance * reach;
  }
  release() {
    if (!this.subject) return;
    this.s.x.x += this.subject.x - this.was.x;
    this.s.z.x += this.subject.z - this.was.z;
    this.subject = null;
  }

  /** The lens looks down from above the eaves, and what stands in between is cut away instead of coming closer. */
  get high() {
    return this.over > 0.5;
  }
  get first() {
    return this.mode === "walk" && this.zoom === 0;
  }
  /** How much of a miniature the place looks from here, 0 to 1. */
  get miniature() {
    return this.mode === "arrange" ? 1 : smoothstep(this.distance, 8, 20) * smoothstep(this.pitch + this.s.pitch.x, 3, 20);
  }
  private get over() {
    const pitch = this.pitch + this.s.pitch.x;
    return smoothstep(pitch, 19, 26) * (this.mode === "walk" ? smoothstep(this.s.zoom.x, 8, 13) : 1);
  }

  /** Follow: the lens is drawn along as if on a lead, so walking across the view brings it round behind. */
  private swing(dt: number, x: number, z: number) {
    const [dx, dz] = [x - this.was.x, z - this.was.z];
    this.was = { x, z };
    this.sinceTurned = this.dragging ? 0 : this.sinceTurned + dt;
    if (cameraSettings.get().mode !== "follow" || this.mode !== "walk" || this.authored || this.locked || this.first || this.sinceTurned < PATIENCE) return;
    const across = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw);
    // A teleport is not a step.
    if (Math.abs(across) > 1) return;
    this.yaw += Math.atan2(across, Math.max(5, this.distance)) * smoothstep(this.sinceTurned, PATIENCE, PATIENCE + 0.8);
  }

  update(dt: number, camera: THREE.PerspectiveCamera, x: number, y: number, z: number, vx: number, vz: number, world: CollisionWorld) {
    const { s } = this;
    if (Math.hypot(vx, vz) > 0.5) this.takeOver();
    this.swing(dt, x, z);
    const own = s.own.to(this.lens ? 1 : 0, dt);
    if (this.lens) {
      s.fov.to(this.lens.fov, dt);
      s.height.to(this.lens.height, dt);
    }
    const yaw = this.yaw + s.yaw.to(0, dt);
    const pitch = clamp(this.pitch + s.pitch.to(0, dt), -STEEPEST, STEEPEST);
    const zoomed = s.zoom.x;
    const want = Math.max(0, s.zoom.to(this.zoom, dt));

    // Exactly over the walker's feet. Only height is soft, so steps do not jolt, and never more than half a metre behind a fall.
    const at = this.subject ?? { x, y, z };
    const gap = at.y - s.y.to(at.y, dt);
    if (Math.abs(gap) > 0.5) s.y.x = at.y - Math.sign(gap) * 0.5;

    // Looking up, the lens sinks behind the walker and aims over their head, so they stand below the sky and not in front of it.
    const third = smoothstep(want, 0.6, 2.2);
    let height = 1.42 + 0.08 * third - 0.2 * smoothstep(want, 8, FAR.distance) + 1.1 * smoothstep(-pitch, 0, 35) * third;
    height = lerp(height, s.height.x, own) + s.py.to(this.pan.y, dt);
    const lid = world.coverAt(at.x, at.z);
    if (lid !== null && lid > s.y.x + 1.2) height = Math.min(height, lid - 0.25 - s.y.x);
    const right = { x: -Math.cos(yaw), y: 0, z: Math.sin(yaw) };
    this.focus.set(at.x + s.x.to(0, dt), s.y.x + height, at.z + s.z.to(0, dt));
    let aside = s.shoulder.to(this.locked && this.mode === "walk" ? SHOULDER * third : 0, dt);
    if (aside > 0.01) aside = new Sightline(world, this.focus, right, SHOULDER).clear(aside);
    aside += s.px.to(this.pan.x, dt);
    this.focus.x += right.x * aside;
    this.focus.z += right.z * aside;

    // A composed lens never sinks below eye level. It stays where it stands and tips back instead.
    const place = rad(pitch + Math.max(0, 3 - pitch) * own);
    const back = { x: -Math.sin(yaw) * Math.cos(place), y: Math.sin(place), z: -Math.cos(yaw) * Math.cos(place) };
    const was = this.distance;
    this.distance = this.hold(dt, want, new Sightline(world, this.focus, back, want));
    camera.position.set(this.focus.x + back.x * this.distance, this.focus.y + back.y * this.distance, this.focus.z + back.z * this.distance);
    if (world.hasAt(camera.position.x, camera.position.z)) camera.position.y = Math.max(camera.position.y, world.height(camera.position.x, camera.position.z) + GROUND - 0.05);
    // Turned by its two angles and not aimed at a point, so there is nothing to flip over at the top.
    camera.rotation.set(rad(-pitch), yaw + Math.PI, 0, "YXZ");

    const wide = Math.tan(rad(lerp(lensAt(this.distance), s.fov.x, own) / 2));
    // When a house makes the lens leap, the doll keeps its size on screen for that moment and the lens settles after.
    const size = this.distance * wide;
    const leap = this.size / size;
    const pushed = Math.abs(this.distance - was) > 2 * Math.abs(want - zoomed) && Math.min(this.distance, was) > 1.5;
    if (this.mode === "walk" && this.size > 0 && pushed && Math.abs(Math.log(leap)) > 0.12 && !calm()) this.brace = clamp(this.brace * leap, 0.6, 1.6);
    this.size = size;
    this.brace = 1 + (this.brace - 1) * Math.exp(-dt / 0.16);
    const fov = this.fov = Math.min(88, deg(2 * Math.atan(wide * this.brace * this.widen)));
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    const p = camera.position;
    const beside = Math.hypot(p.x - x, p.z - z, p.y - clamp(p.y, y + 0.25, y + 1.55));
    // Up close it would fill the lens, and with the sky overhead it would stand in front of the very thing being looked at.
    this.veil = this.mode === "walk" ? Math.max(1 - smoothstep(beside, 0.5, 0.95), smoothstep(-pitch, 38, 48) * (1 - own)) : 0;
  }

  /** Comes in at once when something is in the way, and goes back out only when it has been clear for a moment. */
  private hold(dt: number, want: number, line: Sightline): number {
    const over = this.over;
    const seen = over < 1 ? line.clear(want) : want;
    let most = seen + (want - seen) * over;
    // Decorating looks straight through the houses. Anywhere else the lens stays out of them.
    if (this.mode !== "arrange") most = line.open(most);
    // Whoever takes a picture needs a step of room, even against a wall.
    if (this.mode === "postcard") most = Math.max(most, Math.min(want, 2.2));
    const ground = line.aboveGround(want);
    const target = Math.min(most, ground);
    let d = Math.min(this.distance, want);
    if (target < d) {
      this.byGround = ground <= most;
      if (!this.byGround) this.wait = PAUSE;
      d += (target - d) * (1 - Math.exp(-dt / 0.04));
      // Whatever is only in between may take a blink. The lens itself is never in a wall or the ground.
      d = Math.min(d, ground);
      if (this.mode === "walk") d = line.open(d);
      this.free = false;
    } else if (this.free && target >= want - 0.001) d = want;
    else {
      // Still leaning on whatever it is.
      if (target < want && target - d < 0.05) this.wait = PAUSE;
      else this.wait -= dt;
      if (this.byGround || this.wait <= 0) d += (target - d) * (1 - Math.exp(-dt / (this.byGround ? 0.08 : 0.3)));
      if (this.mode === "walk") d = line.past(d, target);
      this.free = target >= want - 0.001 && want - d < 0.02;
    }
    return d;
  }
}

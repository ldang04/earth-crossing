import * as THREE from "three";
import { RIDE_KINDS, type CollisionWorld, type Ride, type RideKind } from "@somewhere/shared";
import type { Doll, Perch } from "../doll/Doll.ts";
import { portray } from "./Decor.ts";
import { calm } from "./Effects.ts";
import type { Glow } from "./Night.ts";
import { propMaterial } from "./propModels.ts";
import { PEDAL, THROW, rideModel, type RideModel } from "./rideModels.ts";

/** Where somebody is, as they are drawn this frame. `y` is the ground under them, or where the fall has them. */
export type Anchor = { doll: Doll; x: number; y: number; z: number; yaw: number; speed: number; falling: number; shown: boolean };

/** From the sole of a shoe up to the ankle. */
const SOLE = 0.1425;
const HOP = 0.3;
const { clamp, smoothstep } = THREE.MathUtils;
const damp = (a: number, b: number, tau: number, dt: number) => a + (b - a) * (1 - Math.exp(-dt / tau));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** One ride as an object: everything that turns, and where its riders' hands and feet go. */
export class RideToy {
  readonly root = new THREE.Group();
  readonly model: RideModel;
  private fork: THREE.Group;
  private wheels: THREE.Mesh[] = [];
  private cranks: THREE.Mesh[] = [];
  private pedals: THREE.Mesh[] = [];
  private stand: THREE.Mesh;
  steer = 0;
  roll = 0;
  phase = 0.9;
  /** 1 while a foot is pushing the scooter along. */
  kick = 0;
  stride = 0;

  constructor(kind: RideKind) {
    const m = (this.model = rideModel(kind));
    const part = (g: THREE.BufferGeometry, to: THREE.Object3D) => {
      const mesh = new THREE.Mesh(g, propMaterial);
      mesh.castShadow = mesh.receiveShadow = true;
      to.add(mesh);
      return mesh;
    };
    this.fork = new THREE.Group();
    this.root.add(this.fork);
    part(m.frame, this.root);
    part(m.fork, this.fork);
    this.stand = part(m.stand, this.root);
    const front = part(m.wheel, this.fork);
    front.position.set(0, m.radius, m.front);
    const rear = part(m.wheel, this.root);
    rear.position.set(0, m.radius, m.rear);
    this.wheels = [front, rear];
    for (const [y, z] of m.cranks) {
      const crank = part(m.crank!, this.root);
      crank.position.set(0, y, z);
      this.cranks.push(crank);
      this.pedals.push(part(m.pedal!, this.root), part(m.pedal!, this.root));
    }
    this.root.rotation.order = "YXZ";
    this.show(true);
  }

  /** Puts every moving part where the numbers say. */
  show(parked: boolean) {
    const { pivot, axis } = this.model;
    this.stand.visible = parked;
    this.fork.quaternion.setFromAxisAngle(axis, this.steer);
    this.fork.position.copy(pivot).sub(pivot.clone().applyQuaternion(this.fork.quaternion));
    for (const w of this.wheels) w.rotation.x = this.roll;
    this.cranks.forEach((c, i) => {
      c.rotation.x = this.phase;
      for (const [j, side] of [[0, 1], [1, -1]]) this.pedals[i * 2 + j].position.set(...this.pedal(i, side));
    });
  }
  private pedal(crank: number, side: number): [number, number, number] {
    const [y, z] = this.model.cranks[crank];
    return [side * PEDAL, y + Math.cos(this.phase) * THROW * side, z + Math.sin(this.phase) * THROW * side];
  }

  perch(seat: number, speed: number): Perch {
    const m = this.model;
    const s = m.seats[seat];
    const hand = (side: number) => {
      const v = new THREE.Vector3(side * s.grip[0], s.grip[1] + 0.02, s.grip[2]);
      return s.steers ? v.applyQuaternion(this.fork.quaternion).add(this.fork.position) : v;
    };
    const k = this.kick;
    const foot = (side: number) => {
      if (s.crank !== null) {
        const [x, y, z] = this.pedal(s.crank, side);
        return new THREE.Vector3(x, y + 0.015 + SOLE, z - 0.045);
      }
      const on = new THREE.Vector3(side * 0.055, m.deck + SOLE, side > 0 ? 0.08 : -0.17);
      if (side > 0 || k < 0.01) return on;
      // Down and back along the ground, then up and round to the front again.
      const off = new THREE.Vector3(-0.19, SOLE + 0.1 * Math.max(0, -Math.sin(this.stride)), -0.07 + 0.27 * Math.cos(this.stride));
      return on.lerp(off, k);
    };
    return { hip: [s.hip[0] - k * 0.055, s.hip[1]], lean: s.lean + k * 0.1, feet: [foot(1), foot(-1)], hands: [hand(1), hand(-1)], speed };
  }
}

type Hop = { from: THREE.Vector3; t: number };
type Item = {
  toy: RideToy; ride: Ride; grow: number; v: number; lean: number; pitch: number; lift: number; rate: number; speed: number; work: number;
  x: number; z: number; yaw: number;
  /** What a change of riders moved it by, eased out at once. */
  slip: { x: number; z: number; yaw: number }; hops: Map<string, Hop>; lit: boolean; aloft: boolean;
};

/** Every ride in the room, and whoever is on them. */
export class Rides {
  readonly root = new THREE.Group();
  private items = new Map<string, Item>();
  private first = true;

  private sync(rides: ReadonlyMap<string, Ride>, gone: (at: THREE.Vector3) => void) {
    for (const [id, item] of this.items) {
      if (rides.has(id)) continue;
      if (item.toy.root.visible) gone(item.toy.root.position);
      this.root.remove(item.toy.root);
      this.items.delete(id);
    }
    for (const ride of rides.values()) {
      const item = this.items.get(ride.id);
      if (!item) {
        const toy = new RideToy(ride.kind);
        this.root.add(toy.root);
        this.items.set(ride.id, { toy, ride, grow: this.first ? 1 : 0.3, v: 0, lean: 0, pitch: 0, lift: 0, rate: 0, speed: 0, work: 0, x: NaN, z: 0, yaw: ride.yaw, slip: { x: 0, z: 0, yaw: 0 }, hops: new Map(), lit: false, aloft: false });
      }
    }
    this.first = false;
  }

  /**
   * `who` says where a rider is, and `was` where they were last drawn. Riders are put on their saddles here, and sit
   * in the ride's own frame from then on: they tip and lean with it.
   */
  update(dt: number, rides: ReadonlyMap<string, Ride>, who: (id: string) => Anchor | null, was: ReadonlyMap<string, THREE.Vector3>, world: CollisionWorld, gone: (at: THREE.Vector3) => void = () => {}) {
    this.sync(rides, gone);
    for (const item of this.items.values()) {
      const ride = rides.get(item.ride.id)!;
      const { toy } = item;
      const m = toy.model;
      const driver = ride.riders[0] ? who(ride.riders[0]) : null;
      const at = driver ?? ride;
      if (Number.isNaN(item.x)) Object.assign(item, { x: at.x, z: at.z, yaw: at.yaw });
      if (ride.riders[0] !== item.ride.riders[0]) {
        item.slip = { x: item.x - at.x, z: item.z - at.z, yaw: wrap(item.yaw - at.yaw) };
        if (Math.hypot(item.slip.x, item.slip.z) > 5) item.slip = { x: 0, z: 0, yaw: 0 };
      }
      item.ride = ride;
      const ease = Math.exp(-dt / 0.08);
      item.slip.x *= ease;
      item.slip.z *= ease;
      item.slip.yaw *= ease;
      const yaw = at.yaw + item.slip.yaw;
      item.x = at.x + item.slip.x;
      item.z = at.z + item.slip.z;
      const here = world.hasAt(item.x, item.z) && (!ride.riders[0] || Boolean(driver?.shown));
      toy.root.visible = here;
      item.lit = here && Boolean(driver);
      const turned = dt > 0 ? wrap(yaw - item.yaw) / dt : 0;
      item.yaw = yaw;
      if (!here) continue;

      const speed = driver?.speed ?? 0;
      const aloft = (item.aloft = (driver?.falling ?? 0) > 0);
      const gain = dt > 0 ? (speed - item.speed) / dt : 0;
      item.speed = damp(item.speed, speed, 0.05, dt);
      item.rate = damp(item.rate, clamp(turned, -5, 5), 0.07, dt);
      toy.roll = (toy.roll + (item.speed * dt) / m.radius) % (Math.PI * 2);
      // Nobody pedals while it slows down by itself.
      item.work = damp(item.work, speed > 0.4 && gain > -0.9 && !aloft ? 1 : 0, 0.12, dt);
      toy.phase += item.work * (2.2 + item.speed * 0.62) * dt;
      toy.kick = damp(toy.kick, driver && !aloft && speed > 0.3 && gain > 1.2 ? 1 : 0, gain > 1.2 ? 0.05 : 0.22, dt);
      toy.stride += (5 + item.speed * 0.5) * dt;
      toy.steer = damp(toy.steer, driver ? clamp(Math.atan2(item.rate * (m.front - m.rear), Math.max(1.6, item.speed)), -0.55, 0.55) : 0.28, 0.07, dt);
      const still = calm() ? 0.4 : 1;
      item.lean = damp(item.lean, driver ? clamp(Math.atan((item.speed * item.rate) / 20), -0.36, 0.36) * still : 0.1, 0.1, dt);

      // Both wheels stay on the ground, whatever the ground does between them.
      const [sx, cx] = [Math.sin(yaw), Math.cos(yaw)];
      const ground = world.height(item.x, item.z);
      const under = (z: number) => {
        const [px, pz] = [item.x + sx * z, item.z + cx * z];
        const h = world.hasAt(px, pz) ? world.height(px, pz) : ground;
        // Off the edge of a wall is not a slope.
        return Math.abs(h - ground) > 0.75 ? ground : h;
      };
      const [hf, hr] = [under(m.front), under(m.rear)];
      const settle = aloft ? 0.15 : 0.05;
      item.pitch = damp(item.pitch, aloft ? 0.12 : -Math.atan2(hf - hr, m.front - m.rear), settle, dt);
      item.lift = damp(item.lift, aloft ? 0 : Math.max(0, (hf + hr) / 2 - ground), settle, dt);
      item.v += ((1 - item.grow) * 320 - item.v * 17) * dt;
      item.grow = Math.max(0.1, item.grow + item.v * dt);
      const y = driver ? driver.y : ground;
      toy.root.position.set(item.x, y + item.lift, item.z);
      toy.root.rotation.set(item.pitch, yaw, -item.lean);
      toy.root.scale.set((2 - item.grow) ** 0.5, item.grow, (2 - item.grow) ** 0.5);
      toy.show(!driver);

      for (const id of item.hops.keys()) if (!ride.riders.includes(id)) item.hops.delete(id);
      ride.riders.forEach((id, seat) => {
        const a = id ? who(id) : null;
        if (!id || !a) return;
        let hop = item.hops.get(id);
        if (!hop) {
          const from = (was.get(id) ?? toy.root.position).clone().sub(toy.root.position);
          item.hops.set(id, (hop = { from: from.length() > 6 ? from.set(0, 0, 0) : from, t: 0 }));
        }
        hop.t += dt;
        const k = smoothstep(hop.t, 0, HOP);
        const { root } = a.doll;
        root.visible = true;
        root.position.copy(toy.root.position).addScaledVector(hop.from, 1 - k);
        root.position.y += Math.sin(Math.PI * k) * 0.28 * still * Math.min(1, hop.from.length());
        root.quaternion.copy(toy.root.quaternion);
        a.doll.perch = toy.perch(seat, item.speed);
      });
    }
  }

  /** Everybody exactly where the picture has them, the same on every screen. */
  pose(rides: ReadonlyMap<string, Ride>, who: (id: string) => Anchor | null, world: CollisionWorld) {
    for (const item of this.items.values()) {
      const { toy } = item;
      Object.assign(item, { rate: 0, lean: 0, work: 0, grow: 1, v: 0, speed: 0 });
      Object.assign(item.slip, { x: 0, z: 0, yaw: 0 });
      Object.assign(toy, { kick: 0, phase: 0.9, roll: 0, steer: 0 });
      for (const hop of item.hops.values()) hop.t = HOP;
    }
    // Long enough for the slope under the wheels to be taken up, without moving anything on.
    this.update(0, rides, who, new Map(), world);
    for (const item of this.items.values()) for (const hop of item.hops.values()) hop.t = HOP;
    this.update(1e-4, rides, who, new Map(), world);
  }

  /** Everything that is moving with somebody on it, for the ear. */
  rolling() {
    return [...this.items.values()].filter((i) => i.lit && i.speed > 0.3).map(({ ride, x, z, speed, aloft }) => ({ ride, x, z, speed, aloft }));
  }
  lights(): Glow[] {
    return [...this.items.values()].filter((i) => i.lit).map(({ toy, x, z, yaw }) => {
      const [, y, ahead] = toy.model.lamp;
      return { x: x + Math.sin(yaw) * (ahead + 0.9), y: toy.root.position.y + y, z: z + Math.cos(yaw) * (ahead + 0.9), reach: 7, tint: [2.3, 1.75, 0.95] as const };
    });
  }
  dispose() {
    this.items.clear();
    this.root.removeFromParent();
  }
}

let pictures: string[] | null = null;
/** Each of them for the picker, in the order they are offered. */
export function ridePortraits(gl: THREE.WebGLRenderer): string[] {
  return (pictures ??= portray(gl, RIDE_KINDS.map((kind) => {
    const toy = new RideToy(kind);
    toy.steer = 0.25;
    toy.show(false);
    toy.root.rotation.y = 0.95;
    toy.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(toy.root);
    const center = box.getCenter(new THREE.Vector3());
    return { object: toy.root, center, d: kind === "tandem" ? 7.7 : kind === "bike" ? 5.1 : 4, up: 0.2, out: 0.98 };
  })));
}

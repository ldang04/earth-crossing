import * as THREE from "three";
import type { CollisionWorld, PlayerInfo } from "@somewhere/shared";
import { Doll } from "../doll/Doll.ts";
import { Arrival } from "./Effects.ts";

/** How far behind the room's clock friends are drawn, so there is always a next position to move toward. */
const DELAY = 150;
type Sample = { t: number; x: number; z: number; yaw: number; speed: number; y: number; vy: number };

/** A friend's doll, moved smoothly between the positions the room reports. */
export class Remote {
  readonly doll: Doll;
  readonly head = new THREE.Vector3();
  x: number;
  z: number;
  yaw: number;
  y = 0;
  loaded = false;
  /** Metres per second along the ground, and downward, as they are drawn. */
  speed = 0;
  falling = 0;
  arrival: Arrival | null = null;
  /** The way they are drawn facing. */
  shown: number;
  /** The height `y` was last eased toward. */
  private yTo = 0;
  private samples: Sample[] = [];
  private look: string;

  constructor(readonly id: string, info: PlayerInfo) {
    this.doll = new Doll(info.avatar);
    this.look = JSON.stringify(info.avatar);
    this.x = info.x;
    this.z = info.z;
    this.yaw = this.shown = info.yaw;
    this.doll.root.visible = false;
  }
  wear(info: PlayerInfo) {
    const look = JSON.stringify(info.avatar);
    if (look !== this.look) this.doll.setSpec(info.avatar);
    this.look = look;
  }
  jump(x: number, z: number, yaw: number) {
    this.samples = [];
    Object.assign(this, { x, z, yaw });
    this.loaded = false;
  }
  push(t: number, x: number, z: number, yaw: number, speed: number, y: number, vy: number) {
    this.samples.push({ t, x, z, yaw, speed, y, vy });
    if (this.samples.length > 40) this.samples.shift();
  }

  update(dt: number, now: number, world: CollisionWorld) {
    const at = now - DELAY;
    while (this.samples.length > 2 && this.samples[1].t <= at) this.samples.shift();
    const [a, b] = this.samples;
    let speed = 0;
    /** Where the room has them in the air. Null while they stand on something. */
    let air: number | null = null;
    let falling = 0;
    if (a && b && at > a.t) {
      const k = Math.min(1.25, (at - a.t) / Math.max(1, b.t - a.t));
      const far = Math.hypot(b.x - a.x, b.z - a.z) > 8;
      this.x = far ? b.x : a.x + (b.x - a.x) * k;
      this.z = far ? b.z : a.z + (b.z - a.z) * k;
      this.yaw = a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * Math.min(1, k);
      speed = a.speed + (b.speed - a.speed) * Math.min(1, k);
      falling = -(a.vy + (b.vy - a.vy) * Math.min(1, k));
      if (a.vy !== 0 || b.vy !== 0) air = a.y + (b.y - a.y) * k;
    } else if (a) {
      this.x = a.x;
      this.z = a.z;
      this.yaw = a.yaw;
      falling = -a.vy;
      if (a.vy !== 0) air = a.y;
    }
    let { x, z } = this;
    if (this.arrival) {
      this.arrival.t += dt;
      x -= Math.sin(this.yaw) * this.arrival.back;
      z -= Math.cos(this.yaw) * this.arrival.back;
      speed = Math.max(speed, this.arrival.speed);
    }
    const here = world.hasAt(x, z);
    if (here) {
      const ground = world.height(x, z);
      const to = air === null ? ground : Math.max(ground, air);
      if (air !== null) this.y += to - this.yTo;
      this.yTo = to;
      this.y = this.loaded ? this.y + (to - this.y) * (1 - Math.exp(-dt / 0.06)) : to;
    }
    this.loaded = here;
    this.doll.root.visible = here && (!this.arrival || this.arrival.visible);
    this.doll.root.position.set(x, this.y, z);
    this.shown += Math.atan2(Math.sin(this.yaw - this.shown), Math.cos(this.yaw - this.shown)) * (1 - Math.exp(-dt / 0.03));
    this.doll.root.rotation.set(0, this.shown, 0);
    this.doll.falling = falling;
    this.speed = speed;
    this.falling = falling;
    if (here) this.doll.update(dt, speed, this.shown);
    // The name makes room for whatever is over their head.
    this.head.set(x, this.y + 1.95 + this.doll.crown, z);
    if (this.arrival?.done) this.arrival = null;
  }
}

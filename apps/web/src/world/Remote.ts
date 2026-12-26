import * as THREE from "three";
import type { CollisionWorld, PlayerInfo } from "@somewhere/shared";
import { Doll } from "../doll/Doll.ts";
import { Arrival } from "./Effects.ts";

/** How far behind the room's clock friends are drawn, so there is always a next position to move toward. */
const DELAY = 150;
type Sample = { t: number; x: number; z: number; yaw: number; speed: number };

/** A friend's doll, moved smoothly between the positions the room reports. */
export class Remote {
  readonly doll: Doll;
  readonly head = new THREE.Vector3();
  x: number;
  z: number;
  yaw: number;
  y = 0;
  loaded = false;
  arrival: Arrival | null = null;
  /** Where to look while standing still, such as a camera. */
  face: number | null = null;
  private shown: number;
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
  push(t: number, x: number, z: number, yaw: number, speed: number) {
    this.samples.push({ t, x, z, yaw, speed });
    if (this.samples.length > 40) this.samples.shift();
  }

  update(dt: number, now: number, world: CollisionWorld) {
    const at = now - DELAY;
    while (this.samples.length > 2 && this.samples[1].t <= at) this.samples.shift();
    const [a, b] = this.samples;
    let speed = 0;
    if (a && b && at > a.t) {
      const k = Math.min(1.25, (at - a.t) / Math.max(1, b.t - a.t));
      const far = Math.hypot(b.x - a.x, b.z - a.z) > 8;
      this.x = far ? b.x : a.x + (b.x - a.x) * k;
      this.z = far ? b.z : a.z + (b.z - a.z) * k;
      this.yaw = a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * Math.min(1, k);
      speed = a.speed + (b.speed - a.speed) * Math.min(1, k);
    } else if (a) {
      this.x = a.x;
      this.z = a.z;
      this.yaw = a.yaw;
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
      this.y = this.loaded ? this.y + (ground - this.y) * (1 - Math.exp(-dt / 0.06)) : ground;
    }
    this.loaded = here;
    this.doll.root.visible = here && (!this.arrival || this.arrival.visible);
    this.doll.root.position.set(x, this.y, z);
    const want = this.face !== null && speed < 0.05 ? this.face : this.yaw;
    this.shown += Math.atan2(Math.sin(want - this.shown), Math.cos(want - this.shown)) * (1 - Math.exp(-dt / (want === this.yaw && this.face === null ? 0.03 : 0.12)));
    this.doll.root.rotation.y = this.shown;
    if (here) this.doll.update(dt, speed, this.shown);
    this.head.set(x, this.y + 1.95, z);
    if (this.arrival?.done) this.arrival = null;
  }
}

import type { BuildingCollider, CollisionWorld } from "@somewhere/shared";
import { insideOrNear } from "./footprint.ts";

/** The lens keeps this far from walls, a little less than the walker does, so walking along one never pulls it in. */
const WALL = 0.3;
/** And this far above the ground. */
export const GROUND = 0.5;
const STEP = 0.25;

/** How high something still hides the view: walls plus the roof on them, but a garden wall has no roof. */
const roofOf = (b: BuildingCollider) => b.top + (b.height < 3.2 ? 0.15 : b.height < 16 ? 1.9 : 0.9);

/** The furthest free point before `max`. The last stride is halved until it is exact, so a slow walk gives a smooth answer. */
function reach(max: number, stopped: (d: number) => boolean): number {
  for (let d = 0; ; d = Math.min(max, d + STEP)) {
    if (stopped(d)) {
      let lo = Math.max(0, d - STEP);
      let hi = d;
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2;
        if (stopped(mid)) hi = mid;
        else lo = mid;
      }
      return lo;
    }
    if (d >= max) return max;
  }
}

/** A straight line back from the walker, and everything it could run into. */
export class Sightline {
  private near: BuildingCollider[];
  constructor(private world: CollisionWorld, private from: { x: number; y: number; z: number }, private dir: { x: number; y: number; z: number }, max: number) {
    this.near = world.buildingsNear(from.x + (dir.x * max) / 2, from.z + (dir.z * max) / 2, max / 2 + 1);
  }

  /** Whether the lens would be inside a building there. */
  walled(d: number): boolean {
    const x = this.from.x + this.dir.x * d;
    const y = this.from.y + this.dir.y * d;
    const z = this.from.z + this.dir.z * d;
    for (const b of this.near) {
      if (x < b.minX - WALL || x > b.maxX + WALL || z < b.minZ - WALL || z > b.maxZ + WALL || y > roofOf(b)) continue;
      if (insideOrNear(x, z, b.ring, WALL)) return true;
    }
    return false;
  }

  /** Whether the line has gone up through a roof over the walk. */
  private lidded(d: number): boolean {
    const lid = this.world.coverAt(this.from.x + this.dir.x * d, this.from.z + this.dir.z * d);
    return lid !== null && this.from.y < lid && this.from.y + this.dir.y * d > lid - 0.2;
  }

  /** How far back the walker can be seen from with nothing in between. */
  clear(max: number): number {
    return reach(max, (d) => this.walled(d) || this.lidded(d));
  }

  /** Looking over the roofs, things in between are cut away. Only the lens itself has to be out in the open. */
  open(max: number): number {
    let d = max;
    while (d > 0 && this.walled(d)) d -= STEP;
    if (d <= 0) return 0;
    return d === max ? max : d + reach(STEP, (more) => this.walled(d + more));
  }

  /** The next place out in the open from `d` outward, for going round to the far side of a house rather than through it. */
  past(d: number, max: number): number {
    while (d < max && this.walled(d)) d += STEP;
    return Math.min(d, max);
  }

  /** How far back before the line dips into the ground. Ground that has not loaded stops nothing. */
  aboveGround(max: number): number {
    return reach(max, (d) => {
      const x = this.from.x + this.dir.x * d;
      const z = this.from.z + this.dir.z * d;
      return this.world.hasAt(x, z) && this.from.y + this.dir.y * d < this.world.height(x, z) + GROUND;
    });
  }
}

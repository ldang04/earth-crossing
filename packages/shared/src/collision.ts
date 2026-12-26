import type { BuildingCollider, Ring, WaterCollider } from "./types.ts";

export function pointInRing(x: number, z: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const zi = ring[i + 1];
    const zj = ring[j + 1];
    if ((zi > z) !== (zj > z) && x < ((ring[j] - ring[i]) * (z - zi)) / (zj - zi + 1e-12) + ring[i]) {
      inside = !inside;
    }
  }
  return inside;
}

export function closestOnRing(x: number, z: number, ring: Ring): { x: number; z: number; d2: number } {
  let best = Infinity;
  let bx = 0;
  let bz = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ax = ring[j];
    const az = ring[j + 1];
    const dx = ring[i] - ax;
    const dz = ring[i + 1] - az;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 1e-9 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + dx * t;
    const qz = az + dz * t;
    const d2 = (x - qx) * (x - qx) + (z - qz) * (z - qz);
    if (d2 < best) {
      best = d2;
      bx = qx;
      bz = qz;
    }
  }
  return { x: bx, z: bz, d2: best };
}

export function circleHitsCollider(x: number, z: number, radius: number, collider: BuildingCollider): boolean {
  if (x + radius < collider.minX || x - radius > collider.maxX || z + radius < collider.minZ || z - radius > collider.maxZ) {
    return false;
  }
  if (pointInRing(x, z, collider.ring)) return true;
  return closestOnRing(x, z, collider.ring).d2 < radius * radius;
}

export function resolveCircle(
  x: number,
  z: number,
  radius: number,
  colliders: BuildingCollider[],
): { x: number; z: number; hit: boolean } {
  let px = x;
  let pz = z;
  let hit = false;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const collider of colliders) {
      if (!circleHitsCollider(px, pz, radius, collider)) continue;
      const closest = closestOnRing(px, pz, collider.ring);
      const d = Math.sqrt(closest.d2) || 1e-6;
      const inside = pointInRing(px, pz, collider.ring);
      if (inside) {
        const nx = (closest.x - px) / d;
        const nz = (closest.z - pz) / d;
        px += nx * (d + radius);
        pz += nz * (d + radius);
      } else if (d < radius) {
        const nx = (px - closest.x) / d;
        const nz = (pz - closest.z) / d;
        px += nx * (radius - d);
        pz += nz * (radius - d);
      } else {
        continue;
      }
      hit = true;
      moved = true;
    }
    if (!moved) break;
  }
  return { x: px, z: pz, hit };
}

export function pointInWater(x: number, z: number, waters: WaterCollider[]): boolean {
  for (const water of waters) {
    if (x < water.minX || x > water.maxX || z < water.minZ || z > water.maxZ) continue;
    if (water.rings.length === 0) continue;
    if (!pointInRing(x, z, water.rings[0])) continue;
    let inHole = false;
    for (let i = 1; i < water.rings.length; i++) {
      if (pointInRing(x, z, water.rings[i])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

export function ringBounds(ring: Ring) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    minX = Math.min(minX, ring[i]);
    maxX = Math.max(maxX, ring[i]);
    minZ = Math.min(minZ, ring[i + 1]);
    maxZ = Math.max(maxZ, ring[i + 1]);
  }
  return { minX, maxX, minZ, maxZ };
}

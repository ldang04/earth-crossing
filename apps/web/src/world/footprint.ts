/** True inside a footprint or within `near` metres of its edge. */
export function insideOrNear(x: number, z: number, ring: Float32Array, near = 0.4): boolean {
  let odd = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i];
    const zi = ring[i + 1];
    const xj = ring[j];
    const zj = ring[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) odd = !odd;
    const l2 = (xj - xi) ** 2 + (zj - zi) ** 2;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - xi) * (xj - xi) + (z - zi) * (zj - zi)) / l2)) : 0;
    if ((x - xi - (xj - xi) * t) ** 2 + (z - zi - (zj - zi) * t) ** 2 < near * near) return true;
  }
  return odd;
}

import * as THREE from "three";

export type Sdf = (x: number, y: number, z: number) => number;

export const ellipsoid = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Sdf => (x, y, z) => {
  const px = (x - cx) / rx;
  const py = (y - cy) / ry;
  const pz = (z - cz) / rz;
  const k0 = Math.sqrt(px * px + py * py + pz * pz);
  const k1 = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2 + (pz / rz) ** 2);
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};
export const sphere = (cx: number, cy: number, cz: number, r: number): Sdf => (x, y, z) => Math.hypot(x - cx, y - cy, z - cz) - r;

/** Capsule whose radius changes from a to b. */
export const taper = (a: number[], b: number[], ra: number, rb: number): Sdf => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const l2 = dx * dx + dy * dy + dz * dz || 1e-9;
  return (x, y, z) => {
    let t = ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - (ra + (rb - ra) * t);
  };
};
export const roundBox = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, r: number): Sdf => (x, y, z) => {
  const qx = Math.abs(x - cx) - hx + r;
  const qy = Math.abs(y - cy) - hy + r;
  const qz = Math.abs(z - cz) - hz + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
};
export const torusY = (cx: number, cy: number, cz: number, R: number, r: number, sz = 1): Sdf => (x, y, z) =>
  Math.hypot(Math.hypot(x - cx, (z - cz) / sz) - R, y - cy) - r;

/** Smooth union. Small k keeps a crease between clumps, large k melts them together. */
export const blend = (k: number, ...parts: Sdf[]): Sdf => (x, y, z) => {
  let d = parts[0](x, y, z);
  for (let i = 1; i < parts.length; i++) {
    const e = parts[i](x, y, z);
    const h = Math.max(k - Math.abs(d - e), 0) / k;
    d = Math.min(d, e) - h * h * k * 0.25;
  }
  return d;
};
export const carve = (k: number, a: Sdf, b: Sdf): Sdf => (x, y, z) => {
  const d = a(x, y, z);
  const e = -b(x, y, z);
  const h = Math.max(k - Math.abs(d - e), 0) / k;
  return Math.max(d, e) + h * h * k * 0.25;
};
export const mirror = (a: Sdf): Sdf => (x, y, z) => a(Math.abs(x), y, z);

/** Naive surface nets: smooth, even quads from a distance field, with gradient normals and baked creases. */
export function sculpt(f: Sdf, min: number[], max: number[], cell: number): THREE.BufferGeometry {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const val = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) val[at(i, j, k)] = f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);

  const vert = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) if (val[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))] < 0) mask |= 1 << c;
        if (mask === 0 || mask === 255) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (let a = 0; a < 8; a++) {
          for (const bit of [1, 2, 4]) {
            if (a & bit) continue;
            const b = a | bit;
            if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
            const va = val[at(i + (a & 1), j + ((a >> 1) & 1), k + (a >> 2))];
            const vb = val[at(i + (b & 1), j + ((b >> 1) & 1), k + (b >> 2))];
            const t = va / (va - vb);
            sx += (a & 1) + (bit === 1 ? t : 0);
            sy += ((a >> 1) & 1) + (bit === 2 ? t : 0);
            sz += (a >> 2) + (bit === 4 ? t : 0);
            n++;
          }
        }
        vert[at(i, j, k)] = pos.length / 3;
        pos.push(min[0] + (i + sx / n) * cell, min[1] + (j + sy / n) * cell, min[2] + (k + sz / n) * cell);
      }
    }
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const s = val[at(i, j, k)] < 0;
        if (s !== val[at(i + 1, j, k)] < 0) quad(vert[at(i, j - 1, k - 1)], vert[at(i, j, k - 1)], vert[at(i, j, k)], vert[at(i, j - 1, k)], !s);
        if (s !== val[at(i, j + 1, k)] < 0) quad(vert[at(i - 1, j, k - 1)], vert[at(i - 1, j, k)], vert[at(i, j, k)], vert[at(i, j, k - 1)], !s);
        if (s !== val[at(i, j, k + 1)] < 0) quad(vert[at(i - 1, j - 1, k)], vert[at(i, j - 1, k)], vert[at(i, j, k)], vert[at(i - 1, j, k)], !s);
      }
    }
  }
  const nor = new Float32Array(pos.length);
  const shade = new Float32Array(pos.length);
  const e = cell * 0.5;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i];
    const y = pos[i + 1];
    const z = pos[i + 2];
    const gx = f(x + e, y, z) - f(x - e, y, z);
    const gy = f(x, y + e, z) - f(x, y - e, z);
    const gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    nor[i] = gx / l;
    nor[i + 1] = gy / l;
    nor[i + 2] = gz / l;
    const open = f(x + (gx / l) * 0.028, y + (gy / l) * 0.028, z + (gz / l) * 0.028) / 0.028;
    shade[i] = shade[i + 1] = shade[i + 2] = 0.5 + 0.5 * Math.max(0, Math.min(1, open));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(shade, 3));
  g.setIndex(idx);
  return g;
}

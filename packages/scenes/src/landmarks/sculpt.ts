// A small modelling clay. Figures are described as soft primitives melted into each other, then skinned with a
// surface net. Everything is plain arithmetic on fixed input, so every browser gets the same statue.
type V = readonly [number, number, number];

type Common = {
  /** How softly this piece melts into what is already there, in metres. */
  k?: number;
  color: string;
  /** Carve instead of add. */
  cut?: boolean;
  /** Pleats: waves pressed into the surface across a direction. */
  fold?: { amp: number; per: number; dir: V };
};
export type SculptOp = Common &
  (
    | { op: "limb"; a: V; b: V; ra: number; rb: number }
    | { op: "egg"; at: V; r: V; rot?: V }
    | { op: "block"; at: V; half: V; round: number; rot?: V; taper?: number }
  );

export type Skinned = { positions: Float32Array; normals: Float32Array; colors: string[]; colorOf: Uint8Array; shade: Float32Array; indices: Uint32Array };

type Ready = { f: (x: number, y: number, z: number) => number; lo: V; hi: V; k: number; cut: boolean; color: number };

const rad = Math.PI / 180;

function unturn(rot: V | undefined): (x: number, y: number, z: number) => [number, number, number] {
  if (!rot) return (x, y, z) => [x, y, z];
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rot[0] * rad), Math.sin(rot[0] * rad), Math.cos(rot[1] * rad), Math.sin(rot[1] * rad), Math.cos(rot[2] * rad), Math.sin(rot[2] * rad)];
  // Inverse of turning about x, then y, then z.
  return (x, y, z) => {
    const ax = cz * x + sz * y;
    const ay = -sz * x + cz * y;
    const bx = cy * ax - sy * z;
    const bz = sy * ax + cy * z;
    return [bx, cx * ay + sx * bz, -sx * ay + cx * bz];
  };
}

function prepare(op: SculptOp, color: number): Ready {
  const k = op.k ?? 0.05;
  const pad = (op.fold?.amp ?? 0) + k;
  let f: Ready["f"];
  let lo: V;
  let hi: V;
  if (op.op === "limb") {
    const { a, b, ra, rb } = op;
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1e-9;
    f = (x, y, z) => {
      const t = Math.max(0, Math.min(1, ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / l2));
      const px = x - a[0] - d[0] * t;
      const py = y - a[1] - d[1] * t;
      const pz = z - a[2] - d[2] * t;
      return Math.sqrt(px * px + py * py + pz * pz) - ra - (rb - ra) * t;
    };
    const r = Math.max(ra, rb) + pad;
    lo = [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r];
    hi = [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r];
  } else {
    const back = unturn(op.rot);
    const [cx, cy, cz] = op.at;
    if (op.op === "egg") {
      const [rx, ry, rz] = op.r;
      f = (x, y, z) => {
        const [px, py, pz] = back(x - cx, y - cy, z - cz);
        const k0 = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2 + (pz / rz) ** 2);
        const k1 = Math.sqrt((px / (rx * rx)) ** 2 + (py / (ry * ry)) ** 2 + (pz / (rz * rz)) ** 2);
        return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
      };
    } else {
      const [hx, hy, hz] = op.half;
      const { round, taper = 0 } = op;
      f = (x, y, z) => {
        const [px, py, pz] = back(x - cx, y - cy, z - cz);
        // Narrower toward the top when tapered.
        const s = 1 - (taper * (py + hy)) / (2 * hy);
        const qx = Math.abs(px) - hx * s + round;
        const qy = Math.abs(py) - hy + round;
        const qz = Math.abs(pz) - hz * s + round;
        const ox = Math.max(qx, 0);
        const oy = Math.max(qy, 0);
        const oz = Math.max(qz, 0);
        return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - round;
      };
    }
    const h = op.op === "egg" ? op.r : op.half;
    const reach = op.rot ? Math.sqrt(h[0] ** 2 + h[1] ** 2 + h[2] ** 2) : 0;
    const r = [reach || h[0], reach || h[1], reach || h[2]].map((v) => v + pad);
    lo = [cx - r[0], cy - r[1], cz - r[2]];
    hi = [cx + r[0], cy + r[1], cz + r[2]];
  }
  if (op.fold) {
    const { amp, per, dir } = op.fold;
    const plain = f;
    f = (x, y, z) => plain(x, y, z) + amp * Math.sin(((x * dir[0] + y * dir[1] + z * dir[2]) / per) * Math.PI * 2);
  }
  return { f, lo, hi, k, cut: op.cut ?? false, color };
}

const melt = (a: number, b: number, k: number) => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

const FAR = 1e3;

export function skin(ops: SculptOp[], cell: number): Skinned {
  const colors: string[] = [];
  const list = ops.map((op) => {
    let c = colors.indexOf(op.color);
    if (c < 0) c = colors.push(op.color) - 1;
    return prepare(op, c);
  });
  const add = list.filter((o) => !o.cut);
  const lo = [0, 1, 2].map((i) => Math.min(...add.map((o) => o.lo[i])) - cell * 2);
  const hi = [0, 1, 2].map((i) => Math.max(...add.map((o) => o.hi[i])) + cell * 2);
  const [nx, ny, nz] = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / cell) + 1);
  const field = new Float32Array(nx * ny * nz).fill(FAR);
  const at = (ix: number, iy: number, iz: number) => (iz * ny + iy) * nx + ix;

  for (const o of list) {
    const margin = cell * 2.5;
    const from = [0, 1, 2].map((i) => Math.max(0, Math.floor((o.lo[i] - margin - lo[i]) / cell)));
    const to = [0, 1, 2].map((i) => Math.min([nx, ny, nz][i] - 1, Math.ceil((o.hi[i] + margin - lo[i]) / cell)));
    for (let iz = from[2]; iz <= to[2]; iz++) {
      for (let iy = from[1]; iy <= to[1]; iy++) {
        for (let ix = from[0]; ix <= to[0]; ix++) {
          const i = at(ix, iy, iz);
          const d = o.f(lo[0] + ix * cell, lo[1] + iy * cell, lo[2] + iz * cell);
          field[i] = o.cut ? -melt(-field[i], d, o.k) : melt(field[i], d, o.k);
        }
      }
    }
  }
  /** The whole solid at any point, for normals and for how buried a spot is. */
  const solid = (x: number, y: number, z: number) => {
    let d = FAR;
    for (const o of list) {
      if (x < o.lo[0] - 0.6 || x > o.hi[0] + 0.6 || y < o.lo[1] - 0.6 || y > o.hi[1] + 0.6 || z < o.lo[2] - 0.6 || z > o.hi[2] + 0.6) continue;
      const v = o.f(x, y, z);
      d = o.cut ? -melt(-d, v, o.k) : melt(d, v, o.k);
    }
    return d;
  };

  const slot = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float64Array(8);
  for (let iz = 0; iz + 1 < nz; iz++) {
    for (let iy = 0; iy + 1 < ny; iy++) {
      for (let ix = 0; ix + 1 < nx; ix++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          v[c] = field[at(ix + corner[c][0], iy + corner[c][1], iz + corner[c][2])];
          if (v[c] < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let [sx, sy, sz, n] = [0, 0, 0, 0];
        for (const [a, b] of edges) {
          if (v[a] < 0 === v[b] < 0) continue;
          const t = v[a] / (v[a] - v[b]);
          sx += corner[a][0] + (corner[b][0] - corner[a][0]) * t;
          sy += corner[a][1] + (corner[b][1] - corner[a][1]) * t;
          sz += corner[a][2] + (corner[b][2] - corner[a][2]) * t;
          n++;
        }
        slot[at(ix, iy, iz)] = pos.length / 3;
        pos.push(lo[0] + (ix + sx / n) * cell, lo[1] + (iy + sy / n) * cell, lo[2] + (iz + sz / n) * cell);
      }
    }
  }
  const idx: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let iz = 1; iz + 1 < nz; iz++) {
    for (let iy = 1; iy + 1 < ny; iy++) {
      for (let ix = 1; ix + 1 < nx; ix++) {
        const here = field[at(ix, iy, iz)] < 0;
        if (here !== field[at(ix + 1, iy, iz)] < 0) quad(slot[at(ix, iy - 1, iz - 1)], slot[at(ix, iy, iz - 1)], slot[at(ix, iy, iz)], slot[at(ix, iy - 1, iz)], !here);
        if (here !== field[at(ix, iy + 1, iz)] < 0) quad(slot[at(ix - 1, iy, iz - 1)], slot[at(ix - 1, iy, iz)], slot[at(ix, iy, iz)], slot[at(ix, iy, iz - 1)], !here);
        if (here !== field[at(ix, iy, iz + 1)] < 0) quad(slot[at(ix - 1, iy - 1, iz)], slot[at(ix, iy - 1, iz)], slot[at(ix, iy, iz)], slot[at(ix - 1, iy, iz)], !here);
      }
    }
  }

  const count = pos.length / 3;
  const normals = new Float32Array(count * 3);
  const shade = new Float32Array(count);
  const colorOf = new Uint8Array(count);
  const e = cell * 0.6;
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const gx = solid(x + e, y, z) - solid(x - e, y, z);
    const gy = solid(x, y + e, z) - solid(x, y - e, z);
    const gz = solid(x, y, z + e) - solid(x, y, z - e);
    const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
    normals[i * 3] = gx / l;
    normals[i * 3 + 1] = gy / l;
    normals[i * 3 + 2] = gz / l;
    // Hollows between folds and under brows gather shadow: how much open air is there straight out from the skin?
    let air = 0;
    for (const reach of [2.5, 6]) {
      const h = cell * reach;
      air += Math.max(0, Math.min(1, solid(x + (gx / l) * h, y + (gy / l) * h, z + (gz / l) * h) / h)) * 0.5;
    }
    shade[i] = 0.42 + 0.58 * air;
    let best = FAR;
    for (const o of list) {
      const d = Math.abs(o.f(x, y, z)) + (o.cut ? cell : 0);
      if (d < best) {
        best = d;
        colorOf[i] = o.color;
      }
    }
  }
  return { positions: new Float32Array(pos), normals, colors, colorOf, shade, indices: new Uint32Array(idx) };
}

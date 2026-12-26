import * as THREE from "three";
import { Rng } from "@somewhere/shared";

type Opt = {
  x?: number; y?: number; z?: number;
  rx?: number; ry?: number; rz?: number;
  color?: string;
  /** How strongly the per-instance colour multiplies this part. */
  tint?: number;
  sway?: number;
  gloss?: number;
};

/** Original props, modelled from soft-edged primitives. Every part keeps smooth, rounded shading. */
export class Kit {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private fx: number[] = [];
  private idx: number[] = [];
  private m = new THREE.Matrix4();
  private nm = new THREE.Matrix3();

  private push(positions: ArrayLike<number>, normals: ArrayLike<number>, indices: ArrayLike<number>, o: Opt, shadeAt?: (i: number) => number) {
    const base = this.pos.length / 3;
    this.m.compose(new THREE.Vector3(o.x ?? 0, o.y ?? 0, o.z ?? 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, "YXZ")), new THREE.Vector3(1, 1, 1));
    this.nm.getNormalMatrix(this.m);
    const c = new THREE.Color(o.color ?? "#ffffff");
    const v = new THREE.Vector3();
    for (let i = 0; i < positions.length; i += 3) {
      v.set(positions[i], positions[i + 1], positions[i + 2]).applyMatrix4(this.m);
      this.pos.push(v.x, v.y, v.z);
      v.set(normals[i], normals[i + 1], normals[i + 2]).applyMatrix3(this.nm).normalize();
      this.nor.push(v.x, v.y, v.z);
      const k = shadeAt ? shadeAt(i / 3) : 1;
      this.col.push(c.r * k, c.g * k, c.b * k);
      this.fx.push(o.tint ?? 0, o.sway ?? 0, o.gloss ?? 0);
    }
    for (let i = 0; i < indices.length; i++) this.idx.push(indices[i] + base);
    return this;
  }

  geo(g: THREE.BufferGeometry, o: Opt = {}) {
    const n = g.getAttribute("position").count;
    const index = g.index ? g.index.array : Array.from({ length: n }, (_, i) => i);
    this.push(g.getAttribute("position").array, g.getAttribute("normal").array, index, o);
    g.dispose();
    return this;
  }

  /** Bevelled box: 44 triangles whose edges shade as if rounded. Origin at the centre. */
  box(w: number, h: number, d: number, o: Opt & { r?: number } = {}) {
    const r = Math.min(o.r ?? 0.04, w * 0.45, h * 0.45, d * 0.45);
    const half = [w / 2, h / 2, d / 2];
    const p: number[] = [];
    const n: number[] = [];
    const id = (axis: number, sign: number, a: number, b: number) => (axis * 2 + (sign > 0 ? 1 : 0)) * 4 + (a > 0 ? 1 : 0) + (b > 0 ? 2 : 0);
    for (let axis = 0; axis < 3; axis++) {
      for (const sign of [-1, 1]) {
        for (const b of [-1, 1]) {
          for (const a of [-1, 1]) {
            const q = [0, 0, 0];
            q[axis] = sign * half[axis];
            q[(axis + 1) % 3] = a * (half[(axis + 1) % 3] - r);
            q[(axis + 2) % 3] = b * (half[(axis + 2) % 3] - r);
            p.push(...q);
            const nn = [0, 0, 0];
            nn[axis] = sign;
            n.push(...nn);
          }
        }
      }
    }
    const idx: number[] = [];
    const tri = (a: number, b: number, c: number) => {
      const v = (i: number) => new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      const cross = v(b).sub(v(a)).cross(v(c).sub(v(a)));
      if (cross.dot(v(a).add(v(b)).add(v(c))) < 0) idx.push(a, c, b);
      else idx.push(a, b, c);
    };
    for (let axis = 0; axis < 3; axis++) {
      for (const s of [-1, 1]) {
        tri(id(axis, s, -1, -1), id(axis, s, 1, -1), id(axis, s, 1, 1));
        tri(id(axis, s, -1, -1), id(axis, s, 1, 1), id(axis, s, -1, 1));
      }
      // Edge between +-axis and +-next, running along the third axis.
      const next = (axis + 1) % 3;
      for (const s of [-1, 1]) {
        for (const t of [-1, 1]) {
          const a0 = id(axis, s, t, -1);
          const a1 = id(axis, s, t, 1);
          const b0 = id(next, t, -1, s);
          const b1 = id(next, t, 1, s);
          tri(a0, a1, b1);
          tri(a0, b1, b0);
        }
      }
    }
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) tri(id(0, x, y, z), id(1, y, z, x), id(2, z, x, y));
    return this.push(p, n, idx, o);
  }

  cyl(r0: number, r1: number, h: number, o: Opt = {}, seg = 10) {
    return this.geo(new THREE.CylinderGeometry(r0, r1, h, seg, 1), o);
  }
  ball(rx: number, ry: number, rz: number, o: Opt = {}, detail = 10) {
    const g = new THREE.SphereGeometry(1, detail, Math.max(5, Math.round(detail * 0.65)));
    g.scale(rx, ry, rz);
    g.computeVertexNormals();
    return this.geo(g, o);
  }
  lathe(points: Array<[number, number]>, o: Opt = {}, seg = 12) {
    return this.geo(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg), o);
  }
  torus(r: number, t: number, o: Opt = {}, seg = 16) {
    return this.geo(new THREE.TorusGeometry(r, t, 6, seg), o);
  }
  tube(pts: Array<[number, number, number]>, r: number, o: Opt = {}, sides = 6, taper = 1) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const seg = Math.max(2, pts.length * 2);
    const g = new THREE.TubeGeometry(curve, seg, r, sides);
    if (taper !== 1) {
      const a = g.getAttribute("position");
      for (let i = 0; i <= seg; i++) {
        const c = curve.getPointAt(i / seg);
        const k = 1 + (taper - 1) * (i / seg);
        for (let j = 0; j <= sides; j++) {
          const at = i * (sides + 1) + j;
          a.setXYZ(at, c.x + (a.getX(at) - c.x) * k, c.y + (a.getY(at) - c.y) * k, c.z + (a.getZ(at) - c.z) * k);
        }
      }
    }
    return this.geo(g, o);
  }

  /**
   * Chunky leaves over soft blobs. Normals follow the blob, so a crown lights like one sculpted form
   * while its silhouette stays leafy.
   */
  leaves(blobs: Array<[number, number, number, number, number?]>, count: number, size: number, seed: number, o: Opt & { core?: string; flowers?: number; flowerColor?: string } = {}) {
    const rng = new Rng(seed);
    const lowest = Math.min(...blobs.map((b) => b[1] - b[3]));
    const highest = Math.max(...blobs.map((b) => b[1] + b[3]));
    for (const [x, y, z, r, sy] of blobs) this.ball(r * 0.86, r * (sy ?? 0.85) * 0.86, r * 0.86, { x, y, z, color: o.core ?? "#7E8F5E", tint: o.tint ?? 1, sway: (o.sway ?? 1) * 0.8 }, 9);
    const area = blobs.reduce((s, b) => s + b[3] * b[3], 0);
    for (const [bx, by, bz, r, sy = 0.85] of blobs) {
      const n = Math.round((count * r * r) / area);
      for (let i = 0; i < n; i++) {
        const u = 1 - (2 * (i + 0.5)) / n;
        const a = i * 2.39996 + rng.range(-0.3, 0.3);
        const s = Math.sqrt(1 - u * u);
        const d = new THREE.Vector3(Math.cos(a) * s, u, Math.sin(a) * s);
        const c = new THREE.Vector3(bx + d.x * r, by + d.y * r * sy, bz + d.z * r).addScaledVector(d, rng.range(-0.06, 0.07) * r);
        if (blobs.some((b) => (b[0] !== bx || b[1] !== by) && Math.hypot(c.x - b[0], (c.y - b[1]) / (b[4] ?? 0.85), c.z - b[2]) < b[3] * 0.8)) continue;
        const flower = o.flowers !== undefined && rng.chance(o.flowers);
        const up = new THREE.Vector3(rng.range(-0.5, 0.5), rng.range(-0.9, 0.3), rng.range(-0.5, 0.5)).cross(d).normalize();
        const side = new THREE.Vector3().crossVectors(up, d).normalize();
        const L = size * rng.range(0.75, 1.25) * (flower ? 0.85 : 1);
        const W = L * (flower ? 1 : 0.86);
        const h = (c.y - lowest) / (highest - lowest);
        const k = (0.74 + h * 0.34) * rng.range(0.84, 1.16);
        // A plump six-sided leaf, cupped outward. Reads as a soft round tuft from the walking lens.
        const pts: number[] = [];
        const ns: number[] = [];
        for (const [u1, w1] of [[-0.5, 0], [-0.2, 0.46], [0.22, 0.42], [0.56, 0], [0.22, -0.42], [-0.2, -0.46], [0, 0]]) {
          const q = c.clone().addScaledVector(up, L * u1).addScaledVector(side, W * w1).addScaledVector(d, u1 === 0 && w1 === 0 ? L * 0.2 : 0);
          const nn = d.clone().addScaledVector(side, w1 * 0.8).addScaledVector(up, u1 * 0.5).normalize();
          pts.push(q.x, q.y, q.z);
          ns.push(nn.x, nn.y, nn.z);
        }
        this.push(pts, ns, [0, 1, 6, 1, 2, 6, 2, 3, 6, 3, 4, 6, 4, 5, 6, 5, 0, 6], { ...o, color: flower ? o.flowerColor ?? "#ffffff" : o.color ?? "#ffffff", tint: flower ? (o.flowerColor ? 0 : 1) : o.tint ?? 1, sway: o.sway ?? 1 }, (vi) => k * (vi === 6 ? 0.92 : vi === 3 ? 1.1 : 1));
      }
    }
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("aFx", new THREE.Float32BufferAttribute(this.fx, 3));
    g.setIndex(this.idx);
    return g;
  }
}

const BARK = "#8A6647";
const TERRACOTTA = "#C4754E";
const SOIL = "#5B4330";
const STEEL = "#6A6460";
const IRON = "#4B4643";
const CREAM = "#F1E6D2";
const GLASS = "#2C4650";

type Prop = { geometry: () => THREE.BufferGeometry; far: number; foliage?: boolean; low?: () => THREE.BufferGeometry; speck?: () => THREE.BufferGeometry; shadow?: boolean };

const blobTree = (blobs: Array<[number, number, number, number, number?]>, trunk: number, r: number) => () => {
  const k = new Kit().cyl(r * 0.7, r, trunk, { y: trunk / 2, color: BARK }, 5);
  for (const [x, y, z, b, sy] of blobs) k.ball(b, b * (sy ?? 0.85), b, { x, y, z, color: "#C9D0B4", tint: 1 }, 7);
  return k.build();
};

/** A tree a few pixels tall: one crown on a stick. */
const speckTree = (rx: number, ry: number, y: number, r: number) => () =>
  new Kit().cyl(r, r, y, { y: y / 2, color: BARK }, 3).ball(rx, ry, rx, { y, color: "#C9D0B4", tint: 1 }, 5).build();

const BROAD: Array<[number, number, number, number, number?]> = [[0, 3.75, 0, 1.25], [1.15, 3.2, 0.3, 0.95], [-1.1, 3.3, 0.25, 0.98], [0.2, 3.15, 1.1, 0.9], [-0.15, 3.25, -1.12, 0.94], [0.45, 4.45, -0.2, 0.8]];
const ROUND: Array<[number, number, number, number, number?]> = [[0, 2.95, 0, 1.28, 0.95], [0.5, 3.6, 0.2, 0.8], [-0.55, 3.4, -0.25, 0.82], [0.1, 2.6, 0.75, 0.75]];
const CYPRESS: Array<[number, number, number, number, number?]> = [[0, 1.6, 0, 0.62, 1.6], [0, 3, 0, 0.56, 1.8], [0, 4.3, 0, 0.36, 2.2]];

function broadGeometry(blobs: typeof BROAD, trunk: number, count: number, core: string, flowers?: number) {
  const k = new Kit();
  k.tube([[0, -0.1, 0], [0.07, trunk * 0.35, 0.03], [-0.05, trunk * 0.7, 0], [0, trunk, 0]], 0.2, { color: BARK }, 8, 0.62);
  k.cyl(0.2, 0.32, 0.26, { y: 0.08, color: BARK }, 8);
  for (const [x, y, z] of blobs.slice(1, 5)) k.tube([[0, trunk * 0.72, 0], [x * 0.4, trunk * 0.95, z * 0.4], [x * 0.85, y - 0.1, z * 0.85]], 0.095, { color: BARK }, 5, 0.5);
  k.leaves(blobs, count, 0.4, 7, { core, flowers });
  return k.build();
}

function conifer(low: boolean) {
  const k = new Kit().cyl(0.1, 0.19, 1.1, { y: 0.45, color: "#7A5840" }, 6);
  const layers = low ? 3 : 6;
  for (let i = 0; i < layers; i++) {
    const t = i / layers;
    const r = 1.42 * (1 - t) + 0.24;
    const y = 0.72 + t * 4.3;
    const h = low ? 2.1 : 1.35;
    const seg = low ? 7 : 18;
    const pos: number[] = [0, y + h, 0];
    const nor: number[] = [0, 1, 0];
    const idx: number[] = [];
    const rng = new Rng(100 + i);
    // Two rings: a plump shoulder, then a drooping scalloped hem.
    for (let ringI = 0; ringI < 2; ringI++) {
      for (let s = 0; s < seg; s++) {
        const a = (s / seg) * Math.PI * 2 + i * 0.5;
        const lobe = low ? 1 : s % 2 ? 1.12 : 0.84;
        const rr = ringI === 0 ? r * 0.56 : r * lobe * rng.range(0.95, 1.05);
        const yy = ringI === 0 ? y + h * 0.5 : y + (low ? 0 : s % 2 ? -0.1 : 0.12);
        pos.push(Math.cos(a) * rr, yy, Math.sin(a) * rr);
        nor.push(Math.cos(a) * 0.8, 0.6, Math.sin(a) * 0.8);
      }
    }
    for (let s = 0; s < seg; s++) {
      const n = (s + 1) % seg;
      idx.push(0, 1 + n, 1 + s, 1 + s, 1 + n, 1 + seg + s, 1 + n, 1 + seg + n, 1 + seg + s);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    k.geo(g, { color: new THREE.Color().setScalar(0.62 + t * 0.5).getStyle(), tint: 1, sway: 0.25 + t * 0.6 });
  }
  return k.build();
}

function palm(low: boolean, speck = false) {
  const k = new Kit();
  k.tube([[0, -0.1, 0], [0.16, 1.4, 0.02], [0.4, 3, 0.08], [0.52, 4.5, 0.1]], 0.17, { color: "#A5845F" }, speck ? 3 : low ? 5 : 8, 0.72);
  if (!low) for (let i = 1; i < 9; i++) k.torus(0.155 - i * 0.004, 0.022, { x: 0.05 + i * 0.053, y: i * 0.5, z: i * 0.011, rx: Math.PI / 2, color: "#8C6D4C" }, 10);
  const fronds = speck ? 5 : low ? 7 : 11;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + (f % 2) * 0.2;
    const lift = f % 2 ? 0.75 : 0.35;
    const steps = speck ? 2 : low ? 4 : 8;
    const pos: number[] = [];
    const nor: number[] = [];
    const idx: number[] = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const out = t * 2.05;
      const y = lift * Math.sin(t * 2.2) * 1.1 - t * t * 1.5;
      const w = 0.42 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI) * (s % 2 && !low ? 1.2 : 0.82) + 0.02;
      const cx = Math.cos(a) * out;
      const cz = Math.sin(a) * out;
      for (const side of [-1, 0, 1]) {
        pos.push(cx - Math.sin(a) * w * side, y - Math.abs(side) * w * 0.38, cz + Math.cos(a) * w * side);
        nor.push(Math.cos(a) * t * 0.6 - Math.sin(a) * side * 0.4, 0.85, Math.sin(a) * t * 0.6 + Math.cos(a) * side * 0.4);
      }
      if (s < steps) for (const o of [0, 1]) idx.push(s * 3 + o, s * 3 + o + 1, s * 3 + o + 3, s * 3 + o + 1, s * 3 + o + 4, s * 3 + o + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    k.geo(g, { x: 0.52, y: 4.5, z: 0.1, color: f % 2 ? "#E4E8CC" : "#C2CCA8", tint: 1, sway: 1.6 });
  }
  if (!low) for (const [x, z] of [[0.15, 0.05], [-0.1, 0.14], [-0.04, -0.14]]) k.ball(0.12, 0.13, 0.12, { x: 0.52 + x, y: 4.32, z: 0.1 + z, color: "#8A6B3E" }, 8);
  return k.build();
}

function chair(k: Kit, x: number, z: number, ry: number) {
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  const at = (lx: number, lz: number) => ({ x: x + c * lx + s * lz, z: z - s * lx + c * lz });
  k.box(0.4, 0.05, 0.4, { ...at(0, 0), y: 0.4, ry, tint: 1 });
  k.box(0.4, 0.36, 0.05, { ...at(0, -0.19), y: 0.66, ry, tint: 1, r: 0.025 });
  for (const [lx, lz] of [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]]) k.cyl(0.02, 0.024, 0.4, { ...at(lx, lz), y: 0.2, tint: 1 }, 6);
}

const potPlant = () =>
  new Kit()
    .lathe([[0, 0], [0.17, 0], [0.2, 0.06], [0.25, 0.3], [0.29, 0.32], [0.29, 0.39], [0.24, 0.39], [0.23, 0.34], [0, 0.34]], { color: TERRACOTTA }, 14)
    .cyl(0.23, 0.23, 0.02, { y: 0.345, color: SOIL }, 12)
    .leaves([[0, 0.68, 0, 0.3, 0.95], [0.12, 0.88, 0.04, 0.2, 1]], 60, 0.25, 21, { sway: 0.5, core: "#8A9A66" })
    .build();

export const PROPS: Record<string, Prop> = {
  tree_broad: { far: 95, foliage: true, geometry: () => broadGeometry(BROAD, 2.7, 560, "#8FA066"), low: blobTree(BROAD.slice(0, 5), 2.6, 0.2), speck: speckTree(1.95, 1.35, 3.45, 0.2) },
  tree_round: { far: 95, foliage: true, geometry: () => broadGeometry(ROUND, 2, 430, "#8FA066"), low: blobTree(ROUND, 2, 0.18), speck: speckTree(1.45, 1.4, 3, 0.18) },
  tree_blossom: { far: 95, foliage: true, geometry: () => broadGeometry(BROAD, 2.4, 560, "#C9A9A9"), low: blobTree(BROAD.slice(0, 5), 2.4, 0.2), speck: speckTree(1.95, 1.35, 3.45, 0.2) },
  tree_cypress: { far: 95, foliage: true, geometry: () => { const k = new Kit().cyl(0.09, 0.13, 0.9, { y: 0.4, color: BARK }, 6); return k.leaves(CYPRESS, 300, 0.34, 9, { core: "#8FA066", sway: 0.6 }).build(); }, low: blobTree(CYPRESS, 0.9, 0.1), speck: speckTree(0.6, 2.5, 2.6, 0.1) },
  tree_conifer: { far: 110, foliage: true, geometry: () => conifer(false), low: () => conifer(true), speck: () => new Kit().cyl(0.06, 1.5, 5.6, { y: 3.4, color: "#B4B4B4", tint: 1 }, 6).cyl(0.15, 0.15, 0.8, { y: 0.4, color: "#7A5840" }, 3).build() },
  tree_palm: { far: 95, foliage: true, geometry: () => palm(false), low: () => palm(true), speck: () => palm(true, true) },
  shrub: { far: 70, foliage: true, geometry: () => new Kit().leaves([[0, 0.36, 0, 0.46, 0.8], [0.34, 0.28, 0.1, 0.32, 0.85], [-0.3, 0.3, -0.12, 0.34, 0.85]], 130, 0.27, 31, { sway: 0.4, core: "#87986A" }).build() },
  grass: { far: 42, foliage: true, shadow: false, geometry: () => {
    const k = new Kit();
    const rng = new Rng(5);
    for (let i = 0; i < 15; i++) {
      const a = rng.range(0, 6.28);
      const r = rng.range(0, 0.26);
      const h = rng.range(0.2, 0.42);
      const g = new THREE.BufferGeometry();
      const w = 0.05;
      g.setAttribute("position", new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, 0.02, h, h * 0.4], 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0.1, 0, 1, 0.1, 0, 1, 0.1], 3));
      g.setIndex([0, 1, 2]);
      k.geo(g, { x: Math.cos(a) * r, z: Math.sin(a) * r, ry: a, tint: 1, sway: 0.5 });
    }
    return k.build();
  } },
  flowers: { far: 44, foliage: true, shadow: false, geometry: () => {
    const k = new Kit();
    const rng = new Rng(12);
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4;
      const r = 0.12 + 0.3 * Math.sqrt(i / 6);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = rng.range(0.16, 0.32);
      k.cyl(0.012, 0.014, y, { x, z, y: y / 2, color: "#7FA04A", sway: 0.3 }, 4);
      k.ball(0.085, 0.03, 0.085, { x, z, y, tint: 1, sway: 0.4 }, 6).ball(0.034, 0.03, 0.034, { x, z, y: y + 0.022, color: "#EBB23E", sway: 0.4 }, 5);
    }
    return k.build();
  } },
  flowerBed: { far: 60, foliage: true, geometry: () => {
    const k = new Kit();
    k.leaves([[0, 0.05, 0, 0.62, 0.22]], 60, 0.24, 41, { color: "#7FA04A", core: "#5F7A3E", tint: 0, sway: 0.2 });
    const rng = new Rng(8);
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4;
      const r = 0.58 * Math.sqrt((i + 0.5) / 16);
      const y = 0.26 + rng.range(-0.04, 0.1);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      for (let p = 0; p < 5; p++) k.ball(0.045, 0.02, 0.06, { x: x + Math.cos(p * 1.257) * 0.055, z: z + Math.sin(p * 1.257) * 0.055, y, ry: -p * 1.257 + 1.57, tint: 1, sway: 0.3 }, 5);
      k.ball(0.035, 0.03, 0.035, { x, y: y + 0.015, z, color: "#F2C14E", sway: 0.3 }, 5);
    }
    return k.build();
  } },
  rock: { far: 70, geometry: () => new Kit().ball(0.42, 0.28, 0.34, { y: 0.12, color: "#A79C8C" }, 7).ball(0.24, 0.17, 0.22, { x: 0.36, y: 0.07, z: 0.14, color: "#B4A998" }, 7).build() },
  treeGrate: { far: 60, shadow: false, geometry: () => new Kit().box(1.15, 0.05, 1.15, { y: 0.015, color: "#C2B49E", r: 0.02 }).box(0.95, 0.04, 0.95, { y: 0.03, color: SOIL, r: 0.02 }).build() },
  potPlant: { far: 60, foliage: true, geometry: potPlant },
  planter: { far: 60, foliage: true, geometry: () => new Kit().box(1.1, 0.42, 0.44, { y: 0.21, color: "#B98B64", r: 0.05 }).box(1, 0.04, 0.34, { y: 0.42, color: SOIL }).leaves([[-0.3, 0.58, 0, 0.26], [0.05, 0.64, 0, 0.28], [0.36, 0.57, 0, 0.24]], 90, 0.22, 51, { sway: 0.4, flowers: 0.22, flowerColor: "#EE9DB2", core: "#87986A" }).build() },
  windowBox: { far: 50, foliage: true, geometry: () => new Kit().box(1, 0.2, 0.24, { y: -0.02, z: 0.15, color: "#A8714C", r: 0.03 }).leaves([[-0.3, 0.16, 0.16, 0.16], [0, 0.18, 0.17, 0.17], [0.3, 0.16, 0.16, 0.16]], 66, 0.14, 61, { color: "#7FA84A", tint: 0, sway: 0.2, flowers: 0.55, core: "#5F7A3E" }).build() },
  climber: { far: 70, foliage: true, geometry: () => {
    const k = new Kit();
    k.tube([[-1, -2, 0.08], [-1.08, -1, 0.12], [-0.9, 0, 0.14]], 0.05, { color: BARK }, 5);
    k.leaves([[-0.95, 0.05, 0.2, 0.4], [-0.35, 0.32, 0.26, 0.46], [0.3, 0.36, 0.26, 0.48], [0.95, 0.12, 0.2, 0.42], [-1.05, -0.65, 0.12, 0.26], [1.08, -0.5, 0.12, 0.24], [-1.08, -1.25, 0.1, 0.2]], 330, 0.2, 71, { color: "#83AE46", tint: 0, sway: 0.45, flowers: 0.66, core: "#5F7A3E" });
    return k.build();
  } },
  window: { far: 58, geometry: () => {
    const k = new Kit();
    k.box(1, 1, 0.05, { z: 0.02, color: GLASS, gloss: 1, r: 0.01 });
    for (const x of [-0.5, 0.5]) k.box(0.09, 1.09, 0.13, { x, z: 0.05, tint: 1, r: 0.03 });
    for (const y of [-0.5, 0.5]) k.box(1.09, 0.08, 0.13, { y, z: 0.05, tint: 1, r: 0.03 });
    k.box(0.045, 1, 0.08, { z: 0.045, tint: 1, r: 0.015 }).box(1, 0.04, 0.08, { y: 0.12, z: 0.045, tint: 1, r: 0.015 });
    return k.box(1.22, 0.075, 0.24, { y: -0.57, z: 0.1, color: CREAM, r: 0.025 }).build();
  } },
  shutters: { far: 58, geometry: () => {
    const k = new Kit();
    for (const s of [-1, 1]) {
      const x = s * 0.79;
      k.box(0.46, 1.06, 0.05, { x, z: 0.05, tint: 1, color: "#C9C9C9", r: 0.02 });
      for (const o of [-0.2, 0.2]) k.box(0.07, 1.08, 0.075, { x: x + o, z: 0.055, tint: 1, r: 0.02 });
      for (let i = 0; i < 7; i++) k.box(0.36, 0.085, 0.05, { x, y: -0.42 + i * 0.14, z: 0.085, rx: 0.5, tint: 1, r: 0.012 });
    }
    return k.build();
  } },
  door: { far: 70, geometry: () => {
    const k = new Kit();
    k.box(1.18, 1.06, 0.1, { y: 0.53, z: 0.02, color: CREAM, r: 0.03 });
    k.box(0.98, 0.98, 0.09, { y: 0.49, z: 0.06, tint: 1, r: 0.03 });
    for (const x of [-0.24, 0.24]) {
      k.box(0.36, 0.34, 0.05, { x, y: 0.24, z: 0.11, tint: 1, color: "#D8D8D8", r: 0.02 });
      k.box(0.36, 0.36, 0.04, { x, y: 0.7, z: 0.11, color: GLASS, gloss: 0.9, r: 0.02 });
    }
    return k.ball(0.04, 0.02, 0.04, { x: 0.05, y: 0.46, z: 0.15, color: "#E3B65A", gloss: 0.6 }, 6).build();
  } },
  stoop: { far: 60, geometry: () => new Kit().box(1, 0.14, 0.62, { y: 0.05, color: "#E0D3BE", tint: 0.4, r: 0.04 }).build() },
  doorHood: { far: 60, geometry: () => new Kit().box(1, 0.09, 0.72, { z: 0.34, rx: 0.36, tint: 1, r: 0.03 }).box(0.05, 0.34, 0.05, { x: -0.42, y: -0.18, z: 0.12, color: "#7A5A42" }).box(0.05, 0.34, 0.05, { x: 0.42, y: -0.18, z: 0.12, color: "#7A5A42" }).build() },
  shopfront: { far: 70, geometry: () => {
    const k = new Kit();
    k.box(1, 1, 0.06, { y: 0.5, z: 0.02, color: "#3A555C", gloss: 1, r: 0.01 });
    k.box(1.03, 0.24, 0.16, { y: 0.12, z: 0.06, tint: 1, r: 0.03 }).box(1.03, 0.06, 0.14, { y: 0.98, z: 0.06, tint: 1, r: 0.02 });
    for (const x of [-0.5, 0, 0.5]) k.box(0.045, 1, 0.13, { x, y: 0.5, z: 0.06, tint: 1, r: 0.015 });
    for (const [x, c] of [[-0.33, "#E3A24A"], [-0.18, "#D9694F"], [0.2, "#F0E0C0"], [0.36, "#7FA88F"]] as const) k.box(0.1, 0.12, 0.05, { x, y: 0.32, z: 0.05, color: c, r: 0.02 });
    return k.build();
  } },
  awning: { far: 80, geometry: () => {
    const k = new Kit();
    const stripes = 9;
    const w = 1 / stripes;
    for (let i = 0; i < stripes; i++) {
      const x = -0.5 + (i + 0.5) * w;
      const o: Opt = i % 2 ? { color: "#F6ECDA", tint: 0 } : { tint: 1 };
      const pos: number[] = [];
      const nor: number[] = [];
      const idx: number[] = [];
      const profile = [[0, 0.02], [0.34, -0.1], [0.7, -0.3], [0.96, -0.5], [1, -0.56], [1, -0.74]];
      profile.forEach(([z, y], j) => {
        for (const s of [-1, 1]) {
          const hem = j === profile.length - 1 ? 0.035 : 0;
          pos.push(x + (s * w) / 2, y + hem, z);
          nor.push(0, j < 4 ? 0.85 : 0.1, j < 4 ? 0.5 : 1);
        }
        if (j === profile.length - 1) {
          pos.push(x, y - 0.03, z);
          nor.push(0, 0, 1);
        }
        if (j) idx.push(j * 2 - 2, j * 2, j * 2 - 1, j * 2 - 1, j * 2, j * 2 + 1);
      });
      idx.push(10, 12, 11);
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
      g.setIndex(idx);
      k.geo(g, o);
    }
    return k.box(1.02, 0.09, 0.1, { y: 0.02, z: 0.04, color: CREAM, r: 0.03 }).build();
  }, foliage: true },
  signBoard: { far: 80, geometry: () => new Kit().box(1, 0.46, 0.1, { z: 0.08, tint: 1, r: 0.04 }).box(0.9, 0.34, 0.04, { z: 0.14, color: CREAM, r: 0.03 }).box(0.42, 0.07, 0.03, { x: 0.06, y: 0.04, z: 0.165, tint: 1, r: 0.03 }).box(0.26, 0.05, 0.03, { x: -0.02, y: -0.08, z: 0.165, tint: 1, r: 0.025 }).build() },
  balcony: { far: 75, geometry: () => {
    const k = new Kit().box(1, 0.14, 0.86, { z: 0.43, color: "#E6D8C0", tint: 0.35, r: 0.04 });
    k.box(1.02, 0.09, 0.1, { y: 0.92, z: 0.82, tint: 1, r: 0.035 });
    for (let i = 0; i < 9; i++) k.lathe([[0.02, 0], [0.034, 0.08], [0.017, 0.2], [0.036, 0.46], [0.018, 0.68], [0.03, 0.8]], { x: -0.46 + i * 0.115, y: 0.08, z: 0.82, tint: 1 }, 6);
    for (const x of [-0.48, 0.48]) {
      k.box(0.05, 0.09, 0.82, { x, y: 0.92, z: 0.42, tint: 1, r: 0.02 });
      for (let i = 0; i < 4; i++) k.cyl(0.013, 0.018, 0.84, { x, y: 0.5, z: 0.12 + i * 0.19, tint: 1 }, 5);
    }
    return k.build();
  } },
  acUnit: { far: 48, geometry: () => new Kit().box(0.72, 0.5, 0.3, { z: 0.2, color: "#E4E0D6", r: 0.05 }).cyl(0.18, 0.18, 0.03, { x: -0.1, z: 0.36, rx: Math.PI / 2, color: "#8E8C88" }, 14).cyl(0.05, 0.05, 0.05, { x: -0.1, z: 0.37, rx: Math.PI / 2, color: "#C9C5BC" }, 8).build() },
  chimney: { far: 160, geometry: () => new Kit().box(0.62, 1.5, 0.62, { y: 0.75, tint: 1, r: 0.05 }).box(0.78, 0.15, 0.78, { y: 1.5, color: "#E3D5BD", r: 0.05 }).cyl(0.12, 0.15, 0.3, { x: -0.14, y: 1.7, color: TERRACOTTA }, 9).cyl(0.12, 0.15, 0.24, { x: 0.15, y: 1.67, color: TERRACOTTA }, 9).build() },
  waterTank: { far: 180, geometry: () => {
    const k = new Kit();
    for (const [x, z] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]]) k.box(0.08, 0.6, 0.08, { x, y: 0.3, z, color: STEEL, r: 0.02 });
    k.box(1.1, 0.07, 1.1, { y: 0.6, color: STEEL, r: 0.02 });
    k.lathe([[0, 0.64], [0.56, 0.64], [0.6, 0.72], [0.6, 1.55], [0.54, 1.68], [0.2, 1.84], [0.2, 1.9], [0, 1.92]], { tint: 1, gloss: 0.25 }, 18);
    for (const y of [0.9, 1.15, 1.4]) k.torus(0.6, 0.022, { y, rx: Math.PI / 2, tint: 1 }, 20);
    return k.build();
  } },
  roofUnit: { far: 160, geometry: () => new Kit().box(1.5, 0.85, 1.05, { y: 0.48, color: "#CFCBC2", r: 0.06 }).cyl(0.36, 0.36, 0.08, { x: -0.3, y: 0.94, color: "#8F8C86" }, 14).box(0.4, 0.5, 0.06, { x: 0.46, y: 0.48, z: 0.53, color: "#A5A29B", r: 0.02 }).build() },
  lampPost: { far: 95, geometry: () => new Kit().lathe([[0.16, 0], [0.16, 0.08], [0.09, 0.2], [0.07, 0.5], [0.05, 0.6], [0.042, 3.2]], { color: "#4E6A62" }, 10).tube([[0, 3.15, 0], [0, 3.55, 0.12], [0, 3.62, 0.5]], 0.034, { color: "#4E6A62" }, 6).lathe([[0, 0.12], [0.1, 0.1], [0.26, -0.04], [0.25, -0.07]], { y: 3.56, z: 0.55, color: "#4E6A62" }, 14).ball(0.15, 0.11, 0.15, { y: 3.49, z: 0.55, color: "#FFF0C4", gloss: 0.5 }, 10).build() },
  lampLantern: { far: 95, geometry: () => new Kit().lathe([[0.18, 0], [0.18, 0.1], [0.11, 0.2], [0.08, 0.7], [0.055, 0.8], [0.045, 2.55], [0.08, 2.62], [0.05, 2.7]], { color: IRON }, 10).lathe([[0.1, 0], [0.17, 0.36], [0.17, 0.38]], { y: 2.72, color: "#FFE9B4", gloss: 0.5 }, 6).lathe([[0.22, 0], [0.15, 0.12], [0.03, 0.2], [0.035, 0.27], [0, 0.3]], { y: 3.09, color: IRON }, 6).build() },
  pole: { far: 110, geometry: () => {
    const k = new Kit().cyl(0.1, 0.16, 6.2, { y: 3.05, color: "#A39B90" }, 10);
    k.box(1.3, 0.1, 0.1, { y: 5.45, color: "#8A8177" }).box(0.8, 0.09, 0.09, { y: 4.95, color: "#8A8177" });
    for (const x of [-0.5, 0, 0.5]) k.lathe([[0.03, 0], [0.06, 0.05], [0.035, 0.09], [0.05, 0.13], [0, 0.16]], { x, y: 5.5, color: "#E9E1D2", gloss: 0.3 }, 8);
    return k.cyl(0.19, 0.19, 0.6, { x: 0.02, y: 4.35, z: 0.25, color: "#8F8B84" }, 12).box(0.3, 0.4, 0.16, { y: 1.5, z: 0.16, color: "#C9C1B2", r: 0.03 }).build();
  } },
  bench: { far: 70, geometry: () => {
    const k = new Kit();
    for (const z of [-0.14, 0, 0.14]) k.box(1.5, 0.05, 0.12, { y: 0.42, z, color: "#B9814F", r: 0.02 });
    for (const y of [0.62, 0.78]) k.box(1.5, 0.12, 0.05, { y, z: -0.23, rx: -0.14, color: "#B9814F", r: 0.02 });
    for (const x of [-0.6, 0.6]) k.box(0.06, 0.42, 0.38, { x, y: 0.2, color: IRON, r: 0.025 }).box(0.05, 0.5, 0.05, { x, y: 0.62, z: -0.25, color: IRON, r: 0.02 }).box(0.05, 0.05, 0.38, { x, y: 0.6, color: IRON, r: 0.02 });
    return k.build();
  } },
  bin: { far: 60, geometry: () => new Kit().lathe([[0, 0], [0.2, 0], [0.24, 0.06], [0.25, 0.66], [0.27, 0.7], [0.27, 0.76], [0.2, 0.86], [0, 0.9]], { color: "#5F7F6C" }, 14).build() },
  bollard: { far: 55, geometry: () => new Kit().lathe([[0.12, 0], [0.12, 0.05], [0.08, 0.1], [0.075, 0.66], [0.1, 0.7], [0.09, 0.8], [0, 0.86]], { color: IRON }, 10).build() },
  hydrant: { far: 60, geometry: () => new Kit().lathe([[0.17, 0], [0.17, 0.07], [0.12, 0.09], [0.12, 0.48], [0.16, 0.5], [0.15, 0.56], [0.09, 0.66], [0.03, 0.7], [0.03, 0.75], [0, 0.76]], { color: "#CF4A38" }, 12).cyl(0.06, 0.06, 0.4, { y: 0.37, rz: Math.PI / 2, color: "#CF4A38" }, 8).cyl(0.075, 0.075, 0.06, { y: 0.34, z: 0.14, rx: Math.PI / 2, color: "#E9DDC4" }, 8).build() },
  postbox: { far: 60, geometry: () => new Kit().cyl(0.09, 0.11, 0.5, { y: 0.25, color: IRON }, 8).box(0.44, 0.62, 0.38, { y: 0.8, color: "#CF4A38", r: 0.08 }).box(0.3, 0.04, 0.03, { y: 0.94, z: 0.19, color: "#5B2A22", r: 0.01 }).box(0.24, 0.16, 0.02, { y: 0.74, z: 0.195, color: CREAM, r: 0.01 }).build() },
  vending: { far: 70, geometry: () => {
    const k = new Kit().box(0.95, 1.8, 0.66, { y: 0.92, tint: 1, r: 0.06 }).box(0.78, 0.92, 0.04, { y: 1.28, z: 0.33, color: "#EAF2EE", gloss: 0.7, r: 0.02 });
    ["#D6483C", "#E9B23E", "#4F9A78", "#4E79C4", "#E7E0D0"].forEach((c, i) => { for (const y of [1.08, 1.38, 1.6]) k.cyl(0.045, 0.045, 0.16, { x: -0.28 + i * 0.14, y, z: 0.35, color: c }, 7); });
    return k.box(0.6, 0.18, 0.04, { y: 0.42, z: 0.33, color: "#3E3A38", r: 0.02 }).build();
  } },
  stoolSet: { far: 60, geometry: () => {
    const k = new Kit().box(0.62, 0.05, 0.62, { y: 0.44, color: "#C99A64", r: 0.025 });
    for (const [x, z] of [[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]]) k.cyl(0.022, 0.026, 0.44, { x, y: 0.22, z, color: "#A9794A" }, 6);
    k.cyl(0.05, 0.04, 0.1, { x: 0.12, y: 0.52, z: 0.08, color: "#EFE4D0" }, 8).cyl(0.04, 0.04, 0.14, { x: -0.12, y: 0.54, z: -0.06, color: "#C4574A" }, 8);
    chair(k, 0.72, 0.05, -Math.PI / 2);
    chair(k, -0.72, -0.05, Math.PI / 2);
    return k.lathe([[0.17, 0], [0.13, 0.26], [0.14, 0.28], [0, 0.29]], { x: 0.05, z: 0.74, color: "#CF4A38" }, 10).build();
  } },
  cafeSet: { far: 60, geometry: () => {
    const k = new Kit().cyl(0.38, 0.38, 0.04, { y: 0.7, color: "#EFE6D6" }, 18).cyl(0.03, 0.03, 0.68, { y: 0.35, color: IRON }, 8).cyl(0.2, 0.22, 0.03, { y: 0.02, color: IRON }, 12);
    k.cyl(0.05, 0.035, 0.07, { x: 0.12, y: 0.76, color: "#FFFFFF" }, 10).cyl(0.05, 0.035, 0.07, { x: -0.12, y: 0.76, z: 0.08, color: "#FFFFFF" }, 10);
    chair(k, 0.68, 0, -Math.PI / 2);
    chair(k, -0.68, 0, Math.PI / 2);
    return k.build();
  } },
  crates: { far: 60, geometry: () => {
    const k = new Kit();
    const goods = ["#E08A3A", "#D6483C", "#8DB04A", "#EBC04E"];
    [[-0.34, 0.16, 0.05], [0.34, 0.16, 0.05], [-0.3, 0.46, -0.12], [0.32, 0.46, -0.12]].forEach(([x, y, z], i) => {
      k.box(0.6, 0.26, 0.42, { x, y, z, rx: 0.14, color: "#C89A66", r: 0.025 });
      const rng = new Rng(i + 1);
      for (let j = 0; j < 10; j++) k.ball(0.07, 0.065, 0.07, { x: x + rng.range(-0.22, 0.22), y: y + 0.14, z: z + rng.range(-0.13, 0.13), color: goods[i] }, 6);
    });
    return k.build();
  } },
  scooter: { far: 75, geometry: () => {
    const k = new Kit();
    for (const z of [-0.52, 0.56]) k.torus(0.19, 0.065, { y: 0.25, z, ry: Math.PI / 2, color: "#35322F" }, 16).cyl(0.1, 0.1, 0.09, { y: 0.25, z, rz: Math.PI / 2, color: "#BDB7AC", gloss: 0.4 }, 10);
    k.ball(0.19, 0.25, 0.42, { y: 0.5, z: -0.38, tint: 1, gloss: 0.35 }, 12);
    k.box(0.3, 0.07, 0.5, { y: 0.32, z: 0.08, tint: 1, r: 0.03 });
    k.box(0.36, 0.56, 0.08, { y: 0.6, z: 0.37, rx: -0.28, tint: 1, gloss: 0.35, r: 0.035 });
    k.ball(0.11, 0.09, 0.19, { y: 0.44, z: 0.55, tint: 1, gloss: 0.35 }, 10);
    k.box(0.27, 0.11, 0.66, { y: 0.77, z: -0.34, color: "#4A3B33", r: 0.05 });
    k.tube([[0, 0.8, 0.44], [0, 1, 0.38]], 0.032, { color: "#BDB7AC" }).tube([[-0.31, 1.02, 0.31], [-0.12, 1.05, 0.38], [0.12, 1.05, 0.38], [0.31, 1.02, 0.31]], 0.024, { color: IRON }).ball(0.12, 0.1, 0.1, { y: 0.98, z: 0.43, tint: 1 }, 10).ball(0.075, 0.075, 0.04, { y: 0.98, z: 0.52, color: "#FFF3CF", gloss: 0.8 }, 10);
    for (const x of [-0.27, 0.27]) k.cyl(0.012, 0.012, 0.18, { x, y: 1.12, z: 0.35, color: IRON }, 5).ball(0.06, 0.045, 0.02, { x: x * 1.12, y: 1.22, z: 0.35, color: "#A9B6B8", gloss: 0.8 }, 8);
    return k.box(0.16, 0.05, 0.05, { y: 0.55, z: -0.8, color: "#C43A30", r: 0.02 }).build();
  } },
  bicycle: { far: 60, geometry: () => {
    const k = new Kit();
    for (const z of [-0.5, 0.5]) {
      k.torus(0.31, 0.024, { y: 0.33, z, ry: Math.PI / 2, color: "#3A3633" }, 22);
      for (let i = 0; i < 4; i++) k.cyl(0.005, 0.005, 0.6, { y: 0.33, z, rx: (i * Math.PI) / 4, color: "#C9C3B6" }, 4);
    }
    const tube = (a: [number, number, number], b: [number, number, number]) => k.tube([a, b], 0.022, { tint: 1 }, 6);
    tube([0, 0.33, -0.5], [0, 0.32, -0.04]);
    tube([0, 0.33, -0.5], [0, 0.72, -0.18]);
    tube([0, 0.32, -0.04], [0, 0.72, -0.18]);
    tube([0, 0.32, -0.04], [0, 0.7, 0.36]);
    tube([0, 0.68, -0.17], [0, 0.74, 0.34]);
    tube([0, 0.33, 0.5], [0, 0.9, 0.32]);
    return k.tube([[-0.25, 0.92, 0.2], [0, 0.96, 0.32], [0.25, 0.92, 0.2]], 0.018, { color: "#BDB7AC" }).box(0.13, 0.06, 0.26, { y: 0.8, z: -0.2, color: "#6B4A35", r: 0.03 }).box(0.32, 0.22, 0.24, { y: 0.8, z: 0.54, color: "#C6A06C", r: 0.04 }).build();
  } },
  car: { far: 100, geometry: () => {
    const k = new Kit();
    k.box(1.62, 0.56, 3.35, { y: 0.56, tint: 1, gloss: 0.4, r: 0.2 });
    k.box(1.42, 0.6, 1.85, { y: 1.02, z: -0.16, tint: 1, gloss: 0.4, r: 0.24 });
    k.box(1.2, 0.4, 1.9, { y: 1.04, z: -0.16, color: GLASS, gloss: 1, r: 0.1 }).box(1.46, 0.36, 1.45, { y: 1.04, z: -0.16, color: GLASS, gloss: 1, r: 0.1 });
    k.box(0.09, 0.44, 1.5, { x: 0, y: 1.04, z: -0.16, color: GLASS });
    k.box(1.47, 0.4, 0.1, { y: 1.02, z: -0.16, tint: 1, r: 0.03 });
    for (const x of [-0.72, 0.72]) for (const z of [-1.02, 1.06]) k.cyl(0.33, 0.33, 0.24, { x, y: 0.33, z, rz: Math.PI / 2, color: "#35322F" }, 16).cyl(0.18, 0.18, 0.26, { x, y: 0.33, z, rz: Math.PI / 2, color: "#D3CDC2", gloss: 0.4 }, 12);
    for (const x of [-0.52, 0.52]) k.ball(0.15, 0.13, 0.06, { x, y: 0.62, z: 1.66, color: "#FFF3CF", gloss: 0.8 }, 10).box(0.26, 0.12, 0.05, { x, y: 0.64, z: -1.67, color: "#C43A30", r: 0.03 });
    return k.box(1.5, 0.13, 0.12, { y: 0.37, z: 1.66, color: "#D3CDC2", r: 0.05 }).box(1.5, 0.13, 0.12, { y: 0.37, z: -1.66, color: "#D3CDC2", r: 0.05 }).build();
  } },
};

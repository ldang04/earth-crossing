import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Surface treatments, all drawn by one material so a decoration is a single draw. */
export const S = { plain: 0, gingham: 1, stripes: 2, frosting: 3, gloss: 4, wood: 5, paper: 6, berry: 7, glow: 8, stars: 9, wicker: 10 } as const;
export type Surface = (typeof S)[keyof typeof S];

export const RED = "#C93B30";
export const CREAM = "#FFF4E2";
export const WOOD = "#A56A3E";

export class Build {
  private parts: THREE.BufferGeometry[] = [];
  add(geometry: THREE.BufferGeometry, color: string, surface: Surface, place: { p?: [number, number, number]; r?: [number, number, number]; s?: [number, number, number] | number } = {}, sway: number | ((x: number, y: number, z: number) => number) = 0) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const n = g.getAttribute("position").count;
    const uv = g.getAttribute("uv");
    const s = place.s ?? 1;
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(...(place.p ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(place.r ?? [0, 0, 0]))),
      typeof s === "number" ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s),
    ));
    const c = new THREE.Color(color);
    const color3 = new Float32Array(n * 3);
    const fx = new Float32Array(n * 4);
    const pos = g.getAttribute("position");
    for (let i = 0; i < n; i++) {
      color3.set([c.r, c.g, c.b], i * 3);
      fx.set([uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0, surface, typeof sway === "number" ? sway : sway(pos.getX(i), pos.getY(i), pos.getZ(i))], i * 4);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", pos);
    out.setAttribute("normal", g.getAttribute("normal"));
    out.setAttribute("color", new THREE.BufferAttribute(color3, 3));
    out.setAttribute("aFx", new THREE.BufferAttribute(fx, 4));
    this.parts.push(out);
    return this;
  }
  done() {
    return mergeGeometries(this.parts);
  }
}

export const box = (w: number, h: number, d: number, r = 0.02) => {
  const shape = new THREE.Shape();
  const x = w / 2 - r;
  const y = h / 2 - r;
  shape.moveTo(-x, -y).lineTo(x, -y).lineTo(x, y).lineTo(-x, y).closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: d - r * 2, bevelSize: r, bevelThickness: r, bevelSegments: 2, curveSegments: 1 });
  g.translate(0, 0, -(d - r * 2) / 2);
  return g;
};
export const lathe = (points: Array<[number, number]>, seg = 40, from = 0, sweep = Math.PI * 2) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg, from, sweep);
type P3 = [number, number, number];
/** A round bar between two points. */
export const rod = (a: P3, b: P3, r0: number, r1 = r0, seg = 12) => {
  const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const dir = to.clone().sub(from);
  return new THREE.CylinderGeometry(r1, r0, dir.length(), seg)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()))
    .translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
};
export const rope = (points: P3[], r: number, seg = 28) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), seg, r, 7);
/** A flat outline given a soft-edged thickness. */
export const slab = (shape: THREE.Shape, depth: number, bevel: number, curve = 24) =>
  new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: curve }).translate(0, 0, -(depth - bevel * 2) / 2);

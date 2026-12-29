import * as THREE from "three";
import type { PropKind } from "@somewhere/shared";
import { Build, CREAM, RED, S, WOOD, box, lathe, rod, rope, slab } from "./propKit.ts";

const NAVY = "#2F3F6E";
const BRASS = "#D9A441";
const GOLD = "#FFC85A";
const BARK = "#7E5638";
const TAU = Math.PI * 2;
const ball = (r: number, seg = 20) => new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7));

/** Cloth laid over grass: thick, a little rumpled, thinning to nothing at the hem. `uv` is in metres for the pattern. */
function spread(g: THREE.BufferGeometry, inside: (x: number, z: number) => number, thick: number) {
  g.rotateX(-Math.PI / 2);
  const p = g.getAttribute("position");
  const uv = g.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)];
    uv.setXY(i, x, z);
    const rumple = Math.sin(x * 5.1 + z * 2.3) * Math.sin(z * 4.3 - x * 1.7) * 0.007;
    p.setY(i, 0.004 + (thick + rumple) * Math.min(1, inside(x, z) / 0.05) ** 0.5);
  }
  g.computeVertexNormals();
  return g;
}

// Picnic

function blanket() {
  const b = new Build();
  const half = 1.08;
  b.add(spread(new THREE.PlaneGeometry(half * 2, half * 2, 56, 56), (x, z) => Math.max(0, half - Math.max(Math.abs(x), Math.abs(z))), 0.032), CREAM, S.gingham);
  for (const s of [-1, 1]) for (let i = 0; i < 30; i++) b.add(box(0.024, 0.012, 0.085, 0.004), CREAM, S.plain, { p: [-half + 0.036 + i * 0.0725, 0.012, s * (half + 0.035)], r: [0, Math.sin(i * 7.3) * 0.22, 0] });
  // One corner of the cloth has a folded napkin and two apples keeping it down.
  for (const [x, z, color] of [[-0.8, -0.78, "#D8362C"], [-0.66, -0.86, "#8DB34A"]] as const) {
    b.add(lathe([[0, 0.012], [0.03, 0], [0.058, 0.03], [0.064, 0.066], [0.048, 0.1], [0.018, 0.106], [0, 0.092]], 22), color, S.gloss, { p: [x, 0.036, z] });
    b.add(rod([x, 0.13, z], [x + 0.01, 0.165, z], 0.005), BARK, S.plain);
  }
  return b.done();
}

function basket() {
  const b = new Build();
  const oval = { s: [1.3, 1, 0.92] as [number, number, number] };
  b.add(lathe([[0, 0], [0.19, 0], [0.205, 0.02], [0.24, 0.235], [0.225, 0.24], [0.2, 0.05], [0, 0.05]], 44), "#C68B4E", S.wicker, oval);
  for (const y of [0.018, 0.236]) b.add(new THREE.TorusGeometry(y > 0.1 ? 0.236 : 0.2, 0.016, 8, 44).rotateX(Math.PI / 2), "#B47839", S.wood, { p: [0, y, 0], ...oval });
  // Cloth spilling over the rim, and lunch standing in it.
  const N = 48;
  const cloth = new THREE.PlaneGeometry(0.74, 0.62, N, N).rotateX(-Math.PI / 2);
  const p = cloth.getAttribute("position");
  const uv = cloth.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)];
    uv.setXY(i, x * 1.6, z * 1.6);
    const r = Math.hypot(x / 1.3, z / 0.92);
    const a = Math.atan2(z, x);
    const over = Math.max(0, r - 0.25);
    const k = r > 0 ? (over > 0 ? 0.25 + over * 0.12 + Math.sin(a * 11) * 0.012 * Math.min(1, over / 0.06) : r) / r : 1;
    p.setXYZ(i, x * k, 0.262 - over * 0.95 + (over > 0 ? 0 : 0.012 * Math.sin(x * 21) * Math.sin(z * 24)), z * k);
  }
  cloth.computeVertexNormals();
  b.add(cloth, CREAM, S.gingham);
  b.add(new THREE.CapsuleGeometry(0.042, 0.36, 8, 18), "#D99A4E", S.paper, { p: [-0.12, 0.36, -0.03], r: [0.12, 0, 0.62] });
  for (let i = 0; i < 4; i++) b.add(box(0.012, 0.07, 0.016, 0.005), "#F3D7A2", S.plain, { p: [-0.045 - i * 0.052, 0.313 + i * 0.073, 0.014 - i * 0.004], r: [0.2, 0.3, -0.3] });
  b.add(lathe([[0, 0], [0.045, 0], [0.045, 0.17], [0.017, 0.235], [0.017, 0.29], [0, 0.29]], 22), "#4E7B57", S.gloss, { p: [0.13, 0.2, -0.05], r: [-0.12, 0, -0.2] });
  b.add(new THREE.CylinderGeometry(0.019, 0.019, 0.05, 14), RED, S.gloss, { p: [0.19, 0.49, -0.085], r: [-0.12, 0, -0.2] });
  b.add(new THREE.TorusGeometry(0.26, 0.017, 9, 40, Math.PI), "#B47839", S.wood, { p: [0, 0.23, 0.06], s: [1.14, 1.25, 1], r: [0.12, 0, 0] });
  b.add(ball(0.052), "#D8362C", S.gloss, { p: [0.05, 0.29, 0.1] });
  return b.done();
}

const RIND: Array<[r: number, color: string, depth: number]> = [[0.2, "#3F7D45", 0.05], [0.184, "#EEF3D2", 0.053], [0.168, "#E5463F", 0.056]];
/** A half-moon slice standing on its rind. */
function slice(b: Build, p: [number, number, number], r: [number, number, number], s = 1) {
  const place = (x: number, y: number, z: number): [number, number, number] => new THREE.Vector3(x * s, y * s, z * s).applyEuler(new THREE.Euler(...r)).add(new THREE.Vector3(...p)).toArray() as [number, number, number];
  for (const [radius, color, depth] of RIND) {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, radius, Math.PI, TAU, false);
    shape.closePath();
    b.add(slab(shape, depth, 0.004), color, S.plain, { p, r, s });
  }
  for (const side of [-1, 1]) for (const [x, y] of [[-0.09, -0.04], [-0.03, -0.045], [0.035, -0.04], [0.095, -0.045], [-0.06, -0.095], [0.0, -0.105], [0.062, -0.095]]) b.add(ball(0.0095, 8), "#3A241C", S.gloss, { p: place(x, y, side * 0.0285), r, s: [0.7 * s, 1.3 * s, 0.4 * s] });
}
function watermelon() {
  const b = new Build();
  b.add(new THREE.CylinderGeometry(0.31, 0.3, 0.028, 44), WOOD, S.wood, { p: [0, 0.016, 0] });
  // Half a melon lying back, cut face up and forward.
  const tilt: [number, number, number] = [0.95, -0.35, 0];
  const at: [number, number, number] = [-0.06, 0.18, -0.1];
  const local = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyEuler(new THREE.Euler(...tilt)).add(new THREE.Vector3(...at)).toArray() as [number, number, number];
  for (let i = 0; i < 16; i++) b.add(new THREE.SphereGeometry(0.19, 4, 16, (i / 16) * TAU, TAU / 16, Math.PI / 2, Math.PI / 2), i % 2 ? "#2F6B3B" : "#69A552", S.gloss, { p: at, r: tilt });
  b.add(new THREE.CylinderGeometry(0.19, 0.19, 0.006, 44), "#EEF3D2", S.plain, { p: local(0, 0.002, 0), r: tilt });
  b.add(new THREE.CylinderGeometry(0.168, 0.168, 0.012, 44), "#E5463F", S.plain, { p: local(0, 0.003, 0), r: tilt });
  for (let i = 0; i < 17; i++) {
    const [a, r] = i < 6 ? [(i / 6) * TAU, 0.062] : [(i / 11) * TAU, 0.122];
    b.add(ball(0.0095, 8), "#3A241C", S.gloss, { p: local(Math.cos(a) * r, 0.01, Math.sin(a) * r), s: [0.8, 0.5, 1.3], r: tilt });
  }
  slice(b, [0.13, 0.19, 0.08], [-0.24, 0.3, 0.04], 0.8);
  slice(b, [0.0, 0.17, 0.19], [-0.34, 0.12, -0.05], 0.7);
  return b.done();
}

function lemonSlice(b: Build, p: [number, number, number], r: [number, number, number], s = 1) {
  b.add(new THREE.CylinderGeometry(0.043, 0.043, 0.011, 24), "#F2C230", S.gloss, { p, r, s });
  b.add(new THREE.CylinderGeometry(0.036, 0.036, 0.0135, 24), "#FFF3B8", S.plain, { p, r, s });
  for (let i = 0; i < 6; i++) {
    const at = new THREE.Vector3(Math.cos((i / 6) * TAU) * 0.02 * s, 0, Math.sin((i / 6) * TAU) * 0.02 * s).applyEuler(new THREE.Euler(...r)).add(new THREE.Vector3(...p));
    b.add(ball(0.0115, 10), "#F6D34A", S.gloss, { p: at.toArray() as [number, number, number], r, s: [s, s * 0.72, s] });
  }
}
function lemonade() {
  const b = new Build();
  b.add(lathe([[0, 0.008], [0.235, 0.008], [0.25, 0.03], [0.24, 0.034], [0.225, 0.02], [0, 0.02]], 44), WOOD, S.wood);
  // Glass reads as a pale rim above the drink.
  b.add(lathe([[0, 0.02], [0.082, 0.02], [0.1, 0.05], [0.104, 0.13], [0.083, 0.235]], 36), "#FBD95B", S.gloss, { p: [-0.07, 0, -0.05] });
  b.add(lathe([[0, 0.236], [0.083, 0.236]], 36), "#FFE98F", S.gloss, { p: [-0.07, 0, -0.05] });
  b.add(lathe([[0.083, 0.232], [0.078, 0.265], [0.088, 0.315], [0.094, 0.316], [0.085, 0.265], [0.09, 0.232]], 36), "#EAF6F4", S.gloss, { p: [-0.07, 0, -0.05] });
  b.add(rope([[-0.155, 0.27, -0.05], [-0.235, 0.255, -0.05], [-0.24, 0.16, -0.05], [-0.168, 0.1, -0.05]], 0.0125), "#EAF6F4", S.gloss);
  lemonSlice(b, [-0.05, 0.25, 0.0], [0.5, 0.3, 0.2]);
  lemonSlice(b, [-0.1, 0.247, -0.08], [-0.3, 0.3, -0.35]);
  for (const [x, z, lean] of [[0.1, 0.04, 0.16], [0.03, 0.14, -0.14]] as const) {
    b.add(lathe([[0, 0.022], [0.035, 0.022], [0.044, 0.125], [0, 0.125]], 26), "#FBD95B", S.gloss, { p: [x, 0, z] });
    b.add(lathe([[0.044, 0.12], [0.048, 0.155], [0.051, 0.155], [0.047, 0.12]], 26), "#EAF6F4", S.gloss, { p: [x, 0, z] });
    b.add(new THREE.CylinderGeometry(0.0065, 0.0065, 0.2, 10), "#FFF8EE", S.stripes, { p: [x + lean * 0.09, 0.17, z], r: [0, 0, -lean] });
    lemonSlice(b, [x - Math.sign(lean) * 0.045, 0.15, z + 0.008], [Math.PI / 2, 0, 0], 0.85);
  }
  return b.done();
}

function parasol() {
  const b = new Build();
  b.add(lathe([[0, 0], [0.24, 0], [0.25, 0.03], [0.22, 0.08], [0.06, 0.1], [0.045, 0.2], [0, 0.2]], 32), "#EFE2CB", S.paper);
  b.add(new THREE.CylinderGeometry(0.024, 0.028, 2.5, 14), "#C08A58", S.wood, { p: [0, 1.3, 0] });
  const top = 2.56;
  const R = 1.22;
  // Eight panels, each drawn tight between its ribs, with a scalloped edge.
  for (let i = 0; i < 8; i++) {
    const color = i % 2 ? CREAM : RED;
    const panel = lathe(Array.from({ length: 12 }, (_, k) => { const t = k / 11; return [0.012 + t * R, top - t * t * 0.3 - t * 0.2] as [number, number]; }), 10, (i / 8) * TAU, TAU / 8);
    const p = panel.getAttribute("position");
    const half = TAU / 16;
    for (let k = 0; k < p.count; k++) {
      const [x, z] = [p.getX(k), p.getZ(k)];
      const r = Math.hypot(x, z);
      const a = Math.atan2(x, z);
      const from = (((a - (i / 8) * TAU) % TAU) + TAU) % TAU;
      const mid = 1 - Math.min(1, Math.abs(from - half) / half);
      p.setY(k, p.getY(k) - Math.sin((mid * Math.PI) / 2) * 0.05 * (r / R));
      const pull = 1 - 0.045 * Math.sin((mid * Math.PI) / 2) * (r / R);
      p.setXYZ(k, x * pull, p.getY(k), z * pull);
    }
    panel.computeVertexNormals();
    b.add(panel, color, S.plain);
    const a0 = (i / 8) * TAU;
    const [c0, c1] = [a0, a0 + TAU / 8].map((a) => new THREE.Vector3(Math.sin(a) * R * 1.01, top - 0.5, Math.cos(a) * R * 1.01));
    const frill = new THREE.PlaneGeometry(1, 1, 16, 4);
    const f = frill.getAttribute("position");
    for (let k = 0; k < f.count; k++) {
      const [u, v] = [f.getX(k) + 0.5, 0.5 - f.getY(k)];
      const bow = Math.sin(u * Math.PI);
      const at = c0.clone().lerp(c1, u);
      at.multiply(new THREE.Vector3(1 - bow * 0.005 + (1 - Math.abs(u - 0.5) * 2) * 0.03, 1, 1 - bow * 0.005 + (1 - Math.abs(u - 0.5) * 2) * 0.03));
      f.setXYZ(k, at.x, at.y - bow * 0.045 - v * (0.05 + 0.075 * bow), at.z);
    }
    frill.computeVertexNormals();
    b.add(frill, i % 2 ? RED : CREAM, S.plain, {}, (_x, y) => Math.max(0, top - 0.52 - y) * 0.5);
    b.add(rod([0, top - 0.42, 0], [Math.sin(a0) * R * 0.72, top - 0.32, Math.cos(a0) * R * 0.72], 0.008), "#C08A58", S.wood);
  }
  b.add(ball(0.045), "#C08A58", S.wood, { p: [0, top + 0.03, 0] });
  return b.done();
}

// Stargazing

function telescope() {
  const b = new Build();
  const hub: [number, number, number] = [0, 1.08, 0];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + Math.PI / 6;
    const foot: [number, number, number] = [Math.cos(a) * 0.46, 0.02, Math.sin(a) * 0.46];
    b.add(rod(foot, hub, 0.022, 0.032), WOOD, S.wood);
    b.add(ball(0.032, 12), BRASS, S.gloss, { p: foot });
    b.add(rod([0, 0.52, 0], [foot[0] * 0.5, 0.52, foot[2] * 0.5], 0.01), BRASS, S.gloss);
  }
  b.add(new THREE.CylinderGeometry(0.05, 0.062, 0.12, 20), BRASS, S.gloss, { p: [0, 1.11, 0] });
  b.add(ball(0.062), BRASS, S.gloss, { p: [0, 1.2, 0] });
  // The barrel looks up and away; the eyepiece comes back to a doll's height.
  const dir = new THREE.Vector3(0, 0.66, -0.75).normalize();
  const on = (t: number, up = 0): [number, number, number] => [0, 1.28 + dir.y * t + up * -dir.z, dir.z * t + up * dir.y];
  b.add(rod(on(-0.36), on(0.62), 0.088, 0.1, 32), NAVY, S.gloss);
  b.add(rod(on(0.6), on(0.78), 0.118, 0.122, 32), NAVY, S.gloss);
  for (const [t0, t1, r] of [[-0.38, -0.33, 0.1], [0.12, 0.16, 0.106], [0.58, 0.625, 0.126], [0.755, 0.79, 0.13]] as const) b.add(rod(on(t0), on(t1), r, r, 32), BRASS, S.gloss);
  b.add(rod(on(0.788), on(0.794), 0.108, 0.108, 32), "#A9D3E8", S.gloss);
  b.add(rod(on(-0.52), on(-0.36), 0.044, 0.05, 24), BRASS, S.gloss);
  b.add(rod(on(-0.6), on(-0.5), 0.056, 0.048, 24), "#2B2A33", S.plain);
  b.add(rod(on(-0.26, 0.15), on(0.12, 0.15), 0.026, 0.032, 18), BRASS, S.gloss);
  for (const t of [-0.16, 0.04]) b.add(rod(on(t, 0.08), on(t, 0.14), 0.012), BRASS, S.gloss);
  for (const s of [-1, 1]) b.add(rod([0, 1.2, 0], [s * 0.11, 1.2, 0], 0.014), BRASS, S.gloss).add(ball(0.028, 12), RED, S.gloss, { p: [s * 0.12, 1.2, 0] });
  return b.done();
}

function cushion(b: Build, p: [number, number, number], r: [number, number, number], color: string, w = 0.3) {
  const g = new THREE.SphereGeometry(1, 28, 20);
  const q = g.getAttribute("position");
  const soft = (v: number) => Math.sign(v) * Math.abs(v) ** 0.5;
  for (let i = 0; i < q.count; i++) {
    const [x, y, z] = [q.getX(i), q.getY(i), q.getZ(i)];
    const [sx, sz] = [soft(x), soft(z)];
    q.setXYZ(i, sx * w, y * 0.105 * (1 - 0.3 * Math.max(Math.abs(sx), Math.abs(sz)) ** 4), sz * w);
  }
  g.computeVertexNormals();
  b.add(g, color, S.paper, { p, r });
  b.add(ball(0.018, 10), CREAM, S.plain, { p: new THREE.Vector3(0, 0.104, 0).applyEuler(new THREE.Euler(...r)).add(new THREE.Vector3(...p)).toArray() as [number, number, number], s: [1, 0.5, 1] });
}
function quilt() {
  const b = new Build();
  const R = 1.16;
  b.add(spread(new THREE.RingGeometry(0.0001, R, 72, 26), (x, z) => Math.max(0, R - Math.hypot(x, z)), 0.04), "#34457A", S.stars);
  b.add(new THREE.TorusGeometry(R - 0.012, 0.02, 8, 90).rotateX(Math.PI / 2), BRASS, S.plain, { p: [0, 0.018, 0] });
  cushion(b, [-0.36, 0.14, -0.62], [0.32, 0.25, 0], "#E9B44C", 0.23);
  cushion(b, [0.3, 0.14, -0.68], [0.34, -0.3, 0.05], "#D9705F", 0.22);
  cushion(b, [0.72, 0.11, -0.3], [0.06, -0.9, 0.05], "#A99AD0", 0.18);
  return b.done();
}

function moon() {
  const b = new Build();
  b.add(lathe([[0, 0], [0.15, 0], [0.16, 0.02], [0.145, 0.05], [0.05, 0.062], [0, 0.062]], 36), WOOD, S.wood);
  // A crescent: the outer circle, bitten by a second one set to the side.
  const R = 0.25;
  const [bite, off] = [0.205, 0.105];
  const x = (R * R - bite * bite + off * off) / (2 * off);
  const y = Math.sqrt(R * R - x * x);
  const shape = new THREE.Shape();
  shape.absarc(0, 0, R, Math.atan2(y, x), Math.atan2(-y, x) + TAU, false);
  shape.absarc(off, 0, bite, Math.atan2(-y, x - off) + TAU, Math.atan2(y, x - off), true);
  b.add(slab(shape, 0.09, 0.03, 48), "#F9CC72", S.glow, { p: [0.02, 0.31, 0], r: [0, 0, 0.3] });
  b.add(rod([-0.04, 0.05, 0], [-0.04, 0.1, 0], 0.018), BRASS, S.gloss);
  star(b, [0.13, 0.36, 0], 0.062, "#F5B542");
  b.add(rod([0.13, 0.42, 0], [0.13, 0.515, 0], 0.003, 0.003, 6), BRASS, S.plain);
  return b.done();
}
function star(b: Build, p: [number, number, number], r: number, color: string, turn = 0, sway: number | ((x: number, y: number, z: number) => number) = 0) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + Math.PI / 2;
    const k = i % 2 ? r * 0.52 : r;
    shape[i ? "lineTo" : "moveTo"](Math.cos(a) * k, Math.sin(a) * k);
  }
  shape.closePath();
  b.add(slab(shape, r * 0.5, r * 0.16, 1), color, S.glow, { p, r: [0, turn, 0] }, sway);
}

function mug(b: Build, x: number, z: number, turn: number, color: string) {
  b.add(lathe([[0, 0], [0.045, 0], [0.052, 0.01], [0.054, 0.1], [0.049, 0.1], [0.047, 0.086], [0, 0.086]], 28), color, S.gloss, { p: [x, 0.03, z] });
  b.add(lathe([[0, 0.088], [0.048, 0.088]], 24), "#6B3F2A", S.gloss, { p: [x, 0.03, z] });
  b.add(new THREE.TorusGeometry(0.03, 0.009, 8, 20), color, S.gloss, { p: [x + Math.cos(turn) * 0.062, 0.08, z - Math.sin(turn) * 0.062], r: [0, turn, 0] });
  for (const [mx, mz] of [[-0.016, 0.01], [0.018, 0.014], [0.002, -0.02]]) b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.016, 12), "#FFFDF6", S.frosting, { p: [x + mx, 0.123, z + mz], r: [mz * 9, 0, mx * 9] });
}
function cocoa() {
  const b = new Build();
  b.add(slab(new THREE.Shape([[-0.25, -0.17], [0.25, -0.17], [0.25, 0.17], [-0.25, 0.17]].map(([x, y]) => new THREE.Vector2(x, y))), 0.028, 0.008).rotateX(Math.PI / 2), WOOD, S.wood, { p: [0, 0.015, 0] });
  // A flask with its cup on.
  const at = { p: [-0.13, 0.03, -0.05] as [number, number, number] };
  b.add(lathe([[0, 0], [0.066, 0], [0.07, 0.012], [0.07, 0.24], [0.05, 0.275], [0, 0.275]], 32), NAVY, S.gloss, at);
  for (const y of [0.03, 0.215]) b.add(new THREE.CylinderGeometry(0.0725, 0.0725, 0.018, 32), "#E8DCC6", S.gloss, { p: [-0.13, 0.03 + y, -0.05] });
  b.add(lathe([[0.05, 0.268], [0.056, 0.275], [0.052, 0.355], [0, 0.36]], 28), "#E8DCC6", S.gloss, at);
  star(b, [-0.13 + 0.0, 0.155, 0.018], 0.034, GOLD);
  mug(b, 0.05, 0.06, -0.5, RED);
  mug(b, 0.15, -0.05, 0.3, "#F2EBDD");
  return b.done();
}

function garland() {
  const b = new Build();
  const H = 2.45;
  for (const s of [-1, 1]) {
    b.add(new THREE.CylinderGeometry(0.032, 0.04, H, 12), "#8A6A4E", S.wood, { p: [s * 1.7, H / 2, 0] });
    b.add(new THREE.CylinderGeometry(0.15, 0.17, 0.06, 20), "#8A6A4E", S.wood, { p: [s * 1.7, 0.03, 0] });
    star(b, [s * 1.7, H + 0.08, 0], 0.11, GOLD);
  }
  const sag = (x: number) => H - 0.08 - 0.34 * (1 - (x / 1.7) ** 2);
  b.add(rope(Array.from({ length: 15 }, (_, i) => { const x = -1.7 + (i / 14) * 3.4; return [x, sag(x), 0] as [number, number, number]; }), 0.009, 44), "#F1DFC2", S.plain);
  const drops = [0.16, 0.42, 0.24, 0.56, 0.3, 0.5, 0.2, 0.4, 0.18];
  drops.forEach((d, i) => {
    const x = -1.4 + i * 0.35;
    const y = sag(x) - d;
    const sway = (_x: number, v: number) => Math.max(0, sag(x) - v) * 0.5;
    b.add(rod([x, sag(x), 0], [x, y, 0], 0.0045, 0.0045, 6), "#F1DFC2", S.plain, {}, sway);
    if (i % 3 === 1) {
      const m = new THREE.Shape();
      m.absarc(0, 0, 0.105, 1.05, TAU - 1.05, false);
      m.absarc(0.066, 0, 0.0975, TAU - 1.22, 1.22, true);
      b.add(slab(m, 0.04, 0.011, 24), "#FFE9B8", S.glow, { p: [x, y - 0.09, 0], r: [0, 0, 0.25] }, sway);
    } else star(b, [x, y - 0.08, 0], i % 2 ? 0.082 : 0.105, i % 2 ? "#FFE9B8" : GOLD, Math.sin(i * 5) * 0.3, sway);
  });
  return b.done();
}

// Camping

function tent() {
  const b = new Build();
  const [W, H, L] = [1.18, 1.86, 1.25];
  const canvas = "#E2A64F";
  const trim = "#FFF1D6";
  // Two sloping sides, drawn in a little between ridge and pegs.
  for (const s of [-1, 1]) {
    for (const [v0, v1, color] of [[0, 0.8, canvas], [0.8, 1, "#CF6A4C"]] as const) {
      const g = new THREE.PlaneGeometry(1, 1, 24, 14);
      const p = g.getAttribute("position");
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) + 0.5;
        const v = v0 + (0.5 - p.getY(i)) * (v1 - v0);
        const slack = Math.sin(v * Math.PI) * 0.07 + Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.045;
        p.setXYZ(i, s * (W * v - slack * 0.84), H * (1 - v) - slack * 0.53 - Math.sin(u * Math.PI) * (1 - v) * 0.04, (u - 0.5) * 2 * L);
      }
      g.computeVertexNormals();
      b.add(g, color, S.paper);
    }
  }
  const tri = (pts: Array<[number, number]>) => new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))));
  b.add(tri([[-W, 0], [W, 0], [0, H]]), "#C98D3C", S.paper, { p: [0, 0, -L + 0.03] });
  b.add(new THREE.PlaneGeometry(W * 2, L * 2).rotateX(-Math.PI / 2), "#8C6A4A", S.paper, { p: [0, 0.02, 0] });
  // Door flaps tied back, so the inside shows.
  for (const s of [-1, 1]) {
    const g = new THREE.PlaneGeometry(1, 1, 12, 20);
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5;
      const v = 0.5 - p.getY(i);
      const tied = 0.28 + 0.3 * Math.abs(v - 0.62) ** 1.3 * (v > 0.62 ? 2.2 : 1);
      const edge = W * v;
      p.setXYZ(i, s * (edge - u * edge * Math.min(1, tied + (1 - v) * 0.34)), H * (1 - v), L - 0.012 + Math.sin(u * 13) * 0.022 * v);
    }
    g.computeVertexNormals();
    b.add(g, trim, S.paper);
    b.add(rope([[s * W, 0.02, L], [s * W * 0.5, H * 0.5, L + 0.01], [0, H, L]], 0.017, 12), "#CF6A4C", S.plain);
    b.add(ball(0.035, 12), RED, S.plain, { p: [s * W * 0.51, H * 0.385, L + 0.03] });
    for (const e of [-1, 1]) {
      b.add(rod([s * W * 1.03, -0.02, e * L * 0.96], [s * (W + 0.16) * 1.03, 0.0, e * L * 0.96], 0.007), trim, S.plain);
      b.add(rod([s * (W + 0.13), -0.03, e * L * 0.96], [s * (W + 0.17), 0.09, e * L * 0.96], 0.014), WOOD, S.wood);
    }
  }
  for (const e of [-1, 1]) for (const s of [-1, 1]) b.add(rod([s * 0.1, H - 0.17, e * (L + 0.02)], [-s * 0.1, H + 0.15, e * (L + 0.02)], 0.022), WOOD, S.wood);
  b.add(rod([0, H, -L - 0.06], [0, H, L + 0.06], 0.02), WOOD, S.wood);
  // A sleeping bag and pillow just inside.
  b.add(new THREE.CapsuleGeometry(0.33, 1.15, 10, 24).rotateX(Math.PI / 2), "#5E8F7B", S.paper, { p: [0, 0.13, 0.1], s: [1, 0.42, 1] });
  b.add(new THREE.CapsuleGeometry(0.335, 0.12, 10, 24).rotateX(Math.PI / 2), CREAM, S.gingham, { p: [0, 0.137, 0.52], s: [1, 0.44, 0.7] });
  cushion(b, [0, 0.2, 0.86], [0.12, 0, 0], CREAM, 0.21);
  // Pennant on the ridge.
  b.add(rod([0, H + 0.02, L], [0, H + 0.46, L], 0.011), WOOD, S.wood);
  b.add(tri([[0, 0.17], [0.34, 0.085], [0, 0]]), RED, S.plain, { p: [0, H + 0.28, L] }, (x) => Math.max(0, x) * 0.5);
  return b.done();
}

function campfire() {
  const b = new Build();
  b.add(lathe([[0, 0.026], [0.3, 0.018], [0.42, 0.002]], 32), "#4A3A33", S.paper);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * TAU;
    const k = 0.86 + (((i * 37) % 11) / 11) * 0.34;
    const g = new THREE.IcosahedronGeometry(0.115, 2);
    const p = g.getAttribute("position");
    for (let j = 0; j < p.count; j++) {
      const [x, y, z] = [p.getX(j), p.getY(j), p.getZ(j)];
      const lump = 1 + 0.09 * Math.sin(x * 23 + i) * Math.cos(z * 19 + i * 2) + 0.06 * Math.sin(y * 27 + i * 3);
      p.setXYZ(j, x * lump, y * lump, z * lump);
    }
    g.computeVertexNormals();
    b.add(g, ["#A8A096", "#8F8A85", "#B9AE9F"][i % 3], S.paper, { p: [Math.cos(a) * 0.43, 0.055, Math.sin(a) * 0.43], r: [0, -a + 0.4 * Math.sin(i * 4), 0], s: [k, 0.8 * k, 1.12 * k] });
  }
  const ends = (from: [number, number, number], to: [number, number, number], r: number) => {
    b.add(rod(from, to, r, r * 0.9, 14), BARK, S.wood);
    const d = new THREE.Vector3(...to).sub(new THREE.Vector3(...from)).normalize().multiplyScalar(0.004);
    for (const [p, s] of [[from, -1], [to, 1]] as const) b.add(rod([p[0] - d.x * s, p[1] - d.y * s, p[2] - d.z * s], [p[0] + d.x * s, p[1] + d.y * s, p[2] + d.z * s], r * 0.84, r * 0.84, 14), "#E0B27C", S.wood);
  };
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.35;
    ends([Math.cos(a) * 0.29, 0.05, Math.sin(a) * 0.29], [-Math.cos(a) * 0.05, 0.4 + (i % 2) * 0.05, -Math.sin(a) * 0.05], 0.044);
  }
  ends([-0.26, 0.055, 0.12], [0.25, 0.06, -0.1], 0.05);
  return b.done();
}

function log() {
  const b = new Build();
  const half = 0.66;
  const g = new THREE.CylinderGeometry(0.2, 0.215, half * 2, 30, 14).rotateZ(Math.PI / 2);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const a = Math.atan2(z, y);
    const k = 1 + 0.03 * Math.sin(a * 9 + Math.sin(x * 5)) + 0.02 * Math.sin(a * 4 + x * 7);
    p.setXYZ(i, x, y * k, z * k);
  }
  g.computeVertexNormals();
  b.add(g, BARK, S.wood, { p: [0, 0.23, 0] });
  // Sawn ends with their rings.
  for (const s of [-1, 1]) [[0.19, "#E7BE8A"], [0.142, "#CE9C64"], [0.13, "#E7BE8A"], [0.078, "#CE9C64"], [0.066, "#E7BE8A"], [0.02, "#B98452"]].forEach(([r, color], i) => b.add(new THREE.CylinderGeometry(r as number, r as number, 0.012, 30).rotateZ(Math.PI / 2), color as string, S.plain, { p: [s * (half + i * 0.0012), 0.23, 0] }));
  for (const x of [-0.42, 0.42]) b.add(rod([x, 0.07, -0.2], [x, 0.07, 0.2], 0.07), "#6B4730", S.wood);
  b.add(rod([0.3, 0.38, 0.05], [0.37, 0.52, 0.09], 0.036, 0.028), BARK, S.wood).add(rod([0.369, 0.518, 0.0895], [0.372, 0.524, 0.091], 0.024), "#E7BE8A", S.plain);
  // A blanket folded over the middle.
  const cloth = new THREE.PlaneGeometry(0.52, 1, 20, 30);
  const q = cloth.getAttribute("position");
  const uv = cloth.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < q.count; i++) {
    const x = q.getX(i);
    const t = q.getY(i) * 0.86;
    uv.setXY(i, x * 1.4, t * 1.4);
    const a = Math.max(-1.62, Math.min(1.62, t / 0.232));
    const hang = Math.max(0, Math.abs(t) - 1.62 * 0.232);
    const wave = Math.sin(x * 21) * 0.012 * Math.min(1, hang / 0.05);
    q.setXYZ(i, x - 0.12, 0.23 + Math.cos(a) * 0.236 - hang, Math.sin(a) * 0.236 + Math.sign(t) * wave);
  }
  cloth.computeVertexNormals();
  b.add(cloth, "#F6E3C0", S.gingham);
  return b.done();
}

function lantern() {
  const b = new Build();
  const enamel = "#3F7466";
  b.add(lathe([[0, 0], [0.115, 0], [0.122, 0.015], [0.118, 0.06], [0.085, 0.085], [0.07, 0.1], [0, 0.1]], 32), enamel, S.gloss);
  b.add(lathe([[0.058, 0.1], [0.082, 0.14], [0.086, 0.2], [0.072, 0.27], [0.05, 0.285], [0, 0.285]], 30), "#FFD27A", S.glow);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    const at = (r: number, y: number): [number, number, number] => [Math.cos(a) * r, y, Math.sin(a) * r];
    b.add(rope([at(0.095, 0.08), at(0.103, 0.18), at(0.08, 0.295)], 0.0065, 12), enamel, S.gloss);
  }
  b.add(new THREE.TorusGeometry(0.096, 0.0065, 8, 34).rotateX(Math.PI / 2), enamel, S.gloss, { p: [0, 0.19, 0] });
  b.add(lathe([[0.1, 0.285], [0.104, 0.297], [0.06, 0.33], [0.055, 0.362], [0.065, 0.37], [0.03, 0.395], [0, 0.398]], 32), enamel, S.gloss);
  b.add(rope([[-0.1, 0.29, 0], [-0.14, 0.38, 0.01], [-0.085, 0.49, 0.03], [0, 0.525, 0.035], [0.085, 0.49, 0.03], [0.14, 0.38, 0.01], [0.1, 0.29, 0]], 0.0065, 36), "#D8CDB8", S.gloss);
  b.add(new THREE.CylinderGeometry(0.013, 0.013, 0.07, 12).rotateZ(Math.PI / 2), WOOD, S.wood, { p: [0, 0.525, 0.035] });
  b.add(ball(0.016, 12), BRASS, S.gloss, { p: [0.0, 0.05, 0.122] });
  return b.done();
}

function marshmallows() {
  const b = new Build();
  b.add(lathe([[0, 0], [0.098, 0], [0.125, 0.19], [0.132, 0.195], [0.132, 0.205], [0.12, 0.205], [0.096, 0.02], [0, 0.02]], 34), RED, S.gloss);
  b.add(new THREE.CylinderGeometry(0.1215, 0.1165, 0.05, 34, 1, true), CREAM, S.gloss, { p: [0, 0.13, 0] });
  const puff = (p: [number, number, number], r: [number, number, number], toast: string) => {
    b.add(lathe([[0, -0.038], [0.028, -0.038], [0.039, -0.027], [0.041, 0], [0.039, 0.027], [0.028, 0.038], [0, 0.038]], 20), "#FFFAF0", S.frosting, { p, r });
    b.add(lathe([[0, 0.0395], [0.028, 0.0395], [0.0385, 0.03], [0.0405, 0.012]], 20), toast, S.paper, { p, r });
  };
  // Loose ones in the pail, toasted ones fanned out on sticks.
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const r = i ? 0.035 + (i % 3) * 0.024 : 0;
    puff([Math.cos(a) * r, 0.2 + (i % 2) * 0.022, Math.sin(a) * r], [a, a * 1.7, a * 0.6], "#FFF6E4");
  }
  for (let i = 0; i < 5; i++) {
    const lean = (i - 2) * 0.27;
    const back = i % 2 ? -0.16 : -0.02;
    const dir = new THREE.Vector3(Math.sin(lean), Math.cos(lean), back).normalize();
    const foot = new THREE.Vector3((i - 2) * 0.022, 0.08, -0.03);
    const at = (t: number) => foot.clone().addScaledVector(dir, t).toArray() as [number, number, number];
    const long = 0.55 + (i % 2) * 0.09;
    const q = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    b.add(rod(at(0), at(long + 0.055), 0.0075), "#B98452", S.wood);
    puff(at(long), [q.x, q.y, q.z], ["#C98645", "#B8713A", "#D79A58", "#BE7B3F", "#CF9150"][i]);
    puff(at(long - 0.083), [q.x, q.y, q.z], "#E2B375");
  }
  return b.done();
}

export const OUTDOORS = { blanket, basket, watermelon, lemonade, parasol, telescope, quilt, moon, cocoa, garland, tent, campfire, log, lantern, marshmallows } satisfies Partial<Record<PropKind, () => THREE.BufferGeometry>>;

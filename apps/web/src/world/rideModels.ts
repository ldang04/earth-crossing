import * as THREE from "three";
import type { RideKind } from "@somewhere/shared";
import { Build, CREAM, RED, S, WOOD, box, lathe, rod, rope } from "./propKit.ts";

/**
 * The rides, as toys: fat tyres, few tubes, everything sized to the dolls. Metres, standing on y = 0 and facing +z.
 * Whatever moves by itself is a piece of its own: the steering, the wheels, the cranks and the pedals.
 */
type P3 = [x: number, y: number, z: number];
export type Seat = {
  /** Where the hips sit. */
  hip: [y: number, z: number];
  lean: number;
  /** The left grip. The right one mirrors it. */
  grip: P3;
  /** The grips turn with the front wheel. Nobody in the back seat steers. */
  steers: boolean;
  /** Which crank their feet are on. Without one they stand on the deck. */
  crank: number | null;
};
export type RideModel = {
  frame: THREE.BufferGeometry;
  fork: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
  crank: THREE.BufferGeometry | null;
  pedal: THREE.BufferGeometry | null;
  stand: THREE.BufferGeometry;
  radius: number;
  front: number;
  rear: number;
  /** A point on the steering axis, and which way it leans. */
  pivot: THREE.Vector3;
  axis: THREE.Vector3;
  cranks: Array<[y: number, z: number]>;
  seats: Seat[];
  lamp: P3;
  deck: number;
};

export const THROW = 0.085;
/** From the middle of a bike out to the middle of a pedal. */
export const PEDAL = 0.125;
const TEAL = "#3FA095";
const BUTTER = "#F2BC4B";
const RUBBER = "#4B3A35";
const STEEL = "#D9CFC2";
const LEATHER = "#8A5230";
const LAMP = "#FFE7A8";

const both = (f: (side: 1 | -1) => void) => (f(1), f(-1));

function wheel(radius: number, tyre: number, hub: string, spokes: number) {
  const b = new Build();
  const r = radius - tyre;
  b.add(new THREE.TorusGeometry(r, tyre, 12, 44), RUBBER, S.plain, { r: [0, Math.PI / 2, 0] });
  b.add(new THREE.TorusGeometry(r - tyre * 0.85, tyre * 0.42, 8, 40), CREAM, S.gloss, { r: [0, Math.PI / 2, 0] });
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    b.add(rod([0, 0, 0], [0, Math.cos(a) * (r - tyre * 0.8), Math.sin(a) * (r - tyre * 0.8)], 0.0075, 0.0075, 6), STEEL, S.gloss);
  }
  b.add(new THREE.CylinderGeometry(tyre * 0.75, tyre * 0.75, 0.085, 16), hub, S.gloss, { r: [0, 0, Math.PI / 2] });
  return b.done();
}
/** A mudguard: a strip bent round the wheel, from one angle to another, measured from straight ahead and up. */
function guard(b: Build, z: number, radius: number, from: number, to: number, color: string) {
  const g = new THREE.TorusGeometry(radius + 0.035, 0.016, 8, 30, to - from);
  g.scale(1, 1, 3.6).rotateZ(from).rotateY(-Math.PI / 2);
  b.add(g, color, S.gloss, { p: [0, radius, z] });
}
const saddle = (b: Build, y: number, z: number) => {
  b.add(new THREE.SphereGeometry(1, 24, 14), LEATHER, S.plain, { p: [0, y - 0.03, z - 0.035], s: [0.115, 0.042, 0.105] });
  b.add(new THREE.SphereGeometry(1, 20, 12), LEATHER, S.plain, { p: [0, y - 0.03, z + 0.06], s: [0.05, 0.034, 0.125] });
};
const grips = (b: Build, [x, y, z]: P3, back: P3, color: string) => both((s) => {
  b.add(rod([s * (x - back[0]), y - back[1], z - back[2]], [s * (x + back[0]), y + back[1], z + back[2]], 0.025, 0.027, 12), color, S.plain);
});
const lamp = (b: Build, [x, y, z]: P3, color: string) => {
  b.add(lathe([[0, -0.07], [0.035, -0.062], [0.058, -0.02], [0.062, 0.02], [0.05, 0.024]], 22), color, S.gloss, { p: [x, y, z], r: [Math.PI / 2, 0, 0] });
  b.add(new THREE.SphereGeometry(0.05, 18, 10), LAMP, S.glow, { p: [x, y, z + 0.016], s: [1, 1, 0.5] });
};

/** One bicycle with as many saddles as it has people. */
function bicycle(color: string, seats: Seat[], cranks: Array<[number, number]>, front: number, rear: number, basket: boolean): RideModel {
  const radius = 0.3;
  const head = front - 0.19;
  const f = new Build();
  const tube = (a: P3, c: P3, r = 0.027) => f.add(rod(a, c, r), color, S.gloss);
  const joint = (p: P3, r = 0.034) => f.add(new THREE.SphereGeometry(r, 14, 10), color, S.gloss, { p });
  tube([0, 0.5, head + 0.03], [0, 0.72, head - 0.03], 0.036);
  seats.forEach((seat, i) => {
    const [cy, cz] = cranks[i];
    const top = seat.hip[0] - 0.13;
    const sz = seat.hip[1];
    tube([0, cy, cz], [0, top, sz - 0.01], 0.026);
    f.add(rod([0, top - 0.02, sz - 0.01], [0, top + 0.06, sz - 0.015], 0.017), STEEL, S.gloss);
    joint([0, cy, cz], 0.05);
    saddle(f, seat.hip[0] - 0.055, sz);
    if (i === 0) {
      // A low swooping pair of tubes, easy to step through.
      f.add(rope([[0, 0.54, head + 0.02], [0, 0.4, head - 0.13], [0, cy + 0.02, cz + 0.1], [0, cy, cz]], 0.03, 30), color, S.gloss);
      f.add(rope([[0, 0.66, head - 0.01], [0, 0.53, head - 0.15], [0, 0.47, cz + 0.08], [0, 0.47, cz - 0.05]], 0.022, 30), color, S.gloss);
    } else {
      const [py, pz] = cranks[i - 1];
      const before = seats[i - 1].hip;
      tube([0, py, pz], [0, cy, cz], 0.03);
      tube([0, before[0] - 0.2, before[1] - 0.01], [0, top - 0.05, sz - 0.01], 0.024);
      // The passenger holds a bar fixed to the post of the saddle in front.
      const [gx, gy, gz] = seat.grip;
      f.add(rope([[0, before[0] - 0.17, before[1] - 0.01], [0, before[0] - 0.13, before[1] - 0.2], [0, gy - 0.1, gz + 0.2], [0, gy - 0.05, gz + 0.14]], 0.02, 20), STEEL, S.gloss);
      f.add(rope([[gx, gy, gz], [gx * 0.8, gy, gz + 0.1], [0, gy - 0.05, gz + 0.14], [-gx * 0.8, gy, gz + 0.1], [-gx, gy, gz]], 0.017, 36), STEEL, S.gloss);
      grips(f, [gx, gy, gz + 0.01], [0.006, 0, -0.06], LEATHER);
    }
  });
  const last = seats[seats.length - 1];
  const [cy, cz] = cranks[cranks.length - 1];
  both((s) => {
    tube([s * 0.03, cy, cz], [s * 0.062, radius, rear], 0.016);
    tube([s * 0.022, last.hip[0] - 0.19, last.hip[1] - 0.01], [s * 0.062, radius, rear], 0.014);
  });
  guard(f, rear, radius, -0.1 + Math.PI * 0.32, Math.PI * 1.02, CREAM);
  // The chain is tucked away behind a smooth cover.
  const chain = new THREE.CapsuleGeometry(0.062, Math.abs(rear - cz) - 0.02, 6, 18);
  f.add(chain, CREAM, S.gloss, { p: [-0.066, (cy + radius) / 2, (rear + cz) / 2], r: [Math.PI / 2, 0, 0], s: [0.26, 1, 1] });
  f.add(new THREE.SphereGeometry(0.03, 14, 10), RED, S.glow, { p: [0, radius + 0.17, rear - 0.325], s: [1, 1, 0.7] });

  const k = new Build();
  const [gx, gy, gz] = seats[0].grip;
  both((s) => k.add(rope([[s * 0.022, 0.5, head + 0.035], [s * 0.062, 0.47, head + 0.06], [s * 0.066, radius, front]], 0.017, 16), color, S.gloss));
  k.add(rod([0, 0.48, head + 0.036], [0, 0.84, head - 0.063], 0.02), STEEL, S.gloss);
  k.add(new THREE.SphereGeometry(0.034, 14, 10), STEEL, S.gloss, { p: [0, 0.84, head - 0.06] });
  k.add(rope([[gx, gy, gz - 0.01], [gx * 0.96, gy + 0.015, gz + 0.09], [gx * 0.5, gy - 0.01, head - 0.045], [0, 0.84, head - 0.05], [-gx * 0.5, gy - 0.01, head - 0.045], [-gx * 0.96, gy + 0.015, gz + 0.09], [-gx, gy, gz - 0.01]], 0.018, 48), STEEL, S.gloss);
  grips(k, [gx, gy, gz], [0.004, -0.004, -0.062], LEATHER);
  k.add(new THREE.SphereGeometry(0.034, 16, 10), STEEL, S.gloss, { p: [gx * 0.62, gy + 0.04, head - 0.05], s: [1, 0.8, 1] });
  guard(k, front, radius, Math.PI * 0.12, Math.PI * 0.72, CREAM);
  if (basket) {
    const at: P3 = [0, 0.645, front + 0.03];
    k.add(lathe([[0.001, 0], [0.115, 0], [0.13, 0.012], [0.165, 0.19], [0.178, 0.196], [0.178, 0.208], [0.156, 0.208], [0.118, 0.022], [0.001, 0.02]], 36), "#C98F4E", S.wicker, { p: at, s: [1.12, 1.08, 0.94] });
    k.add(new THREE.TorusGeometry(0.17, 0.014, 8, 40), LEATHER, S.plain, { p: [0, at[1] + 0.22, at[2]], r: [Math.PI / 2, 0, 0], s: [1.12, 0.94, 1] });
    // Two stays down to the axle carry it.
    both((s) => k.add(rod([s * 0.1, at[1] + 0.015, at[2] + 0.03], [s * 0.07, radius, front], 0.009), STEEL, S.gloss));
    k.add(rod([0, 0.68, head - 0.01], [0, 0.72, front - 0.1], 0.013), STEEL, S.gloss);
  }
  // In front of whatever is in front.
  const light: P3 = basket ? [0, 0.76, front + 0.235] : [0, 0.74, head + 0.08];
  if (!basket) k.add(rod([0, light[1], head], [0, light[1], light[2] - 0.05], 0.012), STEEL, S.gloss);
  lamp(k, light, STEEL);

  const c = new Build();
  both((s) => c.add(rod([s * 0.075, 0, 0], [s * 0.085, s * THROW, 0], 0.014, 0.013, 10), STEEL, S.gloss));
  c.add(new THREE.CylinderGeometry(0.018, 0.018, 0.15, 12), STEEL, S.gloss, { r: [0, 0, Math.PI / 2] });
  const leg = new Build().add(rod([0.04, 0.27, cz - 0.1], [0.2, 0.012, cz - 0.15], 0.011), STEEL, S.gloss).add(new THREE.SphereGeometry(0.018, 10, 8), RUBBER, S.plain, { p: [0.2, 0.016, cz - 0.15] });
  return {
    frame: f.done(), fork: k.done(), wheel: wheel(radius, 0.045, color, 10), crank: c.done(),
    pedal: new Build().add(box(0.1, 0.03, 0.085, 0.01), RUBBER, S.plain).done(), stand: leg.done(),
    radius, front, rear, cranks, seats, lamp: light, deck: 0,
    pivot: new THREE.Vector3(0, 0.6, head), axis: new THREE.Vector3(0, 0.22, -0.06).normalize(),
  };
}

function scooter(): RideModel {
  const radius = 0.125;
  const [front, rear] = [0.43, -0.43];
  const deck = 0.13;
  const f = new Build();
  f.add(box(0.19, 0.05, 0.6, 0.022), TEAL, S.gloss, { p: [0, deck - 0.03, -0.03] });
  f.add(box(0.15, 0.012, 0.52, 0.005), CREAM, S.plain, { p: [0, deck - 0.004, -0.04] });
  for (let i = 0; i < 5; i++) f.add(box(0.13, 0.008, 0.02, 0.003), TEAL, S.plain, { p: [0, deck + 0.001, -0.22 + i * 0.09] });
  f.add(rope([[0, deck - 0.03, 0.22], [0, deck, 0.3], [0, 0.24, 0.365], [0, 0.33, 0.385]], 0.036, 20), TEAL, S.gloss);
  both((s) => f.add(rod([s * 0.06, deck - 0.03, -0.3], [s * 0.055, radius, rear], 0.018), TEAL, S.gloss));
  guard(f, rear, radius, Math.PI * 0.3, Math.PI * 0.95, TEAL);
  f.add(new THREE.SphereGeometry(0.022, 12, 8), RED, S.glow, { p: [0, radius + 0.1, rear - 0.145], s: [1, 1, 0.7] });

  const k = new Build();
  const grip: P3 = [0.235, 0.91, 0.255];
  both((s) => k.add(rope([[s * 0.02, 0.33, 0.385], [s * 0.054, 0.29, 0.4], [s * 0.055, radius, front]], 0.017, 14), CREAM, S.gloss));
  k.add(rod([0, 0.3, 0.392], [0, 0.56, 0.348], 0.032), TEAL, S.gloss);
  k.add(rod([0, 0.54, 0.351], [0, 0.9, 0.29], 0.023), CREAM, S.gloss);
  k.add(new THREE.CylinderGeometry(0.037, 0.037, 0.04, 16), STEEL, S.gloss, { p: [0, 0.56, 0.348], r: [-0.17, 0, 0] });
  k.add(rope([[grip[0] + 0.03, grip[1], grip[2] - 0.005], [0.12, 0.91, 0.283], [0, 0.9, 0.29], [-0.12, 0.91, 0.283], [-grip[0] - 0.03, grip[1], grip[2] - 0.005]], 0.019, 30), TEAL, S.gloss);
  grips(k, grip, [0.052, 0, -0.01], LEATHER);
  both((s) => k.add(new THREE.SphereGeometry(0.029, 12, 10), CREAM, S.plain, { p: [s * (grip[0] + 0.056), grip[1], grip[2] - 0.01] }));
  k.add(new THREE.SphereGeometry(0.032, 16, 10), STEEL, S.gloss, { p: [0.1, 0.945, 0.285], s: [1, 0.8, 1] });
  guard(k, front, radius, Math.PI * 0.1, Math.PI * 0.72, TEAL);
  const light: P3 = [0, 0.8, 0.375];
  lamp(k, light, STEEL);
  const leg = new Build().add(rod([0.07, deck - 0.04, -0.12], [0.15, 0.012, -0.16], 0.011), STEEL, S.gloss);
  return {
    frame: f.done(), fork: k.done(), wheel: wheel(radius, 0.034, CREAM, 5), crank: null, pedal: null, stand: leg.done(),
    radius, front, rear, cranks: [], lamp: light, deck,
    seats: [{ hip: [0.625, -0.05], lean: 0.1, grip, steers: true, crank: null }],
    pivot: new THREE.Vector3(0, 0.5, 0.358), axis: new THREE.Vector3(0, 0.36, -0.061).normalize(),
  };
}

const MODELS: Record<RideKind, () => RideModel> = {
  bike: () => bicycle(RED, [{ hip: [0.735, -0.2], lean: 0.16, grip: [0.24, 0.93, 0.13], steers: true, crank: 0 }], [[0.315, -0.1]], 0.55, -0.55, true),
  scooter,
  // Far enough apart for two very large heads.
  tandem: () => bicycle(BUTTER, [
    { hip: [0.735, 0.34], lean: 0.16, grip: [0.24, 0.93, 0.67], steers: true, crank: 0 },
    { hip: [0.735, -0.72], lean: 0.1, grip: [0.24, 0.92, -0.4], steers: false, crank: 1 },
  ], [[0.315, 0.44], [0.315, -0.62]], 1.05, -1.07, false),
};
const made = new Map<RideKind, RideModel>();
export function rideModel(kind: RideKind): RideModel {
  if (!made.has(kind)) made.set(kind, MODELS[kind]());
  return made.get(kind)!;
}

import type { CollisionWorld } from "./collisionWorld.ts";
import { JOG_SPEED, PLAYER_RADIUS, WALK_SPEED, span } from "./geo.ts";
import type { RideSpec } from "./rides.ts";

/** One simulation tick. Client prediction and the server replay the same ticks. */
export const TICK = 1 / 60;
/** Metres per second gained each second in the air. A little brisker than life, as suits a small world. */
const GRAVITY = 20;
/** The fastest anybody falls, and the fastest they slide down a face too steep to stand on. */
const FALL = 24;
const SLIDE = 20;
/** A floor this little above falling feet is landed on. Anything higher is a wall to them. */
const CATCH = 0.16;

export type MoveInput = {
  /** World-space direction, each quantised to 1/127 so it survives the wire exactly. */
  mx: number;
  mz: number;
  jog: boolean;
};

/** `y` is where the feet are. `vy` is 0 for as long as they stand on something, and below 0 all the way down. */
export type MoveState = { x: number; z: number; vx: number; vz: number; yaw: number; y: number; vy: number };

/** Standing still on whatever is there. */
export const standing = (world: CollisionWorld, x: number, z: number, yaw = 0): MoveState => ({ x, z, vx: 0, vz: 0, yaw, y: world.height(x, z), vy: 0 });

export function quantizeInput(mx: number, mz: number, jog: boolean): MoveInput {
  const len = span(mx, mz);
  const k = len > 1 ? 1 / len : 1;
  return { mx: Math.round(mx * k * 127) / 127, mz: Math.round(mz * k * 127) / 127, jog };
}

export function stepMovement(
  state: MoveState,
  input: MoveInput,
  world: CollisionWorld,
  extra: ReadonlyArray<readonly [number, number, number]> = [],
  /** What they are riding, for whoever is steering it. */
  ride: RideSpec | null = null,
): void {
  const speed = ride ? (input.jog ? ride.fast : ride.cruise) : input.jog ? JOG_SPEED : WALK_SPEED;
  const steering = input.mx !== 0 || input.mz !== 0;
  if (ride && state.vy === 0) return roll(state, input, speed, world, extra, ride);
  if (state.vy !== 0) fall(state, input, steering ? speed : 0, world, extra);
  else {
    const k = 1 - Math.exp(-TICK / 0.09);
    state.vx += (input.mx * speed - state.vx) * k;
    state.vz += (input.mz * speed - state.vz) * k;
    if (span(state.vx, state.vz) < 0.01) {
      state.vx = 0;
      state.vz = 0;
    } else {
      tread(state, world, (nx, nz) => world.resolve(nx, nz, PLAYER_RADIUS, extra));
    }
  }
  // Wheels do not turn in the air.
  if (steering && !ride) {
    const want = Math.atan2(input.mx, input.mz);
    let d = want - state.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    state.yaw += d * (1 - Math.exp(-TICK / 0.075));
    state.yaw = Math.atan2(Math.sin(state.yaw), Math.cos(state.yaw));
  }
}

/** One tick along the ground, and over the edge of it. */
function tread(state: MoveState, world: CollisionWorld, clear: (x: number, z: number) => { x: number; z: number }) {
  const feet = world.height(state.x, state.z);
  slip(state, (nx, nz) => {
    const r = clear(nx, nz);
    if (!world.hasAt(r.x, r.z) || world.inWater(r.x, r.z)) return false;
    const step = world.step(state.x, state.z, feet, r.x, r.z);
    if (step === "no") return false;
    state.x = r.x;
    state.z = r.z;
    // Over the edge: the feet keep their height, and the next tick starts to fall.
    state.y = step === "drop" ? feet : world.height(r.x, r.z);
    state.vy = step === "drop" ? -GRAVITY * TICK : 0;
    return true;
  });
}

/** One tick on wheels. They only ever roll the way they point, so a turn is an arc and letting go is a glide. */
function roll(state: MoveState, input: MoveInput, top: number, world: CollisionWorld, extra: ReadonlyArray<readonly [number, number, number]>, ride: RideSpec) {
  let s = Math.max(0, state.vx * Math.sin(state.yaw) + state.vz * Math.cos(state.yaw));
  const push = Math.min(1, span(input.mx, input.mz));
  if (push > 0) {
    let d = Math.atan2(input.mx, input.mz) - state.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const most = ride.spin * (1 - 0.4 * Math.min(1, s / ride.fast));
    state.yaw += Math.max(-most, Math.min(most, d / 0.14)) * TICK;
    state.yaw = Math.atan2(Math.sin(state.yaw), Math.cos(state.yaw));
    // Slower into a sharp corner, and nearly walking pace to come right about.
    const want = top * push * (0.2 + 0.8 * Math.max(0, Math.cos(d)));
    s += (want - s) * (1 - Math.exp(-TICK / (want > s ? ride.haul : 0.3)));
  } else {
    s *= Math.exp(-TICK / 0.7);
    if (s < 0.25) s = 0;
  }
  const fx = Math.sin(state.yaw);
  const fz = Math.cos(state.yaw);
  state.vx = fx * s;
  state.vz = fz * s;
  if (s === 0) return;
  const { x, z } = state;
  tread(state, world, (nx, nz) => {
    // The body first, then each end: a wheel against a wall moves the whole thing off it.
    let at = world.resolve(nx, nz, PLAYER_RADIUS, extra);
    for (const end of [ride.reach, -ride.reach]) {
      const [ex, ez] = [at.x + fx * end, at.z + fz * end];
      const r = world.resolve(ex, ez, 0.12, extra);
      if (r.x !== ex || r.z !== ez) at = { x: at.x + r.x - ex, z: at.z + r.z - ez };
    }
    return world.resolve(at.x, at.z, PLAYER_RADIUS, extra);
  });
  // Stopped by something: the wheels stop as well.
  const went = Math.max(0, (state.x - x) * fx + (state.z - z) * fz) / TICK;
  if (went < s * 0.6) {
    const k = Math.min(1, (went + 0.6) / s);
    state.vx *= k;
    state.vz *= k;
  }
}

/** One tick's travel, sliding along a shoreline or a ledge instead of sticking to it. */
function slip(state: MoveState, tryMove: (x: number, z: number) => boolean) {
  const dx = state.vx * TICK;
  const dz = state.vz * TICK;
  if (!tryMove(state.x + dx, state.z + dz) && !tryMove(state.x + dx, state.z)) tryMove(state.x, state.z + dz);
}

/** One tick in the air, or on the way down a face too steep to stand on. */
function fall(state: MoveState, input: MoveInput, speed: number, world: CollisionWorld, extra: ReadonlyArray<readonly [number, number, number]>) {
  // Momentum carries on by itself. Keys only lean on it.
  if (speed > 0) {
    const k = 1 - Math.exp(-TICK / 0.7);
    state.vx += (input.mx * speed - state.vx) * k;
    state.vz += (input.mz * speed - state.vz) * k;
  }
  const { x, z } = state;
  slip(state, (nx, nz) => {
    const r = world.resolve(nx, nz, PLAYER_RADIUS, extra);
    if (!world.hasAt(r.x, r.z) || world.inWater(r.x, r.z) || world.height(r.x, r.z) > state.y + CATCH) return false;
    state.x = r.x;
    state.z = r.z;
    return true;
  });
  state.vy = Math.max(-FALL, state.vy - GRAVITY * TICK);
  state.y += state.vy * TICK;
  const floor = world.height(state.x, state.z);
  if (state.y > floor) return;
  state.y = floor;
  const face = world.face(state.x, state.z);
  // Held against water or a wall there is no further down to go, and they stand where they are.
  const want = span(state.vx, state.vz) * TICK;
  const wedged = want > 0.005 && span(state.x - x, state.z - z) < want * 0.1;
  if (!face || wedged) {
    state.vy = 0;
    return;
  }
  // Keep what runs along the face, lose what runs into it or up it.
  const [gx, gz] = face;
  const steep = gx * gx + gz * gz;
  const into = Math.min(0, (state.vy - state.vx * gx - state.vz * gz) / (steep + 1));
  state.vx += into * gx;
  state.vz += into * gz;
  const up = Math.max(0, state.vx * gx + state.vz * gz) / steep;
  state.vx -= up * gx;
  state.vz -= up * gz;
  const down = state.vx * gx + state.vz * gz;
  const k = Math.min(1, SLIDE / Math.max(1e-6, span(state.vx, state.vz, down)));
  state.vx *= k;
  state.vz *= k;
  state.vy = Math.min(down * k, -GRAVITY * TICK);
}

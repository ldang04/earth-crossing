import type { CollisionWorld } from "./collisionWorld.ts";
import { JOG_SPEED, PLAYER_RADIUS, WALK_SPEED, span } from "./geo.ts";

/** One simulation tick. Client prediction and the server replay the same ticks. */
export const TICK = 1 / 60;

export type MoveInput = {
  /** World-space direction, each quantised to 1/127 so it survives the wire exactly. */
  mx: number;
  mz: number;
  jog: boolean;
};

export type MoveState = { x: number; z: number; vx: number; vz: number; yaw: number };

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
): void {
  const speed = input.jog ? JOG_SPEED : WALK_SPEED;
  const k = 1 - Math.exp(-TICK / 0.09);
  state.vx += (input.mx * speed - state.vx) * k;
  state.vz += (input.mz * speed - state.vz) * k;
  if (span(state.vx, state.vz) < 0.01) {
    state.vx = 0;
    state.vz = 0;
  } else {
    const tryMove = (nx: number, nz: number) => {
      const r = world.resolve(nx, nz, PLAYER_RADIUS, extra);
      if (!world.hasAt(r.x, r.z) || world.inWater(r.x, r.z) || world.ledge(state.x, state.z, r.x, r.z)) return false;
      state.x = r.x;
      state.z = r.z;
      return true;
    };
    const dx = state.vx * TICK;
    const dz = state.vz * TICK;
    // Slide along a shoreline instead of sticking to it.
    if (!tryMove(state.x + dx, state.z + dz) && !tryMove(state.x + dx, state.z)) tryMove(state.x, state.z + dz);
  }
  if (input.mx !== 0 || input.mz !== 0) {
    const want = Math.atan2(input.mx, input.mz);
    let d = want - state.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    state.yaw += d * (1 - Math.exp(-TICK / 0.075));
    state.yaw = Math.atan2(Math.sin(state.yaw), Math.cos(state.yaw));
  }
}

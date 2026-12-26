import type { Side } from "./frontage.ts";

/**
 * How a wall is divided into bays: from its usable width and the storey height, so a narrow house gets one or two
 * and a long block many, in proportion. Facade 1 is a curtain wall, which has its own tight grid.
 */
export function bayRhythm(len: number, storey: number, facade: number): number {
  if (facade === 1) return Math.max(1, Math.round(len / 2.1));
  const bay = Math.min(4.2, Math.max(2.2, storey * 1.05));
  return Math.max(1, Math.round((len - 0.6) / bay));
}

/** Whether bay k of `count` on floor j has a window. Fronts are regular; sides and backs have fewer; party walls none. */
export function opening(side: Side, count: number, j: number, k: number): boolean {
  if (side === "party") return false;
  if (side === "street") return true;
  // Keep the pattern symmetric about the middle of the wall, so a side wall still looks composed.
  const fromMiddle = Math.abs(k - (count - 1) / 2);
  if (side === "rear") return count <= 2 || Math.round(fromMiddle * 2) % 4 < 2;
  return j > 0 && (count <= 2 ? fromMiddle < 1 : Math.round(fromMiddle * 2) % 4 < 2);
}

/** Whether a wall facing (nx, nz) takes direct sun for much of the day. +z is south. */
export function sunny(nx: number, nz: number, lat: number): boolean {
  if (Math.abs(lat) < 23.5) return true;
  const towardsSun = lat > 0 ? nz : -nz;
  return towardsSun > -0.2;
}

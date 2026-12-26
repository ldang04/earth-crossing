import { CHUNK_SIZE } from "./geo.ts";

export const GROUND_SEGS = 64;
export const GROUND_STEP = CHUNK_SIZE / GROUND_SEGS;
export const GROUND_TEX = 512;
export const PLACEMENT_CELLS = 20;

/** Height on the exact triangle the terrain mesh draws, so feet, roads and props never float. */
export function sampleHeightGrid(heights: Float32Array, stride: number, gx: number, gz: number): number {
  const max = stride - 1;
  const fx = Math.max(0, Math.min(max - 1e-4, gx));
  const fz = Math.max(0, Math.min(max - 1e-4, gz));
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const i = iz * stride + ix;
  const h10 = heights[i + 1];
  const h01 = heights[i + stride];
  if (tx + tz <= 1) {
    const h00 = heights[i];
    return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
  }
  const h11 = heights[i + stride + 1];
  return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
}

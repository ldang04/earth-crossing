/** Noon on the first of January 2000, which star positions are counted from. */
const J2000_DAYS = 10957.5;

/**
 * Turns a direction among the stars (x to right ascension 0, z to the north celestial pole) into one over a place
 * (x east, y up, z south), for the evening of a given day. It is always ten at night by the sun there, wherever the
 * people looking at it really are. Nine numbers, row by row.
 */
export function starTurn(lat: number, ms: number, hour = 22): number[] {
  const days = ms / 86_400_000 - J2000_DAYS;
  const turn = ((280.4606 + 0.9856474 * days + (hour - 12) * 15) * Math.PI) / 180;
  const phi = (lat * Math.PI) / 180;
  const [s, c, sp, cp] = [Math.sin(turn), Math.cos(turn), Math.sin(phi), Math.cos(phi)];
  return [-s, c, 0, cp * c, cp * s, sp, sp * c, sp * s, -cp];
}

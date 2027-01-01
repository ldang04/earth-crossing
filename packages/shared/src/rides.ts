/** What people get about on. One simulation tick of riding is in movement.ts, shared by the browser and the room. */
export const RIDE_KINDS = ["bike", "scooter", "tandem"] as const;
export type RideKind = (typeof RIDE_KINDS)[number];

export type Ride = {
  id: string;
  kind: RideKind;
  /** Whoever called for it. Everybody has one at a time, and anybody may borrow it. */
  by: string;
  /** Where it was left. While somebody is on it, it is wherever its driver is. */
  x: number;
  z: number;
  yaw: number;
  /** Front to back. Nobody sits behind an empty front seat. */
  riders: Array<string | null>;
};

export type RideSpec = {
  label: string;
  /** Metres per second, and with Shift held. A jog is 9.5. */
  cruise: number;
  fast: number;
  /** The quickest it comes round, in radians a second, at a crawl. */
  spin: number;
  /** Seconds to get most of the way up to speed. */
  haul: number;
  /** From the middle to the front of the front wheel. */
  reach: number;
  seats: number;
};
export const RIDES: Record<RideKind, RideSpec> = {
  bike: { label: "Bike", cruise: 11, fast: 16, spin: 3.4, haul: 0.55, reach: 0.8, seats: 1 },
  scooter: { label: "Scooter", cruise: 10, fast: 14, spin: 4, haul: 0.4, reach: 0.55, seats: 1 },
  tandem: { label: "Bike for two", cruise: 11, fast: 16, spin: 2.6, haul: 0.75, reach: 1.35, seats: 2 },
};
/** A room keeps this many at once. The oldest one left standing makes way. */
export const MAX_RIDES = 8;
/** How close somebody has to be to climb on. */
export const RIDE_REACH = 3;

export const seatOf = (rides: Iterable<Ride>, player: string): { ride: Ride; seat: number } | null => {
  for (const ride of rides) {
    const seat = ride.riders.indexOf(player);
    if (seat >= 0) return { ride, seat };
  }
  return null;
};
export const parked = (ride: Ride) => ride.riders.every((r) => r === null);

/** What a parked one blocks: a small circle round each wheel, so nobody walks through it. */
export function parkedCircles(rides: Iterable<Ride>): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (const r of rides) {
    if (!parked(r)) continue;
    const d = RIDES[r.kind].reach - 0.25;
    for (const s of RIDES[r.kind].seats > 1 ? [-d, 0, d] : [-d, d]) out.push([r.x + Math.sin(r.yaw) * s, r.z + Math.cos(r.yaw) * s, 0.16]);
  }
  return out;
}

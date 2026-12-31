import { span } from "./geo.ts";
import type { CollisionWorld } from "./collisionWorld.ts";

export const PROP_KINDS = [
  "table", "cake", "balloons", "gift", "bunting",
  "blanket", "basket", "watermelon", "lemonade", "parasol",
  "telescope", "quilt", "moon", "cocoa", "garland",
  "tent", "campfire", "log", "lantern", "marshmallows",
] as const;
export type PropKind = (typeof PROP_KINDS)[number];
/** What the tray offers together. Every kind belongs to exactly one set, and sets can be mixed freely in a room. */
export const PROP_SETS: ReadonlyArray<{ id: string; label: string; kinds: readonly PropKind[] }> = [
  { id: "birthday", label: "Birthday", kinds: ["table", "cake", "balloons", "gift", "bunting"] },
  { id: "picnic", label: "Picnic", kinds: ["blanket", "basket", "watermelon", "lemonade", "parasol"] },
  { id: "stargazing", label: "Stargazing", kinds: ["telescope", "quilt", "moon", "cocoa", "garland"] },
  { id: "camping", label: "Camping", kinds: ["tent", "campfire", "log", "lantern", "marshmallows"] },
];
export const MAX_PROPS = 32;
/** How far from their feet somebody can set a thing down. */
export const PLACE_REACH = 4.5;
export const TABLE_TOP = 0.98;
/** A child must sit wholly inside this circle of the tabletop. */
export const TABLE_FIT = 1.0;

export type Prop = {
  id: string;
  kind: PropKind;
  /** Metres east and south of the room's fixed origin, or of the table's centre in the table's own frame. */
  x: number;
  z: number;
  yaw: number;
  /** The table this stands on. One level only. */
  parent: string | null;
  by: string;
  /** Whether it is burning, for cakes and campfires. */
  lit: boolean;
};

type Spec = {
  radius: number; ground: boolean; tabletop: boolean; solid: Array<[number, number, number]>; label: string;
  /** Lies flat: people walk on it, and other things can be set out on top. */
  rug?: true;
  /** Two posts with something strung between them. Only the posts take up ground. */
  strung?: true;
  /** Wide enough that it has to lean with the ground. */
  leans?: true;
  /** Can be lit and put out. */
  fire?: true;
};
export const PROP_SPECS: Record<PropKind, Spec> = {
  table: { radius: 1.05, ground: true, tabletop: false, solid: [[0, 0, 0.82]], label: "Table" },
  cake: { radius: 0.37, ground: false, tabletop: true, solid: [], label: "Cake", fire: true },
  balloons: { radius: 0.18, ground: true, tabletop: true, solid: [[0, 0, 0.14]], label: "Balloons" },
  gift: { radius: 0.27, ground: true, tabletop: true, solid: [[0, 0, 0.26]], label: "Gift" },
  bunting: { radius: 0.16, ground: true, tabletop: false, solid: [[-1.7, 0, 0.1], [1.7, 0, 0.1]], label: "Bunting", strung: true },
  blanket: { radius: 1.15, ground: true, tabletop: false, solid: [], label: "Blanket", rug: true, leans: true },
  basket: { radius: 0.32, ground: true, tabletop: true, solid: [[0, 0, 0.27]], label: "Basket" },
  watermelon: { radius: 0.32, ground: true, tabletop: true, solid: [[0, 0, 0.26]], label: "Watermelon" },
  lemonade: { radius: 0.26, ground: true, tabletop: true, solid: [[0, 0, 0.22]], label: "Lemonade" },
  parasol: { radius: 0.3, ground: true, tabletop: false, solid: [[0, 0, 0.22]], label: "Parasol" },
  telescope: { radius: 0.55, ground: true, tabletop: false, solid: [[0, 0, 0.42]], label: "Telescope" },
  quilt: { radius: 1.2, ground: true, tabletop: false, solid: [], label: "Star quilt", rug: true, leans: true },
  moon: { radius: 0.24, ground: true, tabletop: true, solid: [[0, 0, 0.2]], label: "Moon lamp" },
  cocoa: { radius: 0.28, ground: true, tabletop: true, solid: [[0, 0, 0.24]], label: "Cocoa" },
  garland: { radius: 0.16, ground: true, tabletop: false, solid: [[-1.7, 0, 0.1], [1.7, 0, 0.1]], label: "Star garland", strung: true },
  tent: { radius: 1.45, ground: true, tabletop: false, solid: [[0, -0.75, 0.8], [0, 0, 0.85], [0, 0.7, 0.8]], label: "Tent", leans: true },
  campfire: { radius: 0.55, ground: true, tabletop: false, solid: [[0, 0, 0.5]], label: "Campfire", fire: true },
  log: { radius: 0.7, ground: true, tabletop: false, solid: [[-0.42, 0, 0.22], [0, 0, 0.22], [0.42, 0, 0.22]], label: "Log seat" },
  lantern: { radius: 0.18, ground: true, tabletop: true, solid: [[0, 0, 0.15]], label: "Lantern" },
  marshmallows: { radius: 0.24, ground: true, tabletop: true, solid: [[0, 0, 0.18]], label: "Marshmallows" },
};

export type PropPose = { x: number; z: number; yaw: number };
export type Refusal = "steep" | "water" | "door" | "wall" | "occupied" | "person" | "table" | "edge" | "far" | "full" | "children" | "permission" | "unknown";
export const REFUSALS: Record<Refusal, string> = {
  steep: "Too steep here. Try flatter ground",
  water: "That’s water",
  door: "Keep the doorway clear",
  wall: "Too close to something",
  occupied: "Something’s already there",
  person: "Someone’s standing there",
  table: "A cake needs a table",
  edge: "Too near the edge",
  far: "Just out of reach",
  full: "That’s every decoration we have",
  children: "Clear the table first",
  permission: "The host is decorating",
  unknown: "Not here",
};

const snap = (v: number, step: number) => Math.round(v / step) * step;

export function worldPose(prop: Pick<Prop, "x" | "z" | "yaw" | "parent">, props: ReadonlyMap<string, Prop>): PropPose {
  const table = prop.parent ? props.get(prop.parent) : undefined;
  if (!table) return { x: prop.x, z: prop.z, yaw: prop.yaw };
  const c = Math.cos(table.yaw);
  const s = Math.sin(table.yaw);
  return { x: table.x + c * prop.x + s * prop.z, z: table.z - s * prop.x + c * prop.z, yaw: table.yaw + prop.yaw };
}

function toLocal(table: Prop, x: number, z: number) {
  const c = Math.cos(table.yaw);
  const s = Math.sin(table.yaw);
  const dx = x - table.x;
  const dz = z - table.z;
  return { x: c * dx - s * dz, z: s * dx + c * dz };
}

/** World-space circles covered by a prop: what blocks feet, and what other props must clear. */
export function footprint(kind: PropKind, pose: PropPose, pad = false): Array<[number, number, number]> {
  const spec = PROP_SPECS[kind];
  const c = Math.cos(pose.yaw);
  const s = Math.sin(pose.yaw);
  const parts = pad && !spec.strung ? [[0, 0, spec.radius]] : spec.solid;
  return parts.map(([x, z, r]) => [pose.x + c * x + s * z, pose.z - s * x + c * z, r]);
}

export function solidCircles(props: ReadonlyMap<string, Prop>): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (const p of props.values()) if (!p.parent) out.push(...footprint(p.kind, p));
  return out;
}

export type Candidate = { kind: PropKind; x: number; z: number; yaw: number; /** Set when moving an existing prop. */ id?: string };
export type Verdict = { ok: boolean; reason: Refusal | null; prop: Pick<Prop, "x" | "z" | "yaw" | "parent">; pose: PropPose };

/**
 * The only placement rule book. The browser runs it for the ghost, and the room server runs it again before
 * committing, so a green ghost and an accepted prop mean the same thing.
 */
export function judge(world: CollisionWorld, props: ReadonlyMap<string, Prop>, want: Candidate, actor: { x: number; z: number; y?: number }, people: ReadonlyArray<{ x: number; z: number }> = []): Verdict {
  const spec = PROP_SPECS[want.kind];
  const yaw = Math.atan2(Math.sin(want.yaw), Math.cos(want.yaw));
  const others = [...props.values()].filter((p) => p.id !== want.id);

  if (spec.tabletop) {
    const table = others.find((p) => p.kind === "table" && span(p.x - want.x, p.z - want.z) < 1.02);
    if (table) {
      const at = toLocal(table, want.x, want.z);
      const local = { x: snap(at.x, 0.025), z: snap(at.z, 0.025), yaw: yaw - table.yaw, parent: table.id };
      const reachMax = TABLE_FIT - spec.radius;
      const d = span(local.x, local.z);
      if (d > reachMax && d < reachMax + 0.25) {
        // Nudge inward instead of refusing a near miss at the rim.
        local.x = Math.trunc((local.x * reachMax) / d / 0.025) * 0.025;
        local.z = Math.trunc((local.z * reachMax) / d / 0.025) * 0.025;
      }
      const pose = worldPose(local, props);
      const fail = (reason: Refusal): Verdict => ({ ok: false, reason, prop: local, pose });
      if (span(actor.x - table.x, actor.z - table.z) > PLACE_REACH + 0.8) return fail("far");
      if (span(local.x, local.z) > reachMax + 1e-6) return fail("edge");
      for (const o of others) if (o.parent === table.id && span(o.x - local.x, o.z - local.z) < spec.radius + PROP_SPECS[o.kind].radius) return fail("occupied");
      if (!want.id && props.size >= MAX_PROPS) return fail("full");
      return { ok: true, reason: null, prop: local, pose };
    }
  }

  const pose = { x: snap(want.x, 0.1), z: snap(want.z, 0.1), yaw };
  const prop = { ...pose, parent: null };
  const fail = (reason: Refusal): Verdict => ({ ok: false, reason, prop, pose });
  if (!spec.ground) return fail("table");
  if (span(actor.x - pose.x, actor.z - pose.z) > PLACE_REACH) return fail("far");
  const circles = footprint(want.kind, pose, true);
  for (const [x, z, r] of circles) {
    if (!world.hasAt(x, z)) return fail("unknown");
    if (world.inWater(x, z)) return fail("water");
    // Hands reach over a kerb or a low ledge, not to the foot of a cliff.
    if (actor.y !== undefined && Math.abs(world.height(x, z) - actor.y) > PLACE_REACH) return fail("far");
    if (world.slope(x, z, Math.max(0.5, r)) > Math.tan((8 * Math.PI) / 180)) return fail("steep");
    if (world.nearDoor(x, z, r + 0.75)) return fail("door");
    if (world.blocked(x, z, r + 0.05)) return fail("wall");
  }
  for (const o of others) {
    // A rug only competes with other rugs.
    if (o.parent || Boolean(PROP_SPECS[o.kind].rug) !== Boolean(spec.rug)) continue;
    for (const [ox, oz, or] of footprint(o.kind, o, true)) for (const [x, z, r] of circles) if (span(ox - x, oz - z) < or + r) return fail("occupied");
  }
  if (!spec.rug) for (const p of people) for (const [x, z, r] of circles) if (span(p.x - x, p.z - z) < r + 0.3) return fail("person");
  if (!want.id && props.size >= MAX_PROPS) return fail("full");
  return { ok: true, reason: null, prop, pose };
}

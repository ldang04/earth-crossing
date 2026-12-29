import { span } from "./geo.ts";
import { describe, expect, it } from "vitest";
import { CollisionWorld, GROUND_SEGS, PROP_KINDS, PROP_SETS, PROP_SPECS, judge, solidCircles, worldPose, type CollisionPayload, type Prop } from "./index.ts";

const flat = (patch: Partial<CollisionPayload> = {}): CollisionPayload => ({
  cx: 0, cz: 0, heights: new Float32Array((GROUND_SEGS + 1) ** 2), waterHeights: null, buildings: [], waters: [], circles: new Float32Array(), doors: new Float32Array(), bridges: new Float32Array(), decks: new Float32Array(), maxSlope: 0, roads: [], ...patch,
});
const worldOf = (p?: Partial<CollisionPayload>) => {
  const w = new CollisionWorld();
  w.add(flat(p));
  return w;
};
const me = { x: 500, z: 500 };
const table: Prop = { id: "t", kind: "table", x: 502, z: 500, yaw: 0.7, parent: null, by: "a", lit: false };
const props = (...list: Prop[]) => new Map(list.map((p) => [p.id, p]));

describe("placement rules", () => {
  it("snaps to a 10 cm grid on open ground", () => {
    const v = judge(worldOf(), props(), { kind: "gift", x: 501.234, z: 500.07, yaw: 0 }, me);
    expect(v.ok).toBe(true);
    expect(v.pose.x).toBeCloseTo(501.2);
    expect(v.pose.z).toBeCloseTo(500.1);
  });
  it("keeps cakes on tables, inside the rim", () => {
    expect(judge(worldOf(), props(), { kind: "cake", x: 501, z: 500, yaw: 0 }, me).reason).toBe("table");
    const v = judge(worldOf(), props(table), { kind: "cake", x: 502.7, z: 500, yaw: 0 }, me);
    expect(v.ok).toBe(true);
    expect(v.prop.parent).toBe("t");
    expect(span(v.prop.x, v.prop.z)).toBeLessThanOrEqual(0.6301);
  });
  it("round-trips a child through its table's frame, so it moves with the table", () => {
    const v = judge(worldOf(), props(table), { kind: "gift", x: 502.3, z: 500.2, yaw: 1 }, me);
    expect(v.pose.x).toBeCloseTo(502.3, 1);
    expect(v.pose.z).toBeCloseTo(500.2, 1);
    const moved = worldPose({ ...v.prop }, props({ ...table, x: 510 }));
    expect(moved.x - v.pose.x).toBeCloseTo(8);
  });
  it("leaves room for a gift and balloons around a centred cake", () => {
    const cake: Prop = { ...table, id: "c", kind: "cake", x: 0, z: 0, yaw: 0, parent: "t" };
    const gift = judge(worldOf(), props(table, cake), { kind: "gift", x: 502.7, z: 500, yaw: 0 }, me);
    expect(gift.ok).toBe(true);
    const all = props(table, cake, { ...cake, id: "g", kind: "gift", ...gift.prop });
    expect(judge(worldOf(), all, { kind: "balloons", x: 501.3, z: 500, yaw: 0 }, me).ok).toBe(true);
  });
  it("puts every decoration in exactly one set", () => {
    expect(PROP_SETS.flatMap((s) => s.kinds).sort()).toEqual([...PROP_KINDS].sort());
    for (const s of PROP_SETS) expect(s.kinds, `${s.label} fits the tray and the number keys`).toHaveLength(5);
    expect(new Set(PROP_KINDS.map((k) => PROP_SPECS[k].label)).size).toBe(PROP_KINDS.length);
  });
  it("lets people and picnics onto a blanket, but not a second blanket", () => {
    const blanket: Prop = { ...table, id: "b", kind: "blanket" };
    const here = { x: 502, z: 500, yaw: 0 };
    expect(solidCircles(props(blanket)), "walked on, not into").toEqual([]);
    expect(judge(worldOf(), props(blanket), { kind: "basket", ...here }, me).ok).toBe(true);
    expect(judge(worldOf(), props({ ...table, kind: "basket" }), { kind: "blanket", ...here }, me).ok, "or slid underneath").toBe(true);
    expect(judge(worldOf(), props(), { kind: "blanket", ...here }, me, [{ x: 502, z: 500 }]).ok).toBe(true);
    expect(judge(worldOf(), props(blanket), { kind: "quilt", ...here }, me).reason).toBe("occupied");
    expect(judge(worldOf(), props(blanket), { kind: "tent", ...here, x: 503 }, me, [{ x: 503, z: 500 }]).reason).toBe("person");
  });
  it("refuses doors, slopes, overlaps, people and distance with a reason", () => {
    const at = { kind: "gift" as const, x: 502, z: 500, yaw: 0 };
    expect(judge(worldOf({ doors: new Float32Array([502.2, 500]) }), props(), at, me).reason).toBe("door");
    const hill = new Float32Array((GROUND_SEGS + 1) ** 2).map((_, i) => (i % (GROUND_SEGS + 1)) * 4);
    expect(judge(worldOf({ heights: hill }), props(), at, me).reason).toBe("steep");
    expect(judge(worldOf(), props({ ...table, x: 502, kind: "gift" }), at, me).reason).toBe("occupied");
    expect(judge(worldOf(), props(), at, me, [{ x: 502, z: 500.2 }]).reason).toBe("person");
    expect(judge(worldOf(), props(), { ...at, x: 508 }, me).reason).toBe("far");
  });
});

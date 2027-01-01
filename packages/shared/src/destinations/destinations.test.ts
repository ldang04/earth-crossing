// The shipping rules for the destination catalog. A broken catalog should fail the build, not the player.
import { describe, expect, it } from "vitest";
import { CATALOG, DESTINATIONS, FAMILIES, SEARCH_PLACEHOLDER, launcherPlaces, matchDestinations } from "./destinations.ts";

describe("destination catalog", () => {
  it("speaks with one voice", () => {
    expect(CATALOG.schemaVersion).toBe(4);
    expect(CATALOG.brand).toBe("Planet Crossing");
    expect(SEARCH_PLACEHOLDER).toBe("Where do you want to go?");
  });

  it("has unique ids, scene keys and thumbnail paths", () => {
    for (const key of ["id", "sceneKey"] as const) expect(new Set(DESTINATIONS.map((d) => d[key])).size).toBe(DESTINATIONS.length);
    expect(new Set(DESTINATIONS.map((d) => d.thumbnail.src)).size).toBe(DESTINATIONS.length);
    for (const d of DESTINATIONS) {
      expect(d.thumbnail.src).toBe(`/destinations/${d.id}.webp`);
      expect(d.sceneKey).toMatch(/^landmarks\//);
    }
  });

  it("features nine built destinations, each in a slot of its own", () => {
    const { places, slots } = CATALOG.launcher;
    expect(places.length).toBe(slots.length);
    expect(new Set(places).size).toBe(places.length);
    expect(Object.keys(CATALOG.launcher.silhouettes).sort()).toEqual([...places].sort());
    expect(launcherPlaces().map((d) => d.id)).toEqual(places);
  });

  it("keeps slots and thumbnails drawable", () => {
    const { stage, slots } = CATALOG.launcher;
    expect(new Set(slots.map((s) => s.key)).size).toBe(slots.length);
    for (const slot of slots) {
      expect(slot.x).toBeGreaterThan(0);
      expect(slot.x).toBeLessThan(stage[0]);
      expect(slot.y).toBeGreaterThan(0);
      expect(slot.y).toBeLessThan(stage[1]);
    }
    for (const d of DESTINATIONS) for (const p of d.thumbnail.objectPositionPct) { expect(p).toBeGreaterThanOrEqual(0); expect(p).toBeLessThanOrEqual(100); }
  });

  it("gives every featured destination its own uneven outline of five to eight hills", () => {
    const seen = new Set<string>();
    for (const d of launcherPlaces()) {
      const s = CATALOG.launcher.silhouettes[d.id];
      expect(s, d.id).toBeDefined();
      seen.add(JSON.stringify(s.lobes));
      const angles = s.lobes.map(([deg]) => deg);
      expect([...angles].sort((a, b) => a - b)).toEqual(angles);
      const n = s.lobes.length;
      const hills = s.lobes.filter(([, r], i) => r > s.lobes[(i + n - 1) % n][1] && r > s.lobes[(i + 1) % n][1]).length;
      expect(hills, d.id).toBeGreaterThanOrEqual(5);
      expect(hills, d.id).toBeLessThanOrEqual(8);
    }
    expect(seen.size).toBe(launcherPlaces().length);
  });

  it("keeps every destination locatable and honestly staged", () => {
    for (const d of DESTINATIONS) {
      expect(FAMILIES).toContain(d.family);
      expect(Math.abs(d.locator.lat)).toBeLessThanOrEqual(85);
      expect(Math.abs(d.locator.lon)).toBeLessThanOrEqual(180);
      expect(d.countryCode).toMatch(/^[A-Z]{2}$/);
      expect(["planned", "review", "ready"]).toContain(d.status);
      // Nobody spawns at the locator: a destination is only ready once somebody authored where you arrive.
      if (d.status === "ready") expect(d.arrival).not.toBeNull();
      if (d.arrival) {
        expect(Math.abs(d.arrival.lat)).toBeLessThanOrEqual(85);
        expect(Math.abs(d.arrival.lon)).toBeLessThanOrEqual(180);
        expect(d.arrival.eyeHeightM).toBeGreaterThan(0.5);
        expect(d.arrival.eyeHeightM).toBeLessThan(10);
        expect(d.arrival.fovDeg).toBeGreaterThan(20);
        expect(d.arrival.fovDeg).toBeLessThan(110);
      }
      expect(d.recognitionChecks.length).toBeGreaterThanOrEqual(3);
      expect(d.shotBrief.length).toBeGreaterThan(10);
    }
  });

  it("finds curated places by name and alias, and never hijacks addresses", () => {
    expect(matchDestinations("eiffel").map((d) => d.id)).toEqual(["eiffel-tower"]);
    expect(matchDestinations("Senbon Torii").map((d) => d.id)).toEqual(["fushimi-inari"]);
    expect(matchDestinations("ISLA DE PASCUA").map((d) => d.id)).toEqual(["easter-island"]);
    expect(matchDestinations("colosseo").map((d) => d.id)).toEqual(["colosseum"]);
    expect(matchDestinations("141 Broadway, New York")).toEqual([]);
    expect(matchDestinations("35.0037, 135.7788")).toEqual([]);
    expect(matchDestinations("pi")).toEqual([]);
  });
});

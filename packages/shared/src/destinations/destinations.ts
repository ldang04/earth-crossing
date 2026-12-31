// The curated destination catalog. One copy, read by the launcher, the search, the server and the release check, so
// nothing can drift. Each place describes itself in packages/places/<id>/place.json, and catalog.json holds the brand and
// the nine places the launcher pictures; this module types both and answers common questions about them.
// The locator is an approximate landmark focus for finding the site. Nobody ever spawns at the locator: rooms open at
// the separately authored arrival once a destination is ready.
import { PLACES } from "../../../places/.generated/places.ts";
import raw from "./catalog.json" with { type: "json" };

/** The seven structural families a scene record can belong to. */
export const FAMILIES = ["single", "open-structure", "route", "ensemble", "complex", "landscape", "relief"] as const;
export type Family = (typeof FAMILIES)[number];

/** planned: authoring not finished. review: built, awaiting approval. ready: playable by the public. */
export type DestinationStatus = "planned" | "review" | "ready";

export type Arrival = {
  lat: number;
  lon: number;
  /** Clockwise from true north. */
  yawDeg: number;
  /** Positive upward. */
  pitchDeg: number;
  /** Vertical field of view. */
  fovDeg: number;
  /** Above the ground at the arrival point. */
  eyeHeightM: number;
};

export type Destination = {
  id: string;
  label: string;
  site: string;
  countryCode: string;
  aliases: string[];
  family: Family;
  locator: { lat: number; lon: number; reference: string };
  sceneKey: string;
  arrival: Arrival | null;
  shotBrief: string;
  recognitionChecks: string[];
  thumbnail: { src: string; objectPositionPct: [number, number] };
  status: DestinationStatus;
};

/** Where a picture sits on the launcher's stage: its centre in design pixels, its scale, and the lean of its caption. */
export type LauncherSlot = { key: string; x: number; y: number; scale: number; tiltDeg: number };

/** A destination's own hand-shaped outline: a box, and how far the edge reaches at each angle, hills and hollows in turn. */
export type Silhouette = { w: number; h: number; lobes: [deg: number, reach: number][] };

export type DestinationCatalog = {
  schemaVersion: number;
  brand: string;
  searchPlaceholder: string;
  launcher: {
    stage: [width: number, height: number];
    slots: LauncherSlot[];
    silhouettes: Record<string, Silhouette>;
    /** The featured destinations, one for each slot in turn. Every other place is found by searching or walking. */
    places: string[];
  };
};

export const CATALOG = raw as unknown as DestinationCatalog;
export const BRAND = CATALOG.brand;
export const SEARCH_PLACEHOLDER = CATALOG.searchPlaceholder;
export const DESTINATIONS = PLACES as Destination[];

const byId = new Map(DESTINATIONS.map((d) => [d.id, d]));
export const destinationById = (id: string): Destination | undefined => byId.get(id);

/** The launcher's nine featured places, in the authored slot order. */
export const launcherPlaces = (): Destination[] => CATALOG.launcher.places.map((id) => byId.get(id)!);

/** The accessible name of a destination button, like "Visit Easter Island, Ahu Tongariki, Rapa Nui". */
export const visitLabel = (d: Destination) => `Visit ${d.label}, ${d.site}`;

/**
 * Whether a query plainly asks for a curated destination, for showing it beside ordinary search results.
 * Matches the label, site and aliases, ignoring case and accents. Never fires on coordinates or street addresses.
 */
export function matchDestinations(query: string): Destination[] {
  const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const q = fold(query);
  if (q.length < 3 || /\d/.test(q)) return [];
  return DESTINATIONS.filter((d) => [d.label, d.site, ...d.aliases].some((name) => { const n = fold(name); return n.includes(q) || q.includes(n); })).slice(0, 5);
}

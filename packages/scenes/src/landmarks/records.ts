import { MODULES } from "../../../places/.generated/records.ts";
import { PLACES_STAMP } from "../../../places/.generated/places.ts";
import { GENERATOR_VERSION } from "../version.ts";
import type { LandmarkRecord, Landscape } from "./types.ts";

type Module = { record: LandmarkRecord; landscape?: Landscape };
const modules = MODULES as Record<string, Module>;

/** Every authored landmark, from packages/places. A chunk finds its own by where it is, so nothing else needs to know their names. */
export const RECORDS: LandmarkRecord[] = Object.values(modules).map((m) => m.record);

/** Country with its own colours and air, found by where it lies. */
export const LANDSCAPES: Landscape[] = Object.values(modules).flatMap((m) => m.landscape ?? []);

/** The record behind a destination. */
export const recordOf = (placeId: string): LandmarkRecord | undefined => modules[placeId]?.record;

/** Two people see the same world only when both the builder and the list of places match, so a room asks for this. */
export const WORLD_VERSION = `${GENERATOR_VERSION}.${PLACES_STAMP}`;

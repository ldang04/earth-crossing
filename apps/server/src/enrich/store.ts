import { access, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** Where published enrichment lives. Each version is a directory that is written once and then only read. */
export const ENRICH_ROOT = fileURLToPath(new URL("../../.cache/enrich", import.meta.url));
export const YEAR = 2023;
export const EXTRACTOR = 1;

/** Estimates are keyed by Overture building id, so they belong to the release they were extracted from. */
export const enrichVersion = (release: string) => `obt${YEAR}-x${EXTRACTOR}-${release}`;

/** The version a new room should pin, or null when enrichment is switched off or nothing was published. */
export async function availableEnrich(release: string): Promise<string | null> {
  if (process.env.SOMEWHERE_ENRICH === "off") return null;
  const version = enrichVersion(release);
  return access(`${ENRICH_ROOT}/${version}/heights`).then(
    () => version,
    () => null,
  );
}

/** A published tile, or null when this version has nothing there. */
export function heightsTile(version: string, x: number, y: number): Promise<Buffer | null> {
  return readFile(`${ENRICH_ROOT}/${version}/heights/${x}-${y}.json.gz`).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
}

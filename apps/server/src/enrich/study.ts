import { gzipSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** Reference records for studies, one JSON file per study, never read in production. */
export const STUDY_ROOT = fileURLToPath(new URL("../../.cache/study", import.meta.url));
const NAME = /^[a-z0-9-]{1,40}$/;

/**
 * The study a new room opens under, from SOMEWHERE_STUDY: `hide=roofShape,wallColour` hides those recorded fields,
 * `records=<name>` adds the reference records in .cache/study/<name>.json, and both may be joined with `;`.
 * Production rooms never carry one.
 */
export function currentStudy(env = process.env): string | null {
  if (env.NODE_ENV === "production") return null;
  const spec = env.SOMEWHERE_STUDY?.trim();
  return spec ? spec : null;
}

/** The records a study names, gzipped as the room's tiles are, or null when it names none. */
export async function studyRecords(spec: string | null): Promise<Buffer | null> {
  const name = spec?.split(";").map((p) => p.trim()).find((p) => p.startsWith("records="))?.slice("records=".length);
  if (!name) return null;
  if (!NAME.test(name)) throw new Error("bad study name");
  return gzipSync(await readFile(`${STUDY_ROOT}/${name}.json`));
}

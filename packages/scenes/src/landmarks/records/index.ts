import type { LandmarkRecord, Landscape } from "../types.ts";
import { colosseum } from "./colosseum.ts";
import { columbia } from "./columbia.ts";
import { eiffel } from "./eiffel.ts";
import { inari } from "./inari.ts";
import { kremlin } from "./kremlin.ts";
import { grandCanyon, mather } from "./mather.ts";
import { pisa } from "./pisa.ts";
import { taj } from "./taj.ts";
import { tongariki } from "./tongariki.ts";

/** Every authored landmark. Order means nothing: they are found by where they are. */
export const RECORDS: LandmarkRecord[] = [columbia, tongariki, pisa, mather, inari, eiffel, taj, kremlin, colosseum];

/** Country whose bedrock is known well enough to colour. */
export const LANDSCAPES: Landscape[] = [grandCanyon];

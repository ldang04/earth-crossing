import { buildCollision, pinFootprints, pinTileTemplate } from "@somewhere/scenes";
import type { WorldOrigin, WorldPins } from "@somewhere/shared";
import { PORT } from "./port.ts";

export type BuildRequest = { id: number; cx: number; cz: number; origin: WorldOrigin; pins: WorldPins };

// One at a time: the pinned maps belong to the room being built.
let chain = Promise.resolve();
process.on("message", (m: BuildRequest) => {
  chain = chain.then(async () => {
    try {
      pinTileTemplate(m.pins.template);
      pinFootprints(m.pins.footprints && `http://127.0.0.1:${PORT}/api/footprints/${m.pins.footprints}`, m.pins.enrich, m.pins.study ?? null);
      process.send!({ id: m.id, payload: await buildCollision(m.cx, m.cz, m.origin) });
    } catch (e) {
      process.send!({ id: m.id, error: e instanceof Error ? e.message : "build failed" });
    }
  });
});
process.on("disconnect", () => process.exit(0));

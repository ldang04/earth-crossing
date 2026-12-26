import { buildChunk, buildFarRelief, pinFootprints, pinTileTemplate, transferListFor } from "@somewhere/scenes";
import type { WorldOrigin, WorldPins } from "@somewhere/shared";

export type WorkerRequest =
  | { type: "chunk"; id: number; cx: number; cz: number; origin: WorldOrigin; pins: WorldPins }
  | { type: "far"; id: number; x: number; z: number; origin: WorldOrigin };

const scope = self as unknown as DedicatedWorkerGlobalScope;

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const m = event.data;
  try {
    if (m.type === "chunk") {
      pinTileTemplate(m.pins.template);
      pinFootprints(m.pins.footprints && `${location.origin}/api/footprints/${m.pins.footprints}`, m.pins.enrich, m.pins.study ?? null);
      const payload = await buildChunk(m.cx, m.cz, m.origin);
      scope.postMessage({ type: "chunk", id: m.id, payload }, transferListFor(payload));
    } else {
      const heights = await buildFarRelief(m.origin, m.x, m.z);
      scope.postMessage({ type: "far", id: m.id, x: m.x, z: m.z, heights }, [heights.buffer]);
    }
  } catch (error) {
    scope.postMessage({ type: "error", id: m.id, error: error instanceof Error ? error.message : String(error) });
  }
};

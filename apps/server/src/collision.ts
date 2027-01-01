import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { CollisionPayload, WorldOrigin, WorldPins } from "@somewhere/shared";

export type BuildChunk = (cx: number, cz: number, origin: WorldOrigin, pins: WorldPins) => Promise<CollisionPayload>;

/** Online, the server is plain JavaScript in two files. Everywhere else it runs from source. */
const bundled = import.meta.url.endsWith(".js");

let builder: ChildProcess | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (p: CollisionPayload) => void; reject: (e: Error) => void }>();

function start(): ChildProcess {
  // "advanced" keeps typed arrays intact between the processes.
  const child = fork(fileURLToPath(new URL(bundled ? "./collisionBuilder.js" : "./collisionBuilder.ts", import.meta.url)), { execArgv: bundled ? [] : ["--import", "tsx"], serialization: "advanced" });
  child.on("message", (m: { id: number; payload?: CollisionPayload; error?: string }) => {
    const job = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.payload) job?.resolve(m.payload);
    else {
      console.warn("street build failed, will retry:", m.error);
      job?.reject(new Error(m.error));
    }
  });
  child.on("exit", (code) => {
    if (builder === child) builder = null;
    if (waiting.size) console.warn(`street builder stopped (${code}), restarting`);
    for (const job of waiting.values()) job.reject(new Error("builder stopped"));
    waiting.clear();
  });
  return child;
}

/** Street geometry is heavy, so it is built in its own process and rooms keep ticking. */
export const buildOffThread: BuildChunk = (cx, cz, origin, pins) =>
  new Promise((resolve, reject) => {
    builder ??= start();
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    builder.send({ id, cx, cz, origin, pins });
  });

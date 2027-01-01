// The public front door. Cloudflare serves the site itself; only live requests go on to the room server, which runs in
// one container on Cloudflare. It starts when somebody needs it, and stops, costing nothing, once everyone has gone.
import { DurableObject } from "cloudflare:workers";

const HOME = "planetcrossing.xyz";
/** Older addresses. Invite links sent from them still work, because browsers carry the #join part along. */
const MOVED = new Set(["www.planetcrossing.xyz", "planet-crossing.warrensandbox.fyi"]);

const PORT = 8790;
/** How long the room server stays up after the last visitor has gone. */
const IDLE = 5 * 60_000;
/** Cloudflare does not count an open connection as a sign of life, so somebody has to look whether anyone is there. */
const LOOK = 60_000;
/** Processing is billed only while it is used, so a whole processor costs nothing extra between streets. */
const SIZE = { vcpu: 1, memoryMib: 1024, diskMb: 2000 };

/** Keeps the one room server. Every room lives in its memory, so there is never a second. */
export class Rooms extends DurableObject {
  #waking;
  #ready = false;

  constructor(ctx, env) {
    super(ctx, env);
    // Publishing restarts this object, and the timeout does not outlive it.
    if (ctx.container.running) ctx.blockConcurrencyWhile(() => ctx.container.setInactivityTimeout(IDLE));
  }

  async fetch(request) {
    const { container } = this.ctx;
    const url = new URL(request.url);
    // Neither asking how it is nor an old footprint ticket is a reason to start it.
    if (url.pathname === "/api/health") return Response.json({ ok: true, awake: container.running });
    if (url.pathname.startsWith("/api/footprints/") && !container.running) return new Response("Not found", { status: 404 });
    if (!this.#ready || !container.running) await (this.#waking ??= this.#wake().finally(() => (this.#waking = undefined)));
    if (url.pathname === "/ws") await this.ctx.storage.setAlarm(Date.now() + LOOK);
    url.protocol = "http:";
    url.host = "rooms";
    const onward = new Request(url, request);
    onward.headers.delete("host");
    return container.getTcpPort(PORT).fetch(onward);
  }

  /** Looking is itself a sign of life. It goes on for as long as anyone is connected, and then the idle time runs out. */
  async alarm() {
    const { container } = this.ctx;
    if (!container.running) return;
    const visitors = await container.getTcpPort(PORT).fetch("http://rooms/api/health", { signal: AbortSignal.timeout(5000) }).then((r) => r.json()).then((h) => h.visitors, () => 1);
    if (visitors) await this.ctx.storage.setAlarm(Date.now() + LOOK);
  }

  async #wake() {
    const { container } = this.ctx;
    this.#ready = false;
    const image = container.images.rooms;
    if (container.running) {
      // Left over from before the site was last published. Its world may differ from the one browsers now have.
      const now = await container.inspect();
      if (now?.image && now.image !== image) await container.destroy();
    }
    if (!container.running) container.start({ image, instance: SIZE, enableInternet: true });
    await container.setInactivityTimeout(IDLE);
    for (let i = 0; ; i++) {
      const up = await container.getTcpPort(PORT).fetch("http://rooms/api/health", { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false);
      if (up) break;
      if (i > 150) throw new Error("The room server did not start");
      await scheduler.wait(100);
    }
    this.#ready = true;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    // Copying an invite link only works on a secure page.
    if (url.protocol === "http:" || MOVED.has(url.hostname)) {
      url.protocol = "https:";
      if (MOVED.has(url.hostname)) url.hostname = HOME;
      return Response.redirect(url.href, 301);
    }
    if (pathname === "/") return env.ASSETS.fetch(request);
    // Anything else would start the room server for a passing robot.
    const live = pathname === "/ws" ? request.headers.get("upgrade") === "websocket" : /^\/api\/(health$|geocode$|footprints\/)/.test(pathname);
    if (!live) return new Response("Not found", { status: 404 });
    try {
      return await env.ROOMS.getByName("rooms").fetch(request);
    } catch {
      return Response.json({ error: "Planet Crossing is asleep", results: [] }, { status: 503 });
    }
  },
};

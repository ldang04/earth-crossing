// The public front door. Cloudflare serves the site itself; only live requests go on, through the tunnel, to the room
// server. When that machine is off, they get a plain answer instead of a Cloudflare error page.
const HOME = "planetcrossing.xyz";
/** Older addresses. Invite links sent from them still work, because browsers carry the #join part along. */
const MOVED = new Set(["www.planetcrossing.xyz", "planet-crossing.warrensandbox.fyi"]);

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
    if (pathname !== "/ws" && !pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    const response = await fetch(request);
    // 502 is also the room server's own answer when a search fails, so only Cloudflare's page is replaced.
    if (response.status >= 502 && !response.headers.get("content-type")?.includes("json")) return Response.json({ error: "Planet Crossing is asleep", results: [] }, { status: 503 });
    return response;
  },
};

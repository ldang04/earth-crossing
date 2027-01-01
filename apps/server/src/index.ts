import http from "node:http";
import { parseCoordinateQuery, type PlaceHit } from "@somewhere/shared";
import { serveFootprints, warmFootprints } from "./footprints.ts";
import { perVisitor, visitor } from "./limits.ts";
import { PORT } from "./port.ts";
import { attachRooms } from "./rooms.ts";
import { siteFrom } from "./site.ts";

const PHOTON = "https://photon.komoot.io/api/";
const NOMINATIM = "https://nominatim.openstreetmap.org/search";

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    state?: string;
    county?: string;
    country?: string;
    countrycode?: string;
    type?: string;
    osm_id?: number;
    osm_type?: string;
    osm_key?: string;
  };
};

function send(res: http.ServerResponse, status: number, body: unknown) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
  });
  res.end(json);
}

function normalizePhoton(feature: PhotonFeature, index: number): PlaceHit | null {
  const coords = feature.geometry?.coordinates;
  if (!coords) return null;
  const [lon, lat] = coords;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const p = feature.properties ?? {};
  const street = p.street ? `${p.street}${p.housenumber ? ` ${p.housenumber}` : ""}` : "";
  const primary = p.name || street || p.city || "Unnamed place";
  const region = [p.city && p.city !== primary ? p.city : null, p.state || p.county, p.country].filter(Boolean).join(", ");
  return {
    id: `${p.osm_type ?? "p"}-${p.osm_id ?? index}-${lat.toFixed(5)}-${lon.toFixed(5)}`,
    label: primary,
    detail: [p.osm_key === "railway" ? "Station" : p.osm_key === "aeroway" ? "Airport" : null, region || p.countrycode || "Earth"].filter(Boolean).join(" · "),
    lat,
    lon,
    kind: p.type || "place",
    short: [p.name || p.street || p.city || "Planet Crossing", p.city && p.city !== p.name ? p.city : p.country].filter(Boolean).join(", "),
  };
}

async function geocode(query: string): Promise<PlaceHit[]> {
  const coords = parseCoordinateQuery(query);
  if (coords) {
    return [
      {
        id: `coord-${coords.lat}-${coords.lon}`,
        label: `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`,
        detail: "Coordinates",
        lat: coords.lat,
        lon: coords.lon,
        kind: "coordinate",
        short: "Planet Crossing",
      },
    ];
  }

  try {
    const url = `${PHOTON}?q=${encodeURIComponent(query)}&limit=9&lang=en`;
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "SomewhereWalk/0.1 (local development)",
      },
    });
    if (!response.ok) {
      throw new Error(`Photon returned ${response.status}`);
    }
    const data = (await response.json()) as { features?: PhotonFeature[] };
    const features = data.features ?? [];
    const centre = (f: PhotonFeature) => f.properties?.osm_type === "N" && f.properties.osm_key === "place";
    const near = (a: PhotonFeature, b: PhotonFeature) => {
      const [x, y] = a.geometry?.coordinates ?? [0, 0];
      const [u, v] = b.geometry?.coordinates ?? [90, 90];
      return Math.abs(x - u) < 0.5 && Math.abs(y - v) < 0.35;
    };
    // An area often shares its town centre's name, give or take a "City of". Keep the centre, in the area's place.
    for (const [i, f] of features.entries()) {
      if (f.properties?.osm_type !== "R") continue;
      const j = features.findIndex((g) => centre(g) && g.properties?.name && f.properties?.name?.includes(g.properties.name) && near(f, g));
      if (j < 0) continue;
      if (j > i) features[i] = features[j];
      features[Math.max(i, j)] = {};
    }
    const hits: PlaceHit[] = [];
    for (const [index, feature] of features.entries()) {
      const hit = normalizePhoton(feature, index);
      if (hit) hits.push(hit);
    }
    // Big stations and campuses appear once per platform or gate. One of each is enough.
    const distinct = hits.filter((h, i) => !hits.slice(0, i).some((o) => o.label === h.label && Math.abs(o.lat - h.lat) < 0.02 && Math.abs(o.lon - h.lon) < 0.02));
    if (distinct.length > 0) return distinct.slice(0, 6);
  } catch {
    // Photon is the primary keyless geocoder; Nominatim is the fallback.
  }
  return searchNominatim(query);
}

async function searchNominatim(query: string): Promise<PlaceHit[]> {
  const url = `${NOMINATIM}?format=jsonv2&limit=6&q=${encodeURIComponent(query)}`;
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "SomewhereWalk/0.1 (local development)",
    },
  });
  if (!response.ok) {
    throw new Error(`Nominatim returned ${response.status}`);
  }
  const data = (await response.json()) as Array<{
    place_id?: number;
    display_name?: string;
    lat?: string;
    lon?: string;
    type?: string;
  }>;
  return data.flatMap((item, index) => {
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const label = item.display_name?.split(",")[0]?.trim() || "Unnamed place";
    return [
      {
        id: `n-${item.place_id ?? index}-${lat.toFixed(5)}-${lon.toFixed(5)}`,
        label,
        detail: item.display_name || "Earth",
        lat,
        lon,
        kind: item.type || "place",
        short: /^\d+\w?$/.test(label) ? "Planet Crossing" : label,
      },
    ];
  });
}

/** The free geocoders ask for restraint, and typing a name takes a handful of searches. */
const maySearch = perVisitor(30, 1);

/** `pnpm party` serves the built site from here too, so friends need only one address. */
const site = process.env.SOMEWHERE_SITE ? siteFrom(process.env.SOMEWHERE_SITE) : null;

const server = http.createServer(async (req, res) => {
  if (!req.url) {
    send(res, 400, { error: "Missing URL" });
    return;
  }
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,OPTIONS",
    });
    res.end();
    return;
  }
  if (url.pathname === "/api/health") {
    send(res, 200, { ok: true, visitors: visitors() });
    return;
  }
  if (url.pathname.startsWith("/api/footprints/")) return serveFootprints(url.pathname, res);
  if (url.pathname === "/api/geocode") {
    const q = (url.searchParams.get("q") ?? "").trim();
    if (q.length < 2) {
      send(res, 200, { results: [] });
      return;
    }
    if (!maySearch(visitor(req))) {
      send(res, 429, { error: "Too many searches", results: [] });
      return;
    }
    try {
      const results = await geocode(q);
      send(res, 200, { results });
    } catch (error) {
      send(res, 502, { error: error instanceof Error ? error.message : "Geocoder failed", results: [] });
    }
    return;
  }
  if (site?.(url.pathname, req, res)) return;
  send(res, 404, { error: "Not found" });
});

const visitors = attachRooms(server);
server.listen(PORT, process.env.SOMEWHERE_HOST, () => {
  warmFootprints();
  console.log(`Planet Crossing listening on http://localhost:${PORT}`);
});

// As the only program in a container, it would otherwise ignore a request to stop.
process.on("SIGTERM", () => process.exit(0));

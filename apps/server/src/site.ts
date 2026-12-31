import { createReadStream, readdirSync, statSync } from "node:fs";
import type http from "node:http";
import { extname, join, relative, sep } from "node:path";

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".json": "application/json", ".ico": "image/x-icon", ".wasm": "application/wasm" };

/**
 * Hands out the built site, for `pnpm party`. The files are listed once at the start and only those can ever be asked for,
 * so no address, however it is spelled, reaches anything else on this computer.
 */
export function siteFrom(folder: string) {
  const files = new Map<string, string>();
  for (const f of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!f.isFile() || f.name.startsWith(".") || !TYPES[extname(f.name)]) continue;
    const path = join(f.parentPath, f.name);
    files.set(`/${relative(folder, path).split(sep).join("/")}`, path);
  }
  const index = files.get("/index.html");
  if (!index) throw new Error(`There is no built site in ${folder}. Run pnpm build first.`);
  files.set("/", index);
  return (pathname: string, req: http.IncomingMessage, res: http.ServerResponse): boolean => {
    const path = files.get(pathname);
    if (!path || (req.method !== "GET" && req.method !== "HEAD")) return false;
    res.writeHead(200, {
      "content-type": TYPES[extname(path)],
      "content-length": statSync(path).size,
      // Vite names these after what is in them, so they never change.
      "cache-control": pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
      "x-content-type-options": "nosniff",
    });
    if (req.method === "HEAD") res.end();
    else createReadStream(path).on("error", () => res.destroy()).pipe(res);
    return true;
  };
}

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { siteFrom } from "./site.ts";

const home = mkdtempSync(join(tmpdir(), "party-"));
mkdirSync(join(home, "dist/assets"), { recursive: true });
writeFileSync(join(home, "secret.json"), "secret");
writeFileSync(join(home, "dist/index.html"), "<p>hello</p>");
writeFileSync(join(home, "dist/assets/a.js"), "1");
writeFileSync(join(home, "dist/.env"), "secret");
const site = siteFrom(join(home, "dist"));
const server = http.createServer((req, res) => void (site(new URL(req.url!, "http://x").pathname, req, res) || res.writeHead(404).end()));
let port = 0;
beforeAll(() => new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => { port = (server.address() as { port: number }).port; ok(); })));
afterAll(() => void server.close());
/** Sends the path exactly as written; fetch would tidy the dots away. */
const ask = (path: string, method = "GET") => new Promise<{ status: number; body: string }>((ok, no) => http.request({ port, host: "127.0.0.1", path, method }, (res) => { let body = ""; res.on("data", (d) => (body += d)).on("end", () => ok({ status: res.statusCode!, body })); }).on("error", no).end());

it("serves the site it was given", async () => {
  expect(await ask("/")).toEqual({ status: 200, body: "<p>hello</p>" });
  expect(await ask("/assets/a.js")).toEqual({ status: 200, body: "1" });
});
it("serves nothing else, however it is asked", async () => {
  for (const path of ["/../secret.json", "/%2e%2e/secret.json", "/..%2fsecret.json", "/assets/../../secret.json", "/.env", "/assets/", "/nothing", "/%00", "//etc/passwd"]) expect((await ask(path)).status, path).toBe(404);
  expect((await ask("/", "POST")).status).toBe(404);
});

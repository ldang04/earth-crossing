// Puts the room server online: the server, the tunnel to it, and a request to macOS not to doze off meanwhile.
// It lasts until Ctrl+C. The site itself is on Cloudflare and stays up either way.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
// A port of its own, so `pnpm dev` can run beside it, and only this machine can reach it directly.
const env = { ...process.env, NODE_ENV: "production", SOMEWHERE_SERVER_PORT: "8790", SOMEWHERE_HOST: "127.0.0.1", SOMEWHERE_BEHIND_CLOUDFLARE: "1" };
delete env.SOMEWHERE_STUDY;

let closing = false;
const running = new Map();
function run(name, command, args, options = {}) {
  const child = spawn(command, args, { stdio: "inherit", ...options });
  running.set(name, child);
  // The tunnel reports a dropped request with its whole address, and that would write down what somebody searched for.
  if (child.stderr) createInterface({ input: child.stderr }).on("line", (line) => console.error(line.replace(/\?\S*/g, "")));
  child.on("error", (e) => console.error(`${name}: ${e.message}`));
  child.on("close", (code) => {
    if (closing) return;
    console.error(`${name} stopped (${code}). Starting it again.`);
    setTimeout(() => !closing && run(name, command, args, options), 2000);
  });
}
function close() {
  closing = true;
  for (const child of running.values()) child.kill();
}
process.on("SIGINT", close);
process.on("SIGTERM", close);
process.on("SIGHUP", close);

run("server", process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: at("../apps/server"), env });
run("tunnel", "cloudflared", ["tunnel", "--no-autoupdate", "--config", at("tunnel.yml"), "run"], { stdio: ["ignore", "inherit", "pipe"] });
if (process.platform === "darwin") run("awake", "caffeinate", ["-i", "-w", String(process.pid)]);

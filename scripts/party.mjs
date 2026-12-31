// Plays with friends from this computer, with no hosting: `pnpm party` for the same Wi-Fi, `pnpm party --online` for anywhere.
// It builds the site and serves only that. The development server is never shared, because it can hand out project files.
import { spawn, spawnSync } from "node:child_process";
import { networkInterfaces } from "node:os";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const online = process.argv.includes("--online");
const port = process.env.PARTY_PORT ?? "8800";
const windows = process.platform === "win32";
if (Number(process.versions.node.split(".")[0]) < 22) stop(`This needs Node.js 22 or newer. You have ${process.versions.node}.`);
if (online && spawnSync("cloudflared", ["--version"]).error) stop("Playing online needs cloudflared, which is free and needs no account.\nOn a Mac: brew install cloudflared\nElsewhere: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/");

function stop(text) {
  console.error(text);
  process.exit(1);
}

console.log("Building the world. This takes a moment…");
const built = spawnSync("pnpm", ["build"], { cwd: root, stdio: ["ignore", "ignore", "inherit"], shell: windows });
if (built.status !== 0) stop("The build failed, so there is nothing to share yet. Run pnpm build to see why.");

const env = { ...process.env, NODE_ENV: "production", SOMEWHERE_SERVER_PORT: port, SOMEWHERE_SITE: `${root}apps/web/dist` };
delete env.SOMEWHERE_STUDY;
delete env.SOMEWHERE_BEHIND_CLOUDFLARE;
// Online, only the tunnel may reach the server, and only the tunnel can say who is behind it.
if (online) Object.assign(env, { SOMEWHERE_HOST: "127.0.0.1", SOMEWHERE_BEHIND_CLOUDFLARE: "1" });
else env.SOMEWHERE_HOST = "0.0.0.0";

const running = [];
let closing = false;
function run(command, args, options) {
  const child = spawn(command, args, options);
  running.push(child);
  child.on("close", (code) => {
    if (closing) return;
    console.error(`\n${command === process.execPath ? "The room server" : command} stopped (${code}), so the party is over. Is port ${port} already in use?`);
    close(1);
  });
  return child;
}
function close(code = 0) {
  if (closing) return;
  closing = true;
  for (const child of running) child.kill();
  process.exitCode = code;
}
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => close());

run(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: `${root}apps/server`, env, stdio: ["ignore", "ignore", "inherit"] });
for (let i = 0; ; i++) {
  if (closing) break;
  const up = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false);
  if (up) break;
  if (i > 60) stop("The room server did not start.");
  await new Promise((r) => setTimeout(r, 500));
}
const rules = "Open it, make a doll, choose a place, and read your friends the room code. Up to four in a room.\nKeep this window open. Ctrl+C ends the party and every room in it.";
if (closing) {
  // Something above has already said why.
} else if (online) {
  // An empty config, so a tunnel somebody already has on this computer is left alone.
  const tunnel = run("cloudflared", ["tunnel", "--no-autoupdate", "--config", windows ? "NUL" : "/dev/null", "--url", `http://127.0.0.1:${port}`], { stdio: ["ignore", "ignore", "pipe"] });
  let told = false;
  createInterface({ input: tunnel.stderr }).on("line", (line) => {
    const link = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(line)?.[0];
    if (link && !told) {
      told = true;
      console.log(`\nSend your friends this link. It can take a minute or two to start working:\n\n  ${link}\n\nAnyone with the link can come in, and it stops working when you stop.\n${rules}`);
    } else if (/\bERR\b/.test(line) && !/was empty/.test(line)) console.error(line.replace(/\?\S*/g, ""));
  });
  if (process.platform === "darwin") run("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" });
} else {
  const near = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === "IPv4" && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)).map((a) => `  http://${a.address}:${port}`);
  console.log(`\nOn this computer:\n\n  http://localhost:${port}\n\n${near.length ? `Friends on the same Wi-Fi:\n\n${near.join("\n")}\n` : "No Wi-Fi address found, so only this computer can join. Try pnpm party --online.\n"}\n${rules}\nIf a friend's page never loads, allow Node through your firewall, or use pnpm party --online. Cafe and school Wi-Fi often keeps devices apart.`);
}

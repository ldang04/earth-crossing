import { defineConfig } from "@playwright/test";

/** The same variable `pnpm dev` reads, so a second copy of the project tests itself and not the first. */
const site = `http://localhost:${process.env.SOMEWHERE_WEB_PORT ?? 5173}`;

export default defineConfig({
  testDir: "./e2e",
  timeout: 240000,
  // One graphics card, one party at a time.
  workers: 1,
  use: {
    baseURL: site,
    channel: "chromium",
    acceptDownloads: true,
    launchOptions: { args: process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] : [] },
  },
  webServer: {
    command: "pnpm --dir ../.. dev",
    url: site,
    reuseExistingServer: true,
    timeout: 120000,
  },
});

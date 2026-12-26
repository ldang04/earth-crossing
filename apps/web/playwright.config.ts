import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 240000,
  // One graphics card, one party at a time.
  workers: 1,
  use: {
    baseURL: "http://localhost:5173",
    channel: "chromium",
    acceptDownloads: true,
    launchOptions: { args: process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] : [] },
  },
  webServer: {
    command: "pnpm --dir ../.. dev",
    url: "http://localhost:5173",
    reuseExistingServer: true,
    timeout: 120000,
  },
});

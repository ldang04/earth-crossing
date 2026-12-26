import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

const api = `localhost:${process.env.SOMEWHERE_SERVER_PORT ?? 8787}`;

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@somewhere/shared": path.resolve(__dirname, "../../packages/shared/src/index.ts"),
      "@somewhere/scenes": path.resolve(__dirname, "../../packages/scenes/src/index.ts"),
    },
  },
  server: {
    port: Number(process.env.SOMEWHERE_WEB_PORT ?? 5173),
    proxy: {
      "/api": `http://${api}`,
      "/ws": { target: `ws://${api}`, ws: true },
    },
  },
  worker: {
    format: "es",
  },
});

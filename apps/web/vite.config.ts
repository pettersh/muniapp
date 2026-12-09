import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const shared = fileURLToPath(new URL("../../packages/shared/src/index.ts", import.meta.url));
const server = "http://localhost:8080";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@muni/shared": shared },
  },
  server: {
    proxy: {
      "/api": server,
      "/health": server,
    },
  },
  build: {
    outDir: "dist",
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
    passWithNoTests: true,
  },
});

import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

const shared = fileURLToPath(new URL("../../packages/shared/src/index.ts", import.meta.url));
const server = "http://localhost:8080";

export default defineConfig({
  plugins: [
    react(),
    // The app starts offline from the cache (research R10, PWA-02, FR-027). Data never goes through
    // the service worker: it comes from the device's database.
    VitePWA({
      strategies: "generateSW",
      // Feature 2's public/manifest.webmanifest stays until feature 8.
      manifest: false,
      // Registered in src/pwa.ts.
      injectRegister: false,
      workbox: {
        globPatterns: ["**/*.{html,js,css,svg,png,ico,woff2,webmanifest}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//, /^\/health$/, /^\/manifest\.webmanifest$/],
        // A new version waits until every tab of the app is closed (Workbox's default).
        skipWaiting: false,
        clientsClaim: false,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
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
    setupFiles: ["tests/setup.ts"],
    // The UI tests drive a whole app over an in-memory IndexedDB, many files at once.
    testTimeout: 10_000,
    passWithNoTests: true,
  },
});

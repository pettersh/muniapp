import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

const shared = fileURLToPath(new URL("../../packages/shared/src/index.ts", import.meta.url));
const server = "http://localhost:8080";

/**
 * The push script's fallback texts, from the i18n files, so they are not written in the script
 * (feature 6 contracts/service-worker.md, constitution VIII).
 */
const pushFallback = Object.fromEntries(
  (["nb", "en"] as const).map((language) => {
    const texts = JSON.parse(
      readFileSync(
        new URL(`../../packages/shared/src/i18n/${language}.json`, import.meta.url),
        "utf8",
      ),
    ) as Record<string, string>;
    return [language, { title: texts["notification.title"], body: texts["notification.fallback"] }];
  }),
);

export default defineConfig({
  plugins: [
    react(),
    // The app starts offline from the cache (research R10, PWA-02, FR-027). Data never goes through
    // the service worker: it comes from the device's database.
    VitePWA({
      strategies: "generateSW",
      // public/manifest.webmanifest is a static file (feature 8 research R1), with its icons in
      // public/icons, which the glob below precaches.
      manifest: false,
      // Registered in src/pwa.ts.
      injectRegister: false,
      workbox: {
        globPatterns: ["**/*.{html,js,css,svg,png,ico,woff2,webmanifest}"],
        // The push script is fetched with sw.js and checked for updates with it, not precached.
        globIgnores: ["push-sw.js"],
        // Push and notification clicks (feature 6 contracts/service-worker.md).
        importScripts: ["/push-sw.js"],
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
  define: {
    __PUSH_FALLBACK__: JSON.stringify(pushFallback),
  },
  build: {
    outDir: "dist",
    rollupOptions: {
      // The push script is a second entry, at a fixed path without a hash, for importScripts.
      input: {
        index: fileURLToPath(new URL("index.html", import.meta.url)),
        "push-sw": fileURLToPath(new URL("src/push-sw.ts", import.meta.url)),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === "push-sw" ? "push-sw.js" : "assets/[name]-[hash].js",
      },
    },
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

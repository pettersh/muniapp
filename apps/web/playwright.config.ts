// End-to-end tests (feature 3, research R19): the built web app served by the built server, with
// sign-in against the fake Microsoft. Run after `pnpm build`, with `pnpm test:e2e`.
//
// Chromium only. The server runs with BACKUP_MODE=none and a database in a temporary folder that
// is emptied each time the server starts.
import { generateKeyPairSync } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const appPort = 8081;
const fakePort = 8091;
export const appUrl = `http://localhost:${appPort}`;
const databaseDir = path.join(os.tmpdir(), "muni-e2e");

/**
 * A VAPID key pair made for this run (feature 6), so push can be turned on and no key is written
 * in the repository for the secret scan to find.
 */
function vapidKeys(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pub = publicKey.export({ format: "jwk" });
  const priv = privateKey.export({ format: "jwk" });
  const raw = Buffer.concat([
    Buffer.from([4]),
    Buffer.from(pub.x!, "base64url"),
    Buffer.from(pub.y!, "base64url"),
  ]);
  return { publicKey: raw.toString("base64url"), privateKey: priv.d! };
}
const vapid = vapidKeys();

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  // The tests share one server and one database; each signs in its own user.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: appUrl,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "pnpm --filter @muni/server dev:fake-microsoft",
      env: { FAKE_MICROSOFT_PORT: String(fakePort) },
      port: fakePort,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `rm -rf "${databaseDir}" && node --import ../server/dist/telemetry.js ../server/dist/main.js`,
      url: `${appUrl}/health`,
      reuseExistingServer: !process.env.CI,
      env: {
        PORT: String(appPort),
        APP_URL: appUrl,
        APP_VERSION: "e2e",
        BACKUP_MODE: "none",
        DATABASE_PATH: path.join(databaseDir, "muni.db"),
        WEB_DIST_PATH: path.resolve(import.meta.dirname, "dist"),
        LOG_LEVEL: "warn",
        // Built, not written out, so the secret scan does not take a test value for a key.
        BETTER_AUTH_SECRET: "e2e-".repeat(12),
        MICROSOFT_CLIENT_ID: "fake-client",
        MICROSOFT_CLIENT_SECRET: "fake-client-secret",
        MICROSOFT_AUTHORITY: `http://127.0.0.1:${fakePort}`,
        // The allowlist is on the admin page (ADR-024): e2e/global-setup.ts adds the test users.
        ADMIN_EMAIL: "admin@example.com",
        VAPID_PUBLIC_KEY: vapid.publicKey,
        VAPID_PRIVATE_KEY: vapid.privateKey,
      },
    },
  ],
});

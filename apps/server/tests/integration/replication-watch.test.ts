import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase } from "../../src/db/client.js";
import { runMigrations } from "../../src/db/migrate.js";
import { createStartRecords } from "../../src/db/start-records.js";
import { WriteGate } from "../../src/db/write-gate.js";
import { createLogger } from "../../src/logger.js";
import { Litestream, LITESTREAM_METRICS_PORT } from "../../src/storage/litestream.js";
import { ReplicationWatch } from "../../src/storage/replication-watch.js";
import { startAzurite, type Azurite } from "./setup/azurite.js";

// ReplicationWatch with the real Litestream and Azurite (feature 8 research R7, "To confirm in the
// integration tests"): a write raises Litestream's PUT counter within a few seconds, and the lag
// returns to 0; with Azurite stopped, the error counter rises and the lag grows.

const binary = path.resolve(import.meta.dirname, "../../.bin/litestream");

/** Polls until `check` is true, or fails after `timeoutMs`. */
async function until(check: () => boolean | Promise<boolean>, timeoutMs: number, what: string) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep(500);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

/** Waits until Litestream's metrics endpoint answers. */
async function metricsUp(): Promise<string> {
  let text = "";
  await until(
    async () => {
      try {
        const answer = await fetch(`http://127.0.0.1:${LITESTREAM_METRICS_PORT}/metrics`);
        text = await answer.text();
        return answer.ok;
      } catch {
        return false;
      }
    },
    15_000,
    "Litestream's metrics",
  );
  return text;
}

describe("ReplicationWatch against the real Litestream", () => {
  let azurite: Azurite;

  beforeAll(async () => {
    azurite = await startAzurite();
  });
  afterAll(async () => {
    await azurite?.stop();
  });

  it("sees a write copied to Blob Storage, and the lag return to 0", async () => {
    const backup = await azurite.createContainer();
    const database = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "muni-watch-")), "muni.db");
    const litestream = new Litestream({
      binary,
      databasePath: database,
      backup,
      logger: createLogger("silent"),
      stopTimeoutMs: 35_000,
      restoreTimeoutMs: 10_000,
    });
    await litestream.restore();
    const handle = openDatabase(database);
    runMigrations(handle.db);
    const gate = WriteGate.alwaysOpen();
    const watch = new ReplicationWatch();
    gate.setWriteListener((now) => watch.wrote(now));
    litestream.startReplicating();
    try {
      // Litestream's endpoint is up shortly after it starts.
      await metricsUp();
      const records = createStartRecords(handle.db, gate);
      records.insert("sha-1", null);
      expect(watch.lagSeconds()).toBeGreaterThanOrEqual(0);
      await until(
        async () => {
          await watch.poll();
          return watch.snapshot().lastCopyAt !== null && watch.lagSeconds() === 0;
        },
        20_000,
        "the write to be copied",
      );
      expect(watch.snapshot().lastErrorAt).toBeNull();
    } finally {
      watch.stop();
      await litestream.stop();
      handle.close();
    }
  });

  it("sees a growing lag when Blob Storage cannot be reached", async () => {
    const own = await startAzurite();
    const backup = await own.createContainer();
    const database = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "muni-watch-")), "muni.db");
    const litestream = new Litestream({
      binary,
      databasePath: database,
      backup,
      logger: createLogger("silent"),
      stopTimeoutMs: 5_000,
      restoreTimeoutMs: 10_000,
    });
    await litestream.restore();
    const handle = openDatabase(database);
    runMigrations(handle.db);
    const gate = WriteGate.alwaysOpen();
    const watch = new ReplicationWatch();
    gate.setWriteListener((now) => watch.wrote(now));
    litestream.startReplicating();
    try {
      await metricsUp();
      createStartRecords(handle.db, gate).insert("sha-1", null);
      await until(
        async () => (
          await watch.poll(),
          watch.lagSeconds() === 0 && watch.snapshot().lastCopyAt !== null
        ),
        20_000,
        "the first copy",
      );
      // The storage goes away, then a write that cannot be copied.
      await own.stop();
      createStartRecords(handle.db, gate).insert("sha-2", null);
      // Litestream 0.5.20 raises no error counter while Blob Storage is away, so what shows is a
      // write that is not copied: the PUT counter stands still and the lag grows (alert limit 900 s).
      await until(
        async () => (await watch.poll(), watch.lagSeconds() > 5),
        60_000,
        "the lag to grow",
      );
      expect(watch.snapshot().lastCopyAt).not.toBeNull();
    } finally {
      watch.stop();
      await litestream.stop().catch(() => undefined);
      handle.close();
    }
  }, 180_000);
});

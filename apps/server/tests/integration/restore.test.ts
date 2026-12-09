import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AzureBackupConfig } from "../../src/config.js";
import { openDatabase } from "../../src/db/client.js";
import { runMigrations } from "../../src/db/migrate.js";
import { createStartRecords } from "../../src/db/start-records.js";
import { WriteGate } from "../../src/db/write-gate.js";
import { createLogger } from "../../src/logger.js";
import { Litestream } from "../../src/storage/litestream.js";
import { startAzurite, type Azurite } from "./setup/azurite.js";

const binary = path.resolve(import.meta.dirname, "../../.bin/litestream");

function databasePath(): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "muni-restore-")), "muni.db");
}

function litestream(backup: AzureBackupConfig, database = databasePath()) {
  return {
    database,
    litestream: new Litestream({
      binary,
      databasePath: database,
      backup,
      logger: createLogger("silent"),
      stopTimeoutMs: 35_000,
      restoreTimeoutMs: 10_000,
    }),
  };
}

function versions(database: string): string[] {
  const handle = openDatabase(database);
  runMigrations(handle.db);
  const result = createStartRecords(handle.db, WriteGate.alwaysOpen())
    .list()
    .map((r) => r.appVersion);
  handle.close();
  return result;
}

describe("restore (research R3)", () => {
  let azurite: Azurite;

  beforeAll(async () => {
    azurite = await startAzurite();
  });

  afterAll(async () => {
    await azurite?.stop();
  });

  it("starts with an empty database when the container has no backup", async () => {
    const { litestream: l, database } = litestream(await azurite.createContainer());
    await l.restore();
    expect(versions(database)).toEqual([]);
  });

  it("restores the rows from an existing backup, replacing a stale local file", async () => {
    const backup = await azurite.createContainer();
    const first = litestream(backup);
    await first.litestream.restore();
    const handle = openDatabase(first.database);
    runMigrations(handle.db);
    first.litestream.startReplicating();
    const records = createStartRecords(handle.db, WriteGate.alwaysOpen());
    records.insert("sha-1", null);
    await sleep(1_500);
    records.insert("sha-2", null);
    // Stopping makes a final sync, so the last row is in the backup too (research R5).
    await first.litestream.stop();
    handle.close();
    expect(first.litestream.isRunning()).toBe(false);

    const second = litestream(backup);
    fs.writeFileSync(second.database, "not a database");
    await second.litestream.restore();
    expect(versions(second.database)).toEqual(["sha-1", "sha-2"]);
  });

  it("throws when the container does not exist", async () => {
    const { litestream: l } = litestream(azurite.missingContainer());
    await expect(l.restore()).rejects.toThrow(/litestream restore failed/);
  });

  it("throws when the backup cannot be reached (FR-015)", async () => {
    const own = await startAzurite();
    const backup = await own.createContainer();
    await own.stop();
    const { litestream: l } = litestream(backup);
    await expect(l.restore()).rejects.toThrow(/litestream restore failed/);
  });
});

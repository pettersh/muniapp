import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach } from "vitest";
import { openDatabase, type DatabaseHandle } from "../../src/db/client.js";
import { runMigrations } from "../../src/db/migrate.js";

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

/** A migrated database in a temporary folder, removed after the test. */
export function temporaryDatabase(): DatabaseHandle & { path: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muni-test-"));
  const file = path.join(dir, "nested", "muni.db");
  const handle = openDatabase(file);
  runMigrations(handle.db);
  cleanups.push(() => {
    handle.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { ...handle, path: file };
}

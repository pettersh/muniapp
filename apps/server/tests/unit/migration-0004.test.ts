import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../../src/db/client.js";
import { migrationsFolder, runMigrations } from "../../src/db/migrate.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** A copy of the migrations folder with only the first `count` migrations. */
function firstMigrations(count: number): string {
  const dir = tempDir("muni-migrations-");
  fs.cpSync(migrationsFolder, dir, { recursive: true });
  const journalPath = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    entries: { idx: number }[];
  };
  journal.entries = journal.entries.filter((entry) => entry.idx < count);
  fs.writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

describe("migration 0004_my_day (feature 5 data-model.md)", () => {
  it("runs on a database from feature 4 with data, and keeps its rows", () => {
    const handle = openDatabase(path.join(tempDir("muni-test-"), "muni.db"));
    migrate(handle.db, { migrationsFolder: firstMigrations(4) });
    const s = handle.sqlite;
    s.prepare(
      "insert into user (id, name, email, registered_via) values ('u1', 'Kari', 'k@example.com', 'allowlist')",
    ).run();
    s.prepare(
      "insert into list (id, name, color, created_at, updated_at, version) values ('l1', 'x', 'blue', 0, 0, 1)",
    ).run();
    s.prepare(
      "insert into membership (list_id, user_id, role, added_at, updated_at, version) values ('l1', 'u1', 'owner', 0, 0, 1)",
    ).run();
    s.prepare(
      "insert into task (id, list_id, title, sort_key, created_by, created_at, updated_at, version) values ('t1', 'l1', 'Milk', 'a0', 'u1', 0, 0, 2)",
    ).run();

    runMigrations(handle.db);

    expect(s.prepare("select title from task where id = 't1'").get()).toEqual({ title: "Milk" });
    const tables = s
      .prepare("select name from sqlite_master where type = 'table'")
      .all()
      .map((row) => (row as { name: string }).name);
    expect(tables).toContain("my_day_item");
    const indexes = s
      .prepare("select name from sqlite_master where type = 'index' and tbl_name = 'my_day_item'")
      .all()
      .map((row) => (row as { name: string }).name);
    expect(indexes).toContain("my_day_item_user_version_idx");

    const insert = s.prepare(
      "insert into my_day_item (user_id, task_id, date, added_at, updated_at, version) values ('u1', 't1', ?, 0, 0, 3)",
    );
    insert.run("2026-12-14");
    // One row per user and task (research R1).
    expect(() => insert.run("2026-12-15")).toThrow(/UNIQUE|PRIMARY KEY/);
    handle.close();
  });
});

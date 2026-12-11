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

/** A copy of the migrations folder with only the first `count` migrations. */
function firstMigrations(count: number): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muni-migrations-"));
  dirs.push(dir);
  fs.cpSync(migrationsFolder, dir, { recursive: true });
  const journalPath = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    entries: { idx: number }[];
  };
  journal.entries = journal.entries.filter((entry) => entry.idx < count);
  fs.writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

describe("migration 0002_lists_and_tasks (data-model.md)", () => {
  it("runs on a database from feature 2, and keeps its users", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muni-test-"));
    dirs.push(dir);
    const handle = openDatabase(path.join(dir, "muni.db"));
    migrate(handle.db, { migrationsFolder: firstMigrations(2) });
    handle.sqlite
      .prepare(
        "insert into user (id, name, email, registered_via) values ('u1', 'Kari', 'k@example.com', 'allowlist')",
      )
      .run();

    runMigrations(handle.db);

    const user = handle.sqlite.prepare("select confirm_delete from user where id = 'u1'").get();
    expect(user).toEqual({ confirm_delete: 1 });
    expect(handle.sqlite.prepare("select value from sync_counter where id = 1").get()).toEqual({
      value: 0,
    });
    const tables = handle.sqlite
      .prepare("select name from sqlite_master where type = 'table'")
      .all()
      .map((row) => (row as { name: string }).name);
    expect(tables).toEqual(
      expect.arrayContaining(["list", "membership", "task", "sync_counter", "applied_change"]),
    );
    handle.close();
  });

  it("allows one owner per list", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muni-test-"));
    dirs.push(dir);
    const handle = openDatabase(path.join(dir, "muni.db"));
    runMigrations(handle.db);
    const s = handle.sqlite;
    for (const id of ["u1", "u2"]) {
      s.prepare(
        `insert into user (id, name, email, registered_via) values ('${id}', 'x', '${id}@example.com', 'allowlist')`,
      ).run();
    }
    s.prepare(
      "insert into list (id, name, color, created_at, updated_at, version) values ('l1', 'x', 'blue', 0, 0, 1)",
    ).run();
    const member = s.prepare(
      "insert into membership (list_id, user_id, role, added_at, updated_at, version) values ('l1', ?, ?, 0, 0, 1)",
    );
    member.run("u1", "owner");
    expect(() => member.run("u2", "owner")).toThrow(/UNIQUE/);
    member.run("u2", "editor");
    handle.close();
  });
});

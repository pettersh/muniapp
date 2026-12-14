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

function migrated() {
  const handle = openDatabase(path.join(tempDir("muni-test-"), "muni.db"));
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
  return handle;
}

describe("migration 0003_sharing (feature 4 data-model.md)", () => {
  it("runs on a database from feature 3, and keeps its rows", () => {
    const handle = openDatabase(path.join(tempDir("muni-test-"), "muni.db"));
    migrate(handle.db, { migrationsFolder: firstMigrations(3) });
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

    runMigrations(handle.db);

    expect(s.prepare("select invited_by, deleted_at from user where id = 'u1'").get()).toEqual({
      invited_by: null,
      deleted_at: null,
    });
    expect(s.prepare("select removed_by from membership where list_id = 'l1'").get()).toEqual({
      removed_by: null,
    });
    const tables = s
      .prepare("select name from sqlite_master where type = 'table'")
      .all()
      .map((row) => (row as { name: string }).name);
    expect(tables).toEqual(expect.arrayContaining(["invitation", "allowed_email"]));
    handle.close();
  });

  it("keeps token hashes unique", () => {
    const handle = migrated();
    const insert = handle.sqlite.prepare(
      "insert into invitation (id, list_id, token_hash, created_by, created_at, expires_at) values (?, 'l1', 'h1', 'u1', 0, 1)",
    );
    insert.run("i1");
    expect(() => insert.run("i2")).toThrow(/UNIQUE/);
    handle.close();
  });

  it("keeps active allowlist addresses unique, and allows removed rows without an address", () => {
    const handle = migrated();
    const insert = handle.sqlite.prepare(
      "insert into allowed_email (id, email, added_by, added_at, deleted_at, removed_by) values (?, ?, 'u1', 0, ?, ?)",
    );
    insert.run("a1", "kari@example.com", null, null);
    expect(() => insert.run("a2", "kari@example.com", null, null)).toThrow(/UNIQUE/);
    insert.run("a3", null, 5, "u1");
    insert.run("a4", null, 6, "u1");
    // A removed address can be added again as a new row.
    handle.sqlite
      .prepare("update allowed_email set email = null, deleted_at = 7 where id = 'a1'")
      .run();
    insert.run("a5", "kari@example.com", null, null);
    handle.close();
  });
});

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

describe("migration 0006_admin_page (feature 7 data-model.md)", () => {
  function featureSixDatabase() {
    const handle = openDatabase(path.join(tempDir("muni-test-"), "muni.db"));
    migrate(handle.db, { migrationsFolder: firstMigrations(6) });
    const s = handle.sqlite;
    s.prepare(
      "insert into user (id, name, email, registered_via) values ('u1', 'Kari', 'k@example.com', 'allowlist')",
    ).run();
    s.prepare(
      "insert into user (id, name, email, registered_via) values ('admin', 'Admin', 'a@example.com', 'admin')",
    ).run();
    s.prepare(
      "insert into session (id, expires_at, token, updated_at, user_id) values ('s1', 9999999999999, 'tok', 0, 'u1')",
    ).run();
    s.prepare(
      "insert into push_subscription (id, user_id, session_id, endpoint, p256dh, auth, language, vapid_key, created_at, updated_at) values ('p1', 'u1', 's1', 'https://push.example/1', 'k', 'a', 'nb', 'v', 0, 0)",
    ).run();
    return handle;
  }

  it("runs on a feature 6 database and keeps users, sessions and devices", () => {
    const handle = featureSixDatabase();
    const s = handle.sqlite;
    runMigrations(handle.db);

    expect(s.prepare("select count(*) as n from user").get()).toEqual({ n: 2 });
    expect(s.prepare("select count(*) as n from session").get()).toEqual({ n: 1 });
    expect(s.prepare("select count(*) as n from push_subscription").get()).toEqual({ n: 1 });
    expect(s.prepare("select count(*) as n from user where blocked_at is not null").get()).toEqual({
      n: 0,
    });
    expect(s.prepare("select count(*) as n from user where blocked_by is not null").get()).toEqual({
      n: 0,
    });
    expect(s.prepare("select platform from session where id = 's1'").get()).toEqual({
      platform: null,
    });
    handle.close();
  });

  it("allows one open block per user, and another after it ended", () => {
    const handle = featureSixDatabase();
    runMigrations(handle.db);
    const s = handle.sqlite;
    const insert = s.prepare(
      "insert into user_block (id, user_id, blocked_at, blocked_by) values (?, 'u1', 1000, 'admin')",
    );
    insert.run("b1");
    expect(() => insert.run("b2")).toThrow(/UNIQUE/);

    s.prepare(
      "update user_block set unblocked_at = 2000, unblocked_by = 'admin' where id = 'b1'",
    ).run();
    insert.run("b3");
    expect(s.prepare("select count(*) as n from user_block where user_id = 'u1'").get()).toEqual({
      n: 2,
    });
    handle.close();
  });
});

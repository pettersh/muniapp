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

describe("migration 0005_reminders (feature 6 data-model.md)", () => {
  function featureFiveDatabase() {
    const handle = openDatabase(path.join(tempDir("muni-test-"), "muni.db"));
    migrate(handle.db, { migrationsFolder: firstMigrations(5) });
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
    s.prepare(
      "insert into my_day_item (user_id, task_id, date, added_at, updated_at, version) values ('u1', 't1', '2026-12-14', 0, 0, 3)",
    ).run();
    s.prepare(
      "insert into session (id, expires_at, token, updated_at, user_id) values ('s1', 9999999999999, 'tok', 0, 'u1')",
    ).run();
    return handle;
  }

  it("runs on a database from feature 5 with data, and keeps its rows", () => {
    const handle = featureFiveDatabase();
    const s = handle.sqlite;
    runMigrations(handle.db);

    expect(s.prepare("select title from task where id = 't1'").get()).toEqual({ title: "Milk" });
    expect(s.prepare("select count(*) as n from my_day_item").get()).toEqual({ n: 1 });
    const tables = s
      .prepare("select name from sqlite_master where type = 'table'")
      .all()
      .map((row) => (row as { name: string }).name);
    expect(tables).toEqual(expect.arrayContaining(["reminder", "push_subscription"]));
    const indexes = s
      .prepare(
        "select name from sqlite_master where type = 'index' and tbl_name in ('reminder', 'push_subscription')",
      )
      .all()
      .map((row) => (row as { name: string }).name);
    expect(indexes).toEqual(
      expect.arrayContaining([
        "reminder_user_version_idx",
        "reminder_due_idx",
        "push_subscription_user_idx",
        "push_subscription_endpoint_unique",
      ]),
    );
    handle.close();
  });

  it("keeps one reminder per user and task (research R1)", () => {
    const handle = featureFiveDatabase();
    runMigrations(handle.db);
    const insert = handle.sqlite.prepare(
      "insert into reminder (user_id, task_id, remind_at, updated_at, version) values ('u1', 't1', ?, 0, 4)",
    );
    insert.run(1000);
    expect(() => insert.run(2000)).toThrow(/UNIQUE|PRIMARY KEY/);
    handle.close();
  });

  it("deletes a session's subscriptions with the session (research R9)", () => {
    const handle = featureFiveDatabase();
    runMigrations(handle.db);
    const s = handle.sqlite;
    s.prepare(
      "insert into push_subscription (id, user_id, session_id, endpoint, p256dh, auth, language, vapid_key, created_at, updated_at) values ('p1', 'u1', 's1', 'https://push.example/1', 'k', 'a', 'nb', 'v', 0, 0)",
    ).run();
    expect(() =>
      s
        .prepare(
          "insert into push_subscription (id, user_id, session_id, endpoint, p256dh, auth, language, vapid_key, created_at, updated_at) values ('p2', 'u1', 's1', 'https://push.example/1', 'k', 'a', 'nb', 'v', 0, 0)",
        )
        .run(),
    ).toThrow(/UNIQUE/);
    s.prepare("delete from session where id = 's1'").run();
    expect(s.prepare("select count(*) as n from push_subscription").get()).toEqual({ n: 0 });
    handle.close();
  });

  it("reads due reminders through the partial index (research R6)", () => {
    const handle = featureFiveDatabase();
    runMigrations(handle.db);
    const plan = handle.sqlite
      .prepare(
        "explain query plan select * from reminder where outcome is null and deleted_at is null and claimed_at is null and remind_at <= ? order by remind_at limit 200",
      )
      .all(5)
      .map((row) => (row as { detail: string }).detail)
      .join("\n");
    expect(plan).toContain("reminder_due_idx");
    handle.close();
  });
});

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

describe("migration 0007_invite_only (feature 7b data-model.md)", () => {
  function featureSevenDatabase() {
    const handle = openDatabase(path.join(tempDir("muni-test-"), "muni.db"));
    migrate(handle.db, { migrationsFolder: firstMigrations(7) });
    const s = handle.sqlite;
    s.prepare(
      "insert into user (id, name, email, registered_via) values ('u1', 'Kari', 'k@example.com', 'allowlist')",
    ).run();
    s.prepare(
      "insert into user (id, name, email, registered_via) values ('admin', 'Admin', 'a@example.com', 'admin')",
    ).run();
    s.prepare(
      "insert into list (id, name, color, created_at, updated_at, version) values ('l1', 'Holiday', 'blue', 0, 0, 1)",
    ).run();
    s.prepare(
      "insert into membership (list_id, user_id, role, added_at, updated_at, version) values ('l1', 'u1', 'owner', 0, 0, 1)",
    ).run();
    s.prepare(
      "insert into invitation (id, list_id, token_hash, created_by, created_at, expires_at) values ('i1', 'l1', 'h1', 'u1', 0, 9999999999999)",
    ).run();
    s.prepare(
      "insert into allowed_email (id, email, added_by, added_at) values ('a1', 'ola@example.com', 'admin', 0)",
    ).run();
    s.prepare(
      "insert into sign_in_handoff (id, secret_hash, return_to, expires_at, created_at) values ('h1', 's', '/', 9999999999999, 0)",
    ).run();
    return handle;
  }

  it("runs on a feature 7 database and keeps users, lists, invitations and the allowlist", () => {
    const handle = featureSevenDatabase();
    const s = handle.sqlite;
    runMigrations(handle.db);

    expect(s.prepare("select count(*) as n from user").get()).toEqual({ n: 2 });
    expect(s.prepare("select count(*) as n from list").get()).toEqual({ n: 1 });
    expect(s.prepare("select count(*) as n from membership").get()).toEqual({ n: 1 });
    expect(s.prepare("select id, used_at from invitation").all()).toEqual([
      { id: "i1", used_at: null },
    ]);
    expect(s.prepare("select email from allowed_email").all()).toEqual([
      { email: "ola@example.com" },
    ]);
    expect(s.prepare("select join_pass from sign_in_handoff").get()).toEqual({ join_pass: null });
    expect(s.prepare("select count(*) as n from join_request").get()).toEqual({ n: 0 });
    expect(s.prepare("select count(*) as n from muni_invitation").get()).toEqual({ n: 0 });
    handle.close();
  });

  it("inserts one settings row with its defaults, and refuses a second", () => {
    const handle = featureSevenDatabase();
    runMigrations(handle.db);
    const s = handle.sqlite;
    const row = s.prepare("select * from installation_settings").all() as Record<string, unknown>[];
    expect(row).toHaveLength(1);
    expect(row[0]).toMatchObject({
      id: 1,
      user_limit: 20,
      unbacked_requests: 1,
      run_by: null,
      updated_by: null,
    });
    expect(typeof row[0]?.updated_at).toBe("number");
    expect(() =>
      s
        .prepare(
          "insert into installation_settings (id, user_limit, unbacked_requests, updated_at) values (2, 20, 1, 0)",
        )
        .run(),
    ).toThrow(/CHECK/);
    expect(() =>
      s
        .prepare(
          "insert into installation_settings (id, user_limit, unbacked_requests, updated_at) values (1, 20, 1, 0)",
        )
        .run(),
    ).toThrow(/UNIQUE|PRIMARY/);
    handle.close();
  });

  it("allows one open request per fingerprint, and another after the first was declined", () => {
    const handle = featureSevenDatabase();
    runMigrations(handle.db);
    const s = handle.sqlite;
    const insert = s.prepare(
      "insert into join_request (id, status, identity_fingerprint, created_at, expires_at) values (?, 'open', 'fp', 0, 1)",
    );
    insert.run("r1");
    expect(() => insert.run("r2")).toThrow(/UNIQUE/);
    s.prepare("update join_request set status = 'declined', decided_at = 1 where id = 'r1'").run();
    insert.run("r3");
    expect(
      s.prepare("select count(*) as n from join_request where identity_fingerprint = 'fp'").get(),
    ).toEqual({ n: 2 });
    handle.close();
  });
});

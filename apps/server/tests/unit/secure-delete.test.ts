import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { temporaryDatabase } from "./helpers.js";

describe("openDatabase (feature 8 FR-031)", () => {
  it("turns secure_delete on, so deleted text is zeroed in the file", () => {
    const { sqlite } = temporaryDatabase();
    expect(sqlite.pragma("secure_delete", { simple: true })).toBe(1);
  });

  it("leaves no deleted text in the file", () => {
    const { sqlite } = temporaryDatabase();
    sqlite.exec("create table secret (text text)");
    sqlite.prepare("insert into secret values (?)").run("a-very-private-list-name");
    sqlite.exec("delete from secret");
    sqlite.pragma("wal_checkpoint(TRUNCATE)");
    const file = fs.readFileSync(sqlite.name);
    expect(file.includes("a-very-private-list-name")).toBe(false);
  });
});

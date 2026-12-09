import { describe, expect, it } from "vitest";
import { openDatabase } from "../../src/db/client.js";
import { createStartRecords } from "../../src/db/start-records.js";
import { WriteGate, WriteNotAllowedError } from "../../src/db/write-gate.js";
import { temporaryDatabase } from "./helpers.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("start records", () => {
  it("creates the folder, uses WAL and inserts a record with a UUID and a UTC time", () => {
    const database = temporaryDatabase();
    expect(database.sqlite.pragma("journal_mode", { simple: true })).toBe("wal");
    const records = createStartRecords(database.db, WriteGate.alwaysOpen());

    const record = records.insert("muniapp-2026-12-09_1432", "muni--abc123");

    expect(record.id).toMatch(uuid);
    expect(record.startedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(records.list()).toEqual([record]);
  });

  it("keeps every record across reopening the file", () => {
    const database = temporaryDatabase();
    createStartRecords(database.db, WriteGate.alwaysOpen()).insert("sha-1", null);
    database.close();

    const reopened = openDatabase(database.path);
    const records = createStartRecords(reopened.db, WriteGate.alwaysOpen());
    records.insert("sha-2", null);
    expect(records.list().map((r) => r.appVersion)).toEqual(["sha-1", "sha-2"]);
    reopened.close();
  });

  it("rejects an empty version", () => {
    const records = createStartRecords(temporaryDatabase().db, WriteGate.alwaysOpen());
    expect(() => records.insert("", null)).toThrow();
    expect(records.list()).toEqual([]);
  });

  it("writes nothing when the write gate is closed", () => {
    const records = createStartRecords(temporaryDatabase().db, new WriteGate(() => false));
    expect(() => records.insert("dev", null)).toThrow(WriteNotAllowedError);
    expect(records.list()).toEqual([]);
  });
});

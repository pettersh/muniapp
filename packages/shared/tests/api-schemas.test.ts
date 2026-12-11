import { describe, expect, it } from "vitest";
import {
  completedPage,
  completedQuery,
  decodeCompletedCursor,
  encodeCompletedCursor,
  healthResponse,
  pullResponse,
  pushRequest,
  pushResponse,
  syncChange,
  syncChangeTypes,
  versionResponse,
  type SyncChange,
} from "../src/index.js";

describe("versionResponse", () => {
  it("accepts the example from the contract", () => {
    expect(versionResponse.safeParse({ version: "muniapp-2026-12-09_1432" }).success).toBe(true);
    expect(versionResponse.safeParse({ version: "dev" }).success).toBe(true);
  });

  it.each([{}, { version: "" }, { version: 1 }, null])("rejects %j", (value) => {
    expect(versionResponse.safeParse(value).success).toBe(false);
  });
});

describe("healthResponse", () => {
  const ok = {
    status: "ok",
    version: "muniapp-2026-12-09_1432",
    checks: { restored: true, writable: true, writerLease: true, replicating: true },
  };

  it("accepts the example from the contract", () => {
    expect(healthResponse.safeParse(ok).success).toBe(true);
  });

  it.each(["starting", "drained"])("accepts status %s", (status) => {
    expect(healthResponse.safeParse({ ...ok, status }).success).toBe(true);
  });

  it("rejects an unknown status", () => {
    expect(healthResponse.safeParse({ ...ok, status: "ready" }).success).toBe(false);
  });

  it("rejects a missing check", () => {
    const { replicating: _, ...checks } = ok.checks;
    expect(healthResponse.safeParse({ ...ok, checks }).success).toBe(false);
  });

  it("rejects a check that is not a boolean", () => {
    expect(
      healthResponse.safeParse({ ...ok, checks: { ...ok.checks, writable: "yes" } }).success,
    ).toBe(false);
  });

  it("rejects extra fields, so nothing leaks into the body", () => {
    expect(healthResponse.safeParse({ ...ok, error: "/data/muni.db" }).success).toBe(false);
  });
});

describe("sync schemas (contracts/sync-api.md)", () => {
  const id = () => crypto.randomUUID();
  const listId = id();
  const taskId = id();

  const examples: SyncChange[] = [
    { id: id(), type: "list.create", listId, name: "Groceries", color: "blue" },
    { id: id(), type: "list.update", listId, name: "Weekend" },
    { id: id(), type: "list.delete", listId },
    { id: id(), type: "list.setTaskSort", listId, taskSort: "alphabetical" },
    {
      id: id(),
      type: "task.create",
      taskId,
      listId,
      title: "Milk",
      sortKey: "a0",
      dueDate: null,
      important: false,
    },
    { id: id(), type: "task.update", taskId, dueDate: "2026-12-24" },
    { id: id(), type: "task.setCompleted", taskId, completed: true, completedAt: 1765450000000 },
    { id: id(), type: "task.setCompleted", taskId, completed: false },
    { id: id(), type: "task.delete", taskId },
    { id: id(), type: "task.restore", taskId },
    { id: id(), type: "settings.update", confirmDelete: false },
  ];

  it("accepts every change type", () => {
    expect(new Set(examples.map((c) => c.type))).toEqual(new Set(syncChangeTypes));
    for (const change of examples) {
      expect(syncChange.safeParse(change).success, change.type).toBe(true);
    }
    expect(pushRequest.safeParse({ changes: examples }).success).toBe(true);
  });

  it("normalizes names and titles", () => {
    const parsed = syncChange.parse({
      id: id(),
      type: "task.update",
      taskId,
      title: " Milk\nand bread ",
    });
    expect(parsed).toMatchObject({ title: "Milk and bread" });
  });

  it.each([
    ["an unknown type", { id: id(), type: "list.archive", listId }],
    ["an unknown field", { id: id(), type: "list.delete", listId, extra: 1 }],
    ["a name of 101 code points", { id: id(), type: "list.update", listId, name: "a".repeat(101) }],
    [
      "a title of 256 code points",
      { id: id(), type: "task.update", taskId, title: "a".repeat(256) },
    ],
    ["a task.update with no field", { id: id(), type: "task.update", taskId }],
    [
      "a completion without a time",
      { id: id(), type: "task.setCompleted", taskId, completed: true },
    ],
    [
      "a date that does not exist",
      { id: id(), type: "task.update", taskId, dueDate: "2026-02-30" },
    ],
    ["an unknown color", { id: id(), type: "list.create", listId, name: "x", color: "gold" }],
    ["an ID that is not a UUID", { id: "c1", type: "list.delete", listId }],
  ])("refuses %s", (_label, change) => {
    expect(syncChange.safeParse(change).success).toBe(false);
  });

  it("allows 1–100 changes in a push", () => {
    const many = Array.from({ length: 101 }, () => ({ ...examples[2]!, id: id() }));
    expect(pushRequest.safeParse({ changes: [] }).success).toBe(false);
    expect(pushRequest.safeParse({ changes: many.slice(0, 100) }).success).toBe(true);
    expect(pushRequest.safeParse({ changes: many }).success).toBe(false);
  });

  it("reads applied and rejected results", () => {
    const body = pushResponse.parse({
      results: [
        { id: "c1", outcome: "applied" },
        { id: "c2", outcome: "rejected", reason: "task_deleted" },
      ],
    });
    expect(body.results[1]).toMatchObject({ outcome: "rejected", reason: "task_deleted" });
    expect(
      pushResponse.safeParse({ results: [{ id: "c", outcome: "rejected", reason: "oops" }] })
        .success,
    ).toBe(false);
  });

  it("reads a pull page and a completed page", () => {
    const task = {
      id: taskId,
      listId,
      title: "Milk",
      dueDate: null,
      important: false,
      sortKey: "a0",
      completedAt: 1,
      completedBy: "u1",
      createdBy: "u1",
      createdAt: 0,
      updatedAt: 0,
      deletedAt: null,
    };
    expect(
      pullResponse.safeParse({
        lists: [],
        memberships: [],
        tasks: [task],
        completedCounts: { [listId]: 1 },
        settings: { confirmDelete: true },
        version: 3,
        hasMore: false,
      }).success,
    ).toBe(true);
    expect(completedPage.safeParse({ tasks: [task] }).success).toBe(true);
    expect(completedQuery.parse({})).toEqual({ limit: 50 });
    expect(completedQuery.safeParse({ limit: "101" }).success).toBe(false);
  });
});

describe("the completed cursor", () => {
  it("round-trips, and refuses garbage", () => {
    const cursor = encodeCompletedCursor(1765450000000, "t9");
    expect(cursor).not.toMatch(/[+/=]/);
    expect(decodeCompletedCursor(cursor)).toEqual({ completedAt: 1765450000000, id: "t9" });
    expect(decodeCompletedCursor("!!!")).toBeNull();
    expect(decodeCompletedCursor(encodeCompletedCursor(Number.NaN, "x"))).toBeNull();
  });
});

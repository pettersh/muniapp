import { randomUUID } from "node:crypto";
import { generateNKeysBetween } from "fractional-indexing";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { WriteGate } from "../../src/db/write-gate.js";
import { createTestApp, useFakeMicrosoft } from "../support/fake-microsoft.js";
import {
  allowedEmails,
  kari,
  newTask,
  pull,
  push,
  pushRaw,
  signedIn,
  withIds,
} from "../support/sync.js";

const fake = useFakeMicrosoft();
const app = (gate?: WriteGate) => createTestApp(fake(), { allowedEmails, gate });

describe("push and pull against SQLite (contracts/sync-api.md)", () => {
  it("applies every change type, and a pull on another device shows the result", async () => {
    const t = app();
    const phone = await signedIn(t, kari);
    const laptop = await signedIn(t, kari);
    const listId = randomUUID();
    const milk = newTask(listId, "Milk", "a0");
    const bread = newTask(listId, "Bread", "a1");
    const results = await push(phone, [
      { type: "list.create", listId, name: "Groceries", color: "blue" },
      milk,
      bread,
      { type: "list.update", listId, name: "Weekend" },
      { type: "list.setTaskSort", listId, taskSort: "alphabetical" },
      { type: "task.update", taskId: milk.taskId, important: true, dueDate: "2026-12-24" },
      { type: "task.setCompleted", taskId: milk.taskId, completed: true, completedAt: Date.now() },
      { type: "task.delete", taskId: bread.taskId },
      { type: "task.restore", taskId: bread.taskId },
      { type: "settings.update", confirmDelete: false },
    ]);
    expect(results.map((r) => r.outcome)).toEqual(Array(10).fill("applied"));

    const page = await pull(laptop);
    expect(page.lists).toEqual([expect.objectContaining({ id: listId, name: "Weekend" })]);
    expect(page.memberships[0]).toMatchObject({ taskSort: "alphabetical", role: "owner" });
    expect(page.tasks.find((t) => t.id === milk.taskId)).toMatchObject({
      important: true,
      dueDate: "2026-12-24",
      completedBy: expect.any(String),
    });
    expect(page.tasks.find((t) => t.id === bread.taskId)?.deletedAt).toBeNull();
    expect(page.completedCounts).toEqual({ [listId]: 1 });
    expect(page.settings).toEqual({ confirmDelete: false });

    // list.delete last, so the earlier pull saw the list.
    expect((await push(phone, [{ type: "list.delete", listId }]))[0]!.outcome).toBe("applied");
    const after = await pull(laptop, page.version);
    expect(after.lists[0]?.deletedAt).toEqual(expect.any(Number));
    expect(after.version).toBeGreaterThan(page.version);
  });

  it("raises version with every write", async () => {
    const t = app();
    const phone = await signedIn(t, kari);
    const listId = randomUUID();
    await push(phone, [{ type: "list.create", listId, name: "A", color: "blue" }]);
    const versions = [t.db.select().from(schema.syncCounter).get()!.value];
    for (const name of ["B", "C", "D"]) {
      await push(phone, [{ type: "list.update", listId, name }]);
      versions.push(t.db.select().from(schema.syncCounter).get()!.value);
    }
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
    expect(new Set(versions).size).toBe(4);
  });

  it("applies a batch sent twice only once, with the same results (FR-030)", async () => {
    const t = app();
    const phone = await signedIn(t, kari);
    const listId = randomUUID();
    const task = newTask(listId, "Milk");
    const [a, b] = generateNKeysBetween(null, null, 2);
    const batch = withIds([
      { type: "list.create", listId, name: "Groceries", color: "blue" },
      task,
      { type: "task.update", taskId: task.taskId, sortKey: a! },
      { type: "task.update", taskId: randomUUID(), title: "nothing" },
    ]);
    const first = await (await pushRaw(phone, batch)).json();
    // Another device moves the task in between; the resent batch must not move it back.
    await push(phone, [{ type: "task.update", taskId: task.taskId, sortKey: b! }]);
    const second = await (await pushRaw(phone, batch)).json();
    expect(second).toEqual(first);
    expect(first.results.map((r: { outcome: string }) => r.outcome)).toEqual([
      "applied",
      "applied",
      "applied",
      "rejected",
    ]);
    expect(t.db.select().from(schema.task).all()).toHaveLength(1);
    expect(t.db.select().from(schema.task).get()!.sortKey).toBe(b);
  });

  it("keeps both of two updates to different fields, and the later of two to one field (FR-032)", async () => {
    const t = app();
    const phone = await signedIn(t, kari);
    const laptop = await signedIn(t, kari);
    const listId = randomUUID();
    const task = newTask(listId, "Milk");
    const done = Date.now() - 1000;
    await push(phone, [{ type: "list.create", listId, name: "L", color: "blue" }, task]);
    await push(phone, [{ type: "task.update", taskId: task.taskId, title: "Oat milk" }]);
    await push(laptop, [
      { type: "task.setCompleted", taskId: task.taskId, completed: true, completedAt: done },
    ]);
    await push(laptop, [{ type: "task.update", taskId: task.taskId, important: true }]);
    await push(laptop, [{ type: "task.update", taskId: task.taskId, title: "Soy milk" }]);
    const row = (await pull(phone)).tasks[0]!;
    expect(row).toMatchObject({ title: "Soy milk", important: true, completedAt: done });
  });

  // The app no longer offers undo, but devices on the previous version may still send
  // task.restore; it must keep working until every device has updated (feature 3b FR-017).
  it("rejects changes after a list.delete or task.delete, and task.restore works (FR-034)", async () => {
    const t = app();
    const phone = await signedIn(t, kari);
    const listId = randomUUID();
    const milk = newTask(listId, "Milk");
    const other = randomUUID();
    const bread = newTask(other, "Bread");
    await push(phone, [
      { type: "list.create", listId, name: "L", color: "blue" },
      { type: "list.create", listId: other, name: "M", color: "green" },
      milk,
      bread,
      { type: "task.delete", taskId: bread.taskId },
      { type: "list.delete", listId },
    ]);
    const results = await push(phone, [
      { type: "task.update", taskId: milk.taskId, title: "x" },
      { type: "list.update", listId, name: "x" },
      { type: "task.update", taskId: bread.taskId, title: "x" },
      { type: "task.restore", taskId: bread.taskId },
      { type: "task.update", taskId: bread.taskId, title: "Rye bread" },
    ]);
    expect(results.map((r) => (r.outcome === "rejected" ? r.reason : r.outcome))).toEqual([
      "list_deleted",
      "list_deleted",
      "task_deleted",
      "applied",
      "applied",
    ]);
    expect(results[0]).toMatchObject({ current: { kind: "list", row: { id: listId } } });
    expect(results[2]).toMatchObject({ current: { kind: "task", row: { id: bread.taskId } } });
  });

  it("refuses a body that breaks the schema as a whole, and applies nothing", async () => {
    const t = app();
    const phone = await signedIn(t, kari);
    const listId = randomUUID();
    const res = await pushRaw(
      phone,
      withIds([
        { type: "list.create", listId, name: "ok", color: "blue" },
        { type: "list.update", listId, name: "a".repeat(101) },
      ]),
    );
    expect(res.status).toBe(400);
    expect(t.db.select().from(schema.list).all()).toEqual([]);
    const big = await phone.request("/api/sync/push", {
      method: "POST",
      json: { changes: [], padding: "x".repeat(300 * 1024) },
    });
    expect(big.status).toBe(413);
  });

  it("pages the pull with hasMore, and leaves old completed tasks out of a first pull", async () => {
    const t = app();
    const phone = await signedIn(t, kari);
    const listId = randomUUID();
    const keys = generateNKeysBetween(null, null, 510);
    const creates = keys.map((key) => newTask(listId, key, key));
    const old = creates[0]!.taskId;
    // Completed long ago, before the other tasks were added, so its row is on the first page.
    await push(phone, [
      { type: "list.create", listId, name: "Big", color: "blue" },
      creates[0]!,
      { type: "task.setCompleted", taskId: old, completed: true, completedAt: 1 },
    ]);
    for (let i = 1; i < creates.length; i += 100) await push(phone, creates.slice(i, i + 100));

    const first = await pull(phone);
    expect(first.hasMore).toBe(true);
    const second = await pull(phone, first.version);
    expect(second.hasMore).toBe(false);
    const ids = [...first.tasks, ...second.tasks].map((task) => task.id);
    expect(ids).not.toContain(old);
    expect(ids).toHaveLength(509);
    expect(second.completedCounts).toEqual({ [listId]: 1 });
  });

  it("answers 503 unavailable when the instance does not hold the writer lease", async () => {
    let open = true;
    const t = app(new WriteGate(() => open));
    const phone = await signedIn(t, kari);
    open = false;
    const res = await pushRaw(
      phone,
      withIds([{ type: "list.create", listId: randomUUID(), name: "x", color: "blue" }]),
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(t.db.select().from(schema.list).all()).toEqual([]);
  });
});

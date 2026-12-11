import { listColors } from "@muni/shared";
import { describe, expect, it, vi } from "vitest";
import {
  createList,
  createTask,
  deleteList,
  deleteTask,
  NotSavedError,
  renameList,
  restoreTask,
  setCompleted,
  setTaskSort,
  updateSettings,
  updateTask,
} from "../src/store/changes";
import { db, getMeta } from "../src/store/db";
import { localChanges } from "../src/store/events";
import { outbox, ownedBy } from "./store-support";
import { kari } from "./support";

describe("changes on the device (contracts/local-store.md rule 1)", () => {
  it("writes a new list, the owner's membership and one outbox entry", async () => {
    await ownedBy();
    const listId = await createList("  Groceries ");
    expect(await db.lists.get(listId)).toMatchObject({ name: "Groceries", color: listColors[0] });
    expect(await db.memberships.get([listId, kari.id])).toMatchObject({ role: "owner" });
    expect(await outbox()).toEqual([
      expect.objectContaining({ type: "list.create", listId, name: "Groceries" }),
    ]);
    const entry = (await db.outbox.toArray())[0]!;
    expect(entry.rowKey).toBe(`list:${listId}`);
  });

  it("gives each new list the color after the newest list's (FR-002)", async () => {
    await ownedBy();
    const first = await createList("A");
    const second = await createList("B");
    expect((await db.lists.get(first))?.color).toBe(listColors[0]);
    expect((await db.lists.get(second))?.color).toBe(listColors[1]);
  });

  it("refuses an invalid name and queues nothing", async () => {
    await ownedBy();
    await expect(createList("   ")).rejects.toThrow();
    await expect(createList("a".repeat(101))).rejects.toThrow();
    expect(await db.outbox.count()).toBe(0);
  });

  it("keeps the order of tasks added at the same time, each after the one before (SC-002)", async () => {
    await ownedBy();
    const listId = await createList("L");
    await Promise.all(["A", "B", "C", "D", "E"].map((title) => createTask(listId, title)));
    const tasks = await db.tasks.toArray();
    expect(new Set(tasks.map((task) => task.sortKey)).size).toBe(5);
    tasks.sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1));
    expect(tasks.map((task) => task.title)).toEqual(["A", "B", "C", "D", "E"]);
  });

  it("adds tasks at the bottom, with keys in order (research R7)", async () => {
    await ownedBy();
    const listId = await createList("L");
    const ids = [];
    for (const title of ["Milk", "Bread", "Eggs"]) ids.push(await createTask(listId, title));
    const tasks = await db.tasks.where("listId").equals(listId).toArray();
    const ordered = [...tasks].sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1));
    expect(ordered.map((t) => t.title)).toEqual(["Milk", "Bread", "Eggs"]);
    expect(tasks.every((t) => t.createdBy === kari.id)).toBe(true);
  });

  it("turns line breaks into spaces, and sets a due date", async () => {
    await ownedBy();
    const listId = await createList("L");
    const taskId = await createTask(listId, "Milk\nand bread", { dueDate: "2026-12-24" });
    expect(await db.tasks.get(taskId)).toMatchObject({
      title: "Milk and bread",
      dueDate: "2026-12-24",
    });
  });

  it("queues each user action in order, each with only the fields it changes", async () => {
    await ownedBy();
    const listId = await createList("L");
    const taskId = await createTask(listId, "Milk");
    await renameList(listId, "Groceries");
    await setTaskSort(listId, "alphabetical");
    await updateTask(taskId, { important: true });
    await setCompleted(taskId, true);
    await setCompleted(taskId, false);
    await deleteTask(taskId);
    await updateSettings(false);
    await deleteList(listId);
    const types = (await outbox()).map((c) => c.type);
    expect(types).toEqual([
      "list.create",
      "task.create",
      "list.update",
      "list.setTaskSort",
      "task.update",
      "task.setCompleted",
      "task.setCompleted",
      "task.delete",
      "settings.update",
      "list.delete",
    ]);
    expect((await outbox())[4]).toEqual(
      expect.objectContaining({ type: "task.update", taskId, important: true }),
    );
    expect((await outbox())[4]).not.toHaveProperty("title");
    expect(await db.memberships.get([listId, kari.id])).toMatchObject({ taskSort: "alphabetical" });
    expect((await db.lists.get(listId))?.deletedAt).toEqual(expect.any(Number));
    expect(await getMeta("settings")).toEqual({ confirmDelete: false });
  });

  it("completes with the device's time and the user", async () => {
    await ownedBy();
    const listId = await createList("L");
    const taskId = await createTask(listId, "Milk");
    const before = Date.now();
    await setCompleted(taskId, true);
    const task = await db.tasks.get(taskId);
    expect(task?.completedBy).toBe(kari.id);
    expect(task?.completedAt).toBeGreaterThanOrEqual(before);
  });

  it("tells the sync engine about each change", async () => {
    await ownedBy();
    const listener = vi.fn();
    const unsubscribe = localChanges.subscribe(listener);
    await createList("L");
    unsubscribe();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("undo (rule 3, TA-04)", () => {
  it("removes a delete that has not been sent, and the task is back as it was", async () => {
    await ownedBy();
    const listId = await createList("L");
    const taskId = await createTask(listId, "Milk");
    const before = await db.tasks.get(taskId);
    await deleteTask(taskId);
    expect((await db.tasks.get(taskId))?.deletedAt).not.toBeNull();
    await restoreTask(taskId);
    expect((await outbox()).map((c) => c.type)).toEqual(["list.create", "task.create"]);
    expect(await db.tasks.get(taskId)).toMatchObject({
      deletedAt: null,
      sortKey: before?.sortKey,
    });
  });

  it("queues task.restore when the delete was already sent", async () => {
    await ownedBy();
    const listId = await createList("L");
    const taskId = await createTask(listId, "Milk");
    await deleteTask(taskId);
    await db.outbox.toCollection().modify({ sentAt: Date.now() });
    await restoreTask(taskId);
    expect((await outbox()).map((c) => c.type)).toEqual([
      "list.create",
      "task.create",
      "task.delete",
      "task.restore",
    ]);
    expect((await db.tasks.get(taskId))?.deletedAt).toBeNull();
  });
});

describe("a failed local write (FR-036)", () => {
  it("throws NotSavedError and queues nothing", async () => {
    await ownedBy();
    const listId = await createList("L");
    vi.spyOn(db.outbox, "add").mockRejectedValueOnce(
      new DOMException("full", "QuotaExceededError"),
    );
    await expect(createTask(listId, "Milk")).rejects.toBeInstanceOf(NotSavedError);
    expect(await db.tasks.count()).toBe(0);
    expect(await db.outbox.count()).toBe(1);
  });

  it("throws NotSavedError when no user owns the copy", async () => {
    await expect(createList("L")).rejects.toBeInstanceOf(NotSavedError);
  });
});

import { listColors, sortKey } from "@muni/shared";
import { describe, expect, it, vi } from "vitest";
import {
  addToMyDay,
  createList,
  createTask,
  deleteList,
  deleteTask,
  NotSavedError,
  removeFromMyDay,
  removeReminder,
  renameList,
  setReminder,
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

  const byKey = <T extends { sortKey: string }>(rows: T[]) =>
    [...rows].sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1));

  it("keeps the order of tasks added at the same time, each before the one before (SC-002)", async () => {
    await ownedBy();
    const listId = await createList("L");
    await Promise.all(["A", "B", "C", "D", "E"].map((title) => createTask(listId, title)));
    const tasks = await db.tasks.toArray();
    expect(new Set(tasks.map((task) => task.sortKey)).size).toBe(5);
    expect(byKey(tasks).map((task) => task.title)).toEqual(["E", "D", "C", "B", "A"]);
  });

  it("adds each task before the first, and changes no other task (feature 3b FR-014, R4)", async () => {
    await ownedBy();
    const listId = await createList("L");
    for (const title of ["Milk", "Bread", "Eggs"]) await createTask(listId, title);
    const before = await db.tasks.where("listId").equals(listId).toArray();
    const smallest = byKey(before)[0]!.sortKey;

    const newest = await createTask(listId, "Butter");
    const after = await db.tasks.where("listId").equals(listId).toArray();
    expect(byKey(after).map((t) => t.title)).toEqual(["Butter", "Eggs", "Bread", "Milk"]);
    expect((await db.tasks.get(newest))!.sortKey < smallest).toBe(true);
    // The older tasks keep their keys.
    for (const task of before) expect((await db.tasks.get(task.id))!.sortKey).toBe(task.sortKey);
    expect(after.every((t) => t.createdBy === kari.id)).toBe(true);
  });

  it("goes before the first task also when it was moved there, or completed", async () => {
    await ownedBy();
    const listId = await createList("L");
    const milk = await createTask(listId, "Milk");
    await updateTask(milk, { sortKey: "Zz" });
    const done = await createTask(listId, "Done");
    await setCompleted(done, true);
    const bread = await createTask(listId, "Bread");
    const keys = (await db.tasks.where("listId").equals(listId).toArray()).map((t) => t.sortKey);
    expect((await db.tasks.get(bread))!.sortKey).toBe([...keys].sort()[0]);
  });

  it("keeps every key valid after 200 tasks in a row (feature 3b R4)", async () => {
    await ownedBy();
    const listId = await createList("L");
    for (let i = 0; i < 200; i++) await createTask(listId, `Task ${i}`);
    const tasks = byKey(await db.tasks.where("listId").equals(listId).toArray());
    for (const task of tasks)
      expect(sortKey.safeParse(task.sortKey).success, task.sortKey).toBe(true);
    expect(tasks[0]!.title).toBe("Task 199");
    expect(tasks.at(-1)!.title).toBe("Task 0");
  }, 30_000);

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

describe("My Day on the device (feature 5 contracts/local-store.md)", () => {
  it("writes the entry and its outbox entry together, with today's local date", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 14, 23, 59));
    try {
      await ownedBy();
      const listId = await createList("Groceries");
      const taskId = await createTask(listId, "Milk");
      const before = await db.tasks.get(taskId);
      await addToMyDay(taskId);
      expect(await db.myDay.get(taskId)).toMatchObject({ date: "2026-12-14", deletedAt: null });
      const entry = (await db.outbox.toArray()).at(-1)!;
      expect(entry.change).toMatchObject({ type: "myDay.add", taskId, date: "2026-12-14" });
      expect(entry.rowKey).toBe(`myDay:${taskId}`);
      // An add just after midnight belongs to the new day (research R6).
      vi.setSystemTime(new Date(2026, 11, 15, 0, 0, 30));
      await addToMyDay(taskId);
      expect(await db.myDay.get(taskId)).toMatchObject({ date: "2026-12-15" });
      // The task never changes (FR-014).
      expect(await db.tasks.get(taskId)).toEqual(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("removes with an outbox entry, and leaves the task alone", async () => {
    await ownedBy();
    const listId = await createList("Groceries");
    const taskId = await createTask(listId, "Milk");
    await addToMyDay(taskId);
    await removeFromMyDay(taskId);
    expect((await db.myDay.get(taskId))?.deletedAt).not.toBeNull();
    expect((await outbox()).map((c) => c.type)).toEqual([
      "list.create",
      "task.create",
      "myDay.add",
      "myDay.remove",
    ]);
    expect(await db.tasks.get(taskId)).toMatchObject({ title: "Milk", deletedAt: null });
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

describe("reminders on the device (feature 6 contracts/local-store.md)", () => {
  const hour = 60 * 60 * 1000;

  it("writes the reminder and its outbox entry together", async () => {
    await ownedBy();
    const listId = await createList("L");
    const taskId = await createTask(listId, "Milk");
    const at = Date.now() + hour;
    await setReminder(taskId, at);
    expect(await db.reminders.get(taskId)).toMatchObject({
      remindAt: at,
      outcome: null,
      deletedAt: null,
    });
    const entry = (await db.outbox.orderBy("seq").last())!;
    expect(entry.change).toMatchObject({ type: "reminder.set", taskId, remindAt: at });
    expect(entry.rowKey).toBe(`reminder:${taskId}`);
  });

  it("removes a reminder by marking it deleted, with an outbox entry", async () => {
    await ownedBy();
    const listId = await createList("L");
    const taskId = await createTask(listId, "Milk");
    await setReminder(taskId, Date.now() + hour);
    await removeReminder(taskId);
    expect((await db.reminders.get(taskId))?.deletedAt).not.toBeNull();
    expect((await outbox()).map((change) => change.type)).toEqual([
      "list.create",
      "task.create",
      "reminder.set",
      "reminder.remove",
    ]);
  });

  it("refuses a time that is not in the future and queues nothing (FR-008)", async () => {
    await ownedBy();
    const listId = await createList("L");
    const taskId = await createTask(listId, "Milk");
    const before = await db.outbox.count();
    await expect(setReminder(taskId, Date.now() - 1000)).rejects.toThrow(RangeError);
    expect(await db.outbox.count()).toBe(before);
    expect(await db.reminders.get(taskId)).toBeUndefined();
  });

  it("adds a new task with a reminder as two outbox entries, the task's first (FR-009)", async () => {
    await ownedBy();
    const listId = await createList("L");
    const at = Date.now() + hour;
    const taskId = await createTask(listId, "Milk", { remindAt: at });
    expect(await db.tasks.get(taskId)).toMatchObject({ title: "Milk" });
    expect(await db.reminders.get(taskId)).toMatchObject({ remindAt: at });
    const entries = await db.outbox.orderBy("seq").toArray();
    expect(entries.slice(-2).map((entry) => entry.change.type)).toEqual([
      "task.create",
      "reminder.set",
    ]);
  });

  it("adds a task without a reminder as one entry", async () => {
    await ownedBy();
    const listId = await createList("L");
    await createTask(listId, "Milk", { remindAt: null });
    expect(await db.reminders.count()).toBe(0);
    expect((await outbox()).map((change) => change.type)).toEqual(["list.create", "task.create"]);
  });
});

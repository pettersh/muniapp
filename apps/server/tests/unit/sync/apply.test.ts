import { randomUUID } from "node:crypto";
import type { ChangeOutcome, SyncChange } from "@muni/shared";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Db } from "../../../src/db/client.js";
import * as schema from "../../../src/db/schema.js";
import { WriteGate } from "../../../src/db/write-gate.js";
import {
  findOutcome,
  recordOutcome,
  removeOldOutcomes,
} from "../../../src/sync/applied-changes.js";
import {
  actionFor,
  applyChange,
  isPersonalChange,
  maxReminderAheadMs,
} from "../../../src/sync/apply.js";
import { addList, addMember, addTask, addUser } from "../fixtures.js";
import { temporaryDatabase } from "../helpers.js";

type NewChange = SyncChange extends infer C
  ? C extends SyncChange
    ? Omit<C, "id">
    : never
  : never;

function setup() {
  const { db } = temporaryDatabase();
  const owner = addUser(db);
  const editor = addUser(db);
  const stranger = addUser(db);
  const listId = addList(db, { owner, name: "Groceries" });
  addMember(db, { listId, userId: editor, role: "editor" });
  const taskId = addTask(db, { listId, createdBy: owner, title: "Milk" });
  const apply = (userId: string, change: NewChange, now = 5_000): ChangeOutcome =>
    db.transaction((tx) =>
      applyChange(
        tx,
        { userId, isAdmin: false },
        { id: randomUUID(), ...change } as SyncChange,
        now,
      ),
    );
  return { db, owner, editor, stranger, listId, taskId, apply };
}

const counter = (db: Db) => db.select().from(schema.syncCounter).get()!.value;
const taskOf = (db: Db, id: string) =>
  db.select().from(schema.task).where(eq(schema.task.id, id)).get()!;
const listOf = (db: Db, id: string) =>
  db.select().from(schema.list).where(eq(schema.list.id, id)).get()!;

describe("applying changes (data-model.md Rules for changes)", () => {
  it("list.create makes the list and the owner's membership with one version", () => {
    const { db, stranger, apply } = setup();
    const listId = randomUUID();
    expect(apply(stranger, { type: "list.create", listId, name: "New", color: "green" })).toEqual({
      outcome: "applied",
    });
    const list = listOf(db, listId);
    expect(list).toMatchObject({ name: "New", color: "green", createdAt: 5000, deletedAt: null });
    const member = db
      .select()
      .from(schema.membership)
      .where(eq(schema.membership.listId, listId))
      .get()!;
    expect(member).toMatchObject({ userId: stranger, role: "owner", taskSort: "manual" });
    expect(member.version).toBe(list.version);
    expect(list.version).toBe(counter(db));
  });

  it("list.create with an ID in use: applied for the same owner, invalid for another", () => {
    const { owner, editor, listId, apply } = setup();
    expect(apply(owner, { type: "list.create", listId, name: "x", color: "blue" }).outcome).toBe(
      "applied",
    );
    expect(apply(editor, { type: "list.create", listId, name: "x", color: "blue" })).toEqual({
      outcome: "rejected",
      reason: "invalid",
    });
  });

  it("list.update and list.delete set the fields, the time and a new version", () => {
    const { db, owner, listId, apply } = setup();
    const before = counter(db);
    expect(apply(owner, { type: "list.update", listId, name: "Weekend" }).outcome).toBe("applied");
    expect(listOf(db, listId)).toMatchObject({ name: "Weekend", updatedAt: 5000 });
    expect(listOf(db, listId).version).toBe(before + 1);
    expect(apply(owner, { type: "list.delete", listId }, 6000).outcome).toBe("applied");
    expect(listOf(db, listId).deletedAt).toBe(6000);
    expect(listOf(db, listId).version).toBe(before + 2);
  });

  it("list.setTaskSort changes only the actor's membership", () => {
    const { db, owner, editor, listId, apply } = setup();
    expect(apply(editor, { type: "list.setTaskSort", listId, taskSort: "important" }).outcome).toBe(
      "applied",
    );
    const sorts = db.select().from(schema.membership).all();
    expect(sorts.find((m) => m.userId === editor)?.taskSort).toBe("important");
    expect(sorts.find((m) => m.userId === owner)?.taskSort).toBe("manual");
  });

  it("task.create sets created_by to the actor, whatever the app sends", () => {
    const { db, editor, listId, apply } = setup();
    const taskId = randomUUID();
    const change = {
      type: "task.create",
      taskId,
      listId,
      title: "Bread",
      sortKey: "a1",
      dueDate: "2026-12-24",
      important: true,
      createdBy: "someone-else",
    } as NewChange;
    expect(apply(editor, change).outcome).toBe("applied");
    expect(taskOf(db, taskId)).toMatchObject({
      createdBy: editor,
      title: "Bread",
      dueDate: "2026-12-24",
      important: true,
      completedAt: null,
    });
  });

  it("task.create with an ID in use: applied for the same creator, invalid otherwise", () => {
    const { owner, editor, listId, taskId, apply } = setup();
    const create = {
      type: "task.create",
      taskId,
      listId,
      title: "Milk",
      sortKey: "a0",
      dueDate: null,
      important: false,
    } as const;
    expect(apply(owner, create).outcome).toBe("applied");
    expect(apply(editor, create)).toEqual({ outcome: "rejected", reason: "invalid" });
  });

  it("task.update sets only the fields it names", () => {
    const { db, owner, taskId, apply } = setup();
    apply(owner, { type: "task.update", taskId, important: true });
    apply(owner, { type: "task.update", taskId, title: "Oat milk" });
    expect(taskOf(db, taskId)).toMatchObject({ title: "Oat milk", important: true });
    apply(owner, { type: "task.update", taskId, dueDate: "2026-12-24", sortKey: "Zz" });
    apply(owner, { type: "task.update", taskId, dueDate: null });
    expect(taskOf(db, taskId)).toMatchObject({ dueDate: null, sortKey: "Zz", title: "Oat milk" });
  });

  it("task.setCompleted keeps the device's time, but never later than the server's", () => {
    const { db, editor, taskId, apply } = setup();
    apply(editor, { type: "task.setCompleted", taskId, completed: true, completedAt: 4000 });
    expect(taskOf(db, taskId)).toMatchObject({ completedAt: 4000, completedBy: editor });
    apply(editor, { type: "task.setCompleted", taskId, completed: true, completedAt: 9_999_999 });
    expect(taskOf(db, taskId).completedAt).toBe(5000);
    apply(editor, { type: "task.setCompleted", taskId, completed: false });
    expect(taskOf(db, taskId)).toMatchObject({ completedAt: null, completedBy: null });
  });

  it("task.delete, then task_deleted for other changes, and task.restore brings it back", () => {
    const { db, owner, taskId, apply } = setup();
    expect(apply(owner, { type: "task.delete", taskId }).outcome).toBe("applied");
    const outcome = apply(owner, { type: "task.update", taskId, title: "x" });
    expect(outcome).toMatchObject({
      outcome: "rejected",
      reason: "task_deleted",
      current: { kind: "task", row: { id: taskId, deletedAt: 5000, title: "Milk" } },
    });
    expect(apply(owner, { type: "task.restore", taskId }).outcome).toBe("applied");
    expect(taskOf(db, taskId).deletedAt).toBeNull();
  });

  it("changes to a deleted list, or a task in it, are list_deleted with the list", () => {
    const { owner, editor, listId, taskId, apply } = setup();
    apply(owner, { type: "list.delete", listId });
    for (const change of [
      { type: "list.update", listId, name: "x" },
      { type: "list.setTaskSort", listId, taskSort: "manual" },
      { type: "task.update", taskId, title: "x" },
      { type: "task.restore", taskId },
      {
        type: "task.create",
        taskId: randomUUID(),
        listId,
        title: "x",
        sortKey: "a0",
        dueDate: null,
        important: false,
      },
    ] as NewChange[]) {
      expect(apply(editor, change), change.type).toMatchObject({
        outcome: "rejected",
        reason: "list_deleted",
        current: { kind: "list", row: { id: listId } },
      });
    }
  });

  it("not_found for a list or task that does not exist", () => {
    const { owner, apply } = setup();
    expect(apply(owner, { type: "list.update", listId: randomUUID(), name: "x" })).toEqual({
      outcome: "rejected",
      reason: "not_found",
    });
    expect(apply(owner, { type: "task.delete", taskId: randomUUID() })).toEqual({
      outcome: "rejected",
      reason: "not_found",
    });
  });

  it("forbidden for an editor's list.delete (with the list), and a non-member (without)", () => {
    const { owner, editor, stranger, listId, taskId, apply } = setup();
    expect(apply(editor, { type: "list.delete", listId })).toMatchObject({
      outcome: "rejected",
      reason: "forbidden",
      current: { kind: "list" },
    });
    expect(apply(stranger, { type: "task.update", taskId, title: "x" })).toEqual({
      outcome: "rejected",
      reason: "forbidden",
    });
    expect(apply(owner, { type: "list.delete", listId }).outcome).toBe("applied");
  });

  it("settings.update changes confirm_delete without a version", () => {
    const { db, owner, apply } = setup();
    const before = counter(db);
    expect(apply(owner, { type: "settings.update", confirmDelete: false }).outcome).toBe("applied");
    const row = db.select().from(schema.user).where(eq(schema.user.id, owner)).get()!;
    expect(row.confirmDelete).toBe(false);
    expect(counter(db)).toBe(before);
  });

  it("maps every change type to an action", () => {
    expect(Object.keys(actionFor)).toHaveLength(14);
  });
});

describe("My Day changes (feature 5 contracts/sync-api.md Answers)", () => {
  const myDayOf = (db: Db, userId: string, taskId: string) =>
    db
      .select()
      .from(schema.myDayItem)
      .where(and(eq(schema.myDayItem.userId, userId), eq(schema.myDayItem.taskId, taskId)))
      .get();

  it("maps myDay.add to list.view and myDay.remove to myDay.update", () => {
    expect(actionFor["myDay.add"]).toBe("list.view");
    expect(actionFor["myDay.remove"]).toBe("myDay.update");
  });

  it("myDay.add inserts the actor's row with a new version, and never writes the task", () => {
    const { db, editor, taskId, apply } = setup();
    const before = taskOf(db, taskId);
    expect(apply(editor, { type: "myDay.add", taskId, date: "2026-12-14" })).toEqual({
      outcome: "applied",
    });
    expect(myDayOf(db, editor, taskId)).toMatchObject({
      date: "2026-12-14",
      addedAt: 5000,
      updatedAt: 5000,
      deletedAt: null,
      version: counter(db),
    });
    expect(taskOf(db, taskId)).toEqual(before);
  });

  it("myDay.add again updates the one row, and revives a removed one", () => {
    const { db, owner, taskId, apply } = setup();
    apply(owner, { type: "myDay.add", taskId, date: "2026-12-13" }, 1_000);
    apply(owner, { type: "myDay.remove", taskId }, 2_000);
    expect(myDayOf(db, owner, taskId)).toMatchObject({ deletedAt: 2000 });
    apply(owner, { type: "myDay.add", taskId, date: "2026-12-14" }, 3_000);
    expect(myDayOf(db, owner, taskId)).toMatchObject({
      date: "2026-12-14",
      addedAt: 3000,
      deletedAt: null,
    });
    expect(db.select().from(schema.myDayItem).all()).toHaveLength(1);
  });

  it("myDay.add of a completed task is applied", () => {
    const { db, owner, listId, apply } = setup();
    const done = addTask(db, { listId, createdBy: owner, completedAt: 10 });
    expect(apply(owner, { type: "myDay.add", taskId: done, date: "2026-12-14" }).outcome).toBe(
      "applied",
    );
  });

  it("myDay.add rejections never carry the current row", () => {
    const { db, owner, stranger, listId, taskId, apply } = setup();
    const add = (id: string) => ({ type: "myDay.add" as const, taskId: id, date: "2026-12-14" });
    expect(apply(owner, add(randomUUID()))).toEqual({ outcome: "rejected", reason: "not_found" });
    expect(apply(stranger, add(taskId))).toEqual({ outcome: "rejected", reason: "forbidden" });
    const gone = addTask(db, { listId, createdBy: owner, deletedAt: 9 });
    expect(apply(owner, add(gone))).toEqual({ outcome: "rejected", reason: "task_deleted" });
    apply(owner, { type: "list.delete", listId });
    expect(apply(owner, add(taskId))).toEqual({ outcome: "rejected", reason: "list_deleted" });
    expect(db.select().from(schema.myDayItem).all()).toEqual([]);
  });

  it("myDay.remove touches only the actor's row, and takes no version when there is none", () => {
    const { db, owner, editor, stranger, taskId, apply } = setup();
    apply(owner, { type: "myDay.add", taskId, date: "2026-12-14" });
    apply(editor, { type: "myDay.add", taskId, date: "2026-12-14" });
    const before = counter(db);
    expect(apply(stranger, { type: "myDay.remove", taskId })).toEqual({ outcome: "applied" });
    expect(counter(db)).toBe(before);
    expect(apply(owner, { type: "myDay.remove", taskId }, 7_000)).toEqual({ outcome: "applied" });
    expect(myDayOf(db, owner, taskId)).toMatchObject({ deletedAt: 7000, version: before + 1 });
    expect(myDayOf(db, editor, taskId)).toMatchObject({ deletedAt: null });
    // Removing again changes nothing.
    expect(apply(owner, { type: "myDay.remove", taskId }).outcome).toBe("applied");
    expect(counter(db)).toBe(before + 1);
  });

  it("myDay.remove works after the user left the list", () => {
    const { db, editor, listId, taskId, apply } = setup();
    apply(editor, { type: "myDay.add", taskId, date: "2026-12-14" });
    db.update(schema.membership)
      .set({ deletedAt: 6 })
      .where(and(eq(schema.membership.listId, listId), eq(schema.membership.userId, editor)))
      .run();
    expect(apply(editor, { type: "myDay.remove", taskId }, 8_000)).toEqual({ outcome: "applied" });
    expect(myDayOf(db, editor, taskId)).toMatchObject({ deletedAt: 8000 });
  });
});

describe("reminder changes (feature 6 contracts/sync-api.md Answers)", () => {
  const reminderOf = (db: Db, userId: string, taskId: string) =>
    db
      .select()
      .from(schema.reminder)
      .where(and(eq(schema.reminder.userId, userId), eq(schema.reminder.taskId, taskId)))
      .get();
  const set = (taskId: string, remindAt: number) =>
    ({ type: "reminder.set", taskId, remindAt }) as const;

  it("maps reminder.set to list.view and reminder.remove to reminder.update", () => {
    expect(actionFor["reminder.set"]).toBe("list.view");
    expect(actionFor["reminder.remove"]).toBe("reminder.update");
  });

  it("counts reminder changes as personal, like My Day", () => {
    const id = randomUUID();
    expect(isPersonalChange({ id, type: "reminder.set", taskId: id, remindAt: 1 })).toBe(true);
    expect(isPersonalChange({ id, type: "reminder.remove", taskId: id })).toBe(true);
    expect(isPersonalChange({ id, type: "myDay.remove", taskId: id })).toBe(true);
    expect(isPersonalChange({ id, type: "task.delete", taskId: id })).toBe(false);
  });

  it("reminder.set inserts the actor's row with a new version, and never writes the task", () => {
    const { db, editor, taskId, apply } = setup();
    const before = taskOf(db, taskId);
    expect(apply(editor, set(taskId, 60_000))).toEqual({ outcome: "applied" });
    expect(reminderOf(db, editor, taskId)).toEqual({
      userId: editor,
      taskId,
      remindAt: 60_000,
      outcome: null,
      outcomeAt: null,
      claimedAt: null,
      updatedAt: 5000,
      deletedAt: null,
      version: counter(db),
    });
    expect(taskOf(db, taskId)).toEqual(before);
  });

  it("reminder.set again clears the outcome, the claim and a removal, in one row", () => {
    const { db, owner, taskId, apply } = setup();
    apply(owner, set(taskId, 10_000), 1_000);
    db.update(schema.reminder)
      .set({ outcome: "sent", outcomeAt: 10_500, claimedAt: 10_100 })
      .where(eq(schema.reminder.taskId, taskId))
      .run();
    apply(owner, set(taskId, 90_000), 20_000);
    expect(reminderOf(db, owner, taskId)).toMatchObject({
      remindAt: 90_000,
      outcome: null,
      outcomeAt: null,
      claimedAt: null,
      deletedAt: null,
    });
    apply(owner, { type: "reminder.remove", taskId }, 21_000);
    apply(owner, set(taskId, 95_000), 22_000);
    expect(reminderOf(db, owner, taskId)).toMatchObject({ remindAt: 95_000, deletedAt: null });
    expect(db.select().from(schema.reminder).all()).toHaveLength(1);
  });

  it("reminder.set accepts a time in the past and a completed task", () => {
    const { db, owner, listId, taskId, apply } = setup();
    expect(apply(owner, set(taskId, 1_000), 5_000).outcome).toBe("applied");
    const done = addTask(db, { listId, createdBy: owner, completedAt: 10 });
    expect(apply(owner, set(done, 9_000)).outcome).toBe("applied");
  });

  it("reminder.set refuses a time more than 5 years ahead as invalid", () => {
    const { db, owner, taskId, apply } = setup();
    expect(apply(owner, set(taskId, 5_000 + maxReminderAheadMs + 1))).toEqual({
      outcome: "rejected",
      reason: "invalid",
    });
    expect(apply(owner, set(taskId, 5_000 + maxReminderAheadMs)).outcome).toBe("applied");
    expect(db.select().from(schema.reminder).all()).toHaveLength(1);
  });

  it("reminder.set rejections never carry the current row", () => {
    const { db, owner, stranger, listId, taskId, apply } = setup();
    expect(apply(owner, set(randomUUID(), 9_000))).toEqual({
      outcome: "rejected",
      reason: "not_found",
    });
    expect(apply(stranger, set(taskId, 9_000))).toEqual({
      outcome: "rejected",
      reason: "forbidden",
    });
    const gone = addTask(db, { listId, createdBy: owner, deletedAt: 9 });
    expect(apply(owner, set(gone, 9_000))).toEqual({ outcome: "rejected", reason: "task_deleted" });
    apply(owner, { type: "list.delete", listId });
    expect(apply(owner, set(taskId, 9_000))).toEqual({
      outcome: "rejected",
      reason: "list_deleted",
    });
    expect(db.select().from(schema.reminder).all()).toEqual([]);
  });

  it("reminder.remove touches only the actor's row, and takes no version when there is none", () => {
    const { db, owner, editor, stranger, taskId, apply } = setup();
    apply(owner, set(taskId, 9_000));
    apply(editor, set(taskId, 9_000));
    const before = counter(db);
    expect(apply(stranger, { type: "reminder.remove", taskId })).toEqual({ outcome: "applied" });
    expect(counter(db)).toBe(before);
    expect(apply(owner, { type: "reminder.remove", taskId }, 7_000)).toEqual({
      outcome: "applied",
    });
    expect(reminderOf(db, owner, taskId)).toMatchObject({ deletedAt: 7000, version: before + 1 });
    expect(reminderOf(db, editor, taskId)).toMatchObject({ deletedAt: null });
    expect(apply(owner, { type: "reminder.remove", taskId }).outcome).toBe("applied");
    expect(counter(db)).toBe(before + 1);
  });

  it("reminder.remove works after the user left the list", () => {
    const { db, editor, listId, taskId, apply } = setup();
    apply(editor, set(taskId, 9_000));
    db.update(schema.membership)
      .set({ deletedAt: 6 })
      .where(and(eq(schema.membership.listId, listId), eq(schema.membership.userId, editor)))
      .run();
    expect(apply(editor, { type: "reminder.remove", taskId }, 8_000)).toEqual({
      outcome: "applied",
    });
    expect(reminderOf(db, editor, taskId)).toMatchObject({ deletedAt: 8000 });
  });
});

describe("the record of applied changes (research R3)", () => {
  it("stores the outcome without the current row, per user", () => {
    const { db } = temporaryDatabase();
    const changeId = randomUUID();
    recordOutcome(
      db,
      "u1",
      changeId,
      {
        outcome: "rejected",
        reason: "task_deleted",
        current: {
          kind: "list",
          row: {
            id: "l",
            name: "Secret",
            color: "blue",
            createdAt: 0,
            updatedAt: 0,
            deletedAt: 1,
          },
        },
      },
      1,
    );
    expect(findOutcome(db, "u1", changeId)).toEqual({
      outcome: "rejected",
      reason: "task_deleted",
    });
    expect(findOutcome(db, "u2", changeId)).toBeNull();
    expect(JSON.stringify(db.select().from(schema.appliedChange).all())).not.toContain("Secret");
  });

  it("removes outcomes older than 30 days, only while the gate is open", () => {
    const { db } = temporaryDatabase();
    const day = 24 * 60 * 60 * 1000;
    const now = 100 * day;
    recordOutcome(db, "u1", randomUUID(), { outcome: "applied" }, now - 31 * day);
    recordOutcome(db, "u1", randomUUID(), { outcome: "applied" }, now - 29 * day);
    expect(removeOldOutcomes(db, new WriteGate(() => false), now)).toBe(0);
    expect(removeOldOutcomes(db, WriteGate.alwaysOpen(), now)).toBe(1);
    expect(db.select().from(schema.appliedChange).all()).toHaveLength(1);
  });
});

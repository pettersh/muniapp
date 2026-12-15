import { describe, expect, it } from "vitest";
import {
  applyListChange,
  applyMembershipChange,
  applyMyDayChange,
  applyReminderChange,
  applySettingsChange,
  applyTaskChange,
  rowKeyOf,
  type SyncChange,
  type TaskRow,
} from "../src/index.js";

const ctx = { userId: "u1", now: 1000 };
const listId = "11111111-1111-4111-8111-111111111111";
const taskId = "22222222-2222-4222-8222-222222222222";
const c = (change: Omit<SyncChange, "id">) =>
  ({ id: crypto.randomUUID(), ...change }) as SyncChange;

const task: TaskRow = {
  id: taskId,
  listId,
  title: "Milk",
  dueDate: null,
  important: false,
  sortKey: "a0",
  completedAt: null,
  completedBy: null,
  createdBy: "u1",
  createdAt: 1,
  updatedAt: 1,
  deletedAt: null,
};

describe("applying changes (data-model.md Rules for changes)", () => {
  it("creates a list and the owner's membership", () => {
    const create = c({ type: "list.create", listId, name: "Groceries", color: "green" });
    expect(applyListChange(undefined, create, ctx)).toEqual({
      id: listId,
      name: "Groceries",
      color: "green",
      createdAt: 1000,
      updatedAt: 1000,
      deletedAt: null,
    });
    expect(applyMembershipChange(undefined, create, ctx)).toMatchObject({
      listId,
      userId: "u1",
      role: "owner",
      taskSort: "manual",
    });
  });

  it("renames and deletes a list, and sets the task sort on the membership", () => {
    const list = applyListChange(
      undefined,
      c({ type: "list.create", listId, name: "A", color: "blue" }),
      { ...ctx, now: 1 },
    );
    const renamed = applyListChange(list, c({ type: "list.update", listId, name: "B" }), ctx);
    expect(renamed).toMatchObject({ name: "B", updatedAt: 1000, deletedAt: null });
    expect(applyListChange(renamed, c({ type: "list.delete", listId }), ctx)?.deletedAt).toBe(1000);
    const sort = c({ type: "list.setTaskSort", listId, taskSort: "important" });
    expect(applyListChange(renamed, sort, ctx)).toBe(renamed);
    const membership = applyMembershipChange(
      undefined,
      c({ type: "list.create", listId, name: "A", color: "blue" }),
      ctx,
    );
    expect(applyMembershipChange(membership, sort, ctx)?.taskSort).toBe("important");
  });

  it("sets only the fields a task.update names", () => {
    const updated = applyTaskChange(
      { ...task, important: true },
      c({ type: "task.update", taskId, title: "Oat milk" }),
      ctx,
    );
    expect(updated).toEqual({ ...task, important: true, title: "Oat milk", updatedAt: 1000 });
    const cleared = applyTaskChange(
      { ...task, dueDate: "2026-12-24" },
      c({ type: "task.update", taskId, dueDate: null }),
      ctx,
    );
    expect(cleared?.dueDate).toBeNull();
  });

  it("completes with the device's time and the user, and clears both", () => {
    const done = applyTaskChange(
      task,
      c({ type: "task.setCompleted", taskId, completed: true, completedAt: 500 }),
      ctx,
    );
    expect(done).toMatchObject({ completedAt: 500, completedBy: "u1" });
    const undone = applyTaskChange(
      done,
      c({ type: "task.setCompleted", taskId, completed: false }),
      ctx,
    );
    expect(undone).toMatchObject({ completedAt: null, completedBy: null });
  });

  it("deletes and restores a task", () => {
    const deleted = applyTaskChange(task, c({ type: "task.delete", taskId }), ctx);
    expect(deleted?.deletedAt).toBe(1000);
    expect(
      applyTaskChange(deleted, c({ type: "task.restore", taskId }), ctx)?.deletedAt,
    ).toBeNull();
  });

  it("creates a task, with the user as creator", () => {
    const created = applyTaskChange(
      undefined,
      c({
        type: "task.create",
        taskId,
        listId,
        title: "Milk",
        sortKey: "a0",
        dueDate: "2026-12-24",
        important: true,
      }),
      ctx,
    );
    expect(created).toMatchObject({ createdBy: "u1", dueDate: "2026-12-24", important: true });
  });

  it("leaves a row alone for a change to another row, or with no row", () => {
    const other = c({ type: "task.delete", taskId: "33333333-3333-4333-8333-333333333333" });
    expect(applyTaskChange(task, other, ctx)).toBe(task);
    expect(applyTaskChange(undefined, c({ type: "task.delete", taskId }), ctx)).toBeUndefined();
  });

  it("changes the settings", () => {
    expect(
      applySettingsChange(
        { confirmDelete: true },
        c({ type: "settings.update", confirmDelete: false }),
      ),
    ).toEqual({ confirmDelete: false });
  });

  it("keys changes by row, with the list and its membership together", () => {
    expect(rowKeyOf(c({ type: "list.setTaskSort", listId, taskSort: "manual" }))).toBe(
      `list:${listId}`,
    );
    expect(rowKeyOf(c({ type: "task.delete", taskId }))).toBe(`task:${taskId}`);
    expect(rowKeyOf(c({ type: "settings.update", confirmDelete: true }))).toBe("settings");
    expect(rowKeyOf(c({ type: "myDay.add", taskId, date: "2026-12-14" }))).toBe(`myDay:${taskId}`);
    expect(rowKeyOf(c({ type: "myDay.remove", taskId }))).toBe(`myDay:${taskId}`);
    expect(rowKeyOf(c({ type: "reminder.set", taskId, remindAt: 5 }))).toBe(`reminder:${taskId}`);
    expect(rowKeyOf(c({ type: "reminder.remove", taskId }))).toBe(`reminder:${taskId}`);
  });
});

describe("applying My Day changes (feature 5 data-model.md my_day_item)", () => {
  const add = (date: string) => c({ type: "myDay.add", taskId, date });
  const remove = c({ type: "myDay.remove", taskId });

  it("adds a task", () => {
    expect(applyMyDayChange(undefined, add("2026-12-14"), ctx)).toEqual({
      taskId,
      date: "2026-12-14",
      addedAt: 1000,
      updatedAt: 1000,
      deletedAt: null,
    });
  });

  it("revives a removed entry with the new date and time", () => {
    const old = { taskId, date: "2026-12-10", addedAt: 1, updatedAt: 2, deletedAt: 2 };
    expect(applyMyDayChange(old, add("2026-12-14"), ctx)).toEqual({
      taskId,
      date: "2026-12-14",
      addedAt: 1000,
      updatedAt: 1000,
      deletedAt: null,
    });
  });

  it("removes a task, and leaves nothing to remove alone", () => {
    const row = { taskId, date: "2026-12-14", addedAt: 1, updatedAt: 1, deletedAt: null };
    expect(applyMyDayChange(row, remove, ctx)).toEqual({
      ...row,
      updatedAt: 1000,
      deletedAt: 1000,
    });
    expect(applyMyDayChange(undefined, remove, ctx)).toBeUndefined();
  });

  it("ignores other changes and other tasks", () => {
    const row = { taskId, date: "2026-12-14", addedAt: 1, updatedAt: 1, deletedAt: null };
    expect(applyMyDayChange(row, c({ type: "task.delete", taskId }), ctx)).toBe(row);
    const other = c({ type: "myDay.remove", taskId: listId });
    expect(applyMyDayChange(row, other, ctx)).toBe(row);
  });
});

describe("applying reminder changes (feature 6 contracts/sync-api.md)", () => {
  const set = (remindAt: number) => c({ type: "reminder.set", taskId, remindAt });
  const remove = c({ type: "reminder.remove", taskId });
  const waiting = {
    taskId,
    remindAt: 500,
    outcome: null,
    outcomeAt: null,
    updatedAt: 1,
    deletedAt: null,
  };

  it("sets a reminder", () => {
    expect(applyReminderChange(undefined, set(5000), ctx)).toEqual({
      ...waiting,
      remindAt: 5000,
      updatedAt: 1000,
    });
  });

  it("sets it again after it was sent, clearing the outcome", () => {
    const sent = { ...waiting, outcome: "sent" as const, outcomeAt: 600, updatedAt: 600 };
    expect(applyReminderChange(sent, set(9000), ctx)).toEqual({
      ...waiting,
      remindAt: 9000,
      updatedAt: 1000,
    });
  });

  it("sets it again after it was removed", () => {
    const removed = { ...waiting, deletedAt: 2, updatedAt: 2 };
    expect(applyReminderChange(removed, set(9000), ctx)?.deletedAt).toBeNull();
  });

  it("removes a reminder, and leaves nothing to remove alone", () => {
    expect(applyReminderChange(waiting, remove, ctx)).toEqual({
      ...waiting,
      updatedAt: 1000,
      deletedAt: 1000,
    });
    expect(applyReminderChange(undefined, remove, ctx)).toBeUndefined();
  });

  it("ignores other changes and other tasks", () => {
    expect(applyReminderChange(waiting, c({ type: "task.delete", taskId }), ctx)).toBe(waiting);
    expect(applyReminderChange(waiting, c({ type: "reminder.remove", taskId: listId }), ctx)).toBe(
      waiting,
    );
  });
});

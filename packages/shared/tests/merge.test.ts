import { describe, expect, it } from "vitest";
import {
  applyListChange,
  applyMembershipChange,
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
  });
});

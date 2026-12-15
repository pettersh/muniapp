import type { MyDayRow, ReminderRow } from "@muni/shared";
import { describe, expect, it } from "vitest";
import {
  addToMyDay,
  createList,
  createTask,
  deleteTask,
  removeFromMyDay,
  removeReminder,
  setReminder,
  updateTask,
} from "../src/store/changes";
import { db, getMeta } from "../src/store/db";
import {
  deviceCompletedWindowMs,
  dropOldCompleted,
  dropOldMyDay,
  dropOldReminders,
  deviceSettledReminderWindowMs,
  storePullPage,
  storeRejected,
} from "../src/store/pull";
import { emptyPage, ownedBy, serverTask } from "./store-support";
import { kari } from "./support";

const listId = "11111111-1111-4111-8111-111111111111";
const list = {
  id: listId,
  name: "Groceries",
  color: "blue",
  createdAt: 1,
  updatedAt: 1,
  deletedAt: null,
};
const membership = {
  listId,
  userId: kari.id,
  role: "owner" as const,
  taskSort: "manual" as const,
  addedAt: 1,
  updatedAt: 1,
  deletedAt: null,
  removedBy: null,
};
const taskId = "22222222-2222-4222-8222-222222222222";

describe("storing a pull page (contracts/local-store.md rule 4)", () => {
  it("stores the rows, the version, the counts and the settings", async () => {
    await ownedBy();
    await storePullPage(
      emptyPage({
        lists: [list],
        memberships: [membership],
        tasks: [serverTask({ id: taskId, listId })],
        completedCounts: { [listId]: 4 },
        settings: { confirmDelete: false },
        version: 42,
      }),
    );
    expect(await db.lists.get(listId)).toEqual(list);
    expect(await db.tasks.get(taskId)).toMatchObject({ title: "Milk" });
    expect(await getMeta("version")).toBe(42);
    expect(await getMeta("completedCounts")).toEqual({ [listId]: 4 });
    expect(await getMeta("settings")).toEqual({ confirmDelete: false });
  });

  it("keeps the user's waiting changes on top of the server's row", async () => {
    await ownedBy();
    await storePullPage(
      emptyPage({
        lists: [list],
        memberships: [membership],
        tasks: [serverTask({ id: taskId, listId })],
      }),
    );
    await updateTask(taskId, { title: "Oat milk" });
    // The server's row has another field changed elsewhere, and not yet our title.
    await storePullPage(
      emptyPage({ tasks: [serverTask({ id: taskId, listId, important: true })], version: 2 }),
    );
    expect(await db.tasks.get(taskId)).toMatchObject({ title: "Oat milk", important: true });
  });

  it("removes a deleted list with its tasks and memberships", async () => {
    await ownedBy();
    await storePullPage(
      emptyPage({
        lists: [list],
        memberships: [membership],
        tasks: [serverTask({ id: taskId, listId })],
      }),
    );
    await storePullPage(emptyPage({ lists: [{ ...list, deletedAt: 5 }], version: 2 }));
    expect(await db.lists.count()).toBe(0);
    expect(await db.tasks.count()).toBe(0);
    expect(await db.memberships.count()).toBe(0);
  });

  it("removes a deleted task, but keeps one whose deletion is still waiting", async () => {
    await ownedBy();
    const localList = await createList("Mine");
    const mine = await createTask(localList, "Mine");
    await deleteTask(mine);
    await storePullPage(
      emptyPage({
        lists: [list],
        memberships: [membership],
        tasks: [
          serverTask({ id: taskId, listId, deletedAt: 5 }),
          serverTask({ id: mine, listId: localList }),
        ],
      }),
    );
    expect(await db.tasks.get(taskId)).toBeUndefined();
    expect((await db.tasks.get(mine))?.deletedAt).not.toBeNull();
  });

  it("drops tasks completed more than 30 days ago, unless a change waits for them (rule 6)", async () => {
    await ownedBy();
    const now = Date.now();
    const old = now - deviceCompletedWindowMs - 1000;
    const keptId = "33333333-3333-4333-8333-333333333333";
    await storePullPage(
      emptyPage({
        lists: [list],
        memberships: [membership],
        tasks: [
          serverTask({ id: taskId, listId, completedAt: old }),
          serverTask({ id: keptId, listId, completedAt: old }),
          serverTask({ id: "44444444-4444-4444-8444-444444444444", listId, completedAt: now }),
        ],
      }),
    );
    await updateTask(keptId, { important: true });
    expect(await dropOldCompleted(now)).toBe(1);
    expect(await db.tasks.get(taskId)).toBeUndefined();
    expect(await db.tasks.get(keptId)).toBeDefined();
    expect(await db.tasks.count()).toBe(2);
  });
});

describe("people (feature 4 rule 9)", () => {
  it("replaces people in full on each pull, and keeps removedBy on memberships", async () => {
    await ownedBy();
    const ola = { id: "33333333-3333-4333-8333-333333333333", name: "Ola", deleted: false };
    const per = { id: "44444444-4444-4444-8444-444444444444", name: "", deleted: true };
    await storePullPage(
      emptyPage({
        lists: [list],
        memberships: [membership, { ...membership, userId: ola.id, role: "editor" }],
        people: [{ id: kari.id, name: "Kari", deleted: false }, ola, per],
      }),
    );
    expect(await db.people.count()).toBe(3);
    expect(await db.memberships.get([listId, ola.id])).toMatchObject({ removedBy: null });

    await storePullPage(emptyPage({ people: [ola], version: 2 }));
    expect(await db.people.toArray()).toEqual([ola]);
  });
});

describe("losing access to a list (feature 4 local-store rule 10)", () => {
  const ola = "33333333-3333-4333-8333-333333333333";

  async function sharedOnDevice() {
    await ownedBy();
    await storePullPage(
      emptyPage({
        lists: [list],
        memberships: [
          { ...membership, role: "editor" },
          { ...membership, userId: ola, role: "owner" },
        ],
        tasks: [serverTask({ id: taskId, listId })],
        version: 1,
      }),
    );
  }

  it("removes the list, its tasks, memberships and waiting changes in one step", async () => {
    await sharedOnDevice();
    await updateTask(taskId, { title: "Oat milk" });
    const otherList = await createList("Mine");
    expect(await db.outbox.count()).toBe(2);
    const lost = await storePullPage(
      emptyPage({
        memberships: [{ ...membership, role: "editor", deletedAt: 5, removedBy: ola }],
        version: 2,
      }),
    );
    expect(lost).toEqual([{ listId, name: "Groceries", removedBy: ola }]);
    expect(await db.lists.get(listId)).toBeUndefined();
    expect(await db.tasks.get(taskId)).toBeUndefined();
    expect(await db.memberships.where("listId").equals(listId).count()).toBe(0);
    // Only the other list's change waits.
    const waiting = await db.outbox.toArray();
    expect(waiting.map((entry) => entry.rowKey)).toEqual([`list:${otherList}`]);
    expect(await getMeta("version")).toBe(2);
  });

  it("says who ended it: null when the user left", async () => {
    await sharedOnDevice();
    const lost = await storePullPage(
      emptyPage({
        memberships: [{ ...membership, role: "editor", deletedAt: 5, removedBy: null }],
        version: 2,
      }),
    );
    expect(lost).toEqual([{ listId, name: "Groceries", removedBy: null }]);
  });

  it("returns nothing for other members' ended memberships", async () => {
    await sharedOnDevice();
    const lost = await storePullPage(
      emptyPage({
        memberships: [{ ...membership, userId: ola, role: "owner", deletedAt: 5, removedBy: null }],
        version: 2,
      }),
    );
    expect(lost).toEqual([]);
    expect(await db.lists.get(listId)).toBeDefined();
  });
});

describe("My Day (feature 5 contracts/local-store.md rules 12 to 15)", () => {
  const entry = (overrides: Partial<MyDayRow> = {}): MyDayRow => ({
    taskId,
    date: "2026-12-14",
    addedAt: 10,
    updatedAt: 10,
    deletedAt: null,
    ...overrides,
  });

  async function withTask() {
    await ownedBy();
    await storePullPage(
      emptyPage({
        lists: [list],
        memberships: [membership],
        tasks: [serverTask({ id: taskId, listId })],
      }),
    );
  }

  it("stores the user's entries from a pull (rule 12)", async () => {
    await withTask();
    await storePullPage(emptyPage({ myDay: [entry()], version: 2 }));
    expect(await db.myDay.get(taskId)).toEqual(entry());
    await storePullPage(emptyPage({ myDay: [entry({ deletedAt: 20 })], version: 3 }));
    // A deleted entry stays until it is trimmed.
    expect(await db.myDay.get(taskId)).toEqual(entry({ deletedAt: 20 }));
  });

  it("keeps a waiting removal on top of a pulled add (rule 12)", async () => {
    await withTask();
    await addToMyDay(taskId);
    await removeFromMyDay(taskId);
    await storePullPage(emptyPage({ myDay: [entry()], version: 2 }));
    expect((await db.myDay.get(taskId))?.deletedAt).not.toBeNull();
  });

  it("removes the entry when the server rejects the add (rule 13)", async () => {
    await withTask();
    await addToMyDay(taskId);
    const [waiting] = await db.outbox.where("rowKey").equals(`myDay:${taskId}`).toArray();
    await storeRejected(waiting!, undefined);
    expect(await db.myDay.get(taskId)).toBeUndefined();
    expect(await db.outbox.where("rowKey").equals(`myDay:${taskId}`).count()).toBe(0);
    expect(await db.tasks.get(taskId)).toBeDefined();
  });

  it("drops a lost list's entries and their waiting changes (rule 14)", async () => {
    await withTask();
    await storePullPage(emptyPage({ myDay: [entry()], version: 2 }));
    await removeFromMyDay(taskId);
    const otherList = await createList("Mine");
    const otherTask = await createTask(otherList, "Paint");
    await addToMyDay(otherTask);
    await storePullPage(
      emptyPage({
        memberships: [{ ...membership, role: "editor", deletedAt: 5, removedBy: null }],
        version: 3,
      }),
    );
    expect(await db.myDay.get(taskId)).toBeUndefined();
    expect(await db.outbox.where("rowKey").equals(`myDay:${taskId}`).count()).toBe(0);
    expect(await db.myDay.get(otherTask)).toBeDefined();
  });

  it("drops a deleted list's entries too (rule 14)", async () => {
    await withTask();
    await addToMyDay(taskId);
    await storePullPage(emptyPage({ lists: [{ ...list, deletedAt: 9 }], version: 2 }));
    expect(await db.myDay.get(taskId)).toBeUndefined();
    expect(await db.outbox.where("rowKey").equals(`myDay:${taskId}`).count()).toBe(0);
  });

  it("trims entries before yesterday without a waiting change, and keeps the rest (rule 15)", async () => {
    await ownedBy();
    const ids = ["a", "b", "c", "d"].map((c) => `${c}${taskId.slice(1)}`);
    await db.myDay.bulkPut([
      entry({ taskId: ids[0], date: "2026-12-12" }),
      entry({ taskId: ids[1], date: "2026-12-13" }),
      entry({ taskId: ids[2], date: "2026-12-14" }),
      entry({ taskId: ids[3], date: "2026-12-01" }),
    ]);
    await db.outbox.add({
      change: { id: crypto.randomUUID(), type: "myDay.remove", taskId: ids[3]! },
      rowKey: `myDay:${ids[3]}`,
      createdAt: 1,
    });
    expect(await dropOldMyDay("2026-12-14")).toBe(1);
    expect((await db.myDay.toArray()).map((r) => r.taskId).sort()).toEqual(
      [ids[1], ids[2], ids[3]].sort(),
    );
  });
});

describe("reminders (feature 6 contracts/local-store.md rules 16 to 19)", () => {
  const hour = 60 * 60 * 1000;
  const reminder = (overrides: Partial<ReminderRow> = {}): ReminderRow => ({
    taskId,
    remindAt: Date.now() + hour,
    outcome: null,
    outcomeAt: null,
    updatedAt: 10,
    deletedAt: null,
    ...overrides,
  });

  async function withTask() {
    await ownedBy();
    await storePullPage(
      emptyPage({
        lists: [list],
        memberships: [membership],
        tasks: [serverTask({ id: taskId, listId })],
      }),
    );
  }

  it("stores the user's reminders from a pull (rule 16)", async () => {
    await withTask();
    const row = reminder();
    await storePullPage(emptyPage({ reminders: [row], version: 2 }));
    expect(await db.reminders.get(taskId)).toEqual(row);
    await storePullPage(
      emptyPage({ reminders: [{ ...row, outcome: "sent", outcomeAt: 20 }], version: 3 }),
    );
    expect(await db.reminders.get(taskId)).toMatchObject({ outcome: "sent", outcomeAt: 20 });
  });

  it("keeps a waiting change on top of the pulled row (rule 16)", async () => {
    await withTask();
    const later = Date.now() + 2 * hour;
    await setReminder(taskId, later);
    await storePullPage(emptyPage({ reminders: [reminder()], version: 2 }));
    expect((await db.reminders.get(taskId))?.remindAt).toBe(later);
    await removeReminder(taskId);
    await storePullPage(emptyPage({ reminders: [reminder()], version: 3 }));
    expect((await db.reminders.get(taskId))?.deletedAt).not.toBeNull();
  });

  it("removes the device's row when the server rejects the change (rule 17)", async () => {
    await withTask();
    await setReminder(taskId, Date.now() + hour);
    const [waiting] = await db.outbox.where("rowKey").equals(`reminder:${taskId}`).toArray();
    await storeRejected(waiting!, undefined);
    expect(await db.reminders.get(taskId)).toBeUndefined();
    expect(await db.outbox.where("rowKey").equals(`reminder:${taskId}`).count()).toBe(0);
    expect(await db.tasks.get(taskId)).toBeDefined();
  });

  it("drops a lost list's reminders and their waiting changes (rule 18)", async () => {
    await withTask();
    await storePullPage(emptyPage({ reminders: [reminder()], version: 2 }));
    await setReminder(taskId, Date.now() + 2 * hour);
    const otherList = await createList("Mine");
    const otherTask = await createTask(otherList, "Paint");
    await setReminder(otherTask, Date.now() + hour);
    await storePullPage(
      emptyPage({
        memberships: [{ ...membership, role: "editor", deletedAt: 5, removedBy: null }],
        version: 3,
      }),
    );
    expect(await db.reminders.get(taskId)).toBeUndefined();
    expect(await db.outbox.where("rowKey").equals(`reminder:${taskId}`).count()).toBe(0);
    expect(await db.reminders.get(otherTask)).toBeDefined();
  });

  it("drops a deleted list's reminders too (rule 18)", async () => {
    await withTask();
    await setReminder(taskId, Date.now() + hour);
    await storePullPage(emptyPage({ lists: [{ ...list, deletedAt: 9 }], version: 2 }));
    expect(await db.reminders.get(taskId)).toBeUndefined();
    expect(await db.outbox.where("rowKey").equals(`reminder:${taskId}`).count()).toBe(0);
  });

  it("trims deleted reminders and ones settled over 30 days ago without a waiting change (rule 19)", async () => {
    await ownedBy();
    const now = Date.now();
    const old = now - deviceSettledReminderWindowMs - 1;
    const ids = ["a", "b", "c", "d", "e"].map((c) => `${c}${taskId.slice(1)}`);
    await db.reminders.bulkPut([
      reminder({ taskId: ids[0], deletedAt: 5 }),
      reminder({ taskId: ids[1], outcome: "sent", outcomeAt: old }),
      reminder({ taskId: ids[2], outcome: "missed", outcomeAt: now - 1000 }),
      reminder({ taskId: ids[3] }),
      reminder({ taskId: ids[4], deletedAt: 5 }),
    ]);
    await db.outbox.add({
      change: { id: crypto.randomUUID(), type: "reminder.remove", taskId: ids[4]! },
      rowKey: `reminder:${ids[4]}`,
      createdAt: 1,
    });
    expect(await dropOldReminders(now)).toBe(2);
    expect((await db.reminders.toArray()).map((r) => r.taskId).sort()).toEqual(
      [ids[2], ids[3], ids[4]].sort(),
    );
  });
});

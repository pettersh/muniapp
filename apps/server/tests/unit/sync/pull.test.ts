import { randomUUID } from "node:crypto";
import type { SyncChange } from "@muni/shared";
import { eq } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import { describe, expect, it } from "vitest";
import * as schema from "../../../src/db/schema.js";
import { VersionedWrites } from "../../../src/sharing/versions.js";
import { applyChange } from "../../../src/sync/apply.js";
import { deviceCompletedWindowMs, readPull } from "../../../src/sync/pull.js";
import { addList, addMember, addTask, addUser } from "../fixtures.js";
import { temporaryDatabase } from "../helpers.js";

const day = 24 * 60 * 60 * 1000;

function setup() {
  const { db } = temporaryDatabase();
  const kari = addUser(db);
  const apply = (change: Omit<SyncChange, "id">, now = Date.now()) =>
    db.transaction((tx) =>
      applyChange(
        tx,
        { userId: kari, isAdmin: false },
        { id: randomUUID(), ...change } as SyncChange,
        now,
      ),
    );
  return { db, kari, apply };
}

describe("readPull (contracts/sync-api.md)", () => {
  it("returns the user's rows after `since`, and a version to go on from", () => {
    const { db, kari, apply } = setup();
    const listId = randomUUID();
    apply({ type: "list.create", listId, name: "Groceries", color: "blue" });
    const first = readPull(db, kari, 0);
    expect(first.lists).toEqual([expect.objectContaining({ id: listId, name: "Groceries" })]);
    expect(first.memberships).toEqual([expect.objectContaining({ listId, role: "owner" })]);
    expect(first.lists[0]).not.toHaveProperty("version");
    expect(first.hasMore).toBe(false);
    expect(first.settings).toEqual({ confirmDelete: true });

    const taskId = randomUUID();
    apply({
      type: "task.create",
      taskId,
      listId,
      title: "Milk",
      sortKey: "a0",
      dueDate: null,
      important: false,
    });
    const next = readPull(db, kari, first.version);
    expect(next.lists).toEqual([]);
    expect(next.tasks.map((t) => t.id)).toEqual([taskId]);
    expect(next.version).toBeGreaterThan(first.version);
    expect(readPull(db, kari, next.version).tasks).toEqual([]);
  });

  it("returns nothing from other users' lists", () => {
    const { db, kari } = setup();
    const ola = addUser(db);
    const listId = addList(db, { owner: ola });
    addTask(db, { listId, createdBy: ola });
    const page = readPull(db, kari, 0);
    expect(page.lists).toEqual([]);
    expect(page.tasks).toEqual([]);
    expect(page.completedCounts).toEqual({});
  });

  it("on a first pull, leaves out deleted rows and tasks completed more than 30 days ago", () => {
    const { db, kari } = setup();
    const now = Date.now();
    const listId = addList(db, { owner: kari });
    const deletedList = addList(db, { owner: kari, deletedAt: now });
    addTask(db, { listId: deletedList, createdBy: kari });
    const open = addTask(db, { listId, createdBy: kari });
    const recent = addTask(db, { listId, createdBy: kari, completedAt: now - 29 * day });
    const old = addTask(db, {
      listId,
      createdBy: kari,
      completedAt: now - deviceCompletedWindowMs - day,
    });
    const deleted = addTask(db, { listId, createdBy: kari, deletedAt: now });

    const first = readPull(db, kari, 0, now);
    expect(first.lists.map((l) => l.id)).toEqual([listId]);
    expect(first.tasks.map((t) => t.id).sort()).toEqual([open, recent].sort());
    expect(first.completedCounts).toEqual({ [listId]: 2, [deletedList]: 0 });

    // A later pull sends every changed row, deletions included.
    const later = readPull(db, kari, 1, now);
    expect(later.tasks.map((t) => t.id)).toEqual(expect.arrayContaining([old, deleted]));
    expect(later.lists.map((l) => l.id)).toContain(deletedList);
  });

  // A long timeout: 520 changes one by one can pass the default 5 s when every package's tests
  // run at once.
  it("pages at 500 rows ordered by version, without splitting one change's rows", () => {
    const { db, kari, apply } = setup();
    const keys = generateNKeysBetween(null, null, 520);
    const listId = randomUUID();
    apply({ type: "list.create", listId, name: "Big", color: "blue" });
    for (const key of keys) {
      apply({
        type: "task.create",
        taskId: randomUUID(),
        listId,
        title: key,
        sortKey: key,
        dueDate: null,
        important: false,
      });
    }
    const first = readPull(db, kari, 0);
    expect(first.hasMore).toBe(true);
    // The list and its membership share one version, and come together.
    expect(first.lists.length + first.memberships.length + first.tasks.length).toBe(500);
    const second = readPull(db, kari, first.version);
    expect(second.hasMore).toBe(false);
    const all = [...first.tasks, ...second.tasks].map((t) => t.title);
    expect(new Set(all).size).toBe(520);
  }, 30_000);

  it("does not split rows that share a version across pages", () => {
    const { db, kari, apply } = setup();
    // 499 rows first (249 lists with their memberships, and one task), so the list and the
    // membership of "Edge", which share a version, are rows 500 and 501.
    const firstList = randomUUID();
    apply({ type: "list.create", listId: firstList, name: "L0", color: "blue" });
    apply({
      type: "task.create",
      taskId: randomUUID(),
      listId: firstList,
      title: "t",
      sortKey: "a0",
      dueDate: null,
      important: false,
    });
    for (let i = 1; i < 249; i++) {
      apply({ type: "list.create", listId: randomUUID(), name: `L${i}`, color: "blue" });
    }
    apply({ type: "list.create", listId: randomUUID(), name: "Edge", color: "blue" });
    apply({ type: "list.create", listId: randomUUID(), name: "After", color: "blue" });
    const first = readPull(db, kari, 0);
    expect(first.hasMore).toBe(true);
    expect(first.lists.length + first.memberships.length + first.tasks.length).toBe(501);
    expect(first.lists.at(-1)?.name).toBe("Edge");
    expect(first.memberships).toHaveLength(250);
    const second = readPull(db, kari, first.version);
    const names = [...first.lists, ...second.lists].map((l) => l.name);
    expect(names.filter((n) => n === "Edge")).toHaveLength(1);
    expect(new Set(names).size).toBe(251);
    const memberships = [...first.memberships, ...second.memberships];
    expect(memberships).toHaveLength(251);
  });

  it("gives the editor's membership rows too, for a list shared with them", () => {
    const { db, kari } = setup();
    const ola = addUser(db);
    const listId = addList(db, { owner: ola });
    addMember(db, { listId, userId: kari, role: "editor" });
    expect(readPull(db, kari, 0).lists.map((l) => l.id)).toEqual([listId]);
  });

  it("sends people in full on every page, also without lists, and removedBy on memberships", () => {
    const { db, kari } = setup();
    expect(readPull(db, kari, 0).people).toEqual([]);
    const ola = addUser(db);
    const per = addUser(db);
    const listId = addList(db, { owner: ola });
    addMember(db, { listId, userId: kari, role: "editor" });
    addMember(db, { listId, userId: per, role: "editor", deletedAt: 5 });
    const first = readPull(db, kari, 0);
    expect(first.people.map((p) => p.id).sort()).toEqual([kari, ola, per].sort());
    expect(first.memberships.every((m) => "removedBy" in m)).toBe(true);
    // A later pull with nothing new still carries everyone.
    expect(readPull(db, kari, first.version).people).toHaveLength(3);
  });

  it("sends a removed member only their own ended membership, and a new device none", () => {
    const { db, kari } = setup();
    const ola = addUser(db);
    const listId = addList(db, { owner: ola, name: "Secret" });
    addMember(db, { listId, userId: kari, role: "editor" });
    addTask(db, { listId, createdBy: ola, title: "Hidden" });
    // The fixtures' versions run ahead of the counter; move it past them, as real writes would.
    db.update(schema.syncCounter).set({ value: 2_000_000 }).run();
    const before = readPull(db, kari, 0);
    expect(before.lists).toHaveLength(1);

    db.transaction((tx) =>
      new VersionedWrites(tx, 99).membership(listId, kari, { deletedAt: 99, removedBy: ola }),
    );

    const after = readPull(db, kari, before.version);
    expect(after.lists).toEqual([]);
    expect(after.tasks).toEqual([]);
    expect(after.people).toEqual([]);
    expect(after.memberships).toEqual([
      expect.objectContaining({ listId, userId: kari, deletedAt: 99, removedBy: ola }),
    ]);
    expect(after.version).toBeGreaterThan(before.version);
    // Once stored, it is not sent again.
    expect(readPull(db, kari, after.version).memberships).toEqual([]);
    // A first pull leaves ended memberships out.
    expect(readPull(db, kari, 0)).toMatchObject({ lists: [], memberships: [] });
    // The owner's pull still has the ended row, so their devices drop the member.
    const owners = readPull(db, ola, before.version).memberships;
    expect(owners).toEqual([expect.objectContaining({ userId: kari, deletedAt: 99 })]);
    expect(readPull(db, ola, 0).memberships.map((m) => m.userId)).toEqual([ola]);
  });
});

describe("readPull: My Day (feature 5 data-model.md The pull: myDay)", () => {
  const now = Date.UTC(2026, 11, 14, 12);

  function withTasks(count: number) {
    const { db, kari, apply } = setup();
    const listId = randomUUID();
    apply({ type: "list.create", listId, name: "Groceries", color: "blue" });
    const taskIds = Array.from({ length: count }, (_, i) => {
      const taskId = randomUUID();
      apply({
        type: "task.create",
        taskId,
        listId,
        title: `t${i}`,
        sortKey: `a${i}`,
        dueDate: null,
        important: false,
      });
      return taskId;
    });
    return { db, kari, apply, listId, taskIds };
  }

  it("on a first pull, sends rows not deleted from the server's UTC date minus two days", () => {
    const { db, kari, apply, taskIds } = withTasks(4);
    const [old, edge, today, removed] = taskIds as [string, string, string, string];
    apply({ type: "myDay.add", taskId: old, date: "2026-12-11" }, now);
    apply({ type: "myDay.add", taskId: edge, date: "2026-12-12" }, now);
    apply({ type: "myDay.add", taskId: today, date: "2026-12-14" }, now);
    apply({ type: "myDay.add", taskId: removed, date: "2026-12-14" }, now);
    apply({ type: "myDay.remove", taskId: removed }, now);
    const page = readPull(db, kari, 0, now);
    expect(page.myDay.map((r) => r.taskId).sort()).toEqual([edge, today].sort());
    expect(page.myDay[0]).not.toHaveProperty("userId");
    expect(page.myDay[0]).not.toHaveProperty("version");
  });

  it("on a later pull, sends every row of the user changed after `since`, deleted too", () => {
    const { db, kari, apply, taskIds } = withTasks(2);
    const first = readPull(db, kari, 0, now);
    apply({ type: "myDay.add", taskId: taskIds[0]!, date: "2026-12-01" }, now);
    apply({ type: "myDay.add", taskId: taskIds[1]!, date: "2026-12-14" }, now);
    apply({ type: "myDay.remove", taskId: taskIds[1]! }, now);
    const next = readPull(db, kari, first.version, now);
    expect(next.myDay).toEqual([
      expect.objectContaining({ taskId: taskIds[0], date: "2026-12-01", deletedAt: null }),
      expect.objectContaining({ taskId: taskIds[1], deletedAt: now }),
    ]);
    expect(next.tasks).toEqual([]);
    expect(readPull(db, kari, next.version, now).myDay).toEqual([]);
  });

  it("never sends another user's rows, also on a shared list", () => {
    const { db, kari, listId, taskIds } = withTasks(1);
    const ola = addUser(db);
    addMember(db, { listId, userId: ola, role: "editor" });
    db.transaction((tx) =>
      applyChange(
        tx,
        { userId: ola, isAdmin: false },
        { id: randomUUID(), type: "myDay.add", taskId: taskIds[0]!, date: "2026-12-14" },
        now,
      ),
    );
    expect(readPull(db, kari, 0, now).myDay).toEqual([]);
    expect(readPull(db, ola, 0, now).myDay).toHaveLength(1);
  });

  it("sends the user's ended rows after they left their last list", () => {
    const { db, kari, apply, listId, taskIds } = withTasks(1);
    apply({ type: "myDay.add", taskId: taskIds[0]!, date: "2026-12-14" }, now);
    const before = readPull(db, kari, 0, now);
    expect(before.myDay).toHaveLength(1);
    db.transaction((tx) => {
      const writes = new VersionedWrites(tx, now + 1);
      writes.membership(listId, kari, { deletedAt: now + 1, removedBy: null });
      writes.endMyDay(kari, listId);
    });
    const after = readPull(db, kari, before.version, now);
    expect(after.myDay).toEqual([expect.objectContaining({ deletedAt: now + 1 })]);
  });

  it("pages My Day rows with the others at 500, never splitting one version", () => {
    const { db, kari, apply, taskIds } = withTasks(300);
    for (const taskId of taskIds) apply({ type: "myDay.add", taskId, date: "2026-12-14" }, now);
    // 1 list + 1 membership + 300 tasks + 300 entries = 602 rows.
    const first = readPull(db, kari, 0, now);
    expect(first.hasMore).toBe(true);
    const count = (p: typeof first) =>
      p.lists.length + p.memberships.length + p.tasks.length + p.myDay.length;
    expect(count(first)).toBe(500);
    const second = readPull(db, kari, first.version, now);
    expect(second.hasMore).toBe(false);
    expect(count(first) + count(second)).toBe(602);
    const entries = [...first.myDay, ...second.myDay].map((r) => r.taskId);
    expect(new Set(entries).size).toBe(300);
  });

  it("ends the user's entries for a list in one version", () => {
    const { db, kari, apply, listId, taskIds } = withTasks(3);
    for (const taskId of taskIds) apply({ type: "myDay.add", taskId, date: "2026-12-14" }, now);
    db.transaction((tx) => {
      const writes = new VersionedWrites(tx, now + 5);
      writes.endMyDay(kari, listId);
    });
    const versions = db
      .select({ version: schema.myDayItem.version })
      .from(schema.myDayItem)
      .all()
      .map((r) => r.version);
    expect(new Set(versions).size).toBe(1);
  });
});

describe("readPull: reminders (feature 6 data-model.md The pull: reminders)", () => {
  const now = Date.UTC(2026, 11, 15, 12);

  function withTasks(count: number) {
    const { db, kari, apply } = setup();
    const listId = randomUUID();
    apply({ type: "list.create", listId, name: "Groceries", color: "blue" });
    const taskIds = Array.from({ length: count }, (_, i) => {
      const taskId = randomUUID();
      apply({
        type: "task.create",
        taskId,
        listId,
        title: `t${i}`,
        sortKey: `a${i}`,
        dueDate: null,
        important: false,
      });
      return taskId;
    });
    const settle = (taskId: string, outcomeAt: number) =>
      db
        .update(schema.reminder)
        .set({ outcome: "sent", outcomeAt, claimedAt: outcomeAt - 1 })
        .where(eq(schema.reminder.taskId, taskId))
        .run();
    return { db, kari, apply, listId, taskIds, settle };
  }

  it("on a first pull, sends rows not deleted that wait or were settled in the last 30 days", () => {
    const { db, kari, apply, taskIds, settle } = withTasks(4);
    const [waiting, recent, old, removed] = taskIds as [string, string, string, string];
    for (const taskId of taskIds) apply({ type: "reminder.set", taskId, remindAt: now }, now);
    settle(recent, now - 29 * day);
    settle(old, now - 31 * day);
    apply({ type: "reminder.remove", taskId: removed }, now);
    const page = readPull(db, kari, 0, now);
    expect(page.reminders.map((r) => r.taskId).sort()).toEqual([waiting, recent].sort());
    expect(page.reminders.find((r) => r.taskId === recent)).toMatchObject({ outcome: "sent" });
    for (const row of page.reminders) {
      expect(row).not.toHaveProperty("userId");
      expect(row).not.toHaveProperty("claimedAt");
      expect(row).not.toHaveProperty("version");
    }
  });

  it("on a later pull, sends every row of the user changed after `since`, deleted too", () => {
    const { db, kari, apply, taskIds } = withTasks(2);
    const first = readPull(db, kari, 0, now);
    apply({ type: "reminder.set", taskId: taskIds[0]!, remindAt: now + day }, now);
    apply({ type: "reminder.set", taskId: taskIds[1]!, remindAt: now + day }, now);
    apply({ type: "reminder.remove", taskId: taskIds[1]! }, now);
    const next = readPull(db, kari, first.version, now);
    expect(next.reminders).toEqual([
      expect.objectContaining({ taskId: taskIds[0], remindAt: now + day, deletedAt: null }),
      expect.objectContaining({ taskId: taskIds[1], deletedAt: now }),
    ]);
    expect(next.tasks).toEqual([]);
    expect(readPull(db, kari, next.version, now).reminders).toEqual([]);
  });

  it("never sends another user's rows, also on a shared list", () => {
    const { db, kari, listId, taskIds } = withTasks(1);
    const ola = addUser(db);
    addMember(db, { listId, userId: ola, role: "editor" });
    db.transaction((tx) =>
      applyChange(
        tx,
        { userId: ola, isAdmin: false },
        { id: randomUUID(), type: "reminder.set", taskId: taskIds[0]!, remindAt: now + day },
        now,
      ),
    );
    expect(readPull(db, kari, 0, now).reminders).toEqual([]);
    expect(readPull(db, ola, 0, now).reminders).toHaveLength(1);
  });

  it("sends the user's ended rows after they left their last list", () => {
    const { db, kari, apply, listId, taskIds } = withTasks(1);
    apply({ type: "reminder.set", taskId: taskIds[0]!, remindAt: now + day }, now);
    const before = readPull(db, kari, 0, now);
    expect(before.reminders).toHaveLength(1);
    db.transaction((tx) => {
      const writes = new VersionedWrites(tx, now + 1);
      writes.membership(listId, kari, { deletedAt: now + 1, removedBy: null });
      writes.endReminders(kari, listId);
    });
    const after = readPull(db, kari, before.version, now);
    expect(after.reminders).toEqual([expect.objectContaining({ deletedAt: now + 1 })]);
  });

  it("pages reminders with the others at 500, never splitting one version", () => {
    const { db, kari, apply, taskIds } = withTasks(300);
    for (const taskId of taskIds) {
      apply({ type: "reminder.set", taskId, remindAt: now + day }, now);
    }
    // 1 list + 1 membership + 300 tasks + 300 reminders = 602 rows.
    const first = readPull(db, kari, 0, now);
    expect(first.hasMore).toBe(true);
    const count = (p: typeof first) =>
      p.lists.length + p.memberships.length + p.tasks.length + p.reminders.length;
    expect(count(first)).toBe(500);
    const second = readPull(db, kari, first.version, now);
    expect(second.hasMore).toBe(false);
    expect(count(first) + count(second)).toBe(602);
    const entries = [...first.reminders, ...second.reminders].map((r) => r.taskId);
    expect(new Set(entries).size).toBe(300);
  });

  it("ends the user's reminders for a list in one version, and all of them on account deletion", () => {
    const { db, kari, apply, listId, taskIds } = withTasks(3);
    for (const taskId of taskIds) {
      apply({ type: "reminder.set", taskId, remindAt: now + day }, now);
    }
    db.transaction((tx) => new VersionedWrites(tx, now + 5).endReminders(kari, listId));
    const versions = db
      .select({ version: schema.reminder.version, deletedAt: schema.reminder.deletedAt })
      .from(schema.reminder)
      .all();
    expect(new Set(versions.map((r) => r.version)).size).toBe(1);
    expect(versions.every((r) => r.deletedAt === now + 5)).toBe(true);
    // Nothing left to end: no new version.
    const counter = () => db.select().from(schema.syncCounter).get()!.value;
    const before = counter();
    db.transaction((tx) => new VersionedWrites(tx, now + 6).endAllReminders(kari));
    expect(counter()).toBe(before);
  });
});

import { randomUUID } from "node:crypto";
import type { SyncChange } from "@muni/shared";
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
  });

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

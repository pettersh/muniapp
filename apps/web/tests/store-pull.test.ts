import { describe, expect, it } from "vitest";
import { createList, createTask, deleteTask, updateTask } from "../src/store/changes";
import { db, getMeta } from "../src/store/db";
import { deviceCompletedWindowMs, dropOldCompleted, storePullPage } from "../src/store/pull";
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

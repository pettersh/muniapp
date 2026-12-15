import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { db } from "../src/store/db";
import "./support";

describe("the device's database (feature 4 contracts/local-store.md)", () => {
  it("upgrades version 1 to 2, keeping the rows and adding an empty people table", async () => {
    db.close();
    await Dexie.delete("muni");
    const old = new Dexie("muni");
    old.version(1).stores({
      lists: "id, createdAt",
      memberships: "[listId+userId], listId",
      tasks: "id, listId, [listId+completedAt], [listId+deletedAt]",
      outbox: "++seq, rowKey",
      meta: "key",
    });
    await old.open();
    await old.table("lists").put({ id: "l1", name: "Groceries", createdAt: 1 });
    await old.table("meta").put({ key: "version", value: 7 });
    old.close();

    await db.open();
    expect(db.verno).toBe(4);
    expect(await db.lists.get("l1")).toMatchObject({ name: "Groceries" });
    expect((await db.meta.get("version"))?.value).toBe(7);
    expect(await db.people.count()).toBe(0);
  });

  it("upgrades version 2 to 3 (feature 5), keeping the rows and adding an empty myDay table", async () => {
    db.close();
    await Dexie.delete("muni");
    const old = new Dexie("muni");
    old.version(2).stores({
      lists: "id, createdAt",
      memberships: "[listId+userId], listId",
      tasks: "id, listId, [listId+completedAt], [listId+deletedAt]",
      outbox: "++seq, rowKey",
      meta: "key",
      people: "id",
    });
    await old.open();
    await old.table("tasks").put({ id: "t1", listId: "l1", title: "Milk" });
    await old.table("people").put({ id: "p1", name: "Kari", deleted: false });
    old.close();

    await db.open();
    expect(db.verno).toBe(4);
    expect(await db.tasks.get("t1")).toMatchObject({ title: "Milk" });
    expect(await db.people.get("p1")).toMatchObject({ name: "Kari" });
    expect(await db.myDay.count()).toBe(0);
    await db.myDay.put({
      taskId: "t1",
      date: "2026-12-14",
      addedAt: 1,
      updatedAt: 1,
      deletedAt: null,
    });
    expect(await db.myDay.where("date").equals("2026-12-14").count()).toBe(1);
  });

  it("upgrades version 3 to 4 (feature 6), keeping the rows and adding an empty reminders table", async () => {
    db.close();
    await Dexie.delete("muni");
    const old = new Dexie("muni");
    old.version(3).stores({
      lists: "id, createdAt",
      memberships: "[listId+userId], listId",
      tasks: "id, listId, [listId+completedAt], [listId+deletedAt]",
      outbox: "++seq, rowKey",
      meta: "key",
      people: "id",
      myDay: "taskId, date",
    });
    await old.open();
    await old.table("tasks").put({ id: "t1", listId: "l1", title: "Milk" });
    await old.table("myDay").put({ taskId: "t1", date: "2026-12-14" });
    old.close();

    await db.open();
    expect(db.verno).toBe(4);
    expect(await db.tasks.get("t1")).toMatchObject({ title: "Milk" });
    expect(await db.myDay.get("t1")).toMatchObject({ date: "2026-12-14" });
    expect(await db.reminders.count()).toBe(0);
    await db.reminders.put({
      taskId: "t1",
      remindAt: 1,
      outcome: null,
      outcomeAt: null,
      updatedAt: 1,
      deletedAt: null,
    });
    expect(await db.reminders.get("t1")).toMatchObject({ remindAt: 1 });
  });

  it("writes reminders in the same transactions as the outbox (rule 1)", async () => {
    const { allTables } = await import("../src/store/db");
    expect(allTables()).toContain(db.reminders);
  });
});

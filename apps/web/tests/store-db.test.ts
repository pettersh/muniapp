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
    expect(db.verno).toBe(2);
    expect(await db.lists.get("l1")).toMatchObject({ name: "Groceries" });
    expect((await db.meta.get("version"))?.value).toBe(7);
    expect(await db.people.count()).toBe(0);
  });
});

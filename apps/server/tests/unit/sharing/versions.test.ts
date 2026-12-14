import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../../src/db/schema.js";
import { currentVersion, VersionedWrites } from "../../../src/sharing/versions.js";
import { addList, addMember, addUser } from "../fixtures.js";
import { temporaryDatabase } from "../helpers.js";

describe("VersionedWrites (feature 3 research R2)", () => {
  it("gives every row one writer touches the same new version and the server's time", () => {
    const { db } = temporaryDatabase();
    const owner = addUser(db);
    const editor = addUser(db);
    const listId = addList(db, { owner });
    addMember(db, { listId, userId: editor, role: "editor" });
    const before = currentVersion(db);

    const writes = new VersionedWrites(db, 5000);
    expect(writes.wrote).toBe(false);
    db.transaction((tx) => {
      const w = new VersionedWrites(tx, 5000);
      w.membership(listId, editor, { deletedAt: 5000, removedBy: owner });
      w.list(listId, { name: "Renamed" });
      expect(w.wrote).toBe(true);
    });

    expect(currentVersion(db)).toBe(before + 1);
    const m = db
      .select()
      .from(schema.membership)
      .where(eq(schema.membership.userId, editor))
      .get()!;
    const l = db.select().from(schema.list).where(eq(schema.list.id, listId)).get()!;
    expect(m).toMatchObject({ version: before + 1, updatedAt: 5000, removedBy: owner });
    expect(l).toMatchObject({ version: before + 1, updatedAt: 5000, name: "Renamed" });
  });

  it("revives an ended membership as editor with a new added_at", () => {
    const { db } = temporaryDatabase();
    const owner = addUser(db);
    const editor = addUser(db);
    const listId = addList(db, { owner });
    addMember(db, { listId, userId: editor, role: "editor", deletedAt: 10 });
    db.update(schema.membership)
      .set({ removedBy: owner })
      .where(eq(schema.membership.userId, editor))
      .run();

    new VersionedWrites(db, 9000).upsertMembership({ listId, userId: editor, role: "editor" });

    const row = db
      .select()
      .from(schema.membership)
      .where(eq(schema.membership.userId, editor))
      .get()!;
    expect(row).toMatchObject({
      role: "editor",
      addedAt: 9000,
      deletedAt: null,
      removedBy: null,
      version: currentVersion(db),
    });
  });
});

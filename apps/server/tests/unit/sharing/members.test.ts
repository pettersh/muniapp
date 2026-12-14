import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../../src/db/schema.js";
import { activeRole, nextOwner, transferOwnership } from "../../../src/sharing/members.js";
import { currentVersion, VersionedWrites } from "../../../src/sharing/versions.js";
import { addList, addMember, addUser } from "../fixtures.js";
import { temporaryDatabase } from "../helpers.js";

describe("nextOwner (feature 4 data-model.md)", () => {
  it("picks the active member who joined first, ties broken by the smaller user ID", () => {
    const { db } = temporaryDatabase();
    const owner = addUser(db);
    const listId = addList(db, { owner });
    const late = addUser(db);
    const ended = addUser(db);
    const [tieA, tieB] = [
      addUser(db, "00000000-0000-4000-8000-00000000000b"),
      addUser(db, "00000000-0000-4000-8000-00000000000a"),
    ];
    addMember(db, { listId, userId: late, role: "editor", addedAt: 50 });
    addMember(db, { listId, userId: ended, role: "editor", addedAt: 5, deletedAt: 6 });
    addMember(db, { listId, userId: tieA, role: "editor", addedAt: 10 });
    addMember(db, { listId, userId: tieB, role: "editor", addedAt: 10 });
    expect(nextOwner(db, listId, owner)).toBe(tieB);
  });

  it("gives null when no one else is left", () => {
    const { db } = temporaryDatabase();
    const owner = addUser(db);
    const listId = addList(db, { owner });
    expect(nextOwner(db, listId, owner)).toBeNull();
  });
});

describe("transferOwnership (FR-017)", () => {
  it("swaps the roles in one version, keeping one owner", () => {
    const { db } = temporaryDatabase();
    const owner = addUser(db);
    const editor = addUser(db);
    const listId = addList(db, { owner });
    addMember(db, { listId, userId: editor, role: "editor" });
    db.transaction((tx) => transferOwnership(new VersionedWrites(tx, 7), listId, owner, editor));
    expect(activeRole(db, listId, owner)).toBe("editor");
    expect(activeRole(db, listId, editor)).toBe("owner");
    const rows = db
      .select()
      .from(schema.membership)
      .where(and(eq(schema.membership.listId, listId)))
      .all();
    expect(new Set(rows.map((r) => r.version))).toEqual(new Set([currentVersion(db)]));
  });
});

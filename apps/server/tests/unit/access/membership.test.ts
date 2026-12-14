import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  liveLookup,
  membershipLookup,
  peopleFor,
  visibleListIds,
} from "../../../src/access/membership.js";
import * as schema from "../../../src/db/schema.js";
import { decide } from "../../../src/access/policy.js";
import { addList, addMember, addUser } from "../fixtures.js";
import { temporaryDatabase } from "../helpers.js";

describe("membershipLookup (contracts/access-layer.md)", () => {
  it("gives the role of a member, and null for a non-member", () => {
    const { db } = temporaryDatabase();
    const [owner, editor, stranger] = [addUser(db), addUser(db), addUser(db)];
    const listId = addList(db, { owner });
    addMember(db, { listId, userId: editor, role: "editor" });
    const lookup = membershipLookup(db);
    expect(lookup(owner, listId)).toBe("owner");
    expect(lookup(editor, listId)).toBe("editor");
    expect(lookup(stranger, listId)).toBeNull();
    expect(lookup(owner, crypto.randomUUID())).toBeNull();
  });

  it("gives null for a deleted list and a deleted membership", () => {
    const { db } = temporaryDatabase();
    const [owner, editor] = [addUser(db), addUser(db)];
    const deletedList = addList(db, { owner, deletedAt: 5 });
    const listId = addList(db, { owner });
    addMember(db, { listId, userId: editor, role: "editor", deletedAt: 5 });
    const lookup = membershipLookup(db);
    expect(lookup(owner, deletedList)).toBeNull();
    expect(lookup(editor, listId)).toBeNull();
  });

  it("works with decide() for the role table", () => {
    const { db } = temporaryDatabase();
    const [owner, editor] = [addUser(db), addUser(db)];
    const listId = addList(db, { owner });
    addMember(db, { listId, userId: editor, role: "editor" });
    const lookup = membershipLookup(db);
    const as = (userId: string) => ({ userId, isAdmin: false });
    expect(decide(as(owner), "list.delete", { listId, lookup }).allow).toBe(true);
    expect(decide(as(editor), "list.delete", { listId, lookup }).allow).toBe(false);
    expect(decide(as(editor), "task.update", { listId, lookup }).allow).toBe(true);
  });
});

describe("visibleListIds (contracts/access-layer.md)", () => {
  it("gives the user's lists, including deleted lists", () => {
    const { db } = temporaryDatabase();
    const [kari, ola] = [addUser(db), addUser(db)];
    const active = addList(db, { owner: kari });
    const deleted = addList(db, { owner: kari, deletedAt: 5 });
    const olas = addList(db, { owner: ola });
    expect(visibleListIds(db, kari).sort()).toEqual([active, deleted].sort());
    expect(visibleListIds(db, ola)).toEqual([olas]);
  });

  it("leaves out lists without a membership, and deleted memberships", () => {
    const { db } = temporaryDatabase();
    const [kari, ola] = [addUser(db), addUser(db)];
    const listId = addList(db, { owner: kari });
    addMember(db, { listId, userId: ola, role: "editor", deletedAt: 5 });
    expect(visibleListIds(db, ola)).toEqual([]);
    expect(visibleListIds(db, addUser(db))).toEqual([]);
  });
});

describe("liveLookup and peopleFor (feature 4 contracts/access-layer.md)", () => {
  it("liveLookup keeps the role in a deleted list, and gives null for an ended membership", () => {
    const { db } = temporaryDatabase();
    const [owner, editor, removed] = [addUser(db), addUser(db), addUser(db)];
    const listId = addList(db, { owner, deletedAt: 5 });
    addMember(db, { listId, userId: editor, role: "editor" });
    addMember(db, { listId, userId: removed, role: "editor", deletedAt: 6 });
    const lookup = liveLookup(db);
    expect(lookup(owner, listId)).toBe("owner");
    expect(lookup(editor, listId)).toBe("editor");
    expect(lookup(removed, listId)).toBeNull();
    expect(membershipLookup(db)(owner, listId)).toBeNull();
  });

  it("peopleFor gives everyone who is or was in the user's lists, without addresses", () => {
    const { db } = temporaryDatabase();
    const [owner, editor, removed, stranger, gone] = [
      addUser(db),
      addUser(db),
      addUser(db),
      addUser(db),
      addUser(db),
    ];
    const listId = addList(db, { owner });
    addMember(db, { listId, userId: editor, role: "editor" });
    addMember(db, { listId, userId: removed, role: "editor", deletedAt: 6 });
    addMember(db, { listId, userId: gone, role: "editor", deletedAt: 7 });
    addList(db, { owner: stranger });
    db.update(schema.user)
      .set({ deletedAt: new Date(7), name: "" })
      .where(eq(schema.user.id, gone))
      .run();

    const people = peopleFor(db, editor);
    expect(people.map((p) => p.id).sort()).toEqual([owner, editor, removed, gone].sort());
    expect(people.find((p) => p.id === gone)).toEqual({ id: gone, name: "", deleted: true });
    expect(people.find((p) => p.id === owner)).toEqual({
      id: owner,
      name: `User ${owner.slice(0, 4)}`,
      deleted: false,
    });
    expect(JSON.stringify(people)).not.toContain("@");
    // The removed member sees no list, so no one.
    expect(peopleFor(db, removed)).toEqual([]);
    expect(peopleFor(db, stranger).map((p) => p.id)).toEqual([stranger]);
  });
});

import { describe, expect, it } from "vitest";
import { membershipLookup, visibleListIds } from "../../../src/access/membership.js";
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

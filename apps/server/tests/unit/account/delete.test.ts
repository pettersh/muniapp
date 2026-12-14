import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { deleteAccount, deletedEmail } from "../../../src/account/delete.js";
import * as schema from "../../../src/db/schema.js";
import { activeRole } from "../../../src/sharing/members.js";
import { addList, addMember, addTask, addUser } from "../fixtures.js";
import { temporaryDatabase } from "../helpers.js";

function invitationRow(listId: string, createdBy: string, claimedBy: string | null = null) {
  return {
    id: randomUUID(),
    listId,
    tokenHash: randomUUID(),
    createdBy,
    createdAt: 1,
    expiresAt: Date.now() + 1000,
    claimedBy,
  };
}

describe("deleteAccount (feature 4 research R8)", () => {
  it("passes shared lists on, deletes private ones, ends memberships, and clears the user", () => {
    const { db } = temporaryDatabase();
    const kari = addUser(db);
    const ola = addUser(db);
    const per = addUser(db);
    const privateList = addList(db, { owner: kari });
    const shared = addList(db, { owner: kari });
    addMember(db, { listId: shared, userId: per, role: "editor", addedAt: 20 });
    addMember(db, { listId: shared, userId: ola, role: "editor", addedAt: 10 });
    const olas = addList(db, { owner: ola });
    addMember(db, { listId: olas, userId: kari, role: "editor" });
    const taskId = addTask(db, { listId: olas, createdBy: kari, completedAt: 5 });
    const own = invitationRow(shared, kari);
    const claimed = invitationRow(olas, ola, kari);
    db.insert(schema.invitation).values([own, claimed]).run();
    db.update(schema.user)
      .set({ image: "data:image/png;base64,AA==", language: "nb", lastActiveAt: new Date() })
      .where(eq(schema.user.id, kari))
      .run();
    db.insert(schema.session)
      .values({ id: "s1", token: "t1", userId: kari, expiresAt: new Date(), updatedAt: new Date() })
      .run();
    db.insert(schema.account)
      .values({
        id: "a1",
        accountId: "x",
        providerId: "microsoft",
        userId: kari,
        updatedAt: new Date(),
      })
      .run();

    const result = db.transaction((tx) => deleteAccount(tx, kari, 1000));

    expect(result.listIds.sort()).toEqual([privateList, shared, olas].sort());
    expect(result.version).not.toBeNull();
    const listOf = (id: string) =>
      db.select().from(schema.list).where(eq(schema.list.id, id)).get()!;
    expect(listOf(privateList).deletedAt).toBe(1000);
    expect(listOf(shared).deletedAt).toBeNull();
    expect(activeRole(db, shared, ola)).toBe("owner");
    expect(activeRole(db, shared, per)).toBe("editor");
    for (const listId of [privateList, shared, olas])
      expect(activeRole(db, listId, kari)).toBeNull();
    const memberships = db
      .select()
      .from(schema.membership)
      .where(eq(schema.membership.userId, kari))
      .all();
    expect(memberships.every((m) => m.deletedAt === 1000 && m.removedBy === kari)).toBe(true);

    const invitations = db.select().from(schema.invitation).all();
    expect(invitations.find((i) => i.id === own.id)?.revokedAt).toBe(1000);
    expect(invitations.find((i) => i.id === claimed.id)).toMatchObject({
      claimedBy: null,
      revokedAt: null,
    });

    const row = db.select().from(schema.user).where(eq(schema.user.id, kari)).get()!;
    expect(row).toMatchObject({
      name: "",
      email: deletedEmail(kari),
      image: null,
      language: null,
      lastActiveAt: null,
    });
    expect(row.deletedAt?.getTime()).toBe(1000);
    expect(db.select().from(schema.session).all()).toEqual([]);
    expect(db.select().from(schema.account).all()).toEqual([]);
    // The task keeps who made it.
    expect(db.select().from(schema.task).where(eq(schema.task.id, taskId)).get()).toMatchObject({
      createdBy: kari,
      completedBy: kari,
    });
  });
});

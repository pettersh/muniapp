import type { Person } from "@muni/shared";
import { and, eq, gt, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { list, membership, user, type MembershipRecord } from "../db/schema.js";
import type { ListRole, MembershipLookup } from "./policy.js";

/**
 * The membership lookup that reads the database (feature 3 contracts/access-layer.md). It gives the
 * user's role in the list, or null when there is no membership, the membership is deleted, or the
 * list is deleted.
 */
export function membershipLookup(db: Pick<Db, "select">): MembershipLookup {
  return (userId, listId) => {
    const row = db
      .select({
        role: membership.role,
        membershipDeleted: membership.deletedAt,
        listDeleted: list.deletedAt,
      })
      .from(membership)
      .innerJoin(list, eq(list.id, membership.listId))
      .where(and(eq(membership.listId, listId), eq(membership.userId, userId)))
      .get();
    if (!row || row.membershipDeleted !== null || row.listDeleted !== null) return null;
    return row.role as ListRole;
  };
}

/**
 * The lookup the live hub uses (feature 4 contracts/access-layer.md): `membershipLookup` without the
 * list's `deleted_at` check, as `visibleListIds` treats deleted lists, so that a list's deletion
 * reaches its members live. A deleted membership still gives null.
 */
export function liveLookup(db: Pick<Db, "select">): MembershipLookup {
  return (userId, listId) => {
    const row = db
      .select({ role: membership.role, deletedAt: membership.deletedAt })
      .from(membership)
      .where(and(eq(membership.listId, listId), eq(membership.userId, userId)))
      .get();
    if (!row || row.deletedAt !== null) return null;
    return row.role as ListRole;
  };
}

/**
 * The lists whose rows a user may receive: every list where they have a membership that is not
 * deleted, including deleted lists, so that a deletion reaches their devices. The pull and every
 * later query that lists a user's data use this, so the rule lives only in the access layer.
 * (A member who leaves or is removed comes in feature 4, which decides how that reaches them.)
 */
export function visibleListIds(db: Pick<Db, "select">, userId: string): string[] {
  return db
    .select({ listId: membership.listId })
    .from(membership)
    .where(and(eq(membership.userId, userId), isNull(membership.deletedAt)))
    .all()
    .map((row) => row.listId);
}

/**
 * The user's own membership rows that ended after `since` (feature 4 research R6). The pull sends
 * them so a device learns it no longer has the list, and sends nothing else about those lists.
 */
export function ownEndedMemberships(
  db: Pick<Db, "select">,
  userId: string,
  since: number,
): MembershipRecord[] {
  return db
    .select()
    .from(membership)
    .where(
      and(
        eq(membership.userId, userId),
        isNotNull(membership.deletedAt),
        gt(membership.version, since),
      ),
    )
    .all();
}

/**
 * The people whose names a user may see (feature 4 research R9): everyone with a membership row,
 * active or ended, in a list the user can see now, the user included. A deleted account has an
 * empty name and `deleted: true`. Never an email address.
 */
export function peopleFor(db: Pick<Db, "select" | "selectDistinct">, userId: string): Person[] {
  const listIds = visibleListIds(db, userId);
  if (listIds.length === 0) return [];
  return db
    .selectDistinct({ id: user.id, name: user.name, deletedAt: user.deletedAt })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(inArray(membership.listId, listIds))
    .orderBy(user.id)
    .all()
    .map((row) =>
      row.deletedAt !== null
        ? { id: row.id, name: "", deleted: true }
        : { id: row.id, name: row.name, deleted: false },
    );
}

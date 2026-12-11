import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { list, membership } from "../db/schema.js";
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

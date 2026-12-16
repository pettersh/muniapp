import type { AdminUser } from "@muni/shared";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { AccessRules } from "../auth/access-rules.js";
import { account, list, membership, user } from "../db/schema.js";
import type { Tx } from "../sync/rows.js";

/**
 * The users of the admin page (feature 7 research R11, R15): only the `user` columns the page
 * shows, the sign-in methods, and one count of lists per user. Nothing from `list`, `task` or
 * `membership` is read but that count (FR-017). Deleted accounts are left out. Newest first.
 * `onlyId` reads one user, for the answer of a block or an unblock.
 */
export function readAdminUsers(
  db: Pick<Tx, "select">,
  rules: AccessRules,
  onlyId?: string,
): AdminUser[] {
  const rows = db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
      lastActiveAt: user.lastActiveAt,
      registeredVia: user.registeredVia,
      invitedBy: user.invitedBy,
      blockedAt: user.blockedAt,
    })
    .from(user)
    .where(onlyId ? and(isNull(user.deletedAt), eq(user.id, onlyId)) : isNull(user.deletedAt))
    .orderBy(desc(user.createdAt), desc(user.id))
    .all();
  if (rows.length === 0) return [];

  const counts = new Map<string, number>(
    db
      .select({ userId: membership.userId, n: sql<number>`count(*)` })
      .from(membership)
      .innerJoin(list, eq(list.id, membership.listId))
      .where(and(isNull(membership.deletedAt), isNull(list.deletedAt)))
      .groupBy(membership.userId)
      .all()
      .map((row) => [row.userId, row.n]),
  );

  const providers = new Map<string, Set<string>>();
  for (const row of db
    .select({ userId: account.userId, providerId: account.providerId })
    .from(account)
    .all()) {
    const set = providers.get(row.userId) ?? new Set<string>();
    set.add(row.providerId);
    providers.set(row.userId, set);
  }

  const names = new Map(
    db
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(isNull(user.deletedAt))
      .all()
      .map((row) => [row.id, row.name]),
  );

  return rows.map((row): AdminUser => {
    const methods = (["microsoft", "google", "apple"] as const).filter((provider) =>
      providers.get(row.id)?.has(provider),
    );
    const via: AdminUser["via"] =
      row.registeredVia === "admin"
        ? { kind: "admin" }
        : row.registeredVia === "invitation"
          ? {
              kind: "invitation",
              inviterName: row.invitedBy ? (names.get(row.invitedBy) ?? null) : null,
            }
          : row.registeredVia === "request"
            ? {
                kind: "request",
                backerName: row.invitedBy ? (names.get(row.invitedBy) ?? null) : null,
              }
            : row.registeredVia === "muni_invitation"
              ? { kind: "muniInvitation" }
              : { kind: "allowlist" };
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      methods,
      signedUpAt: row.createdAt.getTime(),
      lastActiveAt: row.lastActiveAt?.getTime() ?? null,
      listCount: counts.get(row.id) ?? 0,
      isAdmin: rules.isAdmin(row.email),
      via,
      blockedAt: row.blockedAt?.getTime() ?? null,
    };
  });
}

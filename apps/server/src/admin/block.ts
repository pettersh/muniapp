import { randomUUID } from "node:crypto";
import type { AdminUser } from "@muni/shared";
import { and, eq, isNull } from "drizzle-orm";
import type { AccessRules } from "../auth/access-rules.js";
import type { Db } from "../db/client.js";
import { session, signInHandoff, user, userBlock } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import type { LiveHub } from "../live/hub.js";
import { readAdminUsers } from "./users.js";

export type BlockOutcome =
  | {
      outcome: "blocked" | "already_blocked" | "unblocked" | "not_blocked";
      user: AdminUser;
      sessions: number;
    }
  | { outcome: "administrator" | "not_found" };

/**
 * Blocks a user (feature 7 research R2): in one write transaction, sets `blocked_at` and
 * `blocked_by`, opens a `user_block` row, and deletes the user's sessions (which deletes their
 * devices for notifications) and sign-in handoffs. After the commit, their live streams close.
 * Blocking a blocked user changes nothing.
 */
export function blockUser(
  db: Db,
  gate: WriteGate,
  hub: LiveHub | null,
  rules: AccessRules,
  adminId: string,
  userId: string,
  now: number,
): BlockOutcome {
  const result = gate.run((): BlockOutcome =>
    db.transaction((tx) => {
      const target = tx
        .select({ email: user.email, blockedAt: user.blockedAt })
        .from(user)
        .where(and(eq(user.id, userId), isNull(user.deletedAt)))
        .get();
      if (!target) return { outcome: "not_found" };
      if (rules.isAdmin(target.email)) return { outcome: "administrator" };
      if (target.blockedAt !== null) {
        return {
          outcome: "already_blocked",
          user: readAdminUsers(tx, rules, userId)[0]!,
          sessions: 0,
        };
      }
      tx.update(user)
        .set({ blockedAt: new Date(now), blockedBy: adminId })
        .where(eq(user.id, userId))
        .run();
      tx.insert(userBlock)
        .values({ id: randomUUID(), userId, blockedAt: new Date(now), blockedBy: adminId })
        .run();
      const sessions = tx.delete(session).where(eq(session.userId, userId)).run().changes;
      tx.delete(signInHandoff).where(eq(signInHandoff.userId, userId)).run();
      return { outcome: "blocked", user: readAdminUsers(tx, rules, userId)[0]!, sessions };
    }),
  );
  if (result.outcome === "blocked") hub?.closeUser(userId);
  return result;
}

/** Unblocks a user: clears the block and closes the open `user_block` row. Nothing else. */
export function unblockUser(
  db: Db,
  gate: WriteGate,
  rules: AccessRules,
  adminId: string,
  userId: string,
  now: number,
): BlockOutcome {
  return gate.run((): BlockOutcome =>
    db.transaction((tx) => {
      const target = tx
        .select({ blockedAt: user.blockedAt })
        .from(user)
        .where(and(eq(user.id, userId), isNull(user.deletedAt)))
        .get();
      if (!target) return { outcome: "not_found" };
      const outcome = target.blockedAt === null ? "not_blocked" : "unblocked";
      if (outcome === "unblocked") {
        tx.update(user).set({ blockedAt: null, blockedBy: null }).where(eq(user.id, userId)).run();
        tx.update(userBlock)
          .set({ unblockedAt: new Date(now), unblockedBy: adminId })
          .where(and(eq(userBlock.userId, userId), isNull(userBlock.unblockedAt)))
          .run();
      }
      return { outcome, user: readAdminUsers(tx, rules, userId)[0]!, sessions: 0 };
    }),
  );
}

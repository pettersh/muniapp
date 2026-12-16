import { deleteAccountBody } from "@muni/shared";
import { and, eq, isNull } from "drizzle-orm";
import type { Hono } from "hono";
import type { AppEnv } from "../app.js";
import { protectedRoute } from "../access/routes.js";
import { validateJson } from "../api/validate.js";
import type { Auth } from "../auth/auth.js";
import { clearSessionCookie } from "../auth/session-cookie.js";
import type { Db } from "../db/client.js";
import type { WriteGate } from "../db/write-gate.js";
import type { LiveHub } from "../live/hub.js";
import {
  account,
  invitation,
  list,
  membership,
  pushSubscription,
  session,
  signInHandoff,
  user,
} from "../db/schema.js";
import { nextOwner, transferOwnership } from "../sharing/members.js";
import { VersionedWrites } from "../sharing/versions.js";
import type { Tx } from "../sync/rows.js";

export interface DeletedAccount {
  /** The lists whose synced rows changed, for the live hub. */
  listIds: string[];
  /** The version the changed rows got, or null when none changed. */
  version: number | null;
}

/** The address a deleted account keeps: the column is unique and required (research R8). */
export const deletedEmail = (userId: string) => `${userId}@deleted.invalid`;

/**
 * Deletes an account (feature 4 research R8 steps 1 to 5), inside the caller's write transaction:
 *
 * 1. each list the user owns passes to the next owner, or is deleted when no one else is left,
 *    with its name and its tasks' titles blanked (feature 8 FR-031);
 * 2. every membership ends, with `removed_by` set to the user's own ID, and every My Day entry
 *    and reminder of the user is marked deleted (feature 5 FR-027, feature 6 FR-032), and their
 *    devices for notifications are deleted;
 * 3. invitations the user created are revoked, and claims the user holds are cleared;
 * 4. the user row stays as a tombstone without name, address, picture, language or activity;
 * 5. the user's sign-in accounts, sessions and handoffs are deleted.
 *
 * The caller then notifies the live hub with the returned lists, and closes the user's streams.
 */
export function deleteAccount(tx: Tx, userId: string, now: number): DeletedAccount {
  const writes = new VersionedWrites(tx, now);
  const memberships = tx
    .select({ listId: membership.listId, role: membership.role })
    .from(membership)
    .where(and(eq(membership.userId, userId), isNull(membership.deletedAt)))
    .all();

  for (const { listId, role } of memberships) {
    if (role !== "owner") continue;
    const next = nextOwner(tx, listId, userId);
    if (next) transferOwnership(writes, listId, userId, next);
    else {
      const live = tx
        .select({ id: list.id })
        .from(list)
        .where(and(eq(list.id, listId), isNull(list.deletedAt)))
        .get();
      if (live) writes.deleteListForGood(listId);
    }
  }
  for (const { listId } of memberships) {
    writes.membership(listId, userId, { deletedAt: now, removedBy: userId });
    writes.endMyDay(userId, listId);
    writes.endReminders(userId, listId);
  }
  // Every entry left, also for lists the user had already left (feature 5 FR-027). Kept with
  // `deleted_at`, tied only to the anonymised user row (ADR-011).
  writes.endAllMyDay(userId);
  // And every reminder left (feature 6 FR-032). The devices for notifications are deleted for
  // good: deleting the sessions below deletes them too, and this covers any whose session is gone.
  writes.endAllReminders(userId);
  tx.delete(pushSubscription).where(eq(pushSubscription.userId, userId)).run();

  tx.update(invitation)
    .set({ revokedAt: now })
    .where(
      and(
        eq(invitation.createdBy, userId),
        isNull(invitation.revokedAt),
        isNull(invitation.usedAt),
      ),
    )
    .run();
  tx.update(invitation).set({ claimedBy: null }).where(eq(invitation.claimedBy, userId)).run();

  tx.update(user)
    .set({
      deletedAt: new Date(now),
      name: "",
      email: deletedEmail(userId),
      image: null,
      language: null,
      lastActiveAt: null,
      updatedAt: new Date(now),
    })
    .where(eq(user.id, userId))
    .run();

  tx.delete(account).where(eq(account.userId, userId)).run();
  tx.delete(session).where(eq(session.userId, userId)).run();
  tx.delete(signInHandoff).where(eq(signInHandoff.userId, userId)).run();

  const listIds = memberships.map((m) => m.listId);
  return { listIds, version: writes.wrote ? writes.version() : null };
}

/** Whether the user has any active membership. */
export function hasMemberships(tx: Pick<Tx, "select">, userId: string): boolean {
  return (
    tx
      .select({ listId: membership.listId })
      .from(membership)
      .where(and(eq(membership.userId, userId), isNull(membership.deletedAt)))
      .limit(1)
      .get() !== undefined
  );
}

export interface AccountDeps {
  db?: Db;
  gate?: WriteGate;
  hub: LiveHub | null;
  auth: Auth | null;
}

/**
 * `DELETE /api/me` (feature 4 contracts/http-api.md "Account", FR-032 to FR-035): the signed-in
 * user deletes their own account. The other members of their lists are told, the user's streams
 * close, and the session cookie goes.
 */
export function registerAccount(app: Hono<AppEnv>, deps: AccountDeps): void {
  const { db, gate, hub, auth } = deps;
  protectedRoute(app, {
    method: "delete",
    path: "/api/me",
    access: "signedIn",
    handler: async (c) => {
      const body = await validateJson(c, deleteAccountBody);
      if (!body.ok) return body.response;
      if (!db || !gate) return c.json({ error: "forbidden" }, 403);
      const actor = c.get("actor")!;
      const deleted = gate.run(() =>
        db.transaction((tx) => deleteAccount(tx, actor.userId, Date.now())),
      );
      if (deleted.version !== null)
        hub?.notify({ version: deleted.version, listIds: deleted.listIds });
      hub?.closeUser(actor.userId);
      await clearSessionCookie(c, auth);
      c.get("log").info({ outcome: "deleted" }, "account");
      return c.body(null, 204);
    },
  });
}

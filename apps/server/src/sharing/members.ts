import { transferOwnershipBody } from "@muni/shared";
import { and, asc, eq, isNull, ne } from "drizzle-orm";
import type { Context, Hono } from "hono";
import type { AppEnv } from "../app.js";
import { membershipLookup } from "../access/membership.js";
import { protectedRoute } from "../access/routes.js";
import { validateJson } from "../api/validate.js";
import type { Db } from "../db/client.js";
import { list, membership } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import type { LiveHub } from "../live/hub.js";
import type { Logger } from "../logger.js";
import { sendListRemoved } from "../push/list-notices.js";
import type { PushSender } from "../push/send.js";
import type { Tx } from "../sync/rows.js";
import { VersionedWrites } from "./versions.js";

/**
 * The member who becomes owner when the owner leaves through account deletion (feature 4
 * data-model.md "The next owner"): the active member with the smallest `added_at`, ties broken by
 * the smaller user ID. Null when no one else is left.
 */
export function nextOwner(tx: Pick<Tx, "select">, listId: string, leavingUserId: string) {
  return (
    tx
      .select({ userId: membership.userId })
      .from(membership)
      .where(
        and(
          eq(membership.listId, listId),
          isNull(membership.deletedAt),
          ne(membership.userId, leavingUserId),
        ),
      )
      .orderBy(asc(membership.addedAt), asc(membership.userId))
      .limit(1)
      .get()?.userId ?? null
  );
}

/** The user's active role in a list, or null. */
export function activeRole(
  tx: Pick<Tx, "select">,
  listId: string,
  userId: string,
): "owner" | "editor" | null {
  const row = tx
    .select({ role: membership.role })
    .from(membership)
    .where(
      and(
        eq(membership.listId, listId),
        eq(membership.userId, userId),
        isNull(membership.deletedAt),
      ),
    )
    .get();
  return row?.role ?? null;
}

/**
 * Moves ownership from one member to another (FR-017). The old owner is demoted before the new one
 * is promoted, so the unique index "one owner per list" holds at every step.
 */
export function transferOwnership(
  writes: VersionedWrites,
  listId: string,
  fromUserId: string,
  toUserId: string,
): void {
  writes.membership(listId, fromUserId, { role: "editor" });
  writes.membership(listId, toUserId, { role: "owner" });
}

export interface MemberDeps {
  db?: Db;
  gate?: WriteGate;
  hub: LiveHub | null;
  /** For the notification to a removed member (feature 6 FR-020). */
  push?: PushSender;
  logger?: Logger;
}

const listIdOf = (c: Context<AppEnv>) => c.req.param("listId") ?? "";

/**
 * Removing a member, leaving a list and handing it over (feature 4 contracts/http-api.md
 * "Members"). Each change raises the version and tells the list's members; a member who is removed
 * or leaves gets no event, and learns of it from their own ended membership at the next pull.
 */
export function registerMembers(app: Hono<AppEnv>, deps: MemberDeps): void {
  const { db, gate, hub } = deps;
  const membership = db ? membershipLookup(db) : () => null;

  /** Runs `write` in one transaction and tells the list's members, if it wrote anything. */
  const change = <T>(listId: string, write: (writes: VersionedWrites, tx: Tx) => T): T => {
    const result = gate!.run(() =>
      db!.transaction((tx) => {
        const writes = new VersionedWrites(tx, Date.now());
        const value = write(writes, tx);
        return { value, version: writes.wrote ? writes.version() : null };
      }),
    );
    if (result.version !== null) hub?.notify({ version: result.version, listIds: [listId] });
    return result.value;
  };

  protectedRoute(app, {
    method: "delete",
    path: "/api/lists/:listId/members/:userId",
    access: { list: "member.remove", listId: listIdOf },
    membership,
    handler: (c) => {
      if (!db || !gate) return c.json({ error: "forbidden" }, 403);
      const listId = listIdOf(c);
      const target = c.req.param("userId") ?? "";
      const actor = c.get("actor")!;
      const result = change(listId, (writes, tx) => {
        const role = activeRole(tx, listId, target);
        if (role === null) return { outcome: "not_found" as const };
        if (role === "owner") return { outcome: "invalid" as const };
        writes.membership(listId, target, { deletedAt: writes.now, removedBy: actor.userId });
        writes.endMyDay(target, listId);
        writes.endReminders(target, listId);
        const name = tx.select({ name: list.name }).from(list).where(eq(list.id, listId)).get();
        return { outcome: "removed" as const, name: name?.name ?? "" };
      });
      const { outcome } = result;
      if (outcome === "not_found") return c.json({ error: "not_found" }, 404);
      if (outcome === "invalid") return c.json({ error: "invalid" }, 400);
      // After the commit, and without waiting for the push services (feature 6 R15).
      if (deps.push && deps.logger && result.outcome === "removed") {
        void sendListRemoved({ db, gate, push: deps.push, logger: deps.logger }, target, {
          id: listId,
          name: result.name,
        });
      }
      c.get("log").info({ outcome }, "member");
      return c.body(null, 204);
    },
  });

  protectedRoute(app, {
    method: "post",
    path: "/api/lists/:listId/leave",
    access: { list: "list.leave", listId: listIdOf },
    membership,
    handler: (c) => {
      if (!db || !gate) return c.json({ error: "forbidden" }, 403);
      const listId = listIdOf(c);
      const actor = c.get("actor")!;
      change(listId, (writes) => {
        writes.membership(listId, actor.userId, { deletedAt: writes.now, removedBy: null });
        writes.endMyDay(actor.userId, listId);
        writes.endReminders(actor.userId, listId);
      });
      c.get("log").info({ outcome: "left" }, "member");
      return c.body(null, 204);
    },
  });

  protectedRoute(app, {
    method: "put",
    path: "/api/lists/:listId/owner",
    access: { list: "list.transferOwnership", listId: listIdOf },
    membership,
    handler: async (c) => {
      if (!db || !gate) return c.json({ error: "forbidden" }, 403);
      const body = await validateJson(c, transferOwnershipBody);
      if (!body.ok) return body.response;
      const target = body.data.userId;
      const listId = listIdOf(c);
      const actor = c.get("actor")!;
      const moved = change(listId, (writes, tx) => {
        if (activeRole(tx, listId, target) !== "editor") return false;
        transferOwnership(writes, listId, actor.userId, target);
        return true;
      });
      if (!moved) return c.json({ error: "invalid" }, 400);
      c.get("log").info({ outcome: "transferred" }, "member");
      return c.body(null, 204);
    },
  });
}

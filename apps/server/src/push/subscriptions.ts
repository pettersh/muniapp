import { randomUUID } from "node:crypto";
import {
  pushSubscriptionBody,
  pushUnsubscribeBody,
  type Language,
  type PushStatus,
} from "@muni/shared";
import { and, count, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Hono } from "hono";
import type { AppEnv } from "../app.js";
import { decide } from "../access/policy.js";
import { protectedRoute } from "../access/routes.js";
import { validateJson } from "../api/validate.js";
import type { Db } from "../db/client.js";
import { pushSubscription, session, user } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import type { Tx } from "../sync/rows.js";
import type { PushSender, PushTarget } from "./send.js";

/** A device the server may send to now, with what the payload's language needs. */
export interface LiveSubscription extends PushTarget {
  userId: string;
  /** The device's language when it subscribed. */
  language: Language;
  /** The language the user chose in settings, or null. */
  userLanguage: string | null;
}

/**
 * The subscriptions of these users that the server may send to (feature 6 data-model.md "The
 * sender uses a row"): their session exists and has not expired, and they were made with the
 * server's current key. Only the sender and the list notifications call this; no answer or live
 * event ever carries a subscription.
 */
export function liveSubscriptionsFor(
  db: Pick<Tx, "select">,
  userIds: readonly string[],
  vapidKey: string | null,
  now: number,
): LiveSubscription[] {
  if (userIds.length === 0 || vapidKey === null) return [];
  return db
    .select({
      id: pushSubscription.id,
      userId: pushSubscription.userId,
      endpoint: pushSubscription.endpoint,
      p256dh: pushSubscription.p256dh,
      auth: pushSubscription.auth,
      language: pushSubscription.language,
      userLanguage: user.language,
    })
    .from(pushSubscription)
    .innerJoin(session, eq(session.id, pushSubscription.sessionId))
    .innerJoin(user, eq(user.id, pushSubscription.userId))
    .where(
      and(
        inArray(pushSubscription.userId, [...new Set(userIds)]),
        eq(pushSubscription.vapidKey, vapidKey),
        gt(session.expiresAt, new Date(now)),
        // A blocked user gets no notification (feature 7 research R5).
        isNull(user.blockedAt),
      ),
    )
    .all();
}

/** Deletes the subscriptions a push service called gone (FR-031). The caller holds the gate. */
export function deleteGoneSubscriptions(tx: Pick<Tx, "delete">, ids: readonly string[]): void {
  if (ids.length === 0) return;
  tx.delete(pushSubscription)
    .where(inArray(pushSubscription.id, [...ids]))
    .run();
}

export interface PushRouteDeps {
  db?: Db;
  gate?: WriteGate;
  push: PushSender;
}

/**
 * Turning notifications on and off for a device (feature 6 contracts/push-api.md). Every route is
 * for a signed-in user, checked with `push.update`, and touches only the user's own rows and the
 * request's own session (contracts/access-layer.md). The log has the outcome only, never an
 * endpoint or a key (FR-034).
 */
export function registerPushSubscriptions(app: Hono<AppEnv>, deps: PushRouteDeps): void {
  const { db, gate, push } = deps;

  protectedRoute(app, {
    method: "get",
    path: "/api/push",
    access: "signedIn",
    handler: (c) => {
      const actor = c.get("actor");
      if (!decide(actor, "push.update").allow || !actor || !db) {
        return c.json({ error: "not_signed_in" }, 401);
      }
      const devices =
        push.vapidKey === null
          ? 0
          : (db
              .select({ devices: count() })
              .from(pushSubscription)
              .innerJoin(session, eq(session.id, pushSubscription.sessionId))
              .where(
                and(
                  eq(pushSubscription.userId, actor.userId),
                  eq(pushSubscription.vapidKey, push.vapidKey),
                  gt(session.expiresAt, new Date()),
                ),
              )
              .get()?.devices ?? 0);
      return c.json({ publicKey: push.publicKey, devices } satisfies PushStatus);
    },
  });

  protectedRoute(app, {
    method: "put",
    path: "/api/push/subscription",
    access: "signedIn",
    handler: async (c) => {
      const actor = c.get("actor");
      const sessionId = c.get("session").sessionId;
      if (!decide(actor, "push.update").allow || !actor || !sessionId || !db || !gate) {
        return c.json({ error: "not_signed_in" }, 401);
      }
      const body = await validateJson(c, pushSubscriptionBody);
      if (!body.ok) return body.response;
      if (push.vapidKey === null) return c.json({ error: "not_configured" }, 409);
      const now = Date.now();
      const fields = {
        userId: actor.userId,
        sessionId,
        p256dh: body.data.keys.p256dh,
        auth: body.data.keys.auth,
        language: body.data.language,
        vapidKey: push.vapidKey,
        updatedAt: now,
      };
      // An endpoint already saved, for this user or another, moves to this session and user: the
      // browser's subscription belongs to the device, not to whoever signed in before (R9).
      gate.run(() =>
        db
          .insert(pushSubscription)
          .values({ id: randomUUID(), endpoint: body.data.endpoint, createdAt: now, ...fields })
          .onConflictDoUpdate({ target: pushSubscription.endpoint, set: fields })
          .run(),
      );
      c.get("log").info({ outcome: "saved" }, "push subscription");
      return c.body(null, 204);
    },
  });

  protectedRoute(app, {
    method: "delete",
    path: "/api/push/subscription",
    access: "signedIn",
    handler: async (c) => {
      const actor = c.get("actor");
      if (!decide(actor, "push.update").allow || !actor || !db || !gate) {
        return c.json({ error: "not_signed_in" }, 401);
      }
      const body = await validateJson(c, pushUnsubscribeBody);
      if (!body.ok) return body.response;
      // The same answer whether or not there was such a subscription of this user, so nobody
      // learns of another user's endpoint.
      gate.run(() =>
        db
          .delete(pushSubscription)
          .where(
            and(
              eq(pushSubscription.endpoint, body.data.endpoint),
              eq(pushSubscription.userId, actor.userId),
            ),
          )
          .run(),
      );
      c.get("log").info({ outcome: "deleted" }, "push subscription");
      return c.body(null, 204);
    },
  });
}

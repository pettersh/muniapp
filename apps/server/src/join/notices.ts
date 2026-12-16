import type { Language, PushPayload } from "@muni/shared";
import { and, isNull } from "drizzle-orm";
import type { AccessRules } from "../auth/access-rules.js";
import type { Db } from "../db/client.js";
import type { WriteGate } from "../db/write-gate.js";
import { user } from "../db/schema.js";
import type { Logger } from "../logger.js";
import {
  joinDecidedPayload,
  joinRequestPayload,
  payloadLanguage,
  type JoinOutcome,
} from "../push/payload.js";
import { countResults, type PushMessage, type PushSender } from "../push/send.js";
import { deleteGoneSubscriptions, liveSubscriptionsFor } from "../push/subscriptions.js";

/**
 * Notifications about requests to join (feature 7b research R9): to the administrator for each new
 * request, and to the backer when their guest's request is decided or expires. They are sent after
 * the change committed, through the same pool as reminders, never throw, and hold no name, address,
 * message or list name (FR-032). They live a day, at normal urgency (contracts/admin-api.md).
 */

export interface JoinNoticeDeps {
  db: Db;
  gate: WriteGate;
  push: PushSender;
  logger: Logger;
  rules: AccessRules;
}

const ttlSeconds = 24 * 60 * 60;

/** The administrator: the live, not blocked user whose address `rules` accepts. Null before they sign in. */
function administratorId(db: Db, rules: AccessRules): string | null {
  const rows = db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(and(isNull(user.deletedAt), isNull(user.blockedAt)))
    .all();
  return rows.find((row) => rules.isAdmin(row.email))?.id ?? null;
}

/** Tells the administrator that a new request came in (FR-009). */
export function sendJoinRequest(deps: JoinNoticeDeps, requestId: string): Promise<void> {
  const adminId = administratorId(deps.db, deps.rules);
  if (adminId === null) return Promise.resolve();
  return send(
    deps,
    [adminId],
    (language) => joinRequestPayload(requestId, language),
    "joinRequest",
  );
}

/** Tells the backer how the request ended (FR-013). */
export function sendJoinDecided(
  deps: JoinNoticeDeps,
  backerId: string,
  requestId: string,
  outcome: JoinOutcome,
  listId: string | null,
): Promise<void> {
  return send(
    deps,
    [backerId],
    (language) => joinDecidedPayload(requestId, outcome, listId, language),
    "joinDecided",
  );
}

async function send(
  deps: JoinNoticeDeps,
  userIds: readonly string[],
  payload: (language: Language) => PushPayload,
  kind: PushPayload["kind"],
): Promise<void> {
  const { db, gate, push, logger } = deps;
  try {
    if (!push.configured || userIds.length === 0) return;
    const messages: PushMessage[] = liveSubscriptionsFor(
      db,
      userIds,
      push.vapidKey,
      Date.now(),
    ).map((subscription) => ({
      target: subscription,
      payload: payload(payloadLanguage(subscription.userLanguage, subscription.language)),
      ttl: ttlSeconds,
      urgency: "normal",
    }));
    if (messages.length === 0) return;
    const outcomes = await push.send(messages);
    const gone = outcomes.filter((o) => o.result === "gone").map((o) => o.target.id);
    if (gone.length > 0 && gate.isOpen()) gate.run(() => deleteGoneSubscriptions(db, gone));
    logger.info({ kind, ...countResults(outcomes) }, "push");
  } catch (error) {
    logger.error({ kind, err: error instanceof Error ? error.name : "unknown" }, "push failed");
  }
}

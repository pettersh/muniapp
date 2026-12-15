import type { Db } from "../db/client.js";
import type { WriteGate } from "../db/write-gate.js";
import type { Logger } from "../logger.js";
import { listDeletedPayload, listRemovedPayload, payloadLanguage } from "./payload.js";
import { countResults, type PushMessage, type PushSender } from "./send.js";
import { deleteGoneSubscriptions, liveSubscriptionsFor } from "./subscriptions.js";
import type { PushPayload, Language } from "@muni/shared";

/**
 * Notifications when a list is taken away (NO-02, feature 6 research R15): to a member the owner
 * removed, and to the other members of a list the owner deleted. They are sent after the change
 * has committed, without holding up the owner's request, through the same pool as reminders. A
 * notification about a list lives an hour, at normal urgency (contracts/push-api.md).
 */

export interface ListNoticeDeps {
  db: Db;
  gate: WriteGate;
  push: PushSender;
  logger: Logger;
}

const listTtlSeconds = 3600;

/** Tells a removed member that they no longer have access to the list (FR-020). */
export function sendListRemoved(
  deps: ListNoticeDeps,
  userId: string,
  list: { id: string; name: string },
): Promise<void> {
  return send(deps, [userId], (language) => listRemovedPayload(list, language), "listRemoved");
}

/** Tells each other member that the owner deleted the list (FR-021). The owner is never told. */
export function sendListDeleted(
  deps: ListNoticeDeps,
  userIds: readonly string[],
  list: { id: string; name: string },
): Promise<void> {
  return send(deps, userIds, (language) => listDeletedPayload(list, language), "listDeleted");
}

async function send(
  deps: ListNoticeDeps,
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
      ttl: listTtlSeconds,
      urgency: "normal",
    }));
    if (messages.length === 0) return;
    const outcomes = await push.send(messages);
    const gone = outcomes.filter((o) => o.result === "gone").map((o) => o.target.id);
    // The devices a push service called gone are deleted (FR-031), when this instance may write.
    if (gone.length > 0 && gate.isOpen()) gate.run(() => deleteGoneSubscriptions(db, gone));
    logger.info({ kind, ...countResults(outcomes) }, "push");
  } catch (error) {
    logger.error({ kind, err: error instanceof Error ? error.name : "unknown" }, "push failed");
  }
}

import { joinAskAgainAfterMs } from "@muni/shared";
import { and, eq, inArray, isNotNull, lte } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { invitation, joinRequest } from "../db/schema.js";
import type { Logger } from "../logger.js";
import { sendJoinDecided, type JoinNoticeDeps } from "./notices.js";
import { closeRequest, listStillThere } from "./requests.js";

/**
 * The hourly sweep of requests (feature 7b research R8, FR-012, FR-016). A request past its time
 * already reads as expired everywhere, so this only makes the row say so: it sets the request
 * `expired`, clears its personal data and keeps the fingerprint, clears fingerprints of declined
 * and expired requests older than 30 days, and tells each backer after the commit. It runs only
 * while this instance may write, so a draining instance does nothing (ADR-022, constitution VII).
 */
export interface SweepResult {
  expired: number;
  fingerprintsCleared: number;
}

export async function sweepRequests(
  deps: JoinNoticeDeps,
  now: number,
): Promise<SweepResult | null> {
  const { db, gate } = deps;
  if (!gate.isOpen()) return null;
  const swept = gate.run(() => sweepInTransaction(db, now));
  for (const notice of swept.notices) {
    await sendJoinDecided(deps, notice.backerId, notice.requestId, "expired", notice.listId);
  }
  return { expired: swept.expired, fingerprintsCleared: swept.fingerprintsCleared };
}

function sweepInTransaction(db: Db, now: number) {
  return db.transaction((tx) => {
    const lapsed = tx
      .select({
        id: joinRequest.id,
        invitationId: joinRequest.invitationId,
      })
      .from(joinRequest)
      .where(and(eq(joinRequest.status, "open"), lte(joinRequest.expiresAt, now)))
      .all();
    const notices: { backerId: string; requestId: string; listId: string | null }[] = [];
    let expired = 0;
    for (const row of lapsed) {
      const backing = row.invitationId
        ? tx
            .select({ backerId: invitation.createdBy, listId: invitation.listId })
            .from(invitation)
            .where(eq(invitation.id, row.invitationId))
            .get()
        : undefined;
      if (!closeRequest(tx, row.id, "expired", null, now)) continue;
      expired++;
      if (backing) {
        notices.push({
          backerId: backing.backerId,
          requestId: row.id,
          listId: listStillThere(tx, backing) ? backing.listId : null,
        });
      }
    }
    const old = tx
      .select({ id: joinRequest.id })
      .from(joinRequest)
      .where(
        and(
          inArray(joinRequest.status, ["declined", "expired"]),
          isNotNull(joinRequest.identityFingerprint),
          lte(joinRequest.decidedAt, now - joinAskAgainAfterMs),
        ),
      )
      .all();
    if (old.length > 0) {
      tx.update(joinRequest)
        .set({ identityFingerprint: null })
        .where(
          inArray(
            joinRequest.id,
            old.map((row) => row.id),
          ),
        )
        .run();
    }
    return { expired, fingerprintsCleared: old.length, notices };
  });
}

/** Runs the sweep, and logs the counts only; an error is logged by name and never thrown. */
export async function runSweep(deps: JoinNoticeDeps, logger: Logger, now = Date.now()) {
  try {
    const result = await sweepRequests(deps, now);
    if (result && (result.expired > 0 || result.fingerprintsCleared > 0)) {
      logger.info(result, "join request sweep");
    }
  } catch (error) {
    logger.error({ err: error instanceof Error ? error.name : "unknown" }, "join sweep failed");
  }
}

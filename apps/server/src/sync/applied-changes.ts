import { changeOutcome, type ChangeOutcome } from "@muni/shared";
import { and, eq, lt } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { appliedChange } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import type { Tx } from "./rows.js";

/**
 * The record of applied changes (research R3, data-model.md `applied_change`). A change already
 * answered gets its stored outcome back, and is not applied again (FR-030). Only the outcome is
 * stored, never the change's content.
 */

/** How long outcomes are kept. A device offline for longer sends its changes again. */
export const appliedChangeRetentionMs = 30 * 24 * 60 * 60 * 1000;

export function findOutcome(db: Tx, userId: string, changeId: string): ChangeOutcome | null {
  const row = db
    .select({ outcome: appliedChange.outcome })
    .from(appliedChange)
    .where(and(eq(appliedChange.userId, userId), eq(appliedChange.changeId, changeId)))
    .get();
  if (!row) return null;
  const parsed = changeOutcome.safeParse(JSON.parse(row.outcome));
  return parsed.success ? parsed.data : null;
}

/**
 * Stores a change's outcome, in the same transaction as the change itself, which runs through the
 * write gate. The `current` row is not stored: it holds content, and is read again when needed.
 */
export function recordOutcome(
  tx: Tx,
  userId: string,
  changeId: string,
  outcome: ChangeOutcome,
  now: number,
): void {
  const stored: ChangeOutcome =
    outcome.outcome === "applied"
      ? { outcome: "applied" }
      : { outcome: "rejected", reason: outcome.reason };
  tx.insert(appliedChange)
    .values({ userId, changeId, outcome: JSON.stringify(stored), appliedAt: now })
    .onConflictDoNothing()
    .run();
}

/**
 * Removes outcomes older than 30 days. Runs only on the instance that holds the writer lease, and
 * does nothing elsewhere. Returns the number of rows removed.
 */
export function removeOldOutcomes(db: Db, gate: WriteGate, now = Date.now()): number {
  if (!gate.isOpen()) return 0;
  return gate.run(
    () =>
      db
        .delete(appliedChange)
        .where(lt(appliedChange.appliedAt, now - appliedChangeRetentionMs))
        .run().changes,
  );
}

import { and, asc, eq, isNotNull, isNull, lt, lte } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { list, reminder, task, user } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import type { LiveHub } from "../live/hub.js";
import type { Logger } from "../logger.js";
import { payloadLanguage, reminderPayload } from "../push/payload.js";
import { countResults, type PushMessage, type PushOutcome, type PushSender } from "../push/send.js";
import { deleteGoneSubscriptions, liveSubscriptionsFor } from "../push/subscriptions.js";
import { activeRole } from "../sharing/members.js";
import { VersionedWrites } from "../sharing/versions.js";
import { instruments } from "../telemetry/metrics.js";
import { healthLimits } from "@muni/shared";

/**
 * The sender (feature 6 research R6, ADR-026): a timer in the always-running server, one second
 * after every whole minute, that sends the reminders whose time has come. Only the instance that
 * holds the writer lease sends (ADR-022): each run starts by checking the write gate.
 *
 * The database is the queue. A reminder is claimed in the database before any request leaves, and
 * a claimed reminder is never selected again, so a reminder reaches each device at most once, also
 * across restarts, deployments and lease handovers (FR-017).
 */

const minuteMs = 60_000;
/** A reminder later than this is not sent, and shown as missed (FR-019). */
export const maxLatenessMs = 60 * minuteMs;
/** A claim older than this was cut short: settled as sent, never sent again (R6, step 1). */
export const staleClaimMs = 10 * minuteMs;
/** The shortest lifetime a reminder's notification gets, in seconds (contracts/push-api.md). */
export const minTtlSeconds = 60;

export interface ReminderSenderDeps {
  db: Db;
  gate: WriteGate;
  push: PushSender;
  hub?: LiveHub | null;
  logger: Logger;
  /** The clock. Tests inject one. */
  now?: () => number;
  /** Due reminders read at a time. Default 200. */
  batchSize?: number;
  /** How long one run keeps going while reminders are due. Default 50 seconds. */
  runBudgetMs?: number;
}

/** What one run did, as counts only (FR-034). */
export interface RunSummary {
  due: number;
  sent: number;
  missed: number;
  skipped: number;
  stale: number;
  devices: number;
  accepted: number;
  gone: number;
  failed: number;
  rejected: number;
  /** The largest lateness of a reminder this run sent, in seconds. */
  maxLateSeconds: number;
}

/** A reminder this run claimed, with what its notification needs. */
interface Claimed {
  userId: string;
  taskId: string;
  remindAt: number;
  title: string;
  listId: string;
  listName: string;
}

/** The lifetime of a reminder's notification: what is left of its hour, at least a minute. */
export function reminderTtlSeconds(remindAt: number, now: number): number {
  const lateSeconds = Math.max(0, Math.floor((now - remindAt) / 1000));
  return Math.max(minTtlSeconds, maxLatenessMs / 1000 - lateSeconds);
}

/** The time of the next run: one second after the next whole minute. */
export function nextRunAt(now: number): number {
  const next = Math.floor(now / minuteMs) * minuteMs + 1000;
  return next > now ? next : next + minuteMs;
}

export class ReminderSender {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<RunSummary | null> | null = null;
  private stopped = true;
  private readonly now: () => number;
  private readonly batchSize: number;
  private readonly runBudgetMs: number;
  /** When the last run finished on this instance, whether or not anything was due (feature 8). */
  private checkedAt: number | null = null;
  /** The alert test leaves out the check until then (feature 8 research R12). */
  private suppressUntil = 0;

  constructor(private readonly deps: ReminderSenderDeps) {
    this.now = deps.now ?? Date.now;
    this.batchSize = deps.batchSize ?? 200;
    this.runBudgetMs = deps.runBudgetMs ?? 50_000;
  }

  /** The time the last run finished, or null before the first one. */
  get lastCheckAt(): number | null {
    return this.checkedAt;
  }

  /**
   * For the alert test: until `until`, runs still send reminders, but are not counted as checks and
   * do not set `lastCheckAt`, as if the timer had stopped (research R12).
   */
  suppressChecksUntil(until: number): void {
    this.suppressUntil = until;
  }

  /** Starts the timer. A run is re-armed only after the last one ended, so runs never overlap. */
  start(): void {
    this.stopped = false;
    this.arm();
  }

  /** Stops the timer, and waits for a run in progress. */
  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    await this.running;
  }

  private arm(): void {
    if (this.stopped) return;
    const now = Date.now();
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        void this.run().finally(() => this.arm());
      },
      nextRunAt(now) - now,
    );
    this.timer.unref();
  }

  /** Runs once, unless a run is already in progress. Errors are logged, never thrown. */
  async run(): Promise<RunSummary | null> {
    if (this.running) return this.running;
    this.running = this.runOnce()
      .catch((error: unknown) => {
        this.deps.logger.error(
          { err: error instanceof Error ? error.name : "unknown" },
          "reminders: run failed",
        );
        return null;
      })
      .finally(() => {
        this.running = null;
      });
    return this.running;
  }

  /** One run (R6 steps 1 to 7). Returns null when this instance may not write. */
  private async runOnce(): Promise<RunSummary | null> {
    const { gate, logger } = this.deps;
    if (!gate.isOpen()) return null;
    const started = this.now();
    const summary: RunSummary = {
      due: 0,
      sent: 0,
      missed: 0,
      skipped: 0,
      stale: 0,
      devices: 0,
      accepted: 0,
      gone: 0,
      failed: 0,
      rejected: 0,
      maxLateSeconds: 0,
    };

    summary.stale = this.settleStaleClaims();
    for (;;) {
      if (!gate.isOpen()) break;
      const batch = this.claimBatch(summary);
      if (batch.due === 0) break;
      if (batch.claimed.length > 0) await this.sendBatch(batch.claimTime, batch.claimed, summary);
      if (batch.due < this.batchSize || this.now() - started > this.runBudgetMs) break;
    }

    if (summary.due > 0 || summary.stale > 0) logger.info(summary, "reminders");
    // The run finished: one check on the instance holding the lease, also when nothing was due.
    const finished = this.now();
    if (finished >= this.suppressUntil) {
      this.checkedAt = finished;
      instruments().remindersChecks.add(1);
    }
    return summary;
  }

  /**
   * Step 1: a claim older than 10 minutes without an outcome was cut short by a crash or a
   * handover. Sending had begun, so it is settled as sent rather than sent again (FR-017).
   */
  private settleStaleClaims(): number {
    const { db, gate } = this.deps;
    const now = this.now();
    const stale = and(
      isNull(reminder.outcome),
      isNotNull(reminder.claimedAt),
      lt(reminder.claimedAt, now - staleClaimMs),
    );
    const result = gate.run(() =>
      db.transaction(
        (tx) => {
          const rows = tx.select({ userId: reminder.userId }).from(reminder).where(stale).all();
          if (rows.length === 0) return null;
          const writes = new VersionedWrites(tx, now);
          tx.update(reminder)
            .set({ outcome: "sent", outcomeAt: now, updatedAt: now, version: writes.version() })
            .where(stale)
            .run();
          return { users: rows.map((row) => row.userId), version: writes.version() };
        },
        { behavior: "immediate" },
      ),
    );
    if (!result) return 0;
    this.tell(result.users, result.version);
    return result.users.length;
  }

  /**
   * Steps 2 and 3: reads the due reminders, oldest first, and in the same transaction settles or
   * claims each one, checking the task, its list and the user's membership as they are now
   * (FR-016). Waiting, deleted and claimed reminders are read through the partial index.
   */
  private claimBatch(summary: RunSummary): {
    due: number;
    claimTime: number;
    claimed: Claimed[];
  } {
    const { db, gate } = this.deps;
    const now = this.now();
    const missedBefore = summary.missed;
    const result = gate.run(() =>
      db.transaction(
        (tx) => {
          const due = tx
            .select()
            .from(reminder)
            .where(
              and(
                isNull(reminder.outcome),
                isNull(reminder.deletedAt),
                isNull(reminder.claimedAt),
                lte(reminder.remindAt, now),
              ),
            )
            .orderBy(asc(reminder.remindAt))
            .limit(this.batchSize)
            .all();
          const writes = new VersionedWrites(tx, now);
          const claimed: Claimed[] = [];
          const settled: string[] = [];
          for (const row of due) {
            const own = and(eq(reminder.userId, row.userId), eq(reminder.taskId, row.taskId));
            const taskRecord = tx.select().from(task).where(eq(task.id, row.taskId)).get();
            const listRecord = taskRecord
              ? tx.select().from(list).where(eq(list.id, taskRecord.listId)).get()
              : undefined;
            const owner = tx
              .select({ blockedAt: user.blockedAt })
              .from(user)
              .where(eq(user.id, row.userId))
              .get();
            const gone =
              owner?.blockedAt != null ||
              !taskRecord ||
              !listRecord ||
              taskRecord.deletedAt !== null ||
              taskRecord.completedAt !== null ||
              listRecord.deletedAt !== null ||
              activeRole(tx, listRecord.id, row.userId) === null;
            const outcome = gone ? "skipped" : now - row.remindAt > maxLatenessMs ? "missed" : null;
            if (outcome) {
              tx.update(reminder)
                .set({ outcome, outcomeAt: now, updatedAt: now, version: writes.version() })
                .where(own)
                .run();
              summary[outcome]++;
              settled.push(row.userId);
              continue;
            }
            tx.update(reminder).set({ claimedAt: now, version: writes.version() }).where(own).run();
            claimed.push({
              userId: row.userId,
              taskId: row.taskId,
              remindAt: row.remindAt,
              title: taskRecord!.title,
              listId: listRecord!.id,
              listName: listRecord!.name,
            });
          }
          return {
            due: due.length,
            claimed,
            settled,
            version: writes.wrote ? writes.version() : null,
          };
        },
        { behavior: "immediate" },
      ),
    );
    summary.due += result.due;
    // A reminder missed, not sent within the hour, is as late as it gets (feature 8 FR-015).
    if (summary.missed > missedBefore)
      instruments().remindersLate.add(summary.missed - missedBefore);
    if (result.version !== null) this.tell(result.settled, result.version);
    return { due: result.due, claimTime: now, claimed: result.claimed };
  }

  /**
   * Steps 4 to 6: sends each claimed reminder to every live device of its owner, then records it
   * as sent, whatever each device answered, and deletes the devices a push service called gone.
   * A reminder the user set again while it was being sent lost its claim, and stays waiting.
   */
  private async sendBatch(claimTime: number, claimed: Claimed[], summary: RunSummary) {
    const { db, gate, push } = this.deps;
    const now = this.now();
    const subscriptions = liveSubscriptionsFor(
      db,
      claimed.map((c) => c.userId),
      push.vapidKey,
      now,
    );
    const messages: PushMessage[] = [];
    for (const item of claimed) {
      const ttl = reminderTtlSeconds(item.remindAt, now);
      summary.maxLateSeconds = Math.max(
        summary.maxLateSeconds,
        Math.max(0, Math.floor((now - item.remindAt) / 1000)),
      );
      for (const subscription of subscriptions) {
        if (subscription.userId !== item.userId) continue;
        const language = payloadLanguage(subscription.userLanguage, subscription.language);
        messages.push({
          target: subscription,
          payload: reminderPayload(
            { id: item.taskId, title: item.title, listId: item.listId },
            item.listName,
            language,
          ),
          ttl,
          urgency: "high",
        });
      }
    }
    const outcomes: PushOutcome[] = await push.send(messages);
    const counts = countResults(outcomes);
    summary.devices += counts.devices;
    summary.accepted += counts.accepted;
    summary.gone += counts.gone;
    summary.failed += counts.failed;
    summary.rejected += counts.rejected;

    const goneIds = outcomes.filter((o) => o.result === "gone").map((o) => o.target.id);
    const recorded = gate.run(() =>
      db.transaction(
        (tx) => {
          const writes = new VersionedWrites(tx, this.now());
          const users: string[] = [];
          let late = 0;
          for (const item of claimed) {
            const changed = tx
              .update(reminder)
              .set({
                outcome: "sent",
                outcomeAt: writes.now,
                updatedAt: writes.now,
                version: writes.version(),
              })
              .where(
                and(
                  eq(reminder.userId, item.userId),
                  eq(reminder.taskId, item.taskId),
                  eq(reminder.claimedAt, claimTime),
                  isNull(reminder.outcome),
                ),
              )
              .run().changes;
            if (changed > 0) {
              users.push(item.userId);
              if (writes.now - item.remindAt > healthLimits.reminderLateSeconds * 1000) late++;
            }
          }
          deleteGoneSubscriptions(tx, goneIds);
          return { users, version: writes.version(), late };
        },
        { behavior: "immediate" },
      ),
    );
    summary.sent += recorded.users.length;
    // Sent more than 5 minutes after its time (feature 8 FR-015, NO-01).
    if (recorded.late > 0) instruments().remindersLate.add(recorded.late);
    this.tell(recorded.users, recorded.version);
  }

  /** Step 6: tells the users' open devices, once per user (research R3). */
  private tell(userIds: readonly string[], version: number): void {
    for (const userId of new Set(userIds)) this.deps.hub?.notifyUser(userId, version);
  }
}

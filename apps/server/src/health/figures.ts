import fs from "node:fs";
import { assessHealth, type CostReading, type InstallationHealth } from "@muni/shared";
import { and, count, eq, gt, gte, sql } from "drizzle-orm";
import type Database from "better-sqlite3";
import { reminder } from "../db/schema.js";
import type { Tx } from "../sync/rows.js";
import type { HealthCounters } from "./counters.js";
import type { ReplicationSnapshot } from "../storage/replication-watch.js";

/** The sources of the health figures (feature 8 research R8). Tests inject the parts. */
export interface HealthDeps {
  release: string;
  startedAt: number;
  databaseBytes: () => number;
  db: Pick<Tx, "select">;
  /** The backup watch, or undefined with `BACKUP_MODE=none`. */
  watch?: { snapshot(now: number): ReplicationSnapshot };
  lastReminderCheckAt: () => number | null;
  counters?: HealthCounters;
  liveConnections: () => number;
  cost: () => CostReading;
}

const dayMs = 24 * 60 * 60 * 1000;
const lateMs = 5 * 60 * 1000;

/** The database file and its write-ahead log, in bytes. */
export function databaseSize(sqlite: Database.Database, databasePath: string): number {
  const pages = Number(sqlite.pragma("page_count", { simple: true }));
  const pageSize = Number(sqlite.pragma("page_size", { simple: true }));
  let wal = 0;
  try {
    wal = fs.statSync(`${databasePath}-wal`).size;
  } catch {
    // No log file yet.
  }
  return pages * pageSize + wal;
}

/**
 * Reminders sent more than 5 minutes late, and reminders missed, in the last 24 hours, from the
 * existing `reminder` table (data-model.md, Reminder lateness).
 */
export function readReminderLateness(
  db: Pick<Tx, "select">,
  now: number,
): { late: number; missed: number } {
  const since = now - dayMs;
  const late =
    db
      .select({ n: count() })
      .from(reminder)
      .where(
        and(
          eq(reminder.outcome, "sent"),
          gte(reminder.outcomeAt, since),
          gt(sql`${reminder.outcomeAt} - ${reminder.remindAt}`, lateMs),
        ),
      )
      .get()?.n ?? 0;
  const missed =
    db
      .select({ n: count() })
      .from(reminder)
      .where(
        and(
          eq(reminder.outcome, "missed"),
          gte(sql`coalesce(${reminder.outcomeAt}, ${reminder.remindAt})`, since),
        ),
      )
      .get()?.n ?? 0;
  return { late, missed };
}

/**
 * The figures of the health section, and the warnings from `assessHealth`. Counts and times only:
 * nothing here names a user, list or task, or the subscription and resource group (FR-027).
 */
export function readInstallationHealth(deps: HealthDeps, now: number): InstallationHealth {
  const { counters } = deps;
  const snapshot = deps.watch?.snapshot(now);
  // Litestream's last error counts for 24 hours, like the counters.
  const lastErrorAt =
    snapshot?.lastErrorAt != null && now - snapshot.lastErrorAt <= dayMs
      ? snapshot.lastErrorAt
      : null;
  const figures: Omit<InstallationHealth, "assessment"> = {
    release: deps.release,
    startedAt: deps.startedAt,
    databaseBytes: deps.databaseBytes(),
    backup: {
      state: deps.watch ? "on" : "off",
      lastCopyAt: snapshot?.lastCopyAt ?? null,
      lagSeconds: snapshot?.lagSeconds ?? 0,
      lastErrorAt,
    },
    reminders: { lastCheckAt: deps.lastReminderCheckAt(), ...readReminderLateness(deps.db, now) },
    errors: {
      server: counters?.sum("serverErrors", now) ?? 0,
      client: counters?.sum("clientErrors", now) ?? 0,
      pushFailed: counters?.sum("pushFailed", now) ?? 0,
      countedSince: counters?.countedSince(now) ?? null,
    },
    liveConnections: deps.liveConnections(),
    cost: deps.cost(),
  };
  return { ...figures, assessment: assessHealth(figures, now) };
}

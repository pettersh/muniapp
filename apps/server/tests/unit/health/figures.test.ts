import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HealthCounters } from "../../../src/health/counters.js";
import {
  databaseSize,
  readInstallationHealth,
  readReminderLateness,
  type HealthDeps,
} from "../../../src/health/figures.js";
import { reminder } from "../../../src/db/schema.js";
import { temporaryDatabase } from "../helpers.js";

// The health figures (feature 8 US6, research R8; data-model.md Reminder lateness).

const now = 1_765_800_000_000;
const minute = 60_000;
const hour = 60 * minute;

function deps(changes: Partial<HealthDeps> = {}): HealthDeps {
  const { db } = temporaryDatabase();
  return {
    release: "muniapp-2026-12-16_1200",
    startedAt: now - 3 * hour,
    databaseBytes: () => 1234,
    db,
    lastReminderCheckAt: () => now - 20_000,
    liveConnections: () => 2,
    cost: () => ({ state: "not_configured" }),
    ...changes,
  };
}

function addReminder(
  handle: ReturnType<typeof temporaryDatabase>,
  row: {
    remindAt: number;
    outcome: "sent" | "missed" | "skipped" | null;
    outcomeAt: number | null;
  },
) {
  handle.sqlite.pragma("foreign_keys = OFF");
  handle.db
    .insert(reminder)
    .values({ userId: randomUUID(), taskId: randomUUID(), updatedAt: now, version: 1, ...row })
    .run();
}

describe("databaseSize", () => {
  it("is page count times page size, plus the write-ahead log", () => {
    const handle = temporaryDatabase();
    const pages = Number(handle.sqlite.pragma("page_count", { simple: true }));
    const pageSize = Number(handle.sqlite.pragma("page_size", { simple: true }));
    const wal = databaseSize(handle.sqlite, handle.path) - pages * pageSize;
    expect(wal).toBeGreaterThanOrEqual(0);
    expect(databaseSize(handle.sqlite, `${handle.path}-nowhere`)).toBeGreaterThanOrEqual(
      pages * pageSize,
    );
  });
});

describe("readReminderLateness", () => {
  it("counts reminders sent over 5 minutes late and missed ones, in the last 24 hours", () => {
    const handle = temporaryDatabase();
    addReminder(handle, {
      remindAt: now - hour,
      outcome: "sent",
      outcomeAt: now - hour + 6 * minute,
    });
    addReminder(handle, {
      remindAt: now - hour,
      outcome: "sent",
      outcomeAt: now - hour + 2 * minute,
    });
    addReminder(handle, { remindAt: now - 2 * hour, outcome: "missed", outcomeAt: now - hour });
    // Older than 24 hours, and not yet decided: not counted.
    addReminder(handle, { remindAt: now - 30 * hour, outcome: "sent", outcomeAt: now - 29 * hour });
    addReminder(handle, {
      remindAt: now - 30 * hour,
      outcome: "missed",
      outcomeAt: now - 29 * hour,
    });
    addReminder(handle, { remindAt: now + hour, outcome: null, outcomeAt: null });
    expect(readReminderLateness(handle.db, now)).toEqual({ late: 1, missed: 1 });
  });
});

describe("readInstallationHealth", () => {
  it("gives the figures from the parts", () => {
    const counters = new HealthCounters(now - 3 * hour);
    counters.add("serverErrors", 3, now);
    counters.add("clientErrors", 2, now);
    counters.add("pushFailed", 1, now);
    const health = readInstallationHealth(
      deps({
        counters,
        watch: {
          snapshot: () => ({ lastCopyAt: now - minute, lagSeconds: 12, lastErrorAt: null }),
        },
      }),
      now,
    );
    expect(health).toMatchObject({
      release: "muniapp-2026-12-16_1200",
      databaseBytes: 1234,
      liveConnections: 2,
      backup: { state: "on", lastCopyAt: now - minute, lagSeconds: 12, lastErrorAt: null },
      reminders: { lastCheckAt: now - 20_000, late: 0, missed: 0 },
      errors: { server: 3, client: 2, pushFailed: 1, countedSince: now - 3 * hour },
      cost: { state: "not_configured" },
      assessment: { warnings: [] },
    });
  });

  it("gives countedSince only within 24 hours of the start", () => {
    const young = readInstallationHealth(deps({ counters: new HealthCounters(now - hour) }), now);
    const old = readInstallationHealth(
      deps({ counters: new HealthCounters(now - 25 * hour) }),
      now,
    );
    expect(young.errors.countedSince).toBe(now - hour);
    expect(old.errors.countedSince).toBeNull();
  });

  it("says the backup is off without a watch", () => {
    const health = readInstallationHealth(deps(), now);
    expect(health.backup).toEqual({
      state: "off",
      lastCopyAt: null,
      lagSeconds: 0,
      lastErrorAt: null,
    });
    expect(health.assessment.warnings).not.toContain("backup_behind");
  });

  it("warns through assessHealth", () => {
    const health = readInstallationHealth(
      deps({
        watch: {
          snapshot: () => ({ lastCopyAt: null, lagSeconds: 1000, lastErrorAt: now - minute }),
        },
        lastReminderCheckAt: () => now - 11 * minute,
        cost: () => ({
          state: "ok",
          spent: 90,
          forecast: null,
          budget: 100,
          currency: "NOK",
          readAt: now,
        }),
      }),
      now,
    );
    expect(health.assessment.warnings).toEqual([
      "backup_behind",
      "backup_error",
      "reminders_stopped",
      "cost_near_budget",
    ]);
  });
});

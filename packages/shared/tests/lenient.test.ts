import { describe, expect, it } from "vitest";
import { z } from "zod";
import { lenient, usageResponse } from "../src/index.js";

const strict = z.strictObject({
  count: z.number().int(),
  rows: z.array(z.strictObject({ id: z.string() })).length(1),
  cost: z
    .discriminatedUnion("state", [
      z.strictObject({ state: z.literal("ok"), spent: z.number() }),
      z.strictObject({ state: z.literal("none") }),
    ])
    .nullable(),
});

describe("lenient", () => {
  it("drops unknown fields at every depth, where the strict schema fails", () => {
    const reply = {
      count: 1,
      added: true,
      rows: [{ id: "a", added: 1 }],
      cost: { state: "ok", spent: 2, added: "x" },
    };
    expect(strict.safeParse(reply).success).toBe(false);
    expect(lenient(strict).parse(reply)).toEqual({
      count: 1,
      rows: [{ id: "a" }],
      cost: { state: "ok", spent: 2 },
    });
  });

  it("keeps the types, lengths, nulls and union variants", () => {
    const loose = lenient(strict);
    expect(loose.safeParse({ count: 1, rows: [{ id: "a" }], cost: null }).success).toBe(true);
    expect(loose.safeParse({ count: 1.5, rows: [{ id: "a" }], cost: null }).success).toBe(false);
    expect(loose.safeParse({ count: 1, rows: [], cost: null }).success).toBe(false);
    expect(loose.safeParse({ count: 1, rows: [{ id: "a" }], cost: { state: "x" } }).success).toBe(
      false,
    );
    expect(loose.safeParse({ count: 1, rows: [{}], cost: null }).success).toBe(false);
  });

  it("leaves the strict schema strict", () => {
    lenient(strict);
    expect(strict.safeParse({ count: 1, rows: [{ id: "a" }], cost: null, added: 1 }).success).toBe(
      false,
    );
  });

  it("reads a usage reply with a field a newer server added", () => {
    const stats = {
      users: { total: 1, active: 1, blocked: 0 },
      activeUsers: { day: 1, week: 1, month: 1 },
      lists: 1,
      openTasks: 0,
      completedTasks: 0,
      completedPerDay: Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-1${i}`, count: 0 })),
      features: { sharing: 0, myDay: 0, reminders: 0 },
      devices: { ios: 0, android: 0, desktop: 1, other: 0 },
    };
    const health = {
      release: "dev",
      startedAt: 0,
      databaseBytes: 0,
      backup: { state: "off", lastCopyAt: null, lagSeconds: 0, lastErrorAt: null },
      reminders: { lastCheckAt: null, late: 0, missed: 0 },
      errors: { server: 0, client: 0, pushFailed: 0, countedSince: null },
      liveConnections: 0,
      cost: { state: "not_configured" },
      assessment: { warnings: [] },
    };
    const reply = { stats: { ...stats, newer: 1 }, health, newer: {} };
    expect(usageResponse.safeParse(reply).success).toBe(false);
    expect(lenient(usageResponse).parse(reply)).toEqual({ stats, health });
  });
});

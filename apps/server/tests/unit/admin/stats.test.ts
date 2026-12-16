import { randomUUID } from "node:crypto";
import { usageStats } from "@muni/shared";
import { describe, expect, it } from "vitest";
import { readUsageStats } from "../../../src/admin/stats.js";
import type { Db } from "../../../src/db/client.js";
import * as schema from "../../../src/db/schema.js";
import { addList, addMember, addTask } from "../fixtures.js";
import { temporaryDatabase } from "../helpers.js";

const hour = 3_600_000;
const day = 24 * hour;
const now = Date.UTC(2026, 11, 15, 12, 0, 0);

function addUser(db: Db, values: Partial<typeof schema.user.$inferInsert> = {}): string {
  const id = randomUUID();
  db.insert(schema.user)
    .values({ id, name: "U", email: `${id}@example.com`, registeredVia: "allowlist", ...values })
    .run();
  return id;
}

function addSession(
  db: Db,
  userId: string,
  values: Partial<typeof schema.session.$inferInsert> = {},
) {
  db.insert(schema.session)
    .values({
      id: randomUUID(),
      userId,
      token: randomUUID(),
      expiresAt: new Date(now + day),
      updatedAt: new Date(now),
      confirmedAt: new Date(now),
      ...values,
    })
    .run();
}

describe("readUsageStats (feature 7 research R11, SC-011)", () => {
  it("gives 1 user and zeros for an installation with only the administrator", () => {
    const { db } = temporaryDatabase();
    addUser(db);
    const stats = readUsageStats(db, now, "UTC");
    expect(usageStats.parse(stats)).toEqual(stats);
    expect(stats.users).toEqual({ total: 1, active: 1, blocked: 0 });
    expect(stats.activeUsers).toEqual({ day: 0, week: 0, month: 0 });
    expect(stats.lists).toBe(0);
    expect(stats.completedPerDay.map((d) => d.count)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(stats.devices).toEqual({ ios: 0, android: 0, desktop: 0, other: 0 });
  });

  it("counts users, blocked users and left-out deleted accounts", () => {
    const { db } = temporaryDatabase();
    addUser(db);
    addUser(db, { blockedAt: new Date(now) });
    addUser(db, { deletedAt: new Date(now) });
    expect(readUsageStats(db, now, "UTC").users).toEqual({ total: 2, active: 1, blocked: 1 });
  });

  it("counts active users at the boundaries of 24 hours, 7 and 30 days", () => {
    const { db } = temporaryDatabase();
    for (const age of [day, day + 1, 7 * day, 7 * day + 1, 30 * day, 30 * day + 1]) {
      addUser(db, { lastActiveAt: new Date(now - age) });
    }
    addUser(db, { lastActiveAt: null });
    expect(readUsageStats(db, now, "UTC").activeUsers).toEqual({ day: 1, week: 3, month: 5 });
  });

  it("counts lists, and open and completed tasks without deleted ones", () => {
    const { db } = temporaryDatabase();
    const owner = addUser(db);
    const kept = addList(db, { owner });
    const gone = addList(db, { owner, deletedAt: now });
    addTask(db, { listId: kept, createdBy: owner });
    addTask(db, { listId: kept, createdBy: owner });
    addTask(db, { listId: kept, createdBy: owner, completedAt: now - hour });
    addTask(db, { listId: kept, createdBy: owner, deletedAt: now });
    addTask(db, { listId: kept, createdBy: owner, completedAt: now, deletedAt: now });
    addTask(db, { listId: gone, createdBy: owner });
    const stats = readUsageStats(db, now, "UTC");
    expect(stats.lists).toBe(1);
    expect(stats.openTasks).toBe(2);
    expect(stats.completedTasks).toBe(1);
  });

  it("puts completed tasks on local dates across midnight, counting a task completed then deleted", () => {
    const { db } = temporaryDatabase();
    const owner = addUser(db);
    const listId = addList(db, { owner });
    // 2026-12-15 12:00 UTC is 13:00 in Oslo. 22:30 UTC on the 14th is 23:30 in Oslo; 23:30 UTC is
    // 00:30 on the 15th in Oslo.
    const at = (y: number, m: number, d: number, h: number, min = 0) =>
      Date.UTC(y, m - 1, d, h, min);
    addTask(db, { listId, createdBy: owner, completedAt: at(2026, 12, 14, 22, 30) });
    addTask(db, { listId, createdBy: owner, completedAt: at(2026, 12, 14, 23, 30) });
    addTask(db, { listId, createdBy: owner, completedAt: at(2026, 12, 15, 9), deletedAt: now });
    addTask(db, { listId, createdBy: owner, completedAt: null });
    addTask(db, { listId, createdBy: owner, completedAt: at(2026, 12, 8, 12) });

    const oslo = readUsageStats(db, now, "Europe/Oslo").completedPerDay;
    expect(oslo.map((d) => d.date)).toEqual([
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
    ]);
    expect(oslo.map((d) => d.count)).toEqual([0, 0, 0, 0, 0, 1, 2]);
    const utc = readUsageStats(db, now, "UTC").completedPerDay;
    expect(utc.map((d) => d.count)).toEqual([0, 0, 0, 0, 0, 2, 1]);
  });

  it("gives 7 distinct dates around both daylight saving nights in Europe/Oslo", () => {
    const { db } = temporaryDatabase();
    for (const [y, m, d, h] of [
      [2026, 3, 29, 12],
      [2026, 10, 25, 12],
      [2026, 3, 30, 0],
      [2026, 10, 26, 23],
    ] as const) {
      const dates = readUsageStats(db, Date.UTC(y, m - 1, d, h), "Europe/Oslo").completedPerDay.map(
        (day) => day.date,
      );
      expect(new Set(dates).size).toBe(7);
      for (let i = 1; i < 7; i++) {
        const gap = (Date.parse(dates[i]!) - Date.parse(dates[i - 1]!)) / day;
        expect(gap).toBe(1);
      }
    }
  });

  it("counts sharing, My Day and reminders at their boundaries", () => {
    const { db } = temporaryDatabase();
    const a = addUser(db);
    const b = addUser(db);
    const c = addUser(db);
    const shared = addList(db, { owner: a });
    addMember(db, { listId: shared, userId: b, role: "editor" });
    addList(db, { owner: c });
    // A member who left does not count as sharing.
    const left = addList(db, { owner: c });
    addMember(db, { listId: left, userId: a, role: "editor", deletedAt: now });
    const taskId = addTask(db, { listId: shared, createdBy: a });
    const myDay = (userId: string, addedAt: number, deletedAt: number | null = null) =>
      db
        .insert(schema.myDayItem)
        .values({
          userId,
          taskId,
          date: "2026-12-15",
          addedAt,
          updatedAt: 1,
          deletedAt,
          version: 1,
        })
        .run();
    myDay(a, now - 7 * day);
    myDay(b, now - 7 * day - 1, now);
    const reminder = (userId: string, remindAt: number) =>
      db
        .insert(schema.reminder)
        .values({ userId, taskId, remindAt, updatedAt: 1, version: 2 })
        .run();
    reminder(a, now - 30 * day);
    reminder(b, now - 30 * day - 1);
    reminder(c, now + 3 * day);

    const { features } = readUsageStats(db, now, "UTC");
    expect(features).toEqual({ sharing: 2, myDay: 1, reminders: 2 });
  });

  it("counts devices of confirmed, unexpired sessions of users not blocked, with null as other", () => {
    const { db } = temporaryDatabase();
    const a = addUser(db);
    const blocked = addUser(db, { blockedAt: new Date(now) });
    addSession(db, a, { platform: "ios" });
    addSession(db, a, { platform: "ios" });
    addSession(db, a, { platform: "android" });
    addSession(db, a, { platform: "desktop" });
    addSession(db, a, { platform: null });
    addSession(db, a, { platform: "other" });
    addSession(db, a, { platform: "ios", expiresAt: new Date(now - 1) });
    addSession(db, a, { platform: "ios", confirmedAt: null });
    addSession(db, blocked, { platform: "ios" });
    expect(readUsageStats(db, now, "UTC").devices).toEqual({
      ios: 2,
      android: 1,
      desktop: 1,
      other: 2,
    });
  });
});

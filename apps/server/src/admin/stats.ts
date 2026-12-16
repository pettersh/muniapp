import type { UsageStats } from "@muni/shared";
import { and, countDistinct, eq, gt, gte, isNotNull, isNull, sql } from "drizzle-orm";
import { list, membership, myDayItem, reminder, session, task, user } from "../db/schema.js";
import type { Tx } from "../sync/rows.js";

const dayMs = 24 * 60 * 60 * 1000;

/** The local date of a moment in a time zone, as `YYYY-MM-DD`. */
function localDate(ms: number, timeZone: string): string {
  // The `en-CA` locale formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

/** The 7 local dates up to today, oldest first, by calendar arithmetic (daylight saving safe). */
function lastSevenDates(now: number, timeZone: string): string[] {
  const [year, month, day] = localDate(now, timeZone).split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const dates: string[] = [];
  for (let back = 6; back >= 0; back--) {
    dates.push(new Date(Date.UTC(year, month - 1, day - back)).toISOString().slice(0, 10));
  }
  return dates;
}

/**
 * The figures of the Usage and health page (feature 7 research R11): aggregate queries that select
 * only counts and dates. Deleted accounts are left out everywhere. `timeZone` puts each completed
 * task on its local date.
 */
export function readUsageStats(db: Pick<Tx, "select">, now: number, timeZone: string): UsageStats {
  const alive = isNull(user.deletedAt);
  const scalar = (query: { get(): { n: number } | undefined }) => query.get()?.n ?? 0;

  const usersTotal = scalar(
    db
      .select({ n: sql<number>`count(*)` })
      .from(user)
      .where(alive),
  );
  const usersBlocked = scalar(
    db
      .select({ n: sql<number>`count(*)` })
      .from(user)
      .where(and(alive, isNotNull(user.blockedAt))),
  );
  const activeSince = (days: number) =>
    scalar(
      db
        .select({ n: sql<number>`count(*)` })
        .from(user)
        .where(and(alive, gte(user.lastActiveAt, new Date(now - days * dayMs)))),
    );

  const lists = scalar(
    db
      .select({ n: sql<number>`count(*)` })
      .from(list)
      .where(isNull(list.deletedAt)),
  );
  const tasksIn = (completed: boolean) =>
    scalar(
      db
        .select({ n: sql<number>`count(*)` })
        .from(task)
        .innerJoin(list, eq(list.id, task.listId))
        .where(
          and(
            isNull(task.deletedAt),
            isNull(list.deletedAt),
            completed ? isNotNull(task.completedAt) : isNull(task.completedAt),
          ),
        ),
    );

  // Completed tasks of the last 9 days cover 7 local dates in any zone.
  const dates = lastSevenDates(now, timeZone);
  const perDay = new Map(dates.map((date) => [date, 0]));
  for (const row of db
    .select({ completedAt: task.completedAt })
    .from(task)
    .where(gt(task.completedAt, now - 9 * dayMs))
    .all()) {
    const date = localDate(row.completedAt!, timeZone);
    if (perDay.has(date)) perDay.set(date, perDay.get(date)! + 1);
  }

  // Sharing: members of lists that have at least two members.
  const sharedMembers = db
    .select({ listId: membership.listId, userId: membership.userId })
    .from(membership)
    .innerJoin(list, eq(list.id, membership.listId))
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(isNull(membership.deletedAt), isNull(list.deletedAt), alive))
    .all();
  const perList = new Map<string, string[]>();
  for (const row of sharedMembers) {
    perList.set(row.listId, [...(perList.get(row.listId) ?? []), row.userId]);
  }
  const sharing = new Set<string>();
  for (const members of perList.values()) {
    if (members.length >= 2) for (const userId of members) sharing.add(userId);
  }

  const myDay = scalar(
    db
      .select({ n: countDistinct(myDayItem.userId) })
      .from(myDayItem)
      .innerJoin(user, eq(user.id, myDayItem.userId))
      .where(and(alive, gte(myDayItem.addedAt, now - 7 * dayMs))),
  );
  const reminders = scalar(
    db
      .select({ n: countDistinct(reminder.userId) })
      .from(reminder)
      .innerJoin(user, eq(user.id, reminder.userId))
      .where(and(alive, gte(reminder.remindAt, now - 30 * dayMs))),
  );

  const devices = { ios: 0, android: 0, desktop: 0, other: 0 };
  for (const row of db
    .select({ platform: session.platform, n: sql<number>`count(*)` })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .where(
      and(
        isNotNull(session.confirmedAt),
        gt(session.expiresAt, new Date(now)),
        alive,
        isNull(user.blockedAt),
      ),
    )
    .groupBy(session.platform)
    .all()) {
    devices[row.platform ?? "other"] += row.n;
  }

  return {
    users: { total: usersTotal, active: usersTotal - usersBlocked, blocked: usersBlocked },
    activeUsers: { day: activeSince(1), week: activeSince(7), month: activeSince(30) },
    lists,
    openTasks: tasksIn(false),
    completedTasks: tasksIn(true),
    completedPerDay: dates.map((date) => ({ date, count: perDay.get(date) ?? 0 })),
    features: { sharing: sharing.size, myDay, reminders },
    devices,
  };
}

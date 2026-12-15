import {
  maxPullRows,
  pullQuery,
  type ListRow,
  type MembershipRow,
  type MyDayRow,
  type PullResponse,
  type ReminderRow,
  type TaskRow,
} from "@muni/shared";
import {
  and,
  count,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  or,
  type Column,
  type SQL,
} from "drizzle-orm";
import type { Hono } from "hono";
import type { AppEnv } from "../app.js";
import { ownEndedMemberships, peopleFor, visibleListIds } from "../access/membership.js";
import { protectedRoute } from "../access/routes.js";
import type { Db } from "../db/client.js";
import { list, membership, myDayItem, reminder, syncCounter, task, user } from "../db/schema.js";
import {
  toListRow,
  toMembershipRow,
  toMyDayRow,
  toReminderRow,
  toTaskRow,
  type Tx,
} from "./rows.js";

/** Tasks completed longer ago than this are not sent to a new device (research R8, FR-026). */
export const deviceCompletedWindowMs = 30 * 24 * 60 * 60 * 1000;

type Entry =
  | { kind: "list"; version: number; row: ListRow }
  | { kind: "membership"; version: number; row: MembershipRow }
  | { kind: "task"; version: number; row: TaskRow }
  | { kind: "myDay"; version: number; row: MyDayRow }
  | { kind: "reminder"; version: number; row: ReminderRow };

/**
 * Reminders settled longer ago than this are not sent to a new device (feature 6 data-model.md
 * "The pull: reminders").
 */
export const deviceSettledReminderWindowMs = 30 * 24 * 60 * 60 * 1000;

const dayMs = 24 * 60 * 60 * 1000;

/**
 * The oldest My Day date a first pull sends: the server's UTC date minus two days, so the device's
 * yesterday is included in every time zone (feature 5 data-model.md "The pull: myDay").
 */
export function firstPullMyDayFrom(now: number): string {
  return new Date(now - 2 * dayMs).toISOString().slice(0, 10);
}

/**
 * Reads the rows changed after `since` in the user's lists (contracts/sync-api.md "GET
 * /api/sync/pull"). Rows that one change wrote share a version, and a page never splits them, so a
 * page may hold a few more than 500 rows.
 */
export function readPull(db: Db, userId: string, since: number, now = Date.now()): PullResponse {
  return db.transaction((tx) => {
    const counter = tx.select().from(syncCounter).where(eq(syncCounter.id, 1)).get()?.value ?? 0;
    const listIds = visibleListIds(tx, userId);
    const settings = {
      confirmDelete:
        tx.select({ value: user.confirmDelete }).from(user).where(eq(user.id, userId)).get()
          ?.value ?? true,
    };
    // Always complete, like completedCounts (feature 4 research R9).
    const people = peopleFor(tx, userId);
    const first = since === 0;
    // The user's own memberships that ended after `since`: the device learns of a removal from
    // them, and of nothing else about those lists (feature 4 research R6). A new device needs none.
    const ownEnded = first ? [] : ownEndedMemberships(tx, userId, since);
    // The user's own My Day rows, and never another user's (feature 5 research R3). A new device
    // needs only the entries that are not deleted and recent enough to be today or yesterday.
    const myDayWhere = (extra?: SQL): SQL | undefined =>
      and(
        eq(myDayItem.userId, userId),
        first ? isNull(myDayItem.deletedAt) : undefined,
        first ? gte(myDayItem.date, firstPullMyDayFrom(now)) : undefined,
        extra,
      );
    const hasMyDay =
      tx
        .select({ taskId: myDayItem.taskId })
        .from(myDayItem)
        .where(myDayWhere(gt(myDayItem.version, since)))
        .limit(1)
        .get() !== undefined;
    // The user's own reminders, and never another user's (feature 6 research R3). A new device
    // needs those that are not deleted, and either wait or were settled in the last 30 days.
    const reminderWhere = (extra?: SQL): SQL | undefined =>
      and(
        eq(reminder.userId, userId),
        first ? isNull(reminder.deletedAt) : undefined,
        first
          ? or(
              isNull(reminder.outcome),
              gte(reminder.outcomeAt, now - deviceSettledReminderWindowMs),
            )
          : undefined,
        extra,
      );
    const hasReminders =
      tx
        .select({ taskId: reminder.taskId })
        .from(reminder)
        .where(reminderWhere(gt(reminder.version, since)))
        .limit(1)
        .get() !== undefined;
    if (listIds.length === 0 && ownEnded.length === 0 && !hasMyDay && !hasReminders) {
      return {
        lists: [],
        memberships: [],
        tasks: [],
        myDay: [],
        reminders: [],
        completedCounts: {},
        settings,
        people,
        version: Math.max(counter, since),
        hasMore: false,
      };
    }

    // A new device needs neither deleted rows nor tasks completed more than 30 days ago.
    const listWhere = (extra?: SQL): SQL | undefined =>
      and(inArray(list.id, listIds), first ? isNull(list.deletedAt) : undefined, extra);
    const liveListIds = first
      ? tx
          .select({ id: list.id })
          .from(list)
          .where(listWhere())
          .all()
          .map((row) => row.id)
      : listIds;
    const taskWhere = (extra?: SQL): SQL | undefined =>
      and(
        inArray(task.listId, liveListIds),
        first ? isNull(task.deletedAt) : undefined,
        first
          ? or(isNull(task.completedAt), gte(task.completedAt, now - deviceCompletedWindowMs))
          : undefined,
        extra,
      );
    const membershipWhere = (extra?: SQL): SQL | undefined =>
      and(
        inArray(membership.listId, liveListIds),
        first ? isNull(membership.deletedAt) : undefined,
        extra,
      );

    const read = (
      extra: (version: Column) => SQL,
      keep: (version: number) => boolean,
      limit?: number,
    ): Entry[] => {
      const ended = ownEnded
        .filter((r) => keep(r.version))
        .map((r): Entry => ({ kind: "membership", version: r.version, row: toMembershipRow(r) }));
      const myDay = tx
        .select()
        .from(myDayItem)
        .where(myDayWhere(extra(myDayItem.version)))
        .orderBy(myDayItem.version)
        .limit(limit ?? -1)
        .all()
        .map((r): Entry => ({ kind: "myDay", version: r.version, row: toMyDayRow(r) }));
      const reminders = tx
        .select()
        .from(reminder)
        .where(reminderWhere(extra(reminder.version)))
        .orderBy(reminder.version)
        .limit(limit ?? -1)
        .all()
        .map((r): Entry => ({ kind: "reminder", version: r.version, row: toReminderRow(r) }));
      if (listIds.length === 0) {
        return [...ended, ...myDay, ...reminders].sort((a, b) => a.version - b.version);
      }
      const lists = tx
        .select()
        .from(list)
        .where(listWhere(extra(list.version)))
        .orderBy(list.version)
        .limit(limit ?? -1)
        .all()
        .map((r): Entry => ({ kind: "list", version: r.version, row: toListRow(r) }));
      const memberships =
        liveListIds.length === 0
          ? []
          : tx
              .select()
              .from(membership)
              .where(membershipWhere(extra(membership.version)))
              .orderBy(membership.version)
              .limit(limit ?? -1)
              .all()
              .map((r): Entry => ({
                kind: "membership",
                version: r.version,
                row: toMembershipRow(r),
              }));
      const tasks =
        liveListIds.length === 0
          ? []
          : tx
              .select()
              .from(task)
              .where(taskWhere(extra(task.version)))
              .orderBy(task.version)
              .limit(limit ?? -1)
              .all()
              .map((r): Entry => ({ kind: "task", version: r.version, row: toTaskRow(r) }));
      return [...lists, ...memberships, ...ended, ...tasks, ...myDay, ...reminders].sort(
        (a, b) => a.version - b.version,
      );
    };

    let entries = read(
      (version) => gt(version, since),
      (version) => version > since,
      maxPullRows + 1,
    );
    let hasMore = false;
    let version = Math.max(counter, since);
    if (entries.length > maxPullRows) {
      hasMore = true;
      const last = entries[maxPullRows - 1]!.version;
      entries = entries.filter((entry) => entry.version < last);
      entries.push(
        ...read(
          (v) => eq(v, last),
          (v) => v === last,
        ),
      );
      version = last;
    }

    // Lists the user joined after `since`: their rows are older than the membership, so they are
    // sent whole, as on a first pull (feature 4 data-model.md `membership.joined_version`).
    if (!first) entries = withJoinedLists(tx, userId, since, listIds, now, entries);

    const completedCounts: Record<string, number> = {};
    for (const id of listIds) completedCounts[id] = 0;
    for (const row of tx
      .select({ listId: task.listId, completed: count() })
      .from(task)
      .where(
        and(inArray(task.listId, listIds), isNotNull(task.completedAt), isNull(task.deletedAt)),
      )
      .groupBy(task.listId)
      .all()) {
      completedCounts[row.listId] = row.completed;
    }

    return {
      lists: entries.flatMap((e) => (e.kind === "list" ? [e.row] : [])),
      memberships: entries.flatMap((e) => (e.kind === "membership" ? [e.row] : [])),
      tasks: entries.flatMap((e) => (e.kind === "task" ? [e.row] : [])),
      myDay: entries.flatMap((e) => (e.kind === "myDay" ? [e.row] : [])),
      reminders: entries.flatMap((e) => (e.kind === "reminder" ? [e.row] : [])),
      completedCounts,
      settings,
      people,
      version,
      hasMore,
    };
  });
}

/** The key that tells two entries apart: the same row is sent once. */
const entryKey = (entry: Entry): string =>
  entry.kind === "list"
    ? `list:${entry.row.id}`
    : entry.kind === "task"
      ? `task:${entry.row.id}`
      : entry.kind === "myDay"
        ? `myDay:${entry.row.taskId}`
        : entry.kind === "reminder"
          ? `reminder:${entry.row.taskId}`
          : `membership:${entry.row.listId}:${entry.row.userId}`;

/**
 * Adds the whole of each list the user joined after `since`, or joined again: the list, its active
 * memberships, and its tasks that are not deleted, without those completed more than 30 days ago.
 * A page that holds the join sends them, also when it is split.
 */
function withJoinedLists(
  tx: Tx,
  userId: string,
  since: number,
  listIds: string[],
  now: number,
  entries: Entry[],
): Entry[] {
  if (listIds.length === 0) return entries;
  const joined = tx
    .select({ listId: membership.listId })
    .from(membership)
    .innerJoin(list, eq(list.id, membership.listId))
    .where(
      and(
        eq(membership.userId, userId),
        isNull(membership.deletedAt),
        gt(membership.joinedVersion, since),
        inArray(membership.listId, listIds),
        isNull(list.deletedAt),
      ),
    )
    .all()
    .map((row) => row.listId);
  if (joined.length === 0) return entries;
  const whole: Entry[] = [
    ...tx
      .select()
      .from(list)
      .where(inArray(list.id, joined))
      .all()
      .map((r): Entry => ({ kind: "list", version: r.version, row: toListRow(r) })),
    ...tx
      .select()
      .from(membership)
      .where(and(inArray(membership.listId, joined), isNull(membership.deletedAt)))
      .all()
      .map((r): Entry => ({ kind: "membership", version: r.version, row: toMembershipRow(r) })),
    ...tx
      .select()
      .from(task)
      .where(
        and(
          inArray(task.listId, joined),
          isNull(task.deletedAt),
          or(isNull(task.completedAt), gte(task.completedAt, now - deviceCompletedWindowMs)),
        ),
      )
      .all()
      .map((r): Entry => ({ kind: "task", version: r.version, row: toTaskRow(r) })),
  ];
  const seen = new Set(entries.map(entryKey));
  return [...whole.filter((entry) => !seen.has(entryKey(entry))), ...entries];
}

/** `GET /api/sync/pull?since=<version>` (signedIn). */
export function registerPull(app: Hono<AppEnv>, deps: { db?: Db }): void {
  protectedRoute(app, {
    method: "get",
    path: "/api/sync/pull",
    access: "signedIn",
    handler: (c) => {
      const actor = c.get("actor");
      if (!actor || !deps.db) return c.json({ error: "not_signed_in" }, 401);
      const query = pullQuery.safeParse({ since: c.req.query("since") ?? undefined });
      if (!query.success) {
        return c.json({ error: "invalid", issues: [{ path: "since", code: "invalid" }] }, 400);
      }
      const page = readPull(deps.db, actor.userId, query.data.since);
      c.get("log").info(
        {
          lists: page.lists.length,
          memberships: page.memberships.length,
          tasks: page.tasks.length,
          myDay: page.myDay.length,
          reminders: page.reminders.length,
          hasMore: page.hasMore,
        },
        "sync pull",
      );
      return c.json(page);
    },
  });
}

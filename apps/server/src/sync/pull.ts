import {
  maxPullRows,
  pullQuery,
  type ListRow,
  type MembershipRow,
  type PullResponse,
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
import { visibleListIds } from "../access/membership.js";
import { protectedRoute } from "../access/routes.js";
import type { Db } from "../db/client.js";
import { list, membership, syncCounter, task, user } from "../db/schema.js";
import { toListRow, toMembershipRow, toTaskRow } from "./rows.js";

/** Tasks completed longer ago than this are not sent to a new device (research R8, FR-026). */
export const deviceCompletedWindowMs = 30 * 24 * 60 * 60 * 1000;

type Entry =
  | { kind: "list"; version: number; row: ListRow }
  | { kind: "membership"; version: number; row: MembershipRow }
  | { kind: "task"; version: number; row: TaskRow };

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
    if (listIds.length === 0) {
      return {
        lists: [],
        memberships: [],
        tasks: [],
        completedCounts: {},
        settings,
        version: Math.max(counter, since),
        hasMore: false,
      };
    }

    const first = since === 0;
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
      and(inArray(membership.listId, liveListIds), extra);

    const read = (extra: (version: Column) => SQL, limit?: number): Entry[] => {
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
      return [...lists, ...memberships, ...tasks].sort((a, b) => a.version - b.version);
    };

    let entries = read((version) => gt(version, since), maxPullRows + 1);
    let hasMore = false;
    let version = Math.max(counter, since);
    if (entries.length > maxPullRows) {
      hasMore = true;
      const last = entries[maxPullRows - 1]!.version;
      entries = entries.filter((entry) => entry.version < last);
      entries.push(...read((v) => eq(v, last)));
      version = last;
    }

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
      completedCounts,
      settings,
      version,
      hasMore,
    };
  });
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
          hasMore: page.hasMore,
        },
        "sync pull",
      );
      return c.json(page);
    },
  });
}

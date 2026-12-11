import {
  completedQuery,
  decodeCompletedCursor,
  encodeCompletedCursor,
  type CompletedPage,
} from "@muni/shared";
import { and, desc, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import type { Hono } from "hono";
import type { AppEnv } from "../app.js";
import { membershipLookup } from "../access/membership.js";
import { protectedRoute } from "../access/routes.js";
import type { Db } from "../db/client.js";
import { task } from "../db/schema.js";
import { deviceCompletedWindowMs } from "../sync/pull.js";
import { toTaskRow } from "../sync/rows.js";

/**
 * `GET /api/lists/:listId/completed` (contracts/sync-api.md, research R8): older completed tasks,
 * newest first, for the "Completed" section online. Declared with `list.view`, so a non-member and
 * a list that does not exist both get `403`, and list IDs cannot be probed.
 */
export function registerCompleted(app: Hono<AppEnv>, deps: { db?: Db }): void {
  const { db } = deps;
  protectedRoute(app, {
    method: "get",
    path: "/api/lists/:listId/completed",
    access: { list: "list.view", listId: (c) => c.req.param("listId") ?? "" },
    membership: db ? membershipLookup(db) : () => null,
    handler: (c) => {
      if (!db) return c.json({ error: "forbidden" }, 403);
      const listId = c.req.param("listId") ?? "";
      const query = completedQuery.safeParse({
        before: c.req.query("before") ?? undefined,
        limit: c.req.query("limit") ?? undefined,
      });
      if (!query.success) {
        return c.json({ error: "invalid", issues: [{ path: "", code: "invalid" }] }, 400);
      }
      const { before, limit } = query.data;
      let after;
      if (before !== undefined) {
        const cursor = decodeCompletedCursor(before);
        if (!cursor) {
          return c.json({ error: "invalid", issues: [{ path: "before", code: "invalid" }] }, 400);
        }
        after = or(
          lt(task.completedAt, cursor.completedAt),
          and(eq(task.completedAt, cursor.completedAt), lt(task.id, cursor.id)),
        );
      } else {
        after = lt(task.completedAt, Date.now() - deviceCompletedWindowMs);
      }
      const rows = db
        .select()
        .from(task)
        .where(
          and(eq(task.listId, listId), isNotNull(task.completedAt), isNull(task.deletedAt), after),
        )
        .orderBy(desc(task.completedAt), desc(task.id))
        .limit(limit + 1)
        .all();
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      const body: CompletedPage = { tasks: page.map(toTaskRow) };
      if (rows.length > limit && last) {
        body.next = encodeCompletedCursor(last.completedAt!, last.id);
      }
      c.get("log").info({ tasks: page.length, more: body.next !== undefined }, "completed page");
      return c.json(body);
    },
  });
}

import {
  maxPushBytes,
  pushRequest,
  type ChangeOutcome,
  type PushResponse,
  type PushResult,
} from "@muni/shared";
import type { Hono } from "hono";
import type { AppEnv } from "../app.js";
import { protectedRoute } from "../access/routes.js";
import type { Db } from "../db/client.js";
import { WriteNotAllowedError, type WriteGate } from "../db/write-gate.js";
import { eq } from "drizzle-orm";
import { task } from "../db/schema.js";
import type { LiveHub } from "../live/hub.js";
import { currentVersion } from "../sharing/versions.js";
import { findOutcome, recordOutcome } from "./applied-changes.js";
import { applyChange, currentRowFor, isMyDayChange } from "./apply.js";

/**
 * `POST /api/sync/push` (signedIn, contracts/sync-api.md): applies the device's waiting changes in
 * order, one transaction each, and answers with one result per change. A change already answered
 * gets its stored outcome back (FR-030). Each change is checked by the access layer on its own
 * (research R6), and the batch goes on after a rejection.
 */
export function registerPush(
  app: Hono<AppEnv>,
  deps: { db?: Db; gate?: WriteGate; hub?: LiveHub | null },
): void {
  protectedRoute(app, {
    method: "post",
    path: "/api/sync/push",
    access: "signedIn",
    handler: async (c) => {
      const actor = c.get("actor");
      const { db, gate } = deps;
      if (!actor || !db || !gate) return c.json({ error: "not_signed_in" }, 401);

      const length = Number(c.req.header("content-length") ?? 0);
      if (length > maxPushBytes) return c.json({ error: "too_large" }, 413);
      const raw = await c.req.text();
      if (Buffer.byteLength(raw) > maxPushBytes) return c.json({ error: "too_large" }, 413);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        return c.json({ error: "invalid", issues: [{ path: "", code: "invalid_json" }] }, 400);
      }
      const parsed = pushRequest.safeParse(body);
      if (!parsed.success) {
        const issues = parsed.error.issues.map((issue) => ({
          path: issue.path.map(String).join("."),
          code: issue.code,
        }));
        return c.json({ error: "invalid", issues }, 400);
      }
      if (!gate.isOpen()) throw new WriteNotAllowedError();

      const results: PushResult[] = [];
      const counts: Record<string, number> = {};
      let repeated = 0;
      // The lists the applied changes touched, for the live hub (contracts/live-updates.md).
      const touched = new Set<string>();
      // A My Day change goes to the user's own streams only, never to a list (feature 5 MD-06).
      let ownChanged = false;
      for (const change of parsed.data.changes) {
        let outcome: ChangeOutcome;
        const stored = findOutcome(db, actor.userId, change.id);
        if (stored) {
          repeated++;
          const current =
            stored.outcome === "rejected" ? currentRowFor(db, actor, change) : undefined;
          outcome = current && stored.outcome === "rejected" ? { ...stored, current } : stored;
        } else {
          const now = Date.now();
          outcome = gate.run(() =>
            db.transaction((tx) => {
              const result = applyChange(tx, actor, change, now);
              recordOutcome(tx, actor.userId, change.id, result, now);
              if (result.outcome === "applied" && isMyDayChange(change)) {
                ownChanged = true;
              } else if (result.outcome === "applied") {
                const listId =
                  "listId" in change
                    ? change.listId
                    : "taskId" in change
                      ? tx
                          .select({ listId: task.listId })
                          .from(task)
                          .where(eq(task.id, change.taskId))
                          .get()?.listId
                      : undefined;
                if (listId) touched.add(listId);
              }
              return result;
            }),
          );
        }
        results.push({ id: change.id, ...outcome });
        const key =
          outcome.outcome === "applied"
            ? `${change.type}:applied`
            : `${change.type}:${outcome.reason}`;
        counts[key] = (counts[key] ?? 0) + 1;
      }

      if (touched.size > 0 || ownChanged) {
        const version = currentVersion(db);
        if (touched.size > 0) deps.hub?.notify({ version, listIds: [...touched] });
        if (ownChanged) deps.hub?.notifyUser(actor.userId, version);
      }

      // Change types, outcomes and counts only: never names, titles or IDs of content (FR-041).
      c.get("log").info(
        { changes: parsed.data.changes.length, repeated, outcomes: counts },
        "sync push",
      );
      return c.json({ results } satisfies PushResponse);
    },
  });
}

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
import { and, eq, isNull, ne } from "drizzle-orm";
import { list, membership, task } from "../db/schema.js";
import type { LiveHub } from "../live/hub.js";
import type { Logger } from "../logger.js";
import { sendListDeleted } from "../push/list-notices.js";
import type { PushSender } from "../push/send.js";
import { currentVersion } from "../sharing/versions.js";
import { findOutcome, recordOutcome } from "./applied-changes.js";
import { applyChange, currentRowFor, isPersonalChange } from "./apply.js";
import type { Tx } from "./rows.js";

/**
 * `POST /api/sync/push` (signedIn, contracts/sync-api.md): applies the device's waiting changes in
 * order, one transaction each, and answers with one result per change. A change already answered
 * gets its stored outcome back (FR-030). Each change is checked by the access layer on its own
 * (research R6), and the batch goes on after a rejection.
 */
export function registerPush(
  app: Hono<AppEnv>,
  deps: {
    db?: Db;
    gate?: WriteGate;
    hub?: LiveHub | null;
    /** For the notification to the members of a deleted list (feature 6 FR-021). */
    push?: PushSender;
    logger?: Logger;
  },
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
      // A My Day or reminder change goes to the user's own streams only, never to a list (feature
      // 5 MD-06, feature 6 FR-012).
      let ownChanged = false;
      // The lists deleted by this push, with their other members, to tell after the loop.
      const deletedLists: { id: string; name: string; members: string[] }[] = [];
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
              if (result.outcome === "applied" && change.type === "list.delete") {
                deletedLists.push(listToTell(tx, change.listId, actor.userId));
              }
              if (result.outcome === "applied" && isPersonalChange(change)) {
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

      // After the commits, and without waiting for the push services (feature 6 R15).
      if (deps.push && deps.logger) {
        for (const deleted of deletedLists) {
          void sendListDeleted(
            { db, gate, push: deps.push, logger: deps.logger },
            deleted.members,
            { id: deleted.id, name: deleted.name },
          );
        }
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

/**
 * A deleted list's name and its other active members, read in the transaction that deleted it:
 * they get a notification, and the owner who deleted it does not (feature 6 FR-021).
 */
function listToTell(
  tx: Pick<Tx, "select">,
  listId: string,
  ownerId: string,
): { id: string; name: string; members: string[] } {
  const name = tx.select({ name: list.name }).from(list).where(eq(list.id, listId)).get()?.name;
  const members = tx
    .select({ userId: membership.userId })
    .from(membership)
    .where(
      and(
        eq(membership.listId, listId),
        isNull(membership.deletedAt),
        ne(membership.userId, ownerId),
      ),
    )
    .all()
    .map((row) => row.userId);
  return { id: listId, name: name ?? "", members };
}

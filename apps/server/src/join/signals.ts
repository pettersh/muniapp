import {
  activeWindowMs,
  assessJoinRequest,
  type CostReading,
  type HealthWarning,
  type JoinRequestItem,
  type JoinSignals,
} from "@muni/shared";
import { and, asc, count, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { invitation, joinRequest, user, type JoinRequestRow } from "../db/schema.js";
import type { Tx } from "../sync/rows.js";
import { listStillThere } from "./requests.js";
import { liveUserCount, type Settings } from "./settings.js";
import { unbackedOpenCount } from "./state.js";

/**
 * The decision support of each open request (feature 7b research R10), counted when the requests
 * are read, with a few grouped queries and nothing stored. The verdict comes from the one shared
 * function `assessJoinRequest`, so the app never judges on its own. The answer holds no list name
 * (FR-011, AD-05): only the backer's display name and counts.
 */

interface BackerRecord {
  id: string;
  name: string;
  since: number;
  blocked: boolean;
  deleted: boolean;
}

/** The open requests that have not run out, oldest first. */
export function openRequests(db: Pick<Tx, "select">, now: number): JoinRequestRow[] {
  return db
    .select()
    .from(joinRequest)
    .where(and(eq(joinRequest.status, "open"), gt(joinRequest.expiresAt, now)))
    .orderBy(asc(joinRequest.createdAt), asc(joinRequest.id))
    .all();
}

/** How many open requests have not run out: the badge on the admin link (FR-010). */
export function openRequestCount(db: Pick<Tx, "select">, now: number): number {
  return (
    db
      .select({ n: count() })
      .from(joinRequest)
      .where(and(eq(joinRequest.status, "open"), gt(joinRequest.expiresAt, now)))
      .get()?.n ?? 0
  );
}

/** Live users seen in the last 30 days (feature 7's "active"). */
function activeUserCount(db: Pick<Tx, "select">, now: number): number {
  return (
    db
      .select({ n: count() })
      .from(user)
      .where(and(isNull(user.deletedAt), gt(user.lastActiveAt, new Date(now - activeWindowMs))))
      .get()?.n ?? 0
  );
}

/** What each backer has brought in: users whose `invited_by` is the backer. */
function broughtInBy(db: Pick<Tx, "select">, backerIds: string[], now: number) {
  const result = new Map<string, { broughtIn: number; active: number; blocked: number }>();
  if (backerIds.length === 0) return result;
  const cutoff = now - activeWindowMs;
  const rows = db
    .select({
      backer: user.invitedBy,
      broughtIn: count(),
      blocked: sql<number>`sum(case when ${user.blockedAt} is not null then 1 else 0 end)`,
      active: sql<number>`sum(case when ${user.blockedAt} is null and ${user.lastActiveAt} > ${cutoff} then 1 else 0 end)`,
    })
    .from(user)
    .where(
      and(isNull(user.deletedAt), isNotNull(user.invitedBy), inArray(user.invitedBy, backerIds)),
    )
    .groupBy(user.invitedBy)
    .all();
  for (const row of rows) {
    if (row.backer) {
      result.set(row.backer, {
        broughtIn: row.broughtIn,
        active: row.active ?? 0,
        blocked: row.blocked ?? 0,
      });
    }
  }
  return result;
}

/**
 * The open requests with their signals and verdicts, oldest first, and the number of open requests
 * without a backer (`GET /api/admin/requests`).
 */
export function readOpenRequests(
  db: Pick<Tx, "select">,
  settings: Settings,
  now: number,
  /** The health figures, read once for the whole answer (feature 8 research R14). */
  figures: { warnings: readonly HealthWarning[]; cost: CostReading },
): { requests: JoinRequestItem[]; unbackedOpen: number } {
  const rows = openRequests(db, now);
  const users = liveUserCount(db);
  const active = activeUserCount(db, now);

  const invitations = new Map(
    rows.length === 0
      ? []
      : db
          .select({ id: invitation.id, backerId: invitation.createdBy, listId: invitation.listId })
          .from(invitation)
          .where(
            inArray(
              invitation.id,
              rows.flatMap((row) => (row.invitationId ? [row.invitationId] : [])),
            ),
          )
          .all()
          .map((row) => [row.id, row] as const),
  );
  const backerIds = [...new Set([...invitations.values()].map((row) => row.backerId))];
  const backers = new Map<string, BackerRecord>(
    backerIds.length === 0
      ? []
      : db
          .select({
            id: user.id,
            name: user.name,
            createdAt: user.createdAt,
            blockedAt: user.blockedAt,
            deletedAt: user.deletedAt,
          })
          .from(user)
          .where(inArray(user.id, backerIds))
          .all()
          .map((row) => [
            row.id,
            {
              id: row.id,
              name: row.name,
              since: row.createdAt.getTime(),
              blocked: row.blockedAt !== null,
              deleted: row.deletedAt !== null,
            },
          ]),
  );
  const brought = broughtInBy(db, backerIds, now);

  const items = rows.map((row): JoinRequestItem => {
    const backing = row.invitationId ? invitations.get(row.invitationId) : undefined;
    const backer = backing ? backers.get(backing.backerId) : undefined;
    const record = backing ? brought.get(backing.backerId) : undefined;
    const signals: JoinSignals = {
      users,
      limit: settings.userLimit,
      ifAllApproved: users + rows.length,
      active,
      backer:
        backing && backer
          ? {
              since: backer.since,
              broughtIn: record?.broughtIn ?? 0,
              broughtInActive: record?.active ?? 0,
              broughtInBlocked: record?.blocked ?? 0,
              blocked: backer.blocked,
            }
          : null,
      listGone: backing ? !listStillThere(db, backing) : false,
      // The cost has its own warnings, so the health ones leave them out.
      health: {
        warnings: figures.warnings.filter(
          (warning) => warning !== "cost_near_budget" && warning !== "cost_over_budget",
        ),
      },
      cost: figures.cost,
    };
    return {
      id: row.id,
      name: row.name ?? "",
      email: row.email ?? "",
      message: row.message,
      requestedAt: row.createdAt,
      expiresAt: row.expiresAt,
      via: backing
        ? { kind: "list", backerName: backer && !backer.deleted ? backer.name : null }
        : { kind: "none" },
      signals,
      assessment: assessJoinRequest(signals),
    };
  });
  return { requests: items, unbackedOpen: unbackedOpenCount(db, now) };
}

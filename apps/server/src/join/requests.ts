import { randomUUID } from "node:crypto";
import { joinRequestLifetimeMs, type JoinState } from "@muni/shared";
import { and, eq, gt, isNull } from "drizzle-orm";
import { joinProvider } from "../access/join-pass.js";
import type { AccessRules } from "../auth/access-rules.js";
import type { Db } from "../db/client.js";
import { invitation, joinRequest, list, type JoinRequestStatus } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import { activeRole } from "../sharing/members.js";
import { VersionedWrites } from "../sharing/versions.js";
import type { Tx } from "../sync/rows.js";
import { createAccountFor } from "./accounts.js";
import { overLimit, readSettings } from "./settings.js";
import { joinStateFor, openRequestOf, type PassHolder } from "./state.js";

/**
 * Requests to join (feature 7b research R5 to R8, contracts/join-api.md and admin-api.md). Every
 * change runs in one transaction through the write gate. A request leaves `open` by one
 * conditional update, so of two decisions the first wins. Its personal data is cleared in the same
 * transaction (FR-016). Nothing here logs a name, an address, a message or a fingerprint.
 */

/**
 * Moves a request out of `open`, and clears its name, address, sign-in identity and message. The
 * fingerprint is kept for `declined` and `expired`, for the 30-day wait (FR-015, FR-016). Decisions
 * and withdrawals also need the request not to have run out; expiry does not. False when the
 * request had already left `open`.
 */
export function closeRequest(
  tx: Pick<Tx, "update">,
  id: string,
  status: Exclude<JoinRequestStatus, "open">,
  by: string | null,
  now: number,
  userId: string | null = null,
): boolean {
  const keepFingerprint = status === "declined" || status === "expired";
  const condition =
    status === "expired"
      ? and(eq(joinRequest.id, id), eq(joinRequest.status, "open"))
      : and(eq(joinRequest.id, id), eq(joinRequest.status, "open"), gt(joinRequest.expiresAt, now));
  return (
    tx
      .update(joinRequest)
      .set({
        status,
        decidedAt: now,
        decidedBy: by,
        userId,
        name: null,
        email: null,
        provider: null,
        externalId: null,
        message: null,
        ...(keepFingerprint ? {} : { identityFingerprint: null }),
      })
      .where(condition)
      .run().changes === 1
  );
}

/** Frees the list invitation a withdrawn request held, so the link works again until it runs out. */
function freeInvitation(tx: Pick<Tx, "update">, invitationId: string | null): void {
  if (invitationId === null) return;
  tx.update(invitation)
    .set({ usedAt: null })
    .where(
      and(eq(invitation.id, invitationId), isNull(invitation.usedBy), isNull(invitation.revokedAt)),
    )
    .run();
}

export type CreateResult =
  | { kind: "created"; id: string; backed: boolean; state: JoinState }
  | { kind: "not_allowed"; state: JoinState };

/**
 * `POST /api/join/request`: in `ask`, makes an open request; in any other state, changes nothing
 * (contracts/join-api.md). A backed request takes the list invitation with a conditional update of
 * `used_at`, so one link brings in one person (research R6). Requests without a backer are counted
 * again inside the transaction, so two people cannot both take the tenth place.
 */
export function createRequest(
  db: Db,
  gate: WriteGate,
  holder: PassHolder,
  rules: AccessRules,
  message: string | null,
  now: number,
): CreateResult {
  return gate.run(() =>
    db.transaction((tx): CreateResult => {
      const settings = readSettings(tx);
      const state = joinStateFor(tx, holder, settings, rules, now);
      if (state.state !== "ask") return { kind: "not_allowed", state };
      const { pass, fingerprint } = holder;
      const backed = state.via.kind === "list";
      if (backed) {
        const taken = tx
          .update(invitation)
          .set({ usedAt: now, usedBy: null })
          .where(
            and(
              eq(invitation.id, pass.i!),
              isNull(invitation.usedAt),
              isNull(invitation.revokedAt),
              isNull(invitation.claimedBy),
              gt(invitation.expiresAt, now),
            ),
          )
          .run();
        if (taken.changes === 0) {
          return { kind: "not_allowed", state: joinStateFor(tx, holder, settings, rules, now) };
        }
      }
      const id = randomUUID();
      tx.insert(joinRequest)
        .values({
          id,
          status: "open",
          name: pass.n,
          email: pass.e,
          provider: joinProvider,
          externalId: pass.s,
          identityFingerprint: fingerprint,
          message,
          invitationId: backed ? pass.i : null,
          createdAt: now,
          expiresAt: now + joinRequestLifetimeMs,
        })
        .run();
      return {
        kind: "created",
        id,
        backed,
        state: joinStateFor(tx, holder, settings, rules, now),
      };
    }),
  );
}

export type WithdrawResult =
  { kind: "withdrawn"; state: JoinState } | { kind: "not_allowed"; state: JoinState };

/**
 * `DELETE /api/join/request`: withdraws the person's own open request, found by the pass's
 * fingerprint, never by an ID from the client (contracts/access-layer.md). A backed request's link
 * works again.
 */
export function withdrawRequest(
  db: Db,
  gate: WriteGate,
  holder: PassHolder,
  rules: AccessRules,
  now: number,
): WithdrawResult {
  return gate.run(() =>
    db.transaction((tx): WithdrawResult => {
      const settings = readSettings(tx);
      const withdrawn = withdrawOpenRequestByFingerprint(tx, holder.fingerprint, now);
      const state = joinStateFor(tx, holder, settings, rules, now);
      return withdrawn ? { kind: "withdrawn", state } : { kind: "not_allowed", state };
    }),
  );
}

/**
 * Withdraws the open request with this fingerprint, if any, and frees its link. Used when the
 * person withdraws, and when they get an account another way: through the allowlist at sign-in, or
 * an invitation to Muni (spec edge case 3). The caller holds the write gate and the transaction.
 */
export function withdrawOpenRequestByFingerprint(
  tx: Tx,
  fingerprint: string,
  now: number,
): boolean {
  const open = openRequestOf(tx, fingerprint, now);
  if (!open) return false;
  if (!closeRequest(tx, open.id, "withdrawn", null, now)) return false;
  freeInvitation(tx, open.invitationId);
  return true;
}

/** The backer of a backed request, and the list it was for. */
interface Backing {
  backerId: string;
  listId: string;
}

function backingOf(tx: Pick<Tx, "select">, invitationId: string | null): Backing | null {
  if (invitationId === null) return null;
  const row = tx
    .select({ backerId: invitation.createdBy, listId: invitation.listId })
    .from(invitation)
    .where(eq(invitation.id, invitationId))
    .get();
  return row ?? null;
}

/** Whether the list is live and the backer still owns it (research R10 `listGone`). */
export function listStillThere(tx: Pick<Tx, "select">, backing: Backing): boolean {
  const live = tx
    .select({ id: list.id })
    .from(list)
    .where(and(eq(list.id, backing.listId), isNull(list.deletedAt)))
    .get();
  return live !== undefined && activeRole(tx, backing.listId, backing.backerId) === "owner";
}

/** What to tell after a decision commits: the live hub, and the backer. */
export interface DecisionNotice {
  /** The version and list for `hub.notify`, when a membership was written. */
  version: number | null;
  listId: string | null;
  /** The backer to tell, and the list their notification opens, if it is still there. */
  backer: { userId: string; listId: string | null } | null;
}

export type ApproveResult =
  | { kind: "not_found" }
  | { kind: "decided"; status: JoinRequestStatus }
  | { kind: "over_limit"; users: number; limit: number }
  | {
      kind: "approved" | "existing_account";
      joinedList: boolean;
      notice: DecisionNotice;
    };

/** The status a request has now, reading an open one past its time as `expired` (research R8). */
function statusNow(row: { status: JoinRequestStatus; expiresAt: number }, now: number) {
  return row.status === "open" && row.expiresAt <= now ? "expired" : row.status;
}

/**
 * `POST /api/admin/requests/:id/approve` (research R7): creates the account, or finds the one with
 * the address (FR-017), adds the list membership when the list and the backer's ownership are still
 * there, and closes the request. One transaction.
 */
export function approveRequest(
  db: Db,
  gate: WriteGate,
  id: string,
  adminId: string,
  confirmOverLimit: boolean,
  now: number,
): ApproveResult {
  return gate.run(() =>
    db.transaction((tx): ApproveResult => {
      const row = tx.select().from(joinRequest).where(eq(joinRequest.id, id)).get();
      if (!row) return { kind: "not_found" };
      const status = statusNow(row, now);
      if (status !== "open") return { kind: "decided", status };
      if (!confirmOverLimit) {
        const over = overLimit(tx);
        if (over) return { kind: "over_limit", ...over };
      }
      const backing = backingOf(tx, row.invitationId);
      const account = createAccountFor(
        tx,
        {
          name: row.name ?? "",
          email: row.email ?? "",
          subject: row.externalId ?? "",
          registeredVia: "request",
          invitedBy: backing?.backerId ?? null,
        },
        now,
      );
      const writes = new VersionedWrites(tx, now);
      let joinedList = false;
      let openList: string | null = null;
      if (backing && listStillThere(tx, backing)) {
        openList = backing.listId;
        if (activeRole(tx, backing.listId, account.userId) === null) {
          writes.upsertMembership({
            listId: backing.listId,
            userId: account.userId,
            role: "editor",
          });
        }
        joinedList = true;
      }
      if (row.invitationId !== null) {
        tx.update(invitation)
          .set({ usedBy: account.userId })
          .where(eq(invitation.id, row.invitationId))
          .run();
      }
      if (!closeRequest(tx, id, "approved", adminId, now, account.userId)) {
        throw new Error("The request left open during its approval");
      }
      return {
        kind: account.created ? "approved" : "existing_account",
        joinedList,
        notice: {
          version: writes.wrote ? writes.version() : null,
          listId: writes.wrote ? openList : null,
          backer: backing ? { userId: backing.backerId, listId: openList } : null,
        },
      };
    }),
  );
}

export type DeclineResult =
  | { kind: "not_found" }
  | { kind: "decided"; status: JoinRequestStatus }
  | { kind: "declined"; notice: DecisionNotice };

/**
 * `POST /api/admin/requests/:id/decline`: closes the request as declined and keeps only its
 * fingerprint. The list invitation stays used.
 */
export function declineRequest(
  db: Db,
  gate: WriteGate,
  id: string,
  adminId: string,
  now: number,
): DeclineResult {
  return gate.run(() =>
    db.transaction((tx): DeclineResult => {
      const row = tx.select().from(joinRequest).where(eq(joinRequest.id, id)).get();
      if (!row) return { kind: "not_found" };
      const status = statusNow(row, now);
      if (status !== "open") return { kind: "decided", status };
      const backing = backingOf(tx, row.invitationId);
      if (!closeRequest(tx, id, "declined", adminId, now)) {
        const after = tx.select().from(joinRequest).where(eq(joinRequest.id, id)).get();
        return { kind: "decided", status: after ? statusNow(after, now) : "declined" };
      }
      return {
        kind: "declined",
        notice: {
          version: null,
          listId: null,
          backer: backing
            ? {
                userId: backing.backerId,
                listId: listStillThere(tx, backing) ? backing.listId : null,
              }
            : null,
        },
      };
    }),
  );
}

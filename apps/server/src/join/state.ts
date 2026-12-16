import { joinAskAgainAfterMs, unbackedRequestLimit, type JoinState } from "@muni/shared";
import { and, count, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import type { JoinPass } from "../access/join-pass.js";
import { joinProvider } from "../access/join-pass.js";
import type { AccessRules } from "../auth/access-rules.js";
import { account, invitation, joinRequest, list, user, type JoinRequestRow } from "../db/schema.js";
import { findInvitation, usableBy, type FoundInvitation } from "../sharing/invitations.js";
import type { Tx } from "../sync/rows.js";
import { findMuniInvitation } from "./muni-invitations.js";
import type { Settings } from "./settings.js";

/** Who the state is worked out for: the checked pass and its fingerprint. */
export interface PassHolder {
  pass: JoinPass;
  fingerprint: string;
}

/** Whether a live account has this address or this Microsoft subject. */
export function hasAccount(db: Pick<Tx, "select">, pass: JoinPass): boolean {
  const byEmail = db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.email, pass.e), isNull(user.deletedAt)))
    .get();
  if (byEmail) return true;
  const bySubject = db
    .select({ id: user.id })
    .from(account)
    .innerJoin(user, eq(user.id, account.userId))
    .where(
      and(
        eq(account.providerId, joinProvider),
        eq(account.accountId, pass.s),
        isNull(user.deletedAt),
      ),
    )
    .get();
  return bySubject !== undefined;
}

/** The person's open request that has not run out, if any (by fingerprint). */
export function openRequestOf(
  db: Pick<Tx, "select">,
  fingerprint: string,
  now: number,
): JoinRequestRow | undefined {
  return db
    .select()
    .from(joinRequest)
    .where(
      and(
        eq(joinRequest.identityFingerprint, fingerprint),
        eq(joinRequest.status, "open"),
        gt(joinRequest.expiresAt, now),
      ),
    )
    .get();
}

/**
 * The outcome that keeps a person from asking again: a decline or an expiry in the last 30 days
 * (FR-015). An open request past its time counts as expired at once (research R8).
 */
export function recentOutcome(
  db: Pick<Tx, "select">,
  fingerprint: string,
  now: number,
): { state: "declined" | "expired"; canAskAgainAt: number } | null {
  const rows = db
    .select({
      status: joinRequest.status,
      decidedAt: joinRequest.decidedAt,
      expiresAt: joinRequest.expiresAt,
    })
    .from(joinRequest)
    .where(
      and(
        eq(joinRequest.identityFingerprint, fingerprint),
        inArray(joinRequest.status, ["declined", "expired", "open"]),
      ),
    )
    .orderBy(desc(joinRequest.createdAt))
    .all();
  let best: { state: "declined" | "expired"; canAskAgainAt: number } | null = null;
  for (const row of rows) {
    const at =
      row.status === "open" ? (row.expiresAt <= now ? row.expiresAt : null) : row.decidedAt;
    if (at === null) continue;
    const canAskAgainAt = at + joinAskAgainAfterMs;
    if (canAskAgainAt <= now) continue;
    const state = row.status === "declined" ? "declined" : "expired";
    if (!best || canAskAgainAt > best.canAskAgainAt) best = { state, canAskAgainAt };
  }
  return best;
}

/** Open requests without a backer that have not run out (FR-019). */
export function unbackedOpenCount(db: Pick<Tx, "select">, now: number): number {
  return (
    db
      .select({ n: count() })
      .from(joinRequest)
      .where(
        and(
          eq(joinRequest.status, "open"),
          isNull(joinRequest.invitationId),
          gt(joinRequest.expiresAt, now),
        ),
      )
      .get()?.n ?? 0
  );
}

/** A list invitation a person without an account may still ask from: active and unclaimed. */
export function askableInvitation(
  db: Pick<Tx, "select">,
  invitationId: string | null,
  now: number,
): FoundInvitation | undefined {
  if (invitationId === null) return undefined;
  const found = findInvitation(db, { id: invitationId }, now);
  return found && usableBy(found, null) && found.row.claimedBy === null ? found : undefined;
}

/**
 * The state of a person without an account (contracts/join-api.md `GET /api/join`), worked out in
 * the contract's order. The first state that holds is the answer. The administrator's name is only
 * in `welcome`, where the administrator invited the person themselves (FR-003).
 */
export function joinStateFor(
  db: Pick<Tx, "select">,
  holder: PassHolder,
  settings: Settings,
  rules: AccessRules,
  now: number,
): JoinState {
  const { pass, fingerprint } = holder;
  const common = { runBy: settings.runBy, email: pass.e };

  if (hasAccount(db, pass)) return { state: "member", ...common };

  if (pass.m !== null) {
    const found = findMuniInvitation(db, { id: pass.m }, rules, now);
    if (found?.state === "active") {
      return { state: "welcome", ...common, inviterName: found.creatorName, own: pass.o };
    }
  }

  const open = openRequestOf(db, fingerprint, now);
  if (open) {
    return {
      state: "waiting",
      ...common,
      requestedAt: open.createdAt,
      expiresAt: open.expiresAt,
      backed: open.invitationId !== null,
    };
  }

  const outcome = recentOutcome(db, fingerprint, now);
  if (outcome) return { ...outcome, ...common };

  const found = askableInvitation(db, pass.i, now);
  if (found) {
    const names = db
      .select({ inviterName: user.name, listName: list.name })
      .from(invitation)
      .innerJoin(list, eq(list.id, invitation.listId))
      .innerJoin(user, eq(user.id, invitation.createdBy))
      .where(eq(invitation.id, found.row.id))
      .get();
    if (names)
      return { state: "ask", ...common, via: { kind: "list", ...names }, invitationGone: false };
  }

  const invitationGone = pass.i !== null;
  if (!settings.unbackedRequests) {
    return { state: "closed", ...common, reason: "off", invitationGone };
  }
  if (unbackedOpenCount(db, now) >= unbackedRequestLimit) {
    return { state: "closed", ...common, reason: "full", invitationGone };
  }
  return { state: "ask", ...common, via: { kind: "none" }, invitationGone };
}

import { randomUUID } from "node:crypto";
import type { MuniInvitationEntry } from "@muni/shared";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { AccessRules } from "../auth/access-rules.js";
import { muniInvitation, user, type MuniInvitationRow } from "../db/schema.js";
import { hashToken, invitationLifetimeMs, newToken } from "../sharing/invitations.js";
import type { Tx } from "../sync/rows.js";

/**
 * The administrator's invitations to Muni (feature 7b research R11, data-model.md
 * `muni_invitation`). They follow feature 4's rules for list invitations: a token only its hash is
 * kept of, 7 days, used once, revocable. Tokens are never logged.
 */

export type MuniInvitationState = "active" | "used" | "revoked" | "expired" | "unavailable";

export interface FoundMuniInvitation {
  row: MuniInvitationRow;
  state: MuniInvitationState;
  /** The creator's display name, for "«administrator» has invited you to Muni". */
  creatorName: string;
}

/**
 * The invitation a token or ID names, with its state (data-model.md). It is `unavailable` when its
 * creator is no longer the administrator, is blocked or is deleted: only the administrator may let
 * people in (spec edge case "Two administrators").
 */
export function findMuniInvitation(
  db: Pick<Tx, "select">,
  where: { token: string } | { id: string },
  rules: AccessRules,
  now: number,
): FoundMuniInvitation | undefined {
  const condition =
    "token" in where
      ? eq(muniInvitation.tokenHash, hashToken(where.token))
      : eq(muniInvitation.id, where.id);
  const found = db
    .select({
      row: muniInvitation,
      creatorEmail: user.email,
      creatorName: user.name,
      creatorBlockedAt: user.blockedAt,
      creatorDeletedAt: user.deletedAt,
    })
    .from(muniInvitation)
    .leftJoin(user, eq(user.id, muniInvitation.createdBy))
    .where(condition)
    .get();
  if (!found) return undefined;
  const { row } = found;
  const creatorGone =
    found.creatorEmail === null ||
    found.creatorDeletedAt !== null ||
    found.creatorBlockedAt !== null ||
    !rules.isAdmin(found.creatorEmail);
  const state: MuniInvitationState =
    row.revokedAt !== null
      ? "revoked"
      : row.usedAt !== null
        ? "used"
        : row.expiresAt <= now
          ? "expired"
          : creatorGone
            ? "unavailable"
            : "active";
  return { row, state, creatorName: found.creatorName ?? "" };
}

/** Creates an invitation to Muni. The caller holds the write gate. */
export function createMuniInvitation(
  tx: Pick<Tx, "insert">,
  adminId: string,
  now: number,
): { id: string; token: string; expiresAt: number } {
  const { token, hash } = newToken();
  const id = randomUUID();
  const expiresAt = now + invitationLifetimeMs;
  tx.insert(muniInvitation)
    .values({ id, tokenHash: hash, createdBy: adminId, createdAt: now, expiresAt })
    .run();
  return { id, token, expiresAt };
}

/** The invitations to Muni that still work, newest first (FR-028). */
export function listMuniInvitations(db: Pick<Tx, "select">, now: number): MuniInvitationEntry[] {
  return db
    .select({
      id: muniInvitation.id,
      createdAt: muniInvitation.createdAt,
      expiresAt: muniInvitation.expiresAt,
    })
    .from(muniInvitation)
    .where(
      and(
        isNull(muniInvitation.usedAt),
        isNull(muniInvitation.revokedAt),
        gt(muniInvitation.expiresAt, now),
      ),
    )
    .orderBy(desc(muniInvitation.createdAt), desc(muniInvitation.id))
    .all();
}

/**
 * Revokes an invitation to Muni. Revoking twice does nothing more. False when there is no such
 * invitation. The caller holds the write gate.
 */
export function revokeMuniInvitation(tx: Pick<Tx, "select" | "update">, id: string, now: number) {
  const row = tx
    .select({ revokedAt: muniInvitation.revokedAt })
    .from(muniInvitation)
    .where(eq(muniInvitation.id, id))
    .get();
  if (!row) return false;
  if (row.revokedAt === null) {
    tx.update(muniInvitation).set({ revokedAt: now }).where(eq(muniInvitation.id, id)).run();
  }
  return true;
}

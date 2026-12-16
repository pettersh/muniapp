import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  invitationTokenBody,
  type CreateInvitationResponse,
  type InvitationAcceptResponse,
  type InvitationDeclineResponse,
  type InvitationListResponse,
  type InvitationLookupResponse,
} from "@muni/shared";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Context, Hono } from "hono";
import type { AppEnv } from "../app.js";
import { membershipLookup } from "../access/membership.js";
import { protectedRoute } from "../access/routes.js";
import { deleteAccount, hasMemberships } from "../account/delete.js";
import { validateJson } from "../api/validate.js";
import type { Auth } from "../auth/auth.js";
import { clearSessionCookie } from "../auth/session-cookie.js";
import type { Db } from "../db/client.js";
import { invitation, joinRequest, list, user, type InvitationRecord } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import { closeRequest } from "../join/requests.js";
import type { LiveHub } from "../live/hub.js";
import type { Tx } from "../sync/rows.js";
import { activeRole } from "./members.js";
import { VersionedWrites } from "./versions.js";

/** How long a link works (SH-03): 7 days from creation, by the server's clock. */
export const invitationLifetimeMs = 7 * 24 * 60 * 60 * 1000;

/** A new token: 32 random bytes in base64url (43 characters), and its hash (research R4). */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

/** SHA-256 of the token, in hex: the only form the server keeps (data-model.md). */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type InvitationState = "active" | "used" | "revoked" | "expired" | "unavailable";

/**
 * The state of an invitation at `now` (data-model.md "States"). An invitation whose list is
 * deleted, or whose creator is blocked (feature 7 research R6), is unavailable, whatever its own
 * state.
 */
export function invitationState(
  row: Pick<InvitationRecord, "usedAt" | "revokedAt" | "expiresAt">,
  listDeletedAt: number | null,
  now: number,
  creatorBlockedAt: number | null = null,
): InvitationState {
  if (listDeletedAt !== null || creatorBlockedAt !== null) return "unavailable";
  if (row.usedAt !== null) return "used";
  if (row.revokedAt !== null) return "revoked";
  if (row.expiresAt <= now) return "expired";
  return "active";
}

export interface FoundInvitation {
  row: InvitationRecord;
  state: InvitationState;
}

/** The invitation a token names, with its state. Undefined for an unknown token. */
export function findInvitation(
  db: Pick<Tx, "select">,
  where: { token: string } | { id: string },
  now: number,
): FoundInvitation | undefined {
  const condition =
    "token" in where
      ? eq(invitation.tokenHash, hashToken(where.token))
      : eq(invitation.id, where.id);
  const found = db
    .select({
      row: invitation,
      listDeletedAt: list.deletedAt,
      creatorBlockedAt: user.blockedAt,
    })
    .from(invitation)
    .innerJoin(list, eq(list.id, invitation.listId))
    .leftJoin(user, eq(user.id, invitation.createdBy))
    .where(condition)
    .get();
  if (!found) return undefined;
  return {
    row: found.row,
    state: invitationState(
      found.row,
      found.listDeletedAt,
      now,
      found.creatorBlockedAt?.getTime() ?? null,
    ),
  };
}

/**
 * Whether `userId` may use the invitation now: it is active and not claimed by another account
 * (research R5). A null user stands for a person who has no account yet.
 */
export function usableBy(found: FoundInvitation | undefined, userId: string | null): boolean {
  if (!found || found.state !== "active") return false;
  return found.row.claimedBy === null || found.row.claimedBy === userId;
}

export interface InvitationDeps {
  db?: Db;
  gate?: WriteGate;
  hub: LiveHub | null;
  auth: Auth | null;
}

const listIdOf = (c: Context<AppEnv>) => c.req.param("listId") ?? "";

/**
 * The invitation endpoints (feature 4 contracts/http-api.md "Invitations"). The token is returned
 * only when an invitation is created, and is never logged; the logs hold outcomes only.
 */
export function registerInvitations(app: Hono<AppEnv>, deps: InvitationDeps): void {
  const { db, gate, hub, auth } = deps;
  const membership = db ? membershipLookup(db) : () => null;

  protectedRoute(app, {
    method: "post",
    path: "/api/lists/:listId/invitations",
    access: { list: "member.invite", listId: listIdOf },
    membership,
    handler: (c) => {
      if (!db || !gate) return c.json({ error: "forbidden" }, 403);
      const actor = c.get("actor")!;
      const now = Date.now();
      const { token, hash } = newToken();
      const id = randomUUID();
      const expiresAt = now + invitationLifetimeMs;
      gate.run(() =>
        db
          .insert(invitation)
          .values({
            id,
            listId: listIdOf(c),
            tokenHash: hash,
            createdBy: actor.userId,
            createdAt: now,
            expiresAt,
          })
          .run(),
      );
      c.get("log").info({ outcome: "created" }, "invitation");
      return c.json({ id, token, expiresAt } satisfies CreateInvitationResponse, 201);
    },
  });

  protectedRoute(app, {
    method: "get",
    path: "/api/lists/:listId/invitations",
    access: { list: "member.invite", listId: listIdOf },
    membership,
    handler: (c) => {
      if (!db) return c.json({ error: "forbidden" }, 403);
      const now = Date.now();
      const active = db
        .select({
          id: invitation.id,
          createdAt: invitation.createdAt,
          expiresAt: invitation.expiresAt,
        })
        .from(invitation)
        .where(
          and(
            eq(invitation.listId, listIdOf(c)),
            isNull(invitation.usedAt),
            isNull(invitation.revokedAt),
            gt(invitation.expiresAt, now),
          ),
        )
        .all()
        .map((row) => ({ ...row, state: "active" as const }));
      // A used invitation whose request to join is still open is waiting for approval, with the
      // name the person gave at sign-in (feature 7b research R6, FR-007).
      const waiting = db
        .select({
          id: invitation.id,
          createdAt: invitation.createdAt,
          expiresAt: invitation.expiresAt,
          requesterName: joinRequest.name,
        })
        .from(invitation)
        .innerJoin(joinRequest, eq(joinRequest.invitationId, invitation.id))
        .where(
          and(
            eq(invitation.listId, listIdOf(c)),
            isNull(invitation.revokedAt),
            eq(joinRequest.status, "open"),
            gt(joinRequest.expiresAt, now),
          ),
        )
        .all()
        .map(({ requesterName, ...row }) => ({
          ...row,
          state: "waiting" as const,
          ...(requesterName ? { requesterName } : {}),
        }));
      const rows = [...active, ...waiting].sort(
        (a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1),
      );
      return c.json({ invitations: rows } satisfies InvitationListResponse);
    },
  });

  protectedRoute(app, {
    method: "delete",
    path: "/api/lists/:listId/invitations/:invitationId",
    access: { list: "member.invite", listId: listIdOf },
    membership,
    handler: (c) => {
      if (!db || !gate) return c.json({ error: "forbidden" }, 403);
      const invitationId = c.req.param("invitationId") ?? "";
      const row = db
        .select({ listId: invitation.listId, revokedAt: invitation.revokedAt })
        .from(invitation)
        .where(eq(invitation.id, invitationId))
        .get();
      // Only an invitation to the list in the path (contracts/access-layer.md target rules).
      if (!row || row.listId !== listIdOf(c)) return c.json({ error: "not_found" }, 404);
      if (row.revokedAt === null) {
        // Revoking an invitation with an open request withdraws the request in the same
        // transaction, and the link stays revoked (feature 7b FR-007).
        gate.run(() =>
          db.transaction((tx) => {
            const now = Date.now();
            tx.update(invitation)
              .set({ revokedAt: now })
              .where(eq(invitation.id, invitationId))
              .run();
            const open = tx
              .select({ id: joinRequest.id })
              .from(joinRequest)
              .where(
                and(eq(joinRequest.invitationId, invitationId), eq(joinRequest.status, "open")),
              )
              .get();
            if (open) closeRequest(tx, open.id, "withdrawn", null, now);
          }),
        );
      }
      c.get("log").info({ outcome: "revoked" }, "invitation");
      return c.body(null, 204);
    },
  });

  protectedRoute(app, {
    method: "post",
    path: "/api/invitations/lookup",
    access: "signedIn",
    handler: async (c) => {
      const actor = c.get("actor")!;
      if (!db) return c.json({ status: "unavailable" } satisfies InvitationLookupResponse);
      const body = await validateJson(c, invitationTokenBody);
      if (!body.ok) return body.response;
      const found = findInvitation(db, { token: body.data.token }, Date.now());
      let answer: InvitationLookupResponse = { status: "unavailable" };
      if (found && activeRole(db, found.row.listId, actor.userId) !== null) {
        answer = { status: "member", listId: found.row.listId };
      } else if (found && usableBy(found, actor.userId)) {
        const names = db
          .select({ listName: list.name, inviterName: user.name })
          .from(invitation)
          .innerJoin(list, eq(list.id, invitation.listId))
          .innerJoin(user, eq(user.id, invitation.createdBy))
          .where(eq(invitation.id, found.row.id))
          .get()!;
        answer = { status: "valid", ...names };
      }
      c.get("log").info({ outcome: answer.status }, "invitation lookup");
      return c.json(answer);
    },
  });

  protectedRoute(app, {
    method: "post",
    path: "/api/invitations/accept",
    access: "signedIn",
    handler: async (c) => {
      const actor = c.get("actor")!;
      if (!db || !gate) return c.json({ error: "unavailable" }, 409);
      const body = await validateJson(c, invitationTokenBody);
      if (!body.ok) return body.response;
      const now = Date.now();
      const result = gate.run(() =>
        db.transaction((tx) => {
          const found = findInvitation(tx, { token: body.data.token }, now);
          if (found && activeRole(tx, found.row.listId, actor.userId) !== null) {
            return { kind: "member" as const, listId: found.row.listId };
          }
          if (!found || !usableBy(found, actor.userId)) return { kind: "unavailable" as const };
          // The first of two racing accepts wins: the second finds the link used.
          const used = tx
            .update(invitation)
            .set({ usedAt: now, usedBy: actor.userId })
            .where(
              and(
                eq(invitation.id, found.row.id),
                isNull(invitation.usedAt),
                isNull(invitation.revokedAt),
              ),
            )
            .run();
          if (used.changes === 0) return { kind: "unavailable" as const };
          const writes = new VersionedWrites(tx, now);
          writes.upsertMembership({
            listId: found.row.listId,
            userId: actor.userId,
            role: "editor",
          });
          return { kind: "joined" as const, listId: found.row.listId, version: writes.version() };
        }),
      );
      c.get("log").info({ outcome: result.kind }, "invitation accept");
      if (result.kind === "unavailable") return c.json({ error: "unavailable" }, 409);
      if (result.kind === "member") {
        return c.json({
          status: "member",
          listId: result.listId,
        } satisfies InvitationAcceptResponse);
      }
      hub?.notify({ version: result.version, listIds: [result.listId] });
      return c.json({ listId: result.listId } satisfies InvitationAcceptResponse);
    },
  });

  protectedRoute(app, {
    method: "post",
    path: "/api/invitations/decline",
    access: "signedIn",
    handler: async (c) => {
      const actor = c.get("actor")!;
      if (!db || !gate)
        return c.json({ accountDeleted: false } satisfies InvitationDeclineResponse);
      const body = await validateJson(c, invitationTokenBody);
      if (!body.ok) return body.response;
      const now = Date.now();
      // A person whose account was made through this link, and who has joined nothing, has their
      // account deleted, so declining creates no account (FR-007, research R5).
      const deleted = gate.run(() =>
        db.transaction((tx) => {
          const found = findInvitation(tx, { token: body.data.token }, now);
          const me = tx
            .select({ registeredVia: user.registeredVia })
            .from(user)
            .where(eq(user.id, actor.userId))
            .get();
          const madeByThisLink =
            found !== undefined &&
            found.row.claimedBy === actor.userId &&
            me?.registeredVia === "invitation" &&
            !hasMemberships(tx, actor.userId);
          if (!madeByThisLink) return null;
          return deleteAccount(tx, actor.userId, now);
        }),
      );
      c.get("log").info(
        { outcome: deleted ? "account_deleted" : "declined" },
        "invitation decline",
      );
      if (!deleted) return c.json({ accountDeleted: false } satisfies InvitationDeclineResponse);
      if (deleted.version !== null)
        hub?.notify({ version: deleted.version, listIds: deleted.listIds });
      hub?.closeUser(actor.userId);
      await clearSessionCookie(c, auth);
      return c.json({ accountDeleted: true } satisfies InvitationDeclineResponse);
    },
  });
}
